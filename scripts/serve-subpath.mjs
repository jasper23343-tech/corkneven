// Minimal static server that mounts dist/ at /corkneven/ to mimic GitHub Pages project sites.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const root = join(process.cwd(), 'dist');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json' };
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.startsWith('/corkneven/')) {
    res.writeHead(404).end('not found');
    return;
  }
  let rel = url.pathname.slice('/corkneven/'.length) || 'index.html';
  rel = normalize(rel).replace(/^([.][.][\/])+/, '');
  try {
    const body = await readFile(join(root, rel));
    res.writeHead(200, { 'content-type': types[extname(rel)] ?? 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(4189, '127.0.0.1');
