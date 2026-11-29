export type PacmanUnlockRule =
  | 'game_over_by_ghost'
  | 'clear_level'
  | 'eat_ghost'
  | 'reach_score';

export interface PacmanOptions {
  rule: PacmanUnlockRule;
  targetScore?: number;
}

export function buildAuthenticPacmanHtml(options: PacmanOptions): string {
  const rule = options.rule;
  const targetScore =
    typeof options.targetScore === 'number' && options.targetScore > 0
      ? Math.round(options.targetScore)
      : 1000;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>PAC-MAN</title>
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: #000000;
    color: #dedeff;
    font-family: 'Courier New', Courier, monospace;
    user-select: none;
    -webkit-user-select: none;
  }
  .arcade-wrap {
    width: 100%;
    height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 4px;
    background: #000000;
  }
  canvas {
    display: block;
    height: 100%;
    width: auto;
    max-width: 100%;
    max-height: 100%;
    aspect-ratio: 224 / 288;
    background: #000000;
    touch-action: none;
    outline: none;
    cursor: pointer;
  }
</style>
</head>
<body>
<div class="arcade-wrap">
  <canvas id="pacman-canvas" width="448" height="576" tabindex="0"></canvas>
</div>
<script>
(function() {
  'use strict';

  var RULE = ${JSON.stringify(rule)};
  var TARGET_SCORE = ${JSON.stringify(targetScore)};

  var canvas = document.getElementById('pacman-canvas');
  var ctx = canvas.getContext('2d');
  var TILE = 16;
  var COLS = 28;
  var ROWS = 31;
  var MAZE_TOP = 48;

  // Classic 28x31 1980 Namco arcade Pac-Man maze (240 pellets + 4 power pellets)
  var MAZE_TEMPLATE = [
    '############################',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#o####.#####.##.#####.####o#',
    '#.####.#####.##.#####.####.#',
    '#..........................#',
    '#.####.##.########.##.####.#',
    '#.####.##.########.##.####.#',
    '#......##....##....##......#',
    '######.##### ## #####.######',
    '_____#.##### ## #####.#_____',
    '_____#.##          ##.#_____',
    '_____#.## ###--### ##.#_____',
    '######.## #======# ##.######',
    '      .   #======#   .      ',
    '######.## #======# ##.######',
    '_____#.## ######## ##.#_____',
    '_____#.##          ##.#_____',
    '_____#.## ######## ##.#_____',
    '######.## ######## ##.######',
    '#............##............#',
    '#.####.#####.##.#####.####.#',
    '#.####.#####.##.#####.####.#',
    '#o..##.......  .......##..o#',
    '###.##.##.########.##.##.###',
    '###.##.##.########.##.##.###',
    '#......##....##....##......#',
    '#.##########.##.##########.#',
    '#.##########.##.##########.#',
    '#..........................#',
    '############################'
  ];

  var DIRS = [
    { name: 'UP', dx: 0, dy: -1 },
    { name: 'LEFT', dx: -1, dy: 0 },
    { name: 'DOWN', dx: 0, dy: 1 },
    { name: 'RIGHT', dx: 1, dy: 0 }
  ];

  var NO_UP_TILES = {
    '12,11': true, '15,11': true,
    '12,23': true, '15,23': true
  };

  // Classic Web Audio retro synthesizer (offline, unlocked on first interaction)
  var audioCtx = null;
  var wakaToggle = 0;
  function ensureAudio() {
    if (!audioCtx) {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(function(){});
    }
  }
  function playTone(freqStart, freqEnd, dur, type, vol) {
    if (!audioCtx || audioCtx.state !== 'running') return;
    try {
      var now = audioCtx.currentTime;
      var osc = audioCtx.createOscillator();
      var gain = audioCtx.createGain();
      osc.type = type || 'square';
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + dur);
      }
      gain.gain.setValueAtTime(vol || 0.04, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + dur);
    } catch (e) {}
  }
  function playWaka() {
    wakaToggle = 1 - wakaToggle;
    playTone(wakaToggle ? 440 : 310, wakaToggle ? 260 : 460, 0.06, 'triangle', 0.045);
  }
  function playPowerPelletSound() {
    playTone(220, 680, 0.16, 'square', 0.045);
  }
  function playEatGhostSound() {
    playTone(320, 1180, 0.18, 'sawtooth', 0.055);
  }
  function playDeathSound() {
    playTone(680, 90, 0.85, 'sawtooth', 0.06);
  }

  var roundReported = false;
  function reportOutcome(outcome) {
    if (roundReported) return;
    roundReported = true;
    try {
      window.parent.postMessage({ type: 'MEUSI_INTERACTIVE_EVENT', outcome: outcome }, '*');
    } catch (e) {}
  }

  var maze = [];
  var totalDots = 0;
  var dotsRemaining = 0;
  var dotsEaten = 0;
  var score = 0;
  var highScore = 0;
  var extraLifeAwarded = false;
  var lives = 3;
  var levelNum = 1;
  var phase = 'READY';
  var phaseTimer = 1.5;
  var globalTime = 0;
  var frightenedTimer = 0;
  var ghostCombo = 0;
  var floatingScores = [];
  var cherry = { active: false, timer: 0, x: 13.5, y: 17 };

  var pacman = {
    x: 13.5,
    y: 23,
    dx: -1,
    dy: 0,
    nextDx: -1,
    nextDy: 0,
    speed: 9.2,
    mouthAngle: 0.25,
    mouthDir: 1,
    deathProgress: 0
  };

  function makeGhosts() {
    return [
      {
        id: 'blinky',
        color: '#ff0000',
        scatterX: 25, scatterY: -2,
        x: 13.5, y: 11,
        dx: -1, dy: 0,
        mode: 'scatter',
        releaseDots: 0,
        releaseDelay: 0,
        bobPhase: 0
      },
      {
        id: 'pinky',
        color: '#ffb8ff',
        scatterX: 2, scatterY: -2,
        x: 13.5, y: 14,
        dx: 0, dy: 1,
        mode: 'in_house',
        releaseDots: 0,
        releaseDelay: 0.8,
        bobPhase: 1.5
      },
      {
        id: 'inky',
        color: '#00ffff',
        scatterX: 27, scatterY: 32,
        x: 11.5, y: 14,
        dx: 0, dy: -1,
        mode: 'in_house',
        releaseDots: 16,
        releaseDelay: 3.5,
        bobPhase: 3.0
      },
      {
        id: 'clyde',
        color: '#ffb852',
        scatterX: 0, scatterY: 32,
        x: 15.5, y: 14,
        dx: 0, dy: -1,
        mode: 'in_house',
        releaseDots: 36,
        releaseDelay: 6.5,
        bobPhase: 4.5
      }
    ];
  }

  var ghosts = makeGhosts();
  var roundElapsed = 0;

  function loadMaze() {
    maze = [];
    totalDots = 0;
    for (var r = 0; r < ROWS; r++) {
      var row = MAZE_TEMPLATE[r].split('');
      maze.push(row);
      for (var c = 0; c < COLS; c++) {
        if (row[c] === '.' || row[c] === 'o') totalDots++;
      }
    }
    dotsRemaining = totalDots;
    dotsEaten = 0;
    cherry.active = false;
    cherry.timer = 0;
  }

  function resetPositions() {
    pacman.x = 13.5;
    pacman.y = 23;
    pacman.dx = -1;
    pacman.dy = 0;
    pacman.nextDx = -1;
    pacman.nextDy = 0;
    pacman.mouthAngle = 0.25;
    pacman.deathProgress = 0;
    frightenedTimer = 0;
    ghostCombo = 0;
    roundElapsed = 0;
    ghosts = makeGhosts();
  }

  function startNewGame() {
    score = 0;
    lives = 3;
    levelNum = 1;
    extraLifeAwarded = false;
    roundReported = false;
    floatingScores = [];
    loadMaze();
    resetPositions();
    phase = 'READY';
    phaseTimer = 1.5;
  }

  function nextLevel() {
    levelNum++;
    loadMaze();
    resetPositions();
    phase = 'READY';
    phaseTimer = 1.6;
  }

  function tileAt(c, r) {
    if (r < 0 || r >= ROWS) return '#';
    var wc = ((c % COLS) + COLS) % COLS;
    return maze[r][wc];
  }

  function isWalkableForPacman(c, r) {
    if (r === 14 && (c < 0 || c >= COLS)) return true;
    var ch = tileAt(c, r);
    return ch !== '#' && ch !== '_' && ch !== '-' && ch !== '=';
  }

  function isWalkableForGhost(c, r, allowDoor) {
    if (r === 14 && (c < 0 || c >= COLS)) return true;
    var ch = tileAt(c, r);
    if (ch === '#' || ch === '_') return false;
    if (ch === '-' || ch === '=') return Boolean(allowDoor);
    return true;
  }

  function getWaveMode(t) {
    if (t < 7) return 'scatter';
    if (t < 27) return 'chase';
    if (t < 34) return 'scatter';
    if (t < 54) return 'chase';
    if (t < 59) return 'scatter';
    if (t < 79) return 'chase';
    if (t < 84) return 'scatter';
    return 'chase';
  }

  function addScore(pts) {
    score += pts;
    if (score > highScore) highScore = score;
    if (!extraLifeAwarded && score >= 10000) {
      extraLifeAwarded = true;
      lives++;
    }
    if (RULE === 'reach_score' && score >= TARGET_SCORE) {
      reportOutcome('condition_met');
    }
  }

  function handleDirectionInput(dx, dy) {
    ensureAudio();
    if (phase === 'GAME_OVER') {
      startNewGame();
      pacman.nextDx = dx;
      pacman.nextDy = dy;
      return;
    }
    pacman.nextDx = dx;
    pacman.nextDy = dy;
  }

  function processKey(k) {
    if (k === 'ArrowUp' || k === 'w' || k === 'W') {
      handleDirectionInput(0, -1);
      return true;
    }
    if (k === 'ArrowDown' || k === 's' || k === 'S') {
      handleDirectionInput(0, 1);
      return true;
    }
    if (k === 'ArrowLeft' || k === 'a' || k === 'A') {
      handleDirectionInput(-1, 0);
      return true;
    }
    if (k === 'ArrowRight' || k === 'd' || k === 'D') {
      handleDirectionInput(1, 0);
      return true;
    }
    if (k === ' ' || k === 'Enter') {
      ensureAudio();
      if (phase === 'GAME_OVER') startNewGame();
      return true;
    }
    return false;
  }

  window.addEventListener('keydown', function(e) {
    if (processKey(e.key)) e.preventDefault();
  });

  window.addEventListener('message', function(event) {
    if (event.source !== window.parent) return;
    var d = event.data;
    if (d && d.type === 'MEUSI_KEY' && typeof d.key === 'string') {
      processKey(d.key);
    }
  });

  var touchStartX = null;
  var touchStartY = null;
  canvas.addEventListener('touchstart', function(e) {
    ensureAudio();
    if (e.touches.length > 0) {
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', function(e) {
    if (touchStartX === null || touchStartY === null || e.touches.length === 0) return;
    var dx = e.touches[0].clientX - touchStartX;
    var dy = e.touches[0].clientY - touchStartY;
    if (Math.abs(dx) > 16 || Math.abs(dy) > 16) {
      if (Math.abs(dx) > Math.abs(dy)) {
        handleDirectionInput(dx > 0 ? 1 : -1, 0);
      } else {
        handleDirectionInput(0, dy > 0 ? 1 : -1);
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });
  canvas.addEventListener('mousedown', function(e) {
    ensureAudio();
    canvas.focus();
    if (phase === 'GAME_OVER') {
      startNewGame();
      return;
    }
    var rect = canvas.getBoundingClientRect();
    var clickX = ((e.clientX - rect.left) / rect.width) * COLS;
    var clickY = (((e.clientY - rect.top) / rect.height) * canvas.height - MAZE_TOP) / TILE;
    var vx = clickX - pacman.x;
    var vy = clickY - pacman.y;
    if (Math.abs(vx) > Math.abs(vy)) {
      handleDirectionInput(vx > 0 ? 1 : -1, 0);
    } else if (Math.abs(vy) > 0.2) {
      handleDirectionInput(0, vy > 0 ? 1 : -1);
    }
  });

  function updatePacman(dt) {
    if (pacman.nextDx === -pacman.dx && pacman.nextDy === -pacman.dy && (pacman.nextDx !== 0 || pacman.nextDy !== 0)) {
      pacman.dx = pacman.nextDx;
      pacman.dy = pacman.nextDy;
    }

    var speed = pacman.speed * (frightenedTimer > 0 ? 1.05 : 1.0);
    var dist = speed * dt;
    var steps = Math.max(1, Math.ceil(dist / 0.1));
    var stepDist = dist / steps;

    for (var s = 0; s < steps; s++) {
      var rx = Math.round(pacman.x);
      var ry = Math.round(pacman.y);

      if ((pacman.nextDx !== pacman.dx || pacman.nextDy !== pacman.dy) &&
          Math.abs(pacman.x - rx) <= 0.16 && Math.abs(pacman.y - ry) <= 0.16) {
        if (isWalkableForPacman(rx + pacman.nextDx, ry + pacman.nextDy)) {
          pacman.x = rx;
          pacman.y = ry;
          pacman.dx = pacman.nextDx;
          pacman.dy = pacman.nextDy;
        }
      }

      var nx = pacman.x + pacman.dx * stepDist;
      var ny = pacman.y + pacman.dy * stepDist;

      if (Math.round(pacman.y) === 14) {
        if (nx < -0.5) nx = 27.5;
        else if (nx > 27.5) nx = -0.5;
      }

      if (pacman.dx > 0 && nx > rx && !isWalkableForPacman(rx + 1, ry)) {
        nx = rx;
      } else if (pacman.dx < 0 && nx < rx && !isWalkableForPacman(rx - 1, ry)) {
        nx = rx;
      }
      if (pacman.dy > 0 && ny > ry && !isWalkableForPacman(rx, ry + 1)) {
        ny = ry;
      } else if (pacman.dy < 0 && ny < ry && !isWalkableForPacman(rx, ry - 1)) {
        ny = ry;
      }

      pacman.x = nx;
      pacman.y = ny;

      if (pacman.dx !== 0 || pacman.dy !== 0) {
        var canMove = isWalkableForPacman(rx + pacman.dx, ry + pacman.dy) ||
          Math.abs(nx - rx) > 0.001 || Math.abs(ny - ry) > 0.001;
        if (canMove) {
          pacman.mouthAngle += pacman.mouthDir * stepDist * 2.3;
          if (pacman.mouthAngle >= 0.72) {
            pacman.mouthAngle = 0.72;
            pacman.mouthDir = -1;
          } else if (pacman.mouthAngle <= 0.04) {
            pacman.mouthAngle = 0.04;
            pacman.mouthDir = 1;
          }
        }
      }

      var tc = Math.round(pacman.x);
      var tr = Math.round(pacman.y);
      if (tc >= 0 && tc < COLS && tr >= 0 && tr < ROWS) {
        var ch = maze[tr][tc];
        if (ch === '.' || ch === 'o') {
          maze[tr][tc] = ' ';
          dotsRemaining--;
          dotsEaten++;
          if (ch === 'o') {
            addScore(50);
            playPowerPelletSound();
            frightenedTimer = Math.max(4.5, 7.5 - (levelNum - 1) * 0.5);
            ghostCombo = 0;
            for (var gi = 0; gi < ghosts.length; gi++) {
              var g = ghosts[gi];
              if (g.mode === 'scatter' || g.mode === 'chase') {
                g.mode = 'frightened';
                g.dx = -g.dx;
                g.dy = -g.dy;
              }
            }
          } else {
            addScore(10);
            playWaka();
          }

          if ((dotsEaten === 70 || dotsEaten === 170) && !cherry.active) {
            cherry.active = true;
            cherry.timer = 9.5;
          }

          if (dotsRemaining <= 0) {
            if (RULE === 'clear_level') {
              reportOutcome('condition_met');
            } else if (RULE === 'game_over_by_ghost') {
              reportOutcome('condition_missed');
            }
            phase = 'LEVEL_CLEAR';
            phaseTimer = 1.8;
            return;
          }
        }
      }

      if (cherry.active && Math.hypot(pacman.x - cherry.x, pacman.y - cherry.y) < 0.7) {
        cherry.active = false;
        addScore(100);
        playEatGhostSound();
        floatingScores.push({ x: cherry.x, y: cherry.y, text: '100', timer: 1.0, color: '#ff88cc' });
      }
    }
  }

  function getGhostTarget(g) {
    if (g.mode === 'eaten') return { x: 13.5, y: 11 };
    if (g.mode === 'scatter') return { x: g.scatterX, y: g.scatterY };

    var px = Math.round(pacman.x);
    var py = Math.round(pacman.y);
    if (g.id === 'blinky') return { x: px, y: py };
    if (g.id === 'pinky') {
      var tx = px + pacman.dx * 4;
      var ty = py + pacman.dy * 4;
      if (pacman.dy === -1) tx -= 4;
      return { x: tx, y: ty };
    }
    if (g.id === 'inky') {
      var blinky = ghosts[0];
      var ax = px + pacman.dx * 2;
      var ay = py + pacman.dy * 2;
      return { x: ax + (ax - Math.round(blinky.x)), y: ay + (ay - Math.round(blinky.y)) };
    }
    var distSq = Math.pow(g.x - pacman.x, 2) + Math.pow(g.y - pacman.y, 2);
    if (distSq > 64) return { x: px, y: py };
    return { x: g.scatterX, y: g.scatterY };
  }

  function chooseGhostDirection(g, tx, ty) {
    var target = getGhostTarget(g);
    var bestDir = null;
    var bestScore = Infinity;
    var allowDoor = (g.mode === 'eaten' || g.mode === 'exiting');

    for (var i = 0; i < DIRS.length; i++) {
      var d = DIRS[i];
      if (d.dx === -g.dx && d.dy === -g.dy) continue;
      if (d.dy === -1 && (g.mode === 'scatter' || g.mode === 'chase') && NO_UP_TILES[tx + ',' + ty]) {
        continue;
      }
      var nx = tx + d.dx;
      var ny = ty + d.dy;
      if (!isWalkableForGhost(nx, ny, allowDoor)) continue;

      if (g.mode === 'frightened') {
        var rScore = Math.random();
        if (rScore < bestScore) {
          bestScore = rScore;
          bestDir = d;
        }
      } else {
        var distSq = Math.pow(nx - target.x, 2) + Math.pow(ny - target.y, 2);
        if (distSq < bestScore) {
          bestScore = distSq;
          bestDir = d;
        }
      }
    }

    if (!bestDir) {
      for (var j = 0; j < DIRS.length; j++) {
        var fd = DIRS[j];
        if (isWalkableForGhost(tx + fd.dx, ty + fd.dy, allowDoor)) return fd;
      }
      return { dx: g.dx, dy: g.dy };
    }
    return bestDir;
  }

  function updateGhosts(dt) {
    var waveMode = getWaveMode(roundElapsed);
    if (frightenedTimer > 0) {
      frightenedTimer -= dt;
      if (frightenedTimer <= 0) {
        frightenedTimer = 0;
        for (var i = 0; i < ghosts.length; i++) {
          if (ghosts[i].mode === 'frightened') ghosts[i].mode = waveMode;
        }
      }
    }

    for (var gi = 0; gi < ghosts.length; gi++) {
      var g = ghosts[gi];

      if (g.mode === 'in_house') {
        g.bobPhase += dt * 7;
        g.y = 14 + Math.sin(g.bobPhase) * 0.25;
        if (dotsEaten >= g.releaseDots || roundElapsed >= g.releaseDelay) {
          g.mode = 'exiting';
          g.y = 14;
        }
        continue;
      }

      if (g.mode === 'exiting') {
        var exitSpeed = 4.5 * dt;
        if (Math.abs(g.x - 13.5) > 0.08) {
          g.dx = g.x < 13.5 ? 1 : -1;
          g.dy = 0;
          g.x += g.dx * exitSpeed;
          if (Math.abs(g.x - 13.5) <= 0.08) g.x = 13.5;
        } else {
          g.x = 13.5;
          g.dx = 0;
          g.dy = -1;
          g.y -= exitSpeed;
          if (g.y <= 11) {
            g.y = 11;
            g.dx = -1;
            g.dy = 0;
            g.mode = frightenedTimer > 0 ? 'frightened' : waveMode;
          }
        }
        continue;
      }

      if (g.mode === 'scatter' || g.mode === 'chase') {
        if (g.mode !== waveMode) {
          g.mode = waveMode;
          g.dx = -g.dx;
          g.dy = -g.dy;
        }
      }

      var baseSpeed = 8.4 + Math.min(1.4, (levelNum - 1) * 0.25);
      var gSpeed = baseSpeed;
      if (g.mode === 'frightened') gSpeed = 5.2;
      else if (g.mode === 'eaten') gSpeed = 15.0;
      else if (Math.round(g.y) === 14 && (g.x < 5 || g.x > 22)) gSpeed = 4.8;

      var totalDist = gSpeed * dt;
      var steps = Math.max(1, Math.ceil(totalDist / 0.1));
      var stepDist = totalDist / steps;

      for (var s = 0; s < steps; s++) {
        var prevX = g.x;
        var prevY = g.y;
        g.x += g.dx * stepDist;
        g.y += g.dy * stepDist;

        if (Math.round(g.y) === 14) {
          if (g.x < -0.5) g.x = 27.5;
          else if (g.x > 27.5) g.x = -0.5;
        }

        if (g.mode === 'eaten' && Math.abs(g.x - 13.5) < 0.2 && Math.abs(g.y - 11) < 0.2) {
          g.x = 13.5;
          g.y = 14;
          g.mode = 'exiting';
          break;
        }

        var cx = Math.round(prevX);
        var cy = Math.round(prevY);
        var crossedH = (g.dx > 0 && prevX <= cx && g.x >= cx) || (g.dx < 0 && prevX >= cx && g.x <= cx);
        var crossedV = (g.dy > 0 && prevY <= cy && g.y >= cy) || (g.dy < 0 && prevY >= cy && g.y <= cy);

        if ((crossedH || crossedV) && cx >= 0 && cx < COLS && cy >= 0 && cy < ROWS) {
          g.x = cx;
          g.y = cy;
          var chosen = chooseGhostDirection(g, cx, cy);
          g.dx = chosen.dx;
          g.dy = chosen.dy;
        }
      }

      if (Math.hypot(g.x - pacman.x, g.y - pacman.y) < 0.68) {
        if (g.mode === 'frightened') {
          g.mode = 'eaten';
          ghostCombo++;
          var bonus = Math.min(1600, 200 * Math.pow(2, ghostCombo - 1));
          addScore(bonus);
          playEatGhostSound();
          floatingScores.push({ x: g.x, y: g.y, text: String(bonus), timer: 0.9, color: '#00ffff' });
          if (RULE === 'eat_ghost') {
            reportOutcome('condition_met');
          }
        } else if (g.mode === 'scatter' || g.mode === 'chase') {
          phase = 'DYING';
          phaseTimer = 1.45;
          pacman.deathProgress = 0;
          playDeathSound();
          return;
        }
      }
    }
  }

  function update(dt) {
    globalTime += dt;

    if (cherry.active) {
      cherry.timer -= dt;
      if (cherry.timer <= 0) cherry.active = false;
    }

    for (var fi = floatingScores.length - 1; fi >= 0; fi--) {
      floatingScores[fi].timer -= dt;
      if (floatingScores[fi].timer <= 0) floatingScores.splice(fi, 1);
    }

    if (phase === 'READY') {
      phaseTimer -= dt;
      if (phaseTimer <= 0) phase = 'PLAYING';
      return;
    }

    if (phase === 'PLAYING') {
      roundElapsed += dt;
      updatePacman(dt);
      if (phase === 'PLAYING') updateGhosts(dt);
      return;
    }

    if (phase === 'DYING') {
      phaseTimer -= dt;
      pacman.deathProgress = Math.min(1, Math.max(0, (1.15 - phaseTimer) / 0.95));
      if (phaseTimer <= 0) {
        lives--;
        if (lives <= 0) {
          phase = 'GAME_OVER';
          if (RULE === 'game_over_by_ghost') {
            reportOutcome('condition_met');
          } else if (RULE === 'clear_level' || RULE === 'reach_score' || RULE === 'eat_ghost') {
            reportOutcome('condition_missed');
          }
        } else {
          resetPositions();
          phase = 'READY';
          phaseTimer = 1.3;
        }
      }
      return;
    }

    if (phase === 'LEVEL_CLEAR') {
      phaseTimer -= dt;
      if (phaseTimer <= 0) nextLevel();
    }
  }

  function isSolidWallDraw(c, r) {
    if (r < 0 || r >= ROWS) return false;
    if (c < 0 || c >= COLS) {
      return (r === 13 || r === 15);
    }
    return maze[r][c] === '#';
  }

  function drawMaze() {
    var wallBlue = (phase === 'LEVEL_CLEAR' && Math.floor(globalTime * 8) % 2 === 1) ? '#ffffff' : '#2121ff';
    ctx.strokeStyle = wallBlue;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.4;

    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var ch = maze[r][c];
        var px = c * TILE;
        var py = MAZE_TOP + r * TILE;

        if (ch === '-') {
          ctx.fillStyle = '#ffb8ff';
          ctx.fillRect(px, py + TILE * 0.42, TILE, 3.2);
          continue;
        }

        if (ch !== '#') continue;

        var nWall = isSolidWallDraw(c, r - 1);
        var sWall = isSolidWallDraw(c, r + 1);
        var wWall = isSolidWallDraw(c - 1, r);
        var eWall = isSolidWallDraw(c + 1, r);

        ctx.beginPath();
        if (!nWall) {
          ctx.moveTo(px + 2, py + 3);
          ctx.lineTo(px + TILE - 2, py + 3);
        }
        if (!sWall) {
          ctx.moveTo(px + 2, py + TILE - 3);
          ctx.lineTo(px + TILE - 2, py + TILE - 3);
        }
        if (!wWall) {
          ctx.moveTo(px + 3, py + 2);
          ctx.lineTo(px + 3, py + TILE - 2);
        }
        if (!eWall) {
          ctx.moveTo(px + TILE - 3, py + 2);
          ctx.lineTo(px + TILE - 3, py + TILE - 2);
        }
        ctx.stroke();

        // Corner/straight continuity bridges
        ctx.beginPath();
        if (nWall && sWall && !wWall && eWall) {
          ctx.moveTo(px + 3, py); ctx.lineTo(px + 3, py + TILE);
        }
        if (nWall && sWall && wWall && !eWall) {
          ctx.moveTo(px + TILE - 3, py); ctx.lineTo(px + TILE - 3, py + TILE);
        }
        if (wWall && eWall && !nWall && sWall) {
          ctx.moveTo(px, py + 3); ctx.lineTo(px + TILE, py + 3);
        }
        if (wWall && eWall && nWall && !sWall) {
          ctx.moveTo(px, py + TILE - 3); ctx.lineTo(px + TILE, py + TILE - 3);
        }
        ctx.stroke();
      }
    }

    var powerVisible = Math.floor(globalTime * 6) % 2 === 0;
    ctx.fillStyle = '#ffb8ae';
    for (var r2 = 0; r2 < ROWS; r2++) {
      for (var c2 = 0; c2 < COLS; c2++) {
        var tile = maze[r2][c2];
        var cx = c2 * TILE + TILE * 0.5;
        var cy = MAZE_TOP + r2 * TILE + TILE * 0.5;
        if (tile === '.') {
          ctx.fillRect(cx - 1.6, cy - 1.6, 3.2, 3.2);
        } else if (tile === 'o' && powerVisible) {
          ctx.beginPath();
          ctx.arc(cx, cy, 5.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }

  function drawCherry(cx, cy, r) {
    ctx.strokeStyle = '#22c55e';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 2, cy + 2);
    ctx.quadraticCurveTo(cx + 1, cy - r * 0.9, cx + 4, cy - r * 0.65);
    ctx.moveTo(cx + 3, cy + 3);
    ctx.quadraticCurveTo(cx + 4, cy - r * 0.55, cx + 4, cy - r * 0.65);
    ctx.stroke();

    ctx.fillStyle = '#ff0000';
    ctx.beginPath();
    ctx.arc(cx - 2.5, cy + 3, 3.4, 0, Math.PI * 2);
    ctx.arc(cx + 2.8, cy + 4, 3.4, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(cx - 3.8, cy + 1.4, 1.5, 1.5);
    ctx.fillRect(cx + 1.5, cy + 2.4, 1.5, 1.5);
  }

  function drawPacman() {
    var cx = (pacman.x + 0.5) * TILE;
    var cy = MAZE_TOP + (pacman.y + 0.5) * TILE;
    var radius = TILE * 0.72;

    if (phase === 'DYING') {
      if (pacman.deathProgress >= 0.98) return;
      var open = pacman.deathProgress * Math.PI;
      ctx.fillStyle = '#ffff00';
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius * (1 - pacman.deathProgress * 0.25), -Math.PI / 2 + open, Math.PI * 1.5 - open);
      ctx.closePath();
      ctx.fill();
      return;
    }

    var baseAngle = 0;
    if (pacman.dx === -1) baseAngle = Math.PI;
    else if (pacman.dy === -1) baseAngle = -Math.PI / 2;
    else if (pacman.dy === 1) baseAngle = Math.PI / 2;

    var mouth = phase === 'READY' ? 0.22 : pacman.mouthAngle;
    ctx.fillStyle = '#ffff00';
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, baseAngle + mouth, baseAngle + Math.PI * 2 - mouth);
    ctx.closePath();
    ctx.fill();
  }

  function drawGhost(g) {
    if (phase === 'DYING') return;
    var cx = (g.x + 0.5) * TILE;
    var cy = MAZE_TOP + (g.y + 0.5) * TILE;
    var r = TILE * 0.72;

    if (g.mode !== 'eaten') {
      var bodyColor = g.color;
      if (g.mode === 'frightened') {
        var flashing = frightenedTimer < 2.0 && Math.floor(globalTime * 10) % 2 === 0;
        bodyColor = flashing ? '#ffffff' : '#2121de';
      }
      ctx.fillStyle = bodyColor;
      ctx.beginPath();
      ctx.arc(cx, cy - 1, r, Math.PI, 0, false);
      ctx.lineTo(cx + r, cy + r);
      var wave = Math.floor(globalTime * 10) % 2 === 0 ? 1 : -1;
      for (var i = 0; i < 4; i++) {
        var xEnd = cx + r - ((i + 1) * (2 * r)) / 4;
        var peakY = cy + r - (i % 2 === 0 ? 3.2 : 0.4) * (wave > 0 ? 1 : 0.7);
        ctx.lineTo(xEnd + r * 0.25, peakY);
        ctx.lineTo(xEnd, cy + r);
      }
      ctx.closePath();
      ctx.fill();
    }

    if (g.mode === 'frightened') {
      var faceCol = (frightenedTimer < 2.0 && Math.floor(globalTime * 10) % 2 === 0) ? '#ff0000' : '#ffb8ae';
      ctx.fillStyle = faceCol;
      ctx.fillRect(cx - 4.5, cy - 3.5, 2.5, 2.5);
      ctx.fillRect(cx + 2, cy - 3.5, 2.5, 2.5);
      ctx.strokeStyle = faceCol;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(cx - 5.5, cy + 3);
      ctx.lineTo(cx - 3, cy + 1.5);
      ctx.lineTo(cx, cy + 3);
      ctx.lineTo(cx + 3, cy + 1.5);
      ctx.lineTo(cx + 5.5, cy + 3);
      ctx.stroke();
      return;
    }

    var eyeDx = g.dx * 1.8;
    var eyeDy = g.dy * 1.8;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(cx - 4, cy - 2.2, 3.0, 3.8, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 4, cy - 2.2, 3.0, 3.8, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#1d4ed8';
    ctx.beginPath();
    ctx.arc(cx - 4 + eyeDx, cy - 2.2 + eyeDy, 1.7, 0, Math.PI * 2);
    ctx.arc(cx + 4 + eyeDx, cy - 2.2 + eyeDy, 1.7, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawHud() {
    ctx.textBaseline = 'top';
    ctx.font = 'bold 14px "Courier New", Courier, monospace';
    ctx.textAlign = 'left';
    if (Math.floor(globalTime * 4) % 2 === 0 || phase !== 'PLAYING') {
      ctx.fillStyle = '#dedeff';
      ctx.fillText('1UP', 36, 4);
    }
    ctx.fillStyle = '#dedeff';
    ctx.textAlign = 'right';
    ctx.fillText(String(score).padStart(2, '0'), 96, 22);

    ctx.textAlign = 'center';
    ctx.fillText('HIGH SCORE', canvas.width / 2, 4);
    ctx.fillText(String(highScore).padStart(2, '0'), canvas.width / 2, 22);

    if (phase === 'READY') {
      ctx.fillStyle = '#ffff00';
      ctx.textAlign = 'center';
      ctx.font = 'bold 15px "Courier New", Courier, monospace';
      ctx.fillText('READY!', 14 * TILE, MAZE_TOP + 17.1 * TILE);
    } else if (phase === 'GAME_OVER') {
      ctx.fillStyle = '#ff0000';
      ctx.textAlign = 'center';
      ctx.font = 'bold 15px "Courier New", Courier, monospace';
      ctx.fillText('GAME OVER', 14 * TILE, MAZE_TOP + 17.1 * TILE);
    } else if (phase === 'LEVEL_CLEAR') {
      ctx.fillStyle = '#00ffff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 14px "Courier New", Courier, monospace';
      ctx.fillText('STAGE CLEAR!', 14 * TILE, MAZE_TOP + 17.1 * TILE);
    }

    var footY = MAZE_TOP + ROWS * TILE + 15;
    for (var i = 0; i < Math.max(0, lives - 1); i++) {
      var lx = 36 + i * 24;
      ctx.fillStyle = '#ffff00';
      ctx.beginPath();
      ctx.moveTo(lx, footY);
      ctx.arc(lx, footY, 8.5, Math.PI + 0.45, Math.PI * 3 - 0.45);
      ctx.closePath();
      ctx.fill();
    }
    if (phase === 'GAME_OVER') {
      ctx.fillStyle = '#dedeff';
      ctx.textAlign = 'center';
      ctx.font = 'bold 11px "Courier New", Courier, monospace';
      ctx.fillText('PRESS KEY OR CLICK TO PLAY AGAIN', canvas.width / 2, footY - 6);
    }
    drawCherry(canvas.width - 36, footY - 2, 7);

    ctx.font = 'bold 12px "Courier New", Courier, monospace';
    ctx.textAlign = 'center';
    for (var fi = 0; fi < floatingScores.length; fi++) {
      var fs = floatingScores[fi];
      ctx.fillStyle = fs.color;
      ctx.fillText(fs.text, (fs.x + 0.5) * TILE, MAZE_TOP + (fs.y + 0.1) * TILE);
    }
  }

  function render() {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    drawMaze();
    if (cherry.active) {
      drawCherry((cherry.x + 0.5) * TILE, MAZE_TOP + (cherry.y + 0.5) * TILE, 8);
    }
    drawPacman();
    for (var i = 0; i < ghosts.length; i++) {
      drawGhost(ghosts[i]);
    }
    drawHud();
  }

  var lastTs = performance.now();
  function loop(ts) {
    var dt = Math.min(0.033, Math.max(0.001, (ts - lastTs) / 1000));
    lastTs = ts;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }

  startNewGame();
  requestAnimationFrame(loop);
})();
</script>
</body>
</html>`;
}
