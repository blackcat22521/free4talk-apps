// Local test bench.
//   node dev/server.js
//   open http://localhost:6969/            (fake Free4Talk room with 3 players)
//   open http://localhost:6969/?app=other  (another app folder of this repo)
//
// The repo is served on :3456 and the fake host on :6969: the origins that
// word-chain/assets/f4t.js expects in dev mode.
const http = require('http');
const fs = require('fs');
const path = require('path');

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function serve(root) {
  return (req, res) => {
    let file = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (file.endsWith('/')) file += 'index.html';
    file = path.join(root, file);
    if (!file.startsWith(root)) {
      res.writeHead(403);
      return res.end();
    }
    fs.readFile(file, (err, body) => {
      if (err) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(body);
    });
  };
}

http.createServer(serve(path.resolve(__dirname, '..'))).listen(3456);
http.createServer(serve(__dirname)).listen(6969, () => console.log('Open http://localhost:6969/'));
