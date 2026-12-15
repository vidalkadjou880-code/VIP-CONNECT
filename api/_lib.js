// Outils communs aux fonctions serveur (le préfixe « _ » évite que Vercel en fasse une route).
const crypto = require('crypto');

const env = name => (process.env[name] || '').trim();
const SUPABASE_URL = env('SUPABASE_URL') || 'https://ngecktssfnpzcpsjvhhc.supabase.co';
// Clé publique « anon » (déjà visible dans le navigateur), pas un secret
const ANON_KEY = env('SUPABASE_ANON_KEY') || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5nZWNrdHNzZm5wemNwc2p2aGhjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIwNDEyNDEsImV4cCI6MjA5NzYxNzI0MX0.3zAkWkVZXbuxyHRTc0Vk8sXNB9DtS_XdOSH37XftM5k';
const serviceKey = () => env('SUPABASE_SERVICE_ROLE_KEY');
const appUrl = () => (env('APP_URL') || 'https://vip-connect.vercel.app').replace(/\/$/, '');

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

// Appel Supabase avec le jeton de l'utilisateur (les règles d'accès s'appliquent)
// ou avec la clé service_role pour les tâches internes.
async function supabase(path, { token, method = 'GET', body } = {}) {
  const key = token ? ANON_KEY : serviceKey();
  const headers = { apikey: key, 'Content-Type': 'application/json' };
  // Les nouvelles clés secrètes « sb_secret_… » ne sont pas des JWT : en-tête apikey uniquement
  if (token) headers.Authorization = `Bearer ${token}`;
  else if (!key.startsWith('sb_')) headers.Authorization = `Bearer ${key}`;
  const r = await fetch(SUPABASE_URL + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch (e) { /* réponse non JSON */ }
  return { ok: r.ok, status: r.status, data };
}

async function readOne(path, token) {
  const r = await supabase(path, { token });
  if (!r.ok) throw new HttpError(502, 'Base de données indisponible');
  return r.data[0] || null;
}

// Limiteur simple par instance : freine les abus, sans prétendre à un quota exact
const hits = new Map();
function rateLimit(key, max) {
  const now = Date.now();
  if (hits.size > 5000) hits.clear();
  const recent = (hits.get(key) || []).filter(t => now - t < 60000);
  if (recent.length >= max) return false;
  recent.push(now);
  hits.set(key, recent);
  return true;
}

// Enveloppe commune : POST uniquement, limite de débit, utilisateur vérifié auprès de Supabase
function handler({ auth = 'user', max = 10 }, fn) {
  return async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    try {
      if (req.method !== 'POST') throw new HttpError(405, 'Méthode non autorisée');
      const ip = String(req.headers['x-forwarded-for'] || (req.socket && req.socket.remoteAddress) || '').split(',')[0].trim();
      if (!rateLimit(`${req.url}|${ip}`, max)) throw new HttpError(429, 'Trop de demandes. Patientez une minute.');
      let body = req.body || {};
      if (typeof body === 'string') { try { body = JSON.parse(body); } catch (e) { throw new HttpError(400, 'Données invalides'); } }

      const ctx = { body };
      if (auth !== 'none') {
        ctx.token = String(req.headers.authorization || '').replace(/^Bearer /, '');
        if (!ctx.token) throw new HttpError(401, 'Connexion requise');
        const u = await supabase('/auth/v1/user', { token: ctx.token });
        if (!u.ok || !u.data || !u.data.id) throw new HttpError(401, 'Session expirée. Reconnectez-vous.');
        ctx.user = u.data;
        const a = await supabase('/rest/v1/rpc/vip_is_admin', { token: ctx.token, method: 'POST', body: {} });
        ctx.isAdmin = a.ok && a.data === true;
        if (auth === 'admin' && !ctx.isAdmin) throw new HttpError(403, 'Réservé à l\'administration');
      }
      res.status(200).json(await fn(ctx));
    } catch (err) {
      if (!(err instanceof HttpError)) console.error('[API]', req.url, err.message);
      res.status(err.status || 500).json({ success: false, error: err instanceof HttpError ? err.message : 'Erreur interne du serveur' });
    }
  };
}

async function sendEmail({ to, name, subject, html, attachments, senderName }) {
  const key = env('BREVO_API_KEY');
  if (!key) return { success: false, error: 'Envoi d\'emails non configuré (BREVO_API_KEY manquante)' };
  const sender = env('BREVO_SENDER_EMAIL');
  if (!sender) return { success: false, error: 'Envoi d\'emails non configuré (BREVO_SENDER_EMAIL manquante)' };
  try {
    const r = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({
        sender: { name: senderName || env('BREVO_SENDER_NAME') || 'VIP Connect', email: sender },
        to: [{ email: to, name: name || to }],
        subject,
        htmlContent: html,
        ...(attachments && attachments.length ? { attachment: attachments } : {})
      })
    });
    if (r.ok) return { success: true, emailSentTo: to };
    const data = await r.json().catch(() => ({}));
    console.error('[Brevo]', r.status, data.message);
    return { success: false, error: 'Le service d\'email a refusé l\'envoi' };
  } catch (err) {
    console.error('[Brevo]', err.message);
    return { success: false, error: 'Service d\'email injoignable' };
  }
}

function safeEqual(a, b) {
  const h = s => crypto.createHash('sha256').update(String(s)).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}

module.exports = { env, appUrl, serviceKey, ANON_KEY, HttpError, supabase, readOne, handler, sendEmail, safeEqual };
