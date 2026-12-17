// Run after npm run build. Static files and Supabase Auth are intercepted locally.
// Membership, invitations, record versions and sync timestamps use the project SQL.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import jsQR from 'jsqr';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const db = new PGlite({ extensions: { pgcrypto } });
const schema = fs.readFileSync('supabase/schema.sql','utf8');
const section = (a,b) => schema.slice(schema.indexOf(a),schema.indexOf(b, schema.indexOf(a)+1));
const migration = fs.readFileSync('supabase/migrations/202612170001_pair_status.sql','utf8');
const users = [crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
await db.exec(`create role authenticated; create role anon; create schema auth;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql as
'select current_setting(''test.uid'',true)::uuid';
insert into auth.users values ${users.map(id => "('" + id + "')").join(',')};
` + schema.slice(0,schema.indexOf('create or replace function public.ours_push_record'))
  + section('create or replace function public.ours_list_records','-- ===== Activity')
  + section('drop function if exists public.ours_push_record','create or replace function public.ours_get_notification_preferences'));
await db.exec(migration);
await db.exec(migration);
const methods = {
  ours_my_couple: [], ours_create_couple: ['p_name'], ours_create_invite:['p_couple_id'],
  ours_accept_invite: ['p_token'], ours_pair_status:['p_couple_id','p_synced'],
  ours_push_record:['p_couple_id','p_record_key','p_payload','p_base_version','p_mutation_id','p_notify'],
  ours_list_photos:['p_couple_id'], ours_list_records:['p_couple_id']
};
async function call(id, name, args) {
  const params = methods[name].map(k => k === 'p_payload' ? JSON.stringify(args[k]) : args[k]);
  return db.transaction(async tx => {
    await tx.query("select set_config('test.uid', $1, true)",[id]);
    await tx.exec('set local role authenticated');
    const result = await tx.query('select * from public.'+name+'('+params.map((_,i)=>'$'+(i+1)).join(',')+')',params);
    return result.rows;
  });
}
const browser = await chromium.launch({ executablePath:process.env.CHROME_BIN || undefined });
const root = 'http://127.0.0.1:4192/ours/';
const errors = [];
const photosFail = new Set();
const shots = 'output/pairing';
fs.mkdirSync(shots,{recursive:true});
async function device(index, width) {
  const page = await browser.newPage({viewport:{width,height:844},serviceWorkers:'block'});
  page.setDefaultTimeout(6000);
  const id=users[index];
  page.on('pageerror', err => { errors.push(err.message); console.error(err.message); });
  await page.route('**/*', async route => {
    const req=route.request(), url=new URL(req.url()), path=url.pathname;
    if (req.url().startsWith(root)) {
      const file='_site/'+(path.slice('/ours/'.length)||'index.html');
      return fs.existsSync(file) ? route.fulfill({path:file}) : route.abort();
    }
    if (!url.hostname.endsWith('.supabase.co')) return route.abort();
    const reply=(data,status=200)=>route.fulfill({status, json:data, headers:{'access-control-allow-origin':'*'}});
    if (path.startsWith('/auth/v1/')) {
      if (path.endsWith('/logout')) return reply({});
      return reply({access_token:'test'+index,expires_in:3600,user:{id,email:`user${index}@example.org`}});
    }
    const rpc=path.split('/').at(-1);
    if (!Object.hasOwn(methods,rpc)) return reply([]);
    if (rpc==='ours_list_photos' && photosFail.has(index)) return reply({message:'测试照片失败'},500);
    assert.equal(req.headers().authorization,'Bearer test'+index);
    try { return await reply(await call(id,rpc,req.postDataJSON())); }
    catch(e) { console.error(rpc,e.message); return reply({message:e.message},400); }
  });
  return page;
}
const action=(page,key)=>page.locator(`[data-cloud-action="${key}"]`).click();
const idle=page=>page.waitForSelector('#cloudBody[aria-busy="false"]');
async function login(page, index) {
  await page.fill('#cloudEmail',`user${index}@example.org`);
  await page.fill('#cloudPassword','phone-test');
  await page.click('#cloudAuthForm button[type="submit"]');
  await idle(page);
}
async function snap(page, name) {
  await page.waitForTimeout(480);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth),true,name);
  await page.screenshot({path:shots+'/'+name+'.png'});
}
let chef, guest;
try {
  chef=await device(0,390);
  await chef.goto(root+'#/us/cloudSync');
  await snap(chef,'login');
  await login(chef,0);
  await action(chef,'create-couple');
  await idle(chef);
  await chef.waitForSelector('#cloudQR svg');
  assert.equal(await chef.textContent('#cloudStatusBadge'),'等待对方加入');
  await snap(chef,'invite');
  const pixels=await chef.locator('#cloudQR svg').evaluate(async svg=>{
    const img=new Image();
    img.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(new XMLSerializer().serializeToString(svg));
    await img.decode();
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=424;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(img,0,0,424,424);
    return Array.from(ctx.getImageData(0,0,424,424).data);
  });
  const link=jsQR(new Uint8ClampedArray(pixels),424,424)?.data;
  assert.ok(link?.startsWith(root+'#/join/'));
  const token=link.split('/').at(-1);
  const cid=(await call(users[0],'ours_my_couple',{}))[0].couple_id;
  const state=async i=>(await call(users[i],'ours_pair_status',{p_couple_id:cid,p_synced:false}))[0];
  assert.ok((await state(0)).my_last_sync_at);
  assert.equal((await state(0)).partner_joined_at,null);
  await assert.rejects(state(2),/ACCESS_DENIED/);
  guest=await device(1,320);
  await guest.goto(link);
  assert.equal(guest.url(),root+'#/us/cloudSync');
  await guest.reload();
  await action(guest,'toggle-auth');
  await login(guest,1);
  await snap(guest,'confirm');
  photosFail.add(1);
  await action(guest,'join-couple');
  await idle(guest);
  await action(chef,'refresh-pair');
  await idle(chef);
  assert.equal(await chef.textContent('#cloudStatusBadge'),'已配对');
  assert.match(await chef.textContent('#partnerSync'),/已加入.*尚未同步/);
  assert.equal(await chef.locator('#cloudQR').count(),0);
  assert.equal((await state(0)).partner_last_sync_at,null);
  await assert.rejects(call(users[2],'ours_accept_invite',{p_token:token}),/INVITE_INVALID_OR_EXPIRED/);
  photosFail.clear();
  await action(guest,'sync');
  await idle(guest);
  assert.ok((await state(0)).partner_last_sync_at);
  await action(chef,'refresh-pair');
  await idle(chef);
  assert.match(await chef.textContent('#partnerSync'),/已加入.*最近同步/);
  await snap(chef,'paired');
  await action(guest,'open-life');
  await guest.waitForSelector('.dish-add');
  assert.equal(await guest.textContent('#appViewTitle-life'),'我的菜单');
  await snap(guest,'menu');
  await guest.locator('.dish-add').first().click();
  await guest.click('[data-app-action="order"]');
  await guest.fill('#orderNote','少放辣椒');
  await guest.click('#submitOrder');
  await guest.waitForFunction(()=>window.OURS_CLOUD.getStatus().queue===0&&!window.OURS_CLOUD.getStatus().syncing);
  await action(chef,'sync');
  await idle(chef);
  await action(chef,'open-life');
  assert.equal(await chef.textContent('#appViewTitle-life'),'我的厨房');
  assert.match(await chef.textContent('.table-order'),/少放辣椒/);
  await snap(chef,'kitchen');
  await chef.locator('.table-recipes button').first().click();
  await chef.waitForSelector('#dishModalTitle:visible');
  await chef.reload();
  await chef.waitForSelector('.table-recipes button');
  await chef.goto(root+'#/today');
  await chef.reload();
  await chef.waitForSelector('[data-table-role="chef"]');
  await snap(chef,'home');
  await guest.goto(root+'#/us');
  await guest.reload();
  await guest.waitForSelector('[data-table-role="guest"]');
  await guest.waitForSelector('#cloudStatusBadge:has-text("已配对")');
  await snap(guest,'member');
  assert.doesNotMatch(await guest.innerText('#cloudSync'),/尚未登录/);
  const stranger = await device(2,375);
  await stranger.goto(root+'#/us');
  await login(stranger,2);
  await action(stranger,'enter-code');
  await stranger.fill('#cloudInviteCode',link);
  await action(stranger,'join-couple');
  await idle(stranger);
  assert.match(await stranger.innerText('#cloudFeedback'),/过期或已用过/);
  await stranger.close();
  await guest.goto(root+'#/today');
  await guest.click('[data-app-action="menu"]:visible');
  await guest.waitForSelector('#menu:visible');
  for (const width of [320,375,390,430,768,1440]) {
    await guest.setViewportSize({width,height:812});
    await guest.waitForTimeout(100);
    assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'menu overflow '+width);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: QR decode, pending invite, signup, roles, membership, denied third user, replay, failed photo sync, timestamps, order receipt, reload');
} catch(error) {
  for (const page of [chef,guest].filter(Boolean)) {
    console.log(await page.locator('#cloudSync').innerText().catch(()=>''),await page.evaluate(()=>window.OURS_CLOUD?.getStatus()));
    await page.screenshot({path:shots+'/error-'+(page===chef?'chef':'guest')+'.png'});
  }
  throw error;
} finally { await browser.close(); await db.close(); }
