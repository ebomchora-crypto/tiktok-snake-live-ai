/* EXEMPLO OPCIONAL - Ponte TikTok LIVE -> este backend.
 *
 * O TikTok NAO oferece uma API publica oficial de eventos de live para
 * contas comuns. Esta ponte usa a biblioteca de terceiros tiktok-live-connector
 * (nao instalada por padrao). Se quiser usar:
 *   npm install tiktok-live-connector
 *   node tiktok-bridge.example.js SEU_USUARIO_TIKTOK
 *
 * Os IDs reais de presente (giftId) variam por regiao/conta: capture-os dos
 * logs desta ponte e cadastre-os no editor de presentes do Admin
 * (campo "ID real do presente"), em vez de depender so do nome.
 */
let TikTokLiveConnection;
try {
  TikTokLiveConnection = require('tiktok-live-connector').TikTokLiveConnection;
} catch (e) {
  console.error('Instale a dependencia opcional: npm install tiktok-live-connector');
  process.exit(1);
}

var username = process.argv[2];
var serverUrl = process.env.BACKEND_URL || 'https://tiktok-snake-live-ai.onrender.com';
var apiKey = process.env.EVENT_API_KEY || '';

if (!username) {
  console.error('Uso: node tiktok-bridge.example.js SEU_USUARIO_TIKTOK');
  process.exit(1);
}

var conn = new TikTokLiveConnection(username);
conn.connect().then(function () {
  console.log('Conectado a live de', username);
}).catch(function (err) {
  console.error('Falha ao conectar (a conta precisa estar AO VIVO):', err.message);
});

function send(event) {
  fetch(serverUrl.replace(/\/$/, '') + '/api/events', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey },
    body: JSON.stringify(event)
  }).then(function (r) { return r.json(); }).then(function (j) {
    console.log('enviado:', event.type, event.giftName || '', '->', JSON.stringify(j));
  }).catch(function (e) { console.error('erro ao enviar:', e.message); });
}

conn.on('gift', function (data) {
  // data.gift / data.giftId: confira os campos reais no log e ajuste aqui.
  console.log('GIFT', JSON.stringify(data));
  send({
    type: 'gift',
    user: { id: String(data.userId || ''), name: data.nickname || data.uniqueId || 'anon' },
    giftId: String(data.giftId || (data.gift && data.gift.id) || ''),
    giftName: (data.gift && data.gift.name) || data.giftName || '',
    count: data.repeatCount || data.comboCount || 1,
    coins: data.diamondCount || 0
  });
});
conn.on('member', function (data) {
  send({ type: 'follow', user: { id: String(data.userId || ''), name: data.nickname || 'anon' } });
});
conn.on('social', function (data) {
  if (data.shareType) send({ type: 'share', user: { id: String(data.userId || ''), name: data.nickname || 'anon' } });
});
conn.on('chat', function (data) {
  send({ type: 'comment', user: { id: String(data.userId || ''), name: data.nickname || 'anon' }, text: data.comment || '' });
});
conn.on('disconnected', function () { console.log('Desconectado da live.'); });
