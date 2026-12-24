const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const scoreEl = document.getElementById('score');
const highScoreEl = document.getElementById('high-score');
const levelEl = document.getElementById('level');
const livesEl = document.getElementById('lives');
const overlay = document.getElementById('overlay');
const overlayTitle = document.getElementById('overlay-title');
const overlayMsg = document.getElementById('overlay-msg');
const startBtn = document.getElementById('start-btn');
const muteBtn = document.getElementById('mute-btn');

const TILE = 16;
const COLS = 28;
const ROWS = 31;

// 1 = wall, 2 = dot, 3 = power pellet, 0 = empty, 4 = ghost gate
const BASE_MAP = [
  "1111111111111111111111111111",
  "1222222222222112222222222221",
  "1211112111112112111112111121",
  "1311112111112112111112111131",
  "1211112111112112111112111121",
  "1222222222222222222222222221",
  "1211112112111111112112111121",
  "1211112112111111112112111121",
  "1222222112222112222112222221",
  "1111112111110110111112111111",
  "0000012111110110111112100000",
  "0000012110000000000112100000",
  "0000012110111441110112100000",
  "1111112110100000010112111111",
  "0000002000100000010002000000",
  "1111112110100000010112111111",
  "0000012110111111110112100000",
  "0000012110000000000112100000",
  "0000012110111111110112100000",
  "1111112110111111110112111111",
  "1222222222222112222222222221",
  "1211112111112112111112111121",
  "1211112111112112111112111121",
  "1322112222222002222222112231",
  "1112112112111111112112112111",
  "1112112112111111112112112111",
  "1222222112222112222112222221",
  "1211111111112112111111111121",
  "1211111111112112111111111121",
  "1222222222222222222222222221",
  "1111111111111111111111111111"
];

let map = [];
let score = 0;
let highScore = Number(localStorage.getItem('pacmanHighScore')) || 0;
let level = 1;
let lives = 3;
let running = false;
let muted = false;
let animationId = null;
let lastTime = 0;
let frightenedTimer = 0;
let invulnTimer = 0;
let totalDots = 0;
let chompPhase = 0;

highScoreEl.textContent = highScore;

// Safe Web Audio setup
let audioCtx = null;
function playTone(freq, duration, type = 'sine', volume = 0.06) {
  if (muted) return;
  try {
    if (!audioCtx) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return;
      audioCtx = new AudioContextClass();
    }
    if (audioCtx.state === 'suspended') audioCtx.resume();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  } catch (err) {
    // Ignore audio errors so gameplay keeps running
  }
}

const DIRS = {
  left:  { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  up:    { x: 0, y: -1 },
  down:  { x: 0, y: 1 }
};

let pacman = {};
let ghosts = [];

function cloneMap() {
  totalDots = 0;
  map = BASE_MAP.map(row =>
    row.split('').map(ch => {
      const val = Number(ch);
      if (val === 2 || val === 3) totalDots++;
      return val;
    })
  );
}

function resetEntities() {
  pacman = {
    x: 13.5 * TILE,
    y: 23.5 * TILE,
    dir: DIRS.left,
    nextDir: DIRS.left,
    speed: 92 + (level - 1) * 6
  };

  ghosts = [
    { name: 'Blinky', color: '#ff0000', x: 13.5 * TILE, y: 11.5 * TILE, dir: DIRS.left,  speed: 74 + level * 4, lastTile: '', released: true },
    { name: 'Pinky',  color: '#ffb8ff', x: 13.5 * TILE, y: 14.5 * TILE, dir: DIRS.up,    speed: 70 + level * 4, lastTile: '', released: false, releaseTimer: 1.5 },
    { name: 'Inky',   color: '#00ffff', x: 11.5 * TILE, y: 14.5 * TILE, dir: DIRS.up,    speed: 68 + level * 4, lastTile: '', released: false, releaseTimer: 4.0 },
    { name: 'Clyde',  color: '#ffb852', x: 15.5 * TILE, y: 14.5 * TILE, dir: DIRS.up,    speed: 66 + level * 4, lastTile: '', released: false, releaseTimer: 6.5 }
  ];
}

function updateHUD() {
  scoreEl.textContent = score;
  if (score > highScore) {
    highScore = score;
    localStorage.setItem('pacmanHighScore', highScore);
  }
  highScoreEl.textContent = highScore;
  levelEl.textContent = level;
  livesEl.innerHTML = '';
  for (let i = 0; i < lives; i++) {
    const icon = document.createElement('div');
    icon.className = 'life-icon';
    livesEl.appendChild(icon);
  }
}

function isWall(col, row, allowGate = false) {
  if (col < 0 || col >= COLS) return false;
  if (row < 0 || row >= ROWS) return true;
  const tile = map[row][col];
  if (tile === 1) return true;
  if (tile === 4 && !allowGate) return true;
  return false;
}

function canMove(x, y, dir, allowGate = false) {
  const col = Math.floor(x / TILE) + dir.x;
  const row = Math.floor(y / TILE) + dir.y;
  return !isWall(col, row, allowGate);
}

function centerOfTile(pos) {
  return Math.floor(pos / TILE) * TILE + TILE / 2;
}

function nearCenter(pos) {
  return Math.abs(pos - centerOfTile(pos)) < 3.5;
}

function wrapTunnel(entity) {
  if (entity.x < -TILE / 2) entity.x = COLS * TILE + TILE / 2;
  if (entity.x > COLS * TILE + TILE / 2) entity.x = -TILE / 2;
}

function updatePacman(dt) {
  const step = pacman.speed * dt;
  const col = Math.floor(pacman.x / TILE);
  const row = Math.floor(pacman.y / TILE);
  const cx = col * TILE + TILE / 2;
  const cy = row * TILE + TILE / 2;

  const isReverse =
    pacman.nextDir.x === -pacman.dir.x && pacman.nextDir.y === -pacman.dir.y;

  // Instant reverse anytime
  if (isReverse) {
    pacman.dir = pacman.nextDir;
  } else if (
    (pacman.nextDir.x !== pacman.dir.x || pacman.nextDir.y !== pacman.dir.y) &&
    Math.abs(pacman.x - cx) <= step + 2 &&
    Math.abs(pacman.y - cy) <= step + 2
  ) {
    // Only turn if the next tile in nextDir is actually open
    if (!isWall(col + pacman.nextDir.x, row + pacman.nextDir.y, false)) {
      pacman.x = cx;
      pacman.y = cy;
      pacman.dir = pacman.nextDir;
    }
    // If blocked, keep moving continuously in pacman.dir
  }

  // Move continuously in pacman.dir until reaching a wall's tile center
  const distToWall =
    pacman.dir.x !== 0
      ? (cx - pacman.x) * pacman.dir.x
      : (cy - pacman.y) * pacman.dir.y;

  const nextTileBlocked = isWall(col + pacman.dir.x, row + pacman.dir.y, false);

  if (nextTileBlocked && distToWall <= 0) {
    pacman.x = cx;
    pacman.y = cy;
  } else {
    pacman.x += pacman.dir.x * step;
    pacman.y += pacman.dir.y * step;
    chompPhase += dt * 14;
  }

  wrapTunnel(pacman);

  const eatCol = Math.floor(pacman.x / TILE);
  const eatRow = Math.floor(pacman.y / TILE);
  if (eatRow >= 0 && eatRow < ROWS && eatCol >= 0 && eatCol < COLS) {
    const tile = map[eatRow][eatCol];
    if (tile === 2) {
      map[eatRow][eatCol] = 0;
      score += 10;
      totalDots--;
      playTone(520, 0.05, 'triangle', 0.04);
      updateHUD();
    } else if (tile === 3) {
      map[eatRow][eatCol] = 0;
      score += 50;
      totalDots--;
      frightenedTimer = Math.max(4, 8 - (level - 1) * 0.6);
      playTone(300, 0.2, 'square', 0.06);
      updateHUD();
    }
  }

  if (totalDots === 0) {
    level++;
    cloneMap();
    resetEntities();
    frightenedTimer = 0;
    updateHUD();
    playTone(700, 0.25, 'triangle', 0.07);
  }
}

function updateGhosts(dt) {
  const dirsList = [DIRS.up, DIRS.down, DIRS.left, DIRS.right];

  ghosts.forEach(g => {
    // Release ghosts smoothly out of the ghost house
    if (!g.released) {
      g.releaseTimer -= dt;
      if (g.releaseTimer <= 0) {
        const doorX = 13.5 * TILE;
        const doorY = 11.5 * TILE;
        const spd = 60 * dt;

        if (Math.abs(g.x - doorX) > 2) {
          g.x += Math.sign(doorX - g.x) * spd;
        } else {
          g.x = doorX;
          g.y -= spd;
          if (g.y <= doorY) {
            g.y = doorY;
            g.dir = Math.random() < 0.5 ? DIRS.left : DIRS.right;
            g.released = true;
            g.lastTile = '';
          }
        }
      }
      return;
    }

    const spd = frightenedTimer > 0 ? g.speed * 0.6 : g.speed;
    const step = spd * dt;
    const col = Math.floor(g.x / TILE);
    const row = Math.floor(g.y / TILE);
    const cx = col * TILE + TILE / 2;
    const cy = row * TILE + TILE / 2;
    const tileKey = `${col},${row}`;

    // Make one turn decision whenever entering a new tile center
    if (
      Math.abs(g.x - cx) <= step + 1.5 &&
      Math.abs(g.y - cy) <= step + 1.5 &&
      g.lastTile !== tileKey
    ) {
      g.lastTile = tileKey;

      // Prefer directions that don't immediately reverse
      let possible = dirsList.filter(d => {
        if (d.x === -g.dir.x && d.y === -g.dir.y) return false;
        return !isWall(col + d.x, row + d.y, false);
      });

      // Only allow reversing if it's a true dead end
      if (possible.length === 0) {
        possible = dirsList.filter(d => !isWall(col + d.x, row + d.y, false));
      }

      if (possible.length > 0) {
        let chosen;
        if (frightenedTimer > 0) {
          chosen = possible[Math.floor(Math.random() * possible.length)];
        } else {
          possible.sort((a, b) => {
            const ax = cx + a.x * TILE - pacman.x;
            const ay = cy + a.y * TILE - pacman.y;
            const bx = cx + b.x * TILE - pacman.x;
            const by = cy + b.y * TILE - pacman.y;
            return (ax * ax + ay * ay) - (bx * bx + by * by);
          });
          chosen = Math.random() < 0.75 ? possible[0] : possible[Math.floor(Math.random() * possible.length)];
        }

        if (chosen.x !== g.dir.x || chosen.y !== g.dir.y) {
          g.x = cx;
          g.y = cy;
        }
        g.dir = chosen;
      }
    }

    // Move continuously until reaching a blocked tile center
    const distToCenter =
      g.dir.x !== 0
        ? (cx - g.x) * g.dir.x
        : (cy - g.y) * g.dir.y;
    const nextBlocked = isWall(col + g.dir.x, row + g.dir.y, false);

    if (nextBlocked && distToCenter <= 0) {
      g.x = cx;
      g.y = cy;
      g.dir = { x: -g.dir.x, y: -g.dir.y };
      g.lastTile = '';
    } else {
      g.x += g.dir.x * step;
      g.y += g.dir.y * step;
    }

    wrapTunnel(g);

    // Collision with Pac-Man
    const dx = g.x - pacman.x;
    const dy = g.y - pacman.y;
    if (dx * dx + dy * dy < (TILE * 0.75) ** 2) {
      if (frightenedTimer > 0) {
        score += 200;
        updateHUD();
        playTone(880, 0.14, 'square', 0.06);
        g.x = 13.5 * TILE;
        g.y = 14.5 * TILE;
        g.released = false;
        g.releaseTimer = 2.0;
        g.lastTile = '';
      } else if (invulnTimer <= 0) {
        lives--;
        playTone(150, 0.35, 'sawtooth', 0.08);
        updateHUD();
        if (lives <= 0) {
          endGame();
        } else {
          resetEntities();
          invulnTimer = 2;
        }
      }
    }
  });
}

function drawMap() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const tile = map[r][c];
      const x = c * TILE;
      const y = r * TILE;

      if (tile === 1) {
        ctx.fillStyle = '#1919a6';
        ctx.fillRect(x, y, TILE, TILE);
        ctx.strokeStyle = '#3333ff';
        ctx.lineWidth = 1;
        ctx.strokeRect(x + 1, y + 1, TILE - 2, TILE - 2);
      } else if (tile === 2) {
        ctx.fillStyle = '#ffb897';
        ctx.beginPath();
        ctx.arc(x + TILE / 2, y + TILE / 2, 2.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (tile === 3) {
        ctx.fillStyle = '#ffb897';
        ctx.beginPath();
        ctx.arc(x + TILE / 2, y + TILE / 2, 5.2, 0, Math.PI * 2);
        ctx.fill();
      } else if (tile === 4) {
        ctx.fillStyle = '#ffb8ff';
        ctx.fillRect(x, y + TILE / 2 - 2, TILE, 4);
      }
    }
  }
}

function drawPacman() {
  if (invulnTimer > 0 && Math.floor(invulnTimer * 10) % 2 === 0) return;
  const mouth = (Math.sin(chompPhase) * 0.5 + 0.5) * 0.35;
  let angle = 0;
  if (pacman.dir === DIRS.left) angle = Math.PI;
  if (pacman.dir === DIRS.up) angle = -Math.PI / 2;
  if (pacman.dir === DIRS.down) angle = Math.PI / 2;

  ctx.fillStyle = '#ffd700';
  ctx.beginPath();
  ctx.moveTo(pacman.x, pacman.y);
  ctx.arc(pacman.x, pacman.y, TILE * 0.48, angle + mouth * Math.PI, angle + (2 - mouth) * Math.PI);
  ctx.closePath();
  ctx.fill();
}

function drawGhosts() {
  ghosts.forEach(g => {
    const r = TILE * 0.46;
    ctx.fillStyle = frightenedTimer > 0
      ? (frightenedTimer < 2 && Math.floor(frightenedTimer * 8) % 2 === 0 ? '#fff' : '#2121de')
      : g.color;

    ctx.beginPath();
    ctx.arc(g.x, g.y - 2, r, Math.PI, 0);
    ctx.lineTo(g.x + r, g.y + r - 1);
    ctx.lineTo(g.x - r, g.y + r - 1);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(g.x - 3, g.y - 2, 2.5, 0, Math.PI * 2);
    ctx.arc(g.x + 3, g.y - 2, 2.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.arc(g.x - 3 + g.dir.x, g.y - 2 + g.dir.y, 1.2, 0, Math.PI * 2);
    ctx.arc(g.x + 3 + g.dir.x, g.y - 2 + g.dir.y, 1.2, 0, Math.PI * 2);
    ctx.fill();
  });
}

function draw() {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  drawMap();
  drawPacman();
  drawGhosts();
}

function loop(timestamp) {
  if (!running) return;
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;

  if (frightenedTimer > 0) frightenedTimer -= dt;
  if (invulnTimer > 0) invulnTimer -= dt;

  updatePacman(dt);
  updateGhosts(dt);
  draw();

  animationId = requestAnimationFrame(loop);
}

function startGame() {
  score = 0;
  level = 1;
  lives = 3;
  frightenedTimer = 0;
  invulnTimer = 0;
  cloneMap();
  resetEntities();
  updateHUD();
  overlay.classList.add('hidden');
  running = true;
  lastTime = performance.now();
  if (animationId) cancelAnimationFrame(animationId);
  animationId = requestAnimationFrame(loop);
}

function endGame() {
  running = false;
  overlayTitle.textContent = 'GAME OVER';
  overlayMsg.textContent = `Final Score: ${score}`;
  startBtn.textContent = 'PLAY AGAIN';
  overlay.classList.remove('hidden');
}

function setDirection(dirKey) {
  if (DIRS[dirKey]) pacman.nextDir = DIRS[dirKey];
}

document.addEventListener('keydown', e => {
  const key = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key)) {
    e.preventDefault();
  }
  if (key === 'arrowleft' || key === 'a') setDirection('left');
  if (key === 'arrowright' || key === 'd') setDirection('right');
  if (key === 'arrowup' || key === 'w') setDirection('up');
  if (key === 'arrowdown' || key === 's') setDirection('down');
});

document.querySelectorAll('.dpad-btn').forEach(btn => {
  btn.addEventListener('click', () => setDirection(btn.dataset.dir));
});

let touchStartX = 0;
let touchStartY = 0;
canvas.addEventListener('touchstart', e => {
  touchStartX = e.touches[0].clientX;
  touchStartY = e.touches[0].clientY;
});
canvas.addEventListener('touchend', e => {
  const dx = e.changedTouches[0].clientX - touchStartX;
  const dy = e.changedTouches[0].clientY - touchStartY;
  if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 20) {
    setDirection(dx > 0 ? 'right' : 'left');
  } else if (Math.abs(dy) > 20) {
    setDirection(dy > 0 ? 'down' : 'up');
  }
});

startBtn.addEventListener('click', startGame);
muteBtn.addEventListener('click', () => {
  muted = !muted;
  muteBtn.textContent = muted ? '🔇' : '🔊';
});

cloneMap();
resetEntities();
updateHUD();
draw();