import test from 'node:test';
import assert from 'node:assert/strict';
import { access, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CatalogError, NO_DESCRIPTION, gameUrl, isFolderName, isImagePath, loadCatalog, validateGamesList, validateInfo,
} from '../catalog.js';

// fetch() stand-in backed by { url: body }; every call is recorded in `calls`.
function memFetch(files, calls = []){
  return async (url, options) => {
    calls.push({ url, options });
    if (!Object.hasOwn(files, url)) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => files[url] };
  };
}

// --- games.json ---

test('validateGamesList returns the folders in order', () => {
  assert.deepEqual(validateGamesList({ games: ['Sell Machine', "Conway's Multiverse"] }), ['Sell Machine', "Conway's Multiverse"]);
});

const BAD_GAME_LISTS = [
  ['a list instead of an object', ['Sell Machine'], 'it must be a JSON object'],
  ['a missing "games" key', {}, '"games" must be a non-empty list of folder names'],
  ['an empty list', { games: [] }, '"games" must be a non-empty list of folder names'],
  ['a non-string entry', { games: [42] }, '42 is not a plain folder name'],
  ['a nested path', { games: ['Games/Sell Machine'] }, '"Games/Sell Machine" is not a plain folder name'],
  ['a hidden folder', { games: ['.git'] }, '".git" is not a plain folder name'],
  ['the parent folder', { games: ['..'] }, '".." is not a plain folder name'],
  ['a duplicate', { games: ['Sell Machine', 'Sell Machine'] }, '"Sell Machine" is listed more than once'],
  ['an unknown key', { games: ['Sell Machine'], title: 'My games' }, 'unknown key "title"'],
];
for (const [label, raw, expected] of BAD_GAME_LISTS){
  test(`validateGamesList rejects ${label}`, () => {
    assert.throws(() => validateGamesList(raw), (err) => {
      assert.ok(err instanceof CatalogError, `expected a CatalogError, got ${err}`);
      assert.ok(err.message.startsWith('games.json is invalid: '), err.message);
      assert.ok(err.message.includes(expected), err.message);
      return true;
    });
  });
}

test('isFolderName accepts plain folder names only', () => {
  for (const name of ['Sell Machine', "Conway's Multiverse", 'game-2']) assert.equal(isFolderName(name), true, name);
  for (const name of ['', ' Sell Machine', 'a/b', 'a\\b', '.idea', '..', 7, null]) assert.equal(isFolderName(name), false, String(name));
});

// --- info.json ---

test('validateInfo accepts a complete entry and trims the text', () => {
  assert.deepEqual(
    validateInfo({ name: ' Sell Machine ', description: ' Build machines. ', thumbnail: 'img/shot.png' }, 'Sell Machine'),
    { name: 'Sell Machine', description: 'Build machines.', thumbnail: 'img/shot.png', problems: [] },
  );
});

test('validateInfo accepts an entry without a thumbnail', () => {
  assert.deepEqual(validateInfo({ name: 'Life', description: 'Cells.' }, 'Life Folder'), { name: 'Life', description: 'Cells.', thumbnail: null, problems: [] });
});

test('validateInfo falls back field by field and lists every problem', () => {
  assert.deepEqual(validateInfo({ name: '  ', description: 'Still used.', thumbnail: '../secret.png', colour: 'red' }, 'My Game'), {
    name: 'My Game',
    description: 'Still used.',
    thumbnail: null,
    problems: [
      'unknown key "colour"',
      '"name" must be a non-empty string',
      '"thumbnail" must be an image file in the game folder, like "thumbnail.png"',
    ],
  });
  assert.deepEqual(validateInfo({ name: 'Still used', descripton: 'A typo.' }, 'My Game'), {
    name: 'Still used',
    description: NO_DESCRIPTION,
    thumbnail: null,
    problems: ['unknown key "descripton"', '"description" must be a non-empty string'],
  });
});

test('validateInfo falls back completely when the file is not a JSON object', () => {
  for (const raw of [null, [], 'Sell Machine', 3]){
    assert.deepEqual(validateInfo(raw, 'My Game'), {
      name: 'My Game',
      description: NO_DESCRIPTION,
      thumbnail: null,
      problems: ['must be a JSON object with "name" and "description"'],
    });
  }
});

test('isImagePath accepts image files inside the game folder only', () => {
  for (const p of ['thumbnail.png', 'img/shot.JPG', 'shots/big one.webp', 'a.jpeg', 'b.gif']) assert.equal(isImagePath(p), true, p);
  const bad = ['', ' thumbnail.png', '../thumbnail.png', 'img/../../x.png', '/thumbnail.png', './thumbnail.png', 'img//x.png',
    'img\\x.png', 'https://example.com/x.png', 'javascript:alert(1).png', 'shot.svg', 'shot.png.txt', 42, null];
  for (const p of bad) assert.equal(isImagePath(p), false, String(p));
});

// --- URLs ---

test('gameUrl encodes folder names and file paths', () => {
  assert.equal(gameUrl("Conway's Multiverse"), "Conway's%20Multiverse/");
  assert.equal(gameUrl('Sell Machine', 'info.json'), 'Sell%20Machine/info.json');
  assert.equal(gameUrl('Sell Machine', 'shots/big #1.png'), 'Sell%20Machine/shots/big%20%231.png');
});

// --- loadCatalog ---

const info = (name, extra = {}) => JSON.stringify({ name, description: `About ${name}.`, ...extra });

test('loadCatalog returns every game in games.json order', async () => {
  const calls = [];
  const fetch = memFetch({
    'games.json': JSON.stringify({ games: ['Second Game', 'First Game'] }),
    'Second%20Game/info.json': info('Second', { thumbnail: 'thumbnail.png' }),
    'First%20Game/info.json': info('First'),
  }, calls);
  assert.deepEqual(await loadCatalog({ fetch }), {
    games: [
      { folder: 'Second Game', url: 'Second%20Game/', name: 'Second', description: 'About Second.', thumbnailUrl: 'Second%20Game/thumbnail.png', problems: [] },
      { folder: 'First Game', url: 'First%20Game/', name: 'First', description: 'About First.', thumbnailUrl: null, problems: [] },
    ],
  });
  assert.deepEqual(calls.map(c => c.url).sort(), ['First%20Game/info.json', 'Second%20Game/info.json', 'games.json']);
  assert.ok(calls.every(c => c.options && c.options.cache === 'no-cache'), 'every request should revalidate');
});

test('loadCatalog keeps games whose info.json is missing, broken or partly invalid', async () => {
  const fetch = memFetch({
    'games.json': JSON.stringify({ games: ['Missing', 'Broken', 'Partly'] }),
    'Broken/info.json': '{ "name": ',
    'Partly/info.json': info('Partly Valid', { thumbnail: 'virus.exe' }),
  });
  const { games } = await loadCatalog({ fetch });
  assert.deepEqual(games.map(g => [g.folder, g.name, g.description, g.thumbnailUrl]), [
    ['Missing', 'Missing', NO_DESCRIPTION, null],
    ['Broken', 'Broken', NO_DESCRIPTION, null],
    ['Partly', 'Partly Valid', 'About Partly Valid.', null],
  ]);
  assert.deepEqual(games[0].problems, ["couldn't be loaded: HTTP 404"]);
  assert.equal(games[1].problems.length, 1);
  assert.match(games[1].problems[0], /^couldn't be loaded: not valid JSON \(/);
  assert.deepEqual(games[2].problems, ['"thumbnail" must be an image file in the game folder, like "thumbnail.png"']);
});

test('loadCatalog keeps a game whose info.json request fails outright', async () => {
  const lists = memFetch({ 'games.json': JSON.stringify({ games: ['Offline'] }) });
  const fetch = async (url, options) => {
    if (url === 'games.json') return lists(url, options);
    throw new TypeError('Failed to fetch');
  };
  const { games } = await loadCatalog({ fetch });
  assert.deepEqual(games[0].problems, ["couldn't be loaded: Failed to fetch"]);
});

test('loadCatalog throws a CatalogError when games.json is missing, broken or invalid', async () => {
  const cases = [
    [{}, "Couldn't load games.json: HTTP 404"],
    [{ 'games.json': '{ "games": ' }, "Couldn't load games.json: not valid JSON ("],
    [{ 'games.json': JSON.stringify({ games: [] }) }, 'games.json is invalid: "games" must be a non-empty list of folder names'],
  ];
  for (const [files, expected] of cases){
    await assert.rejects(loadCatalog({ fetch: memFetch(files) }), (err) => {
      assert.ok(err instanceof CatalogError, `expected a CatalogError, got ${err}`);
      assert.ok(err.message.startsWith(expected), err.message);
      return true;
    });
  }
});

test('loadCatalog throws a CatalogError when games.json cannot be requested at all', async () => {
  const fetch = async () => { throw new TypeError('Failed to fetch'); };
  await assert.rejects(loadCatalog({ fetch }), (err) => {
    assert.ok(err instanceof CatalogError, `expected a CatalogError, got ${err}`);
    assert.equal(err.message, "Couldn't load games.json: Failed to fetch");
    return true;
  });
});

// --- The real files in this repo ---

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const readRepoJson = async (...parts) => JSON.parse(await readFile(path.join(REPO_ROOT, ...parts), 'utf8'));
const repoHas = (...parts) => access(path.join(REPO_ROOT, ...parts)).then(() => true, () => false);

test('games.json lists game folders that each have an index.html and a valid info.json', async () => {
  for (const folder of validateGamesList(await readRepoJson('games.json'))){
    assert.ok(await repoHas(folder, 'index.html'), `${folder}/index.html is missing`);
    const { thumbnail, problems } = validateInfo(await readRepoJson(folder, 'info.json'), folder);
    assert.deepEqual(problems, [], `${folder}/info.json has problems`);
    if (thumbnail) assert.ok(await repoHas(folder, thumbnail), `${folder}/${thumbnail} is missing`);
  }
});

test('every top-level folder with an index.html is listed in games.json', async () => {
  const listed = new Set(validateGamesList(await readRepoJson('games.json')));
  for (const entry of await readdir(REPO_ROOT, { withFileTypes: true })){
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    if (await repoHas(entry.name, 'index.html')){
      assert.ok(listed.has(entry.name), `"${entry.name}" has an index.html but isn't listed in games.json`);
    }
  }
});
