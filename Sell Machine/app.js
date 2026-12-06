(function(){
  const COLS = 24, ROWS = 16, CELL = 32;
  const canvas = document.getElementById('gameCanvas');
  canvas.width = COLS * CELL;
  canvas.height = ROWS * CELL;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Cell: null (empty) OR { type: 'mover'|'push'|'wall', dir: 0..3 }  (dir only meaningful for mover)
  // dir: 0=up,1=right,2=down,3=left
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];

  let grid = makeGrid();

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
  function makeGrid(){
    const g = [];
    for (let y = 0; y < ROWS; y++){
      const row = [];
      for (let x = 0; x < COLS; x++) row.push(null);
      g.push(row);
    }
    return g;
  }

  // --- Tool state ---
  let currentTool = 'mover';
  let currentDir = 1;
  let painting = false;
  let paintValue = null; // what we're painting this drag (to allow toggling erase on right-drag)

  const toolBtns = document.querySelectorAll('.tool-btn[data-tool]');
  toolBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      toolBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentTool = btn.dataset.tool;
    });
  });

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

  function makeCell(type, dir){
    return {
      type,
      dir: dir || 0,
      hueShift: (Math.random() * 2 - 1) * 7,   // small per-cell hue variance, like the video
      lShift: (Math.random() * 2 - 1) * 5,      // small per-cell lightness variance
    };
  }

  function cellFromTool(){
    if (currentTool === 'empty') return null;
    if (currentTool === 'mover') return makeCell('mover', currentDir);
    if (currentTool === 'randmover') return makeCell('randmover');
    if (currentTool === 'push') return makeCell('push');
    if (currentTool === 'wall') return makeCell('wall');
    if (currentTool === 'rotate') return makeCell('rotate');
    if (currentTool === 'rotateccw') return makeCell('rotateccw');
    if (currentTool === 'generator') return makeCell('generator', currentDir);
    if (currentTool === 'trash') return makeCell('trash');
    if (currentTool === 'enemy') return makeCell('enemy');
    if (currentTool === 'pollen') return makeCell('pollen');
    if (currentTool === 'plague') return makeCell('plague');
    if (currentTool === 'plant') return makeCell('plant');
    if (currentTool === 'dirt') return makeCell('dirt');
    if (currentTool === 'flower') return makeCell('flower');
    if (currentTool === 'fire') return makeCell('fire');
    if (currentTool === 'fireball') return makeCell('fireball', currentDir);
    if (currentTool === 'boss') return makeCell('boss');
    if (currentTool === 'water') return makeCell('water');
    if (currentTool === 'watermover') return makeCell('watermover', currentDir);
    return null;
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
    if (e.button === 2) { // right click -> rotate mover/generator under cursor
      const pos = gridPosFromEvent(e);
      if (pos && grid[pos.y][pos.x] && (grid[pos.y][pos.x].type === 'mover' || grid[pos.y][pos.x].type === 'generator' || grid[pos.y][pos.x].type === 'fireball' || grid[pos.y][pos.x].type === 'watermover')){
        grid[pos.y][pos.x].dir = (grid[pos.y][pos.x].dir + 1) % 4;
        markDirty();
        draw();
      }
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
      if (pos && grid[pos.y][pos.x] && (grid[pos.y][pos.x].type === 'mover' || grid[pos.y][pos.x].type === 'generator' || grid[pos.y][pos.x].type === 'fireball' || grid[pos.y][pos.x].type === 'watermover')){
        grid[pos.y][pos.x].dir = (grid[pos.y][pos.x].dir + 1) % 4;
        markDirty();
        draw();
      }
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
  function inBounds(x, y){ return x >= 0 && x < COLS && y >= 0 && y < ROWS; }

  function isPushable(cell){
    return cell && cell.type !== 'wall' && cell.type !== 'trash' && cell.type !== 'rotate' && cell.type !== 'rotateccw' && cell.type !== 'enemy' && cell.type !== 'boss' && cell.type !== 'fire';
  }

  function step(){
    const moves = []; // { fromX, fromY, toX, toY, cell, isNew? } for every cell that shifts/appears this tick
    const willVacate = new Set(); // "x,y" cells that will become empty
    const claimed = new Set(); // "x,y" destination cells already claimed this tick
    const consumed = new Set(); // "x,y" source cells already committed to a move/removal this tick
    let anyRotation = false;

    // Walks forward from (x,y) in direction (dx,dy), collecting a chain of pushable
    // cells. Returns { chain, cx, cy, ok, destKind } where (cx,cy) is the first
    // non-pushable cell hit (empty, trash, enemy, wall, or out of bounds). A mover
    // facing directly opposite the push direction is a head-on collision: totally
    // blocked, neither side moves.
    function collectChain(x, y, dx, dy, canPushWater){
      const chain = [];
      let cx = x + dx, cy = y + dy;
      while (inBounds(cx, cy)){
        const cell = grid[cy][cx];
        if (cell === null) break; // empty — this is our landing spot
        if (cell.type === 'wall' || cell.type === 'trash' || cell.type === 'enemy' || cell.type === 'boss' || cell.type === 'fire' || cell.type === 'rotate' || cell.type === 'rotateccw') break; // resolved below
        if ((cell.type === 'water') !== !!canPushWater) return { ok: false }; // Water Movers push only Water; everyone else can't push Water at all
        if (cell.type === 'mover' && DX[cell.dir] === -dx && DY[cell.dir] === -dy){
          return { ok: false }; // head-on collision: both movers do nothing
        }
        const ckey = `${cx},${cy}`;
        if (consumed.has(ckey)) return { ok: false };
        chain.push({ x: cx, y: cy });
        cx += dx; cy += dy;
      }
      const destCell = inBounds(cx, cy) ? grid[cy][cx] : undefined;
      const destIsEmpty = inBounds(cx, cy) && destCell === null;
      const destKind = destIsEmpty ? 'empty' : (destCell && (destCell.type === 'trash' || destCell.type === 'enemy' || destCell.type === 'boss') ? destCell.type : null);
      if (!destKind) return { ok: false };
      return { ok: true, chain, cx, cy, destKind };
    }

    // Commits a resolved chain: shifts every chain member forward by one. If the
    // destination is a hazard (Trash/Enemy/Boss), the frontmost member is destroyed
    // instead of moving; an Enemy or Boss is also destroyed itself, with an explosion.
    function commitChain(chain, dx, dy, destKind, destX, destY){
      for (let i = chain.length - 1; i >= 0; i--){
        const block = chain[i];
        const isFrontIntoHazard = (destKind === 'trash' || destKind === 'enemy' || destKind === 'boss') && i === chain.length - 1;
        consumed.add(`${block.x},${block.y}`);
        willVacate.add(`${block.x},${block.y}`);
        if (isFrontIntoHazard){
          if (destKind === 'enemy' || destKind === 'boss'){
            consumed.add(`${destX},${destY}`);
            willVacate.add(`${destX},${destY}`);
            spawnExplosion(destX, destY);
          }
          continue; // destroyed
        }
        // frontmost block lands at the resolved destination; every other block moves
        // into whatever slot the block ahead of it just vacated
        const target = (i === chain.length - 1) ? { x: destX, y: destY } : chain[i + 1];
        moves.push({ fromX: block.x, fromY: block.y, toX: target.x, toY: target.y, cell: grid[block.y][block.x] });
      }
    }

    // --- Duplicators go first each tick: clone the cell behind them, pushing anything
    // in front out of the way first. A duplicator still clones even if it's itself
    // being pushed/moved this same tick. ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c || c.type !== 'generator') continue;
        const dx = DX[c.dir], dy = DY[c.dir];

        const bx = x - dx, by = y - dy;
        const source = inBounds(bx, by) ? grid[by][bx] : null;
        if (!source) continue; // nothing behind to clone

        const fx = x + dx, fy = y + dy;
        if (!inBounds(fx, fy)) continue; // no room ahead

        const frontCell = grid[fy][fx];
        if (frontCell){
          if (!isPushable(frontCell)) continue; // wall/trash/enemy/rotator blocks generation
          const res = collectChain(x, y, dx, dy, false);
          if (!res.ok) continue;
          const destKey = `${res.cx},${res.cy}`;
          if (claimed.has(destKey)) continue;
          claimed.add(destKey);
          commitChain(res.chain, dx, dy, res.destKind, res.cx, res.cy);
        } else {
          const destKey = `${fx},${fy}`;
          if (claimed.has(destKey)) continue;
          claimed.add(destKey);
        }

        // (fx,fy) is now vacated (or was already empty) — place the clone there
        const clone = makeCell(source.type, source.dir || 0);
        moves.push({ fromX: null, fromY: null, toX: fx, toY: fy, cell: clone, isNew: true });
      }
    }

    // --- Plague: spreads into any orthogonally-adjacent empty (air) cell ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c || c.type !== 'plague') continue;
        const neighbors = [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];
        for (const [nx, ny] of neighbors){
          if (!inBounds(nx, ny)) continue;
          if (grid[ny][nx] !== null) continue; // only spreads into air
          const destKey = `${nx},${ny}`;
          if (claimed.has(destKey)) continue;
          claimed.add(destKey);
          const clone = makeCell('plague');
          moves.push({ fromX: null, fromY: null, toX: nx, toY: ny, cell: clone, isNew: true });
        }
      }
    }

    // --- Fire: spreads into flammable neighbors, destroying them and taking their place,
    // then burns itself out into air after this tick ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c || c.type !== 'fire') continue;
        const neighbors = [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];
        for (const [nx, ny] of neighbors){
          if (!inBounds(nx, ny)) continue;
          const n = grid[ny][nx];
          if (!n || n.type === 'wall' || n.type === 'water' || n.type === 'fire') continue; // air, non-flammable, or already burning
          const destKey = `${nx},${ny}`;
          if (claimed.has(destKey)) continue;
          claimed.add(destKey);
          willVacate.add(destKey);
          const clone = makeCell('fire');
          moves.push({ fromX: null, fromY: null, toX: nx, toY: ny, cell: clone, isNew: true });
        }
        willVacate.add(`${x},${y}`); // this fire cell burns out into air
      }
    }

    // --- Boss: turns all 8 cells around it (including diagonals) into Enemies, every tick ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c || c.type !== 'boss') continue;
        const around = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
        for (const [ox, oy] of around){
          const nx = x + ox, ny = y + oy;
          if (!inBounds(nx, ny)) continue;
          const destKey = `${nx},${ny}`;
          if (claimed.has(destKey)) continue;
          claimed.add(destKey);
          willVacate.add(destKey);
          const enemyCell = makeCell('enemy');
          moves.push({ fromX: null, fromY: null, toX: nx, toY: ny, cell: enemyCell, isNew: true });
        }
      }
    }

    // --- Fireball: flies forward through empty space, ignites into Fire the instant
    // anything at all occupies the cell directly in front of it ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const key = `${x},${y}`;
        if (consumed.has(key)) continue;
        const c = grid[y][x];
        if (!c || c.type !== 'fireball') continue;
        const dx = DX[c.dir], dy = DY[c.dir];
        const fx = x + dx, fy = y + dy;
        const frontOccupied = !inBounds(fx, fy) || grid[fy][fx] !== null;

        if (frontOccupied){
          c.type = 'fire';
          c.dir = 0;
          consumed.add(key);
          spawnExplosion(x, y);
          anyRotation = true;
          continue;
        }

        const destKey = `${fx},${fy}`;
        if (claimed.has(destKey)) continue; // another cell claimed this empty spot first
        claimed.add(destKey);
        moves.push({ fromX: x, fromY: y, toX: fx, toY: fy, cell: c });
        consumed.add(key);
        willVacate.add(key);
      }
    }

    // --- Pollen seeks Dirt: if any of the 8 surrounding cells is Dirt, jump onto one
    // at random and become a Plant (skips normal random movement this tick) ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const key = `${x},${y}`;
        if (consumed.has(key)) continue;
        const c = grid[y][x];
        if (!c || c.type !== 'pollen') continue;
        const around = [[-1,-1],[0,-1],[1,-1],[-1,0],[1,0],[-1,1],[0,1],[1,1]];
        const dirtSpots = [];
        for (const [ox, oy] of around){
          const nx = x + ox, ny = y + oy;
          if (!inBounds(nx, ny)) continue;
          if (grid[ny][nx] && grid[ny][nx].type === 'dirt') dirtSpots.push([nx, ny]);
        }
        if (dirtSpots.length === 0) continue; // no dirt nearby — handled by normal movement below
        const [tx, ty] = dirtSpots[Math.floor(Math.random() * dirtSpots.length)];
        const destKey = `${tx},${ty}`;
        if (claimed.has(destKey)) continue;
        claimed.add(destKey);
        consumed.add(key);
        willVacate.add(key);
        willVacate.add(destKey);
        const plant = makeCell('plant');
        plant._plantAge = 0;
        moves.push({ fromX: null, fromY: null, toX: tx, toY: ty, cell: plant, isNew: true });
      }
    }

    // --- Plants grow into Flowers 4 ticks after taking root ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c || c.type !== 'plant') continue;
        c._plantAge = (c._plantAge || 0) + 1;
        if (c._plantAge >= 4){
          c.type = 'flower';
          anyRotation = true;
        }
      }
    }

    // --- Movers (Mover, Random Mover, Water Mover, Pollen): push chains of anything but Wall/Trash/Enemy/Rotators ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const key = `${x},${y}`;
        if (consumed.has(key)) continue;
        const c = grid[y][x];
        if (!c || (c.type !== 'mover' && c.type !== 'randmover' && c.type !== 'watermover' && c.type !== 'pollen')) continue;
        const dir = (c.type === 'randmover' || c.type === 'pollen') ? Math.floor(Math.random() * 4) : c.dir;
        const dx = DX[dir], dy = DY[dir];
        const canPushWater = c.type === 'watermover';

        const res = collectChain(x, y, dx, dy, canPushWater);
        if (!res.ok) continue;
        const destKey = `${res.cx},${res.cy}`;
        if (claimed.has(destKey)) continue;
        claimed.add(destKey);

        commitChain(res.chain, dx, dy, res.destKind, res.cx, res.cy);

        if (res.destKind !== 'empty' && res.chain.length === 0){
          // mover itself walks straight into a hazard and is destroyed
          consumed.add(key);
          willVacate.add(key);
          if (res.destKind === 'enemy' || res.destKind === 'boss'){
            consumed.add(destKey);
            willVacate.add(destKey);
            spawnExplosion(res.cx, res.cy);
          }
        } else {
          const moverDest = res.chain.length > 0 ? res.chain[0] : { x: res.cx, y: res.cy };
          moves.push({ fromX: x, fromY: y, toX: moverDest.x, toY: moverDest.y, cell: c });
          consumed.add(key);
          willVacate.add(key);
        }
      }
    }

    // --- Rotators run last: rotate any cell touching them (up/down/left/right only) ---
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        const c = grid[y][x];
        if (!c || (c.type !== 'rotate' && c.type !== 'rotateccw')) continue;
        const sign = c.type === 'rotate' ? 1 : -1;
        const neighbors = [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];
        for (const [nx, ny] of neighbors){
          if (!inBounds(nx, ny)) continue;
          if (willVacate.has(`${nx},${ny}`)) continue; // already moved away this tick — let it escape
          const n = grid[ny][nx];
          if (!n) continue;
          if (n.type !== 'mover' && n.type !== 'randmover' && n.type !== 'watermover' && n.type !== 'fireball' && n.type !== 'generator' && n.type !== 'rotate' && n.type !== 'rotateccw') continue;
          n.dir = ((n.dir || 0) + sign + 4) % 4;
          anyRotation = true;
          if (n.type === 'rotate' || n.type === 'rotateccw'){
            n._spinStart = performance.now();
          }
        }
      }
    }

    if (moves.length === 0 && !anyRotation && willVacate.size === 0) return false;

    const newGrid = makeGrid();
    // start with all non-moved cells copied over
    for (let y = 0; y < ROWS; y++){
      for (let x = 0; x < COLS; x++){
        if (willVacate.has(`${x},${y}`)) continue;
        newGrid[y][x] = grid[y][x];
      }
    }
    // clear spots vacated by cells that moved (skip brand-new clones, which have no origin)
    for (const m of moves){
      if (!m.isNew) newGrid[m.fromY][m.fromX] = null;
    }
    // place moved/new cells at destinations, tagging animation start info
    const now = performance.now();
    for (const m of moves){
      m.cell._animFrom = m.isNew ? null : { x: m.fromX, y: m.fromY };
      m.cell._animStart = now;
      newGrid[m.toY][m.toX] = m.cell;
    }

    grid = newGrid;
    return true;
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
        drawCell(c, pos.x, pos.y, pos.scale);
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

  function roundRect(x, y, w, h, r){
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // 16x16 pixel-art patterns. true = foreground pixel.
  const PX = 16; // pixels per cell edge
  function buildArrowPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    // triangle pointing right, tip near col 12, base around col 5-6, rows 2..13
    for (let r = 0; r < PX; r++){
      const distFromMid = Math.abs(r - (PX - 1) / 2);
      // width shrinks as we approach the tip; compute a column cutoff per row
      const maxCol = Math.round(12 - distFromMid * 1.15);
      if (maxCol < 6) continue;
      for (let c = 6; c <= maxCol && c < PX; c++) p[r][c] = 1;
    }
    return p;
  }
  const ARROW_PATTERN = buildArrowPattern();
  const ARROW_SHADOW = shiftPatternDown(ARROW_PATTERN, 1, 1);

  function shiftPatternDown(pattern, dr, dc){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        if (!pattern[r][c]) continue;
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < PX && nc >= 0 && nc < PX) p[nr][nc] = 1;
      }
    }
    return p;
  }

  // "#" hash pattern used on the original Push cell (pushable in all 4 directions), 2px-thick lines
  const HASH_PATTERN = (() => {
    const p = [];
    for (let r = 0; r < PX; r++){
      const row = [];
      for (let c = 0; c < PX; c++){
        const onCol = (c === 4 || c === 5 || c === 10 || c === 11);
        const onRow = (r === 4 || r === 5 || r === 10 || r === 11);
        row.push((onCol || onRow) ? 1 : 0);
      }
      p.push(row);
    }
    return p;
  })();

  // Circular "rotate/refresh" arrow — the well-known icon for rotation
  function buildRotatePattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = (PX - 1) / 2, cy = (PX - 1) / 2;
    const rOuter = 6.8, rInner = 4.6;
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        const dx = c - cx, dy = r - cy;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < rInner || dist > rOuter) continue;
        let deg = Math.atan2(dy, dx) * 180 / Math.PI;
        if (deg < 0) deg += 360;
        if (deg > 258 && deg < 312) continue; // gap for the arrowhead
        p[r][c] = 1;
      }
    }
    // real triangular arrowhead at the leading edge of the gap, pointing clockwise
    const midR = (rOuter + rInner) / 2;
    const gapAngle = 258 * Math.PI / 180;
    const tangentAngle = gapAngle - Math.PI / 2;
    const baseCx = cx + Math.cos(gapAngle) * midR;
    const baseCy = cy + Math.sin(gapAngle) * midR;
    const tipX = baseCx + Math.cos(tangentAngle) * 4.6;
    const tipY = baseCy + Math.sin(tangentAngle) * 4.6;
    const b1x = baseCx + Math.cos(gapAngle) * 3.4, b1y = baseCy + Math.sin(gapAngle) * 3.4;
    const b2x = baseCx - Math.cos(gapAngle) * 3.4, b2y = baseCy - Math.sin(gapAngle) * 3.4;
    const sign = (px, py, ax, ay, bx, by) => (px - bx) * (ay - by) - (ax - bx) * (py - by);
    const inTri = (px, py) => {
      const d1 = sign(px, py, tipX, tipY, b1x, b1y);
      const d2 = sign(px, py, b1x, b1y, b2x, b2y);
      const d3 = sign(px, py, b2x, b2y, tipX, tipY);
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
      return !(hasNeg && hasPos);
    };
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        if (inTri(c + 0.5, r + 0.5)) p[r][c] = 1;
      }
    }
    return p;
  }
  const ROTATE_PATTERN = buildRotatePattern();

  // Trash can — the well-known icon for delete
  function buildTrashPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    for (let c = 6; c <= 9; c++) set(1, c);           // handle top
    set(2, 6); set(2, 9);                              // handle sides
    for (let c = 3; c <= 12; c++){ set(3, c); set(4, c); } // lid
    for (let r = 5; r <= 13; r++){ set(r, 4); set(r, 11); } // body walls
    for (let c = 4; c <= 11; c++) set(13, c);          // base
    for (let r = 6; r <= 12; r++){ set(r, 6); set(r, 9); } // ridge lines
    return p;
  }
  const TRASH_PATTERN = buildTrashPattern();

  // "|->" — a source bar, a link, and an arrow: the Duplicator icon
  function buildDuplicatorPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    for (let r = 4; r <= 11; r++){ set(r, 2); set(r, 3); }   // bar |
    for (let c = 3; c <= 8; c++){ set(7, c); set(8, c); }     // connecting dash -
    for (let r = 0; r < PX; r++){
      const distFromMid = Math.abs(r - 7.5);
      const maxCol = Math.round(14 - distFromMid * 1.2);
      if (maxCol < 9) continue;
      for (let c = 9; c <= maxCol && c < PX; c++) set(r, c);
    }
    return p;
  }
  const DUPLICATOR_PATTERN = buildDuplicatorPattern();

  // Small "+" badge for the Duplicator, the well-known icon for copy/add
  function buildPlusPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 3, cy = 3, arm = 2;
    for (let i = -arm; i <= arm; i++){
      if (cy >= 0 && cy < PX && cx + i >= 0 && cx + i < PX) p[cy][cx + i] = 1;
      if (cx >= 0 && cx < PX && cy + i >= 0 && cy + i < PX) p[cy + i][cx] = 1;
    }
    return p;
  }
  const PLUS_PATTERN = buildPlusPattern();

  // Mirror a pattern horizontally — turns the clockwise rotate arrow into a counter-clockwise one
  function mirrorPattern(pattern){
    return pattern.map(row => row.slice().reverse());
  }
  const ROTATE_CCW_PATTERN = mirrorPattern(ROTATE_PATTERN);

  // Classic frowning-face Enemy icon: two eyes and a smooth downturned mouth
  function buildEnemyPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    for (let r = 4; r <= 6; r++){ set(r, 3); set(r, 4); }   // left eye
    for (let r = 4; r <= 6; r++){ set(r, 11); set(r, 12); } // right eye
    // smooth curved frown: high in the middle, curling down at the ends
    const cx = 7.5, baseRow = 9, amplitude = 3.4, half = 4.5;
    for (let c = 3; c <= 12; c++){
      const t = (c - cx) / half;
      const r = Math.round(baseRow + amplitude * t * t);
      set(r, c);
      set(r + 1, c); // thicken the line slightly
    }
    return p;
  }
  const ENEMY_PATTERN = buildEnemyPattern();

  // Four-point star — the Random Mover icon
  function buildStarPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 7.5, cy = 7.5;
    const outerR = 7.2, innerR = 2.2;
    const points = [];
    for (let i = 0; i < 8; i++){
      const angle = (Math.PI / 4) * i - Math.PI / 2;
      const r = i % 2 === 0 ? outerR : innerR;
      points.push([cx + Math.cos(angle) * r, cy + Math.sin(angle) * r]);
    }
    const sign = (px, py, ax, ay, bx, by) => (px - bx) * (ay - by) - (ax - bx) * (py - by);
    const inTri = (px, py, ax, ay, bx, by, cx2, cy2) => {
      const d1 = sign(px, py, ax, ay, bx, by);
      const d2 = sign(px, py, bx, by, cx2, cy2);
      const d3 = sign(px, py, cx2, cy2, ax, ay);
      const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
      const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
      return !(hasNeg && hasPos);
    };
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        const px = c + 0.5, py = r + 0.5;
        let inside = false;
        for (let i = 0; i < 8; i++){
          const [ax, ay] = points[i];
          const [bx, by] = points[(i + 1) % 8];
          if (inTri(px, py, cx, cy, ax, ay, bx, by)){ inside = true; break; }
        }
        if (inside) p[r][c] = 1;
      }
    }
    return p;
  }
  const STAR_PATTERN = buildStarPattern();

  // Seed shape — oval with a center crease, the Pollen icon
  function buildSeedPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 7.5, cy = 7.5, rx = 3.2, ry = 6.2;
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        const nx = (c + 0.5 - cx) / rx, ny = (r + 0.5 - cy) / ry;
        if (nx * nx + ny * ny > 1) continue;
        if (Math.abs(c + 0.5 - cx) < 0.6 && r > 3 && r < 12) continue; // center vein crease
        p[r][c] = 1;
      }
    }
    return p;
  }
  const SEED_PATTERN = buildSeedPattern();

  // Flame shape — narrow tip, flickery middle, wider base
  function buildFlamePattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 7.5;
    for (let r = 2; r <= 13; r++){
      let halfWidth;
      if (r <= 5) halfWidth = (r - 2) * 0.7 + 0.5;
      else if (r <= 9) halfWidth = 2.6 + Math.sin((r - 6) * 0.9) * 0.8;
      else halfWidth = 3.4 - (r - 9) * 0.3;
      const lo = Math.round(cx - halfWidth), hi = Math.round(cx + halfWidth);
      for (let c = lo; c <= hi; c++){
        if (c >= 0 && c < PX) p[r][c] = 1;
      }
    }
    return p;
  }
  const FLAME_PATTERN = buildFlamePattern();

  // ":(" as an upright face — eyes side-by-side, curved frown below — the Boss icon
  function buildBossPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    for (let r = 4; r <= 6; r++){ set(r, 4); set(r, 5); set(r, 10); set(r, 11); } // eyes
    const cx = 7.5, baseRow = 9, amplitude = 3.2, half = 4.5;
    for (let c = 3; c <= 12; c++){
      const t = (c - cx) / half;
      const r = Math.round(baseRow + amplitude * t * t);
      set(r, c);
      set(r + 1, c);
    }
    return p;
  }
  const BOSS_PATTERN = buildBossPattern();

  // Two wavy lines — the Water icon
  function buildWavePattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    function drawWave(baseRow){
      for (let c = 2; c <= 13; c++){
        const r = Math.round(baseRow + Math.sin((c - 2) * 0.9) * 1.7);
        set(r, c);
        set(r + 1, c);
      }
    }
    drawWave(5.5);
    drawWave(10.5);
    return p;
  }
  const WAVE_PATTERN = buildWavePattern();

  // Virus — a spiky-ball icon, the Plague cell
  function buildVirusPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 7.5, cy = 7.5, bodyR = 3.2;
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        const dx = c + 0.5 - cx, dy = r + 0.5 - cy;
        if (dx * dx + dy * dy <= bodyR * bodyR) p[r][c] = 1;
      }
    }
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    for (let i = 0; i < 8; i++){
      const angle = (Math.PI / 4) * i;
      const innerR = bodyR + 0.5, outerR = bodyR + 2.2;
      const ix = Math.round(cx + Math.cos(angle) * innerR), iy = Math.round(cy + Math.sin(angle) * innerR);
      const ox = Math.round(cx + Math.cos(angle) * outerR), oy = Math.round(cy + Math.sin(angle) * outerR);
      set(iy, ix); set(oy, ox);
    }
    return p;
  }
  const VIRUS_PATTERN = buildVirusPattern();

  // Two leaves on a stem — the Plant icon
  function buildPlantPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    for (let r = 6; r <= 13; r++){ set(r, 7); set(r, 8); } // stem
    function leaf(cx, cy, rx, ry, angleDeg){
      const angle = angleDeg * Math.PI / 180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      for (let r = 0; r < PX; r++){
        for (let c = 0; c < PX; c++){
          const dx = c + 0.5 - cx, dy = r + 0.5 - cy;
          const rx2 = dx * cos + dy * sin;
          const ry2 = -dx * sin + dy * cos;
          if ((rx2 / rx) * (rx2 / rx) + (ry2 / ry) * (ry2 / ry) <= 1) set(r, c);
        }
      }
    }
    leaf(3.2, 6.2, 3.6, 1.15, -28);  // left leaf, elongated oval angled up-left
    leaf(11.8, 6.2, 3.6, 1.15, 28);  // right leaf, mirrored
    return p;
  }
  const PLANT_PATTERN = buildPlantPattern();

  // Scattered dots — the Dirt icon
  function buildDirtPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const set = (r, c) => { if (r >= 0 && r < PX && c >= 0 && c < PX) p[r][c] = 1; };
    const dots = [[3,3],[3,10],[6,6],[6,12],[9,3],[9,9],[12,6],[12,12],[5,9]];
    for (const [r, c] of dots){
      set(r, c); set(r + 1, c); set(r, c + 1); set(r + 1, c + 1);
    }
    return p;
  }
  const DIRT_PATTERN = buildDirtPattern();

  // Five petals around a center — the Flower icon (drawn in two passes: petals then center)
  function buildFlowerPetalsPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 7.5, cy = 7.5, petalR = 2.2, dist = 3.6;
    for (let i = 0; i < 5; i++){
      const angle = -Math.PI / 2 + i * (2 * Math.PI / 5);
      const px = cx + Math.cos(angle) * dist, py = cy + Math.sin(angle) * dist;
      for (let r = 0; r < PX; r++){
        for (let c = 0; c < PX; c++){
          const dx = c + 0.5 - px, dy = r + 0.5 - py;
          if (dx * dx + dy * dy <= petalR * petalR) p[r][c] = 1;
        }
      }
    }
    return p;
  }
  function buildFlowerCenterPattern(){
    const p = [];
    for (let r = 0; r < PX; r++) p.push(new Array(PX).fill(0));
    const cx = 7.5, cy = 7.5, rad = 2.1;
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        const dx = c + 0.5 - cx, dy = r + 0.5 - cy;
        if (dx * dx + dy * dy <= rad * rad) p[r][c] = 1;
      }
    }
    return p;
  }
  const FLOWER_PETALS_PATTERN = buildFlowerPetalsPattern();
  const FLOWER_CENTER_PATTERN = buildFlowerCenterPattern();


  function drawPixelPattern(originX, originY, cellSize, pattern, fgColor){
    const psize = cellSize / PX;
    ctx.fillStyle = fgColor;
    for (let r = 0; r < PX; r++){
      for (let c = 0; c < PX; c++){
        if (!pattern[r][c]) continue;
        ctx.fillRect(
          Math.floor(originX + c * psize),
          Math.floor(originY + r * psize),
          Math.ceil(psize) + 0.5,
          Math.ceil(psize) + 0.5
        );
      }
    }
  }

  function hsl(h, s, l){ return `hsl(${((h % 360) + 360) % 360}, ${Math.max(0, Math.min(100, s))}%, ${Math.max(0, Math.min(100, l))}%)`; }

  // Base palettes (H, S, L) matched to the original game's colors
  const PALETTE = {
    mover: { h: 219, s: 74, l: 54 },
    push:  { h: 49,  s: 88, l: 57 },
    wall:  { h: 222, s: 18, l: 7  },
    rotate:    { h: 33,  s: 82, l: 56 },
    rotateccw: { h: 181, s: 74, l: 38 },
    generator: { h: 125, s: 45, l: 46 },
    trash:     { h: 283, s: 45, l: 50 },
    enemy:     { h: 357, s: 74, l: 60 },
    randmover: { h: 219, s: 74, l: 54 },
    pollen:    { h: 96,  s: 55, l: 42 },
    plague:    { h: 22,  s: 32, l: 18 },
    plant:     { h: 122, s: 39, l: 41 },
    dirt:      { h: 28,  s: 44, l: 34 },
    flower:    { h: 122, s: 39, l: 41 },
    fire:      { h: 14,  s: 92, l: 55 },
    fireball:  { h: 30,  s: 95, l: 56 },
    boss:      { h: 22,  s: 82, l: 48 },
    water:      { h: 205, s: 72, l: 52 },
    watermover: { h: 219, s: 68, l: 52 },
  };

  function drawBeveledSquare(px, py, cellSize, base, cell){
    const h = base.h + cell.hueShift;
    const s = base.s;
    const l = base.l + cell.lShift;

    ctx.fillStyle = hsl(h, s, l);
    ctx.fillRect(px, py, cellSize, cellSize);

    // simple pixel-art bevel: lighter strip top/left, darker strip bottom/right
    const b = cellSize / PX;
    ctx.fillStyle = hsl(h, s * 0.9, Math.min(96, l + 14));
    ctx.fillRect(px, py, cellSize, b);
    ctx.fillRect(px, py, b, cellSize);

    ctx.fillStyle = hsl(h, s, Math.max(0, l - 16));
    ctx.fillRect(px, py + cellSize - b, cellSize, b);
    ctx.fillRect(px + cellSize - b, py, b, cellSize);

    // crisp outline
    ctx.strokeStyle = hsl(h, s, Math.max(0, l - 26));
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 0.5, py + 0.5, cellSize - 1, cellSize - 1);
  }

  function drawCell(c, gx, gy, scale){
    scale = scale == null ? 1 : scale;
    const px = gx * CELL, py = gy * CELL;

    if (scale !== 1){
      ctx.save();
      ctx.translate(px + CELL / 2, py + CELL / 2);
      ctx.scale(scale, scale);
      ctx.translate(-(px + CELL / 2), -(py + CELL / 2));
    }

    if (c.type === 'wall'){
      drawBeveledSquare(px, py, CELL, PALETTE.wall, c);

    } else if (c.type === 'push'){
      drawBeveledSquare(px, py, CELL, PALETTE.push, c);
      drawPixelPattern(px, py, CELL, HASH_PATTERN, 'rgba(255,255,255,0.92)');

    } else if (c.type === 'rotate' || c.type === 'rotateccw'){
      drawBeveledSquare(px, py, CELL, PALETTE[c.type], c);
      let spin = 0;
      if (c._spinStart != null){
        const t = Math.min(1, (performance.now() - c._spinStart) / 260);
        const dir = c.type === 'rotate' ? 1 : -1;
        spin = t < 1 ? t * Math.PI / 2 * dir : 0;
      }
      ctx.save();
      ctx.translate(px + CELL / 2, py + CELL / 2);
      ctx.rotate(spin);
      const pat = c.type === 'rotate' ? ROTATE_PATTERN : ROTATE_CCW_PATTERN;
      drawPixelPattern(-CELL / 2, -CELL / 2, CELL, pat, 'rgba(255,255,255,0.95)');
      ctx.restore();

    } else if (c.type === 'trash'){
      drawBeveledSquare(px, py, CELL, PALETTE.trash, c);
      drawPixelPattern(px, py, CELL, TRASH_PATTERN, 'rgba(255,255,255,0.95)');

    } else if (c.type === 'enemy'){
      drawBeveledSquare(px, py, CELL, PALETTE.enemy, c);
      drawPixelPattern(px, py, CELL, ENEMY_PATTERN, 'rgba(0,0,0,0.88)');

    } else if (c.type === 'boss'){
      drawBeveledSquare(px, py, CELL, PALETTE.boss, c);
      drawPixelPattern(px, py, CELL, BOSS_PATTERN, 'rgba(255,255,255,0.95)');

    } else if (c.type === 'generator'){
      drawBeveledSquare(px, py, CELL, PALETTE.generator, c);
      ctx.save();
      ctx.translate(px + CELL / 2, py + CELL / 2);
      const angle = [ -Math.PI/2, 0, Math.PI/2, Math.PI ][c.dir];
      ctx.rotate(angle);
      drawPixelPattern(-CELL / 2, -CELL / 2, CELL, DUPLICATOR_PATTERN, 'rgba(255,255,255,0.95)');
      ctx.restore();

    } else if (c.type === 'randmover'){
      drawBeveledSquare(px, py, CELL, PALETTE.randmover, c);
      drawPixelPattern(px, py, CELL, STAR_PATTERN, 'rgba(255,255,255,0.95)');

    } else if (c.type === 'pollen'){
      drawBeveledSquare(px, py, CELL, PALETTE.pollen, c);
      drawPixelPattern(px, py, CELL, SEED_PATTERN, 'rgba(255,255,255,0.92)');

    } else if (c.type === 'plague'){
      drawBeveledSquare(px, py, CELL, PALETTE.plague, c);
      drawPixelPattern(px, py, CELL, VIRUS_PATTERN, 'rgba(255,255,255,0.95)');

    } else if (c.type === 'plant'){
      drawBeveledSquare(px, py, CELL, PALETTE.plant, c);
      drawPixelPattern(px, py, CELL, PLANT_PATTERN, 'rgba(255,255,255,0.92)');

    } else if (c.type === 'dirt'){
      drawBeveledSquare(px, py, CELL, PALETTE.dirt, c);
      drawPixelPattern(px, py, CELL, DIRT_PATTERN, 'rgba(0,0,0,0.85)');

    } else if (c.type === 'flower'){
      drawBeveledSquare(px, py, CELL, PALETTE.flower, c);
      drawPixelPattern(px, py, CELL, FLOWER_PETALS_PATTERN, 'rgba(244,114,182,0.95)');
      drawPixelPattern(px, py, CELL, FLOWER_CENTER_PATTERN, 'rgba(251,191,36,0.98)');

    } else if (c.type === 'fire'){
      drawBeveledSquare(px, py, CELL, PALETTE.fire, c);
      const flicker = 0.85 + Math.sin(performance.now() / 90 + (gx * 7 + gy * 13)) * 0.15;
      ctx.save();
      ctx.globalAlpha = flicker;
      drawPixelPattern(px, py, CELL, FLAME_PATTERN, 'rgba(255, 230, 150, 0.95)');
      ctx.restore();

    } else if (c.type === 'water'){
      drawBeveledSquare(px, py, CELL, PALETTE.water, c);
      drawPixelPattern(px, py, CELL, WAVE_PATTERN, 'rgba(255,255,255,0.92)');

    } else if (c.type === 'mover' || c.type === 'fireball' || c.type === 'watermover'){
      drawBeveledSquare(px, py, CELL, PALETTE[c.type], c);

      // direction arrow (rotate the pixel grid itself in 90 degree steps, stays crisp)
      const arrowColor = c.type === 'watermover' ? '#17a2a2' : '#ffffff';
      ctx.save();
      ctx.translate(px + CELL / 2, py + CELL / 2);
      const angle = [ -Math.PI/2, 0, Math.PI/2, Math.PI ][c.dir];
      ctx.rotate(angle);
      drawPixelPattern(-CELL / 2, -CELL / 2, CELL, ARROW_SHADOW, 'rgba(0,0,0,0.22)');
      drawPixelPattern(-CELL / 2, -CELL / 2, CELL, ARROW_PATTERN, arrowColor);
      ctx.restore();
    }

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
    step();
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
    grid = makeGrid();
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
        step();
        acc -= interval;
        safety++;
      }
    }
    updateParticles(Math.min(dt, 0.05));
    draw();
    requestAnimationFrame(frame);
  }

  // --- seed a little demo so it's not empty on load ---
  function seedDemo(){
    grid[7][2] = makeCell('mover', 1);
    for (let x = 5; x <= 9; x++) grid[7][x] = makeCell('push');
    grid[7][14] = makeCell('wall');
    grid[3][12] = makeCell('mover', 2);
    for (let y = 5; y <= 7; y++) grid[y][12] = makeCell('push');
    grid[10][12] = makeCell('wall');

    // Duplicator demo: mover feeds into a duplicator, which stamps out copies to the right
    grid[12][2] = makeCell('mover', 1);
    grid[12][3] = makeCell('generator', 1);

    // Rotate demo: a mover facing straight at a rotator gets redirected each tick
    grid[2][18] = makeCell('rotate');
    grid[2][19] = makeCell('mover', 3);

    // Counter-rotate demo: same idea, spinning the other way
    grid[5][18] = makeCell('rotateccw');
    grid[5][19] = makeCell('mover', 3);

    // Trash demo: a mover pushes a line of push blocks into a trash cell
    grid[13][17] = makeCell('mover', 1);
    grid[13][18] = makeCell('push');
    grid[13][19] = makeCell('push');
    grid[13][21] = makeCell('trash');

    // Enemy demo: a mover marches into an Enemy — both are destroyed in a burst
    grid[9][20] = makeCell('mover', 1);
    grid[9][22] = makeCell('enemy');

    // Random Mover demo: wanders and pushes whatever it bumps into
    grid[9][3] = makeCell('randmover');

    // Pollen demo: wanders randomly like a Random Mover
    grid[3][3] = makeCell('pollen');

    // Plague demo: spreads outward through open air each tick
    grid[3][14] = makeCell('plague');

    // Pollen + Dirt demo: pollen wanders until it touches dirt, then blooms
    grid[13][12] = makeCell('pollen');
    grid[13][13] = makeCell('dirt');

    // Fire demo: burns through a line of push blocks, stopping at a wall
    grid[14][2] = makeCell('fire');
    for (let x = 3; x <= 7; x++) grid[14][x] = makeCell('push');
    grid[14][8] = makeCell('wall');

    // Fireball demo: flies forward, then ignites into Fire the moment it hits the wall
    grid[6][21] = makeCell('fireball', 1);
    grid[6][23] = makeCell('wall');

    // Boss demo: sits alone and slowly turns everything nearby into Enemies
    grid[11][21] = makeCell('boss');

    // Water demo: a regular Mover gets stuck on Water, a Water Mover pushes right through
    grid[0][2] = makeCell('mover', 1);
    grid[0][3] = makeCell('water');
    grid[1][2] = makeCell('watermover', 1);
    grid[1][3] = makeCell('water');
  }
  seedDemo();

  draw();
  requestAnimationFrame(frame);
})();
