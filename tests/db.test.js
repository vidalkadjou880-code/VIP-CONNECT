// Exécute les vraies migrations dans un PostgreSQL embarqué et vérifie les droits.
const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const createDb = require('./_base');

const ADMIN = '00000000-0000-0000-0000-00000000000a';
const ALICE = '00000000-0000-0000-0000-000000000001';
const BOB = '00000000-0000-0000-0000-000000000002';
const DRIVER = '00000000-0000-0000-0000-00000000000d';
const DY = 'Douala - Yaoundé';
const YD = 'Yaoundé - Douala';
const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
// Date et heure de Douala (UTC+1) dans n minutes
const inMinutes = n => {
  const s = new Date(Date.now() + 36e5 + n * 6e4).toISOString();
  return [s.slice(0, 10), s.slice(11, 16)];
};
let db;

async function as(uid, sql, params = [], role = uid ? 'authenticated' : 'anon') {
  await db.exec(`RESET ROLE; SELECT set_config('test.uid', '${uid || ''}', false), set_config('test.role', '${role}', false); SET ROLE ${role};`);
  try { return (await db.query(sql, params)).rows; } finally { await db.exec('RESET ROLE'); }
}
const rpc = async (uid, call, params, role) => (await as(uid, `SELECT public.${call} AS r`, params, role))[0].r;
const root = async (sql, p) => { await db.exec('RESET ROLE'); return (await db.query(sql, p)).rows; };
const book = (uid, route, date, time, seat, rd = null, rt = null) =>
  rpc(uid, 'vip_create_booking($1,$2,$3,$4,$5,$6,$7)', [route, date, time, seat, '699112233', rd, rt]);

before(async () => {
  // Données telles qu'elles peuvent exister en production, attaquant compris
  db = await createDb(db => db.exec(`
    INSERT INTO vip_users (phone, firstname, lastname, email, password, is_admin, kyc) VALUES
      ('698346898','Vidal','Kadjou','vidalkadjou880@gmail.com','admin',true,'{"status":"approved"}'),
      ('677000001','Alice','A','Alice@x.cm','secret',false,'{"status":"approved"}'),
      ('666000666','Pirate','P','pirate@x.cm','x',true,'{"status":"approved"}');
    INSERT INTO vip_reservations (id,date,time,route,phone,seat_id,amount) VALUES
      ('RES-11111','2026-01-01','15:00','${DY}','677000001','front',35000),
      ('RES-22222','2026-01-01','15:00','${DY}','655555555','front',20000);
    INSERT INTO vip_payments (tx_id,phone) VALUES ('OM-1','677000001');
    INSERT INTO vip_reviews (id,author) VALUES (1,'Marc Ndongo');
    INSERT INTO vip_drivers (id,firstname,lastname,email,phone,password,password_set) VALUES ('DRV-1','Jean','M','jean@x.cm','670000000','pw',true);
    INSERT INTO auth.users VALUES ('${ADMIN}','vidalkadjou880@gmail.com',now(),'{}'), ('${ALICE}','alice@x.cm',now(),'{}'),
      ('${BOB}','bob@x.cm',now(),'{"firstname":"Bob","lastname":"B","phone":"+237 677 00 00 02"}'), ('${DRIVER}','jean@x.cm',now(),'{}');
  `));
  for (const u of [ADMIN, ALICE, BOB, DRIVER]) assert.ok(!(await rpc(u, 'vip_my_context()')).error);
});

test('un visiteur ne peut rien lire ni écrire, sauf lire les avis', async () => {
  for (const t of ['vip_users', 'vip_reservations', 'vip_payments', 'vip_drivers', 'vip_trips', 'vip_sos_alerts', 'vip_settings', 'vip_vehicle_locations', 'vip_pin_attempts'])
    await assert.rejects(as(null, `SELECT * FROM ${t}`), /permission denied/, t);
  await assert.rejects(as(null, 'UPDATE vip_users SET is_admin = true'), /permission denied/);
  await assert.rejects(rpc(null, 'vip_my_context()'), /permission denied/);
  await as(null, 'SELECT id, author, verified FROM vip_reviews');
});

test('mots de passe en clair supprimés, faux admins révoqués, PIN public remplacé', async () => {
  assert.equal((await root(`SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND column_name IN ('password','invite_token')`)).length, 0);
  assert.deepEqual((await root('SELECT phone FROM vip_users WHERE is_admin')).map(r => r.phone), ['698346898']);
  assert.notEqual((await root('SELECT value FROM vip_settings'))[0].value, '2846');
  assert.equal((await root(`SELECT status FROM vip_payments WHERE tx_id='OM-1'`))[0].status, 'simulation');
});

test('chacun ne voit que ses données et ne peut pas se promouvoir', async () => {
  assert.deepEqual((await as(ALICE, 'SELECT phone FROM vip_users')).map(r => r.phone), ['677000001']);
  assert.deepEqual((await as(ALICE, 'SELECT id FROM vip_reservations')).map(r => r.id), ['RES-11111']);
  assert.ok((await as(ADMIN, 'SELECT phone FROM vip_users')).length >= 4);
  await assert.rejects(as(ALICE, 'UPDATE vip_users SET is_admin = true'), /permission denied/);
  await assert.rejects(as(ALICE, `INSERT INTO vip_drivers (id,firstname,lastname,email,phone) VALUES ('X','a','b','alice@x.cm','1')`), /row-level security/);
  assert.equal((await as(ALICE, 'SELECT * FROM vip_settings')).length, 0);
  assert.equal((await rpc(ALICE, `vip_admin_review_kyc('677000002','approved','')`)).error, 'forbidden');
  assert.equal((await rpc(ALICE, `vip_mark_paid('RES-11111','x')`)).error, 'forbidden');
  await assert.rejects(as(ALICE, 'SELECT * FROM vip_claim_reminders()'), /permission denied/);
});

test('un mot de passe seul ne donne accès à rien sans le code email', async () => {
  await db.exec(`SELECT set_config('test.amr', 'password', false)`);
  try {
    for (const t of ['vip_users', 'vip_reservations', 'vip_settings']) assert.equal((await as(ADMIN, `SELECT * FROM ${t}`)).length, 0, t);
    assert.equal((await rpc(ADMIN, 'vip_my_context()')).error, 'not_authenticated');
    assert.equal(await rpc(ADMIN, 'vip_is_admin()'), false);
  } finally { await db.exec(`SELECT set_config('test.amr', '', false)`); }
});

test("un numéro déjà pris n'est pas récupérable par un autre compte", async () => {
  const eve = '00000000-0000-0000-0000-0000000000ee';
  await root(`INSERT INTO auth.users VALUES ('${eve}','eve@x.cm',now(),'{}')`);
  assert.equal((await rpc(eve, 'vip_my_context()')).error, 'profile_required');
  assert.equal((await rpc(eve, `vip_my_context('E','E','677000001')`)).error, 'phone_taken');
  await root(`UPDATE auth.users SET email_confirmed_at = NULL WHERE id = '${eve}'`);
  assert.equal((await rpc(eve, 'vip_my_context()')).error, 'not_authenticated');
});

test("parcours de vérification d'identité", async () => {
  assert.equal((await book(BOB, DY, day(5), '15:00', 'front')).error, 'kyc_required');
  const submit = p => rpc(BOB, `vip_submit_kyc('Bob','B','passport','123','1990-01-01',$1,NULL,$1)`, [p]);
  assert.equal((await submit(`${ALICE}/a.jpg`)).error, 'invalid_documents');
  assert.equal((await submit(`${BOB}/a.jpg`)).user.kyc.status, 'pending');
  assert.ok((await rpc(ADMIN, `vip_admin_review_kyc('677000002','approved','ok')`)).ok);
});

test('documents privés, même avec une ancienne règle restée ouverte', async () => {
  await as(BOB, `INSERT INTO storage.objects (bucket_id,name) VALUES ('kyc-documents','${BOB}/a.jpg')`);
  await assert.rejects(as(ALICE, `INSERT INTO storage.objects (bucket_id,name) VALUES ('kyc-documents','${BOB}/b.jpg')`), /row-level security/);
  await assert.rejects(as(null, `INSERT INTO storage.objects (bucket_id,name) VALUES ('kyc-documents','${BOB}/b.jpg')`), /row-level security/);
  const n = async u => (await as(u, 'SELECT * FROM storage.objects')).length;
  assert.deepEqual([await n(null), await n(ALICE), await n(BOB), await n(ADMIN)], [0, 0, 1, 1]);
  assert.equal((await root('SELECT public FROM storage.buckets'))[0].public, false);
});

test("un siège ne se réserve qu'une fois, le prix vient du serveur", async () => {
  const r = await book(ALICE, DY, day(5), '15:00', 'front');
  assert.equal(r.reservations[0].amount, 20000);
  assert.equal(r.reservations[0].payment_status, 'a_payer');
  assert.equal((await book(BOB, DY, day(5), '15:00', 'front')).error, 'seat_taken');
  assert.equal((await book(BOB, DY, day(-2), '15:00', 'front')).error, 'invalid_slot');
  assert.equal((await book(BOB, DY, day(5), '10:00', 'front')).error, 'invalid_slot');
  assert.equal((await book(BOB, DY, '2026-99-99', '15:00', 'front')).error, 'invalid_slot');
  assert.ok((await as(BOB, 'SELECT * FROM vip_taken_seats()')).some(s => s.seat_id === 'front'));
});

test('aller-retour : deux sièges bloqués, sinon rien', async () => {
  const r = await book(BOB, DY, day(5), '15:00', 'back_left', day(7), '10:00');
  assert.deepEqual(r.reservations.map(x => [x.route, x.amount]), [[DY, 35000], [YD, 0]]);
  const r2 = await book(ALICE, DY, day(6), '04:30', 'back_left', day(7), '10:00');
  assert.notEqual(r2.reservations[1].seat_id, 'back_left');
  assert.equal((await book(BOB, DY, day(6), '15:00', 'front', day(6), '10:00')).error, 'invalid_return');
  await root(`INSERT INTO vip_reservations (id,date,time,route,phone,vehicle_id,seat_id,seat_locked)
    SELECT 'F'||s,'${day(9)}','15:00','${YD}','1',1,s,true FROM unnest(ARRAY['front','back_left','back_right']) s`);
  const count = async () => (await root('SELECT count(*)::int n FROM vip_reservations'))[0].n;
  const avant = await count();
  assert.equal((await book(BOB, DY, day(8), '15:00', 'front', day(9), '15:00')).error, 'return_full');
  assert.equal(await count(), avant);
});

test('règlement, annulation et limite de réservations non réglées', async () => {
  const [res] = (await book(ALICE, DY, day(10), '15:00', 'front')).reservations;
  assert.equal((await book(ALICE, DY, day(11), '15:00', 'front')).error, 'too_many_unpaid');
  assert.equal((await rpc(BOB, 'vip_cancel_booking($1)', [res.id])).error, 'not_found');
  assert.ok((await rpc(ADMIN, `vip_mark_paid($1,'Espèces','REF1')`, [res.id])).ok);
  assert.equal((await rpc(ALICE, 'vip_cancel_booking($1)', [res.id])).error, 'already_paid');
  assert.ok((await rpc(ADMIN, 'vip_cancel_booking($1)', [res.id])).ok);
  assert.equal((await root(`SELECT status FROM vip_payments WHERE tx_id='REF1'`))[0].status, 'a_rembourser');
  assert.ok((await book(ALICE, DY, day(10), '15:00', 'front')).reservations, 'le siège est libéré');
  assert.ok((await rpc(null, `vip_mark_paid('RES-22222','Agrégateur','WH1')`, [], 'service_role')).ok);
});

test('embarquement : PIN, blocage après 5 essais, billet réglé et bonne date', async () => {
  const [d, t] = inMinutes(60);
  await root(`INSERT INTO vip_reservations (id,date,time,route,phone,seat_id,user_id) VALUES ('T1',$1,$2,'x','1','front','${ALICE}')`, [d, t]);
  const pin = (await root('SELECT value FROM vip_settings'))[0].value;
  const bad = pin === '000000' ? '111111' : '000000';
  assert.equal((await rpc(null, `vip_staff_ticket('T1')`)).error, 'pin_required');
  assert.equal((await rpc(null, `vip_staff_ticket('T1',$1)`, [pin])).ticket.id, 'T1');
  assert.equal((await rpc(DRIVER, `vip_staff_ticket('T1',NULL,true)`)).error, 'not_paid');
  await rpc(ADMIN, `vip_mark_paid('T1','Espèces')`);
  assert.equal((await rpc(DRIVER, `vip_staff_ticket('T1',NULL,true)`)).ticket.boarded, true);
  assert.equal((await rpc(ADMIN, `vip_staff_ticket('RES-22222',NULL,true)`)).error, 'wrong_date');
  for (let i = 0; i < 5; i++) assert.equal((await rpc(null, `vip_staff_ticket('T1',$1)`, [bad])).error, 'pin_required');
  assert.equal((await rpc(null, `vip_staff_ticket('T1',$1)`, [pin])).error, 'too_many_attempts');
});

test('avis et SOS', async () => {
  assert.ok((await rpc(ALICE, `vip_add_review(5,'Très bien','')`)).ok);
  assert.equal((await rpc(ALICE, `vip_add_review(5,'Encore','')`)).error, 'one_per_day');
  assert.deepEqual(await as(null, 'SELECT author, verified FROM vip_reviews'), [{ author: 'Alice A', verified: true }]);
  await as(ALICE, `INSERT INTO vip_sos_alerts (id) VALUES ('S1')`);
  assert.equal((await as(BOB, 'SELECT * FROM vip_sos_alerts')).length, 0);
  assert.equal((await as(ADMIN, 'SELECT * FROM vip_sos_alerts')).length, 1);
});

test('rappels : une seule fois par fenêtre, relancés si l\'envoi échoue', async () => {
  const [d, t] = inMinutes(90);
  await root(`INSERT INTO vip_reservations (id,date,time,route,phone,seat_id,user_id) VALUES ('RAP',$1,$2,'x','1','front','${ALICE}')`, [d, t]);
  const claim = async () => (await as(null, 'SELECT * FROM vip_claim_reminders()', [], 'service_role')).filter(x => x.id === 'RAP');
  const r = await claim();
  assert.deepEqual([r.length, r[0].kind, r[0].email], [1, '2h', 'Alice@x.cm']);
  assert.equal((await claim()).length, 0);
  await rpc(null, `vip_release_reminder('RAP','2h')`, [], 'service_role');
  assert.equal((await claim()).length, 1);
});

test('chauffeur : ses voyages et sa position seulement, plus rien une fois suspendu', async () => {
  await as(DRIVER, `INSERT INTO vip_trips (id,date,time,route,driver_id) VALUES ('TR1','d','t','r','DRV-1')`);
  await assert.rejects(as(DRIVER, `INSERT INTO vip_trips (id,date,time,route,driver_id) VALUES ('TR2','d','t','r','AUTRE')`), /row-level security/);
  assert.equal((await as(DRIVER, 'UPDATE vip_vehicle_locations SET lat = 4 RETURNING 1')).length, 1);
  assert.equal((await as(ALICE, 'UPDATE vip_vehicle_locations SET lat = 0 RETURNING 1')).length, 0);
  await rpc(DRIVER, 'vip_driver_activated()');
  assert.equal((await as(DRIVER, 'SELECT password_set FROM vip_drivers'))[0].password_set, true);
  assert.ok((await as(DRIVER, 'SELECT * FROM vip_reservations')).length > 0);
  await as(ADMIN, `UPDATE vip_drivers SET status='suspendu'`);
  assert.equal((await as(DRIVER, 'SELECT * FROM vip_reservations')).length, 0);
  assert.equal((await as(DRIVER, 'UPDATE vip_vehicle_locations SET lat = 0 RETURNING 1')).length, 0);
});
