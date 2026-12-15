const { handler, supabase, serviceKey, HttpError } = require('../_lib');

// Connexion par numéro de téléphone : l'email associé n'est jamais révélé au navigateur
module.exports = handler({ auth: 'none', max: 8 }, async ({ body }) => {
  const phone = String(body.phone || '').replace(/[^0-9]/g, '').replace(/^237/, '');
  const password = String(body.password || '');
  if (!phone || !password) throw new HttpError(400, 'Identifiants manquants');
  if (!serviceKey()) throw new HttpError(503, 'Connexion par téléphone indisponible. Utilisez votre adresse email.');

  const filter = `phone=in.(${phone},237${phone},%2B237${phone})&auth_id=not.is.null&select=email&limit=1`;
  let email = null;
  for (const table of ['vip_users', 'vip_drivers']) {
    const r = await supabase(`/rest/v1/${table}?${filter}`);
    if (!r.ok) throw new HttpError(502, 'Service de connexion indisponible');
    if (r.data[0] && r.data[0].email) { email = r.data[0].email; break; }
  }
  const r = email && await supabase('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  if (!r || !r.ok) throw new HttpError(401, 'invalid_credentials');
  return { success: true, access_token: r.data.access_token, refresh_token: r.data.refresh_token };
});
