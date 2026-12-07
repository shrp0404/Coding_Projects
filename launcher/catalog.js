// The start page's game list: loads games.json and each game's info.json, and checks them.
// No DOM code here, so the Node tests can run it too (launcher/tests/catalog.test.js).
//
// games.json (repo root) lists the game folders in display order: { "games": ["Sell Machine", ...] }.
// Each game folder has an info.json: { "name": ..., "description": ..., "thumbnail": "thumbnail.png" }.

export const GAMES_FILE = 'games.json';
export const INFO_FILE = 'info.json';
export const NO_DESCRIPTION = 'No description yet.';

const INFO_KEYS = ['name', 'description', 'thumbnail'];
const IMAGE_EXTENSION_RE = /\.(png|jpe?g|webp|gif)$/i;

export class CatalogError extends Error {
  constructor(message){
    super(message);
    this.name = 'CatalogError';
  }
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';

// A plain folder name: no path separators, no surrounding spaces, and not hidden (so not "." or ".." either).
export function isFolderName(v){
  return isNonEmptyString(v) && v === v.trim() && !/[/\\]/.test(v) && !v.startsWith('.');
}

// An image file inside the game folder, like "thumbnail.png" or "img/shot.jpg": a relative path with no
// empty, "." or ".." parts, no ":" (so no URL scheme), no backslashes, and an image file extension.
export function isImagePath(v){
  if (!isNonEmptyString(v) || v !== v.trim() || v.includes(':') || v.includes('\\')) return false;
  if (v.split('/').some(part => part === '' || part === '.' || part === '..')) return false;
  return IMAGE_EXTENSION_RE.test(v);
}

// Checks the parsed games.json and returns its folder list. Throws a CatalogError naming every problem.
export function validateGamesList(raw){
  const problems = [];
  if (!isObject(raw)){
    problems.push('it must be a JSON object like { "games": ["Sell Machine"] }');
  } else {
    for (const key of Object.keys(raw)){
      if (key !== 'games') problems.push(`unknown key "${key}"`);
    }
    if (!Array.isArray(raw.games) || raw.games.length === 0){
      problems.push('"games" must be a non-empty list of folder names');
    } else {
      const seen = new Set();
      for (const folder of raw.games){
        if (!isFolderName(folder)) problems.push(`${JSON.stringify(folder)} is not a plain folder name`);
        else if (seen.has(folder)) problems.push(`"${folder}" is listed more than once`);
        else seen.add(folder);
      }
    }
  }
  if (problems.length) throw new CatalogError(`${GAMES_FILE} is invalid: ${problems.join('; ')}`);
  return [...raw.games];
}

function fallbackInfo(folder, problems){
  return { name: folder, description: NO_DESCRIPTION, thumbnail: null, problems };
}

// Checks one game's parsed info.json. Each field is used when it is valid and falls back on its own when it
// isn't (name: the folder name; description: NO_DESCRIPTION; thumbnail: none), so every game gets a card.
// Returns { name, description, thumbnail, problems }.
export function validateInfo(raw, folder){
  const problems = [];
  const info = fallbackInfo(folder, problems);
  if (!isObject(raw)){
    problems.push('must be a JSON object with "name" and "description"');
    return info;
  }
  for (const key of Object.keys(raw)){
    if (!INFO_KEYS.includes(key)) problems.push(`unknown key "${key}"`);
  }
  if (isNonEmptyString(raw.name)) info.name = raw.name.trim();
  else problems.push('"name" must be a non-empty string');
  if (isNonEmptyString(raw.description)) info.description = raw.description.trim();
  else problems.push('"description" must be a non-empty string');
  if (raw.thumbnail !== undefined){
    if (isImagePath(raw.thumbnail)) info.thumbnail = raw.thumbnail;
    else problems.push('"thumbnail" must be an image file in the game folder, like "thumbnail.png"');
  }
  return info;
}

const encodePath = (p) => p.split('/').map(encodeURIComponent).join('/');

// URL of a game folder, or of a file inside it, relative to the start page.
// Folder names can contain spaces and apostrophes: "Conway's Multiverse" -> "Conway's%20Multiverse/".
export function gameUrl(folder, file = ''){
  return `${encodeURIComponent(folder)}/${encodePath(file)}`;
}

async function fetchJson(fetch, url){
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`not valid JSON (${err.message})`);
  }
}

function catalogEntry(folder, info){
  return {
    folder,
    url: gameUrl(folder),
    name: info.name,
    description: info.description,
    thumbnailUrl: info.thumbnail ? gameUrl(folder, info.thumbnail) : null,
    problems: info.problems,
  };
}

// Loads games.json, then every game's info.json in parallel. Resolves to
// { games: [{ folder, url, name, description, thumbnailUrl, problems }] } in games.json order.
// Throws a CatalogError only when games.json itself can't be used. A game whose info.json is missing or
// broken still gets an entry, with the reason in `problems`.
export async function loadCatalog({ fetch = globalThis.fetch } = {}){
  let raw;
  try {
    raw = await fetchJson(fetch, GAMES_FILE);
  } catch (err) {
    throw new CatalogError(`Couldn't load ${GAMES_FILE}: ${err.message}`);
  }
  const folders = validateGamesList(raw);
  const games = await Promise.all(folders.map(async (folder) => {
    let info;
    try {
      info = await fetchJson(fetch, gameUrl(folder, INFO_FILE));
    } catch (err) {
      return catalogEntry(folder, fallbackInfo(folder, [`couldn't be loaded: ${err.message}`]));
    }
    return catalogEntry(folder, validateInfo(info, folder));
  }));
  return { games };
}
