// Serveur de développement local. En production, Vercel sert les fichiers et le dossier api/.
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
try {
  for (const line of fs.readFileSync(path.join(ROOT, '.env'), 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([\w.-]+)\s*=\s*(.*?)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
} catch (e) { /* pas de fichier .env */ }

const PORT = process.env.PORT || 3000;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon'
};
// Liste blanche : rien d'autre n'est servi (ni .env, ni server.js, ni migrations)
const PUBLIC = /^\/(index\.html|verify-ticket\.html|chauffeur-gps\.html|manifest\.json|sw\.js|style\.css|supabase-client\.js|(js|images|locales)\/[\w.\/-]+)$/;
const API = /^\/api\/(auth|cron|notifications)\/[a-z-]+$/;

// Mêmes en-têtes de sécurité qu'en production
const HEADERS = JSON.parse(fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8')).headers[0].headers;

const server = http.createServer(async (req, res) => {
  for (const h of HEADERS) res.setHeader(h.key, h.value);
  let url;
  try { url = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch (e) { res.writeHead(400).end(); return; }
  if (url === '/') url = '/index.html';

  if (API.test(url)) {
    const file = path.join(ROOT, url + '.js');
    if (!fs.existsSync(file)) { res.writeHead(404).end(); return; }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4.5 * 1024 * 1024) { res.writeHead(413).end(); return; }
    }
    req.body = body;
    res.status = code => { res.statusCode = code; return res; };
    res.json = data => { res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data)); };
    try { await require(file)(req, res); } catch (e) { console.error(e); if (!res.writableEnded) res.status(500).json({ success: false }); }
    return;
  }

  const file = path.join(ROOT, url);
  if (!PUBLIC.test(url) || url.includes('..') || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('404');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
});

if (require.main === module) server.listen(PORT, '127.0.0.1', () => console.log(`VIP Connect : http://localhost:${PORT}`));
module.exports = server;
