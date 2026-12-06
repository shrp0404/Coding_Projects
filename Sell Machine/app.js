// Sell Machine: toolbar, input, rendering and the run loop.
// Cells are defined in cells/*.json. registry.js loads them once at startup and keeps them in
// memory only (they're gone when the page closes); engine.js runs the simulation rules.
import { loadRegistry, RegistryError } from './registry.js';
import { step, createGrid } from './engine.js';

const COLS = 24, ROWS = 16, CELL = 32;
const PX = 16;                                                 // art pixels per cell edge
const FACING_ANGLES = [-Math.PI / 2, 0, Math.PI / 2, Math.PI]; // directional art is drawn facing right
const SWATCH_SIZE = 48;                                        // toolbar swatch canvas size (shown at 24px)

const bootMessage = document.getElementById('bootMessage');

main();

async function main(){
  // index.html already explains how to serve the game. Some browsers still run modules from
  // file:// pages; stop here so the fetch failure doesn't replace that explanation.
  if (location.protocol === 'file:') return;
  try {
    startGame(await loadRegistry('cells/'));
  } catch (err) {
    console.error(err);
    showFatal(err instanceof RegistryError ? err.message : `Sell Machine couldn't start: ${err.message}`);
  }
}

function showFatal(message){
  bootMessage.textContent = `${message}\n\nSee the browser console for details.`;
  bootMessage.classList.add('error');
}

// Lists cell files that were skipped (bad JSON, failed checks, missing dependencies).
function showProblems(problems){
  const box = document.getElementById('loadWarnings');
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'close';
  close.title = 'Dismiss';
  close.textContent = '×';
  close.addEventListener('click', () => { box.hidden = true; });
  const title = document.createElement('strong');
  title.textContent = `Some cells were skipped (${problems.length}):`;
  const list = document.createElement('ul');
  for (const p of problems){
    const item = document.createElement('li');
    item.textContent = `${p.file}: ${p.message}`;
    list.append(item);
    console.warn(`[Sell Machine] ${p.file}: ${p.message}`);
  }
  box.replaceChildren(close, title, list);
  box.hidden = false;
}

function startGame({ registry, order, problems }){
  const canvas = document.getElementById('gameCanvas');
  canvas.width = COLS * CELL;
  canvas.height = ROWS * CELL;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Cell: null (empty) OR { type: <cell id>, dir: 0..3, hueShift, lShift, ... }
  // dir: 0=up, 1=right, 2=down, 3=left (only meaningful for directional cells)
  let grid = createGrid(COLS, ROWS);
  const defOf = (cell) => registry.get(cell.type);

  // --- Particles (Enemy explosions) ---
  let particles = [];
  function spawnExplosion(gx, gy){
    const cx = gx * CELL + CELL / 2, cy = gy * CELL + CELL / 2;
    const colors = ['#e5484d', '#2b2b2b', '#ff8a3d', '#ffffff'];
    for (let i = 0; i < 16; i++){
      const angle = Math.random() * Math.PI * 2;
      const speed = 60 + Math.random() * 110;
      particles.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
        life: 0.35 + Math.random() * 0.3,
        maxLife: 0.35 + Math.random() * 0.3,
        size: 1.5 + Math.random() * 2.5,
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    }
  }
  function updateParticles(dt){
    if (particles.length === 0) return;
    for (const p of particles){
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 220 * dt; // gravity
      p.vx *= 0.94;
      p.life -= dt;
    }
    particles = particles.filter(p => p.life > 0);
  }
  function drawParticles(){
    for (const p of particles){
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.globalAlpha = alpha;
      ctx.fillRect(Math.round(p.x - p.size / 2), Math.round(p.y - p.size / 2), Math.ceil(p.size), Math.ceil(p.size));
    }
    ctx.globalAlpha = 1;
  }

  function makeCell(type, dir){
    return {
      type,
      dir: dir || 0,
      hueShift: (Math.random() * 2 - 1) * 7,   // small per-cell hue variance
      lShift: (Math.random() * 2 - 1) * 5,      // small per-cell lightness variance
    };
  }

  // --- Toolbar: one button per cell, in manifest order (the Eraser stays in index.html) ---
  const cellButtons = document.getElementById('cellButtons');
  for (const id of order){
    const def = registry.get(id);
    const btn = document.createElement('div');
    btn.className = 'tool-btn';
    btn.dataset.tool = id;
    btn.title = def.description;
    const swatch = document.createElement('canvas');
    swatch.className = 'swatch';
    swatch.width = SWATCH_SIZE;
    swatch.height = SWATCH_SIZE;
    drawCell(swatch.getContext('2d'), { type: id, dir: 1, hueShift: 0, lShift: 0 }, def, 0, 0, SWATCH_SIZE, 0, 0, 0);
    btn.append(swatch, document.createTextNode(def.name));
    cellButtons.append(btn);
  }

  // --- Tool state ---
  let currentTool = order[0];
  let currentDir = 1;
  let painting = false;
  let paintValue = null; // what we're painting this drag

  const cellInfoName = document.getElementById('cellInfoName');
  const cellInfoText = document.getElementById('cellInfoText');
  function showCellInfo(tool){
    const def = registry.get(tool);
    cellInfoName.textContent = def ? def.name : 'Eraser';
    cellInfoText.textContent = def ? def.description : 'Clears the cells you paint over.';
  }

  const toolBtns = document.querySelectorAll('.tool-btn[data-tool]');
  function selectTool(btn){
    toolBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentTool = btn.dataset.tool;
    showCellInfo(currentTool);
  }
  toolBtns.forEach(btn => btn.addEventListener('click', () => selectTool(btn)));
  selectTool(toolBtns[0]);

  const cellSearch = document.getElementById('cellSearch');
  cellSearch.addEventListener('input', () => {
    const q = cellSearch.value.trim().toLowerCase();
    toolBtns.forEach(btn => {
      const label = btn.textContent.trim().toLowerCase();
      const match = !q || label.includes(q);
      btn.classList.toggle('search-hidden', !match);
    });
  });

  const dirBtns = document.querySelectorAll('.dir-btn');
  dirBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      dirBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentDir = parseInt(btn.dataset.dir, 10);
    });
  });

  function cellFromTool(){
    const def = registry.get(currentTool);
    if (!def) return null; // Eraser
    return makeCell(currentTool, def.directional ? currentDir : 0);
  }

  // Directional cells (the ones drawn with an arrow) can be turned by right-click or long-press.
  function turnCellAt(pos){
    const cell = pos && grid[pos.y][pos.x];
    if (!cell || !defOf(cell).directional) return;
    cell.dir = (cell.dir + 1) % 4;
    markDirty();
    draw();
  }

  function gridPosFromEvent(e){
    const rect = canvas.getBoundingClientRect();
    const cx = (e.touches ? e.touches[0].clientX : e.clientX) - rect.left;
    const cy = (e.touches ? e.touches[0].clientY : e.clientY) - rect.top;
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    const x = Math.floor((cx * scaleX) / CELL);
    const y = Math.floor((cy * scaleY) / CELL);
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return null;
    return { x, y };
  }

  function paintAt(pos){
    if (!pos) return;
    grid[pos.y][pos.x] = paintValue ? { ...paintValue } : null;
    markDirty();
    draw();
  }

  canvas.addEventListener('mousedown', (e) => {
    e.preventDefault();
    if (e.button === 2){ // right click -> turn the directional cell under the cursor
      turnCellAt(gridPosFromEvent(e));
      return;
    }
    painting = true;
    paintValue = cellFromTool();
    paintAt(gridPosFromEvent(e));
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('mouseup', () => painting = false);
  canvas.addEventListener('mousemove', (e) => {
    if (painting) paintAt(gridPosFromEvent(e));
  });

  // touch support
  let touchTimer = null;
  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const pos = gridPosFromEvent(e);
    touchTimer = setTimeout(() => {
      turnCellAt(pos);
      painting = false;
    }, 500);
    painting = true;
    paintValue = cellFromTool();
    paintAt(pos);
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    e.preventDefault();
    clearTimeout(touchTimer);
    if (painting) paintAt(gridPosFromEvent(e));
  }, { passive: false });
  canvas.addEventListener('touchend', (e) => {
    clearTimeout(touchTimer);
    painting = false;
  });

  // --- Simulation ---
  // Advances one tick, then tags what moved, appeared or turned for animation and spawns particles.
  function tick(){
    const result = step(grid, registry, { rng: Math.random, createCell: makeCell });
    if (!result.changed) return;
    const now = performance.now();
    for (const m of result.moves){
      m.cell._animFrom = m.isNew ? null : { x: m.fromX, y: m.fromY };
      m.cell._animStart = now;
    }
    for (const cell of result.rotated){
      if (defOf(cell).image.effect === 'spin') cell._spinStart = now;
    }
    for (const e of result.explosions) spawnExplosion(e.x, e.y);
    grid = result.grid;
  }

  // --- Rendering ---
  function draw(){
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1a1d24';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // grid lines
    ctx.strokeStyle = '#262a34';
    ctx.lineWidth = 1;
    for (let x = 0; x <= COLS; x++){
      ctx.beginPath();
      ctx.moveTo(x * CELL + 0.5, 0);
      ctx.lineTo(x * CELL + 0.5, canvas.height);
      ctx.stroke();
    }
    for (let y = 0; y <= ROWS; y++){
      ctx.beginPath();
      ctx.moveTo(0, y * CELL + 0.5);
      ctx.lineTo(canvas.width, y * CELL + 0.5);
      ctx.stroke();
    }

    const now = performance.now();
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c) continue;
        const pos = animatedPos(c, x, y, now);
        drawBoardCell(c, pos.x, pos.y, pos.scale, now);
      }
    }
    drawParticles();
  }

  function easeOutQuad(t){ return t * (2 - t); }
  function easeOutBack(t){ const s = 1.4; return 1 + s * Math.pow(t - 1, 3) + Math.pow(t - 1, 2) * s; }

  function animatedPos(cell, gx, gy, now){
    if (cell._animStart != null){
      const dur = Math.max(60, Math.min(260, 1000 / tickRate * 0.92));
      const t = Math.min(1, (now - cell._animStart) / dur);
      if (cell._animFrom){
        const e = easeOutQuad(t);
        return {
          x: cell._animFrom.x + (gx - cell._animFrom.x) * e,
          y: cell._animFrom.y + (gy - cell._animFrom.y) * e,
          scale: 1,
        };
      }
      // brand-new (duplicated) cell: pop in with a little overshoot
      return { x: gx, y: gy, scale: Math.max(0, easeOutBack(t)) };
    }
    return { x: gx, y: gy, scale: 1 };
  }

  // Draws a board cell at grid position gx,gy (fractional while it animates between cells).
  function drawBoardCell(c, gx, gy, scale, now){
    const px = gx * CELL, py = gy * CELL;
    if (scale !== 1){
      ctx.save();
      ctx.translate(px + CELL / 2, py + CELL / 2);
      ctx.scale(scale, scale);
      ctx.translate(-(px + CELL / 2), -(py + CELL / 2));
    }
    drawCell(ctx, c, defOf(c), px, py, CELL, gx, gy, now);
    if (scale !== 1) ctx.restore();
  }

  // --- Run loop ---
  let running = false;
  let tickRate = 6; // ticks per second
  let acc = 0;
  let lastTime = null;

  // --- Build snapshot / reset-to-build tracking ---
  let savedSnapshot = null;
  let dirty = true; // true = the current grid hasn't been snapshotted yet

  function markDirty(){ dirty = true; }

  function cloneGrid(g){
    return g.map(row => row.map(cell => cell ? { ...cell } : null));
  }

  function captureSnapshotIfNeeded(){
    if (!dirty && savedSnapshot) return;
    savedSnapshot = cloneGrid(grid);
    dirty = false;
    resetBtn.style.display = '';
    resetBtn.classList.remove('popped');
    void resetBtn.offsetWidth; // restart pop-in animation
    resetBtn.style.animation = 'none';
    requestAnimationFrame(() => { resetBtn.style.animation = ''; });
  }

  const playBtn = document.getElementById('playBtn');
  const stepBtn = document.getElementById('stepBtn');
  const resetBtn = document.getElementById('resetBtn');
  const speedSlider = document.getElementById('speedSlider');
  const speedLabel = document.getElementById('speedLabel');
  const clearBtn = document.getElementById('clearBtn');

  playBtn.addEventListener('click', () => {
    if (!running) captureSnapshotIfNeeded();
    running = !running;
    playBtn.classList.toggle('playing', running);
    playBtn.innerHTML = running ? '&#10074;&#10074; Pause' : '&#9658; Run';
    lastTime = null;
  });
  stepBtn.addEventListener('click', () => {
    captureSnapshotIfNeeded();
    tick();
    draw();
  });
  resetBtn.addEventListener('click', () => {
    if (!savedSnapshot) return;
    grid = cloneGrid(savedSnapshot);
    particles = [];
    running = false;
    playBtn.classList.remove('playing');
    playBtn.innerHTML = '&#9658; Run';
    lastTime = null;
    acc = 0;
    draw();
  });
  speedSlider.addEventListener('input', () => {
    tickRate = parseInt(speedSlider.value, 10);
    speedLabel.textContent = `Speed: ${tickRate} ticks/s`;
  });
  clearBtn.addEventListener('click', () => {
    grid = createGrid(COLS, ROWS);
    particles = [];
    savedSnapshot = null;
    dirty = true;
    resetBtn.style.display = 'none';
    running = false;
    playBtn.classList.remove('playing');
    playBtn.innerHTML = '&#9658; Run';
    draw();
  });

  function frame(t){
    if (lastTime === null) lastTime = t;
    const dt = (t - lastTime) / 1000;
    lastTime = t;
    if (running){
      acc += dt;
      const interval = 1 / tickRate;
      let safety = 0;
      while (acc >= interval && safety < 10){
        tick();
        acc -= interval;
        safety++;
      }
    }
    updateParticles(Math.min(dt, 0.05));
    draw();
    requestAnimationFrame(frame);
  }

  // --- Seed a little demo so it's not empty on load (cells missing from the registry are skipped) ---
  function seedDemo(){
    const put = (x, y, id, dir = 0) => { if (registry.has(id)) grid[y][x] = makeCell(id, dir); };
    put(2, 7, 'mover', 1);
    for (let x = 5; x <= 9; x++) put(x, 7, 'push');
    put(14, 7, 'wall');
    put(12, 3, 'mover', 2);
    for (let y = 5; y <= 7; y++) put(12, y, 'push');
    put(12, 10, 'wall');

    // Duplicator demo: mover feeds into a duplicator, which stamps out copies to the right
    put(2, 12, 'mover', 1);
    put(3, 12, 'duplicator', 1);

    // Rotate demo: a mover facing straight at a rotator gets redirected each tick
    put(18, 2, 'rotate');
    put(19, 2, 'mover', 3);

    // Counter-rotate demo: same idea, spinning the other way
    put(18, 5, 'counter-rotate');
    put(19, 5, 'mover', 3);

    // Trash demo: a mover pushes a line of push blocks into a trash cell
    put(17, 13, 'mover', 1);
    put(18, 13, 'push');
    put(19, 13, 'push');
    put(21, 13, 'trash');

    // Enemy demo: a mover marches into an Enemy — both are destroyed in a burst
    put(20, 9, 'mover', 1);
    put(22, 9, 'enemy');

    // Random Mover demo: wanders and pushes whatever it bumps into
    put(3, 9, 'random-mover');

    // Pollen demo: wanders randomly like a Random Mover
    put(3, 3, 'pollen');

    // Plague demo: spreads outward through open air each tick
    put(14, 3, 'plague');

    // Pollen + Dirt demo: pollen wanders until it touches dirt, then blooms
    put(12, 13, 'pollen');
    put(13, 13, 'dirt');

    // Fire demo: burns through a line of push blocks, stopping at a wall
    put(2, 14, 'fire');
    for (let x = 3; x <= 7; x++) put(x, 14, 'push');
    put(8, 14, 'wall');

    // Fireball demo: flies forward, then ignites into Fire the moment it hits the wall
    put(21, 6, 'fireball', 1);
    put(23, 6, 'wall');

    // Boss demo: sits alone and slowly turns everything nearby into Enemies
    put(21, 11, 'boss');

    // Water demo: a regular Mover gets stuck on Water, a Water Mover pushes right through
    put(2, 0, 'mover', 1);
    put(3, 0, 'water');
    put(2, 1, 'water-mover', 1);
    put(3, 1, 'water');
  }

  seedDemo();
  if (problems.length) showProblems(problems);
  draw();
  bootMessage.remove();
  canvas.hidden = false;
  requestAnimationFrame(frame);
}

// --- Cell drawing (shared by the board and the toolbar swatches) ---

// Draws one cell: the beveled tile, then its pixel-art layers. Directional and spinning cells are
// drawn turned around their center; everything else is drawn directly, so its pixels stay snapped
// to whole screen pixels while moving (the same two paths as the original renderer).
function drawCell(c2d, cell, def, px, py, size, gx, gy, now){
  const image = def.image;
  drawBeveledSquare(c2d, px, py, size, image.color, cell);
  if (image.layers.length === 0) return;
  c2d.save();
  if (image.effect === 'flicker') c2d.globalAlpha = 0.85 + Math.sin(now / 90 + (gx * 7 + gy * 13)) * 0.15;
  if (def.directional || image.effect === 'spin'){
    let angle = def.directional ? FACING_ANGLES[cell.dir] : 0;
    if (image.effect === 'spin' && cell._spinStart != null){
      const t = Math.min(1, (now - cell._spinStart) / 260);
      if (t < 1) angle += t * Math.PI / 2 * image.spinTurn;
    }
    c2d.translate(px + size / 2, py + size / 2);
    c2d.rotate(angle);
    drawLayers(c2d, -size / 2, -size / 2, size, image.layers);
  } else {
    drawLayers(c2d, px, py, size, image.layers);
  }
  c2d.restore();
}

function drawLayers(c2d, originX, originY, size, layers){
  const psize = size / PX;
  for (const layer of layers){
    c2d.fillStyle = layer.color;
    for (const [r, c] of layer.cells){
      c2d.fillRect(
        Math.floor(originX + c * psize),
        Math.floor(originY + r * psize),
        Math.ceil(psize) + 0.5,
        Math.ceil(psize) + 0.5
      );
    }
  }
}

function hsl(h, s, l){ return `hsl(${((h % 360) + 360) % 360}, ${Math.max(0, Math.min(100, s))}%, ${Math.max(0, Math.min(100, l))}%)`; }

function drawBeveledSquare(c2d, px, py, size, base, cell){
  const h = base.h + (cell.hueShift || 0);
  const s = base.s;
  const l = base.l + (cell.lShift || 0);

  c2d.fillStyle = hsl(h, s, l);
  c2d.fillRect(px, py, size, size);

  // simple pixel-art bevel: lighter strip top/left, darker strip bottom/right
  const b = size / PX;
  c2d.fillStyle = hsl(h, s * 0.9, Math.min(96, l + 14));
  c2d.fillRect(px, py, size, b);
  c2d.fillRect(px, py, b, size);

  c2d.fillStyle = hsl(h, s, Math.max(0, l - 16));
  c2d.fillRect(px, py + size - b, size, b);
  c2d.fillRect(px + size - b, py, b, size);

  // crisp outline
  c2d.strokeStyle = hsl(h, s, Math.max(0, l - 26));
  c2d.lineWidth = 1;
  c2d.strokeRect(px + 0.5, py + 0.5, size - 1, size - 1);
}
