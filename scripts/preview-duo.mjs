// Isolated preview. Serves only build artifacts, never the project directory.
// Two origins keep test sessions, drafts and IndexedDB fully independent.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { transform } from 'esbuild';
import { db,users,methods,call } from '../tests/pair-db.mjs';
import { jsFiles } from './browser-sources.mjs';

const host='127.0.0.1';
const port=Number(process.argv[2]||4219);
if (!Number.isInteger(port)||port<1024||port>65533) throw Error('Invalid preview port');
const origin=i=>'http://'+host+':'+(port+i+1);
const hub=origin(-1);
const read=f=>fs.readFileSync(f,'utf8');
const appRoot=path.resolve('output/phase2/app');
if (!fs.existsSync(appRoot+'/bundle.js')) throw Error('Run npm run preview:duo to build the preview first.');
const get=(i,name,args)=>call(users[i],name,args);
const [{couple_id:cid}]=await get(0,'ours_create_couple',{p_name:'我们的双人演示'});
const [{invite_code}]=await get(0,'ours_create_invite',{p_couple_id:cid});
await get(1,'ours_accept_invite',{p_token:invite_code});
const push=(i,key,value)=>get(i,'ours_push_record',{p_couple_id:cid,p_record_key:key,p_payload:value,p_base_version:0,p_mutation_id:crypto.randomUUID(),p_notify:false});
const at=new Date().toISOString(),date=new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Shanghai'});
await push(0,'ours-profile-v1',{myName:'小满',herName:'阿禾',relationshipStart:'2025-05-20',updatedAt:at});
await push(1,'ours-supper-last-order-v2',{stage:'sent',number:'NO. 0520',createdAt:at,cook:'owner',requestedBy:'member',
  items:[{id:'pasta',name:'松露奶油意面',quantity:2,price:0}],mealTime:'18:30',note:'多一点蘑菇，好吗？',total:0});
await push(0,'ours-daily-notes-v1',[{id:crypto.randomUUID(),by:'owner',text:'沿着河边走回家吧，今天的晚霞一定很好看。',date,createdAt:at,updatedAt:at}]);

const tokens=[crypto.randomUUID(),crypto.randomUUID()];
const photos=new Map();
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.webmanifest':'application/manifest+json','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg',
  '.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2','.ico':'image/x-icon','.txt':'text/plain'};
const cfg='window.OURS_CLOUD_CONFIG=Object.freeze({url:location.origin,anonKey:"local-preview-not-a-cloud-key",coupleBucket:"sample"});';
const source=jsFiles.filter(f=>f!=='notification-center.js').map(f=>{
  if (f==='cloud-config.js') return cfg;
  if (f==='app.js') return read(f).replace('    registerServiceWorker();','');
  if (f==='store.js') return read(f)+'\n;window.initDemo(window.OURS_DEVICE);';
  return read(f);
}).join('\n;\n');
if (/supabase\.co/.test(source)) throw Error('Refusing to load remote configuration');
const script=(await transform(source,{loader:'js',target:'es2020',charset:'utf8',minify:true})).code;
function session(i) {
  const demo={id:users[i],email:['man','he'][i]+'@example.invalid'};
  const session={access_token:tokens[i],user:demo};
  const key='ours-cloud-session-v1', settings='ours-cloud-settings-v1';
  const initial={scope:users[i]+'/'+cid,syncEnabled:true,autoSync:true,notificationBaselineReady:false};
  return '(' + function start({key,session,settings,initial}){
    localStorage.setItem(key,JSON.stringify(session));
    window.initDemo=device=>{
      if(!device.getItem(settings)) device.setItem(settings,JSON.stringify(initial));
    };
    document.addEventListener('DOMContentLoaded',()=>{
      document.querySelector('#appNotificationsButton').onclick=()=>document.querySelector('#openReminders').click();
      document.querySelector('.app-promo')?.setAttribute('hidden','');
      // Never present a real login prompt inside a mock account.
      document.addEventListener('click',e=>{
        if (!e.target.closest('[data-cloud-action=logout]')) return;
        e.preventDefault(); e.stopImmediatePropagation();
        window.OURS_APP.showToast('这是本机演示账号，关闭预览即可退出。');
      },true);
    });
  }.toString()+')('+JSON.stringify({key,session,settings,initial})+');\n';
}
const paired=read('_site/index.html').replace('<title>OURS','<title>双人演示 · OURS');
const scriptByPhone=tokens.map((_,i)=>session(i)+script);
const limit=16*1024*1024;
async function content(req){
  const chunks=[];
  let size=0;
  for await (const c of req) {
    size+=c.length;
    if(size>limit) throw Error('文件过大');
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function serve(i){
  const own=origin(i),demo=i>=0;
  return http.createServer(async(req,res)=>{
    const reply=(body,type='application/json; charset=utf-8',status=200)=>{
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'self'; connect-src 'self'; object-src 'none'; img-src 'self' blob: data:; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'self' "+hub+"; frame-src 'self' "+origin(0)+' '+origin(1)});
      res.end(body);
    };
    const json=(value,status)=>reply(JSON.stringify(value),undefined,status);
    const deny=()=>json({},403);
    const miss=()=>json({},404);
    if(req.headers.host!==own.slice(7)) return deny();
    if(req.headers.origin && req.headers.origin!==own && req.headers.origin!==hub) return deny();
    if(req.method!=='GET' && req.method!=='POST') return deny();
    try{
      const url=new URL(req.url,own), route=decodeURIComponent(url.pathname);
      if(url.origin!==own || route.includes('\\') || route.includes('\0'))return deny();
      if(!demo && ['/','/preview.html','/preview.css','/preview.js'].includes(route)){
        if (req.method!=='GET') return deny();
        const ext=path.extname(route)||'.html';
        return reply(read('scripts/preview-duo'+ext),mime[ext]);
      }
      if(demo) {
        if(route==='/'||route==='/index.html') return reply(paired,mime['.html']);
        if(route==='/bundle.js') return reply(scriptByPhone[i],mime['.js']);
        if(route==='/service-worker.js')return miss();
        if(route.startsWith('/storage/v1/demo/')){
          const photo=photos.get(route.split('/').at(-1));
          if(!photo || url.searchParams.get('ticket')!==photo.ticket) return miss();
          return reply(photo.data,photo.type);
        }
        if(req.method==='POST'){
          if(req.headers.authorization!=='Bearer '+tokens[i] || req.headers.origin!==own)return deny();
          const name=route.split('/').at(-1);
          if(route.startsWith('/rest/v1/rpc/') && Object.hasOwn(methods,name)) {
            const args=JSON.parse((await content(req)).toString('utf8'));
            if (name!=='ours_my_couple' && (!methods[name].includes('p_couple_id') || args.p_couple_id!==cid)) return deny();
            const rows=await get(i,name,args);
            if(name==='ours_list_records' && url.searchParams.has('select')) return json(rows.map(({record_key,version})=>({record_key,version})));
            return json(rows);
          }
          if(route==='/storage/v1/object/sample/'+cid+'/'+name){
            if(!/^[a-z0-9-]{1,140}$/i.test(name) || name.startsWith('draft-photo-'))return deny();
            const type=req.headers['content-type'];
            if(!/^image\/(jpeg|png|gif|webp|heic|heif)$/i.test(type))return deny();
            const data=await content(req);
            if([...photos.values()].reduce((n,p)=>n+p.data.length,0)+data.length>100*1024*1024) return json({},413);
            photos.set(name,{data,type,ticket:crypto.randomUUID()});
            return json({});
          }
          if(route==='/storage/v1/object/sign/sample/'+cid+'/'+name && photos.has(name)){
            return json({signedURL:'demo/'+name+'?ticket='+photos.get(name).ticket});
          }
          return miss();
        }
      }
      if(!demo&&!route.startsWith('/app/'))return miss();
      const file=(demo?route.slice(1):route.slice(5))||'index.html';
      const resolved=path.resolve(appRoot,file);
      const type=mime[path.extname(file).toLowerCase()];
      if (!type || !resolved.startsWith(appRoot+path.sep) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) return miss();
      reply(await fs.promises.readFile(resolved),type);
    }catch(e){json({message:e.message},400);}
  });
}
const servers=[-1,0,1].map(serve);
for(const [i,server] of servers.entries()) await new Promise((resolve,reject)=>{
  server.once('error',reject);
  server.listen(port+i,host,resolve);
});
console.log('OURS local preview '+hub+'/');
export async function stopPreview(){
  servers.forEach(s=>s.close());
  await db.close();
}
for(const event of ['SIGINT','SIGTERM'])process.once(event,async()=>{
  await stopPreview();
  process.exit(0);
});
