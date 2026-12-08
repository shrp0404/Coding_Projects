import test from 'node:test';
import assert from 'node:assert/strict';
import { validateCell, buildRegistry, loadRegistry, referencedIds, RegistryError, BEHAVIOR_TYPES } from '../registry.js';
import { memFetch } from './helpers.js';

// A valid cell with every optional field left out; tests override parts of it.
function cell(overrides = {}){
  const base = { id: 'stone', name: 'Stone', image: { color: 'hsl(30, 10%, 50%)' }, function: { description: 'A rock.' } };
  return {
    ...base,
    ...overrides,
    image: { ...base.image, ...overrides.image },
    function: { ...base.function, ...overrides.function },
  };
}
const ROW = '................';
const pixels = (first = ROW) => [first, ...Array(15).fill(ROW)];

test('validateCell applies defaults to a minimal cell', () => {
  const { def, errors } = validateCell(cell(), 'stone');
  assert.equal(errors, undefined);
  assert.equal(def.id, 'stone');
  assert.equal(def.name, 'Stone');
  assert.equal(def.description, 'A rock.');
  assert.equal(def.pushable, true);
  assert.equal(def.flammable, true);
  assert.equal(def.rotatable, false);
  assert.equal(def.directional, false);
  assert.equal(def.blocksHeadOn, false);
  assert.equal(def.onEnter, 'block');
  assert.equal(def.pushGroup, 'solid');
  assert.deepEqual(def.behaviors, {});
  assert.deepEqual(def.image, { color: { h: 30, s: 10, l: 50 }, layers: [], effect: null, spinTurn: 1 });
});

test('validateCell returns deep-frozen definitions', () => {
  const { def } = validateCell(cell(), 'stone');
  assert.ok(Object.isFrozen(def));
  assert.ok(Object.isFrozen(def.image));
  assert.ok(Object.isFrozen(def.image.color));
  assert.ok(Object.isFrozen(def.behaviors));
});

test('pixels become one layer per palette entry, in palette order', () => {
  const { def, errors } = validateCell(cell({ image: { palette: { s: 'black', '#': 'white' }, pixels: pixels('#s..............') } }), 'stone');
  assert.equal(errors, undefined);
  assert.deepEqual(def.image.layers, [
    { color: 'black', cells: [[0, 1]] },
    { color: 'white', cells: [[0, 0]] },
  ]);
});

test('palette entries that no pixel uses are left out of the layers', () => {
  const { def } = validateCell(cell({ image: { palette: { '#': 'white', x: 'red' }, pixels: pixels('#...............') } }), 'stone');
  assert.deepEqual(def.image.layers, [{ color: 'white', cells: [[0, 0]] }]);
});

test('behavior parameters get their defaults', () => {
  const { def } = validateCell(cell({ function: { behaviors: [
    { type: 'move', direction: 'random' },
    { type: 'spread', target: 'empty', neighbors: 4 },
  ] } }), 'stone');
  assert.deepEqual(def.behaviors.move, { direction: 'random', pushes: 'solid' });
  assert.deepEqual(def.behaviors.spread, { target: 'empty', neighbors: 4, burnsOut: false });
});

test('spinTurn follows the rotate behavior', () => {
  const { def } = validateCell(cell({ function: { pushable: false, behaviors: [{ type: 'rotate', turn: -1 }] } }), 'stone');
  assert.equal(def.image.spinTurn, -1);
});

test('referencedIds lists every cell a definition depends on', () => {
  const { def } = validateCell(cell({ function: { behaviors: [
    { type: 'seek', target: 'dirt', becomes: 'plant', neighbors: 8 },
    { type: 'grow', becomes: 'flower', ticks: 2 },
  ] } }), 'stone');
  assert.deepEqual(referencedIds(def).sort(), ['dirt', 'flower', 'plant']);
});

const ERROR_CASES = [
  ['a non-object file', () => validateCell([], 'stone'), 'must contain a JSON object'],
  ['an unknown root key', () => validateCell(cell({ colour: 'red' }), 'stone'), 'cell: unknown key "colour"'],
  ['a badly formatted id', () => validateCell(cell({ id: 'Stone' }), 'Stone'), '"id" must be lowercase'],
  ['an id that differs from the manifest', () => validateCell(cell(), 'rock'), 'manifest entry (and file name) is "rock"'],
  ['a missing name', () => validateCell(cell({ name: '' }), 'stone'), '"name" must be a non-empty string'],
  ['a non-object image', () => validateCell({ ...cell(), image: 'red' }, 'stone'), '"image" must be an object'],
  ['a non-hsl color', () => validateCell(cell({ image: { color: '#ff0000' } }), 'stone'), 'image.color must look like'],
  ['an out-of-range hue', () => validateCell(cell({ image: { color: 'hsl(360, 10%, 10%)' } }), 'stone'), 'image.color must look like'],
  ['an unknown image key', () => validateCell(cell({ image: { glow: true } }), 'stone'), 'image: unknown key "glow"'],
  ['a short pixel grid', () => validateCell(cell({ image: { palette: { '#': 'white' }, pixels: [ROW] } }), 'stone'), 'image.pixels must be a list of 16 strings'],
  ['a pixel row of the wrong length', () => validateCell(cell({ image: { palette: { '#': 'white' }, pixels: pixels('#') } }), 'stone'), 'image.pixels must be a list of 16 strings'],
  ['a pixel character missing from the palette', () => validateCell(cell({ image: { palette: { '#': 'white' }, pixels: pixels('x...............') } }), 'stone'), 'uses "x" but image.palette has no color for it'],
  ['pixels without any palette', () => validateCell(cell({ image: { pixels: pixels('#...............') } }), 'stone'), 'uses "#" but image.palette has no color for it'],
  ['a "." palette key', () => validateCell(cell({ image: { palette: { '.': 'white' } } }), 'stone'), 'must be a single character other than "."'],
  ['a multi-character palette key', () => validateCell(cell({ image: { palette: { ab: 'white' } } }), 'stone'), 'key "ab" must be a single character'],
  ['an empty palette color', () => validateCell(cell({ image: { palette: { '#': '' } } }), 'stone'), 'the color for "#" must be a non-empty string'],
  ['an unknown effect', () => validateCell(cell({ image: { effect: 'glow' } }), 'stone'), 'image.effect must be one of: flicker, spin'],
  ['a non-object function', () => validateCell({ ...cell(), function: 'push' }, 'stone'), '"function" must be an object'],
  ['a missing description', () => validateCell(cell({ function: { description: ' ' } }), 'stone'), 'function.description must be a non-empty string'],
  ['a misspelled flag', () => validateCell(cell({ function: { flamable: false } }), 'stone'), 'function: unknown key "flamable"'],
  ['a non-boolean flag', () => validateCell(cell({ function: { pushable: 'no' } }), 'stone'), 'function.pushable must be true or false'],
  ['an unknown onEnter', () => validateCell(cell({ function: { pushable: false, onEnter: 'eat' } }), 'stone'), 'function.onEnter must be one of: block, destroy, explode'],
  ['onEnter on a pushable cell', () => validateCell(cell({ function: { onEnter: 'destroy' } }), 'stone'), 'function.onEnter "destroy" needs "pushable": false'],
  ['an empty pushGroup', () => validateCell(cell({ function: { pushGroup: '' } }), 'stone'), 'function.pushGroup must be a non-empty string'],
  ['behaviors that are not a list', () => validateCell(cell({ function: { behaviors: { type: 'move' } } }), 'stone'), 'function.behaviors must be a list'],
  ['a behavior that is not an object', () => validateCell(cell({ function: { behaviors: ['move'] } }), 'stone'), 'function.behaviors[0] must be an object'],
  ['an unknown behavior type', () => validateCell(cell({ function: { behaviors: [{ type: 'teleport' }] } }), 'stone'), 'function.behaviors[0].type must be one of'],
  ['the same behavior twice', () => validateCell(cell({ function: { behaviors: [{ type: 'grow', becomes: 'a', ticks: 1 }, { type: 'grow', becomes: 'b', ticks: 1 }] } }), 'stone'), '"grow" is listed more than once'],
  ['a missing behavior parameter', () => validateCell(cell({ function: { behaviors: [{ type: 'spread', neighbors: 4 }] } }), 'stone'), '"target" is required'],
  ['a bad behavior parameter', () => validateCell(cell({ function: { behaviors: [{ type: 'spread', target: 'empty', neighbors: 6 }] } }), 'stone'), '"neighbors" must be 4 or 8'],
  ['an unknown behavior parameter', () => validateCell(cell({ function: { behaviors: [{ type: 'move', direction: 'random', speed: 2 }] } }), 'stone'), 'unknown key "speed"'],
  ['a bad cell reference', () => validateCell(cell({ function: { behaviors: [{ type: 'grow', becomes: 'Big Tree', ticks: 3 }] } }), 'stone'), '"becomes" must be a cell id'],
  ['a facing move without directional', () => validateCell(cell({ function: { behaviors: [{ type: 'move', direction: 'facing' }] } }), 'stone'), 'function.directional must be true for: move with "direction": "facing"'],
  ['a duplicate behavior without directional', () => validateCell(cell({ function: { behaviors: [{ type: 'duplicate' }] } }), 'stone'), 'function.directional must be true for: duplicate'],
  ['a projectile without directional', () => validateCell(cell({ function: { behaviors: [{ type: 'projectile', becomes: 'fire' }] } }), 'stone'), 'function.directional must be true for: projectile'],
  ['blocksHeadOn without directional', () => validateCell(cell({ function: { blocksHeadOn: true } }), 'stone'), 'function.directional must be true for: blocksHeadOn'],
];

for (const [label, runCase, expected] of ERROR_CASES){
  test(`validateCell rejects ${label}`, () => {
    const { def, errors } = runCase();
    assert.equal(def, undefined);
    assert.ok(errors.some(e => e.includes(expected)), `expected an error containing:\n  ${expected}\ngot:\n  ${errors.join('\n  ')}`);
  });
}

test('in a browser, palette colors must be colors the browser understands', () => {
  globalThis.CSS = { supports: (property, value) => property === 'color' && value !== 'bogus' };
  try {
    const bad = validateCell(cell({ image: { palette: { '#': 'bogus' }, pixels: pixels('#...............') } }), 'stone');
    assert.ok(bad.errors.some(e => e.includes('"bogus" (for "#") is not a CSS color')), String(bad.errors));
    const good = validateCell(cell({ image: { palette: { '#': 'white' }, pixels: pixels('#...............') } }), 'stone');
    assert.equal(good.errors, undefined);
  } finally {
    delete globalThis.CSS;
  }
});

test('buildRegistry drops cells whose references did not load, cascading', () => {
  const fire = cell({ id: 'fire', function: { description: '' } }); // invalid
  const fireball = cell({ id: 'fireball', function: { directional: true, behaviors: [{ type: 'projectile', becomes: 'fire' }] } });
  const launcher = cell({ id: 'launcher', function: { behaviors: [{ type: 'convert', into: 'fireball', neighbors: 4 }] } });
  const { registry, order, problems } = buildRegistry([
    { id: 'fire', raw: fire },
    { id: 'fireball', raw: fireball },
    { id: 'launcher', raw: launcher },
    { id: 'stone', raw: cell() },
  ]);
  assert.deepEqual(order, ['stone']);
  assert.equal(registry.has('stone'), true);
  assert.deepEqual(problems.map(p => p.id), ['fire', 'fireball', 'launcher']);
  assert.match(problems[0].message, /function\.description/);
  assert.equal(problems[1].file, 'fireball.json');
  assert.equal(problems[1].message, 'needs "fire", which didn\'t load');
  assert.equal(problems[2].message, 'needs "fireball", which didn\'t load');
});

test('buildRegistry reports duplicate entries once and keeps the first', () => {
  const { order, problems } = buildRegistry([{ id: 'stone', raw: cell() }, { id: 'stone', raw: cell() }]);
  assert.deepEqual(order, ['stone']);
  assert.equal(problems.length, 1);
  assert.match(problems[0].message, /listed more than once/);
});

test('buildRegistry passes load errors through as problems', () => {
  const { order, problems } = buildRegistry([{ id: 'stone', error: 'not valid JSON (oops)' }, { id: 'rock', raw: cell({ id: 'rock' }) }]);
  assert.deepEqual(order, ['rock']);
  assert.deepEqual(problems, [{ id: 'stone', file: 'stone.json', message: 'not valid JSON (oops)' }]);
});

const files = (extra = {}) => ({
  'cells/manifest.json': JSON.stringify({ cells: ['stone', 'rock'] }),
  'cells/stone.json': JSON.stringify(cell()),
  'cells/rock.json': JSON.stringify(cell({ id: 'rock', name: 'Rock' })),
  ...extra,
});

test('loadRegistry loads every listed cell, in manifest order, bypassing the HTTP cache', async () => {
  const calls = [];
  const { registry, order, problems } = await loadRegistry('cells/', { fetch: memFetch(files(), calls) });
  assert.deepEqual(order, ['stone', 'rock']);
  assert.equal(registry.get('rock').name, 'Rock');
  assert.deepEqual(problems, []);
  assert.deepEqual(calls.map(c => c.url).sort(), ['cells/manifest.json', 'cells/rock.json', 'cells/stone.json']);
  assert.ok(calls.every(c => c.options && c.options.cache === 'no-store'));
});

test('loadRegistry accepts a base URL without a trailing slash', async () => {
  const { order } = await loadRegistry('cells', { fetch: memFetch(files()) });
  assert.deepEqual(order, ['stone', 'rock']);
});

test('loadRegistry skips a file that is not valid JSON and loads the rest', async () => {
  const { order, problems } = await loadRegistry('cells/', { fetch: memFetch(files({ 'cells/rock.json': '{ nope' })) });
  assert.deepEqual(order, ['stone']);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].file, 'rock.json');
  assert.match(problems[0].message, /^not valid JSON/);
});

test('loadRegistry reports a listed file that is missing', async () => {
  const f = files();
  delete f['cells/rock.json'];
  const { order, problems } = await loadRegistry('cells/', { fetch: memFetch(f) });
  assert.deepEqual(order, ['stone']);
  assert.match(problems[0].message, /couldn't load cells\/rock\.json \(HTTP 404\)/);
});

test('loadRegistry reports duplicate manifest entries', async () => {
  const { order, problems } = await loadRegistry('cells/', { fetch: memFetch(files({ 'cells/manifest.json': JSON.stringify({ cells: ['stone', 'stone'] }) })) });
  assert.deepEqual(order, ['stone']);
  assert.match(problems[0].message, /listed more than once/);
});

test('loadRegistry fails clearly when the manifest is missing', async () => {
  await assert.rejects(
    loadRegistry('cells/', { fetch: memFetch({}) }),
    (err) => err instanceof RegistryError && /Couldn't load cells\/manifest\.json: HTTP 404/.test(err.message),
  );
});

test('loadRegistry fails clearly when the manifest has the wrong shape', async () => {
  for (const manifest of ['[]', '{}', '{"cells": []}', '{"cells": ["Bad Id"]}', '{"cells": ["stone"], "extra": 1}', '{ nope']){
    await assert.rejects(loadRegistry('cells/', { fetch: memFetch(files({ 'cells/manifest.json': manifest })) }), RegistryError, manifest);
  }
});

test('loadRegistry fails clearly when no cell is valid', async () => {
  await assert.rejects(
    loadRegistry('cells/', { fetch: memFetch(files({ 'cells/stone.json': '{}', 'cells/rock.json': '{}' })) }),
    (err) => err instanceof RegistryError && /No cells could be loaded/.test(err.message),
  );
});

test('BEHAVIOR_TYPES lists the engine phases in order', () => {
  assert.deepEqual(BEHAVIOR_TYPES, ['duplicate', 'spread', 'convert', 'projectile', 'seek', 'grow', 'move', 'rotate']);
});
