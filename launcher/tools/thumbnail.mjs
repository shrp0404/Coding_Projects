// Saves a 640x400 screenshot of a game page, for the game's card on the start page.
//
// Usage, with a local web server running in the Coding_Projects folder (python3 -m http.server):
//   node launcher/tools/thumbnail.mjs <page-url> <output.png> [--click <button text>]... [--wait <ms>]
// Example:
//   node launcher/tools/thumbnail.mjs "http://localhost:8000/Conway's%20Multiverse/" \
//     "Conway's Multiverse/thumbnail.png" --click Randomize --click Play --wait 1500
//
// --click presses the first button or link whose text contains the given text (ignoring case), in order.
// --wait is how long to let the page run before the shot, in milliseconds (default 1000).
// It drives a headless Google Chrome over the DevTools protocol using only Node built-ins (Node 22 or newer).
// Set CHROME to the browser's executable if it isn't in the default macOS location.
import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const USAGE = 'usage: node launcher/tools/thumbnail.mjs <page-url> <output.png> [--click <button text>]... [--wait <ms>]';
const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WIDTH = 1280, HEIGHT = 800, SCALE = 0.5; // the page is laid out at 1280x800 and saved at half size
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

function parseArgs(argv){
  const [url, out, ...rest] = argv;
  if (!url || !out || url.startsWith('--') || out.startsWith('--')) throw new Error(USAGE);
  const clicks = [];
  let wait = 1000;
  for (let i = 0; i < rest.length; i += 2){
    const [flag, value] = [rest[i], rest[i + 1]];
    if (flag === '--click' && value) clicks.push(value);
    else if (flag === '--wait' && /^\d+$/.test(value ?? '')) wait = Number(value);
    else throw new Error(USAGE);
  }
  return { url, out, clicks, wait };
}

// With --remote-debugging-port=0, Chrome picks a free port and writes it to DevToolsActivePort.
async function waitForDevTools(chrome, profileDir){
  let failure = null;
  chrome.once('error', (err) => { failure = err; });
  for (let i = 0; i < 100 && !failure; i++){
    try {
      const [port] = (await readFile(path.join(profileDir, 'DevToolsActivePort'), 'utf8')).split('\n');
      if (port) return Number(port);
    } catch {
      // not written yet
    }
    await sleep(100);
  }
  throw new Error(`couldn't start Chrome at ${CHROME}${failure ? ` (${failure.message})` : ''}; set CHROME to its path`);
}

// A minimal DevTools protocol client: send(method, params) resolves with the result.
function connect(wsUrl){
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let nextId = 0;
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    const call = msg.id && pending.get(msg.id);
    if (!call) return;
    pending.delete(msg.id);
    if (msg.error) call.reject(new Error(`${call.method}: ${msg.error.message}`));
    else call.resolve(msg.result);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { method, resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return new Promise((resolve, reject) => {
    ws.onopen = () => resolve({ send, close: () => ws.close() });
    ws.onerror = () => reject(new Error('couldn\'t connect to Chrome'));
  });
}

// Page script: the HTTP status of the page itself (0 if there was no HTTP response).
const PAGE_STATUS = "performance.getEntriesByType('navigation')[0]?.responseStatus ?? 0";

// Page script: clicks the first button or link whose text contains `text`, ignoring case.
function clickScript(text){
  return `(() => {
    const want = ${JSON.stringify(text.toLowerCase())};
    const target = [...document.querySelectorAll('button, a, [role="button"]')]
      .find(el => el.textContent.trim().toLowerCase().includes(want));
    if (!target) return false;
    target.click();
    return true;
  })()`;
}

async function main(){
  const { url, out, clicks, wait } = parseArgs(process.argv.slice(2));
  const profileDir = await mkdtemp(path.join(tmpdir(), 'thumbnail-chrome-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--hide-scrollbars', '--no-first-run', '--no-default-browser-check',
    '--remote-debugging-port=0', `--user-data-dir=${profileDir}`, 'about:blank',
  ], { stdio: 'ignore' });
  try {
    const port = await waitForDevTools(chrome, profileDir);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find(t => t.type === 'page');
    if (!page) throw new Error('Chrome has no page to drive');
    const cdp = await connect(page.webSocketDebuggerUrl);
    try {
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: WIDTH, height: HEIGHT, deviceScaleFactor: SCALE, mobile: false });
      // A page that didn't load must not become a card picture: fail on network errors and HTTP errors.
      const { errorText } = await cdp.send('Page.navigate', { url });
      if (errorText) throw new Error(`couldn't load ${url}: ${errorText}`);
      await sleep(1500); // let the page load and draw
      const { result: status } = await cdp.send('Runtime.evaluate', { expression: PAGE_STATUS, returnByValue: true });
      if (status.value >= 400) throw new Error(`couldn't load ${url}: HTTP ${status.value}`);
      for (const text of clicks){
        const { result } = await cdp.send('Runtime.evaluate', { expression: clickScript(text), returnByValue: true });
        if (result.value !== true) throw new Error(`no button or link with the text "${text}" on ${url}`);
        await sleep(100);
      }
      await sleep(wait);
      const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
      await writeFile(out, Buffer.from(shot.data, 'base64'));
    } finally {
      cdp.close();
    }
    console.log(`saved ${out}`);
  } finally {
    chrome.kill();
    await sleep(300); // give Chrome a moment to let go of its profile folder
    await rm(profileDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
