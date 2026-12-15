// Fonctions serveur : droits, emails réellement demandés, fichiers secrets non servis
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const start = require('./_environnement');

let env, adminToken, aliceToken, resId;
before(async () => {
  env = await start();
  const { ADMIN, ALICE, post } = env;
  adminToken = (await post('auth/login', ADMIN)).access_token;
  assert.ok(adminToken);
  aliceToken = (await post('auth/login', ALICE)).access_token;
});
after(() => env.stop());

const rpc = (name, body, token) => env.base.respond({ method: 'POST', url: '/rest/v1/rpc/' + name, headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
const inMinutes = n => {
  const s = new Date(Date.now() + 36e5 + n * 6e4).toISOString();
  return [s.slice(0, 10), s.slice(11, 16)];
};

test('les fichiers sensibles ne sont pas servis', async () => {
  for (const p of ['/.env', '/server.js', '/%2e%2e/.env', '/js/../.env', '/js/..%2f.env', '/supabase/migrations/20261215120000_securite_roles_reservations.sql', '/api/_lib', '/api/_lib.js', '/scratch_keys.txt', '/tests/package.json', '/.git/config'])
    assert.equal((await env.get(p)).status, 404, p);
  const home = await env.get('/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-security-policy'), /frame-ancestors 'none'/);
});

test('connexion par téléphone, sans révéler si le numéro existe', async () => {
  assert.ok(aliceToken);
  const wrong = await env.post('auth/login', { phone: env.ALICE.phone, password: 'faux' });
  const unknown = await env.post('auth/login', { phone: '600000000', password: 'faux' });
  assert.deepEqual([wrong.status, wrong.error], [401, 'invalid_credentials']);
  assert.deepEqual([unknown.status, unknown.error], [401, 'invalid_credentials']);
});

test('chaque fonction refuse les visiteurs et les rôles insuffisants', async () => {
  for (const p of ['send-ticket-email', 'send-kyc-status-email', 'send-driver-invite', 'send-sos-alert'])
    assert.equal((await env.post('notifications/' + p, {})).status, 401, p);
  for (const p of ['send-kyc-status-email', 'send-driver-invite'])
    assert.equal((await env.post('notifications/' + p, {}, aliceToken)).status, 403, p);
  assert.equal((await env.post('cron/reminders', {})).status, 401);
  assert.equal((await env.post('cron/reminders', {}, 'mauvais')).status, 401);
});

test('le billet part au titulaire, jamais à une adresse choisie par l\'appelant', async () => {
  const day = new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10);
  const [, r] = await rpc('vip_create_booking', { p_route: 'Douala - Yaoundé', p_date: day, p_time: '15:00', p_seat: 'front', p_phone: '677000001', p_return_date: null, p_return_time: null }, aliceToken);
  resId = r.reservations[0].id;
  env.mails.length = 0;
  const sent = await env.post('notifications/send-ticket-email', { resId, to: 'pirate@x.cm', pdfBase64: 'JVBERi0xLjQ=' }, aliceToken);
  assert.equal(sent.success, true);
  assert.equal(env.mails[0].to[0].email, env.ALICE.email);
  assert.equal(env.mails[0].attachment.length, 1);
  assert.equal((await env.post('notifications/send-ticket-email', { resId: 'RES-INCONNUE' }, aliceToken)).status, 404);
});

test('un refus du service d\'email est signalé, pas maquillé en succès', async () => {
  env.state.brevoDown = true;
  const r = await env.post('notifications/send-ticket-email', { resId }, aliceToken);
  env.state.brevoDown = false;
  assert.equal(r.success, false);
});

test('rappels : un seul email par départ, nouvel essai après un échec', async () => {
  const [date, time] = inMinutes(90);
  await env.base.root('UPDATE vip_reservations SET date = $1, time = $2 WHERE id = $3', [date, time, resId]);
  env.mails.length = 0;
  env.state.brevoDown = true;
  assert.equal((await env.post('cron/reminders', {}, 'secret-cron')).status, 502);
  env.state.brevoDown = false;
  assert.equal((await env.post('cron/reminders', {}, 'secret-cron')).sent, 1);
  assert.equal((await env.post('cron/reminders', {}, 'secret-cron')).sent, 0);
  assert.equal(env.mails.length, 1);
  assert.equal(env.mails[0].to[0].email, env.ALICE.email);
});
