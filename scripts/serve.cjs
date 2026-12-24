'use strict';
// Serve only the entry point and the JS/CSS it explicitly references.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const entry = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const offline = process.argv[3] === '--offline';
const version = require('../package.json').version.replace(/\.0$/, '');
const files = new Set(['/', '/index.html']);
for (const m of entry.matchAll(
  /(?:src|href)="((?:src|design)\/[\w.-]+\.(?:js|css))(?:\?v=[\d.]+)?"/g,
))
  if (!offline) files.add('/' + m[1]);
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript' };
const server = http.createServer((req, res) => {
  const key = req.url.split('?')[0];
  if (!['GET', 'HEAD'].includes(req.method) || !files.has(key)) {
    res.writeHead(404).end();
    return;
  }
  const file = offline
    ? '../World-Lab-v' + version + '.html'
    : key === '/'
      ? 'index.html'
      : key.slice(1);
  fs.readFile(path.join(root, file), (error, bytes) => {
    if (error) return res.writeHead(404).end();
    res.writeHead(200, {
      'Content-Type': types[path.extname(file)] + '; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  });
});
server.listen(Number(process.argv[2] ?? 4173), '127.0.0.1', () =>
  console.log(`World Lab http://127.0.0.1:${server.address().port}/`),
);
