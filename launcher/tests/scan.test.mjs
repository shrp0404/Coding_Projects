import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanGames, serialize, REPO_ROOT, GAMES_FILE } from '../scan.mjs';

async function tempRoot(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'launcher-scan-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

// Makes root/<folder>/ with the given info (an object, or raw text) and files.
async function makeGame(root, folder, info, files = ['index.html', 'thumbnail.png']) {
  const dir = path.join(root, folder);
  await mkdir(dir, { recursive: true });
  for (const file of files) {
    await mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await writeFile(path.join(dir, file), 'x');
  }
  if (info !== undefined) {
    await writeFile(path.join(dir, 'info.json'), typeof info === 'string' ? info : JSON.stringify(info));
  }
  return dir;
}

const good = { name: 'Good', description: 'A good game.', image: 'thumbnail.png' };

test('a valid game is listed, and entry defaults to index.html', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Good Game', good);
  const { games, problems } = await scanGames(root);
  assert.deepEqual(problems, []);
  assert.deepEqual(games, [
    { folder: 'Good Game', name: 'Good', description: 'A good game.', image: 'thumbnail.png', entry: 'index.html' },
  ]);
});

test('a custom entry and an image in a sub-folder work', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'g', { ...good, image: 'img/pic.webp', entry: 'play/start.html' }, ['img/pic.webp', 'play/start.html']);
  const { games, problems } = await scanGames(root);
  assert.deepEqual(problems, []);
  assert.equal(games[0].entry, 'play/start.html');
  assert.equal(games[0].image, 'img/pic.webp');
});

test('games are sorted by name, ignoring case', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'a-folder', { ...good, name: 'zebra' });
  await makeGame(root, 'b-folder', { ...good, name: 'Apple' });
  await makeGame(root, 'c-folder', { ...good, name: 'mango' });
  const { games } = await scanGames(root);
  assert.deepEqual(games.map((g) => g.name), ['Apple', 'mango', 'zebra']);
});

test('an empty info.json lists everything that is missing', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Empty', {});
  const { games, problems } = await scanGames(root);
  assert.equal(games.length, 0);
  assert.equal(problems.length, 1);
  assert.equal(problems[0].folder, 'Empty');
  for (const key of ['name', 'description', 'image']) {
    assert.match(problems[0].message, new RegExp(`"${key}" is missing`));
  }
});

test('unknown keys are errors', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Typo', { ...good, descripton: 'oops' });
  const { problems } = await scanGames(root);
  assert.match(problems[0].message, /unknown key "descripton"/);
});

test('blank or non-text values are errors', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Blank', { ...good, name: '   ', description: 5 });
  const { problems } = await scanGames(root);
  assert.match(problems[0].message, /"name" must be non-empty text/);
  assert.match(problems[0].message, /"description" must be non-empty text/);
});

test('a missing image or entry file is an error', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'NoImage', good, ['index.html']);
  await makeGame(root, 'NoEntry', { ...good, entry: 'play.html' }, ['thumbnail.png']);
  const { problems } = await scanGames(root);
  const byFolder = Object.fromEntries(problems.map((p) => [p.folder, p.message]));
  assert.match(byFolder.NoImage, /image file "thumbnail.png" doesn't exist/);
  assert.match(byFolder.NoEntry, /entry file "play.html" doesn't exist/);
});

test('image must have a picture extension', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Odd', { ...good, image: 'index.html' });
  const { problems } = await scanGames(root);
  assert.match(problems[0].message, /"image" must be one of/);
});

test('paths that leave the game folder are rejected', async (t) => {
  const root = await tempRoot(t);
  const bad = ['../secret.png', '/etc/passwd.png', 'https://example.com/a.png', 'a\\b.png', './a.png', 'a//b.png'];
  for (const [i, image] of bad.entries()) {
    await makeGame(root, `bad${i}`, { ...good, image });
  }
  await makeGame(root, 'badEntry', { ...good, entry: '../other/index.html' });
  const { games, problems } = await scanGames(root);
  assert.equal(games.length, 0);
  assert.equal(problems.length, bad.length + 1);
});

test('broken JSON is reported and the other games still load', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Broken', '{ "name": ');
  await makeGame(root, 'Fine', good);
  const { games, problems } = await scanGames(root);
  assert.deepEqual(games.map((g) => g.folder), ['Fine']);
  assert.match(problems[0].message, /isn't valid JSON/);
});

test('info.json must hold an object', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'List', '[1, 2]');
  const { problems } = await scanGames(root);
  assert.match(problems[0].message, /must contain a JSON object/);
});

test('a leading byte-order mark is accepted', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'Bom', '\uFEFF' + JSON.stringify(good));
  const { games, problems } = await scanGames(root);
  assert.deepEqual(problems, []);
  assert.equal(games.length, 1);
});

test('folders without an info.json are skipped; dot-folders and launcher/ are ignored', async (t) => {
  const root = await tempRoot(t);
  await makeGame(root, 'NotAGame', undefined, ['index.html']);
  await makeGame(root, '.git', good);
  await makeGame(root, 'launcher', good);
  await makeGame(root, 'node_modules', good);
  await writeFile(path.join(root, 'README.md'), 'hi');
  const { games, problems, skipped } = await scanGames(root);
  assert.deepEqual(games, []);
  assert.deepEqual(problems, []);
  assert.deepEqual(skipped, ['NotAGame']);
});

// The checks below run against the real repo.

test('every game in the repo has a valid info.json', async () => {
  const { games, problems } = await scanGames(REPO_ROOT);
  assert.deepEqual(problems, []);
  assert.ok(games.length > 0, 'expected at least one game');
});

test('launcher/games.json is up to date (run "node launcher/scan.mjs" if this fails)', async () => {
  const fresh = serialize(await scanGames(REPO_ROOT));
  const committed = await readFile(GAMES_FILE, 'utf8');
  assert.equal(committed, fresh);
});
