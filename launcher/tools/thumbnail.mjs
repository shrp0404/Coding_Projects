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
const CALL_TIMEOUT_MS = 30000; // how long to wait for Chrome to answer one request
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const timedOut = (what) => new Error(`${what} timed out after ${CALL_TIMEOUT_MS / 1000} s`);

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

// Stops Chrome and waits until it has exited. A Chrome that doesn't stop when asked (because it's frozen, say) is
// killed after 2 seconds.
async function stopChrome(chrome){
  if (chrome.exitCode !== null || chrome.signalCode !== null) return; // it has already exited, or never started
  const exited = new Promise(resolve => chrome.once('exit', resolve));
  chrome.kill();
  const forceKill = setTimeout(() => chrome.kill('SIGKILL'), 2000);
  await exited;
  clearTimeout(forceKill);
}

// Deletes Chrome's temporary profile folder. A Chrome helper process may still be writing to it for a moment, so a
// failed delete is tried again a few times. (rm()'s own maxRetries retries at every folder level, so a file that
// can't be deleted would take minutes to report.)
async function removeProfile(dir){
  for (let attempt = 1; ; attempt++){
    try {
      await rm(dir, { recursive: true, force: true });
      return;
    } catch (err) {
      if (attempt === 4) throw err;
      await sleep(attempt * 100);
    }
  }
}

// A minimal DevTools protocol client: send(method, params) resolves with the result. Connecting and each call fail
// instead of waiting forever if Chrome closes the connection (when it crashes, say) or doesn't answer in time.
function connect(wsUrl){
  const ws = new WebSocket(wsUrl);
  const pending = new Map();
  let nextId = 0;
  const closedError = () => new Error('Chrome closed the connection; did it crash?');
  // Takes a call off the pending list and stops its timer. Returns undefined if the call has already finished.
  const finish = (id) => {
    const call = pending.get(id);
    pending.delete(id);
    if (call) clearTimeout(call.timer);
    return call;
  };
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    const call = msg.id && finish(msg.id);
    if (!call) return;
    if (msg.error) call.reject(new Error(`${call.method}: ${msg.error.message}`));
    else call.resolve(msg.result);
  };
  ws.onclose = () => {
    for (const id of [...pending.keys()]) finish(id).reject(closedError());
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (ws.readyState !== WebSocket.OPEN){
      reject(closedError());
      return;
    }
    const id = ++nextId;
    const timer = setTimeout(() => {
      finish(id);
      reject(timedOut(method));
    }, CALL_TIMEOUT_MS);
    pending.set(id, { method, resolve, reject, timer });
    ws.send(JSON.stringify({ id, method, params }));
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(timedOut('connecting to Chrome')); // before close(), which fires onerror with a vaguer message
      ws.close();
    }, CALL_TIMEOUT_MS);
    ws.onopen = () => {
      clearTimeout(timer);
      resolve({ send, close: () => ws.close() });
    };
    ws.onerror = () => {
      clearTimeout(timer);
      reject(new Error('couldn\'t connect to Chrome'));
    };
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
    const targets = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(CALL_TIMEOUT_MS) })
      .then(res => res.json())
      .catch(err => { throw err.name === 'TimeoutError' ? timedOut('asking Chrome for its pages') : err; });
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
    await stopChrome(chrome);
    // If the folder can't be deleted, say so without hiding the real result: the screenshot, or the error that
    // stopped it.
    await removeProfile(profileDir)
      .catch(err => console.error(`couldn't delete Chrome's temporary profile folder: ${err.message}`));
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
