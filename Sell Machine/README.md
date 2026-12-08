# Sell Machine

A zero-player game sandbox inspired by *Cell Machine*. Paint cells onto a 24×16 grid, press **Run**, and watch them push, copy, turn, spread and destroy each other one tick at a time.

## Running it

The game loads its cells from JSON files, so it must be served over HTTP. If you open `index.html` straight from disk (`file://`), the page shows a message explaining this.

From the `Coding_Projects` folder:

```bash
python3 -m http.server
```

Then open <http://localhost:8000/Sell%20Machine/>. GitHub Pages works too.

## Files

| Path | What it is |
|---|---|
| `index.html`, `style.css` | Page layout and styles (nothing cell-specific) |
| `app.js` | Startup, toolbar, input, drawing, run loop, demo scene |
| `registry.js` | Loads and checks the cell files and keeps them in memory |
| `engine.js` | The simulation rules (no drawing or page code) |
| `cells/manifest.json` | Which cells exist, in toolbar order |
| `cells/<id>.json` | One file per cell |
| `tests/` | Automated tests (see [Tests](#tests)) |

At startup the game reads `cells/manifest.json`, which lists the cell ids in toolbar order (for example `{ "cells": ["mover", "push", "wall"] }`). It then loads every cell file listed there, checks each one and keeps the result in memory. Nothing is saved anywhere. Reloading the page reads the files again, so edits show up straight away. If a cell file has a problem, that cell is skipped, along with any cell that refers to it (Fireball needs Fire, for example), and a warning above the grid explains why. If the manifest itself is missing or broken, or no cell loads at all, the page shows an error instead of the game.

## Cell files

Each cell is one JSON file named after its id. Here is `cells/mover.json`:

```json
{
  "id": "mover",
  "name": "Mover",
  "image": {
    "color": "hsl(219, 74%, 54%)",
    "palette": { "s": "rgba(0,0,0,0.22)", "#": "#ffffff" },
    "pixels": [
      "................",
      "................",
      "......#.........",
      "......##........",
      "......###.......",
      "......####......",
      "......#####.....",
      "......######....",
      "......######s...",
      "......#####ss...",
      "......####ss....",
      "......###ss.....",
      "......##ss......",
      "......#ss.......",
      ".......s........",
      "................"
    ]
  },
  "function": {
    "description": "Moves one cell per tick in the direction it faces, pushing any chain of cells in front of it. Two Movers facing each other block each other.",
    "directional": true,
    "rotatable": true,
    "blocksHeadOn": true,
    "behaviors": [{ "type": "move", "direction": "facing" }]
  }
}
```

- `id`: lowercase letters and digits joined by single hyphens (e.g. `water-mover`). It must match the file name and the manifest entry.
- `name`: the toolbar label.

Unknown keys are reported as errors, so a typo like `flamable` doesn't silently fall back to the default.

### `image`

| Key | Required | Meaning |
|---|---|---|
| `color` | yes | Tile color as `hsl(H, S%, L%)`, with hue 0–359 and saturation and lightness 0–100. No other color format is accepted here. The game adds a little random color variation per cell and a bevel. |
| `pixels` | no | 16 rows of 16 characters. `.` is transparent; every other character needs a `palette` entry. Leave it out for a plain tile. |
| `palette` | with `pixels` | Maps each character to a CSS color, e.g. `#ffffff` or `rgba(0,0,0,0.22)` |
| `effect` | no | `"flicker"` (pulsing, like Fire) or `"spin"` (a quarter-turn animation when a rotator turns the cell) |

Draw cells that have a direction (`"directional": true`) facing **right**. The game turns them to face the right way.

### `function`

| Key | Default | Meaning |
|---|---|---|
| `description` | required | Shown in the toolbar tooltip and under the grid |
| `pushable` | `true` | Can be pushed. A non-pushable cell ends a push chain. |
| `flammable` | `true` | Fire can spread into it |
| `rotatable` | `false` | Rotators turn it |
| `directional` | `false` | Placed facing the chosen direction, turned by right-click or long-press, and drawn turned |
| `onEnter` | `"block"` | What happens when something is pushed or walks into it: `"block"`, `"destroy"` (the incoming cell is destroyed, like Trash) or `"explode"` (both are destroyed, like Enemy). `"destroy"` and `"explode"` need `"pushable": false`. |
| `pushGroup` | `"solid"` | The push group the cell belongs to. A mover only pushes cells whose `pushGroup` matches its `move` behavior's `pushes` setting. Water is `"water"`. |
| `blocksHeadOn` | `false` | A push that reaches this cell while it faces straight back at the pusher is blocked. Needs `"directional": true`. |
| `behaviors` | `[]` | What the cell does each tick (below). Each behavior type can be listed at most once. |

### Behaviors

Every tick, the engine runs the behaviors in the order of this table. Within one behavior, cells act from the top-left corner, row by row, and the first cell to claim a spot gets it.

| `type` | Parameters | Does |
|---|---|---|
| `duplicate` | none (needs `directional`) | Copies the cell behind it out of its front. If something is in the way, it first pushes that chain of `"solid"` cells forward, and copies nothing if the chain can't move |
| `spread` | `target`: `"empty"` or `"flammable"`, `neighbors`: 4 or 8, `burnsOut`: true/false (default false) | Copies itself into matching neighbors. With `flammable` it destroys what was there. With `burnsOut` it disappears afterwards. |
| `convert` | `into`: cell id, `neighbors`: 4 or 8 | Turns every neighboring spot, even empty ones, into `into` |
| `projectile` | `becomes`: cell id (needs `directional`) | Flies forward; turns into `becomes`, with an explosion, as soon as something (or the grid edge) is in front |
| `seek` | `target`: cell id, `becomes`: cell id, `neighbors`: 4 or 8 | If a `target` cell is next to it, jumps onto a random one and turns into `becomes` |
| `grow` | `becomes`: cell id, `ticks`: whole number (at least 1) | Turns into `becomes` after `ticks` ticks |
| `move` | `direction`: `"facing"` (needs `directional`) or `"random"`, `pushes`: push group (default `"solid"`) | Moves one cell per tick, pushing the chain of cells in front of it, as long as they all have the `pushGroup` named by `pushes` |
| `rotate` | `turn`: `1` (clockwise) or `-1` | Turns every rotatable cell next to it (up, down, left, right) that isn't moving away this tick |

`neighbors: 4` means up, right, down and left; `8` adds the diagonals. Every parameter marked "cell id" above must name a cell that loaded; otherwise the cell that uses it is skipped too.

## Adding a cell

For example, a heavy, fireproof Stone that movers can push:

1. Create `cells/stone.json`:

   ```json
   {
     "id": "stone",
     "name": "Stone",
     "image": {
       "color": "hsl(30, 5%, 45%)",
       "palette": { "#": "rgba(0,0,0,0.35)" },
       "pixels": [
         "................",
         "................",
         "...##......##...",
         "...##......##...",
         "................",
         "................",
         ".......##.......",
         ".......##.......",
         "................",
         "................",
         "..##.......##...",
         "..##.......##...",
         "................",
         "................",
         "................",
         "................"
       ]
     },
     "function": {
       "description": "Heavy and fireproof. Movers can push it.",
       "flammable": false
     }
   }
   ```

2. Add `"stone"` to the `cells` list in `cells/manifest.json`, at the spot where you want it in the toolbar.
3. Reload the page.

Running `node --test` (see [Tests](#tests)) is a quick way to check a new cell. It fails if any cell in the manifest has a problem, or if a file in `cells/` is missing from the manifest. Palette colors are only checked in the browser.

The 19 cells that ship with the game are pinned on purpose. Removing or reordering them, or changing their settings or behaviors, makes `tests/cells.test.js` fail, and rule changes usually make `tests/engine.diff.test.js` fail too. Update those tests along with such a change. Their names, descriptions, colors and pixel art aren't pinned.

A cell can mix any of the behaviors above. A completely new kind of behavior needs code:

1. In `engine.js`, add a handler to the `behave` object and add its name to `PHASES`. Its position in `PHASES` decides when it runs each tick.
2. In `registry.js`, add the same name at the same position in `BEHAVIOR_TYPES`, and describe its parameters in `BEHAVIOR_PARAMS`, with `ref: true` on any parameter that names another cell. If the behavior uses the cell's facing, also add it to the `needsFacing` checks in `validateFunction`.
3. In the tests, update the type list in `tests/registry.test.js` and add tests for the new behavior to `tests/engine.test.js`.

## Tests

From the `Coding_Projects` folder:

```bash
cd "Sell Machine"
node --test
```

The tests use Node's built-in test runner (Node 22.7 or newer; tested on Node 26) and need nothing installed.

`tests/engine.diff.test.js` runs hundreds of scenarios through both the new engine and an unchanged copy of the original one (`tests/legacy/legacy-engine.js`), and checks they match on every tick. If you deliberately change a rule, make the same change in the legacy copy or remove the scenarios it affects.

## Known issues

These are carried over unchanged from the original game:

- **Fire and Boss let fleeing movers escape.** A Mover that Fire or a Boss is about to replace still moves away that tick, so Fire chases Movers instead of destroying them.
- **Long-press doesn't turn existing cells on touch screens.** The touch paints the selected tool over the cell first, so a long-press only ever turns the cell it just painted.
- **Cells painted in one drag all get the same color variation.**

## Original request

> Each cell should have a .json file in the same directory as the main index.html file, app.js, and style.css files (for example, duplicator.json).
> The file should contain the cell name, the cell id (registry name), the image (how the cell looks), and the function (the use) of the cell.
> Next, the corresponding information should be removed from index.html.
> At the start, the main index.html file should scan all these files and cache the information to use while simulating.
> The cached information should be temporary and should be lost when the program is stopped.

The files live in `cells/` instead of next to `index.html`. That keeps them apart from the code, and from the game's `info.json`, which the repo's start page reads. Because browsers can't list a folder's contents, `cells/manifest.json` acts as the list to scan.
