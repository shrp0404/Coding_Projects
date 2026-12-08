// Test oracle: the ORIGINAL Sell Machine simulation. engine.diff.test.js runs it side by side
// with the new data-driven engine to prove both behave exactly the same.
//
// The code between the BEGIN/END markers is copied verbatim from "Sell Machine/app.js" at
// commit 2b6a365 (lines 199-515). Do not edit it unless you are deliberately changing a game
// rule (see engine.diff.test.js). To check it still matches git, run from the repo root:
//   diff <(git show '2b6a365:Sell Machine/app.js' | sed -n '199,515p') \
//        <(sed -n '/[B]EGIN VERBATIM/,/[E]ND VERBATIM/p' 'Sell Machine/tests/legacy/legacy-engine.js' | sed '1d;$d')
//
// The wrapper supplies what the verbatim code expects from its surroundings:
//   - grid, COLS and ROWS come from the grid passed in
//   - Math.random (used inside step() only for gameplay choices) -> the injected rng
//   - makeCell -> the injected createCell (no cosmetic color jitter)
//   - spawnExplosion -> recorded and returned as explosions
//   - performance.now -> the injected `now` (default 0). The differential test passes the tick
//     number, so the cells step() stamps for animation (_animStart, _spinStart) can be told apart.
// Like the original, step() changes the cells it is given in place (even when nothing moves),
// so give it a grid of its own.
export function legacyStep(inputGrid, { rng, createCell, now = 0 }){
  const ROWS = inputGrid.length;
  const COLS = inputGrid[0].length;
  const DX = [0, 1, 0, -1];
  const DY = [-1, 0, 1, 0];
  const Math = Object.create(globalThis.Math, { random: { value: rng } });
  const performance = { now: () => now };
  const explosions = [];
  const spawnExplosion = (x, y) => { explosions.push({ x, y }); };
  const makeCell = (type, dir) => createCell(type, dir || 0);
  const makeGrid = () => Array.from({ length: ROWS }, () => Array.from({ length: COLS }, () => null));
  let grid = inputGrid;

  // ---- BEGIN VERBATIM: Sell Machine/app.js @ 2b6a365, lines 199-515 ----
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
  // ---- END VERBATIM ----

  const changed = step();
  return { grid, changed, explosions };
}
