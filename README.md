# Coding Projects
My storage for my games and simulations.

The start page, `index.html`, lists every game with a screenshot, a short description and a Play link.

## Playing

Online, once GitHub Pages is turned on (see [Publishing](#publishing)): https://shrp0404.github.io/Coding_Projects/

On your own computer, start a local web server in the `Coding_Projects` folder:

```bash
python3 -m http.server
```

Then open http://localhost:8000/ and click Play on a game. The browser's Back button returns to the list.

Opening `index.html` straight from disk doesn't work. The page reads its game list from JSON files, which browsers block on `file://` pages; the page says so if you try.

## Adding a game

1. Put the game in its own folder at the top of the repo, with an `index.html` that starts it. Spaces and apostrophes in the folder name are fine.
2. Add an `info.json` to the folder:

   ```json
   {
     "name": "My Game",
     "description": "One or two sentences about the game.",
     "thumbnail": "thumbnail.png"
   }
   ```

   `name` and `description` are required. `thumbnail` is optional: an image file in the game folder, ending in `.png`, `.jpg`, `.jpeg`, `.webp` or `.gif` (see [Screenshots](#screenshots)). Without one, the card shows the first letter of the game's name.
3. Add the folder name to `games.json`, for example `{ "games": ["Sell Machine", "Conway's Multiverse", "Particle Life", "My Game"] }`. The page shows the games in that order.
4. Run the [tests](#tests). They fail if a game folder isn't listed in `games.json`, if an `info.json` has a problem, or if a screenshot it names is missing.

File and folder names must match exactly, including upper and lower case. Macs and Windows PCs usually treat `Thumbnail.png` and `thumbnail.png` as the same file, but GitHub Pages doesn't. Without the tests, a mismatch would only show up on the published site. Git on a Mac or Windows PC doesn't notice a rename that only changes case either, so renaming a file in Finder or File Explorer isn't enough. Rename it through a temporary name with `git mv` instead, starting from the old name:

```bash
git mv "Sell Machine/Thumbnail.png" "Sell Machine/temp.png"
git mv "Sell Machine/temp.png" "Sell Machine/thumbnail.png"
```

Folders work the same way.

A mistake in an `info.json` never hides a game. Its card still appears, with the folder name in place of a bad `name` and "No description yet." in place of a bad `description`, and the browser console says what's wrong.

## Screenshots

`launcher/tools/thumbnail.mjs` saves a 640×400 screenshot of a game for its card, using headless Google Chrome. It needs Node 22 or newer; there's nothing to install. With the local server running (see [Playing](#playing)), run these from the `Coding_Projects` folder in a second terminal:

```bash
node launcher/tools/thumbnail.mjs "http://localhost:8000/Sell%20Machine/" "Sell Machine/thumbnail.png"
node launcher/tools/thumbnail.mjs "http://localhost:8000/Conway's%20Multiverse/" "Conway's Multiverse/thumbnail.png" --click Randomize --click Play --wait 1500
node launcher/tools/thumbnail.mjs "http://localhost:8000/Particle%20Life/" "Particle Life/thumbnail.png" --wait 2000
```

- `--click <text>` presses the first button or link whose text contains `<text>`, ignoring case. Clicks happen in the order given. Conway's Multiverse starts with an empty grid, so its shot fills the grid and starts it first.
- `--wait <ms>` is how long the page runs before the shot, in milliseconds. The default is 1000.
- The tool looks for Chrome in its usual macOS location. Anywhere else, set `CHROME` to the browser's path, for example `CHROME=/usr/bin/google-chrome node launcher/tools/thumbnail.mjs ...`.

## Tests

```bash
cd launcher && node --test
```

This needs Node 22.7 or newer; there's nothing to install. Besides the start page's own logic, the tests check the real files:
- every folder in `games.json` has an `index.html`, a valid `info.json`, and the screenshot it names, each under exactly that name (letter case included) both on disk and in Git;
- every top-level folder with an `index.html` is listed in `games.json`.

Sell Machine has its own tests; see its [README](Sell%20Machine/README.md#tests).

## Publishing

GitHub Pages publishes the site straight from the repo files; there's no build step. The repo owner turns it on once:

1. On GitHub, open the repo's Settings → Pages.
2. Under "Build and deployment", set Source to "Deploy from a branch".
3. Pick the `main` branch and the `/ (root)` folder, then Save.

A minute or two later the site is at https://shrp0404.github.io/Coding_Projects/, and every push to `main` updates it.

The empty `.nojekyll` file tells GitHub Pages to publish the files as they are, without running them through Jekyll first.
