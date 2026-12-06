import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { loadRegistry } from '../registry.js';
import { fsFetch, GAME_DIR } from './helpers.js';

const CELLS_DIR = path.join(GAME_DIR, 'cells');

// The cells of the original game, in toolbar order. The first test checks they keep that relative
// order and the last two check they still follow its rules. New cells don't go here: the first two
// tests already cover every cell in the manifest.
const ORIGINAL_CELLS = [
  'mover', 'random-mover', 'push', 'wall', 'rotate', 'counter-rotate', 'duplicator', 'trash', 'enemy',
  'pollen', 'plague', 'plant', 'dirt', 'flower', 'fire', 'fireball', 'boss', 'water', 'water-mover',
];

test('every cell in the manifest loads with no problems, and the original cells keep their toolbar order', async () => {
  const { order, problems } = await loadRegistry('cells/', { fetch: fsFetch() });
  assert.deepEqual(problems, []);
  assert.deepEqual(order.filter(id => ORIGINAL_CELLS.includes(id)), ORIGINAL_CELLS);
});

test('every cell file in cells/ is listed in the manifest', async () => {
  const manifest = JSON.parse(await readFile(path.join(CELLS_DIR, 'manifest.json'), 'utf8'));
  const files = (await readdir(CELLS_DIR)).filter(f => f.endsWith('.json') && f !== 'manifest.json');
  assert.deepEqual(files.map(f => f.replace(/\.json$/, '')).sort(), [...manifest.cells].sort());
});

test('cell settings match the original hardcoded rule lists', async () => {
  const { registry } = await loadRegistry('cells/', { fetch: fsFetch() });
  const ids = (pred) => ORIGINAL_CELLS.filter(id => pred(registry.get(id)));
  assert.deepEqual(ids(d => !d.pushable), ['wall', 'rotate', 'counter-rotate', 'trash', 'enemy', 'fire', 'boss']);
  assert.deepEqual(ids(d => !d.flammable), ['wall', 'fire', 'water']);
  assert.deepEqual(ids(d => d.rotatable), ['mover', 'random-mover', 'rotate', 'counter-rotate', 'duplicator', 'fireball', 'water-mover']);
  assert.deepEqual(ids(d => d.directional), ['mover', 'duplicator', 'fireball', 'water-mover']);
  assert.deepEqual(ids(d => d.onEnter === 'destroy'), ['trash']);
  assert.deepEqual(ids(d => d.onEnter === 'explode'), ['enemy', 'boss']);
  assert.deepEqual(ids(d => d.pushGroup !== 'solid'), ['water']);
  assert.deepEqual(ids(d => d.blocksHeadOn), ['mover']);
  assert.deepEqual(ids(d => d.image.effect === 'spin'), ['rotate', 'counter-rotate']);
  assert.deepEqual(ids(d => d.image.effect === 'flicker'), ['fire']);
});

test('cell behaviors match the original game', async () => {
  const { registry } = await loadRegistry('cells/', { fetch: fsFetch() });
  const behaviors = Object.fromEntries(ORIGINAL_CELLS.map(id => [id, registry.get(id).behaviors]));
  assert.deepEqual(behaviors, {
    'mover': { move: { direction: 'facing', pushes: 'solid' } },
    'random-mover': { move: { direction: 'random', pushes: 'solid' } },
    'push': {},
    'wall': {},
    'rotate': { rotate: { turn: 1 } },
    'counter-rotate': { rotate: { turn: -1 } },
    'duplicator': { duplicate: {} },
    'trash': {},
    'enemy': {},
    'pollen': { seek: { target: 'dirt', becomes: 'plant', neighbors: 8 }, move: { direction: 'random', pushes: 'solid' } },
    'plague': { spread: { target: 'empty', neighbors: 4, burnsOut: false } },
    'plant': { grow: { becomes: 'flower', ticks: 4 } },
    'dirt': {},
    'flower': {},
    'fire': { spread: { target: 'flammable', neighbors: 4, burnsOut: true } },
    'fireball': { projectile: { becomes: 'fire' } },
    'boss': { convert: { into: 'enemy', neighbors: 8 } },
    'water': {},
    'water-mover': { move: { direction: 'facing', pushes: 'water' } },
  });
});
