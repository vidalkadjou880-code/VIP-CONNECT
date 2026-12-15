const { handler, readOne, sendEmail, supabase, serviceKey, appUrl, HttpError } = require('../_lib');
const { driverInviteHtml } = require('../_emails');

module.exports = handler({ auth: 'admin', max: 10 }, async ({ body, token }) => {
  const d = await readOne(`/rest/v1/vip_drivers?id=eq.${encodeURIComponent(String(body.driverId || ''))}&select=*`, token);
  if (!d) throw new HttpError(404, 'Chauffeur introuvable');

  // Lien à usage unique si la clé service_role est configurée ;
  // sinon la page d'activation enverra un code au chauffeur.
  let setupUrl = `${appUrl()}/?driver_invite=1&email=${encodeURIComponent(d.email)}`;
  if (serviceKey()) {
    const r = await supabase('/auth/v1/admin/generate_link', { method: 'POST', body: { type: 'magiclink', email: d.email } });
    if (r.ok && r.data && r.data.hashed_token) {
      setupUrl += `&token=${encodeURIComponent(r.data.hashed_token)}&type=${encodeURIComponent(r.data.verification_type || 'magiclink')}`;
    } else {
      console.error('[Invitation chauffeur] lien direct indisponible', r.status);
    }
  }

  const driverName = `${d.firstname} ${d.lastname}`.trim();
  return sendEmail({
    to: d.email,
    name: driverName,
    subject: '🚗 VIP Connect : activez votre compte chauffeur',
    html: driverInviteHtml({ driverName, email: d.email, phone: d.phone, vehicleName: d.vehicle_name, setupUrl })
  });
});
