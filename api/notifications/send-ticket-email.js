const { handler, readOne, sendEmail, HttpError } = require('../_lib');
const { ticketHtml, seatLabel } = require('../_emails');

const TYPES = { roundtrip: 'Aller-retour', return: 'Retour (aller-retour)', oneway: 'Aller simple' };

// Le contenu vient de la base et le destinataire est le titulaire du billet :
// l'appelant ne choisit que la réservation et fournit le PDF.
module.exports = handler({ auth: 'user', max: 6 }, async ({ body, token, user, isAdmin }) => {
  const r = await readOne(`/rest/v1/vip_reservations?id=eq.${encodeURIComponent(String(body.resId || ''))}&select=*`, token);
  if (!r || !(isAdmin || r.user_id === user.id)) throw new HttpError(404, 'Réservation introuvable');
  if (r.payment_status === 'annule') throw new HttpError(400, 'Cette réservation est annulée');

  let to = user.email;
  if (r.user_id !== user.id) {
    const owner = r.user_id && await readOne(`/rest/v1/vip_users?auth_id=eq.${r.user_id}&select=email`, token);
    if (!owner || !owner.email) throw new HttpError(400, 'Ce passager n\'a pas d\'adresse email');
    to = owner.email;
  }

  const pdf = typeof body.pdfBase64 === 'string' && body.pdfBase64.startsWith('JVBERi0') && body.pdfBase64.length < 4e6 ? body.pdfBase64 : null;
  return sendEmail({
    to,
    name: r.passenger_name,
    subject: `🎫 Votre billet VIP Connect (${r.route}) - Réf : ${r.id}`,
    html: ticketHtml({
      resId: r.id, passengerName: r.passenger_name, route: r.route, date: r.date, time: r.time,
      typeLabel: TYPES[r.trip_type] || TYPES.oneway, seatLabel: seatLabel(r.seat_id), vehicleId: r.vehicle_id,
      amountLabel: r.trip_type === 'return' ? 'Inclus dans l\'aller-retour' : `${Number(r.amount).toLocaleString('fr-FR')} FCFA`,
      txId: r.tx_id, paymentStatus: r.payment_status, hasPdf: !!pdf
    }),
    attachments: pdf ? [{ name: `Billet_VIP_Connect_${r.id.replace(/[^a-zA-Z0-9_-]/g, '')}.pdf`, content: pdf }] : []
  });
});
