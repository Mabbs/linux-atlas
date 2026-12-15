#!/usr/bin/env node
/*
 * Tiny zero-dependency static server for the built atlas (dist/).
 * Optional local preview convenience only — GitHub Pages serves the real site.
 *
 *   npm run build
 *   node server.mjs            # http://127.0.0.1:4173
 *   PORT=8080 HOST=0.0.0.0 node server.mjs
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

if (!fs.existsSync(path.join(DIST, 'index.html'))) {
  console.error('dist/index.html not found. Run `npm run build` first.');
  process.exit(1);
}

function safeResolve(urlPath) {
  const clean = path.posix.normalize(urlPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const abs = path.join(DIST, clean);
  if (!abs.startsWith(DIST)) return null;
  return abs;
}

function send(res, status, headers, body) {
  res.writeHead(status, headers);
  res.end(body);
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(res, 405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' }, 'Method Not Allowed');
  }
  let urlPath;
  try { urlPath = decodeURIComponent((req.url || '/').split('?')[0]); } catch { return send(res, 400, {}, 'Bad Request'); }

  let target = safeResolve(urlPath);
  if (!target) return send(res, 400, { 'Content-Type': 'text/plain; charset=utf-8' }, 'Bad path');

  let stat = null;
  try { stat = fs.statSync(target); } catch { /* not found yet */ }

  // Directory -> its index.html
  if (stat && stat.isDirectory()) {
    target = path.join(target, 'index.html');
    try { stat = fs.statSync(target); } catch { stat = null; }
  }

  if ((!stat || !stat.isFile()) && !path.extname(urlPath)) {
    // SPA fallback (hash routing means most deep links are just /)
    target = path.join(DIST, 'index.html');
    try { stat = fs.statSync(target); } catch { stat = null; }
  }
  if (!stat || !stat.isFile()) {
    return send(res, 404, { 'Content-Type': 'text/plain; charset=utf-8' }, '404 Not Found');
  }

  const ext = path.extname(target).toLowerCase();
  const rel = path.relative(DIST, target).split(path.sep).join('/');
  const isHashed = rel.startsWith('assets/') && /-[A-Za-z0-9_-]{8,}\./.test(rel);
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': stat.size,
    'Cache-Control': isHashed ? 'public, max-age=31536000, immutable' : 'no-cache',
    'Last-Modified': stat.mtime.toUTCString(),
    'X-Content-Type-Options': 'nosniff',
  };
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(target).on('error', () => res.destroy()).pipe(res);
});

server.on('error', (err) => {
  console.error('[server]', err.message);
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log(`\n  MAYX//LINUX 桌面架构观测站 — local preview`);
  console.log(`  ──────────────────────────────────────────`);
  console.log(`  Local       http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}/`);
  console.log(`  Upstream    https://mabbs.github.io/linux/  (真实启动 · 原版终端)`);
  console.log(`  Serving     ${DIST}\n`);
});
