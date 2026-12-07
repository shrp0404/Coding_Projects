// Game scanner: looks in every folder next to launcher/ for an info.json, checks it, and
// returns the games the launcher shows.
//
//   node launcher/scan.mjs     scans and writes launcher/games.json (for GitHub Pages or any
//                              other static hosting, where nothing can scan at request time)
//
// launch.mjs scans again on every page load, so while you use the launcher locally you never
// need to run this by hand.
import { readdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const INFO_FILE = 'info.json';
export const DEFAULT_ENTRY = 'index.html';
export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GAMES_FILE = path.join(REPO_ROOT, 'launcher', 'games.json');

const ALLOWED_KEYS = ['name', 'description', 'image', 'entry'];
const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.svg']);
// Folders that are never games, even if they happen to contain an info.json.
const NOT_GAMES = new Set(['launcher', 'node_modules']);

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}

// A path from info.json must stay inside the game's folder, so it is written like
// "thumbnail.png" or "img/preview.png", never "../x", "/x", "C:\x" or "https://x".
function pathProblem(key, value) {
  if (!isNonEmptyString(value)) return `"${key}" must be text, like "thumbnail.png"`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith('/') || value.includes('\\')) {
    return `"${key}" must be a path inside the game's folder, like "thumbnail.png"`;
  }
  if (value.split('/').some((part) => part === '' || part === '.' || part === '..')) {
    return `"${key}" must not contain empty, "." or ".." parts`;
  }
  return null;
}

async function isFile(file) {
  try {
    return (await stat(file)).isFile();
  } catch {
    return false;
  }
}

// Checks one parsed info.json. Returns { game } or { errors: [...] }; every problem is listed,
// not just the first.
export async function validateInfo(info, folder, gameDir) {
  if (info === null || typeof info !== 'object' || Array.isArray(info)) {
    return { errors: [`${INFO_FILE} must contain a JSON object`] };
  }
  const errors = [];

  for (const key of Object.keys(info)) {
    if (!ALLOWED_KEYS.includes(key)) {
      errors.push(`unknown key "${key}" (allowed: ${ALLOWED_KEYS.join(', ')})`);
    }
  }
  for (const key of ['name', 'description']) {
    if (!(key in info)) errors.push(`"${key}" is missing`);
    else if (!isNonEmptyString(info[key])) errors.push(`"${key}" must be non-empty text`);
  }

  // image: required, so every game has a picture
  if (!('image' in info)) {
    errors.push('"image" is missing');
  } else {
    const problem = pathProblem('image', info.image);
    if (problem) {
      errors.push(problem);
    } else if (!IMAGE_EXTENSIONS.has(path.extname(info.image).toLowerCase())) {
      errors.push(`"image" must be one of: ${[...IMAGE_EXTENSIONS].join(', ')}`);
    } else if (!(await isFile(path.join(gameDir, info.image)))) {
      errors.push(`image file "${info.image}" doesn't exist in the game's folder`);
    }
  }

  // entry: optional, the page the launcher opens
  const entry = 'entry' in info ? info.entry : DEFAULT_ENTRY;
  const entryProblem = pathProblem('entry', entry);
  if (entryProblem) {
    errors.push(entryProblem);
  } else if (!(await isFile(path.join(gameDir, entry)))) {
    errors.push(`entry file "${entry}" doesn't exist in the game's folder`);
  }

  if (errors.length > 0) return { errors };
  return {
    game: {
      folder,
      name: info.name.trim(),
      description: info.description.trim(),
      image: info.image,
      entry,
    },
  };
}

// Scans every folder directly inside root. A folder with no info.json isn't a game and is
// just listed in `skipped`; a folder with a broken info.json is listed in `problems` and
// left out, and the rest still load.
export async function scanGames(root = REPO_ROOT) {
  const dirents = await readdir(root, { withFileTypes: true });
  const folders = dirents
    .filter((d) => d.isDirectory() && !d.name.startsWith('.') && !NOT_GAMES.has(d.name))
    .map((d) => d.name)
    .sort();

  const games = [];
  const problems = [];
  const skipped = [];

  for (const folder of folders) {
    const gameDir = path.join(root, folder);
    let text;
    try {
      text = await readFile(path.join(gameDir, INFO_FILE), 'utf8');
    } catch (err) {
      if (err.code === 'ENOENT') skipped.push(folder);
      else problems.push({ folder, message: `couldn't read ${INFO_FILE}: ${err.message}` });
      continue;
    }

    let info;
    try {
      info = JSON.parse(text.replace(/^\uFEFF/, '')); // some Windows editors add a BOM
    } catch (err) {
      problems.push({ folder, message: `${INFO_FILE} isn't valid JSON (${err.message})` });
      continue;
    }

    const result = await validateInfo(info, folder, gameDir);
    if (result.game) games.push(result.game);
    else problems.push({ folder, message: result.errors.join('; ') });
  }

  games.sort(
    (a, b) =>
      a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.folder.localeCompare(b.folder),
  );
  return { games, problems, skipped };
}

// The exact text of launcher/games.json (and of what launch.mjs serves for it).
export function serialize({ games, problems }) {
  return JSON.stringify({ games, problems }, null, 2) + '\n';
}

async function main() {
  const result = await scanGames(REPO_ROOT);
  await writeFile(GAMES_FILE, serialize(result));

  console.log(`Found ${result.games.length} game${result.games.length === 1 ? '' : 's'}:`);
  for (const game of result.games) console.log(`  ${game.name}  (${game.folder}/)`);
  for (const folder of result.skipped) console.log(`Skipped ${folder}/ (no ${INFO_FILE})`);
  for (const { folder, message } of result.problems) console.error(`Problem in ${folder}/: ${message}`);
  console.log(`Wrote ${path.relative(REPO_ROOT, GAMES_FILE)}`);
  if (result.problems.length > 0) process.exitCode = 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
