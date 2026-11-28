import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve, extname, sep} from 'node:path';
import {Readable} from 'node:stream';
import voiceWorker from '../worker/index.js';

const root = resolve('dist/client');
const mime = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.wasm':'application/wasm','.mp3':'audio/mpeg'};
const port = Number(process.env.PORT || 4178);
http.createServer(async (req, res) => {
  try {
    // Trusted local reverse proxy terminates TLS for a physical phone rehearsal.
    const proto = req.headers['x-forwarded-proto'] === 'https' ? 'https' : 'http';
    const url = new URL(req.url, proto + '://' + req.headers.host);
    if (['/api/coach/session', '/api/arcade/session', '/api/inworld/ice', '/api/inworld/session'].includes(url.pathname)) {
      const init = {method:req.method, headers:req.headers};
      if (req.method === 'POST') Object.assign(init, {body:Readable.toWeb(req), duplex:'half'});
      const result = await voiceWorker.fetch(new Request(url, init), process.env);
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(await result.text());
      return;
    }
    const name = decodeURIComponent(url.pathname);
    const file = resolve(root, '.' + (name === '/' ? '/index.html' : name));
    if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    const policy = ['/','/index.html','/football-coach.html'].includes(name) ? 'camera=(self), microphone=(self)' : 'camera=(self), microphone=()';
    res.writeHead(200, {'Content-Type':mime[extname(file)] || 'application/octet-stream','Cache-Control':'no-cache','Permissions-Policy':policy,'X-Content-Type-Options':'nosniff'});
    res.end(data);
  } catch { res.writeHead(404).end('Not found'); }
}).listen(port, '127.0.0.1', () => console.log('Local: http://127.0.0.1:' + port));
