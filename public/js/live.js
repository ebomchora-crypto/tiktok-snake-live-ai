'use strict';
/* LIVE MODE (/live) - tela transmitida pelo TikTok LIVE Studio.
 * Formato 9:16, motor local, eventos via BroadcastChannel e/ou WebSocket (Render).
 */
(function () {
  var T = window.TSL;
  function C() { return T.getConfig(); }
  function $(s) { return document.querySelector(s); }
  var isEditing = /[?&]edit=1/.test(location.search);
  if (isEditing) document.body.classList.add('editing');

  T.loadConfig();
  var stage = $('#stage'), canvas = $('#board'), ctx = canvas.getContext('2d');
  var game = new window.SnakeEngine.Game(C().gameplay);
  var stats = { gifts: 0, coins: 0, followers: 0 };
  var seen = new Set();
  var queue = [], processing = false;
  var bgImageObj = null, bgKeyLoaded = '';
  var alertTimer = null, lastCommentAt = 0;
  var restartTimer = null;

  /* ---------- efeitos flutuantes ---------- */
  function fx(text, color, size) {
    var layer = $('#fxLayer');
    if (layer.children.length > 12) return;
    var el = document.createElement('div');
    el.className = 'fx';
    el.textContent = text;
    el.style.left = (30 + Math.random() * 40) + '%';
    el.style.top = (38 + Math.random() * 25) + '%';
    el.style.color = color || '#fff';
    el.style.fontSize = (size || 30) + 'px';
    layer.appendChild(el);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1150);
  }

  /* ---------- callbacks do jogo ---------- */
  game.onEat = function () {
    T.playSound('apple');
    var p = T.PROFILE_LIST[C().profile];
    if (p && p.particles) fx('+10 🍎', '#4ade80', 26);
  };
  game.onBomb = function () { T.playSound('bomb'); fx('💥 BOMBA!', '#f87171', 34); };
  game.onDie = function (livesLeft) {
    T.playSound('collision');
    fx(livesLeft > 0 ? ('💔 vidas: ' + livesLeft) : '💀 FIM DE JOGO', '#fca5a5', 32);
  };
  game.onGameOver = function () {
    T.playSound('defeat');
    showCustomAlert('🐍 Fim de jogo! Reiniciando…', 'Pontos: ' + game.score + ' · 🍎 ' + game.applesEaten, '#7f1d1d', 'middle', 'bounce', 4);
    clearTimeout(restartTimer);
    restartTimer = setTimeout(function () { hideEnd(); game.reset(); game.start(); }, 5000);
  };
  game.onWin = function () {
    T.playSound('victory');
    showCustomAlert('🏆 Tempo encerrado!', 'Pontos finais: ' + game.score, '#14532d', 'middle', 'pop', 5);
    clearTimeout(restartTimer);
    restartTimer = setTimeout(function () { hideEnd(); game.reset(); game.start(); }, 6000);
  };
  game.onEndLive = function () { /* overlay tratado em triggerEndLive */ };

  /* ---------- alertas ---------- */
  function fillText(tpl, ev, gift) {
    return String(tpl || '')
      .split('{user}').join((ev.user && ev.user.name) || 'anon')
      .split('{gift}').join((gift && gift.name) || ev.giftName || '')
      .split('{count}').join(String(ev.count || 1))
      .split('{text}').join(ev.text || '');
  }
  function showCustomAlert(main, sub, bg, position, animation, seconds) {
    var box = $('#alertBox'), inner = $('#alertInner');
    box.className = 'show ' + (position || 'top');
    inner.style.background = bg || '#7c3aed';
    inner.style.color = '#ffffff';
    inner.className = 'alert-inner anim-' + (animation || 'pop');
    inner.firstChild.textContent = main;
    $('#alertSub').textContent = sub || '';
    clearTimeout(alertTimer);
    alertTimer = setTimeout(function () { box.classList.remove('show'); }, (seconds || 4) * 1000);
  }
  function showAlert(cat, ev, gift) {
    var a = C().alerts[cat];
    if (!a || !a.enabled) return;
    var box = $('#alertBox'), inner = $('#alertInner');
    box.className = 'show ' + (a.position || 'top');
    inner.style.background = a.bg || '#7c3aed';
    inner.style.color = a.color || '#ffffff';
    inner.className = 'alert-inner anim-' + (a.animation || 'pop');
    inner.firstChild.textContent = fillText(a.text, ev, gift);
    $('#alertSub').textContent = '@' + ((ev.user && ev.user.name) || 'anon');
    if (a.sound) T.playSound(cat === 'rare' ? 'combo' : cat);
    clearTimeout(alertTimer);
    alertTimer = setTimeout(function () { box.classList.remove('show'); }, (a.duration || 4) * 1000);
  }

  /* ---------- presentes ---------- */
  function findGift(ev) {
    var gifts = C().gifts || [], i, g;
    for (i = 0; i < gifts.length; i++) { g = gifts[i]; if (ev.giftId && g.tiktokGiftId && String(g.tiktokGiftId) === String(ev.giftId)) return g; }
    for (i = 0; i < gifts.length; i++) { g = gifts[i]; if (ev.giftId && g.id === ev.giftId) return g; }
    for (i = 0; i < gifts.length; i++) { g = gifts[i]; if (ev.giftName && g.name === ev.giftName) return g; }
    return null;
  }
  function hideEnd() { $('#endOverlay').classList.remove('show'); }
  function triggerEndLive(ev, gift) {
    T.playSound('end');
    $('#endThanks').textContent = 'Obrigado, @' + ((ev.user && ev.user.name) || 'anon') + '! 🦁';
    $('#endOverlay').classList.add('show');
    game.endLive();
    clearTimeout(restartTimer);
  }
  function processEvent(ev) {
    if (!ev || !ev.type) return;
    if (ev.id) {
      if (seen.has(ev.id)) return;
      seen.add(ev.id);
      if (seen.size > 500) { var first = seen.values().next().value; seen.delete(first); }
    }
    if (ev.type === 'gift') {
      stats.gifts++; stats.coins += parseInt(ev.coins, 10) || 0;
      var gift = findGift(ev);
      if (!gift || !gift.enabled) { fx('🎁 ' + (ev.giftName || 'presente'), '#f9a8d4', 24); return; }
      if (game.status === 'ended') return;
      var count = Math.max(1, Math.min(999, parseInt(ev.count, 10) || 1));
      var totalCoins = (gift.coins || 0) * count;
      if (!ev.coins) { ev.coins = totalCoins; stats.coins += totalCoins; }
      if (gift.endLive) { triggerEndLive(ev, gift); return; }
      var apples = (gift.apples || 0) * count, bombs = (gift.bombs || 0) * count;
      if (apples) game.addApples(apples);
      if (bombs) game.addBombs(bombs);
      game.giftsApplied++;
      if (game.status === 'idle') game.start();
      var isCombo = count >= 3;
      var isRare = gift.rare || totalCoins >= 300;
      if (isCombo && C().alerts.combo.enabled) { T.playSound('combo'); showAlert('combo', ev, gift); }
      else if (isRare) showAlert('rare', ev, gift);
      else showAlert('gift', ev, gift);
      if (count >= 2) { var ct = $('#comboTag'); ct.textContent = '🔥 COMBO x' + count; ct.classList.add('show'); setTimeout(function () { ct.classList.remove('show'); }, 2200); }
      fx('🎁 +' + (apples ? apples + '🍎 ' : '') + (bombs ? bombs + '💣' : ''), '#f9a8d4', 30);
    } else if (ev.type === 'follow') {
      stats.followers++;
      showAlert('follower', ev, null);
    } else if (ev.type === 'share') {
      showAlert('share', ev, null);
    } else if (ev.type === 'comment') {
      var now = Date.now();
      if (now - lastCommentAt >= 2000) { lastCommentAt = now; showAlert('comment', ev, null); }
    } else if (ev.type === 'like') {
      fx('❤️', '#fda4af', 22);
    }
  }
  function enqueueEvent(ev) {
    queue.push(ev);
    if (processing) return;
    processing = true;
    (function next() {
      var ev = queue.shift();
      if (!ev) { processing = false; return; }
      try { processEvent(ev); } catch (e) { console.error('[live] erro no evento', e); }
      setTimeout(next, 180); // fila ritmada: combos nao travam o PC fraco
    })();
  }

  /* ---------- transporte: BroadcastChannel + WebSocket ---------- */
  T.busOn(function (msg) {
    if (!msg) return;
    if (msg.type === 'event') enqueueEvent(msg.event);
    else if (msg.type === 'command') onCommand(msg.command);
    else if (msg.type === 'media-changed') { refreshVideoSource(true); }
  });
  function onCommand(cmd) {
    if (cmd === 'start') game.start();
    else if (cmd === 'restart') { hideEnd(); game.reset(); game.start(); }
    else if (cmd === 'pause-toggle') {
      game.cfg.paused = !game.cfg.paused;
      if (game.cfg.paused) game.setPaused(true); else game.setPaused(false);
    } else if (cmd === 'demo-toggle') { /* cfg ja vem do Admin */ }
  }
  var ws = null, wsRetry = 0;
  function serverBase() {
    var u = (C().connection.serverUrl || '').trim().replace(/\/$/, '');
    return u || location.origin;
  }
  function connectWS() {
    var base = serverBase();
    var proto = base.indexOf('https://') === 0 ? 'wss://' : (base.indexOf('http://') === 0 ? 'ws://' : location.protocol + '//');
    var host = base.replace(/^https?:\/\//, '');
    var key = C().connection.clientKey || '';
    var url = proto + host + '/ws' + (key ? ('?key=' + encodeURIComponent(key)) : '');
    try { ws = new WebSocket(url); } catch (e) { scheduleWs(); return; }
    ws.onopen = function () { wsRetry = 0; console.log('[live] WebSocket conectado'); };
    ws.onmessage = function (ev) {
      var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (msg && msg.type === 'event') enqueueEvent(msg.event);
    };
    ws.onclose = function () { ws = null; scheduleWs(); };
    ws.onerror = function () { try { ws.close(); } catch (e) {} };
  }
  function scheduleWs() {
    wsRetry = Math.min(wsRetry + 1, 6);
    setTimeout(connectWS, Math.min(15000, 1000 * Math.pow(2, wsRetry - 1)));
  }
  /* reconecta se a URL/chave mudarem nas configuracoes */
  var lastWsKey = '';
  function maybeReconnectWs() {
    var k = serverBase() + '|' + (C().connection.clientKey || '');
    if (k === lastWsKey) return;
    lastWsKey = k;
    if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} ws = null; }
    connectWS();
  }

  /* ---------- aplicacao da configuracao ---------- */
  function scale() { return stage.clientWidth / 720 || 1; }
  function renderTexts() {
    var layer = $('#textsLayer'); layer.innerHTML = '';
    var s = scale();
    (C().live.texts || []).forEach(function (t, idx) {
      if (!t.visible) return;
      var el = document.createElement('div');
      el.className = 'lay';
      el.textContent = t.text;
      if (t.y < 64) t.y = 64; // nunca atras dos pills do HUD
      el.style.left = (t.x * s) + 'px';
      el.style.top = (t.y * s) + 'px';
      el.style.fontSize = Math.max(8, t.size * s) + 'px';
      el.style.color = t.color || '#fff';
      el.dataset.textIndex = idx;
      layer.appendChild(el);
      if (isEditing) attachDrag(el, t, true);
    });
  }
  var videoEl = $('#liveVideo'), videoWrap = $('#videoWrap');
  var currentVideoUrl = null, currentStream = null, loadedFileId = '__none__', loadedCameraId = '__none__';
  function refreshVideoSource(force) {
    var v = C().live.video;
    if (v.source !== 'file') { if (currentVideoUrl) { /* mantem ultimo frame ate trocar */ } }
    if (v.source === 'file' && v.fileId) {
      if (force || loadedFileId !== v.fileId) {
        loadedFileId = v.fileId;
        T.idbGet('video:' + v.fileId).then(function (blob) {
          if (!blob) return;
          if (currentVideoUrl) URL.revokeObjectURL(currentVideoUrl);
          currentVideoUrl = URL.createObjectURL(blob);
          videoEl.src = currentVideoUrl;
          videoEl.srcObject = null; loadedCameraId = '__none__';
          if (currentStream) { currentStream.getTracks().forEach(function (t) { t.stop(); }); currentStream = null; }
          videoEl.play().catch(function () {});
        });
      }
    } else if (v.source === 'camera') {
      var camId = v.cameraId || '';
      if (force || loadedCameraId !== camId) {
        loadedCameraId = camId;
        if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { fx('📷 câmera não suportada aqui', '#fca5a5', 22); return; }
        var cons = { video: camId ? { deviceId: { exact: camId } } : true, audio: false };
        navigator.mediaDevices.getUserMedia(cons).then(function (stream) {
          currentStream = stream;
          videoEl.srcObject = stream; loadedFileId = '__none__';
          videoEl.play().catch(function () {});
        }).catch(function (e) { fx('📷 erro câmera: ' + e.name, '#fca5a5', 20); });
      }
    }
  }
  function applyVideo() {
    var v = C().live.video, s = scale();
    var show = v.visible && v.source !== 'none';
    videoWrap.style.display = show ? 'block' : 'none';
    if (!show) return;
    videoWrap.style.left = (v.x * s) + 'px';
    videoWrap.style.top = (v.y * s) + 'px';
    videoWrap.style.width = (v.w * s) + 'px';
    videoWrap.style.height = (v.h * s) + 'px';
    videoWrap.style.opacity = v.opacity;
    videoEl.style.objectFit = v.fit || 'cover';
    videoEl.loop = !!v.loop;
    videoEl.playbackRate = v.rate || 1;
    videoEl.volume = v.volume || 0;
    videoEl.muted = (v.volume || 0) <= 0;
    refreshVideoSource(false);
  }
  function attachDrag(el, obj, isText) {
    el.addEventListener('pointerdown', function (ev) {
      ev.preventDefault();
      var s = scale(), startX = ev.clientX, startY = ev.clientY, ox = obj.x, oy = obj.y;
      function move(e2) {
        obj.x = Math.round(Math.max(0, Math.min(isText ? 720 : 720, ox + (e2.clientX - startX) / s)));
        obj.y = Math.round(Math.max(0, Math.min(1280, oy + (e2.clientY - startY) / s)));
        if (isText) { el.style.left = (obj.x * s) + 'px'; el.style.top = (obj.y * s) + 'px'; }
        else applyVideo();
      }
      function up() {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', up);
        T.saveConfig('live');
      }
      document.addEventListener('pointermove', move);
      document.addEventListener('pointerup', up);
    });
  }
  if (isEditing) attachDrag(videoWrap, C().live.video, false);

  function loadBg() {
    var k = C().visual.bgImageKey || '';
    if (k === bgKeyLoaded) return;
    bgKeyLoaded = k; bgImageObj = null;
    if (!k) return;
    T.idbGet(k).then(function (blob) {
      if (!blob) return;
      var img = new Image();
      img.onload = function () { bgImageObj = img; };
      img.src = URL.createObjectURL(blob);
    });
  }
  var musicAudio = null;
  function refreshMusic() {
    var id = C().audio.musicId || '';
    if (id && !musicAudio) {
      T.idbGet('sound:music').then(function (blob) {
        if (!blob) return;
        musicAudio = new Audio(URL.createObjectURL(blob));
        musicAudio.loop = true;
        musicAudio.play().catch(function () { /* autoplay: comeca no 1o clique */ });
      });
    }
    if (musicAudio) {
      var vol = (C().audio.volume.music || 0) * (C().audio.master || 0);
      musicAudio.volume = C().audio.muted.all || C().audio.muted.music ? 0 : Math.min(1, vol);
    }
  }
  function applyConfig() {
    var cfg = C();
    game.cfg = cfg.gameplay;
    stage.style.background = cfg.live.frameColor || '#0b1220';
    $('#hud').style.display = cfg.live.showHud ? 'flex' : 'none';
    document.body.classList.toggle('paused', !!(cfg.gameplay.paused || game.status === 'paused'));
    renderTexts();
    applyVideo();
    loadBg();
    refreshMusic();
    maybeReconnectWs();
    ['apple', 'bomb', 'collision', 'victory', 'defeat', 'follower', 'gift', 'combo', 'share', 'comment', 'end'].forEach(function (c) { T.warmSoundCache(c); });
  }
  T.onConfigChange(function () { applyConfig(); });

  /* ---------- HUD / stats ---------- */
  var hudCache = {};
  function setHud(id, v) { if (hudCache[id] !== v) { hudCache[id] = v; var el = $(id); if (el) el.textContent = v; } }
  function statusLabel() {
    if (game.status === 'playing') return '▶ Jogando';
    if (game.status === 'paused') return '⏸ Pausado';
    if (game.status === 'gameover') return '💀 Fim de jogo';
    if (game.status === 'ended') return '🦁 Encerrada';
    return 'Aguardando…';
  }
  function pushStats() {
    document.body.classList.toggle('paused', !!(C().gameplay.paused || game.status === 'paused'));
    setHud('#hudScore', game.score);
    setHud('#hudApples', game.applesEaten);
    setHud('#hudLives', Math.max(0, game.lives));
    setHud('#hudLevel', game.level);
    T.busSend({
      type: 'stats',
      stats: {
        status: game.status, statusLabel: statusLabel(), score: game.score, applesEaten: game.applesEaten,
        bombsInField: game.bombs.length, lives: Math.max(0, game.lives), level: game.level,
        gifts: stats.gifts, coins: stats.coins, followers: stats.followers
      }
    });
  }
  setInterval(pushStats, 500);

  /* ---------- loop principal (logica x renderizacao) ---------- */
  var lastTs = null, lastDraw = 0;
  function loop(ts) {
    requestAnimationFrame(loop);
    if (lastTs == null) lastTs = ts;
    var dt = Math.min(250, ts - lastTs);
    lastTs = ts;
    if (!document.hidden) game.update(dt); // RAF ja pausa em background; dt capado evita salto
    var profile = T.PROFILE_LIST[C().profile] || T.PROFILE_LIST.ultra;
    if (ts - lastDraw >= 1000 / profile.fps) {
      lastDraw = ts;
      if (!document.hidden) window.SnakeEngine.draw(ctx, game, C().visual, profile, bgImageObj, canvas.width, canvas.height);
    }
  }

  /* ---------- interacao do oyente / teclado ---------- */
  function firstGesture() {
    T.ensureAudio();
    if (musicAudio && musicAudio.paused) musicAudio.play().catch(function () {});
    if (!videoEl.muted && videoEl.paused) videoEl.play().catch(function () {});
  }
  document.addEventListener('pointerdown', firstGesture, { once: false });
  window.addEventListener('keydown', function (ev) {
    firstGesture();
    if (C().gameplay.mode !== 'manual') return;
    var d = { ArrowUp: window.SnakeEngine.DIRS.up, ArrowDown: window.SnakeEngine.DIRS.down, ArrowLeft: window.SnakeEngine.DIRS.left, ArrowRight: window.SnakeEngine.DIRS.right, w: window.SnakeEngine.DIRS.up, s: window.SnakeEngine.DIRS.down, a: window.SnakeEngine.DIRS.left, d: window.SnakeEngine.DIRS.right };
    if (d[ev.key]) { ev.preventDefault(); game.setDirection(d[ev.key]); }
  });
  window.addEventListener('resize', function () { renderTexts(); applyVideo(); });

  /* ---------- init ---------- */
  applyConfig();
  if (C().gameplay.mode === 'manual') { /* comeca parada ate a 1a direcao */ }
  else game.start();
  T.busSend({ type: 'live-hello', info: location.href });
  requestAnimationFrame(loop); // WebSocket ja conectado via applyConfig()
})();
