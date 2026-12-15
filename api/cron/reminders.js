const { supabase, serviceKey, sendEmail, env, safeEqual } = require('../_lib');
const { reminderHtml, seatLabel } = require('../_emails');

// Rappels de départ (moins de 2 h, moins de 1 h), déclenchés par .github/workflows/rappels-depart.yml
module.exports = async (req, res) => {
  const secret = env('CRON_SECRET');
  if (!secret || !safeEqual(req.headers.authorization || '', `Bearer ${secret}`)) {
    return res.status(401).json({ success: false, error: 'Non autorisé' });
  }
  if (!serviceKey()) return res.status(503).json({ success: false, error: 'SUPABASE_SERVICE_ROLE_KEY manquante' });

  const due = await supabase('/rest/v1/rpc/vip_claim_reminders', { method: 'POST', body: {} });
  if (!due.ok) return res.status(502).json({ success: false, error: 'Base de données indisponible' });

  let sent = 0;
  for (const r of due.data) {
    const result = await sendEmail({
      to: r.email,
      name: r.passenger_name,
      subject: r.kind === '1h' ? `🚨 VIP Connect : départ à ${r.time}, dans moins d'une heure` : `⏰ VIP Connect : départ à ${r.time}, dans moins de 2 h`,
      html: reminderHtml({
        reminderType: r.kind, resId: r.id, passengerName: r.passenger_name, route: r.route,
        date: r.date, time: r.time, seatLabel: seatLabel(r.seat_id), vehicleId: r.vehicle_id
      })
    });
    if (result.success) sent++;
    else await supabase('/rest/v1/rpc/vip_release_reminder', { method: 'POST', body: { p_res_id: r.id, p_kind: r.kind } });
  }
  const failed = due.data.length - sent;
  return res.status(failed ? 502 : 200).json({ success: !failed, sent, failed });
};
