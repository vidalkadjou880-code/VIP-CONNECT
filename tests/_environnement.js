// Démarre la fausse base et le serveur local. Aucun email réel : les envois Brevo sont capturés.
const fakeSupabase = require('./_faux-supabase');

// La migration rattache l'administration à cette adresse (aucun email réel n'est envoyé)
const ADMIN = { id: '00000000-0000-0000-0000-00000000000a', email: 'vidalkadjou880@gmail.com', phone: '698346898', password: 'MotDePasseAdmin1' };
const ALICE = { id: '00000000-0000-0000-0000-000000000001', email: 'alice@test.cm', phone: '677000001', password: 'MotDePasseAlice1' };

module.exports = async function start() {
  const base = await fakeSupabase(db => db.exec(`
    INSERT INTO vip_users (phone, firstname, lastname, email, password, is_admin, kyc) VALUES
      ('${ADMIN.phone}', 'Awa', 'Directrice', '${ADMIN.email}', 'ancien', true, '{"status":"approved"}'),
      ('${ALICE.phone}', 'Alice', 'Mballa', '${ALICE.email}', 'ancien', false, '{"status":"approved"}');
    INSERT INTO auth.users VALUES ('${ADMIN.id}', '${ADMIN.email}', now(), '{}'), ('${ALICE.id}', '${ALICE.email}', now(), '{}');
  `));
  for (const u of [ADMIN, ALICE]) {
    base.passwords.set(u.email, u.password);
    // Première connexion : relie la fiche existante au compte vérifié
    await base.respond({ method: 'POST', url: '/rest/v1/rpc/vip_my_context', headers: { authorization: 'Bearer ' + base.session(u).access_token }, body: '{}' });
  }

  // Défini avant de charger server.js : le fichier .env réel ne remplace pas ces valeurs
  Object.assign(process.env, {
    SUPABASE_URL: base.url, SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: base.SERVICE, CRON_SECRET: 'secret-cron',
    BREVO_API_KEY: 'test', BREVO_SENDER_EMAIL: 'agence@test.cm', BREVO_SENDER_NAME: 'VIP Connect', ADMIN_ALERT_EMAIL: 'alerte@test.cm', APP_URL: 'http://localhost'
  });
  const mails = [];
  const realFetch = globalThis.fetch;
  const state = { brevoDown: false };
  globalThis.fetch = async (url, options) => {
    const { hostname } = new URL(url);
    if (hostname === 'api.brevo.com') {
      if (state.brevoDown) return new Response('{"message":"refus"}', { status: 401 });
      mails.push(JSON.parse(options.body));
      return new Response('{}', { status: 201 });
    }
    if (hostname !== '127.0.0.1') throw new Error('Appel externe interdit pendant les tests : ' + hostname);
    return realFetch(url, options);
  };
  const server = require('../server');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const site = `http://127.0.0.1:${server.address().port}`;
  process.env.APP_URL = site;
  const post = async (path, body, token) => {
    const r = await realFetch(`${site}/api/${path}`, { method: 'POST', headers: token ? { Authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body || {}) });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  return {
    base, mails, site, post, state, ADMIN, ALICE, get: p => realFetch(site + p),
    stop: async () => { globalThis.fetch = realFetch; server.closeAllConnections(); server.close(); await base.close(); }
  };
};
