// Imite les parties de Supabase utilisées par l'application, au-dessus d'un vrai PostgreSQL embarqué :
// les règles d'accès et les fonctions de la migration s'appliquent réellement.
const http = require('http');
const crypto = require('crypto');
const createDb = require('./_base');

const SERVICE = 'cle-service-de-test';
const CODE = '123456';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const ident = n => { if (!/^[a-z_0-9]+$/.test(n)) throw new Error('identifiant refusé : ' + n); return `"${n}"`; };

module.exports = async function fakeSupabase(seed) {
  const db = await createDb(seed);
  const passwords = new Map(); // email -> mot de passe
  const links = new Map();     // jeton -> email
  let queue = Promise.resolve();

  // Une requête à la fois : le rôle est porté par la connexion
  const run = (who, fn) => (queue = queue.catch(() => {}).then(async () => {
    await db.exec(`RESET ROLE; SELECT set_config('test.uid', '${who.uid || ''}', false), set_config('test.role', '${who.role}', false), set_config('test.amr', '${who.amr || ''}', false); SET ROLE ${who.role};`);
    try { return await fn(); } finally { await db.exec('RESET ROLE'); }
  }));
  const root = (sql, p) => (queue = queue.catch(() => {}).then(async () => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows; }));

  const session = (u, amr = 'otp') => {
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const user = { id: u.id, email: u.email, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: u.id, email: u.email, exp, role: 'authenticated', amr })}.${b64('x')}`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: 'r-' + u.id, user };
  };
  const identify = h => {
    if (h.apikey === SERVICE) return { role: 'service_role' };
    const token = String(h.authorization || '').replace('Bearer ', '');
    try {
      const p = JSON.parse(Buffer.from(token.split('.')[1], 'base64url'));
      if (p.sub) return { role: 'authenticated', uid: p.sub, email: p.email, amr: p.amr };
    } catch (e) { /* visiteur */ }
    return { role: 'anon' };
  };
  const userBy = async (col, v) => (await root(`SELECT id, email FROM auth.users WHERE ${col} = $1`, [v]))[0];

  async function auth(path, method, who, body) {
    if (path === 'token') {
      if (body.refresh_token) return [200, session(await userBy('id', body.refresh_token.slice(2)))];
      const u = await userBy('email', body.email);
      if (!u || !passwords.has(body.email) || passwords.get(body.email) !== body.password) return [400, { code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }];
      return [200, session(u, 'password')];
    }
    if (path === 'otp') {
      if (!await userBy('email', body.email)) await root('INSERT INTO auth.users VALUES ($1, $2, NULL, $3)', [crypto.randomUUID(), body.email, JSON.stringify(body.data || {})]);
      return [200, {}];
    }
    if (path === 'verify') {
      const email = body.token_hash ? links.get(body.token_hash) : (body.token === CODE ? body.email : null);
      if (!email) return [403, { error_code: 'otp_expired', msg: 'Token has expired or is invalid' }];
      links.delete(body.token_hash);
      await root('UPDATE auth.users SET email_confirmed_at = coalesce(email_confirmed_at, now()) WHERE email = $1', [email]);
      return [200, session(await userBy('email', email))];
    }
    if (path === 'user') {
      if (!who.uid) return [401, { msg: 'invalid JWT' }];
      if (method === 'PUT' && body.password) passwords.set(who.email, body.password);
      return [200, session({ id: who.uid, email: who.email }).user];
    }
    if (path === 'logout') return [204, null];
    if (path === 'admin/generate_link' && who.role === 'service_role') {
      if (!await userBy('email', body.email)) await root(`INSERT INTO auth.users VALUES ($1, $2, NULL, '{}')`, [crypto.randomUUID(), body.email]);
      const token = crypto.randomBytes(12).toString('hex');
      links.set(token, body.email);
      return [200, { hashed_token: token, verification_type: 'magiclink' }];
    }
    return [404, { msg: 'route inconnue : ' + path }];
  }

  async function rest(path, method, who, query, body, headers) {
    if (path.startsWith('rpc/')) {
      const name = path.slice(4);
      const keys = Object.keys(body || {});
      const fn = (await root('SELECT proretset FROM pg_proc WHERE proname = $1', [name]))[0];
      const args = keys.map((k, i) => `${ident(k)} := $${i + 1}`).join(', ');
      const rows = await run(who, async () => (await db.query(`SELECT * FROM public.${ident(name)}(${args})`, keys.map(k => body[k]))).rows);
      return [200, fn.proretset ? rows : Object.values(rows[0])[0]];
    }
    const table = `public.${ident(path)}`;
    const params = [];
    const bind = v => `$${params.push(v)}`;
    const where = [...query].filter(([k]) => !['select', 'order', 'limit', 'offset', 'on_conflict', 'columns'].includes(k)).map(([k, v]) => {
      if (v.startsWith('eq.')) return `${ident(k)}::text = ${bind(v.slice(3))}`;
      if (v.startsWith('in.(')) return `${ident(k)}::text IN (${v.slice(4, -1).split(',').map(bind).join(',')})`;
      if (v === 'not.is.null') return `${ident(k)} IS NOT NULL`;
      throw new Error('filtre non géré : ' + v);
    });
    const clause = where.length ? ' WHERE ' + where.join(' AND ') : '';
    let sql;
    if (method === 'GET') {
      const cols = (query.get('select') || '*').split(',').map(c => c.trim() === '*' ? '*' : ident(c.trim())).join(', ');
      const [col, dir] = (query.get('order') || '').split('.');
      sql = `SELECT ${cols} FROM ${table}${clause}${col ? ` ORDER BY ${ident(col)} ${dir === 'desc' ? 'DESC' : 'ASC'}` : ''}`
        + ` LIMIT ${Number(query.get('limit') || 1000)} OFFSET ${Number(query.get('offset') || 0)}`;
    } else if (method === 'POST') {
      const row = Array.isArray(body) ? body[0] : body;
      const keys = Object.keys(row);
      sql = `INSERT INTO ${table} (${keys.map(ident)}) VALUES (${keys.map(k => bind(row[k]))})`;
      if (String(headers.prefer).includes('merge-duplicates')) sql += ` ON CONFLICT (${ident(query.get('on_conflict'))}) DO UPDATE SET ${keys.map(k => `${ident(k)} = EXCLUDED.${ident(k)}`)}`;
    } else if (method === 'PATCH') {
      const set = Object.keys(body).map(k => `${ident(k)} = ${bind(body[k])}`);
      sql = `UPDATE ${table} SET ${set}${clause}`;
    } else if (method === 'DELETE') sql = `DELETE FROM ${table}${clause}`;
    const rows = await run(who, async () => (await db.query(sql, params)).rows);
    return method === 'GET' ? [200, rows] : [method === 'POST' ? 201 : 204, null];
  }

  async function storage(path, method, who) {
    if (path.startsWith('object/sign/') && method === 'POST') {
      const name = path.slice('object/sign/kyc-documents/'.length);
      const rows = await run(who, async () => (await db.query('SELECT 1 FROM storage.objects WHERE name = $1', [name])).rows);
      return rows.length ? [200, { signedURL: `/object/sign/kyc-documents/${name}?token=t` }] : [400, { message: 'Object not found' }];
    }
    if (path.startsWith('object/sign/')) return [200, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')];
    const name = path.slice('object/kyc-documents/'.length);
    await run(who, () => db.query(`INSERT INTO storage.objects (bucket_id, name) VALUES ('kyc-documents', $1)`, [name]));
    return [200, { Key: name, path: name, fullPath: 'kyc-documents/' + name, Id: '1' }];
  }

  // Répond à une requête : utilisé par le serveur HTTP (api/) et par le navigateur de test
  async function respond({ method, url, headers, body }) {
    const u = new URL(url, 'http://x');
    const [, service, , ...parts] = u.pathname.split('/');
    const path = decodeURIComponent(parts.join('/'));
    const who = identify(headers);
    let json = null;
    if (service !== 'storage' && body) json = JSON.parse(body);
    try {
      if (service === 'auth') return await auth(path, method, who, json);
      if (service === 'rest') return await rest(path, method, who, u.searchParams, json, headers);
      return await storage(path, method, who);
    } catch (err) {
      return [/permission denied|row-level/.test(err.message) ? 403 : 400, { message: err.message, code: err.code || 'X' }];
    }
  }

  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const [status, data] = await respond({ method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(chunks).toString() });
    res.writeHead(status, { 'Content-Type': 'application/json' }).end(data === null ? '' : JSON.stringify(data));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return {
    respond, root, passwords, links, session, userBy, SERVICE, CODE,
    url: `http://127.0.0.1:${server.address().port}`,
    close: async () => { server.closeAllConnections(); server.close(); await db.close(); }
  };
};
