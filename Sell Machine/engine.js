// Sell Machine simulation engine: pure game rules, no DOM, canvas or timers.
// What each cell does comes from its definition in the registry (cells/*.json, see registry.js).

export const DX = [0, 1, 0, -1];   // facing: 0 = up, 1 = right, 2 = down, 3 = left
export const DY = [-1, 0, 1, 0];

// Behavior phases, in the order they run each tick (the same order as the original game).
export const PHASES = ['duplicate', 'spread', 'convert', 'projectile', 'seek', 'grow', 'move', 'rotate'];

// Neighbor orders match the original game; claim priority and seeded randomness depend on them.
const NEIGHBORS_4 = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const NEIGHBORS_8 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]];

export function createGrid(cols, rows){
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => null));
}

function defaultCreateCell(type, dir){
  return { type, dir };
}

// Advances the grid by one tick.
//   grid:     rows of cells; a cell is null or { type: <cell id>, dir: 0..3, ... }
//   registry: Map of cell id -> definition (from registry.js)
//   rng:      gameplay randomness (random movement, seek choice); defaults to Math.random
//   createCell(type, dir): makes new cells (the app adds cosmetic color jitter)
// Returns { grid, changed, moves, rotated, explosions }. Cells that transform or turn are updated
// in place (as in the original game); `grid` is a new array whenever anything changed.
export function step(grid, registry, { rng = Math.random, createCell = defaultCreateCell } = {}){
  const rows = grid.length;
  const cols = rows ? grid[0].length : 0;
  const inBounds = (x, y) => x >= 0 && x < cols && y >= 0 && y < rows;
  const key = (x, y) => `${x},${y}`;
  function defOf(cell){
    const def = registry.get(cell.type);
    if (!def) throw new Error(`Unknown cell type: ${cell.type}`);
    return def;
  }

  const moves = [];             // { cell, fromX, fromY, toX, toY, isNew } in placement order
  const rotated = [];           // cells turned by a rotator this tick
  const explosions = [];        // { x, y } of every explosion
  const willVacate = new Set(); // cells that end up empty unless something moves in
  const claimed = new Set();    // destinations already taken this tick
  const consumed = new Set();   // cells already moved or destroyed this tick
  let changed = false;          // set by in-place changes (transform, bloom, turn)

  function spawn(x, y, type, dir){
    moves.push({ cell: createCell(type, dir || 0), fromX: null, fromY: null, toX: x, toY: y, isNew: true });
  }

  // Walks forward from (x,y) collecting the chain of cells a push would move. Stops at the first
  // empty cell (the landing spot) or non-pushable cell (a hazard to push into, or a block).
  function collectChain(x, y, dx, dy, pushes){
    const chain = [];
    let cx = x + dx, cy = y + dy;
    while (inBounds(cx, cy)){
      const cell = grid[cy][cx];
      if (cell === null) break;
      const def = defOf(cell);
      if (!def.pushable) break;
      if (def.pushGroup !== pushes) return { ok: false };
      if (def.blocksHeadOn && DX[cell.dir] === -dx && DY[cell.dir] === -dy) return { ok: false };
      if (consumed.has(key(cx, cy))) return { ok: false };
      chain.push({ x: cx, y: cy });
      cx += dx; cy += dy;
    }
    if (!inBounds(cx, cy)) return { ok: false };
    const dest = grid[cy][cx];
    if (dest === null) return { ok: true, chain, cx, cy, destKind: 'empty' };
    const onEnter = defOf(dest).onEnter;
    if (onEnter === 'destroy' || onEnter === 'explode') return { ok: true, chain, cx, cy, destKind: onEnter };
    return { ok: false };
  }

  function destroyHazard(x, y){
    consumed.add(key(x, y));
    willVacate.add(key(x, y));
    explosions.push({ x, y });
  }

  // Shifts a resolved chain forward one cell. Pushed into a hazard, the front block is destroyed
  // instead of moving; an exploding hazard is destroyed too.
  function commitChain(chain, destKind, destX, destY){
    for (let i = chain.length - 1; i >= 0; i--){
      const block = chain[i];
      const front = i === chain.length - 1;
      consumed.add(key(block.x, block.y));
      willVacate.add(key(block.x, block.y));
      if (front && destKind !== 'empty'){
        if (destKind === 'explode') destroyHazard(destX, destY);
        continue;
      }
      const target = front ? { x: destX, y: destY } : chain[i + 1];
      moves.push({ cell: grid[block.y][block.x], fromX: block.x, fromY: block.y, toX: target.x, toY: target.y, isNew: false });
    }
  }

  const behave = {
    // Copy the cell behind out of the front, pushing anything in the way.
    duplicate(x, y, cell){
      const dx = DX[cell.dir], dy = DY[cell.dir];
      const bx = x - dx, by = y - dy;
      const source = inBounds(bx, by) ? grid[by][bx] : null;
      if (!source) return;
      const fx = x + dx, fy = y + dy;
      if (!inBounds(fx, fy)) return;
      if (grid[fy][fx]){
        if (!defOf(grid[fy][fx]).pushable) return;
        const res = collectChain(x, y, dx, dy, 'solid');
        if (!res.ok) return;
        const destKey = key(res.cx, res.cy);
        if (claimed.has(destKey)) return;
        claimed.add(destKey);
        commitChain(res.chain, res.destKind, res.cx, res.cy);
      } else {
        const destKey = key(fx, fy);
        if (claimed.has(destKey)) return;
        claimed.add(destKey);
      }
      spawn(fx, fy, source.type, source.dir);
    },

    // Copy itself into empty or flammable neighbors; optionally burn out afterwards.
    spread(x, y, cell, { target, neighbors, burnsOut }){
      for (const [ox, oy] of neighbors === 8 ? NEIGHBORS_8 : NEIGHBORS_4){
        const nx = x + ox, ny = y + oy;
        if (!inBounds(nx, ny)) continue;
        const n = grid[ny][nx];
        if (target === 'empty' ? n !== null : (!n || !defOf(n).flammable)) continue;
        const destKey = key(nx, ny);
        if (claimed.has(destKey)) continue;
        claimed.add(destKey);
        if (target === 'flammable') willVacate.add(destKey);
        spawn(nx, ny, cell.type, 0);
      }
      if (burnsOut) willVacate.add(key(x, y));
    },

    // Turn every neighbor (whatever is there, even empty space) into a new `into` cell.
    convert(x, y, cell, { into, neighbors }){
      for (const [ox, oy] of neighbors === 8 ? NEIGHBORS_8 : NEIGHBORS_4){
        const nx = x + ox, ny = y + oy;
        if (!inBounds(nx, ny)) continue;
        const destKey = key(nx, ny);
        if (claimed.has(destKey)) continue;
        claimed.add(destKey);
        willVacate.add(destKey);
        spawn(nx, ny, into, 0);
      }
    },

    // Fly forward through empty space; turn into `becomes` (with an explosion) when blocked.
    projectile(x, y, cell, { becomes }){
      const here = key(x, y);
      if (consumed.has(here)) return;
      const fx = x + DX[cell.dir], fy = y + DY[cell.dir];
      if (!inBounds(fx, fy) || grid[fy][fx] !== null){
        cell.type = becomes;
        cell.dir = 0;
        consumed.add(here);
        explosions.push({ x, y });
        changed = true;
        return;
      }
      const destKey = key(fx, fy);
      if (claimed.has(destKey)) return;
      claimed.add(destKey);
      moves.push({ cell, fromX: x, fromY: y, toX: fx, toY: fy, isNew: false });
      consumed.add(here);
      willVacate.add(here);
    },

    // Jump onto a random neighboring `target` cell and become `becomes` there.
    seek(x, y, cell, { target, becomes, neighbors }){
      const here = key(x, y);
      if (consumed.has(here)) return;
      const spots = [];
      for (const [ox, oy] of neighbors === 8 ? NEIGHBORS_8 : NEIGHBORS_4){
        const nx = x + ox, ny = y + oy;
        if (inBounds(nx, ny) && grid[ny][nx] && grid[ny][nx].type === target) spots.push([nx, ny]);
      }
      if (spots.length === 0) return;
      const [tx, ty] = spots[Math.floor(rng() * spots.length)];
      const destKey = key(tx, ty);
      if (claimed.has(destKey)) return;
      claimed.add(destKey);
      consumed.add(here);
      willVacate.add(here);
      willVacate.add(destKey);
      spawn(tx, ty, becomes, 0);
    },

    // Age one tick; turn into `becomes` after `ticks` ticks.
    grow(x, y, cell, { becomes, ticks }){
      cell._age = (cell._age || 0) + 1;
      if (cell._age >= ticks){
        cell.type = becomes;
        delete cell._age;
        changed = true;
      }
    },

    // Move one cell (facing or random direction), pushing a chain of the same push group.
    move(x, y, cell, { direction, pushes }){
      const here = key(x, y);
      if (consumed.has(here)) return;
      const dir = direction === 'random' ? Math.floor(rng() * 4) : cell.dir;
      const dx = DX[dir], dy = DY[dir];
      const res = collectChain(x, y, dx, dy, pushes);
      if (!res.ok) return;
      const destKey = key(res.cx, res.cy);
      if (claimed.has(destKey)) return;
      claimed.add(destKey);
      commitChain(res.chain, res.destKind, res.cx, res.cy);
      consumed.add(here);
      willVacate.add(here);
      if (res.destKind !== 'empty' && res.chain.length === 0){
        // Walked straight into a hazard: the mover is destroyed.
        if (res.destKind === 'explode') destroyHazard(res.cx, res.cy);
      } else {
        const to = res.chain.length > 0 ? res.chain[0] : { x: res.cx, y: res.cy };
        moves.push({ cell, fromX: x, fromY: y, toX: to.x, toY: to.y, isNew: false });
      }
    },

    // Turn every rotatable 4-neighbor that is staying put this tick.
    rotate(x, y, cell, { turn }){
      for (const [ox, oy] of NEIGHBORS_4){
        const nx = x + ox, ny = y + oy;
        if (!inBounds(nx, ny) || willVacate.has(key(nx, ny))) continue;
        const n = grid[ny][nx];
        if (!n || !defOf(n).rotatable) continue;
        n.dir = ((n.dir || 0) + turn + 4) % 4;
        changed = true;
        rotated.push(n);
      }
    },
  };

  for (const phase of PHASES){
    for (let y = 0; y < rows; y++){
      for (let x = 0; x < cols; x++){
        const cell = grid[y][x];
        if (!cell) continue;
        const params = defOf(cell).behaviors[phase];
        if (params) behave[phase](x, y, cell, params);
      }
    }
  }

  if (moves.length === 0 && !changed && willVacate.size === 0){
    return { grid, changed: false, moves, rotated, explosions };
  }
  const next = createGrid(cols, rows);
  for (let y = 0; y < rows; y++){
    for (let x = 0; x < cols; x++){
      if (!willVacate.has(key(x, y))) next[y][x] = grid[y][x];
    }
  }
  for (const m of moves) if (!m.isNew) next[m.fromY][m.fromX] = null; // clear origins first
  for (const m of moves) next[m.toY][m.toX] = m.cell;                  // later placements win
  return { grid: next, changed: true, moves, rotated, explosions };
}
