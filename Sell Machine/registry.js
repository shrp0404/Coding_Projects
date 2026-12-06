// Sell Machine cell registry: loads cells/manifest.json and every cell file it lists, checks
// them, and returns an in-memory Map. Nothing is persisted; the registry lives only as long as
// the page does (reloading reads the files again).

export const BEHAVIOR_TYPES = ['duplicate', 'spread', 'convert', 'projectile', 'seek', 'grow', 'move', 'rotate'];

const GRID = 16;
const ID_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HSL_RE = /^hsl\(\s*(\d+(?:\.\d+)?)\s*,\s*(\d+(?:\.\d+)?)%\s*,\s*(\d+(?:\.\d+)?)%\s*\)$/;
const ROOT_KEYS = ['id', 'name', 'image', 'function'];
const IMAGE_KEYS = ['color', 'palette', 'pixels', 'effect'];
const FUNCTION_KEYS = ['description', 'pushable', 'flammable', 'rotatable', 'directional', 'onEnter', 'pushGroup', 'blocksHeadOn', 'behaviors'];
const FLAG_DEFAULTS = { pushable: true, flammable: true, rotatable: false, directional: false, blocksHeadOn: false };
const EFFECTS = ['flicker', 'spin'];
const ON_ENTER = ['block', 'destroy', 'explode'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === 'string' && v.trim() !== '';
const isCellId = (v) => typeof v === 'string' && ID_RE.test(v);
const isNeighbors = (v) => v === 4 || v === 8;

// In a browser, CSS.supports() catches color typos (canvas silently ignores bad colors).
// Elsewhere (e.g. the Node tests) any non-empty string is accepted.
function isCssColor(value){
  const css = globalThis.CSS;
  return !(css && typeof css.supports === 'function') || css.supports('color', value);
}

// Parameters each behavior accepts. `ref: true` marks parameters that name another cell.
const BEHAVIOR_PARAMS = {
  duplicate: {},
  spread: {
    target: { required: true, check: (v) => v === 'empty' || v === 'flammable', hint: '"empty" or "flammable"' },
    neighbors: { required: true, check: isNeighbors, hint: '4 or 8' },
    burnsOut: { default: false, check: (v) => typeof v === 'boolean', hint: 'true or false' },
  },
  convert: {
    into: { required: true, check: isCellId, hint: 'a cell id', ref: true },
    neighbors: { required: true, check: isNeighbors, hint: '4 or 8' },
  },
  projectile: {
    becomes: { required: true, check: isCellId, hint: 'a cell id', ref: true },
  },
  seek: {
    target: { required: true, check: isCellId, hint: 'a cell id', ref: true },
    becomes: { required: true, check: isCellId, hint: 'a cell id', ref: true },
    neighbors: { required: true, check: isNeighbors, hint: '4 or 8' },
  },
  grow: {
    becomes: { required: true, check: isCellId, hint: 'a cell id', ref: true },
    ticks: { required: true, check: (v) => Number.isInteger(v) && v >= 1, hint: 'a whole number, at least 1' },
  },
  move: {
    direction: { required: true, check: (v) => v === 'facing' || v === 'random', hint: '"facing" or "random"' },
    pushes: { default: 'solid', check: isNonEmptyString, hint: 'a push group name' },
  },
  rotate: {
    turn: { required: true, check: (v) => v === 1 || v === -1, hint: '1 (clockwise) or -1 (counter-clockwise)' },
  },
};

export class RegistryError extends Error {
  constructor(message){
    super(message);
    this.name = 'RegistryError';
  }
}

function checkKeys(obj, allowed, where, errors){
  for (const key of Object.keys(obj)){
    if (!allowed.includes(key)) errors.push(`${where}: unknown key "${key}"`);
  }
}

function parseHsl(value){
  const m = typeof value === 'string' ? HSL_RE.exec(value.trim()) : null;
  if (!m) return null;
  const color = { h: Number(m[1]), s: Number(m[2]), l: Number(m[3]) };
  if (color.h >= 360 || color.s > 100 || color.l > 100) return null;
  return color;
}

function validateImage(image, errors){
  if (!isObject(image)){
    errors.push('"image" must be an object');
    return null;
  }
  checkKeys(image, IMAGE_KEYS, 'image', errors);
  const color = parseHsl(image.color);
  if (!color) errors.push('image.color must look like "hsl(219, 74%, 54%)" (hue 0-359, saturation and lightness 0-100)');

  let palette = {};
  if (image.palette !== undefined){
    if (!isObject(image.palette)){
      errors.push('image.palette must be an object mapping single characters to colors');
    } else {
      palette = image.palette;
      for (const [ch, value] of Object.entries(palette)){
        if (ch.length !== 1 || ch === '.') errors.push(`image.palette: key "${ch}" must be a single character other than "."`);
        if (!isNonEmptyString(value)) errors.push(`image.palette: the color for "${ch}" must be a non-empty string`);
        else if (!isCssColor(value)) errors.push(`image.palette: "${value}" (for "${ch}") is not a CSS color the browser understands`);
      }
    }
  }

  const layers = [];
  if (image.pixels !== undefined){
    const rows = image.pixels;
    if (!Array.isArray(rows) || rows.length !== GRID || !rows.every(r => typeof r === 'string' && r.length === GRID)){
      errors.push(`image.pixels must be a list of ${GRID} strings, each exactly ${GRID} characters long`);
    } else {
      const missing = new Set();
      for (const row of rows){
        for (let c = 0; c < GRID; c++){
          if (row[c] !== '.' && !Object.hasOwn(palette, row[c])) missing.add(row[c]);
        }
      }
      for (const ch of missing) errors.push(`image.pixels uses "${ch}" but image.palette has no color for it`);
      // One layer per palette entry, in palette order (later entries are drawn on top).
      for (const [ch, value] of Object.entries(palette)){
        const cells = [];
        rows.forEach((row, r) => {
          for (let c = 0; c < GRID; c++) if (row[c] === ch) cells.push([r, c]);
        });
        if (cells.length) layers.push({ color: value, cells });
      }
    }
  }

  const effect = image.effect ?? null;
  if (effect !== null && !EFFECTS.includes(effect)) errors.push(`image.effect must be one of: ${EFFECTS.join(', ')}`);
  return { color, layers, effect };
}

function validateBehavior(b, where, errors){
  const spec = BEHAVIOR_PARAMS[b.type];
  const params = {};
  for (const key of Object.keys(b)){
    if (key !== 'type' && !Object.hasOwn(spec, key)) errors.push(`${where} (${b.type}): unknown key "${key}"`);
  }
  for (const [key, rule] of Object.entries(spec)){
    if (b[key] === undefined){
      if (rule.required) errors.push(`${where} (${b.type}): "${key}" is required (${rule.hint})`);
      else params[key] = rule.default;
    } else if (!rule.check(b[key])){
      errors.push(`${where} (${b.type}): "${key}" must be ${rule.hint}`);
    } else {
      params[key] = b[key];
    }
  }
  return params;
}

function validateFunction(fn, errors){
  if (!isObject(fn)){
    errors.push('"function" must be an object');
    return null;
  }
  checkKeys(fn, FUNCTION_KEYS, 'function', errors);
  if (!isNonEmptyString(fn.description)) errors.push('function.description must be a non-empty string');

  const flags = {};
  for (const [key, fallback] of Object.entries(FLAG_DEFAULTS)){
    if (fn[key] === undefined) flags[key] = fallback;
    else if (typeof fn[key] === 'boolean') flags[key] = fn[key];
    else errors.push(`function.${key} must be true or false`);
  }
  const onEnter = fn.onEnter ?? 'block';
  if (!ON_ENTER.includes(onEnter)) errors.push(`function.onEnter must be one of: ${ON_ENTER.join(', ')}`);
  else if (onEnter !== 'block' && flags.pushable !== false) errors.push(`function.onEnter "${onEnter}" needs "pushable": false`);
  const pushGroup = fn.pushGroup ?? 'solid';
  if (!isNonEmptyString(pushGroup)) errors.push('function.pushGroup must be a non-empty string');

  const behaviors = {};
  if (fn.behaviors !== undefined && !Array.isArray(fn.behaviors)){
    errors.push('function.behaviors must be a list');
  } else {
    const list = fn.behaviors ?? [];
    for (let i = 0; i < list.length; i++){
      const b = list[i];
      const where = `function.behaviors[${i}]`;
      if (!isObject(b)){ errors.push(`${where} must be an object`); continue; }
      if (!BEHAVIOR_TYPES.includes(b.type)){ errors.push(`${where}.type must be one of: ${BEHAVIOR_TYPES.join(', ')}`); continue; }
      if (behaviors[b.type]){ errors.push(`${where}: "${b.type}" is listed more than once`); continue; }
      behaviors[b.type] = validateBehavior(b, where, errors);
    }
  }

  const needsFacing = [];
  if (behaviors.duplicate) needsFacing.push('duplicate');
  if (behaviors.projectile) needsFacing.push('projectile');
  if (behaviors.move && behaviors.move.direction === 'facing') needsFacing.push('move with "direction": "facing"');
  if (flags.blocksHeadOn === true) needsFacing.push('blocksHeadOn');
  if (needsFacing.length && flags.directional !== true) errors.push(`function.directional must be true for: ${needsFacing.join(', ')}`);

  return { description: fn.description, flags, onEnter, pushGroup, behaviors };
}

function deepFreeze(value){
  if (value && typeof value === 'object' && !Object.isFrozen(value)){
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

// Ids of every other cell this definition needs (e.g. Fireball needs Fire).
export function referencedIds(def){
  const ids = [];
  for (const [type, params] of Object.entries(def.behaviors)){
    for (const [key, rule] of Object.entries(BEHAVIOR_PARAMS[type])){
      if (rule.ref) ids.push(params[key]);
    }
  }
  return ids;
}

// Checks one parsed cell file. Returns { def } (normalized, defaults applied, deep-frozen)
// or { errors } (every problem found, as readable strings).
export function validateCell(raw, expectedId){
  if (!isObject(raw)) return { errors: ['the file must contain a JSON object'] };
  const errors = [];
  checkKeys(raw, ROOT_KEYS, 'cell', errors);
  if (!isCellId(raw.id)) errors.push('"id" must be lowercase letters or digits separated by single hyphens, e.g. "water-mover"');
  else if (raw.id !== expectedId) errors.push(`"id" is "${raw.id}" but the manifest entry (and file name) is "${expectedId}"`);
  if (!isNonEmptyString(raw.name)) errors.push('"name" must be a non-empty string');
  const image = validateImage(raw.image, errors);
  const fn = validateFunction(raw.function, errors);
  if (errors.length) return { errors };
  return {
    def: deepFreeze({
      id: raw.id,
      name: raw.name.trim(),
      description: fn.description.trim(),
      ...fn.flags,
      onEnter: fn.onEnter,
      pushGroup: fn.pushGroup,
      behaviors: fn.behaviors,
      image: { ...image, spinTurn: fn.behaviors.rotate ? fn.behaviors.rotate.turn : 1 },
    }),
  };
}

// Builds the registry from loaded entries ({ id, raw } or { id, error }), skipping bad cells.
export function buildRegistry(entries){
  const registry = new Map();
  const problems = [];
  const seen = new Set();
  for (const { id, raw, error } of entries){
    const file = `${id}.json`;
    if (seen.has(id)){
      problems.push({ id, file, message: 'listed more than once in the manifest; the extra entry was ignored' });
      continue;
    }
    seen.add(id);
    if (error){
      problems.push({ id, file, message: error });
      continue;
    }
    const result = validateCell(raw, id);
    if (result.errors) problems.push({ id, file, message: result.errors.join('; ') });
    else registry.set(id, result.def);
  }
  // Drop cells that need a cell which didn't load; repeat, since each drop can strand another.
  let dropped = true;
  while (dropped){
    dropped = false;
    for (const [id, def] of registry){
      const missing = [...new Set(referencedIds(def).filter(ref => !registry.has(ref)))];
      if (missing.length){
        registry.delete(id);
        problems.push({ id, file: `${id}.json`, message: `needs ${missing.map(m => `"${m}"`).join(', ')}, which didn't load` });
        dropped = true;
      }
    }
  }
  return { registry, order: [...registry.keys()], problems };
}

// Loads <baseUrl>/manifest.json and every cell file it lists.
export async function loadRegistry(baseUrl, { fetch = globalThis.fetch } = {}){
  const base = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
  const manifestUrl = `${base}manifest.json`;
  let manifest;
  try {
    const res = await fetch(manifestUrl, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    manifest = JSON.parse(await res.text());
  } catch (err) {
    throw new RegistryError(`Couldn't load ${manifestUrl}: ${err.message}`);
  }
  const manifestErrors = [];
  if (!isObject(manifest)){
    manifestErrors.push('it must be a JSON object');
  } else {
    checkKeys(manifest, ['cells'], 'manifest', manifestErrors);
    if (!Array.isArray(manifest.cells) || manifest.cells.length === 0){
      manifestErrors.push('"cells" must be a non-empty list of cell ids');
    } else {
      for (const id of manifest.cells) if (!isCellId(id)) manifestErrors.push(`"${id}" is not a valid cell id`);
    }
  }
  if (manifestErrors.length){
    throw new RegistryError(`${manifestUrl} is invalid: ${manifestErrors.join('; ')}. Expected something like { "cells": ["mover", "push"] }`);
  }

  const entries = await Promise.all(manifest.cells.map(async (id) => {
    const url = `${base}${id}.json`;
    let res;
    try {
      res = await fetch(url, { cache: 'no-store' });
    } catch (err) {
      return { id, error: `couldn't load ${url} (${err.message})` };
    }
    if (!res.ok) return { id, error: `couldn't load ${url} (HTTP ${res.status})` };
    try {
      return { id, raw: JSON.parse(await res.text()) };
    } catch (err) {
      return { id, error: `not valid JSON (${err.message})` };
    }
  }));
  const { registry, order, problems } = buildRegistry(entries);
  if (registry.size === 0){
    throw new RegistryError(`No cells could be loaded from ${base}: ${problems.map(p => `${p.file}: ${p.message}`).join(' | ')}`);
  }
  return { registry, order, problems };
}
