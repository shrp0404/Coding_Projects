// The start page: loads the game list (catalog.js) and shows a card for each game.
import { CatalogError, INFO_FILE, loadCatalog } from './catalog.js';

const grid = document.getElementById('games');
const status = document.getElementById('status');

function el(tag, className, text){
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// Shown instead of a screenshot when a game has none, or when its screenshot fails to load.
function placeholder(name){
  return el('div', 'thumb-placeholder', [...name][0].toUpperCase());
}

function gameCard(game){
  const card = el('article', 'game-card');

  // The screenshot links to the game too, but it is left out of the tab order and hidden from screen
  // readers: the Play link is the one stop per game.
  const thumb = el('a', 'game-thumb');
  thumb.href = game.url;
  thumb.tabIndex = -1;
  thumb.setAttribute('aria-hidden', 'true');
  if (game.thumbnailUrl){
    const img = el('img');
    img.alt = '';
    img.loading = 'lazy';
    img.addEventListener('error', () => img.replaceWith(placeholder(game.name)), { once: true });
    img.src = game.thumbnailUrl;
    thumb.append(img);
  } else {
    thumb.append(placeholder(game.name));
  }

  const play = el('a', 'play-btn', 'Play');
  play.href = game.url;
  play.setAttribute('aria-label', `Play ${game.name}`);
  const body = el('div', 'game-body');
  body.append(el('h2', 'game-name', game.name), el('p', 'game-description', game.description), play);

  card.append(thumb, body);
  return card;
}

function showError(message){
  status.textContent = message;
  status.classList.add('error');
  status.hidden = false;
}

async function main(){
  // index.html already explains how to serve the page: browsers block fetch() on file:// pages.
  if (location.protocol === 'file:') return;
  try {
    const { games } = await loadCatalog();
    for (const game of games){
      for (const problem of game.problems) console.warn(`[launcher] ${game.folder}/${INFO_FILE}: ${problem}`);
    }
    grid.append(...games.map(gameCard));
    status.hidden = true;
  } catch (err) {
    console.error(err);
    showError(err instanceof CatalogError ? err.message : `The game list couldn't be shown: ${err.message}`);
  }
}

main();
