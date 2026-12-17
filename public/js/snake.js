'use strict';
/* Motor da cobrinha (Canvas 2D) + IA local BFS/A*.
 * Logica separada da renderizacao: update(dt) avanca celulas/segundo,
 * draw() apenas desenha. Nenhuma dependencia externa.
 */
(function (global) {
  var DIRS = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };
  var DIR_LIST = [DIRS.up, DIRS.down, DIRS.left, DIRS.right];

  function key(x, y) { return x + ',' + y; }
  function opposite(a, b) { return a.x === -b.x && a.y === -b.y; }
  function rand(n) { return Math.floor(Math.random() * n); }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  /* ---------------- BFS / A* / flood fill ---------------- */
  function blockedSet(game, includeTail) {
    var s = new Set();
    var body = game.snake;
    var lim = includeTail ? body.length : body.length - 1; // cauda se move: ignora por padrao
    for (var i = 0; i < lim; i++) s.add(key(body[i].x, body[i].y));
    game.bombs.forEach(function (b) { s.add(key(b.x, b.y)); });
    return s;
  }
  function findPath(game, sx, sy, isTarget, blocked, useAStar) {
    if (!game.inBounds(sx, sy)) return null;
    var targets = new Set();
    game.apples.forEach(function (a) { targets.add(key(a.x, a.y)); });
    // start vira alvo generico via callback isTarget(x,y)
    var open = [{ x: sx, y: sy, g: 0, f: 0, prev: null }];
    var came = new Map(); came.set(key(sx, sy), null);
    var seen = new Set(); seen.add(key(sx, sy));
    var firstStep = new Map(); firstStep.set(key(sx, sy), null);
    var head = 0;
    while (head < open.length) {
      // selecao do proximo no (BFS: ordem de insercao; A*: menor f) - grade pequena, custo baixo
      var idx = head;
      if (useAStar) { for (var i = head + 1; i < open.length; i++) if (open[i].f < open[idx].f) idx = i; var tmp = open[head]; open[head] = open[idx]; open[idx] = tmp; }
      var cur = open[head++];
      if ((cur.x !== sx || cur.y !== sy) && isTarget(cur.x, cur.y)) return cur;
      for (var d = 0; d < 4; d++) {
        var dir = DIR_LIST[d];
        var nx = cur.x + dir.x, ny = cur.y + dir.y;
        var k = key(nx, ny);
        if (!game.inBounds(nx, ny) || seen.has(k) || blocked.has(k)) continue;
        seen.add(k);
        var step = (cur.x === sx && cur.y === sy) ? dir : firstStep.get(key(cur.x, cur.y));
        firstStep.set(k, step);
        // heuristica: distancia Manhattan ate a maca mais perto
        var h = 0;
        if (useAStar && game.apples.length) {
          h = 1e9;
          game.apples.forEach(function (a) { var dd = Math.abs(a.x - nx) + Math.abs(a.y - ny); if (dd < h) h = dd; });
        }
        open.push({ x: nx, y: ny, g: cur.g + 1, f: cur.g + 1 + h, prev: cur });
        came.set(k, key(cur.x, cur.y));
      }
      if (head > 4000) break; // teto defensivo para PC fraco
    }
    return null;
  }
  function pathFirstStep(game, sx, sy, isTarget, blocked, astar) {
    var node = findPath(game, sx, sy, isTarget, blocked, astar);
    if (!node) return null;
    // reconstrói para saber o primeiro passo: refaz BFS guardando o passo inicial
    return node; // chamador usa direcao inicial via busca curta abaixo
  }
  function firstStepTo(game, isTarget, blocked, astar) {
    var s = game.snake[0];
    var node = findPath(game, s.x, s.y, isTarget, blocked, astar);
    if (!node) return null;
    // BFS de novo com mapa de passo inicial (simples e grade pequena)
    var queue = [{ x: s.x, y: s.y, first: null }];
    var seen = new Set(); seen.add(key(s.x, s.y));
    var qh = 0, foundFirst = null;
    while (qh < queue.length) {
      var cur = queue[qh++];
      if (cur.first && isTarget(cur.x, cur.y)) { foundFirst = cur.first; break; }
      for (var d = 0; d < 4; d++) {
        var dir = DIR_LIST[d];
        if (!cur.first && opposite(game.dir, dir)) continue; // nunca reverter
        var nx = cur.x + dir.x, ny = cur.y + dir.y, k = key(nx, ny);
        if (!game.inBounds(nx, ny) || seen.has(k) || (blocked.has(k) && !isTarget(nx, ny))) continue;
        seen.add(k);
        queue.push({ x: nx, y: ny, first: cur.first || dir });
      }
      if (qh > 4000) break;
    }
    return foundFirst;
  }
  function floodCount(game, sx, sy, blocked, cap) {
    var seen = new Set(); seen.add(key(sx, sy));
    var stack = [{ x: sx, y: sy }], count = 0;
    while (stack.length && count < cap) {
      var cur = stack.pop(); count++;
      for (var d = 0; d < 4; d++) {
        var nx = cur.x + DIR_LIST[d].x, ny = cur.y + DIR_LIST[d].y, k = key(nx, ny);
        if (!game.inBounds(nx, ny) || seen.has(k) || blocked.has(k)) continue;
        seen.add(k); stack.push({ x: nx, y: ny });
      }
    }
    return count;
  }
  function canReachTailAfterPath(game, pathCells) {
    // simula o corpo apos seguir o caminho e comer; verifica se cabeca alcanca a cauda
    var body = game.snake.map(function (c) { return { x: c.x, y: c.y }; });
    for (var i = 0; i < pathCells.length; i++) {
      body.unshift(pathCells[i]);
      if (i < pathCells.length - 1) body.pop();
    }
    var blocked = new Set();
    body.forEach(function (c) { blocked.add(key(c.x, c.y)); });
    var tail = body[body.length - 1];
    blocked.delete(key(tail.x, tail.y));
    var head = body[0];
    var seen = new Set(); seen.add(key(head.x, head.y));
    var queue = [head], qh = 0;
    while (qh < queue.length) {
      var cur = queue[qh++];
      if (cur.x === tail.x && cur.y === tail.y) return true;
      for (var d = 0; d < 4; d++) {
        var nx = cur.x + DIR_LIST[d].x, ny = cur.y + DIR_LIST[d].y, k = key(nx, ny);
        if (!game.inBounds(nx, ny) || seen.has(k) || blocked.has(k)) continue;
        seen.add(k); queue.push({ x: nx, y: ny });
      }
      if (qh > 4000) break;
    }
    return false;
  }

  /* ---------------- IA: 5 niveis ---------------- */
  function safeNeighbors(game, blocked) {
    var head = game.snake[0], out = [];
    DIR_LIST.forEach(function (dir) {
      if (opposite(game.dir, dir)) return;
      var nx = head.x + dir.x, ny = head.y + dir.y;
      if (!game.inBounds(nx, ny) || blocked.has(key(nx, ny))) return;
      out.push(dir);
    });
    return out;
  }
  function randomSafe(game, blocked) {
    var opts = safeNeighbors(game, blocked);
    return opts.length ? opts[rand(opts.length)] : game.dir;
  }
  function greedyStep(game, blocked) {
    var head = game.snake[0], best = null, bestScore = 1e18;
    safeNeighbors(game, blocked).forEach(function (dir) {
      var nx = head.x + dir.x, ny = head.y + dir.y, s = 0;
      if (game.apples.length) {
        s = 1e9;
        game.apples.forEach(function (a) { var dd = Math.abs(a.x - nx) + Math.abs(a.y - ny); if (dd < s) s = dd; });
      }
      if (s < bestScore) { bestScore = s; best = dir; }
    });
    return best || game.dir;
  }
  function computeAiDir(game) {
    var level = clamp(parseInt(game.cfg.aiLevel, 10) || 3, 1, 5);
    if (game.cfg.mode === 'demo') level = Math.min(level, 2);
    var blocked = blockedSet(game, false);
    var head = game.snake[0];
    var appleTarget = function (x, y) {
      for (var i = 0; i < game.apples.length; i++) if (game.apples[i].x === x && game.apples[i].y === y) return true;
      return false;
    };
    if (level === 1) { // facil: erra bastante, so desvia do impacto imediato
      return Math.random() < 0.4 ? randomSafe(game, blocked) : greedyStep(game, blocked);
    }
    var tailTarget = function (x, y) { var t = game.snake[game.snake.length - 1]; return t.x === x && t.y === y; };
    var step = firstStepTo(game, appleTarget, blocked, level >= 4);
    if (level === 2) return step || randomSafe(game, blocked);
    // niveis 3-5: so persegue a maca se houver saida (alcancar a cauda depois)
    if (step && game.apples.length) {
      // reconstroi celulas do caminho para a simulacao de seguranca
      var pathCells = [];
      var cur = { x: head.x + step.x, y: head.y + step.y };
      pathCells.push({ x: cur.x, y: cur.y });
      var guard = 0, found = appleTarget(cur.x, cur.y);
      var simBlocked = blockedSet(game, false);
      while (!found && guard++ < 600) {
        var best = null, bestD = 1e9;
        game.apples.forEach(function (a) { var dd = Math.abs(a.x - cur.x) + Math.abs(a.y - cur.y); if (dd < bestD) { bestD = dd; best = a; } });
        if (!best) break;
        var moved = false;
        for (var d = 0; d < 4; d++) {
          var dir = DIR_LIST[d], nx = cur.x + dir.x, ny = cur.y + dir.y;
          if (!game.inBounds(nx, ny) || simBlocked.has(key(nx, ny))) continue;
          if (Math.abs(best.x - nx) + Math.abs(best.y - ny) < Math.abs(best.x - cur.x) + Math.abs(best.y - cur.y)) {
            cur = { x: nx, y: ny }; pathCells.push({ x: nx, y: ny }); moved = true;
            if (appleTarget(nx, ny)) found = true;
            break;
          }
        }
        if (!moved) break;
      }
      if (!canReachTailAfterPath(game, pathCells)) step = null;
    }
    if (level === 3) {
      if (step) return step;
      return firstStepTo(game, tailTarget, blocked, false) || randomSafe(game, blocked);
    }
    if (level === 4) {
      if (step) return step;
      var safe = safeNeighbors(game, blocked), bestDir = null, bestArea = -1;
      safe.forEach(function (dir) {
        var area = floodCount(game, head.x + dir.x, head.y + dir.y, blocked, game.cols * game.rows);
        if (area > bestArea) { bestArea = area; bestDir = dir; }
      });
      return bestDir || firstStepTo(game, tailTarget, blocked, true) || game.dir;
    }
    // nivel 5 (insano): maximiza espaco; penaliza vizinhanca de bomba
    var bombNear = new Set();
    game.bombs.forEach(function (b) { DIR_LIST.forEach(function (d) { bombNear.add(key(b.x + d.x, b.y + d.y)); }); });
    var opts = safeNeighbors(game, blocked), chosen = null, chosenScore = -1e18;
    (opts.length ? opts : [game.dir]).forEach(function (dir) {
      var nx = head.x + dir.x, ny = head.y + dir.y;
      var area = floodCount(game, nx, ny, blocked, game.cols * game.rows);
      var dist = 999;
      game.apples.forEach(function (a) { var dd = Math.abs(a.x - nx) + Math.abs(a.y - ny); if (dd < dist) dist = dd; });
      var score = area * 10 - dist * 3 - (bombNear.has(key(nx, ny)) ? 500 : 0);
      if (area < game.snake.length) score -= 1000; // armadilha provavel
      if (score > chosenScore) { chosenScore = score; chosen = dir; }
    });
    if (step && chosen) {
      var stepArea = floodCount(game, head.x + step.x, head.y + step.y, blocked, game.cols * game.rows);
      if (stepArea >= game.snake.length) return step;
    }
    return chosen || step || game.dir;
  }

  /* ---------------- Jogo ---------------- */
  function SnakeGame(cfg) {
    this.cfg = cfg || {};
    this.onEat = null; this.onBomb = null; this.onDie = null; this.onGameOver = null; this.onWin = null; this.onEndLive = null;
    this.reset();
  }
  SnakeGame.prototype.inBounds = function (x, y) { return x >= 0 && y >= 0 && x < this.cols && y < this.rows; };
  SnakeGame.prototype.currentSpeed = function () {
    var g = this.cfg;
    var sp = Math.min(g.maxSpeed || 18, (g.initialSpeed || 6) + this.applesEaten * (g.speedStep || 0.12));
    sp *= (g.speedMultiplier || 1);
    if (g.mode === 'demo') sp *= 0.6;
    return Math.max(1, sp);
  };
  SnakeGame.prototype.reset = function () {
    var g = this.cfg;
    this.cols = clamp(parseInt(g.cols, 10) || 24, 8, 60);
    this.rows = clamp(parseInt(g.rows, 10) || 24, 8, 60);
    var cx = Math.floor(this.cols / 2), cy = Math.floor(this.rows / 2);
    this.snake = [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }];
    this.dir = DIRS.right;
    this.pendingDir = null;
    this.apples = []; this.bombs = [];
    this.pendingApples = 0; this.pendingBombs = 0;
    this.score = 0; this.coinsEarned = 0; this.giftsApplied = 0;
    this.applesEaten = 0; this.level = 1; this.lives = parseInt(g.lives, 10) || 3;
    this.status = 'idle'; this.elapsedMs = 0; this.stepCount = 0; this.acc = 0;
    this.spawnApple(); this.spawnApple();
  };
  SnakeGame.prototype.start = function () { if (this.status === 'idle' || this.status === 'paused') this.status = 'playing'; };
  SnakeGame.prototype.setPaused = function (p) {
    if (p && this.status === 'playing') this.status = 'paused';
    else if (!p && this.status === 'paused') this.status = 'playing';
  };
  SnakeGame.prototype.setDirection = function (dir) {
    if (dir && !opposite(this.dir, dir)) this.pendingDir = dir;
    if (this.cfg.mode !== 'manual') this.cfg.mode = 'manual';
    if (this.status === 'idle') this.status = 'playing';
  };
  SnakeGame.prototype.freeCell = function () {
    var used = new Set();
    this.snake.forEach(function (c) { used.add(key(c.x, c.y)); });
    this.apples.forEach(function (c) { used.add(key(c.x, c.y)); });
    this.bombs.forEach(function (c) { used.add(key(c.x, c.y)); });
    for (var tries = 0; tries < 300; tries++) {
      var x = rand(this.cols), y = rand(this.rows);
      if (!used.has(key(x, y))) return { x: x, y: y };
    }
    return null;
  };
  SnakeGame.prototype.spawnApple = function () { var c = this.freeCell(); if (c) this.apples.push(c); return !!c; };
  SnakeGame.prototype.spawnBomb = function () {
    var c = this.freeCell(); if (!c) return false;
    var durMs = (parseInt(this.cfg.bombDurationSec, 10) || 12) * 1000;
    this.bombs.push({ x: c.x, y: c.y, expiresAt: this.elapsedMs + durMs });
    return true;
  };
  SnakeGame.prototype.addApples = function (n) { this.pendingApples += clamp(parseInt(n, 10) || 0, 0, 10000); this.pumpPending(); };
  SnakeGame.prototype.addBombs = function (n) { this.pendingBombs += clamp(parseInt(n, 10) || 0, 0, 10000); this.pumpPending(); };
  SnakeGame.prototype.pumpPending = function () {
    var free = this.cols * this.rows - this.snake.length - this.apples.length - this.bombs.length;
    var maxApples = Math.max(parseInt(this.cfg.maxApples, 10) || 4, this.pendingApples);
    maxApples = Math.min(maxApples, Math.floor(this.cols * this.rows * 0.6));
    while (this.pendingApples > 0 && this.apples.length < maxApples && free > 0) { if (!this.spawnApple()) break; this.pendingApples--; free--; }
    var maxBombs = Math.max(parseInt(this.cfg.maxBombs, 10) || 2, this.pendingBombs);
    maxBombs = Math.min(maxBombs, Math.floor(this.cols * this.rows * 0.4));
    while (this.pendingBombs > 0 && this.bombs.length < maxBombs && free > 0) { if (!this.spawnBomb()) break; this.pendingBombs--; free--; }
  };
  SnakeGame.prototype.endLive = function () {
    this.status = 'ended';
    if (this.onEndLive) this.onEndLive();
  };
  SnakeGame.prototype.die = function (reason) {
    this.lives--;
    if (this.onDie) this.onDie(this.lives, reason);
    if (this.cfg.mode === 'demo') { // demo nunca acaba: renasce no centro
      var g = this.cfg, cx = Math.floor(this.cols / 2), cy = Math.floor(this.rows / 2);
      this.snake = [{ x: cx, y: cy }, { x: cx - 1, y: cy }, { x: cx - 2, y: cy }];
      this.dir = DIRS.right; this.lives = parseInt(g.lives, 10) || 3;
      return;
    }
    if (this.lives <= 0) {
      this.status = 'gameover';
      if (this.onGameOver) this.onGameOver();
    } else {
      var cxx = Math.floor(this.cols / 2), cyy = Math.floor(this.rows / 2);
      this.snake = [{ x: cxx, y: cyy }, { x: cxx - 1, y: cyy }, { x: cxx - 2, y: cyy }];
      this.dir = DIRS.right;
    }
  };
  SnakeGame.prototype.step = function () {
    this.stepCount++;
    if (this.cfg.mode === 'manual') {
      if (this.pendingDir && !opposite(this.dir, this.pendingDir)) this.dir = this.pendingDir;
      this.pendingDir = null;
    } else {
      this.dir = computeAiDir(this);
    }
    var head = { x: this.snake[0].x + this.dir.x, y: this.snake[0].y + this.dir.y };
    if (!this.inBounds(head.x, head.y) || this.hitsBody(head)) { this.die('colisao'); return; }
    var bombIdx = -1;
    for (var i = 0; i < this.bombs.length; i++) if (this.bombs[i].x === head.x && this.bombs[i].y === head.y) { bombIdx = i; break; }
    if (bombIdx >= 0) {
      this.bombs.splice(bombIdx, 1);
      if (this.onBomb) this.onBomb(head);
      this.score = Math.max(0, this.score - 5);
      this.die('bomba');
      return;
    }
    this.snake.unshift(head);
    var ateIdx = -1;
    for (var j = 0; j < this.apples.length; j++) if (this.apples[j].x === head.x && this.apples[j].y === head.y) { ateIdx = j; break; }
    if (ateIdx >= 0) {
      this.apples.splice(ateIdx, 1);
      this.applesEaten++; this.score += 10;
      var newLevel = 1 + Math.floor(this.applesEaten / 10);
      if (newLevel !== this.level) this.level = newLevel;
      if (this.onEat) this.onEat(head, this.score);
      this.pumpPending();
      if (this.apples.length < (parseInt(this.cfg.maxApples, 10) || 4)) this.spawnApple();
    } else {
      this.snake.pop();
    }
  };
  SnakeGame.prototype.hitsBody = function (cell) {
    for (var i = 0; i < this.snake.length - 1; i++) if (this.snake[i].x === cell.x && this.snake[i].y === cell.y) return true;
    return false;
  };
  SnakeGame.prototype.update = function (dtMs) {
    // tabuleiro redimensionado nas configuracoes -> reinicia a rodada
    var wantCols = clamp(parseInt(this.cfg.cols, 10) || 24, 8, 60);
    var wantRows = clamp(parseInt(this.cfg.rows, 10) || 24, 8, 60);
    if (wantCols !== this.cols || wantRows !== this.rows) this.reset();
    if (this.status !== 'playing' || this.cfg.paused) return;
    this.elapsedMs += dtMs;
    var dur = parseInt(this.cfg.matchDurationSec, 10) || 0;
    if (dur > 0 && this.elapsedMs >= dur * 1000) {
      this.status = 'ended';
      if (this.onWin) this.onWin();
      return;
    }
    // bombas expiram
    var before = this.bombs.length;
    this.bombs = this.bombs.filter(function (b) { return b.expiresAt > this.elapsedMs; }, this);
    if (this.bombs.length !== before) this.pumpPending();
    this.pumpPending();
    var stepMs = 1000 / this.currentSpeed();
    this.acc += dtMs;
    var guard = 0;
    while (this.acc >= stepMs && this.status === 'playing' && guard++ < 10) {
      this.acc -= stepMs;
      this.step();
    }
    if (guard >= 10) this.acc = 0; // descarta atraso (PC fraco nao entra em espiral)
  };

  /* ---------------- desenho (Canvas 2D) ---------------- */
  function shade(hex, amt) {
    var h = String(hex || '#888888').replace('#', '');
    if (h.length !== 6) return hex;
    var n = parseInt(h, 16);
    var r = clamp((n >> 16) + amt, 0, 255), g = clamp(((n >> 8) & 255) + amt, 0, 255), b = clamp((n & 255) + amt, 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  function drawGame(ctx, game, visual, profile, bgImage, w, h) {
    var cols = game.cols, rows = game.rows;
    var cell = Math.min(w / cols, h / rows);
    var ox = (w - cell * cols) / 2, oy = (h - cell * rows) / 2;
    ctx.fillStyle = visual.boardBg || '#000';
    ctx.fillRect(0, 0, w, h);
    ctx.save(); ctx.translate(ox, oy);
    if (bgImage && profile.bgImage) {
      try { ctx.globalAlpha = 0.35; ctx.drawImage(bgImage, 0, 0, cell * cols, cell * rows); ctx.globalAlpha = 1; } catch (e) {}
    }
    if (visual.grid) {
      ctx.strokeStyle = visual.gridColor || 'rgba(255,255,255,0.08)';
      ctx.lineWidth = 1; ctx.beginPath();
      for (var gx = 1; gx < cols; gx++) { ctx.moveTo(gx * cell, 0); ctx.lineTo(gx * cell, cell * rows); }
      for (var gy = 1; gy < rows; gy++) { ctx.moveTo(0, gy * cell); ctx.lineTo(cell * cols, gy * cell); }
      ctx.stroke();
    }
    ctx.strokeStyle = visual.boardBorder || '#fff'; ctx.lineWidth = Math.max(2, cell * 0.12);
    ctx.strokeRect(0, 0, cell * cols, cell * rows);
    var useShadow = profile.shadows && visual.glow;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // macas
    game.apples.forEach(function (a) {
      var cx = a.x * cell + cell / 2, cy = a.y * cell + cell / 2;
      if (useShadow) { ctx.shadowColor = visual.appleColor; ctx.shadowBlur = cell * 0.5; }
      if (visual.appleEmoji) { ctx.font = (cell * 0.92) + 'px serif'; ctx.fillText(visual.appleEmoji, cx, cy + cell * 0.04); }
      else { ctx.fillStyle = visual.appleColor; ctx.beginPath(); ctx.arc(cx, cy, cell * 0.34, 0, 6.283); ctx.fill(); }
      ctx.shadowBlur = 0;
    });
    // bombas (com contagem regressiva visual simples: pulso quando perto de expirar)
    var now = game.elapsedMs;
    game.bombs.forEach(function (b) {
      var cx = b.x * cell + cell / 2, cy = b.y * cell + cell / 2;
      var left = b.expiresAt - now;
      if (visual.bombEmoji) {
        var fs = cell * 0.92 * (left < 3000 && profile.particles ? 1.12 : 1);
        ctx.font = fs + 'px serif'; ctx.fillText(visual.bombEmoji, cx, cy + cell * 0.04);
      } else {
        ctx.fillStyle = visual.bombColor; ctx.beginPath(); ctx.arc(cx, cy, cell * 0.36, 0, 6.283); ctx.fill();
        ctx.strokeStyle = '#f8fafc'; ctx.lineWidth = Math.max(1, cell * 0.08);
        ctx.beginPath(); ctx.moveTo(cx - cell * 0.36, cy); ctx.lineTo(cx + cell * 0.36, cy);
        ctx.moveTo(cx, cy - cell * 0.36); ctx.lineTo(cx, cy + cell * 0.36); ctx.stroke();
      }
    });
    // cobra (cauda -> cabeca)
    var grad = null;
    if (visual.snakePattern === 'gradient' && profile.gradients && game.snake.length > 1) {
      var tail = game.snake[game.snake.length - 1], hd = game.snake[0];
      grad = ctx.createLinearGradient(hd.x * cell, hd.y * cell, tail.x * cell, tail.y * cell);
      grad.addColorStop(0, visual.snakeHead); grad.addColorStop(1, visual.snakeBody);
    }
    for (var i = game.snake.length - 1; i >= 0; i--) {
      var seg = game.snake[i];
      if (i === 0) ctx.fillStyle = visual.snakeHead;
      else if (grad) ctx.fillStyle = grad;
      else if (visual.snakePattern === 'stripes') ctx.fillStyle = (i % 2 ? visual.snakeBody : shade(visual.snakeBody, -35));
      else ctx.fillStyle = i % 3 === 0 ? shade(visual.snakeBody, 18) : visual.snakeBody;
      if (useShadow && i === 0) { ctx.shadowColor = visual.snakeHead; ctx.shadowBlur = cell * 0.6; }
      roundRect(ctx, seg.x * cell + cell * 0.08, seg.y * cell + cell * 0.08, cell * 0.84, cell * 0.84, cell * 0.3);
      ctx.fill();
      ctx.shadowBlur = 0;
    }
    // olhos
    if (visual.eyes && game.snake.length) {
      var h0 = game.snake[0], hx = h0.x * cell + cell / 2, hy = h0.y * cell + cell / 2;
      var d = game.dir, px = -d.y, py = d.x, off = cell * 0.16, fwd = cell * 0.14;
      ctx.fillStyle = visual.snakeEye || '#fff';
      [[hx + px * off + d.x * fwd, hy + py * off + d.y * fwd], [hx - px * off + d.x * fwd, hy - py * off + d.y * fwd]].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0], p[1], cell * 0.11, 0, 6.283); ctx.fill();
      });
      ctx.fillStyle = '#111827';
      [[hx + px * off + d.x * fwd * 1.6, hy + py * off + d.y * fwd * 1.6], [hx - px * off + d.x * fwd * 1.6, hy - py * off + d.y * fwd * 1.6]].forEach(function (p) {
        ctx.beginPath(); ctx.arc(p[0], p[1], cell * 0.055, 0, 6.283); ctx.fill();
      });
    }
    ctx.restore();
    return { cell: cell, ox: ox, oy: oy };
  }

  global.SnakeEngine = {
    Game: SnakeGame, draw: drawGame, computeAiDir: computeAiDir,
    DIRS: DIRS, shade: shade
  };
})(window);
