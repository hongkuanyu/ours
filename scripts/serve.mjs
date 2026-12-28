import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
const preview = process.argv.includes('--preview');
const root = preview ? path.resolve('output/pwa') : process.cwd();
const port = Number(process.argv[2] || 4192);
const types = { '.webp':'image/webp', '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.mjs':'application/javascript; charset=utf-8', '.css':'text/css; charset=utf-8', '.json':'application/json; charset=utf-8', '.webmanifest':'application/manifest+json; charset=utf-8', '.svg':'image/svg+xml', '.png':'image/png', '.jpg':'image/jpeg', '.jpeg':'image/jpeg', '.ico':'image/x-icon' };
http.createServer((req,res)=>{
  if (preview && !['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host)) {
    res.writeHead(403); res.end('Loopback only'); return;
  }
  let relative;
  try {
    const url=new URL(req.url,'http://127.0.0.1');
    relative=decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
  } catch { res.writeHead(400); res.end('Bad request'); return; }
  if(relative.includes('\0')) { res.writeHead(400); res.end('Bad request'); return; }
  let file=path.resolve(root,relative);
  if(!file.startsWith(root+path.sep)&&file!==root){res.writeHead(403);res.end('Forbidden');return}
  if(fs.existsSync(file)&&fs.statSync(file).isDirectory())file=path.join(file,'index.html');
  fs.readFile(file,(error,data)=>{
    if(error){res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');return}
    res.writeHead(200,{'Content-Type':types[path.extname(file).toLowerCase()]||'application/octet-stream','Cache-Control':'no-store'});
    res.end(data);
  });
}).listen(port,'127.0.0.1',()=>console.log(`OURS ${preview?'preview':'source'} server: http://127.0.0.1:${port}/`));