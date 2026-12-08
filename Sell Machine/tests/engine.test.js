import test from 'node:test';
import assert from 'node:assert/strict';
import { step, createGrid, PHASES } from '../engine.js';
import { loadRegistry, validateCell, BEHAVIOR_TYPES } from '../registry.js';
import { fsFetch, parseGrid, showGrid } from './helpers.js';

const { registry } = await loadRegistry('cells/', { fetch: fsFetch() });

// Runs `ticks` steps from the given rows; returns the final rows plus the last step's result.
function run(rows, { ticks = 1, rng = () => 0, reg = registry } = {}){
  let grid = parseGrid(rows);
  let result;
  for (let i = 0; i < ticks; i++){
    result = step(grid, reg, { rng });
    grid = result.grid;
  }
  return { ...result, rows: showGrid(grid) };
}
const rowsOf = (rows) => showGrid(parseGrid(rows));

test('PHASES matches the behavior types the registry accepts', () => {
  assert.deepEqual(PHASES, BEHAVIOR_TYPES);
});

test('createGrid makes rows of empty cells', () => {
  assert.deepEqual(createGrid(3, 2), [[null, null, null], [null, null, null]]);
});

test('a mover pushes a chain of cells into empty space', () => {
  const r = run(['mover> push push . wall']);
  assert.deepEqual(r.rows, rowsOf(['. mover> push push wall']));
  assert.equal(r.changed, true);
});

test('walls and grid edges block the whole chain', () => {
  assert.deepEqual(run(['mover> push wall']).rows, rowsOf(['mover> push wall']));
  assert.deepEqual(run(['push mover>']).rows, rowsOf(['push mover>']));
});

test('two movers facing each other block each other', () => {
  assert.deepEqual(run(['. mover> mover< .']).rows, rowsOf(['. mover> mover< .']));
});

test('trash destroys the front of a chain pushed into it', () => {
  const r = run(['mover> push trash']);
  assert.deepEqual(r.rows, rowsOf(['. mover> trash']));
  assert.deepEqual(r.explosions, []);
});

test('an enemy explodes along with whatever is pushed into it', () => {
  const r = run(['mover> push enemy']);
  assert.deepEqual(r.rows, rowsOf(['. mover> .']));
  assert.deepEqual(r.explosions, [{ x: 2, y: 0 }]);
});

test('a mover that walks into trash is destroyed', () => {
  assert.deepEqual(run(['mover> trash']).rows, rowsOf(['. trash']));
});

test('a duplicator copies the cell behind it out of its front', () => {
  assert.deepEqual(run(['push duplicator> .']).rows, rowsOf(['push duplicator> push']));
});

test('a duplicator pushes whatever is in front out of the way', () => {
  assert.deepEqual(run(['wall duplicator> push .']).rows, rowsOf(['wall duplicator> wall push']));
});

test('plague spreads into every empty neighbour', () => {
  assert.deepEqual(run(['. . .', '. plague .', '. . .']).rows, rowsOf(['. plague .', 'plague plague plague', '. plague .']));
});

test('fire burns flammable neighbours, skips walls and water, then burns out', () => {
  assert.deepEqual(run(['wall fire push', '. water .']).rows, rowsOf(['wall . fire', '. water .']));
});

test('a boss turns all 8 surrounding cells into enemies', () => {
  assert.deepEqual(run(['wall . .', '. boss .', '. . push']).rows, rowsOf(['enemy enemy enemy', 'enemy boss enemy', 'enemy enemy enemy']));
});

test('a fireball flies forward, then ignites when something is in front', () => {
  assert.deepEqual(run(['fireball> . wall']).rows, rowsOf(['. fireball> wall']));
  const r = run(['fireball> . wall'], { ticks: 2 });
  assert.deepEqual(r.rows, rowsOf(['. fire wall']));
  assert.deepEqual(r.explosions, [{ x: 1, y: 0 }]);
});

test('pollen takes root on touching dirt as a plant, which blooms 4 ticks later', () => {
  assert.deepEqual(run(['pollen dirt']).rows, rowsOf(['. plant']));
  assert.deepEqual(run(['pollen dirt'], { ticks: 4 }).rows, rowsOf(['. plant']));
  assert.deepEqual(run(['pollen dirt'], { ticks: 5 }).rows, rowsOf(['. flower']));
});

test('random movers take their direction from rng', () => {
  const around = ['. . .', '. random-mover .', '. . .'];
  assert.deepEqual(run(around, { rng: () => 0.3 }).rows, rowsOf(['. . .', '. . random-mover', '. . .'])); // 1 = right
  assert.deepEqual(run(around, { rng: () => 0.6 }).rows, rowsOf(['. . .', '. . .', '. random-mover .'])); // 2 = down
});

test('rotators turn touching rotatable cells at the end of the tick', () => {
  const r = run(['mover^ rotate']);
  assert.deepEqual(r.rows, rowsOf(['mover> rotate']));
  assert.equal(r.rotated.length, 1);
  assert.deepEqual(run(['counter-rotate mover>']).rows, rowsOf(['counter-rotate mover^']));
});

test('cells that move away this tick escape rotation', () => {
  const r = run(['rotate mover> .']);
  assert.deepEqual(r.rows, rowsOf(['rotate . mover>']));
  assert.deepEqual(r.rotated, []);
});

test('water: only water movers push it, and they push nothing else', () => {
  assert.deepEqual(run(['mover> water .']).rows, rowsOf(['mover> water .']));
  assert.deepEqual(run(['water-mover> water .']).rows, rowsOf(['. water-mover> water']));
  assert.deepEqual(run(['water-mover> push .']).rows, rowsOf(['water-mover> push .']));
});

test('step reports placements so the app can animate them', () => {
  const moved = step(parseGrid(['mover> .']), registry);
  assert.equal(moved.moves.length, 1);
  assert.deepEqual({ ...moved.moves[0], cell: moved.moves[0].cell.type }, { cell: 'mover', fromX: 0, fromY: 0, toX: 1, toY: 0, isNew: false });
  const cloned = step(parseGrid(['push duplicator> .']), registry);
  assert.deepEqual({ ...cloned.moves[0], cell: cloned.moves[0].cell.type }, { cell: 'push', fromX: null, fromY: null, toX: 2, toY: 0, isNew: true });
});

test('new cells come from the injected createCell', () => {
  const made = [];
  const createCell = (type, dir) => { const c = { type, dir, tag: 'mine' }; made.push(c); return c; };
  const r = step(parseGrid(['push duplicator> .']), registry, { createCell });
  assert.equal(r.grid[0][2], made[0]);
  assert.deepEqual(made, [{ type: 'push', dir: 0, tag: 'mine' }]);
});

test('a still grid is returned unchanged', () => {
  const grid = parseGrid(['wall push']);
  const r = step(grid, registry);
  assert.equal(r.changed, false);
  assert.equal(r.grid, grid);
});

test('an unknown cell type is an error', () => {
  assert.throws(() => step(parseGrid(['mystery']), registry), /Unknown cell type: mystery/);
});

test('a new cell built only from JSON settings works without code changes', () => {
  const stone = validateCell({
    id: 'stone', name: 'Stone', image: { color: 'hsl(30, 5%, 45%)' },
    function: { description: 'Heavy and fireproof.', flammable: false },
  }, 'stone').def;
  const creeper = validateCell({
    id: 'creeper', name: 'Creeper', image: { color: 'hsl(100, 40%, 30%)' },
    function: { description: 'Spreads into empty cells, diagonals too.', behaviors: [{ type: 'spread', target: 'empty', neighbors: 8 }] },
  }, 'creeper').def;
  const reg = new Map(registry).set('stone', stone).set('creeper', creeper);
  assert.deepEqual(run(['mover> stone .'], { reg }).rows, rowsOf(['. mover> stone']));
  assert.deepEqual(run(['fire stone'], { reg }).rows, rowsOf(['. stone']));
  assert.deepEqual(run(['. . .', '. creeper .', '. . .'], { reg }).rows, rowsOf(['creeper creeper creeper', 'creeper creeper creeper', 'creeper creeper creeper']));
});
