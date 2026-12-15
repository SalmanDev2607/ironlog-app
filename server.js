// IronLog zero-dependency development server.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PUBLIC_DIR = __dirname;
const PUBLIC_FILES = new Set([
  '/index.html', '/privacy.html', '/standalone.html', '/manifest.webmanifest',
  '/sw.js', '/README.md', '/IRONLOG-REPAIR.md', '/assets/barbell-hero.jpg'
]);
const PUBLIC_ASSET = /^\/(?:css\/[\w-]+\.css|js\/[\w-]+\.js|icons\/[\w-]+\.(?:svg|png|ico))$/i;
const FIREBASE_ASSET = /^\/js\/vendor\/firebase-13\.5\.1\/(?:firebase-(?:app|auth|firestore-lite)\.js|(?:LICENSE|NOTICE)\.txt)$/;
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon'
};

function resolvePublicAsset(urlPath, basePath = '/') {
  if (!urlPath.startsWith(basePath)) return null;
  let asset = '/' + urlPath.slice(basePath.length);
  if (asset === '/') asset = '/index.html';
  if (asset === '/privacy') asset = '/privacy.html';
  return PUBLIC_FILES.has(asset) || PUBLIC_ASSET.test(asset) || FIREBASE_ASSET.test(asset) ? asset : null;
}

function createAppServer({ basePath = '/' } = {}) {
  return http.createServer(async (req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }

    let urlPath;
    try {
      urlPath = decodeURIComponent(req.url.split('?')[0]);
    } catch {
      res.writeHead(400).end();
      return;
    }

    const asset = resolvePublicAsset(urlPath, basePath);
    if (!asset) {
      res.writeHead(404).end();
      return;
    }

    try {
      const expected = path.join(PUBLIC_DIR, asset);
      const filename = await fs.promises.realpath(expected);
      const stat = await fs.promises.stat(filename);
      if (filename !== expected || !stat.isFile()) {
        res.writeHead(404).end();
        return;
      }
      const ext = path.extname(asset).toLowerCase();
      const refresh = ['.html', '.js', '.css', '.webmanifest'].includes(ext);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext],
        'Content-Length': stat.size,
        'Cache-Control': refresh ? 'no-cache' : 'public, max-age=86400',
        'X-Content-Type-Options': 'nosniff'
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const stream = fs.createReadStream(filename);
      stream.on('error', () => res.destroy());
      stream.pipe(res);
    } catch {
      if (!res.headersSent) res.writeHead(404).end();
      else res.destroy();
    }
  });
}

function startServer(port, host = '0.0.0.0') {
  const server = createAppServer();
  server.once('error', error => {
    if (error.code === 'EADDRINUSE' && port < 65535) {
      console.log(`Port ${port} is in use. Trying ${port + 1}.`);
      startServer(port + 1, host);
    } else {
      console.error('Server error:', error.message);
      process.exitCode = 1;
    }
  });
  server.listen(port, host, () => console.log(`IronLog is running at http://localhost:${port}/`));
}

if (require.main === module) {
  const port = Number(process.env.PORT);
  startServer(Number.isInteger(port) && port > 0 && port <= 65535 ? port : 3000, process.env.IRONLOG_HOST || '0.0.0.0');
}

module.exports = { createAppServer, resolvePublicAsset };
