const { handler, readOne, sendEmail, HttpError } = require('../_lib');
const { kycHtml } = require('../_emails');

module.exports = handler({ auth: 'admin', max: 30 }, async ({ body, token }) => {
  const u = await readOne(`/rest/v1/vip_users?phone=eq.${encodeURIComponent(String(body.phone || ''))}&select=firstname,lastname,email,kyc`, token);
  const status = u && u.kyc && u.kyc.status;
  if (status !== 'approved' && status !== 'rejected') throw new HttpError(400, 'Dossier introuvable ou non traité');
  if (!u.email) throw new HttpError(400, 'Ce client n\'a pas d\'adresse email');
  const name = `${u.firstname} ${u.lastname}`.trim();
  return sendEmail({
    to: u.email,
    name,
    subject: status === 'approved' ? '✓ Votre compte VIP Connect a été validé' : '⚠️ Votre dossier d\'identité VIP Connect est à compléter',
    html: kycHtml({ status, passengerName: name, motif: u.kyc.comments })
  });
});
