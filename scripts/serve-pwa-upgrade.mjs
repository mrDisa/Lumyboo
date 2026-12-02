// Local-only production PWA upgrade lab; never included in the web build.
import http from 'node:http';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const [oldDirectory, newDirectory, portArgument = '5187'] = process.argv.slice(2);
if (!oldDirectory || !newDirectory) throw new Error('Usage: node scripts/serve-pwa-upgrade.mjs OLD_DIST NEW_DIST [PORT]');
const directories = { old: path.resolve(oldDirectory), current: path.resolve(newDirectory) };
const port = Number(portArgument);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid port');
let release = 'old';
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json','.webmanifest':'application/manifest+json','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.ttf':'font/ttf'};
const fixture = fileURLToPath(new URL('./fixtures/pwa-upgrade.html', import.meta.url));
http.createServer(async(req,res)=>{
 try {
  const url = new URL(req.url,`http://127.0.0.1:${port}`);
  res.setHeader('Cache-Control','no-store');
  if(url.pathname === '/__release') {
   if(req.method === 'POST') {
    if(req.headers.origin !== `http://127.0.0.1:${port}` || url.searchParams.get('release') !== 'current') {res.writeHead(403).end();return;}
    release='current';
   }
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({release}));return;
  }
  if(url.pathname === '/__qa') {res.setHeader('Content-Type','text/html; charset=utf-8');res.end(await readFile(fixture));return;}
  if(!url.pathname.startsWith('/Lumyboo/')) {res.writeHead(404).end();return;}
  const relative = decodeURIComponent(url.pathname.slice('/Lumyboo/'.length)) || 'index.html';
  const directory=directories[release];const file=path.resolve(directory,relative);
  if(!file.startsWith(directory+path.sep)) {res.writeHead(403).end();return;}
  res.setHeader('Content-Type',types[path.extname(file)]??'application/octet-stream');
  res.end(await readFile(file));
 } catch(error) {res.writeHead(error.code === 'ENOENT'?404:500).end('Unavailable');}
}).listen(port,'127.0.0.1',()=>process.stdout.write(`PWA lab: http://127.0.0.1:${port}/__qa (old release)\n`));
