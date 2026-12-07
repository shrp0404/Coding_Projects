import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLauncherServer } from '../server.mjs';

// Builds:  <base>/secret.txt            (outside the served folder)
//          <base>/site/.git/config
//          <base>/site/My Game/{index.html,thumbnail.png,info.json}
async function startSite(t) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'launcher-server-'));
  const site = path.join(base, 'site');
  await mkdir(path.join(site, '.git'), { recursive: true });
  await mkdir(path.join(site, 'My Game'), { recursive: true });
  await writeFile(path.join(base, 'secret.txt'), 'TOP SECRET');
  await writeFile(path.join(site, '.git', 'config'), 'git stuff');
  await writeFile(path.join(site, 'My Game', 'index.html'), '<h1>game</h1>');
  await writeFile(path.join(site, 'My Game', 'thumbnail.png'), 'png');
  await writeFile(
    path.join(site, 'My Game', 'info.json'),
    JSON.stringify({ name: 'My Game', description: 'Fun.', image: 'thumbnail.png' }),
  );

  const server = createLauncherServer(site);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    server.close();
    server.closeAllConnections();
    await rm(base, { recursive: true, force: true });
  });
  return server.address().port;
}

// http.request sends the path exactly as written (fetch would tidy "/../" away first).
function request(port, urlPath, method = 'GET') {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, path: urlPath, method }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.end();
  });
}

test('/launcher/games.json is scanned live', async (t) => {
  const port = await startSite(t);
  const res = await request(port, '/launcher/games.json');
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type'], /application\/json/);
  const data = JSON.parse(res.body);
  assert.deepEqual(data.problems, []);
  assert.equal(data.games.length, 1);
  assert.equal(data.games[0].name, 'My Game');
});

test('serves files from folders with spaces in their names', async (t) => {
  const port = await startSite(t);
  const res = await request(port, '/My%20Game/index.html');
  assert.equal(res.status, 200);
  assert.equal(res.body, '<h1>game</h1>');
  assert.match(res.headers['content-type'], /text\/html/);
  assert.equal((await request(port, '/My%20Game/thumbnail.png')).headers['content-type'], 'image/png');
});

test('a folder URL redirects to a trailing slash, then serves its index.html', async (t) => {
  const port = await startSite(t);
  const redirect = await request(port, '/My%20Game');
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.location, '/My%20Game/');
  const page = await request(port, '/My%20Game/');
  assert.equal(page.status, 200);
  assert.equal(page.body, '<h1>game</h1>');
});

test('/ redirects to the launcher', async (t) => {
  const port = await startSite(t);
  const res = await request(port, '/');
  assert.equal(res.status, 302);
  assert.equal(res.headers.location, '/launcher/');
});

test('missing files are 404', async (t) => {
  const port = await startSite(t);
  assert.equal((await request(port, '/nope.html')).status, 404);
  assert.equal((await request(port, '/My%20Game/nope.png')).status, 404);
});

test('dot-folders such as .git are not served', async (t) => {
  const port = await startSite(t);
  const res = await request(port, '/.git/config');
  assert.equal(res.status, 404);
  assert.ok(!res.body.includes('git stuff'));
});

test('paths that climb out of the folder are refused', async (t) => {
  const port = await startSite(t);
  for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/My%20Game/../../secret.txt', '/..%2fsecret.txt', '/My%20Game/..%5c..%5csecret.txt']) {
    const res = await request(port, p);
    assert.notEqual(res.status, 200, p);
    assert.ok(!res.body.includes('TOP SECRET'), p);
  }
});

test('only GET and HEAD are allowed', async (t) => {
  const port = await startSite(t);
  assert.equal((await request(port, '/My%20Game/index.html', 'POST')).status, 405);
  const head = await request(port, '/My%20Game/index.html', 'HEAD');
  assert.equal(head.status, 200);
  assert.equal(head.body, '');
});
