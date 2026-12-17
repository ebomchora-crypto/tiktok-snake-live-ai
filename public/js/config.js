'use strict';
/* Camada compartilhada Admin <-> Live Mode.
 * Persistencia: localStorage (config) + IndexedDB (arquivos de audio/video/imagens).
 * Sincronizacao entre janelas: BroadcastChannel + evento 'storage' (fallback).
 */
(function (global) {

  var PROFILE_LIST = {
    ultra:     { label: 'ULTRA LEVE', fps: 20, particles: false, shadows: false, gradients: false, bgImage: false },
    balanced:  { label: 'EQUILIBRADO', fps: 30, particles: true,  shadows: false, gradients: true,  bgImage: true },
    visual:    { label: 'VISUAL',     fps: 60, particles: true,  shadows: true,  gradients: true,  bgImage: true }
  };

  var GIFTS_DEFAULT = [
    { id: 'g-rosa-1',    name: 'Rosa',              tiktokGiftId: '', coins: 1,     apples: 1,   bombs: 0,  endLive: false, rare: false, enabled: true },
    { id: 'g-coco',      name: 'Bebida de coco',    tiktokGiftId: '', coins: 5,     apples: 5,   bombs: 0,  endLive: false, rare: false, enabled: true },
    { id: 'g-rosa-10',   name: 'Rosa',              tiktokGiftId: '', coins: 10,    apples: 10,  bombs: 0,  endLive: false, rare: false, enabled: true },
    { id: 'g-perfume',   name: 'Perfume',           tiktokGiftId: '', coins: 20,    apples: 20,  bombs: 0,  endLive: false, rare: false, enabled: true },
    { id: 'g-rosquinha', name: 'Rosquinha',         tiktokGiftId: '', coins: 30,    apples: 40,  bombs: 0,  endLive: false, rare: false, enabled: true },
    { id: 'g-chapeu',    name: 'Chapeu e bigode',   tiktokGiftId: '', coins: 99,    apples: 0,   bombs: 10, endLive: false, rare: false, enabled: true },
    { id: 'g-coqueiro',  name: 'Coqueiro',          tiktokGiftId: '', coins: 199,   apples: 0,   bombs: 25, endLive: false, rare: false, enabled: true },
    { id: 'g-antena',    name: 'Antena parabolica', tiktokGiftId: '', coins: 300,   apples: 0,   bombs: 50, endLive: false, rare: true,  enabled: true },
    { id: 'g-foca',      name: 'Foca da neve',      tiktokGiftId: '', coins: 500,   apples: 50,  bombs: 50, endLive: false, rare: true,  enabled: true },
    { id: 'g-galaxia',   name: 'Galaxia',           tiktokGiftId: '', coins: 1000,  apples: 100, bombs: 25, endLive: false, rare: true,  enabled: true },
    { id: 'g-leao',      name: 'Leao',              tiktokGiftId: '', coins: 29999, apples: 0,   bombs: 0,  endLive: true,  rare: true,  enabled: true }
  ];

  function alertDefault(text, bg) {
    return { enabled: true, text: text, duration: 4, position: 'top', color: '#ffffff', bg: bg, animation: 'pop', sound: true, minCoins: 0 };
  }

  var DEFAULTS = {
    v: 1,
    profile: 'ultra',
    gameplay: {
      cols: 24, rows: 24,
      initialSpeed: 6, maxSpeed: 18, speedStep: 0.12, speedMultiplier: 1,
      aiLevel: 3, mode: 'ai', lives: 3,
      maxApples: 4, maxBombs: 2, bombDurationSec: 12,
      matchDurationSec: 0, paused: false
    },
    visual: {
      theme: 'neon',
      boardBg: '#071018', boardBorder: '#00e5ff', grid: true, gridColor: 'rgba(255,255,255,0.07)',
      bgImageKey: '',
      snakeHead: '#00ff88', snakeBody: '#00b36b', snakePattern: 'solid', snakeEye: '#ffffff', eyes: true,
      appleEmoji: '🍎', bombEmoji: '💣', appleColor: '#ff3355', bombColor: '#1c2430',
      glow: false, custom: {}
    },
    gifts: GIFTS_DEFAULT,
    alerts: {
      follower: alertDefault('{user} entrou para a cobrinha!', '#7c3aed'),
      gift:     alertDefault('{user} enviou {gift} x{count}', '#db2777'),
      rare:     alertDefault('INCRIVEL! {user} enviou {gift} x{count}', '#b45309'),
      combo:    alertDefault('COMBO! {user} x{count} {gift}', '#ea580c'),
      share:    alertDefault('{user} compartilhou a live!', '#2563eb'),
      comment:  Object.assign(alertDefault('{user}: {text}', '#334155'), { enabled: false })
    },
    audio: {
      master: 0.8, muted: {}, musicId: '',
      volume: { music: 0.5, apple: 0.7, bomb: 0.7, collision: 0.8, victory: 0.8, defeat: 0.8, follower: 0.7, gift: 0.7, combo: 0.7, share: 0.6, comment: 0.4, end: 0.9 }
    },
    live: {
      frameColor: '#0b1220', showHud: true,
      video: { source: 'none', fileId: '', cameraId: '', x: 16, y: 300, w: 220, h: 300, opacity: 1, volume: 0, rate: 1, loop: true, fit: 'cover', visible: false },
      texts: [
        { id: 't1', text: '🐍 COBRINHA DA LIVE', x: 16, y: 14, size: 30, color: '#ffffff', visible: true },
        { id: 't2', text: 'Mande presentes para mudar o jogo!', x: 16, y: 1010, size: 22, color: '#a5f3fc', visible: true }
      ]
    },
    connection: { serverUrl: '', clientKey: '', autoConnect: false }
  };

  var THEMES = {
    neon:      { label: 'Neon Cyberpunk', boardBg: '#040914', boardBorder: '#00e5ff', gridColor: 'rgba(0,229,255,0.10)', snakeHead: '#00ff88', snakeBody: '#00b36b', snakePattern: 'solid', snakeEye: '#ffffff', eyes: true, appleEmoji: '🍎', bombEmoji: '💣', appleColor: '#ff3355', bombColor: '#111827', glow: true },
    floresta:  { label: 'Floresta', boardBg: '#0d2818', boardBorder: '#4ade80', gridColor: 'rgba(255,255,255,0.06)', snakeHead: '#facc15', snakeBody: '#16a34a', snakePattern: 'stripes', snakeEye: '#111827', eyes: true, appleEmoji: '🍓', bombEmoji: '🪨', appleColor: '#f43f5e', bombColor: '#44403c', glow: false },
    minecraft: { label: 'Minecraft', boardBg: '#3f6212', boardBorder: '#78350f', gridColor: 'rgba(0,0,0,0.18)', snakeHead: '#65a30d', snakeBody: '#3f6212', snakePattern: 'solid', snakeEye: '#ffffff', eyes: true, appleEmoji: '🍎', bombEmoji: '🧨', appleColor: '#dc2626', bombColor: '#292524', glow: false },
    cartoon:   { label: 'Cartoon', boardBg: '#fef3c7', boardBorder: '#f97316', gridColor: 'rgba(249,115,22,0.12)', snakeHead: '#22c55e', snakeBody: '#86efac', snakePattern: 'solid', snakeEye: '#111827', eyes: true, appleEmoji: '🍎', bombEmoji: '💣', appleColor: '#ef4444', bombColor: '#1f2937', glow: false },
    espaco:    { label: 'Espaco', boardBg: '#020617', boardBorder: '#818cf8', gridColor: 'rgba(129,140,248,0.12)', snakeHead: '#a5b4fc', snakeBody: '#6366f1', snakePattern: 'gradient', snakeEye: '#ffffff', eyes: true, appleEmoji: '⭐', bombEmoji: '☄️', appleColor: '#facc15', bombColor: '#475569', glow: true },
    lava:      { label: 'Lava', boardBg: '#1c0a00', boardBorder: '#f97316', gridColor: 'rgba(249,115,22,0.14)', snakeHead: '#fbbf24', snakeBody: '#ea580c', snakePattern: 'gradient', snakeEye: '#7f1d1d', eyes: true, appleEmoji: '🔥', bombEmoji: '💣', appleColor: '#f97316', bombColor: '#111827', glow: true },
    gelo:      { label: 'Gelo', boardBg: '#082f49', boardBorder: '#7dd3fc', gridColor: 'rgba(186,230,253,0.16)', snakeHead: '#e0f2fe', snakeBody: '#38bdf8', snakePattern: 'solid', snakeEye: '#0c4a6e', eyes: true, appleEmoji: '❄️', bombEmoji: '🧊', appleColor: '#38bdf8', bombColor: '#0369a1', glow: false },
    classico:  { label: 'Classico', boardBg: '#000000', boardBorder: '#ffffff', gridColor: 'rgba(255,255,255,0.08)', snakeHead: '#ffffff', snakeBody: '#9ca3af', snakePattern: 'solid', snakeEye: '#000000', eyes: true, appleEmoji: '🍎', bombEmoji: '💣', appleColor: '#ff0000', bombColor: '#111111', glow: false },
    minimalista:{ label: 'Minimalista', boardBg: '#111827', boardBorder: '#374151', gridColor: 'rgba(255,255,255,0.04)', snakeHead: '#f9fafb', snakeBody: '#6b7280', snakePattern: 'solid', snakeEye: '#111827', eyes: false, appleEmoji: '●', bombEmoji: '●', appleColor: '#f43f5e', bombColor: '#f9fafb', glow: false }
  };

  /* ---------- utilidades ---------- */
  function uid(p) { return (p || 'id') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function getPath(obj, pathStr) {
    var parts = pathStr.split('.'), cur = obj;
    for (var i = 0; i < parts.length; i++) { if (cur == null) return undefined; cur = cur[parts[i]]; }
    return cur;
  }
  function setPath(obj, pathStr, val) {
    var parts = pathStr.split('.'), cur = obj;
    for (var i = 0; i < parts.length - 1; i++) {
      if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
      cur = cur[parts[i]];
    }
    cur[parts[parts.length - 1]] = val;
  }
  function mergeDefaults(saved) {
    var out = clone(DEFAULTS);
    if (!saved || typeof saved !== 'object') return out;
    Object.keys(DEFAULTS).forEach(function (k) {
      if (saved[k] === undefined) return;
      if (typeof DEFAULTS[k] === 'object' && DEFAULTS[k] !== null && !Array.isArray(DEFAULTS[k])) {
        out[k] = Object.assign({}, DEFAULTS[k], saved[k]);
        // segundo nivel (ex: gameplay/alerts.*) para campos novos aparecem mesmo em config antiga
        Object.keys(DEFAULTS[k]).forEach(function (k2) {
          if (DEFAULTS[k][k2] && typeof DEFAULTS[k][k2] === 'object' && !Array.isArray(DEFAULTS[k][k2]) && saved[k] && saved[k][k2]) {
            out[k][k2] = Object.assign({}, DEFAULTS[k][k2], saved[k][k2]);
          }
        });
      } else { out[k] = saved[k]; }
    });
    return out;
  }

  /* ---------- barramento entre janelas ---------- */
  var bus = null;
  try { bus = new BroadcastChannel('tsl-bus'); } catch (e) { bus = null; }
  var busListeners = [];
  if (bus) bus.onmessage = function (ev) { busListeners.forEach(function (fn) { try { fn(ev.data); } catch (e) {} }); };
  function busSend(msg) { if (bus) { try { bus.postMessage(msg); } catch (e) {} } }
  function busOn(fn) { busListeners.push(fn); }

  /* ---------- config (localStorage) ---------- */
  var LS_KEY = 'tsl_config_v1';
  var current = null;
  var saveTimer = null;
  var changeListeners = [];

  function loadConfig() {
    var raw = null;
    try { raw = localStorage.getItem(LS_KEY); } catch (e) {}
    current = mergeDefaults(raw ? safeParse(raw) : null);
    return current;
  }
  function safeParse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function getConfig() { if (!current) loadConfig(); return current; }

  function saveConfig(source) {
    if (!current) loadConfig();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () {
      try { localStorage.setItem(LS_KEY, JSON.stringify(current)); } catch (e) {}
      busSend({ type: 'config', source: source || 'admin', config: clone(current), ts: Date.now() });
      changeListeners.forEach(function (fn) { try { fn(clone(current)); } catch (e) {} });
    }, 120);
  }
  function onConfigChange(fn) { changeListeners.push(fn); }

  /* fallback: outra janela gravou no localStorage (BroadcastChannel indisponivel) */
  global.addEventListener('storage', function (ev) {
    if (ev.key !== LS_KEY || !ev.newValue) return;
    current = mergeDefaults(safeParse(ev.newValue));
    changeListeners.forEach(function (fn) { try { fn(clone(current)); } catch (e) {} });
  });
  busOn(function (msg) {
    if (msg && msg.type === 'config' && msg.config) {
      current = mergeDefaults(msg.config);
      changeListeners.forEach(function (fn) { try { fn(clone(current)); } catch (e) {} });
    }
  });

  function resetConfig() {
    current = clone(DEFAULTS);
    try { localStorage.setItem(LS_KEY, JSON.stringify(current)); } catch (e) {}
    busSend({ type: 'config', source: 'admin', config: clone(current), ts: Date.now() });
    return current;
  }
  function exportConfig() { return JSON.stringify(getConfig(), null, 2); }
  function importConfig(json) {
    var parsed = safeParse(json);
    if (!parsed || typeof parsed !== 'object') throw new Error('JSON invalido');
    current = mergeDefaults(parsed);
    saveConfig('admin');
    return current;
  }

  /* ---------- IndexedDB (arquivos grandes) ---------- */
  var dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise(function (resolve, reject) {
      if (!global.indexedDB) return reject(new Error('IndexedDB nao disponivel'));
      var req = indexedDB.open('tsl-media', 1);
      req.onupgradeneeded = function () { req.result.createObjectStore('media'); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
    return dbPromise;
  }
  function idbSet(key, value) {
    return openDb().then(function (db) { return new Promise(function (res, rej) {
      var tx = db.transaction('media', 'readwrite'); tx.objectStore('media').put(value, key);
      tx.oncomplete = function () { res(true); }; tx.onerror = function () { rej(tx.error); };
    }); });
  }
  function idbGet(key) {
    return openDb().then(function (db) { return new Promise(function (res, rej) {
      var rq = db.transaction('media', 'readonly').objectStore('media').get(key);
      rq.onsuccess = function () { res(rq.result || null); }; rq.onerror = function () { rej(rq.error); };
    }); }).catch(function () { return null; });
  }
  function idbDel(key) {
    return openDb().then(function (db) { return new Promise(function (res) {
      var tx = db.transaction('media', 'readwrite'); tx.objectStore('media').delete(key);
      tx.oncomplete = function () { res(true); }; tx.onerror = function () { res(false); };
    }); }).catch(function () { return false; });
  }

  /* ---------- audio: arquivo enviado ou sintese leve ---------- */
  var urlCache = {};   // key -> objectURL
  var audioCtx = null;
  function ensureCtx() {
    if (!audioCtx) { try { audioCtx = new (global.AudioContext || global.webkitAudioContext)(); } catch (e) { return null; } }
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(function () {});
    return audioCtx;
  }
  var SYNTH = {
    apple: [[880, .07], [1320, .09]], bomb: [[160, .18], [90, .22]], collision: [[220, .15], [110, .25]],
    follower: [[660, .1], [990, .14]], gift: [[523, .1], [659, .1], [784, .16]], combo: [[784, .08], [1046, .08], [1318, .18]],
    share: [[440, .1], [660, .12]], comment: [[990, .06]], victory: [[659, .12], [784, .12], [1046, .25]],
    defeat: [[392, .15], [330, .15], [262, .3]], end: [[262, .2], [392, .2], [523, .2], [659, .2], [784, .45]]
  };
  function playSynth(cat, vol) {
    var ctx = ensureCtx(); if (!ctx || !SYNTH[cat]) return;
    var t = ctx.currentTime + 0.02;
    SYNTH[cat].forEach(function (n) {
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'square'; o.frequency.value = n[0];
      g.gain.setValueAtTime(Math.max(0.001, vol * 0.15), t);
      g.gain.exponentialRampToValueAtTime(0.001, t + n[1]);
      o.connect(g); g.connect(ctx.destination);
      o.start(t); o.stop(t + n[1] + 0.02);
      t += n[1] * 0.9;
    });
  }
  function playSound(cat) {
    var cfg = getConfig();
    if (cfg.audio.muted[cat] || cfg.audio.muted.all) return;
    var vol = (cfg.audio.volume[cat] !== undefined ? cfg.audio.volume[cat] : 0.7) * (cfg.audio.master || 0);
    if (vol <= 0) return;
    var key = 'sound:' + cat;
    if (urlCache[key]) {
      try { var a = new Audio(urlCache[key]); a.volume = Math.min(1, vol); a.play().catch(function () {}); return; } catch (e) {}
    }
    playSynth(cat, vol);
    // tenta carregar o arquivo uma vez (assincrono, nao bloqueia)
    idbGet(key).then(function (blob) {
      if (blob) urlCache[key] = URL.createObjectURL(blob);
    });
  }
  function warmSoundCache(cat) {
    return idbGet('sound:' + cat).then(function (blob) {
      if (blob) urlCache['sound:' + cat] = URL.createObjectURL(blob);
    });
  }
  function invalidateSound(cat) { var k = 'sound:' + cat; if (urlCache[k]) { URL.revokeObjectURL(urlCache[k]); delete urlCache[k]; } }

  global.TSL = {
    PROFILE_LIST: PROFILE_LIST, THEMES: THEMES, GIFTS_DEFAULT: GIFTS_DEFAULT, DEFAULTS: DEFAULTS,
    LS_KEY: LS_KEY, uid: uid, clone: clone, getPath: getPath, setPath: setPath, mergeDefaults: mergeDefaults,
    loadConfig: loadConfig, getConfig: getConfig, saveConfig: saveConfig, onConfigChange: onConfigChange,
    resetConfig: resetConfig, exportConfig: exportConfig, importConfig: importConfig,
    busSend: busSend, busOn: busOn,
    idbSet: idbSet, idbGet: idbGet, idbDel: idbDel,
    playSound: playSound, warmSoundCache: warmSoundCache, invalidateSound: invalidateSound, ensureAudio: ensureCtx
  };
})(window);
