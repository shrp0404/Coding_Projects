import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../engine.js';
import { loadRegistry } from '../registry.js';
import { legacyStep } from './legacy/legacy-engine.js';
import { OLD_TO_NEW, copyGrid, demoOldGrid, fsFetch, mulberry32, parseGrid, plainCell, randomOldGrid, snapshot } from './helpers.js';

// Proves the data-driven engine matches the original one. Both run the same scenarios with
// identically seeded randomness, and every tick must produce the same cells, facings, plant ages,
// explosions, "changed" flag and animations. If you deliberately change a rule, apply the same
// change to the verbatim code in tests/legacy/legacy-engine.js or drop the scenarios it affects.

const { registry } = await loadRegistry('cells/', { fetch: fsFetch() });
const toNew = (type) => OLD_TO_NEW[type];

// What the app animates after a tick, as sorted strings: "move x,y from x,y" (or "from new") for
// cells that slid or appeared, and "spin x,y" for spinning cells a rotator turned. The original
// stamped these on the cells (_animFrom/_animStart, _spinStart) using performance.now(), which the
// oracle reports as the tick number. The new engine reports them as `moves` and `rotated`, and
// app.js turns those into the same stamps.
function legacyAnimations(grid, tick){
  const found = [];
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (!c) return;
    if (c._animStart === tick) found.push(`move ${x},${y} from ${c._animFrom ? `${c._animFrom.x},${c._animFrom.y}` : 'new'}`);
    if (c._spinStart === tick) found.push(`spin ${x},${y}`);
  }));
  return found.sort();
}
function newAnimations({ grid, moves, rotated }){
  const found = [];
  for (const m of moves){
    if (grid[m.toY][m.toX] === m.cell) found.push(`move ${m.toX},${m.toY} from ${m.isNew ? 'new' : `${m.fromX},${m.fromY}`}`);
  }
  const spinning = new Set(rotated.filter(c => registry.get(c.type).image.effect === 'spin'));
  grid.forEach((row, y) => row.forEach((c, x) => {
    if (c && spinning.has(c)) found.push(`spin ${x},${y}`);
  }));
  return found.sort();
}

function assertSameAsLegacy(name, start, ticks, seed){
  let oldGrid = copyGrid(start);
  let newGrid = copyGrid(start, toNew);
  const oldRng = mulberry32(seed);
  const newRng = mulberry32(seed);
  for (let tick = 1; tick <= ticks; tick++){
    const where = `${name} (seed ${seed}), tick ${tick}`;
    let expected, actual;
    try {
      expected = legacyStep(oldGrid, { rng: oldRng, createCell: plainCell, now: tick });
      actual = step(newGrid, registry, { rng: newRng, createCell: plainCell });
    } catch (err) {
      throw new Error(`${where}: ${err.message}`, { cause: err });
    }
    oldGrid = expected.grid;
    newGrid = actual.grid;
    assert.deepEqual(snapshot(newGrid, { ageKey: '_age' }), snapshot(oldGrid, { rename: toNew, ageKey: '_plantAge' }), `${where}: grids differ`);
    assert.deepEqual(actual.explosions, expected.explosions, `${where}: explosions differ`);
    assert.equal(actual.changed, expected.changed, `${where}: "changed" differs`);
    assert.deepEqual(newAnimations(actual), legacyAnimations(oldGrid, tick), `${where}: animations differ`);
  }
}

test('the demo scene plays out exactly as before', () => {
  for (let seed = 1; seed <= 5; seed++) assertSameAsLegacy('demo scene', demoOldGrid(), 200, seed);
});

// Small hand-built setups aimed at specific interactions (original type names).
const SCENARIOS = {
  'head-on movers and chains': ['mover> push mover< . mover> mover<', '. mover> push push push wall'],
  'duplicator feeding a chain into trash': ['mover> generator> push push trash .'],
  'duplicator copying a duplicator': ['generator> generator> . . . .'],
  'enemies and trash at the end of chains': ['mover> push enemy . mover> trash', 'randmover . boss . . pollen'],
  // Known bug, kept on purpose: Fire and Boss claim a Mover's cell without marking it consumed,
  // so the Mover still moves away that tick instead of being burned or converted.
  'fire chasing a fleeing mover (known bug, preserved)': ['fire mover> . . . wall'],
  'boss beside a fleeing mover (known bug, preserved)': ['. . . . .', '. boss mover> . .', '. . . . .'],
  'pollen field': ['pollen . dirt . pollen', '. dirt . dirt .', 'pollen . randmover . pollen'],
  'water and water movers': ['watermover> water water . mover> water .', 'mover> push water . . watermover< .'],
  'rotators turning everything': ['mover> rotate mover<', 'rotateccw generator^ rotate', 'fireball> rotateccw randmover'],
  'fireballs meeting': ['fireball> . . fireball<', '. fireballv . .'],
  'plague meeting fire': ['plague . . fire push', '. . . . .', 'push push fire plague .'],
  'a growing plant being pushed': ['mover> plant . . . .'],
};

test('hand-built interaction scenarios match the original engine', () => {
  for (const [name, rows] of Object.entries(SCENARIOS)){
    for (let seed = 1; seed <= 20; seed++) assertSameAsLegacy(name, parseGrid(rows), 40, seed);
  }
});

test('random grids match the original engine', () => {
  for (let seed = 1; seed <= 300; seed++){
    const setup = mulberry32(seed * 7919);
    const [cols, rows] = seed % 2 ? [24, 16] : [8, 8];
    const density = 0.2 + setup() * 0.5;
    assertSameAsLegacy(`random grid #${seed}`, randomOldGrid(setup, cols, rows, density), 60, seed);
  }
});
