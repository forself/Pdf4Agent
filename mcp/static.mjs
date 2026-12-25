import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {inside} from './paths.mjs';

const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.wasm':'application/wasm','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.svg':'image/svg+xml','.otf':'font/otf','.ttf':'font/ttf','.woff2':'font/woff2','.gz':'application/gzip','.xml':'application/xml','.txt':'text/plain; charset=utf-8'};
const allowed=new Set(['api','js','vendor','fonts','lib','css','assets','knowledge']);
export async function serveAssets(root){
  root=await fs.realpath(root);
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cross-Origin-Opener-Policy','same-origin');res.setHeader('Cross-Origin-Embedder-Policy','require-corp');res.setHeader('Cross-Origin-Resource-Policy','same-origin');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
    // This server is an ephemeral internal engine endpoint, never a workspace file server.
    if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return;}
    try{
      const expected=`127.0.0.1:${server.address().port}`;
      if(req.headers.host!==expected||/^https?:\/\//i.test(req.url))throw 0;
      const pathname=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);
      const parts=pathname.split('/').filter(Boolean);
      if(!parts.length||!allowed.has(parts[0])||parts.some(p=>p==='..'||p==='.'||p.startsWith('.')||p.includes('\\')||p.includes('\0'))||parts[0]==='vendor'&&parts[1]==='office-full'&&/^(soffice\.(js|wasm|data)|soffice\.data\.js\.metadata)$/.test(parts.at(-1)))throw 0;
      let filename=root;
      for(const part of parts){filename=path.join(filename,part);const s=await fs.lstat(filename);if(s.isSymbolicLink())throw 0;}
      if(!inside(root,await fs.realpath(filename))||!(await fs.stat(filename)).isFile())throw 0;
      const bytes=await fs.readFile(filename);res.setHeader('Content-Type',types[path.extname(filename)]||'application/octet-stream');res.setHeader('Content-Length',bytes.length);res.writeHead(200);res.end(req.method==='HEAD'?undefined:bytes);
    }catch{res.writeHead(404);res.end('Not found');}
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return {server,origin:`http://127.0.0.1:${server.address().port}`,close:()=>new Promise(resolve=>server.close(resolve))};
}
