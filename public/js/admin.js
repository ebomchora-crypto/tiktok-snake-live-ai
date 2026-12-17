'use strict';
/* Admin - Central de Controle (vanilla JS, sem libs) */
(function () {
  var T = window.TSL;
  function C() { return T.getConfig(); }
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'); }
  function clampNum(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ============ navegacao por secoes ============ */
  var TITLES = { dashboard: 'Dashboard', jogo: 'Jogo', editor: 'Editor Visual', presentes: 'Presentes', gameplay: 'Gameplay', videos: 'Vídeos', audio: 'Áudio', alertas: 'Alertas', conexoes: 'Conexões', 'live-studio': 'Live Studio', config: 'Configurações' };
  var currentSection = 'dashboard', previewLoaded = false;
  function showSection(id) {
    currentSection = id;
    $$('.navitem').forEach(function (n) { n.classList.toggle('active', n.dataset.section === id); });
    $$('.panel').forEach(function (p) { p.classList.toggle('active', p.id === 'sec-' + id); });
    $('#pageTitle').textContent = TITLES[id] || id;
    if (id === 'live-studio' && !previewLoaded) {
      previewLoaded = true;
      $('#livePreview').src = '/live?_preview=1';
    }
    if (id === 'config') updateStorageInfo();
    window.scrollTo(0, 0);
  }
  $$('.navitem').forEach(function (n) { n.addEventListener('click', function () { showSection(n.dataset.section); }); });

  /* ============ bindings genericos [data-cfg] ============ */
  function cfgVal(path) { return T.getPath(C(), path); }
  function setCfgVal(path, val) { T.setPath(C(), path, val); T.saveConfig('admin'); syncOutputs(path); }
  function syncOutputs(path) {
    var v = cfgVal(path);
    $$('[data-out="' + path + '"]').forEach(function (o) { o.textContent = (typeof v === 'number') ? Math.round(v * 100) / 100 : v; });
  }
  function refreshBindings() {
    $$('[data-cfg]').forEach(function (el) {
      if (el === document.activeElement) return; // nao atrapalha quem digita
      var path = el.dataset.cfg, v = cfgVal(path);
      if (v === undefined) return;
      var type = el.dataset.type || el.type || '';
      if (type === 'checkbox') el.checked = !!v;
      else el.value = (type === 'number' || el.tagName === 'SELECT') && typeof v === 'number' ? String(v) : v;
      syncOutputs(path);
    });
  }
  function bindStaticControls() {
    $$('[data-cfg]').forEach(function (el) {
      if (el.dataset.bound) return; el.dataset.bound = '1';
      var path = el.dataset.cfg;
      var evt = (el.tagName === 'SELECT' || el.type === 'checkbox' || el.type === 'color') ? 'change' : 'input';
      el.addEventListener(evt, function () {
        var cur = cfgVal(path), val;
        if (el.type === 'checkbox') val = el.checked;
        else if (el.dataset.type === 'number' || el.type === 'number' || el.type === 'range') val = parseFloat(el.value);
        else if (typeof cur === 'number') val = parseInt(el.value, 10);
        else val = el.value;
        if (typeof val === 'number' && isNaN(val)) return;
        setCfgVal(path, val);
        if (path === 'connection.serverUrl' || path === 'connection.clientKey') { /* reconectar sob demanda */ }
      });
    });
  }

  /* ============ logs ============ */
  function addLog(el, html) {
    if (!el) return;
    var div = document.createElement('div');
    var t = new Date();
    function p(n) { return (n < 10 ? '0' : '') + n; }
    div.innerHTML = '<span class="t">' + p(t.getHours()) + ':' + p(t.getMinutes()) + ':' + p(t.getSeconds()) + '</span> ' + html;
    el.appendChild(div);
    while (el.children.length > 120) el.removeChild(el.firstChild);
    el.scrollTop = el.scrollHeight;
  }
  function dashLog(html) { addLog($('#dashLog'), html); }
  function connLog(html) { addLog($('#connLog'), html); }

  /* ============ eventos / simulacao ============ */
  var localStats = { gifts: 0, coins: 0, followers: 0 };
  var liveStats = null, liveStatsAt = 0;
  function findGift(ev) {
    var gifts = C().gifts || [];
    for (var i = 0; i < gifts.length; i++) {
      var g = gifts[i];
      if (ev.giftId && g.tiktokGiftId && String(g.tiktokGiftId) === String(ev.giftId)) return g;
      if (ev.giftId && g.id === ev.giftId) return g;
    }
    for (var j = 0; j < gifts.length; j++) {
      if (ev.giftName && gifts[j].name === ev.giftName) return gifts[j];
    }
    return null;
  }
  function describeEvent(ev) {
    var u = esc((ev.user && ev.user.name) || 'anon');
    if (ev.type === 'gift') return '🎁 <span class="giftc">' + u + '</span> enviou <b>' + esc(ev.giftName || ev.giftId || 'presente') + '</b> x' + (ev.count || 1) + ' (' + (ev.coins || 0) + ' moedas)';
    if (ev.type === 'follow') return '➕ <b>' + u + '</b> seguiu a live';
    if (ev.type === 'share') return '↗ <b>' + u + '</b> compartilhou';
    if (ev.type === 'comment') return '💬 <b>' + u + '</b>: ' + esc(ev.text || '');
    if (ev.type === 'like') return '❤️ <b>' + u + '</b> curtiu';
    return esc(ev.type);
  }
  var ws = null, wsWanted = false, wsRetry = 0, wsTimer = null;
  function emitEvent(ev, fromServer) {
    if (!ev.id) ev.id = T.uid('ev');
    if (!ev.ts) ev.ts = Date.now();
    if (ev.type === 'gift') { localStats.gifts++; localStats.coins += (parseInt(ev.coins, 10) || 0); }
    if (ev.type === 'follow') localStats.followers++;
    dashLog(describeEvent(ev) + (ev.simulated ? ' <span class="t">(simulado)</span>' : ''));
    if (!fromServer) {
      T.busSend({ type: 'event', event: ev });
      if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify({ type: 'event', event: ev })); } catch (e) {} }
    } else {
      T.busSend({ type: 'event', event: ev }); // encaminha p/ Live (ela deduplica por id)
    }
    updateStatsDisplay();
  }
  function simUser() { return ($('#simUser') && $('#simUser').value.trim()) || 'espectador1'; }
  function simGift(gift) {
    var count = clampNum(parseInt(($('#simCount') || {}).value, 10) || 1, 1, 999);
    emitEvent({ type: 'gift', user: { id: 'sim-' + simUser(), name: simUser() }, giftId: gift.tiktokGiftId || gift.id, giftName: gift.name, count: count, coins: (gift.coins || 0) * count, simulated: true });
  }
  var COMMENTS = ['manda mais maçãs!!', 'a cobra tá impossível kkk', 'vai galáxia!', 'presente pra salvar ela', 'essa inteligência é braba'];
  var commentIdx = 0;
  $$('[data-sim]').forEach(function (b) {
    b.addEventListener('click', function () {
      var k = b.dataset.sim;
      if (k === 'follow') emitEvent({ type: 'follow', user: { id: 'sim-' + simUser(), name: simUser() }, simulated: true });
      else if (k === 'share') emitEvent({ type: 'share', user: { id: 'sim-' + simUser(), name: simUser() }, simulated: true });
      else emitEvent({ type: 'comment', user: { id: 'sim-' + simUser(), name: simUser() }, text: COMMENTS[commentIdx++ % COMMENTS.length], simulated: true });
    });
  });
  function renderSimGiftGrid() {
    var box = $('#simGiftGrid'); box.innerHTML = '';
    (C().gifts || []).filter(function (g) { return g.enabled; }).forEach(function (g) {
      var b = document.createElement('button');
      b.className = 'btn small' + (g.endLive ? ' danger' : '');
      b.textContent = (g.endLive ? '🦁 ' : '🎁 ') + g.name + ' · ' + g.coins + '🪙 → ' + (g.apples ? g.apples + '🍎 ' : '') + (g.bombs ? g.bombs + '💣' : '') + (g.endLive ? 'ENCERRA' : '');
      b.addEventListener('click', function () { simGift(g); });
      box.appendChild(b);
    });
  }

  /* ============ comandos rapidos p/ Live ============ */
  function sendCommand(cmd) {
    T.busSend({ type: 'command', command: cmd, ts: Date.now() });
    if (cmd === 'start') pvGame.start();
    if (cmd === 'restart') pvGame.reset();
    if (cmd === 'pause-toggle') pvGame.cfg.paused = !pvGame.cfg.paused;
  }
  $('#q-start').addEventListener('click', function () { sendCommand('start'); dashLog('▶ comando <b>iniciar</b> enviado'); });
  $('#q-pause').addEventListener('click', function () { sendCommand('pause-toggle'); dashLog('⏸ comando <b>pausar/continuar</b> enviado'); });
  $('#q-restart').addEventListener('click', function () { sendCommand('restart'); dashLog('↻ comando <b>reiniciar</b> enviado'); });
  $('#q-demo').addEventListener('click', function () {
    var mode = C().gameplay.mode === 'demo' ? 'ai' : 'demo';
    setCfgVal('gameplay.mode', mode); sendCommand('demo-toggle');
    dashLog('🤖 modo demonstração: <b>' + mode + '</b>');
  });
  $('#q-alerts').addEventListener('click', function () {
    var a = C().alerts, anyOn = Object.keys(a).some(function (k) { return a[k].enabled; });
    Object.keys(a).forEach(function (k) { a[k].enabled = !anyOn; });
    T.saveConfig('admin'); renderAlerts();
    dashLog('🔔 alertas ' + (!anyOn ? '<b>ligados</b>' : '<b>desligados</b>'));
  });
  $('#q-test-gift').addEventListener('click', function () {
    var enabled = (C().gifts || []).filter(function (g) { return g.enabled && !g.endLive; });
    if (enabled.length) simGift(enabled[Math.floor(Math.random() * enabled.length)]);
  });
  $('#topSimBtn').addEventListener('click', function () { showSection('jogo'); });
  function openLive(edit) {
    var url = '/live' + (edit ? '?edit=1' : '');
    var w = window.open(url, 'tsl-live', 'width=460,height=860,menubar=no,toolbar=no');
    if (w) { w.focus(); $('#liveWinStat').textContent = 'aberta ✔'; }
    else alert('Permitido pop-ups? A janela da Live foi bloqueada pelo navegador.');
  }
  $('#topOpenLive').addEventListener('click', function () { openLive(false); });
  $('#openLiveBtn').addEventListener('click', function () { openLive(false); });
  $('#openLiveEditBtn').addEventListener('click', function () { openLive(true); });
  $$('[data-goto]').forEach(function (b) { b.addEventListener('click', function () { showSection(b.dataset.goto); }); });
  var stepOpen = $('#stepOpenLive');
  if (stepOpen) stepOpen.addEventListener('click', function () { openLive(false); });
  var copyBtn = $('#copyLiveLink');
  if (copyBtn) copyBtn.addEventListener('click', function () {
    var link = location.origin.replace(/\/$/, '') + '/live';
    function done() { var old = copyBtn.textContent; copyBtn.textContent = 'Link copiado ✔'; setTimeout(function () { copyBtn.textContent = old; }, 1800); }
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(link).then(done).catch(function () { window.prompt('Copie o link da Live:', link); }); }
    else window.prompt('Copie o link da Live:', link);
  });

  /* ============ stats vindas da Live ============ */
  function setText(id, v) { var el = $('#' + id); if (el && el.textContent !== String(v)) el.textContent = v; }
  function updateStatsDisplay() {
    setText('st-gifts', localStats.gifts); setText('st-coins', localStats.coins); setText('st-followers', localStats.followers);
  }
  function applyLiveStats(s) {
    liveStats = s; liveStatsAt = Date.now();
    setText('st-game', s.statusLabel || s.status || '—');
    setText('st-score', s.score); setText('st-apples', s.applesEaten); setText('st-bombs', s.bombsInField);
    setText('st-lives', s.lives); setText('st-level', s.level);
    setText('st-gifts', s.gifts); setText('st-coins', s.coins); setText('st-followers', s.followers);
  }
  T.busOn(function (msg) {
    if (!msg) return;
    if (msg.type === 'stats') applyLiveStats(msg.stats);
    if (msg.type === 'live-hello') { $('#liveWinStat').textContent = 'aberta ✔'; dashLog('📺 Live Mode conectada (' + esc(msg.info || '') + ')'); }
  });
  setInterval(function () { // se Live fechar, volta aos contadores locais do Admin
    if (liveStats && Date.now() - liveStatsAt > 4000) { liveStats = null; $('#liveWinStat').textContent = '—'; updateStatsDisplay(); setText('st-game', 'sem Live aberta'); }
  }, 2000);

  /* ============ previa do jogo (Admin) ============ */
  var pvCanvas = $('#previewCanvas'), pvCtx = pvCanvas.getContext('2d');
  var pvGame = new window.SnakeEngine.Game(C().gameplay);
  var bgImageObj = null;
  function loadBgImage() {
    var k = C().visual.bgImageKey;
    $('#bgInfo').textContent = k ? 'Imagem ativa (IndexedDB: ' + k + '). Perfil Ultra ignora por economia de CPU.' : 'Nenhuma imagem (somente perfil não-Ultra exibe).';
    if (!k) { bgImageObj = null; return; }
    T.idbGet(k).then(function (blob) {
      if (!blob) return;
      var img = new Image(); img.onload = function () { bgImageObj = img; };
      img.src = URL.createObjectURL(blob);
    });
  }
  pvGame.onEat = function () { if (currentSection === 'jogo') T.playSound('apple'); };
  pvGame.onBomb = function () { if (currentSection === 'jogo') T.playSound('bomb'); };
  pvGame.onDie = function () { if (currentSection === 'jogo') T.playSound('collision'); };
  var lastHud = '';
  var lastPvDraw = 0;
  function pvHud() {
    var s = 'PONTOS ' + pvGame.score + ' · 🍎 ' + pvGame.applesEaten + ' · ❤️ ' + pvGame.lives + ' · NÍVEL ' + pvGame.level + ' · ' + pvGame.status;
    if (s !== lastHud) { lastHud = s; setText('pvHud', s); }
  }
  function pvLoop(ts) {
    requestAnimationFrame(pvLoop);
    if (currentSection !== 'jogo') return; // previa oculta = nao desenha (economia)
    pvGame.cfg = C().gameplay;
    var profile = T.PROFILE_LIST[C().profile] || T.PROFILE_LIST.ultra;
    var now = ts || 0;
    if (pvLoop._last == null) pvLoop._last = now;
    var dt = Math.min(250, now - pvLoop._last); pvLoop._last = now;
    pvGame.update(dt);
    if (now - lastPvDraw >= 1000 / profile.fps) {
      lastPvDraw = now;
      window.SnakeEngine.draw(pvCtx, pvGame, C().visual, profile, bgImageObj, pvCanvas.width, pvCanvas.height);
      pvHud();
    }
  }
  requestAnimationFrame(pvLoop);
  $('#pv-start').addEventListener('click', function () { pvGame.start(); });
  $('#pv-pause').addEventListener('click', function () { pvGame.setPaused(pvGame.status !== 'paused'); setCfgVal('gameplay.paused', pvGame.status === 'paused'); });
  $('#pv-restart').addEventListener('click', function () { pvGame.reset(); pvGame.start(); });
  pvCanvas.addEventListener('keydown', function (ev) {
    var d = { ArrowUp: window.SnakeEngine.DIRS.up, ArrowDown: window.SnakeEngine.DIRS.down, ArrowLeft: window.SnakeEngine.DIRS.left, ArrowRight: window.SnakeEngine.DIRS.right, w: window.SnakeEngine.DIRS.up, s: window.SnakeEngine.DIRS.down, a: window.SnakeEngine.DIRS.left, d: window.SnakeEngine.DIRS.right, W: window.SnakeEngine.DIRS.up, S: window.SnakeEngine.DIRS.down, A: window.SnakeEngine.DIRS.left, D: window.SnakeEngine.DIRS.right };
    if (d[ev.key]) { ev.preventDefault(); pvGame.setDirection(d[ev.key]); setCfgVal('gameplay.mode', 'manual'); refreshBindings(); }
  });

  /* ============ editor de presentes ============ */
  function renderGifts() {
    var tb = $('#giftsBody'); tb.innerHTML = '';
    (C().gifts || []).forEach(function (g, idx) {
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td><input type="checkbox" data-gf="enabled" data-gi="' + idx + '"' + (g.enabled ? ' checked' : '') + '></td>' +
        '<td><input type="text" data-gf="name" data-gi="' + idx + '" value="' + esc(g.name) + '" style="min-width:120px"></td>' +
        '<td><input type="text" data-gf="tiktokGiftId" data-gi="' + idx + '" value="' + esc(g.tiktokGiftId || '') + '" placeholder="(vazio = simulação)" style="min-width:130px"></td>' +
        '<td><input type="number" data-gf="coins" data-gi="' + idx + '" value="' + g.coins + '" min="0" style="width:86px"></td>' +
        '<td><input type="number" data-gf="apples" data-gi="' + idx + '" value="' + g.apples + '" min="0" style="width:76px"></td>' +
        '<td><input type="number" data-gf="bombs" data-gi="' + idx + '" value="' + g.bombs + '" min="0" style="width:76px"></td>' +
        '<td><input type="checkbox" data-gf="rare" data-gi="' + idx + '"' + (g.rare ? ' checked' : '') + '></td>' +
        '<td><input type="checkbox" data-gf="endLive" data-gi="' + idx + '"' + (g.endLive ? ' checked' : '') + '></td>' +
        '<td><button class="btn small danger" data-gdel="' + idx + '">Excluir</button> <button class="btn small" data-gtest="' + idx + '">Testar</button></td>';
      tb.appendChild(tr);
    });
    $$('#giftsBody [data-gf]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var gi = parseInt(inp.dataset.gi, 10), field = inp.dataset.gf, val;
        if (inp.type === 'checkbox') val = inp.checked;
        else if (inp.type === 'number') val = parseInt(inp.value, 10) || 0;
        else val = inp.value.trim();
        C().gifts[gi][field] = val;
        T.saveConfig('admin'); renderSimGiftGrid();
      });
    });
    $$('#giftsBody [data-gdel]').forEach(function (b) {
      b.addEventListener('click', function () {
        var gi = parseInt(b.dataset.gdel, 10);
        if (!confirm('Excluir o presente "' + C().gifts[gi].name + '"?')) return;
        C().gifts.splice(gi, 1); T.saveConfig('admin'); renderGifts(); renderSimGiftGrid();
      });
    });
    $$('#giftsBody [data-gtest]').forEach(function (b) {
      b.addEventListener('click', function () { simGift(C().gifts[parseInt(b.dataset.gtest, 10)]); showSection('jogo'); });
    });
  }
  $('#addGiftBtn').addEventListener('click', function () {
    var name = $('#ng-name').value.trim(); if (!name) { alert('Dê um nome ao presente.'); return; }
    C().gifts.push({ id: T.uid('gift'), name: name, tiktokGiftId: $('#ng-tid').value.trim(), coins: parseInt($('#ng-coins').value, 10) || 0, apples: parseInt($('#ng-apples').value, 10) || 0, bombs: parseInt($('#ng-bombs').value, 10) || 0, endLive: $('#ng-end').checked, rare: false, enabled: true });
    T.saveConfig('admin'); renderGifts(); renderSimGiftGrid();
    $('#ng-name').value = ''; $('#ng-tid').value = '';
    dashLog('🎁 presente <b>' + esc(name) + '</b> cadastrado');
  });
  $('#resetGiftsBtn').addEventListener('click', function () {
    if (!confirm('Restaurar a tabela padrão de 11 presentes? Suas edições serão perdidas.')) return;
    C().gifts = T.clone(T.GIFTS_DEFAULT); T.saveConfig('admin'); renderGifts(); renderSimGiftGrid();
  });

  /* ============ temas visuais ============ */
  function customThemes() { try { return JSON.parse(localStorage.getItem('tsl_custom_themes') || '{}'); } catch (e) { return {}; } }
  function saveCustomThemes(o) { try { localStorage.setItem('tsl_custom_themes', JSON.stringify(o)); } catch (e) {} }
  function themePreview(t) { return 'background:linear-gradient(135deg,' + t.boardBg + ' 55%,' + t.snakeBody + ')'; }
  function applyTheme(name, data) {
    var v = C().visual;
    Object.keys(data).forEach(function (k) { if (k !== 'theme') v[k] = data[k]; });
    v.theme = name; v.custom = (name.indexOf('custom:') === 0) ? (v.custom || {}) : (v.custom || {});
    T.saveConfig('admin'); refreshBindings(); renderThemes(); loadBgImage();
  }
  function renderThemes() {
    var grid = $('#themeGrid'); grid.innerHTML = '';
    var current = C().visual.theme;
    Object.keys(T.THEMES).forEach(function (name) {
      var t = T.THEMES[name];
      var b = document.createElement('button');
      b.className = 'theme-card' + (current === name ? ' sel' : '');
      b.innerHTML = '<div class="prev" style="' + themePreview(t) + '"></div><b>' + esc(t.label) + '</b>';
      b.addEventListener('click', function () { applyTheme(name, T.clone(t)); dashLog('🎨 tema <b>' + esc(t.label) + '</b> aplicado'); });
      grid.appendChild(b);
    });
    var customs = customThemes(), names = Object.keys(customs);
    $('#customThemeList').innerHTML = names.length ? '' : 'Nenhum tema próprio salvo ainda.';
    names.forEach(function (name) {
      var row = document.createElement('div');
      row.className = 'rowline'; row.style.marginTop = '6px';
      row.innerHTML = '<span style="flex:1">⭐ <b>' + esc(name) + '</b></span>';
      var use = document.createElement('button'); use.className = 'btn small'; use.textContent = 'Aplicar';
      use.addEventListener('click', function () { applyTheme('custom:' + name, T.clone(customs[name])); });
      var del = document.createElement('button'); del.className = 'btn small danger'; del.textContent = 'Excluir';
      del.addEventListener('click', function () { var all = customThemes(); delete all[name]; saveCustomThemes(all); renderThemes(); });
      row.appendChild(use); row.appendChild(del);
      $('#customThemeList').appendChild(row);
    });
  }
  $('#saveCustomTheme').addEventListener('click', function () {
    var name = $('#customThemeName').value.trim();
    if (!name) { alert('Dê um nome ao tema.'); return; }
    var all = customThemes(); var v = T.clone(C().visual); delete v.theme; delete v.custom; delete v.bgImageKey;
    all[name] = v; saveCustomThemes(all); renderThemes();
    dashLog('⭐ tema próprio <b>' + esc(name) + '</b> salvo');
  });
  $('#deleteCustomTheme').addEventListener('click', function () { $('#customThemeName').scrollIntoView(); alert('Use o botão Excluir ao lado do tema na lista de temas próprios.'); });
  $('#bgUpload').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    T.idbSet('bg:image', f).then(function () { setCfgVal('visual.bgImageKey', 'bg:image'); loadBgImage(); dashLog('🖼️ fundo do tabuleiro atualizado'); });
  });
  $('#bgRemove').addEventListener('click', function () { T.idbDel('bg:image').then(function () { setCfgVal('visual.bgImageKey', ''); loadBgImage(); }); });

  /* ============ videos / camera / textos ============ */
  function videoIndex() { return T.idbGet('videos:index').then(function (v) { return Array.isArray(v) ? v : []; }); }
  function saveVideoIndex(list) { return T.idbSet('videos:index', list); }
  var camStream = null;
  function renderVideos() {
    videoIndex().then(function (list) {
      var box = $('#videoList'); box.innerHTML = '';
      var sel = $('#videoSelect'); sel.innerHTML = '<option value="">— nenhum —</option>';
      list.forEach(function (v) {
        var opt = document.createElement('option'); opt.value = v.id; opt.textContent = v.name;
        if (v.id === C().live.video.fileId) opt.selected = true;
        sel.appendChild(opt);
        var row = document.createElement('div'); row.className = 'rowline'; row.style.marginTop = '6px';
        row.innerHTML = '<span style="flex:1">🎬 <b>' + esc(v.name) + '</b> <span style="color:var(--mut)">(' + Math.round((v.size || 0) / 1024) + ' KB)</span></span>';
        var use = document.createElement('button'); use.className = 'btn small'; use.textContent = 'Usar na Live';
        use.addEventListener('click', function () { setCfgVal('live.video.fileId', v.id); setCfgVal('live.video.source', 'file'); setCfgVal('live.video.visible', true); refreshBindings(); T.busSend({ type: 'media-changed', ts: Date.now() }); });
        var del = document.createElement('button'); del.className = 'btn small danger'; del.textContent = 'Excluir';
        del.addEventListener('click', function () {
          T.idbDel('video:' + v.id).then(function () {
            return videoIndex().then(function (l2) { return saveVideoIndex(l2.filter(function (x) { return x.id !== v.id; })); });
          }).then(function () {
            if (C().live.video.fileId === v.id) setCfgVal('live.video.fileId', '');
            renderVideos(); T.busSend({ type: 'media-changed', ts: Date.now() });
          });
        });
        row.appendChild(use); row.appendChild(del); box.appendChild(row);
      });
      if (!list.length) box.innerHTML = '<div class="hint">Nenhum vídeo enviado.</div>';
    });
  }
  $('#videoUpload').addEventListener('change', function () {
    var files = Array.prototype.slice.call(this.files || []); if (!files.length) return;
    videoIndex().then(function (list) {
      var chain = Promise.resolve();
      files.forEach(function (f) {
        var id = T.uid('vid');
        chain = chain.then(function () { return T.idbSet('video:' + id, f).then(function () { list.push({ id: id, name: f.name, size: f.size }); }); });
      });
      return chain.then(function () { return saveVideoIndex(list); });
    }).then(function () { renderVideos(); this.value = ''; }).catch(function (e) { alert('Erro ao salvar vídeo: ' + e.message); });
  });
  $('#videoSelect').addEventListener('change', function () { setCfgVal('live.video.fileId', this.value); T.busSend({ type: 'media-changed', ts: Date.now() }); });
  function refreshCameras() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) { alert('Câmeras não suportadas neste navegador/contexto (use HTTPS ou localhost).'); return; }
    navigator.mediaDevices.enumerateDevices().then(function (devs) {
      var sel = $('#cameraSelect'); sel.innerHTML = '<option value="">— padrão —</option>';
      devs.filter(function (d) { return d.kind === 'videoinput'; }).forEach(function (d, i) {
        var o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || ('Câmera ' + (i + 1));
        if (d.deviceId === C().live.video.cameraId) o.selected = true;
        sel.appendChild(o);
      });
    }).catch(function (e) { dashLog('📷 erro ao listar câmeras: ' + esc(e.message)); });
  }
  $('#refreshCameras').addEventListener('click', refreshCameras);
  $('#cameraSelect').addEventListener('change', function () { setCfgVal('live.video.cameraId', this.value); T.busSend({ type: 'media-changed', ts: Date.now() }); });
  $('#testCamera').addEventListener('click', function () {
    var pv = $('#camPreview');
    if (camStream) { camStream.getTracks().forEach(function (t) { t.stop(); }); camStream = null; pv.style.display = 'none'; this.textContent = '📷 Testar câmera aqui'; return; }
    var cons = { video: C().live.video.cameraId ? { deviceId: { exact: C().live.video.cameraId } } : true, audio: false };
    navigator.mediaDevices.getUserMedia(cons).then(function (s) {
      camStream = s; pv.srcObject = s; pv.style.display = 'block';
      document.getElementById('testCamera').textContent = '⏹ Parar teste';
      refreshCameras();
    }).catch(function (e) { alert('Não foi possível abrir a câmera: ' + e.message + ' (permissão/contexto HTTPS)'); });
  });
  function renderLiveTexts() {
    var box = $('#liveTexts'); box.innerHTML = '';
    (C().live.texts || []).forEach(function (t, idx) {
      var row = document.createElement('div'); row.className = 'rowline'; row.style.marginBottom = '6px';
      row.innerHTML =
        '<input type="checkbox" data-tf="visible" data-ti="' + idx + '"' + (t.visible ? ' checked' : '') + ' title="visível">' +
        '<input type="text" data-tf="text" data-ti="' + idx + '" value="' + esc(t.text) + '" style="flex:3">' +
        '<input type="number" data-tf="x" data-ti="' + idx + '" value="' + t.x + '" min="0" max="720" style="flex:1" title="X">' +
        '<input type="number" data-tf="y" data-ti="' + idx + '" value="' + t.y + '" min="0" max="1280" style="flex:1" title="Y">' +
        '<input type="number" data-tf="size" data-ti="' + idx + '" value="' + t.size + '" min="10" max="90" style="flex:1" title="Tamanho">' +
        '<input type="color" data-tf="color" data-ti="' + idx + '" value="' + esc(t.color || '#ffffff') + '" style="flex:1">';
      var del = document.createElement('button'); del.className = 'btn small danger'; del.textContent = '✕';
      del.addEventListener('click', function () { C().live.texts.splice(idx, 1); T.saveConfig('admin'); renderLiveTexts(); });
      row.appendChild(del); box.appendChild(row);
    });
    $$('#liveTexts [data-tf]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var ti = parseInt(inp.dataset.ti, 10), f = inp.dataset.tf;
        var val = inp.type === 'checkbox' ? inp.checked : (inp.type === 'number' ? parseFloat(inp.value) || 0 : inp.value);
        C().live.texts[ti][f] = val; T.saveConfig('admin');
      });
    });
  }
  $('#addTextBtn').addEventListener('click', function () {
    C().live.texts.push({ id: T.uid('txt'), text: 'Novo texto da live', x: 16, y: 900, size: 26, color: '#ffffff', visible: true });
    T.saveConfig('admin'); renderLiveTexts();
  });

  /* ============ audio ============ */
  var SOUND_CATS = [
    ['apple', '🍎 Maçãs'], ['bomb', '💣 Bombas'], ['collision', '💥 Colisões'], ['victory', '🏆 Vitória'], ['defeat', '😵 Derrota'],
    ['follower', '➕ Seguidores'], ['gift', '🎁 Presentes'], ['combo', '🔥 Combos'], ['share', '↗ Compartilhamentos'], ['comment', '💬 Comentários'], ['end', '🦁 Encerramento (Leão)']
  ];
  function renderAudioTable() {
    var box = $('#audioTable'); box.innerHTML = '';
    var tbl = document.createElement('table');
    tbl.innerHTML = '<thead><tr><th>Categoria</th><th>Volume</th><th>Mudo</th><th>Arquivo (MP3/WAV/OGG)</th><th></th></tr></thead>';
    var tb = document.createElement('tbody');
    SOUND_CATS.forEach(function (pair) {
      var cat = pair[0];
      var tr = document.createElement('tr');
      tr.innerHTML =
        '<td style="white-space:nowrap"><b>' + pair[1] + '</b> <span class="hint" data-sound-status="' + cat + '"></span></td>' +
        '<td><input type="range" min="0" max="1" step="0.05" data-avol="' + cat + '" value="' + (C().audio.volume[cat] !== undefined ? C().audio.volume[cat] : 0.7) + '" style="min-width:110px"></td>' +
        '<td><input type="checkbox" data-amute="' + cat + '"' + (C().audio.muted[cat] ? ' checked' : '') + '></td>' +
        '<td><input type="file" accept="audio/*" data-afile="' + cat + '"></td>' +
        '<td style="white-space:nowrap"><button class="btn small" data-atest="' + cat + '">▶ Testar</button> <button class="btn small danger" data-arm="' + cat + '">Remover</button></td>';
      tb.appendChild(tr);
    });
    tbl.appendChild(tb); box.appendChild(tbl);
    $$('#audioTable [data-avol]').forEach(function (r) {
      r.addEventListener('input', function () { C().audio.volume[r.dataset.avol] = parseFloat(r.value); T.saveConfig('admin'); });
    });
    $$('#audioTable [data-amute]').forEach(function (c) {
      c.addEventListener('change', function () { C().audio.muted[c.dataset.amute] = c.checked; T.saveConfig('admin'); });
    });
    $$('#audioTable [data-afile]').forEach(function (f) {
      f.addEventListener('change', function () {
        var cat = f.dataset.afile, file = f.files && f.files[0]; if (!file) return;
        T.idbSet('sound:' + cat, file).then(function () { T.invalidateSound(cat); return T.warmSoundCache(cat); }).then(function () { refreshSoundStatus(); T.playSound(cat); dashLog('🔊 som de <b>' + cat + '</b> atualizado'); });
      });
    });
    $$('#audioTable [data-atest]').forEach(function (b) { b.addEventListener('click', function () { T.ensureAudio(); T.playSound(b.dataset.atest); }); });
    $$('#audioTable [data-arm]').forEach(function (b) {
      b.addEventListener('click', function () { var cat = b.dataset.arm; T.idbDel('sound:' + cat).then(function () { T.invalidateSound(cat); refreshSoundStatus(); }); });
    });
    refreshSoundStatus();
    $('#muteAll').checked = !!C().audio.muted.all;
  }
  function refreshSoundStatus() {
    SOUND_CATS.forEach(function (pair) {
      var el = $('[data-sound-status="' + pair[0] + '"]'); if (!el) return;
      T.idbGet('sound:' + pair[0]).then(function (blob) { el.textContent = blob ? '· 📁 arquivo enviado' : '· sintetizado'; });
    });
  }
  $('#muteAll').addEventListener('change', function () { C().audio.muted.all = this.checked; T.saveConfig('admin'); });
  $('#musicUpload').addEventListener('change', function () {
    var f = this.files && this.files[0]; if (!f) return;
    T.idbSet('sound:music', f).then(function () { setCfgVal('audio.musicId', 'sound:music'); T.busSend({ type: 'media-changed', ts: Date.now() }); dashLog('🎵 música de fundo atualizada'); });
  });
  $('#clearSoundsBtn').addEventListener('click', function () {
    if (!confirm('Remover todos os arquivos de som enviados? Voltará ao som sintetizado.')) return;
    var chain = Promise.resolve();
    SOUND_CATS.concat([['music', '']]).forEach(function (p) { chain = chain.then(function () { return T.idbDel('sound:' + p[0]); }).then(function () { T.invalidateSound(p[0]); }); });
    chain.then(function () { setCfgVal('audio.musicId', ''); refreshSoundStatus(); });
  });

  /* ============ alertas ============ */
  var ALERT_DEFS = [
    ['follower', '➕ Novo seguidor'], ['gift', '🎁 Presente'], ['rare', '💎 Presente raro/alto valor'],
    ['combo', '🔥 Combo'], ['share', '↗ Compartilhamento'], ['comment', '💬 Comentário']
  ];
  var ANIMATIONS = ['pop', 'bounce', 'slide', 'fade'];
  function renderAlerts() {
    var box = $('#alertsEditor'); box.innerHTML = '';
    ALERT_DEFS.forEach(function (pair) {
      var cat = pair[0], a = C().alerts[cat];
      var card = document.createElement('div');
      card.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:12px;background:#0d1428';
      var posOpts = ['top', 'middle', 'bottom'].map(function (p) { return '<option value="' + p + '"' + (a.position === p ? ' selected' : '') + '>' + p + '</option>'; }).join('');
      var animOpts = ANIMATIONS.map(function (p) { return '<option value="' + p + '"' + (a.animation === p ? ' selected' : '') + '>' + p + '</option>'; }).join('');
      card.innerHTML =
        '<div class="rowline"><b style="flex:2">' + pair[1] + '</b>' +
        '<label>Ativo <input type="checkbox" data-al="' + cat + '" data-af="enabled"' + (a.enabled ? ' checked' : '') + '></label>' +
        '<label>Som <input type="checkbox" data-al="' + cat + '" data-af="sound"' + (a.sound ? ' checked' : '') + '></label>' +
        '<button class="btn small" data-altest="' + cat + '" style="flex:0 0 auto">▶ Testar alerta</button></div>' +
        '<div class="grid" style="margin-top:8px">' +
        '<div style="grid-column:span 2"><label class="f">Texto</label><input type="text" data-al="' + cat + '" data-af="text" value="' + esc(a.text) + '"></div>' +
        '<div><label class="f">Duração (seg)</label><input type="number" min="1" max="15" data-al="' + cat + '" data-af="duration" value="' + a.duration + '"></div>' +
        '<div><label class="f">Posição</label><select data-al="' + cat + '" data-af="position">' + posOpts + '</select></div>' +
        '<div><label class="f">Animação</label><select data-al="' + cat + '" data-af="animation">' + animOpts + '</select></div>' +
        '<div><label class="f">Cor do texto</label><input type="color" data-al="' + cat + '" data-af="color" value="' + esc(a.color || '#ffffff') + '"></div>' +
        '<div><label class="f">Cor de fundo</label><input type="color" data-al="' + cat + '" data-af="bg" value="' + esc(a.bg || '#7c3aed') + '"></div>' +
        '<div><label class="f">Moedas mín. (raro)</label><input type="number" min="0" data-al="' + cat + '" data-af="minCoins" value="' + (a.minCoins || 0) + '"></div>' +
        '</div>';
      box.appendChild(card);
    });
    $$('#alertsEditor [data-al]').forEach(function (inp) {
      inp.addEventListener('change', function () {
        var cat = inp.dataset.al, f = inp.dataset.af;
        var val = inp.type === 'checkbox' ? inp.checked : (inp.type === 'number' ? parseFloat(inp.value) || 0 : inp.value);
        C().alerts[cat][f] = val; T.saveConfig('admin');
      });
    });
    $$('#alertsEditor [data-altest]').forEach(function (b) {
      b.addEventListener('click', function () {
        var cat = b.dataset.altest, u = simUser();
        if (cat === 'follower') emitEvent({ type: 'follow', user: { id: 'sim-' + u, name: u }, simulated: true });
        else if (cat === 'share') emitEvent({ type: 'share', user: { id: 'sim-' + u, name: u }, simulated: true });
        else if (cat === 'comment') emitEvent({ type: 'comment', user: { id: 'sim-' + u, name: u }, text: 'teste de alerta!', simulated: true });
        else { var g = (C().gifts || []).filter(function (x) { return x.enabled; })[cat === 'rare' ? 8 : 3] || (C().gifts || [])[3]; simGift(g); }
      });
    });
  }

  /* ============ conexao WebSocket (Render) ============ */
  function serverBase() {
    var u = (C().connection.serverUrl || '').trim().replace(/\/$/, '');
    if (u) return u;
    return location.origin;
  }
  function wsUrl() {
    var base = serverBase();
    var proto = base.indexOf('https://') === 0 ? 'wss://' : (base.indexOf('http://') === 0 ? 'ws://' : location.protocol + '//');
    var host = base.replace(/^https?:\/\//, '');
    var key = C().connection.clientKey || '';
    return proto + host + '/ws' + (key ? ('?key=' + encodeURIComponent(key)) : '');
  }
  function setConnUi(ok, txt) {
    $('#connDot').className = 'dot' + (ok ? ' ok' : '');
    $('#sideConnDot').className = 'dot' + (ok ? ' ok' : '');
    $('#connStatusTxt').textContent = txt;
    $('#sideConnTxt').textContent = ok ? 'Render: conectado' : 'Render: desconectado';
    $('#connToggle').textContent = ok ? '🔌 Desconectar' : '🔌 Conectar';
    setText('st-conn', txt);
    var scd = $('#stepConnDot'), sct = $('#stepConnTxt');
    if (scd) scd.className = 'dot' + (ok ? ' ok' : '');
    if (sct) sct.textContent = ok ? 'conectado' : 'desconectado';
  }
  function connectWS() {
    disconnectWS(true);
    wsWanted = true;
    var url = wsUrl();
    connLog('conectando em ' + esc(url.replace(/key=[^&]*/, 'key=***')));
    try { ws = new WebSocket(url); } catch (e) { connLog('❌ URL inválida: ' + esc(e.message)); scheduleReconnect(); return; }
    ws.onopen = function () {
      wsRetry = 0; setConnUi(true, 'conectado');
      connLog('✅ WebSocket conectado ao servidor de eventos');
      dashLog('🌐 conectado ao Render');
      try { ws.send(JSON.stringify({ type: 'ping' })); } catch (e) {}
    };
    ws.onmessage = function (ev) {
      var msg; try { msg = JSON.parse(ev.data); } catch (e) { return; }
      if (!msg) return;
      if (msg.type === 'hello') { connLog('👋 servidor: ' + msg.clients + ' cliente(s) conectado(s)'); return; }
      if (msg.type === 'pong') { connLog('🏓 pong'); return; }
      if (msg.type === 'ack') { connLog('✔ servidor ' + (msg.accepted ? 'aceitou' : 'rejeitou') + ' o evento' + (msg.reason ? ' (' + esc(msg.reason) + ')' : '')); return; }
      if (msg.type === 'event' && msg.event) {
        connLog('📥 ' + describeEvent(msg.event));
        emitEvent(msg.event, true);
      }
    };
    ws.onclose = function () {
      var was = wsWanted; ws = null;
      setConnUi(false, 'desconectado');
      if (was) { connLog('🔌 conexão fechada'); scheduleReconnect(); }
    };
    ws.onerror = function () { connLog('❌ erro de WebSocket (servidor fora do ar ou chave inválida?)'); };
  }
  function scheduleReconnect() {
    if (!wsWanted) return;
    clearTimeout(wsTimer);
    wsRetry = Math.min(wsRetry + 1, 6);
    var delay = Math.min(15000, 1000 * Math.pow(2, wsRetry - 1));
    setConnUi(false, 'reconectando em ' + Math.round(delay / 1000) + 's…');
    wsTimer = setTimeout(function () { if (wsWanted) connectWS(); }, delay);
  }
  function disconnectWS(silent) {
    wsWanted = false; clearTimeout(wsTimer);
    if (ws) { try { ws.onclose = null; ws.close(); } catch (e) {} ws = null; }
    if (!silent) setConnUi(false, 'desconectado');
  }
  $('#connToggle').addEventListener('click', function () {
    if (ws && ws.readyState === 1) { disconnectWS(false); connLog('desconectado manualmente'); }
    else connectWS();
  });
  $('#connTest').addEventListener('click', function () {
    var base = serverBase();
    connLog('GET ' + esc(base + '/health') + ' …');
    fetch(base + '/health', { headers: C().connection.clientKey ? { 'x-api-key': C().connection.clientKey } : {} })
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.body.ok) { connLog('✅ health OK · uptime ' + res.body.uptimeSec + 's · clientes WS ' + res.body.clients + ' · eventos ' + res.body.processed); setConnUi(true, 'servidor OK'); }
        else connLog('⚠️ resposta ' + res.status + ': ' + esc(JSON.stringify(res.body)));
      })
      .catch(function (e) { connLog('❌ falhou: ' + esc(e.message) + ' — o Render pode estar dormindo (cold start ~1 min no plano free) ou a URL está errada'); });
  });
  $('#connSimGift').addEventListener('click', function () {
    var enabled = (C().gifts || []).filter(function (g) { return g.enabled && !g.endLive; });
    if (enabled.length) simGift(enabled[3] || enabled[0]);
    if (ws && ws.readyState === 1) connLog('🎁 presente simulado enviado ao servidor via WebSocket');
    else connLog('🎁 presente simulado local (sem WS: use Conectar para enviar ao servidor)');
  });
  $('#connClearLog').addEventListener('click', function () { $('#connLog').innerHTML = ''; });
  $('#dashClearLog').addEventListener('click', function () { $('#dashLog').innerHTML = ''; });

  /* ============ configuracoes ============ */
  $('#exportBtn').addEventListener('click', function () { $('#configBox').value = T.exportConfig(); dashLog('💾 configurações exportadas'); });
  $('#importBtn').addEventListener('click', function () {
    try { T.importConfig($('#configBox').value); refreshAll(); dashLog('⬆ configurações importadas'); }
    catch (e) { alert('Não foi possível importar: ' + e.message); }
  });
  $('#resetBtn').addEventListener('click', function () {
    if (!confirm('Restaurar TODAS as configurações padrão? Vídeos/sons no IndexedDB permanecem.')) return;
    T.resetConfig(); refreshAll(); dashLog('↺ configurações restauradas');
  });
  $$('[data-profile-set]').forEach(function (b) {
    b.addEventListener('click', function () { setCfgVal('profile', b.dataset.profileSet); refreshBindings(); dashLog('⚡ perfil de desempenho: <b>' + b.dataset.profileSet + '</b>'); });
  });
  function updateStorageInfo() {
    var el = $('#storageInfo'); if (!el) return;
    var ls = 0; try { for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); ls += (k.length + (localStorage.getItem(k) || '').length); } } catch (e) {}
    var txt = 'localStorage: ~' + Math.round(ls / 102.4) / 10 + ' KB';
    if (navigator.storage && navigator.storage.estimate) {
      navigator.storage.estimate().then(function (est) {
        txt += ' · IndexedDB+cache: ~' + Math.round((est.usage || 0) / 104857.6) / 10 + ' MB de ' + Math.round((est.quota || 0) / 104857.6) + ' MB';
        el.textContent = txt;
      }).catch(function () { el.textContent = txt; });
    } else el.textContent = txt;
  }
  var ttSel = $('#ttLiveStatus');
  try { ttSel.value = localStorage.getItem('tsl_tt_status') || 'unknown'; $('#ttUser').value = localStorage.getItem('tsl_tt_user') || ''; } catch (e) {}
  ttSel.addEventListener('change', function () { try { localStorage.setItem('tsl_tt_status', this.value); } catch (e) {} });
  $('#ttUser').addEventListener('change', function () { try { localStorage.setItem('tsl_tt_user', this.value); } catch (e) {} });

  /* ============ mudancas externas de config ============ */
  var refreshTimer = null;
  T.onConfigChange(function () {
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () {
      refreshBindings();
      renderGifts(); renderSimGiftGrid(); renderThemes(); renderAlerts(); renderLiveTexts(); renderAudioTable(); loadBgImage();
      $('#muteAll').checked = !!C().audio.muted.all;
    }, 250);
  });

  function refreshAll() {
    refreshBindings(); renderGifts(); renderSimGiftGrid(); renderThemes(); renderAudioTable(); renderAlerts(); renderLiveTexts(); renderVideos(); loadBgImage(); refreshSoundStatus();
    $('#muteAll').checked = !!C().audio.muted.all;
  }

  /* ============ init ============ */
  T.loadConfig();
  bindStaticControls();
  refreshAll();
  updateStatsDisplay();
  setConnUi(false, 'desconectado');
  dashLog('🐍 Snake Live AI iniciado. Abra a <b>Live Mode</b> e envie presentes simulados na aba Jogo.');
  connLog('Endpoint de eventos: POST ' + esc(serverBase() + '/api/events') + ' (header x-api-key)');
  if (C().connection.autoConnect) connectWS();
  // estatisticas nao utilizadas apenas no Admin podem demorar: mantem atualizado a cada 3s
  setInterval(function () { if (!liveStats) updateStatsDisplay(); }, 3000);
})();
