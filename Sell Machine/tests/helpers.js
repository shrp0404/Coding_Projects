// Shared helpers for the Sell Machine tests (Node's built-in test runner).
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Absolute path of the "Sell Machine" folder.
export const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Deterministic stand-in for Math.random (mulberry32).
export function mulberry32(seed){
  let a = seed >>> 0;
  return function rng(){
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Cell factory without cosmetic color jitter.
export function plainCell(type, dir){
  return { type, dir: dir || 0 };
}

// Grids are written as rows of space-separated tokens: "." is empty, anything else is a cell
// type optionally followed by its facing: ^ up, > right, v down, < left (no cell id ends in "v").
const FACING_CHARS = ['^', '>', 'v', '<'];
export function parseGrid(rows){
  return rows.map(row => row.trim().split(/\s+/).map(token => {
    if (token === '.') return null;
    const m = /^([a-z][a-z-]*?)([\^>v<]?)$/.exec(token);
    if (!m) throw new Error(`Bad grid token "${token}"`);
    return plainCell(m[1], m[2] ? FACING_CHARS.indexOf(m[2]) : 0);
  }));
}
export function showGrid(grid){
  return grid.map(row => row.map(c => (c ? c.type + (c.dir ? FACING_CHARS[c.dir] : '') : '.')).join(' '));
}

// fetch() stand-in that serves files from the Sell Machine folder (relative URLs only).
export function fsFetch(rootDir = GAME_DIR){
  return async (url) => {
    try {
      const body = await readFile(path.join(rootDir, url), 'utf8');
      return { ok: true, status: 200, text: async () => body };
    } catch (err) {
      if (err.code === 'ENOENT') return { ok: false, status: 404, text: async () => '' };
      throw err;
    }
  };
}

// fetch() stand-in backed by { url: fileContents }; every call is recorded in `calls`.
export function memFetch(files, calls = []){
  return async (url, options) => {
    calls.push({ url, options });
    if (!Object.hasOwn(files, url)) return { ok: false, status: 404, text: async () => '' };
    return { ok: true, status: 200, text: async () => files[url] };
  };
}

// --- Differential testing (tests/engine.diff.test.js) ---

// Original internal type names -> new cell ids.
export const OLD_TO_NEW = {
  mover: 'mover', randmover: 'random-mover', push: 'push', wall: 'wall', rotate: 'rotate',
  rotateccw: 'counter-rotate', generator: 'duplicator', trash: 'trash', enemy: 'enemy',
  pollen: 'pollen', plague: 'plague', plant: 'plant', dirt: 'dirt', flower: 'flower',
  fire: 'fire', fireball: 'fireball', boss: 'boss', water: 'water', watermover: 'water-mover',
};

export function emptyGrid(cols, rows){
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => null));
}

// A copy that shares no cell objects (both engines mutate cells in place), optionally renaming types.
export function copyGrid(grid, rename = (type) => type){
  return grid.map(row => row.map(c => (c ? { type: rename(c.type), dir: c.dir } : null)));
}

// One string per cell: "id:dir", plus ":age" for plants (their growth progress).
export function snapshot(grid, { rename = (type) => type, ageKey }){
  return grid.map(row => row.map(c => {
    if (!c) return '.';
    const id = rename(c.type);
    return id === 'plant' ? `${id}:${c.dir}:${c[ageKey] || 0}` : `${id}:${c.dir}`;
  }));
}

// A random grid of original-type cells with random facings.
export function randomOldGrid(rng, cols, rows, density){
  const types = Object.keys(OLD_TO_NEW);
  const grid = emptyGrid(cols, rows);
  for (let y = 0; y < rows; y++){
    for (let x = 0; x < cols; x++){
      if (rng() < density) grid[y][x] = plainCell(types[Math.floor(rng() * types.length)], Math.floor(rng() * 4));
    }
  }
  return grid;
}

// The demo scene from app.js (seedDemo) at commit 2b6a365, in original type names.
export function demoOldGrid(){
  const grid = emptyGrid(24, 16);
  const put = (x, y, type, dir = 0) => { grid[y][x] = plainCell(type, dir); };
  put(2, 7, 'mover', 1);
  for (let x = 5; x <= 9; x++) put(x, 7, 'push');
  put(14, 7, 'wall');
  put(12, 3, 'mover', 2);
  for (let y = 5; y <= 7; y++) put(12, y, 'push');
  put(12, 10, 'wall');
  put(2, 12, 'mover', 1);
  put(3, 12, 'generator', 1);
  put(18, 2, 'rotate');
  put(19, 2, 'mover', 3);
  put(18, 5, 'rotateccw');
  put(19, 5, 'mover', 3);
  put(17, 13, 'mover', 1);
  put(18, 13, 'push');
  put(19, 13, 'push');
  put(21, 13, 'trash');
  put(20, 9, 'mover', 1);
  put(22, 9, 'enemy');
  put(3, 9, 'randmover');
  put(3, 3, 'pollen');
  put(14, 3, 'plague');
  put(12, 13, 'pollen');
  put(13, 13, 'dirt');
  put(2, 14, 'fire');
  for (let x = 3; x <= 7; x++) put(x, 14, 'push');
  put(8, 14, 'wall');
  put(21, 6, 'fireball', 1);
  put(23, 6, 'wall');
  put(21, 11, 'boss');
  put(2, 0, 'mover', 1);
  put(3, 0, 'water');
  put(2, 1, 'watermover', 1);
  put(3, 1, 'water');
  return grid;
}
