import fs from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';
const read=f=>fs.readFileSync(f,'utf8');
const source=read('index.html');
const scriptPaths=[...source.matchAll(/<script src="([^"]+)" defer>/g)].map(m=>m[1]);
const skip=new Set(['notification-center.js','cloud-config.js','node_modules/qrcode-generator/dist/qrcode.js']);
const script=scriptPaths.filter(p=>!skip.has(p)).map(p=>read(p==='cloud-sync.js'?'scripts/preview-local.js':p)).join('\n;\n')
  .replaceAll('navigator.serviceWorker','voidServiceWorker')
  .replace('function registerServiceWorker() {','function registerServiceWorker() { return;');
// Reuse the original primary profile storage. Keep secondary data untouched.
const localAdapter=`
const previewKey=k=>'ours-preview:'+(['ours-diary-drafts-v1','ours-form-drafts-v1','ours-order-draft-v1','ours-supper-cart-v2','ours-gifts-v1'].includes(k)?'owner:':'')+k;
const previewStore={getItem:k=>window.localStorage.getItem(previewKey(k)),setItem:(k,v)=>window.localStorage.setItem(previewKey(k),v),removeItem:k=>window.localStorage.removeItem(previewKey(k))};
window.OURS_PREVIEW_STORAGE={...previewStore,keyFor:previewKey,dbName:'ours-local-media'};
const voidServiceWorker=undefined;
`;
const js=(await transform(localAdapter+script.replace(/\blocalStorage\./g,'previewStore.'),{loader:'js',charset:'utf8',minify:true,target:'es2020'})).code;
const zip=read('_site/assets/zip-core.min.js');
const types={'.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg'};
function embed(s) {
  return s.replace(/(?:\.\/)?assets\/(?:menu\/)?[\w-]+\.(?:webp|png|jpg|svg)/g,m=>'data:'+types[path.extname(m)]+';base64,'+fs.readFileSync(m).toString('base64'));
}
let html=read('_site/index.html').replace(/<link rel="manifest"[^>]+>/,'').replace(/<script src="bundle.js" defer><\/script>/,'')
  .replace('<link rel="stylesheet" href="bundle.css" />',()=>'<style>'+read('_site/bundle.css')+'</style>')
  .replace('<meta charset="UTF-8" />','<meta charset="UTF-8" /><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; connect-src \'none\'; script-src \'unsafe-inline\' blob:; img-src data: blob:; style-src \'unsafe-inline\'; font-src data:; worker-src blob:; form-action \'none\'"/>')
  .replace('</body>',()=>'<script>'+zip.replace(/<\/script/gi,'<\\/script')+'</script><script>'+js.replace(/<\/script/gi,'<\\/script')+'</script></body>');
html=embed(html).replaceAll('备份与安装','数据备份').replaceAll('导入、导出与更新','导入和导出').replaceAll('开启同步后双方可见','此预览不会上传').replaceAll('开启同步的双方都能读到','仍只保存在本机');
if(html.includes('supabase.co')||html.includes('ours_push_record'))throw Error('Cloud code in preview');
const file=path.resolve(process.argv[2]||'output/OURS-本地预览.html');
fs.writeFileSync(file,html);
console.log(file,Buffer.byteLength(html));
