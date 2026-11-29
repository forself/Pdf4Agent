import { createServer } from 'node:http';
import { readFile, stat, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { spawn } from 'node:child_process';
const root = await realpath(fileURLToPath(new URL('../', import.meta.url)));
const types = { '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json', '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.ttf':'font/ttf','.otf':'font/otf', '.wasm':'application/wasm', '.pdf':'application/pdf', '.md':'text/plain; charset=utf-8', '.zip':'application/zip' };
const server = createServer(async (req, res) => {
  try {
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) { res.writeHead(405,{Allow:'GET, HEAD, OPTIONS'}).end(); return; }
    if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host || '')) { res.writeHead(403).end(); return; }
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    if (/[\\:\x00]/.test(pathname) || /\/(?:node_modules|\.git|\.env(?:\.[^/]*)?)(?:\/|$)/i.test(pathname)) { res.writeHead(403).end(); return; }
    const target = await realpath(path.resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname)));
    if (!target.startsWith(root + path.sep)) {
      res.writeHead(403).end(); return;
    }
    if (!(await stat(target)).isFile()) { res.writeHead(404).end(); return; }
    const publicAPI = pathname.startsWith('/api/');
    const cors = publicAPI ? {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET, HEAD, OPTIONS'} : {};
    if (req.method === 'OPTIONS') { res.writeHead(204,cors).end(); return; }
    const content=req.method === 'HEAD' ? null : await readFile(target);
    res.writeHead(200, { ...cors, 'Content-Type': types[path.extname(target)] || 'application/octet-stream', 'Cache-Control':'no-cache', 'X-Content-Type-Options':'nosniff',
      'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','Cross-Origin-Resource-Policy':publicAPI?'cross-origin':'same-origin' });
    res.end(content);
  } catch {
    if(!res.headersSent)res.writeHead(404).end('Not found');
    else res.destroy();
  }
});
server.on('error', error => { console.error(error.code === 'EADDRINUSE' ? 'Port is in use. Open the existing toolbox at http://127.0.0.1:' + (process.env.PORT || 8095) + ' or set PORT to another number.' : error.message); process.exitCode=1; });
server.listen(Number(process.env.PORT || (process.argv.includes('--open') ? 0 : 8095)), '127.0.0.1', () => {
  const url='http://127.0.0.1:' + server.address().port;
  console.log('Pdf4Agent: '+url+'\nClose this window or press Ctrl+C to stop. Core tools run offline; full Office needs an initial provider download.');
  if(process.argv.includes('--open')){
    const command=process.platform==='win32'?'explorer.exe':process.platform==='darwin'?'open':'xdg-open';
    const child=spawn(command,[url],{stdio:'ignore',detached:true});child.on('error',()=>console.log('Open '+url+' in your browser.'));child.unref();
  }
});
