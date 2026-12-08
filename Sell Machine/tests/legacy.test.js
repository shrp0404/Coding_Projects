import test from 'node:test';
import assert from 'node:assert/strict';
import { legacyStep } from './legacy/legacy-engine.js';
import { parseGrid, showGrid, plainCell } from './helpers.js';

// Sanity checks that the oracle is wired up correctly. These use the ORIGINAL type names.
function run(rows, rng = () => 0){
  const result = legacyStep(parseGrid(rows), { rng, createCell: plainCell });
  return { ...result, rows: showGrid(result.grid) };
}

test('legacy engine: a mover pushes a chain', () => {
  const r = run(['mover> push push . wall']);
  assert.equal(r.changed, true);
  assert.deepEqual(r.rows, ['. mover> push push wall']);
});

test('legacy engine: random movers take their direction from rng', () => {
  const r = run(['. . .', '. randmover .', '. . .'], () => 0.3); // floor(0.3 * 4) = 1 = right
  assert.deepEqual(r.rows, ['. . .', '. . randmover', '. . .']);
});

test('legacy engine: explosions are recorded instead of drawn', () => {
  const r = run(['mover> enemy']);
  assert.deepEqual(r.rows, ['. .']);
  assert.deepEqual(r.explosions, [{ x: 1, y: 0 }]);
});

test('legacy engine: new cells come from the injected createCell', () => {
  const made = [];
  const createCell = (type, dir) => { const c = plainCell(type, dir); made.push(c); return c; };
  const r = legacyStep(parseGrid(['push generator> .']), { rng: () => 0, createCell });
  assert.deepEqual(showGrid(r.grid), ['push generator> push']);
  assert.equal(made.length, 1);
  assert.equal(r.grid[0][2], made[0]);
});

test('legacy engine: a still grid reports no change and keeps the same array', () => {
  const grid = parseGrid(['wall push']);
  const r = legacyStep(grid, { rng: () => 0, createCell: plainCell });
  assert.equal(r.changed, false);
  assert.equal(r.grid, grid);
});
