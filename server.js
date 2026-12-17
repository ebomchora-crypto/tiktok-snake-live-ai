'use strict';
/* TikTok Snake Live AI - Backend (Render)
 * Responsabilidades: servir Admin (/), Live Mode (/live), health check,
 * receber eventos (POST /api/events) e retransmitir via WebSocket.
 * NAO renderiza o jogo: toda a grafica roda localmente no navegador.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const WebSocket = require('ws');

const PORT = process.env.PORT || 3000;
const API_KEY = process.env.EVENT_API_KEY || '';
const PUBLIC_DIR = path.join(__dirname, 'public');
const STARTED_AT = Date.now();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.gif': 'image/gif', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp4': 'video/mp4', '.webm': 'video/webm',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg'
};

const seenIds = new Map(); // eventId -> timestamp (protecao contra duplicidade)
const eventLog = [];       // ultimos eventos (ring buffer, max 200)
let processed = 0, duplicates = 0;

function pruneSeen() {
  const limit = Date.now() - 10 * 60 * 1000;
  for (const entry of seenIds) { if (entry[1] < limit) seenIds.delete(entry[0]); }
  if (seenIds.size > 5000) { // teto defensivo
    let n = 0;
    for (const k of seenIds.keys()) { seenIds.delete(k); if (++n > 1000) break; }
  }
}
setInterval(pruneSeen, 60000);

function logEvent(ev) {
  eventLog.push(ev);
  if (eventLog.length > 200) eventLog.shift();
}

const server = http.createServer(function (req, res) {
  try { handle(req, res); } catch (e) {
    console.error('[erro]', e.message);
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: 'erro interno' });
  }
});

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function authorized(req) {
  if (!API_KEY) return true; // modo local/demo sem chave configurada
  return (req.headers['x-api-key'] || '') === API_KEY;
}

function readBody(req, cb) {
  let data = '', size = 0;
  req.on('data', function (chunk) {
    size += chunk.length;
    if (size > 1024 * 1024) { req.destroy(); return; }
    data += chunk;
  });
  req.on('end', function () {
    if (!data) return cb({});
    try { cb(JSON.parse(data)); } catch (e) { cb(null); }
  });
  req.on('error', function () { cb(null); });
}

/* Normaliza/valida um evento bruto. Retorna null se invalido. */
function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const type = String(raw.type || '');
  if (['gift', 'follow', 'share', 'comment', 'like'].indexOf(type) < 0) return null;
  const user = (raw.user && typeof raw.user === 'object') ? raw.user : {};
  const ev = {
    id: String(raw.id || crypto.randomUUID()),
    type: type,
    ts: Number(raw.ts) || Date.now(),
    user: {
      id: String(user.id || '').slice(0, 80),
      name: String(user.name || user.uniqueId || 'anon').slice(0, 60)
    },
    giftId: String(raw.giftId || '').slice(0, 80),
    giftName: String(raw.giftName || '').slice(0, 80),
    count: Math.max(1, Math.min(999, parseInt(raw.count, 10) || 1)),
    coins: Math.max(0, parseInt(raw.coins, 10) || 0),
    text: String(raw.text || '').slice(0, 300),
    simulated: !!raw.simulated
  };
  return ev;
}

function ingest(raw, source) {
  const ev = normalizeEvent(raw);
  if (!ev) return { accepted: false, reason: 'evento invalido' };
  if (seenIds.has(ev.id)) { duplicates++; return { accepted: false, reason: 'duplicado', id: ev.id }; }
  seenIds.set(ev.id, Date.now());
  processed++;
  broadcast({ type: 'event', event: ev, source: source });
  logEvent(ev);
  console.log('[evento]', ev.type, ev.giftName || '', 'de', ev.user.name, ev.simulated ? '(simulado)' : '');
  return { accepted: true, id: ev.id };
}

function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/health') {
    return sendJson(res, 200, { ok: true, uptimeSec: Math.round((Date.now() - STARTED_AT) / 1000), clients: wss.clients.size, processed: processed, duplicates: duplicates });
  }

  if (req.method === 'GET' && pathname === '/api/status') {
    return sendJson(res, 200, { ok: true, clients: wss.clients.size, processed: processed, duplicates: duplicates, lastEvents: eventLog.slice(-20).reverse() });
  }

  if (req.method === 'POST' && (pathname === '/api/events' || pathname === '/api/tiktok/webhook')) {
    if (!authorized(req)) return sendJson(res, 401, { ok: false, error: 'chave invalida' });
    return readBody(req, function (body) {
      if (body === null) return sendJson(res, 400, { ok: false, error: 'JSON invalido' });
      const list = Array.isArray(body) ? body : [body];
      let forwarded = 0, dups = 0, invalid = 0;
      list.forEach(function (raw) {
        const r = ingest(raw, pathname.indexOf('tiktok') >= 0 ? 'tiktok' : 'api');
        if (r.accepted) forwarded++;
        else if (r.reason === 'duplicado') dups++;
        else invalid++;
      });
      sendJson(res, 200, { ok: true, forwarded: forwarded, duplicates: dups, invalid: invalid });
    });
  }

  if (req.method === 'GET') return serveStatic(req, res, pathname);
  sendJson(res, 404, { ok: false, error: 'rota nao encontrada' });
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? 'index.html' : (pathname === '/live' ? 'live.html' : pathname.slice(1));
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (filePath.indexOf(PUBLIC_DIR) !== 0) { // anti path-traversal
    res.writeHead(403); return res.end('proibido');
  }
  fs.stat(filePath, function (err, st) {
    if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('nao encontrado'); }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    fs.createReadStream(filePath).pipe(res);
  });
}

/* ---------------- WebSocket ---------------- */
const wss = new WebSocket.Server({ server: server, path: '/ws' });

function broadcast(msg) {
  const payload = JSON.stringify(msg);
  wss.clients.forEach(function (c) {
    if (c.readyState === WebSocket.OPEN) c.send(payload);
  });
}

wss.on('connection', function (ws, req) {
  const url = new URL(req.url, 'http://localhost');
  if (API_KEY && url.searchParams.get('key') !== API_KEY) {
    ws.close(4401, 'chave invalida');
    return;
  }
  ws.isAlive = true;
  ws.on('pong', function () { ws.isAlive = true; });
  ws.send(JSON.stringify({ type: 'hello', clients: wss.clients.size, lastEvents: eventLog.slice(-10).reverse() }));
  ws.on('message', function (data) {
    let msg;
    try { msg = JSON.parse(data.toString()); } catch (e) { return; }
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'ping') { ws.send(JSON.stringify({ type: 'pong' })); return; }
    if (msg.type === 'event') { // simulacao vinda do Admin
      const r = ingest(msg.event, 'admin-ws');
      ws.send(JSON.stringify({ type: 'ack', id: msg.event && msg.event.id, accepted: r.accepted, reason: r.reason || null }));
    }
  });
  ws.on('error', function () {});
});

const heartbeat = setInterval(function () {
  wss.clients.forEach(function (ws) {
    if (ws.isAlive === false) { ws.terminate(); return; }
    ws.isAlive = false;
    try { ws.ping(); } catch (e) {}
  });
}, 30000);
wss.on('close', function () { clearInterval(heartbeat); });

server.listen(PORT, function () {
  console.log('TikTok Snake Live AI rodando na porta', PORT);
  console.log('Admin:  http://localhost:' + PORT + '/');
  console.log('Live:   http://localhost:' + PORT + '/live');
  console.log('Health: http://localhost:' + PORT + '/health');
  if (!API_KEY) console.log('AVISO: EVENT_API_KEY nao definida (modo demo/local, endpoints abertos).');
});
