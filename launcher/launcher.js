// Launcher: reads games.json (written by scan.mjs, or scanned live by launch.mjs) and shows one
// card per game with its picture, name and description. Clicking a card opens the game.
(() => {
  'use strict';

  const gamesEl = document.getElementById('games');
  const noticeEl = document.getElementById('notice');
  const summaryEl = document.getElementById('summary');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // Folder and file names can contain spaces and apostrophes ("Conway's Multiverse").
  // Text from info.json is only ever set with textContent, never as HTML.
  function gameUrl(folder, file) {
    return '../' + encodeURIComponent(folder) + '/' + file.split('/').map(encodeURIComponent).join('/');
  }

  function showNotice(message, details = [], code) {
    noticeEl.replaceChildren();
    const p = el('p');
    p.append(message);
    if (code) {
      p.append(' ', el('code', '', code));
    }
    noticeEl.append(p);
    if (details.length > 0) {
      const list = el('ul');
      for (const detail of details) list.append(el('li', '', detail));
      noticeEl.append(list);
    }
    noticeEl.hidden = false;
  }

  function placeholder(name) {
    return el('div', 'placeholder', name.trim().charAt(0).toUpperCase());
  }

  function card(game) {
    const item = el('li', 'card');

    const media = el('div', 'media');
    const img = document.createElement('img');
    img.src = gameUrl(game.folder, game.image);
    img.alt = 'Screenshot of ' + game.name;
    img.loading = 'lazy';
    img.addEventListener('error', () => media.replaceChildren(placeholder(game.name)));
    media.append(img);

    const body = el('div', 'body');
    const heading = el('h2');
    const link = el('a', '', game.name);
    link.href = gameUrl(game.folder, game.entry);
    heading.append(link);
    body.append(heading, el('p', '', game.description));

    item.append(media, body);
    return item;
  }

  async function load() {
    if (location.protocol === 'file:') {
      showNotice(
        'The launcher has to be opened through a local server, not straight from the file. From the Coding_Projects folder, run',
        [],
        'node launcher/launch.mjs',
      );
      return;
    }

    let data;
    try {
      const response = await fetch('games.json', { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      data = await response.json();
    } catch (err) {
      showNotice(
        "Couldn't load the game list (" + err.message + '). From the Coding_Projects folder, run',
        [],
        'node launcher/launch.mjs',
      );
      return;
    }

    const games = Array.isArray(data.games) ? data.games : [];
    const problems = Array.isArray(data.problems) ? data.problems : [];

    summaryEl.textContent = games.length === 1 ? '1 game' : games.length + ' games';
    gamesEl.replaceChildren(...games.map(card));

    if (problems.length > 0) {
      showNotice(
        'Some folders were left out because their info.json has a problem:',
        problems.map((p) => p.folder + ': ' + p.message),
      );
    } else if (games.length === 0) {
      showNotice('No games found. Add an info.json to a game folder, then reload this page.');
    }
  }

  load();
})();
