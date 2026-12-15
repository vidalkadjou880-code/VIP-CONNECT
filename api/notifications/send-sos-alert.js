const { handler, readOne, sendEmail, env, HttpError } = require('../_lib');
const { sosHtml } = require('../_emails');

// L'alerte est relue en base avec les droits du passager : il ne peut signaler que la sienne
module.exports = handler({ auth: 'user', max: 6 }, async ({ body, token }) => {
  const a = await readOne(`/rest/v1/vip_sos_alerts?id=eq.${encodeURIComponent(String(body.id || ''))}&select=*`, token);
  if (!a) throw new HttpError(404, 'Alerte introuvable');
  return sendEmail({
    to: env('ADMIN_ALERT_EMAIL') || env('BREVO_SENDER_EMAIL'),
    name: 'Administration VIP Connect',
    senderName: '🚨 SOS VIP Connect',
    subject: `🚨 URGENCE SOS - ${a.user_name || 'Passager'} (${a.user_phone || ''})`,
    html: sosHtml({
      userName: a.user_name, userPhone: a.user_phone, userEmail: a.user_email, lat: a.lat, lng: a.lng,
      when: new Date(a.created_at).toLocaleString('fr-FR', { timeZone: 'Africa/Douala' })
    })
  });
});
