// Parcours complets dans un vrai navigateur (Edge ou Chrome installé), sans toucher à Supabase ni à Brevo.
// Captures d'écran : SHOTS=dossier npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { chromium } = require('playwright-core');
const jsQR = require('jsqr');
const start = require('./_environnement');

const XSS = '<img src=x onerror="window.__xss=1">';
const PHOTO = path.join(__dirname, '..', 'images', 'corolla_ext.jpg');
let env, browser;
const errors = [];
const fonts = new Map();

before(async () => {
  env = await start();
  for (const channel of ['msedge', 'chrome']) {
    try { browser = await chromium.launch({ channel }); break; } catch (e) { /* essayer le suivant */ }
  }
  assert.ok(browser, 'Edge ou Chrome est nécessaire');
});
after(async () => { if (browser) await browser.close(); await env.stop(); });

async function open(url = '/', options = {}) {
  const context = await browser.newContext({ serviceWorkers: 'block', locale: 'fr-FR', viewport: { width: 1280, height: 900 }, ...options });
  const net = { down: false };
  await context.route('https://ngecktssfnpzcpsjvhhc.supabase.co/**', async route => {
    if (net.down) return route.abort();
    const req = route.request();
    const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 200, headers: cors });
    const [status, data] = await env.base.respond({ method: req.method(), url: req.url(), headers: req.headers(), body: req.url().includes('/storage/') ? null : req.postData() });
    return route.fulfill({ status, headers: { ...cors, 'content-type': Buffer.isBuffer(data) ? 'image/png' : 'application/json' }, body: data === null ? '' : Buffer.isBuffer(data) ? data : JSON.stringify(data) });
  });
  await context.route(/tile\.openstreetmap\.org/, r => r.abort());
  // Polices et icônes : téléchargées une seule fois
  await context.route(/fonts\.(googleapis|gstatic)\.com|cdnjs\.cloudflare\.com/, async route => {
    const key = route.request().url();
    if (!fonts.has(key)) fonts.set(key, route.fetch({ timeout: 60000 }).then(async r => ({ status: r.status(), headers: r.headers(), body: await r.body() })).catch(() => null));
    const file = await fonts.get(key);
    return (file ? route.fulfill(file) : route.abort()).catch(() => {});
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.net = net;
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && /Content Security Policy|integrity/.test(m.text())) errors.push(m.text()); });
  await page.goto(env.site + url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (!url.startsWith('/verify')) await page.waitForFunction(() => typeof app !== 'undefined' && app.state.translations.fr);
  return page;
}
const shot = async (page, name) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png'), fullPage: false, timeout: 60000 }).catch(e => console.log('Capture impossible :', name)); };
const ok = page => page.click('#vip-dialog-btn-confirm');
const dialog = async (page, text) => {
  const shown = () => page.evaluate(() => document.getElementById('vip-modal-dialog').classList.contains('hidden') ? '' : document.getElementById('vip-modal-dialog').innerText);
  for (let i = 0; i < 80; i++) { if ((await shown()).includes(text)) return; await page.waitForTimeout(100); }
  assert.fail(`Message attendu : « ${text} ». Affiché : « ${await shown()} »`);
};
const visible = (page, sel) => page.waitForSelector(sel, { state: 'visible' });
async function login(page, id, password) {
  await page.evaluate(() => app.showSection('login'));
  await page.fill('#login-identifier', id);
  await page.fill('#login-password', password);
  await page.click('#form-login button[type=submit]');
  await dialog(page, 'code de sécurité');
  await ok(page);
  await page.locator('.otp-digit').first().focus();
  await page.keyboard.type('123456');
  await dialog(page, 'Bienvenue');
  await ok(page);
  if (await page.isVisible('#notif-opt-deny')) await page.click('#notif-opt-deny');
}
async function readQr(page) {
  const { data, size } = await page.evaluate(async () => {
    const img = document.getElementById('ticket-qr');
    await img.decode();
    const c = document.createElement('canvas');
    c.width = c.height = img.naturalWidth;
    const x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    return { data: Array.from(x.getImageData(0, 0, c.width, c.height).data), size: c.width };
  });
  const r = jsQR(Uint8ClampedArray.from(data), size, size);
  return r && r.data;
}
const dayIn = n => new Date(Date.now() + 36e5 + n * 864e5).toISOString().slice(0, 10);

let admin, client, resId;

test('inscription par code email, puis envoi du dossier d\'identité', async () => {
  client = await open();
  await shot(client, '01-accueil');
  await client.evaluate(() => app.showSection('register'));
  await client.fill('#reg-firstname', 'Marie' + XSS);
  await client.fill('#reg-lastname', 'Ngo');
  await client.fill('#reg-email', 'Marie@test.cm');
  await client.fill('#reg-phone', '+237 699 11 22 33');
  await client.fill('#reg-password', 'court');
  await client.fill('#reg-password-confirm', 'court');
  await client.click('#form-register button[type=submit]');
  await dialog(client, 'au moins 8 caractères');
  await ok(client);
  await client.fill('#reg-password', 'MotDePasse1');
  await client.fill('#reg-password-confirm', 'MotDePasse1');
  await client.click('#form-register button[type=submit]');
  await dialog(client, 'code de sécurité');
  await ok(client);
  await client.locator('.otp-digit').first().focus();
  await client.keyboard.type('123456');
  await dialog(client, 'Bienvenue');
  await ok(client);
  if (await client.isVisible('#notif-opt-deny')) await client.click('#notif-opt-deny');
  await visible(client, '#sec-dashboard');
  await visible(client, '#kyc-banner');

  await client.evaluate(() => app.showSection('kyc-verification'));
  await client.fill('#kyc-firstname', 'Marie');
  await client.fill('#kyc-lastname', 'Ngo');
  await client.fill('#kyc-doc-number', 'P' + XSS);
  await client.fill('#kyc-dob', '1990-05-01');
  await client.evaluate(() => { document.querySelector('input[name="kyc-doc-type"][value="passport"]').checked = true; app.handleDocTypeChange(); });
  await client.setInputFiles('#file-recto', PHOTO);
  await client.setInputFiles('#file-selfie', PHOTO);
  await client.waitForFunction(() => { const d = app.state.currentUser.tempDocs || {}; return d.recto && d.selfie; });
  await client.click('#btn-submit-kyc');
  await dialog(client, 'ont été transmis');
  await ok(client);
  await visible(client, '.kyc-pending-card');
});

test('la console valide l\'identité ; le code malveillant d\'un client reste du texte', async () => {
  admin = await open();
  await login(admin, env.ADMIN.phone, env.ADMIN.password);
  await visible(admin, '#sec-admin');
  await admin.evaluate(() => app.showAdminTab('kyc'));
  await admin.click('#table-kyc-body button.btn-gold');
  await visible(admin, '#lightbox-kyc');
  await admin.waitForFunction(() => document.getElementById('kyc-img-recto').naturalWidth > 0);
  env.mails.length = 0;
  await admin.click('#lightbox-kyc .kyc-actions .btn-gold');
  await admin.waitForFunction(() => app.state.users.some(u => u.phone === '699112233' && u.kyc.status === 'approved'));
  await admin.waitForSelector('.toast');
  assert.equal(env.mails[0].to[0].email, 'marie@test.cm');
  for (const tab of ['users', 'kyc', 'finance', 'vehicles', 'drivers', 'trips', 'security', 'reservations']) await admin.evaluate(t => app.showAdminTab(t), tab);
  await admin.evaluate(() => app.openUserDetailModal('699112233'));
  await admin.evaluate(() => app.closeUserDetailModal());
  assert.equal(await admin.evaluate(() => window.__xss), undefined);
  assert.equal(await client.evaluate(() => window.__xss), undefined);
});

test('réservation aller-retour : place bloquée, billet « à régler », vrai QR code, emails', async () => {
  env.mails.length = 0;
  await client.reload();
  await visible(client, '.kyc-approved-card');
  await client.evaluate(() => app.showSection('dashboard'));
  await client.waitForSelector('#kyc-banner', { state: 'hidden' });
  await client.fill('#book-date', dayIn(3));
  await client.evaluate(() => { document.querySelector('input[name="trip-type"][value="roundtrip"]').checked = true; app.handleTripTypeChange(); });
  await client.fill('#book-return-date', dayIn(5));
  await client.selectOption('#book-return-time', '15:00');
  await client.click('.schedule-card[data-time="15:00"]');
  await client.click('.vehicle-card');
  await client.click('.seat[data-seat="front"]');
  assert.equal(await client.inputValue('#book-phone'), '699112233');
  assert.match(await client.innerText('#btn-book-action'), /Réserver \(35 000 FCFA\)/);
  await shot(client, '02-reservation');
  await client.click('#btn-book-action');
  await visible(client, '#modal-payment');
  await shot(client, '03-recapitulatif');
  await client.click('#btn-confirm-booking');
  await visible(client, '#modal-ticket');
  resId = (await client.innerText('#ticket-res-id')).trim();
  assert.match(await client.innerText('#ticket-badge'), /À RÉGLER/i);
  assert.equal(await readQr(client), `${env.site}/verify-ticket.html?res=${resId}`);
  await shot(client, '04-billet');
  await client.waitForFunction(() => document.getElementById('ticket-email-status').innerText.startsWith('Envoyé'));
  for (let i = 0; i < 50 && env.mails.length < 2; i++) await new Promise(r => setTimeout(r, 100));
  assert.equal(env.mails.length, 2, 'un billet pour l\'aller et un pour le retour');
  const pdf = Buffer.from(env.mails[0].attachment[0].content, 'base64');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  if (process.env.SHOTS) require('fs').writeFileSync(path.join(process.env.SHOTS, 'billet.pdf'), pdf);
  const [download] = await Promise.all([client.waitForEvent('download'), client.evaluate(() => app.downloadTicketPdf())]);
  assert.match(download.suggestedFilename(), /^Billet_VIP_Connect_.*\.pdf$/);
  await client.evaluate(() => app.closeTicketModal());
  assert.equal(await client.locator('#user-reservations-list strong', { hasText: resId }).count() >= 2, true);
});

test('un autre client voit la place occupée et ne peut pas la prendre', async () => {
  const alice = await open();
  await login(alice, env.ALICE.phone, env.ALICE.password);
  await visible(alice, '#sec-dashboard');
  const pick = async () => { await alice.fill('#book-date', dayIn(3)); await alice.click('.schedule-card[data-time="15:00"]'); await alice.click('.vehicle-card'); };
  await pick();
  assert.ok(await alice.evaluate(() => document.querySelector('.seat[data-seat="front"]').classList.contains('disabled')));
  // Même en forçant la page, la base refuse
  const forced = await alice.evaluate(d => vipSupabase.createBooking({ route: 'Douala - Yaoundé', date: d, time: '15:00', seatId: 'front', phone: '677000001' }), dayIn(3));
  assert.equal(forced.error, 'seat_taken');
  // Le choix en cours survit à une actualisation
  await alice.click('.seat[data-seat="back_left"]');
  await alice.evaluate(() => app.syncWithSupabase());
  await alice.click('#btn-book-action');
  await visible(alice, '#modal-payment');
  await alice.click('#btn-confirm-booking');
  await visible(alice, '#modal-ticket');
  await alice.evaluate(() => app.closeTicketModal());
  await alice.click('#user-reservations-list button:has-text("Annuler")');
  await ok(alice);
  await alice.waitForFunction(() => document.getElementById('user-reservations-list').innerText.includes('Annulé'));
  assert.equal(await alice.evaluate(() => JSON.stringify(app.state).includes('699112233')), false, 'aucune donnée d\'un autre client');
  await alice.context().close();
});

test('l\'administration enregistre le règlement ; revenus exacts', async () => {
  await admin.evaluate(() => app.syncWithSupabase());
  await admin.evaluate(() => app.showAdminTab('reservations'));
  assert.match(await admin.evaluate(() => { app.calculateFinanceStats(); return document.getElementById('stat-revenue').innerText; }), /^0 FCFA/);
  await admin.fill('#admin-search-res', resId);
  await admin.click('#table-reservations-body button:has-text("Marquer réglé")');
  await visible(admin, '#vip-dialog-input');
  await ok(admin);
  await admin.waitForFunction(() => app.state.payments.some(p => p.status === 'success'));
  await admin.evaluate(() => app.showAdminTab('finance'));
  assert.match((await admin.innerText('#stat-revenue')).replace(/\s/g, ' '), /^35 000 FCFA/);
  await shot(admin, '05-admin-finance');
  await admin.evaluate(() => app.showAdminTab('reservations'));
  await shot(admin, '06-admin-reservations');
  assert.equal(await admin.evaluate(() => window.__xss), undefined);
});

test('contrôle du billet : mauvais code refusé, bon code accepté, embarquement enregistré', async () => {
  const soon = new Date(Date.now() + 36e5 + 60 * 6e4).toISOString();
  await env.base.root('UPDATE vip_reservations SET date = $1, time = $2 WHERE id = $3', [soon.slice(0, 10), soon.slice(11, 16), resId]);
  const staff = await open('/verify-ticket.html?res=' + resId);
  assert.equal((await staff.content()).includes('2846'), false);
  await staff.fill('#staff-pin-input', '0000');
  await staff.click('#step-pin button');
  await visible(staff, '#pin-error');
  assert.equal(await staff.isVisible('#step-board'), false);
  const pin = (await env.base.root(`SELECT value FROM vip_settings WHERE key = 'qr_verification_pin'`))[0].value;
  await staff.fill('#staff-pin-input', pin);
  await staff.click('#step-pin button');
  await visible(staff, '#step-board');
  assert.match(await staff.innerText('#ticket-details-box'), /Réglé/);
  await shot(staff, '07-controle');
  await staff.click('#btn-mark-boarded');
  await visible(staff, '#already-boarded');
  assert.equal(await staff.evaluate(() => window.__xss), undefined);
  assert.equal((await env.base.root('SELECT boarded FROM vip_reservations WHERE id = $1', [resId]))[0].boarded, true);
  await staff.context().close();
});

test('chauffeur : invitation, activation, voyage repris après rechargement, suspension', async () => {
  await admin.evaluate(() => app.showAdminTab('drivers'));
  await admin.fill('#drv-firstname', 'Jean');
  await admin.fill('#drv-lastname', 'Moto');
  await admin.fill('#drv-email', 'jean@test.cm');
  await admin.fill('#drv-phone', '670000009');
  env.mails.length = 0;
  await admin.click('#form-add-driver button[type=submit]');
  await dialog(admin, 'lien d\'activation');
  await ok(admin);
  const link = env.mails[0].htmlContent.match(/href="([^"]*driver_invite[^"]*)"/)[1].replace(/&amp;/g, '&');
  const driver = await open(link.replace(env.site, ''), { geolocation: { latitude: 3.9, longitude: 10.8 }, permissions: ['geolocation'], viewport: { width: 390, height: 844 } });
  await visible(driver, '#sec-driver-setup');
  await driver.fill('#driver-setup-pass', 'MotDePasseJean1');
  await driver.fill('#driver-setup-pass-confirm', 'MotDePasseJean1');
  await driver.click('#btn-driver-activate');
  await dialog(driver, 'Bienvenue Jean');
  await ok(driver);
  if (await driver.isVisible('#notif-opt-deny')) await driver.click('#notif-opt-deny');
  await visible(driver, '#sec-driver');
  await driver.click('#btn-driver-start-trip');
  await driver.waitForFunction(() => document.getElementById('driver-gps-status-label').innerText.includes('Position envoyée'));
  await shot(driver, '08-chauffeur');
  await driver.reload();
  await visible(driver, '#sec-driver');
  await driver.waitForFunction(() => document.getElementById('btn-driver-start-trip').innerText.includes('Reprendre'));
  await driver.click('#btn-driver-start-trip');
  await driver.waitForFunction(() => document.getElementById('btn-driver-start-trip').innerText.includes('Terminer'));
  await driver.click('#btn-driver-start-trip');
  await driver.waitForFunction(() => document.getElementById('driver-gps-status-label').innerText.includes('terminé'));
  const trips = await env.base.root('SELECT status FROM vip_trips');
  assert.deepEqual(trips.map(t => t.status), ['termine']);
  await admin.evaluate(() => app.syncWithSupabase());
  await admin.evaluate(() => app.toggleDriverStatus(app.state.drivers[0].id));
  await driver.reload();
  await dialog(driver, 'suspendu');
  await driver.context().close();
});

test('SOS : confirmé seulement si l\'alerte est partie', async () => {
  await client.evaluate(() => app.showSection('dashboard'));
  env.mails.length = 0;
  const hold = async () => {
    await client.locator('#btn-client-sos').scrollIntoViewIfNeeded();
    await client.hover('#btn-client-sos');
    await client.mouse.down();
    await client.waitForTimeout(3300);
    await client.mouse.up();
  };
  await hold();
  await client.waitForFunction(() => document.getElementById('vip-dialog-title').innerText.match(/SOS/) && !document.getElementById('vip-modal-dialog').classList.contains('hidden'), null, { timeout: 15000 });
  assert.match(await client.innerText('#vip-dialog-title'), /Enregistrée/);
  await ok(client);
  assert.equal(env.mails[0].to[0].email, 'alerte@test.cm');
  client.net.down = true;
  await hold();
  await client.waitForFunction(() => document.getElementById('vip-dialog-title').innerText.includes('Non Envoyée'), null, { timeout: 20000 });
  assert.match(await client.innerText('#vip-dialog-message'), /656 70 13 77/);
  await ok(client);
  // Une panne réseau ne vide pas l'écran
  await client.evaluate(() => app.syncWithSupabase());
  assert.ok(await client.evaluate(() => app.state.reservations.length) >= 2);
  client.net.down = false;
});

test('avis, langue, déconnexion et mot de passe oublié', async () => {
  await client.evaluate(() => app.showSection('reviews'));
  await client.fill('#review-text', 'Très bon voyage ' + XSS);
  await client.click('#form-review button[type=submit]');
  await dialog(client, 'publié');
  await ok(client);
  await client.waitForFunction(() => document.getElementById('reviews-grid').innerText.includes('Très bon voyage'));
  for (const section of ['dashboard', 'kyc-verification', 'reviews']) {
    await client.evaluate(s => { app.showSection(s); app.changeLanguage('en'); app.changeLanguage('fr'); }, section);
  }
  assert.equal(await client.evaluate(() => window.__xss), undefined);
  await client.evaluate(() => app.handleLogout());
  await ok(client);
  await visible(client, '#sec-home-login');
  await client.waitForSelector('#home-reviews', { state: 'visible' });
  assert.equal(await client.evaluate(() => Object.keys(localStorage).filter(k => /user|reservation|session|auth-token/.test(k)).length), 0);

  await client.evaluate(() => app.showSection('admin'));
  await visible(client, '#sec-login');
  await client.click('#sec-login a[data-i18n="login.forgot_password"]');
  await client.fill('#forgot-identifier', 'marie@test.cm');
  await client.click('#btn-forgot-send');
  await visible(client, '#form-forgot-step2');
  await client.fill('#forgot-otp-code', '123456');
  await client.fill('#forgot-new-password', 'NouveauPasse2');
  await client.fill('#forgot-confirm-password', 'NouveauPasse2');
  await client.click('#form-forgot-step2 button[type=submit]');
  await dialog(client, 'nouveau mot de passe');
  await ok(client);
  await visible(client, '#sec-dashboard');
  assert.equal(env.base.passwords.get('marie@test.cm'), 'NouveauPasse2');
});

test('la page survit à une actualisation ; déconnexion après 24 h sans activité', async () => {
  const page = await open();
  await login(page, env.ADMIN.email, env.ADMIN.password);
  await page.evaluate(() => app.showAdminTab('drivers'));
  await page.reload();
  await visible(page, '#admin-tab-drivers');
  await page.evaluate(() => app.showSection('reviews'));
  await page.reload();
  await visible(page, '#sec-reviews');
  await page.evaluate(() => localStorage.setItem('vip_last_activity', String(Date.now() - 25 * 36e5)));
  await page.reload();
  await dialog(page, '24 heures');
  await visible(page, '#sec-login');
  assert.equal(await page.evaluate(() => app.state.currentUser), null);
  await page.context().close();
});

test('affichage sur téléphone sans débordement', async () => {
  const page = await open('/', { viewport: { width: 390, height: 844 }, isMobile: true });
  await login(page, env.ALICE.email, env.ALICE.password);
  await visible(page, '#sec-dashboard');
  await shot(page, '09-mobile');
  for (const s of ['dashboard', 'reviews', 'kyc-verification'])
    assert.ok(await page.evaluate(n => { app.showSection(n); return document.documentElement.scrollWidth - innerWidth; }, s) <= 1, s);
  await page.context().close();
});

test('aucune erreur JavaScript ni blocage de sécurité pendant les parcours', () => assert.deepEqual(errors, []));
