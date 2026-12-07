# Coding Projects
My storage for my games and simulations.

## Launcher

A launcher page that shows every game with its name, description and a picture. Click a card to open the game.

From the `Coding_Projects` folder:

```bash
node launcher/launch.mjs
```

This scans every game folder for an `info.json`, starts a small local server and opens the launcher in your browser (Node 22.7 or newer; nothing to install). If the browser doesn't open, go to the address it prints. Use `--port 9000` to pick a different port and `--no-open` to skip opening the browser. Stop it with Ctrl+C.

The folders are scanned again each time the launcher page loads, so after editing an `info.json` just reload the page.

### Adding a game

1. Put the game in its own folder next to the others, with an `index.html`.
2. Add an `info.json` to that folder:

   ```json
   {
     "name": "Sell Machine",
     "description": "A zero-player sandbox inspired by Cell Machine.",
     "image": "thumbnail.png"
   }
   ```

3. Put the picture in the folder. A screenshot around 960×600 (16:10) fits the cards best.
4. Reload the launcher.

| Key | Required | Meaning |
|---|---|---|
| `name` | yes | Title shown on the card |
| `description` | yes | A sentence or two about the game |
| `image` | yes | Picture file inside the game's folder (`.png`, `.jpg`, `.jpeg`, `.gif`, `.webp`, `.avif` or `.svg`) |
| `entry` | no | Page the card opens, relative to the game's folder. Defaults to `index.html` |

Unknown keys, missing files and paths that point outside the game's folder are reported as problems. The launcher skips that game and shows a warning above the cards listing what to fix. Folders without an `info.json` (and `launcher/` itself) aren't treated as games.

### Hosting without Node (GitHub Pages)

A static host can't scan folders, so the scan result is saved in `launcher/games.json`. After adding or changing a game, run

```bash
node launcher/scan.mjs
```

and commit the updated `launcher/games.json`. The launcher is then at `<site>/launcher/`.

### Files

| Path | What it is |
|---|---|
| `launcher/index.html`, `launcher.css`, `launcher.js` | The launcher page |
| `launcher/scan.mjs` | Finds and checks every `info.json`; run directly it writes `games.json` |
| `launcher/server.mjs` | The local server (also scans live for the launcher; hides dot-folders like `.git`) |
| `launcher/launch.mjs` | The command above: scan, serve, open the browser |
| `launcher/games.json` | Saved scan result for static hosting |
| `launcher/tests/` | Automated tests |

### Tests

```bash
cd launcher
node --test
```

This also fails if any game's `info.json` has a problem, or if `launcher/games.json` is out of date.
