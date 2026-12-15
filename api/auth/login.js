const { handler, supabase, serviceKey, ANON_KEY, HttpError } = require('../_lib');

// Étape 1 de la connexion : vérifie le mot de passe. Aucune session n'est remise au navigateur :
// il doit ensuite saisir le code reçu par email (étape 2, voir js/auth.js).
module.exports = handler({ auth: 'none', max: 8 }, async ({ body }) => {
  const identifier = String(body.identifier || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!identifier || !password) throw new HttpError(400, 'Identifiants manquants');

  let email = identifier.includes('@') ? identifier : null;
  if (!email) {
    const phone = identifier.replace(/[^0-9]/g, '').replace(/^237/, '');
    if (!phone) throw new HttpError(401, 'invalid_credentials');
    if (!serviceKey()) throw new HttpError(503, 'Connexion par téléphone indisponible. Utilisez votre adresse email.');
    const filter = `phone=in.(${phone},237${phone},%2B237${phone})&auth_id=not.is.null&select=email&limit=1`;
    for (const table of ['vip_users', 'vip_drivers']) {
      const r = await supabase(`/rest/v1/${table}?${filter}`);
      if (!r.ok) throw new HttpError(502, 'Service de connexion indisponible');
      if (r.data[0] && r.data[0].email) { email = r.data[0].email; break; }
    }
  }
  const r = email && await supabase('/auth/v1/token?grant_type=password', { token: ANON_KEY, method: 'POST', body: { email, password } });
  if (r && r.status === 429) throw new HttpError(429, 'Trop de tentatives. Patientez quelques minutes.');
  if (!r || !r.ok) throw new HttpError(401, 'invalid_credentials');
  await supabase('/auth/v1/logout?scope=local', { token: r.data.access_token, method: 'POST' });
  return { success: true, email };
});
