// Scans the game folders, starts a local server and opens the launcher in your browser.
//
//   node launcher/launch.mjs                 (from the Coding_Projects folder)
//   node launcher/launch.mjs --port 9000     use a different first port (default 8000)
//   node launcher/launch.mjs --no-open       don't open a browser, just print the address
//
// Stop it with Ctrl+C.
import { spawn } from 'node:child_process';
import { REPO_ROOT, scanGames } from './scan.mjs';
import { createLauncherServer } from './server.mjs';

const HOST = '127.0.0.1'; // this computer only
const PORT_TRIES = 20;

function parseArgs(argv) {
  const options = { port: 8000, open: true, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--no-open') options.open = false;
    else if (arg === '--help' || arg === '-h') options.help = true;
    else if (arg === '--port') {
      options.port = Number(argv[++i]);
      if (!Number.isInteger(options.port) || options.port < 0 || options.port > 65535) {
        throw new Error('--port needs a number from 0 to 65535');
      }
    } else {
      throw new Error(`Unknown option: ${arg}`);
    }
  }
  return options;
}

function listen(server, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

// Tries port, port + 1, ... so a busy port (say, another http.server) doesn't stop the launcher.
async function start(root, firstPort) {
  const tries = firstPort === 0 ? 1 : PORT_TRIES;
  for (let i = 0; i < tries; i++) {
    const server = createLauncherServer(root);
    try {
      return { server, port: await listen(server, firstPort + i) };
    } catch (err) {
      if (err.code !== 'EADDRINUSE') throw err;
    }
  }
  throw new Error(`Ports ${firstPort} to ${firstPort + PORT_TRIES - 1} are all busy. Try --port.`);
}

function openBrowser(url) {
  const [command, args] =
    process.platform === 'darwin'
      ? ['open', [url]]
      : process.platform === 'win32'
        ? ['cmd', ['/c', 'start', '', url]]
        : ['xdg-open', [url]];
  const child = spawn(command, args, { stdio: 'ignore', detached: true });
  child.on('error', () => console.log(`Couldn't open a browser. Open ${url} yourself.`));
  child.unref();
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log('Usage: node launcher/launch.mjs [--port N] [--no-open]');
    return;
  }

  const { games, problems, skipped } = await scanGames(REPO_ROOT);
  console.log(`Found ${games.length} game${games.length === 1 ? '' : 's'}:`);
  for (const game of games) console.log(`  ${game.name}  (${game.folder}/)`);
  for (const folder of skipped) console.log(`Skipped ${folder}/ (no info.json)`);
  for (const { folder, message } of problems) console.warn(`Problem in ${folder}/: ${message}`);

  const { port } = await start(REPO_ROOT, options.port);
  const url = `http://localhost:${port}/launcher/`;
  console.log(`\nLauncher running at ${url}`);
  console.log('Edits to an info.json show up when you reload the page. Press Ctrl+C to stop.');
  if (options.open) openBrowser(url);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
