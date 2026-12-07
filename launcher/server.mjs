// A small local web server for the Coding_Projects folder.
//
// Games such as Sell Machine load their own files with fetch(), which browsers block for
// file:// pages, so everything has to be served over HTTP. This server:
//   - serves the folder it is given (and nothing outside it; dot-folders like .git are hidden)
//   - answers /launcher/games.json by scanning the game folders right then, so an edited
//     info.json shows up on the next reload
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { scanGames, serialize } from './scan.mjs';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'Cache-Control': 'no-store', ...headers });
  res.end(body);
}

function sendText(res, status, text) {
  send(res, status, text + '\n', { 'Content-Type': 'text/plain; charset=utf-8' });
}

export function createLauncherServer(root) {
  return http.createServer(async (req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return sendText(res, 405, 'Method not allowed');
      }

      const url = new URL(req.url, 'http://localhost');
      let pathname;
      try {
        pathname = decodeURIComponent(url.pathname);
      } catch {
        return sendText(res, 400, 'Bad request');
      }

      if (pathname === '/') return send(res, 302, '', { Location: '/launcher/' });

      if (pathname === '/launcher/games.json') {
        const body = serialize(await scanGames(root));
        return send(res, 200, req.method === 'HEAD' ? '' : body, {
          'Content-Type': TYPES['.json'],
        });
      }

      // Hide dot-folders and dot-files (.git, ...) and refuse anything that tries to climb out.
      const segments = pathname.split('/').filter((s) => s !== '');
      if (pathname.includes('\0') || segments.some((s) => s.startsWith('.') || s.includes('\\'))) {
        return sendText(res, 404, 'Not found');
      }

      let file;
      try {
        file = await realpath(path.join(root, ...segments));
      } catch {
        return sendText(res, 404, 'Not found');
      }
      const relative = path.relative(await realpath(root), file);
      if (relative.startsWith('..') || path.isAbsolute(relative)) {
        return sendText(res, 403, 'Forbidden');
      }

      let info = await stat(file);
      if (info.isDirectory()) {
        if (!url.pathname.endsWith('/')) {
          // Relative links inside a game (style.css, app.js) need the trailing slash.
          return send(res, 301, '', { Location: url.pathname + '/' + url.search });
        }
        file = path.join(file, 'index.html');
        try {
          info = await stat(file);
        } catch {
          return sendText(res, 404, 'Not found');
        }
      }
      if (!info.isFile()) return sendText(res, 404, 'Not found');

      res.writeHead(200, {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Content-Length': info.size,
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') return res.end();
      createReadStream(file)
        .on('error', () => res.destroy())
        .pipe(res);
    } catch (err) {
      console.error(err);
      if (!res.headersSent) sendText(res, 500, 'Server error');
      else res.destroy();
    }
  });
}
