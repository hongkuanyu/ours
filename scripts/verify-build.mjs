import fs from 'node:fs';
import zlib from 'node:zlib';
const errors=[];
const html=fs.readFileSync('_site/index.html','utf8');
const worker=fs.readFileSync('_site/service-worker.js','utf8');
for(const file of ['_site/index.html','_site/bundle.css','_site/bundle.js','_site/service-worker.js','_site/manifest.webmanifest']) if(!fs.existsSync(file)) errors.push(`Missing build asset: ${file}`);
if(!html.includes('href="bundle.css"')) errors.push('bundle.css missing from built HTML');
if(!html.includes('src="bundle.js"')) errors.push('bundle.js missing from built HTML');
for(const source of ['styles.css','app.js','features.js','cloud-sync.js','notification-center.js']) if(html.includes(source)) errors.push(`Source asset remained in build: ${source}`);
if(!/const CACHE_NAME = 'ours-supper-[a-f0-9]{10}';/.test(worker)) errors.push('Service worker cache name is not content-addressed');
for(const token of ['./bundle.css','./bundle.js','./manifest.webmanifest']) if(!worker.includes(token)) errors.push(`Service worker shell missing ${token}`);
if(worker.includes("'./app.js'")||worker.includes("'./styles.css'")) errors.push('Service worker still precaches source assets');
const sizes={};for(const file of ['_site/index.html','_site/bundle.css','_site/bundle.js','_site/service-worker.js']){const b=fs.readFileSync(file);sizes[file]= {bytes:b.length,gzip:zlib.gzipSync(b,{level:9}).length}}
console.log(JSON.stringify({errors,sizes},null,2));process.exitCode=errors.length?1:0;