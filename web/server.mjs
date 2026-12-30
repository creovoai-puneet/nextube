import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(__dirname, 'dist');
const PORT = Number(process.env.PORT || 8080);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};

const UPSTREAM_API = (process.env.NEXTUBE_UPSTREAM_API || 'https://nextube-api.onrender.com').replace(/\/+$/, '');

const server = http.createServer(async (req, res) => {
  const rawUrl = req.url || '/';
  const rawPath = decodeURIComponent(rawUrl.split('?')[0]);

  if (rawPath === '/api' || rawPath.startsWith('/api/')) {
    try {
      const targetUrl = `${UPSTREAM_API}${rawUrl}`;
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const fwdHeaders = {};
      for (const [k, v] of Object.entries(req.headers)) {
        if (!v || k === 'host' || k === 'connection' || k === 'content-length') continue;
        fwdHeaders[k] = Array.isArray(v) ? v.join(', ') : v;
      }
      const upstream = await fetch(targetUrl, {
        method: req.method || 'GET',
        headers: fwdHeaders,
        body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
      });
      const outHeaders = {};
      upstream.headers.forEach((v, k) => {
        if (k !== 'content-encoding' && k !== 'transfer-encoding') outHeaders[k] = v;
      });
      res.writeHead(upstream.status, outHeaders);
      const buf = Buffer.from(await upstream.arrayBuffer());
      res.end(buf);
    } catch (err) {
      res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Upstream API unreachable', detail: String(err?.message || err) }));
    }
    return;
  }

  const safeRel = path.normalize(rawPath).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, safeRel === '/' ? 'index.html' : safeRel);

  if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
    filePath = path.join(filePath, 'index.html');
  }
  if (!fs.existsSync(filePath) || !filePath.startsWith(DIST_DIR)) {
    filePath = path.join(DIST_DIR, 'index.html');
  }

  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME[ext] || 'application/octet-stream';
  const cacheControl = filePath.includes(`${path.sep}assets${path.sep}`)
    ? 'public, max-age=31536000, immutable'
    : 'public, max-age=300';

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(filePath).pipe(res);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`NEXTUBE web serving on 0.0.0.0:${PORT}`);
});
