// Run after npm run build. Static files and Supabase Auth are intercepted locally.
// Membership, invitations, record versions and sync timestamps use the project SQL.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { chromium } from 'playwright';
import jsQR from 'jsqr';
import {db,users,methods,call} from './pair-db.mjs';

const browser = await chromium.launch({ executablePath:process.env.CHROME_BIN || undefined });
const root = 'http://127.0.0.1:4192/ours/';
const errors = [];
const storage=new Map();
let refuseUpload=false;
const photosFail = new Set();
let renewals = 0;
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
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        renewals++;
        await new Promise(resolve=>setTimeout(resolve,120));
      }
      return reply({access_token:'test'+index,expires_in:3600,user:{id,email:`user${index}@example.org`}});
    }
    const key=path.split('/').at(-1);
    if (path.startsWith('/storage/v1/object/sign/')) return reply({signedURL:'/mock-download/'+key});
    if (path.startsWith('/storage/v1/mock-download/')) {
      return route.fulfill({status:200,body:storage.get(key),contentType:'image/jpeg',headers:{'access-control-allow-origin':'*'}});
    }
    if (path.startsWith('/storage/v1/object/')) {
      if (refuseUpload) return reply({},503);
      storage.set(key,req.postDataBuffer());
      return reply({});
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
  await chef.evaluate(() => window.OURS_STORE.setJSON('ours-next-meeting-v1', null));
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
  const meeting = await db.query("select jsonb_typeof(payload) as kind from public.ours_couple_records where couple_id=$1 and record_key='ours-next-meeting-v1'",[cid]);
  assert.equal(meeting.rows[0]?.kind,'null','a missing date must not block the queue');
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
  assert.equal(await guest.textContent('#appViewTitle-life'),'今天想吃什么？');
  await snap(guest,'menu');
  await guest.locator('.dish-add').first().click();
  await guest.click('[data-app-action="order"]');
  assert.equal(await guest.inputValue('#mealCook'),'owner');
  await guest.fill('#orderNote','少放辣椒');
  await guest.click('#submitOrder');
  await guest.waitForFunction(()=>window.OURS_CLOUD.getStatus().queue===0&&!window.OURS_CLOUD.getStatus().syncing);
  await action(chef,'sync');
  await idle(chef);
  await action(chef,'open-life');
  assert.match(await chef.textContent('#appViewTitle-life'),/想吃这些/);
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
  await guest.goto(root+'#/us/cloudSync');
  await guest.reload();
  await guest.waitForSelector('[data-table-role="guest"]');
  await guest.waitForSelector('#cloudStatusBadge:has-text("已配对")');
  await snap(guest,'member');
  assert.doesNotMatch(await guest.innerText('#cloudSync'),/尚未登录/);
  const stranger = await device(2,375);
  await stranger.goto(root+'#/us/cloudSync');
  await login(stranger,2);
  await action(stranger,'enter-code');
  await stranger.fill('#cloudInviteCode',link);
  await action(stranger,'join-couple');
  await idle(stranger);
  assert.match(await stranger.innerText('#cloudFeedback'),/过期或已用过/);
  await stranger.close();
  await guest.goto(root+'#/today');
  await guest.click('#openOurTable');
  await guest.waitForSelector('#menu:visible');
  for (const width of [320,375,390,430,768,1440]) {
    await guest.setViewportSize({width,height:812});
    await guest.waitForTimeout(100);
    assert.ok(await guest.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'menu overflow '+width);
  }
  for (const page of [chef,guest]) {
    await page.goto(root+'#/us/cloudSync');
    await idle(page);
    await page.uncheck('#cloudAutoSync');
  }
  await guest.waitForTimeout(1100);
  const privateKeys=['ours-diary-drafts-v1','ours-gifts-v1','ours-supper-cart-v2','ours-form-drafts-v1','ours-order-draft-v1'];
  await guest.evaluate(keys=>keys.forEach((k,i)=>window.OURS_STORE.setJSON(k,i>=2?{sample:1}:[{id:'test',title:'private',text:'draft'}])),privateKeys);
  await guest.evaluate(()=>window.OURS_CLOUD.syncNow({manual:true}));
  const shared=await call(users[1],'ours_list_records',{p_couple_id:cid});
  assert.deepEqual(shared.filter(row=>privateKeys.includes(row.record_key)),[]);
  // Check the usual flow and switch who cooks for the next meal.
  await chef.goto(root+'#/life');
  await chef.click('[data-table-action=advance]');
  await chef.click('[data-table-action=advance]');
  await chef.locator('.dish-add').first().click();
  await chef.click('[data-app-action=order]');
  await chef.selectOption('#mealCook','member');
  await chef.click('#submitOrder');
  await chef.evaluate(()=>window.OURS_CLOUD.syncNow({manual:true}));
  await guest.evaluate(()=>window.OURS_CLOUD.syncNow({manual:true}));
  await guest.goto(root+'#/life');
  await guest.click('[data-table-action=advance]');
  assert.equal(await guest.getAttribute('.app-view--life .app-page-intro','data-stage'),'cooking');
  await guest.click('[data-table-action=advance]');
  assert.equal(await guest.getAttribute('.app-view--life .app-page-intro','data-stage'),'ready');
  await guest.evaluate(()=>window.OURS_CLOUD.syncNow({manual:true}));
  await chef.evaluate(()=>window.OURS_CLOUD.syncNow({manual:true}));
  console.log('PASS: private draft/gift/cart queue exclusions and per-meal cooking choice');
  const pictures=Array.from({length:6},(_,i)=>({
    name:'photo-'+i+'.jpg',mimeType:'image/jpeg',buffer:fs.readFileSync('assets/pig-icon.jpg')
  }));
  for (const page of [chef,guest]) {
    await page.goto(root+'#/memories');
    await page.click('#addMemory');
    await page.fill('#timeForm [name=text]',page===chef?'一起吃晚饭':'拍下了今天');
    if (page===guest) {
      await page.setInputFiles('#timeFiles',pictures);
      await page.waitForFunction(n=>document.querySelectorAll('#timePreview img').length===n,pictures.length);
    }
    await page.click('#timeForm button[type=submit]');
    await page.waitForSelector('#timeForm',{state:'hidden'});
  }
  const sync=page=>page.evaluate(()=>window.OURS_CLOUD.syncNow({manual:true}));
  assert.equal(await sync(chef),true);
  refuseUpload=true;
  assert.equal(await sync(guest),false);
  assert.equal(storage.size,0);
  assert.equal(await guest.evaluate(()=>window.OURS_CLOUD.isTimeSynced()),false);
  refuseUpload=false;
  assert.equal(await sync(guest),true);
  assert.equal(storage.size,pictures.length);
  assert.equal(await sync(chef),true);
  for (const page of [chef,guest]) {
    assert.deepEqual(await page.evaluate(()=>window.OURS_TIME.all().map(m=>m.text).sort()),['一起吃晚饭','拍下了今天']);
    assert.equal(await page.evaluate(()=>window.OURS_CLOUD.getStatus().conflicts),0);
    assert.equal(await page.evaluate(async()=>(await window.OURS_STORE.listPhotos()).length),pictures.length);
    assert.equal(await page.evaluate(()=>window.OURS_CLOUD.isTimeSynced()),true);
  }
  for (const page of [chef,guest]) {
    await page.click('.story-open:has-text("一起吃晚饭")');
    await page.fill('#timeComment input',page===chef?'明天也做':'好吃');
    await page.click('#timeComment button');
  }
  for (const page of [chef,guest,chef]) assert.equal(await sync(page),true);
  for (const page of [chef,guest]) {
    assert.deepEqual(await page.evaluate(()=>window.OURS_TIME.all().find(m=>m.text==='一起吃晚饭').comments.map(c=>c.text).sort()),['好吃','明天也做']);
  }
  const dateKey='ours-next-meeting-v1';
  const version=(await call(users[0],'ours_list_records',{p_couple_id:cid})).find(row=>row.record_key===dateKey).version;
  const push=(key,payload,base)=>call(users[0],'ours_push_record',{
    p_couple_id:cid,p_record_key:key,p_payload:payload,p_base_version:base,p_mutation_id:crypto.randomUUID(),p_notify:false
  });
  assert.equal((await push(dateKey,'2027-01-01',version))[0].payload,'2027-01-01');
  assert.equal((await push(dateKey,null,version))[0].status,'conflict');
  assert.equal((await push(dateKey,null,version+1))[0].status,'ok');
  await assert.rejects(push('ours-todos-v1',null,0),{code:'23502'});
  const devices=[chef,guest];
  const checkAudit=page=>page.evaluate(()=>window.OURS_CLOUD.getStatus());
  for(const page of devices){
    await page.setViewportSize({width:page===chef?390:360,height:page===chef?844:740});
    await page.goto(root+'#/us');
    await page.reload();
    await page.waitForSelector('#heartButton');
    await page.waitForFunction(()=>window.OURS_CLOUD?.getAuth()?.paired && !window.OURS_CLOUD.getStatus().syncing);
  }
  const hearts=page=>page.evaluate(()=>Number(document.querySelector('#heartCount').textContent));
  const exchange=async()=>{
    for(const page of [chef,guest,chef]) {
      assert.equal(await sync(page),true);
      assert.equal((await checkAudit(page)).conflicts,0);
    }
  };
  // Two people edit different parts of the same profile while offline from each other.
  const stamp=new Date();
  for (const page of devices) {
    await page.click('#ourHome [data-app-action=profile]');
    const self=page===chef?'#profileOwnerBirthday':'#profileBirthday';
    assert.equal(await page.locator('.profile-birthday legend').first().innerText(),'我的生日');
    await page.fill(page===chef?'#profileMyName':'#profileHerName',page===chef?'小满':'小禾');
    await page.fill(self+'Month',String(stamp.getMonth()+1));
    await page.fill(self+'Day',String(stamp.getDate()));
    await page.click('.profile-save');
    await page.waitForSelector('#profileLayer',{state:'hidden'});
  }
  await exchange();
  for (const page of devices) {
    const p=await page.evaluate(()=>window.OURS_STORE.getJSON('ours-profile-v1',{}));
    assert.deepEqual([p.myName,p.herName,p.birthdayDay,p.ownerBirthdayDay],['小满','小禾',stamp.getDate(),stamp.getDate()]);
    assert.equal(await page.locator('#ourDates button').count(),2);
    assert.equal(await page.evaluate(()=>window.OURS_LIFE_TOOLS.reminders().filter(r=>r.type==='birthday').length),2);
  }
  await guest.goto(root+'#/us/preferenceShelf');
  await guest.click('#preferenceWriter summary');
  await guest.waitForFunction(()=>document.querySelector('#preferencePerson').value==='me');
  await guest.goto(root+'#/us');
  console.log('PASS: concurrent profile edits, two birthdays, member preference default');
  await chef.click('#heartButton');
  await chef.click('#heartButton');
  await exchange();
  assert.equal(await hearts(guest),2);
  await guest.click('#heartButton');
  await exchange();
  assert.deepEqual(await Promise.all(devices.map(hearts)),[3,3]);
  for (const page of devices) await page.click('#heartButton');
  await exchange();
  assert.deepEqual(await Promise.all(devices.map(hearts)),[5,5]);
  for (const page of devices) {
    await page.goto(root+'#/memories/daily');
    await page.fill('#dailyNoteInput',page===chef?'A出发了':'B带了伞');
    await page.click('#dailyNoteForm [type=submit]');
  }
  await exchange();
  for (const page of devices) {
    assert.deepEqual(await page.evaluate(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).map(n=>n.text).sort()),['A出发了','B带了伞']);
  }
  for (const page of devices) {
    await page.goto(root+'#/plans/sharedTodos');
    await page.click('#todoWriter summary');
    await page.fill('#todoTitle',page===chef?'准备蛋糕':'准备蜡烛');
    await page.click('#todoSubmit');
    await page.waitForSelector('[data-todo-id]');
  }
  await exchange();
  for (const page of devices) {
    assert.equal(await page.evaluate(()=>window.OURS_STORE.getJSON('ours-todos-v1',[]).length),2);
  }
  // Both the controls and the server must enforce individual authorship.
  const notesKey='ours-daily-notes-v1';
  const sharedNotes=async()=> (await call(users[0],'ours_list_records',{p_couple_id:cid})).find(r=>r.record_key===notesKey);
  const snapshot=await sharedNotes();
  const theirs = guest.locator('.daily-note-item').filter({hasText:'A出发了'});
  for (const page of devices) await page.goto(root+'#/memories/daily');
  assert.equal(await theirs.locator('[data-note-edit],[data-note-delete]').count(),0);
  await theirs.locator('[data-note-fold]').click();
  assert.equal(await guest.locator('.daily-note-item :text("A出发了")').count(),0);
  await guest.locator('[data-note-fold]:has-text("展开")').click();
  await snap(guest,'other-author-reply-only');
  assert.equal(await theirs.locator('[data-reply]').count(),1);
  const pushGuest=(notes,v=snapshot.version)=>call(users[1],'ours_push_record',{
    p_couple_id:cid,p_record_key:notesKey,p_payload:notes,p_base_version:v,p_mutation_id:crypto.randomUUID(),p_notify:false
  });
  const old=snapshot.payload.find(n=>n.text==='A出发了');
  const overwrite=snapshot.payload.map(n=>n===old?{...n,text:'旧设备修改'}:n);
  await assert.rejects(pushGuest(overwrite),/OURS_NOTE_AUTHOR/);
  await assert.rejects(pushGuest(snapshot.payload.filter(n=>n!==old)),/OURS_NOTE_AUTHOR/);
  await assert.rejects(pushGuest([...snapshot.payload,{...old,id:'invalid-claim'}]),/OURS_NOTE_AUTHOR/);
  await assert.rejects(pushGuest([...snapshot.payload,old]),/OURS_NOTE_FORMAT/);
  await assert.rejects(pushGuest(snapshot.payload.map(n=>n!==old?{...n,by:'owner'}:n)),/OURS_NOTE_AUTHOR/);
  assert.deepEqual((await sharedNotes()).payload,snapshot.payload);
  await guest.evaluate(notes=>window.OURS_STORE.setJSON('ours-daily-notes-v1',notes),overwrite);
  await exchange();
  assert.equal(await guest.evaluate(()=>window.OURS_STORE.getJSON('ours-private-note-copies',[])[0].text),'旧设备修改');
  assert.deepEqual((await sharedNotes()).payload,snapshot.payload);
  assert.equal((await sharedNotes()).version,snapshot.version,'a repaired queue must not resend identical notes');
  // Simulate another device belonging to the same author. Keep both parties'
  // independent additions while resolving an authentic collision.
  const authorRow=chef.locator('.daily-note-item').filter({hasText:'A出发了'});
  await authorRow.locator('[data-note-edit]').click();
  await chef.fill('#dailyNoteInput','七点到');
  await chef.click('#dailyNoteForm [type=submit]');
  await chef.fill('#dailyNoteInput','带水');
  await chef.click('#dailyNoteForm [type=submit]');
  const otherDevice=snapshot.payload.map(n=>n===old?{...n,text:'六点到',updatedAt:new Date().toISOString()}:n);
  assert.equal((await push(notesKey,otherDevice,snapshot.version))[0].status,'ok');
  await guest.fill('#dailyNoteInput','带伞');
  await guest.click('#dailyNoteForm [type=submit]');
  await sync(guest);
  await sync(chef);
  assert.equal((await checkAudit(chef)).conflicts,1);
  await chef.goto(root+'#/us/cloudSync');
  const noteConflict=chef.locator('.cloud-conflict');
  assert.match(await noteConflict.innerText(),/七点到/);
  assert.match(await noteConflict.innerText(),/六点到/);
  await noteConflict.scrollIntoViewIfNeeded();
  await snap(chef,'noteConflict');
  await noteConflict.locator('[data-cloud-resolve=remote]').click();
  await chef.waitForFunction(()=>!window.OURS_CLOUD.getStatus().syncing);
  await exchange();
  for(const page of devices){
    const notes=await page.evaluate(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).map(n=>n.text));
    assert.deepEqual(notes.sort(),['B带了伞','六点到','带水','带伞'].sort());
  }
  await guest.goto(root+'#/memories/daily');
  await guest.fill('#dailyNoteInput','可以撤回');
  await guest.click('#dailyNoteForm [type=submit]');
  await exchange();
  const beforeWithdrawal=await sharedNotes();
  guest.once('dialog',d=>d.accept());
  await guest.locator('.daily-note-item').filter({hasText:'可以撤回'}).locator('[data-note-delete]').click();
  await exchange();
  const withdrawn=await sharedNotes();
  assert.equal(withdrawn.payload.some(n=>n.text==='可以撤回'),false);
  await assert.rejects(pushGuest(beforeWithdrawal.payload,withdrawn.version),/OURS_NOTE_WITHDRAWN/);
  // Restoring an old ZIP can include a tombstone and an unrelated new entry.
  // The former remains private and the latter must still go through.
  await guest.evaluate(previous=>{
    const store=window.OURS_STORE;
    const prior=previous.find(n=>n.text==='可以撤回');
    store.setJSON('ours-daily-notes-v1',[...previous,{...prior,id:crypto.randomUUID(),text:'撤回之后的新留言'}]);
    document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'note'}}));
  },beforeWithdrawal.payload);
  await exchange();
  const after=(await sharedNotes()).payload;
  assert.ok(after.some(n=>n.text==='撤回之后的新留言'));
  assert.ok(!after.some(n=>n.text==='可以撤回'));
  assert.ok(await guest.evaluate(()=>window.OURS_STORE.getJSON('ours-private-note-copies',[]).some(n=>n.text==='可以撤回')));
  console.log('PASS: authorship, withdrawal, stale restore preserves private text, newer edits still sync');
  const conflict=guest.locator('.cloud-conflict');
  const week = async page => page.evaluate(() => {
    const data = window.OURS_STORE.getJSON('ours-weekly-menu-v1',{});
    return {span: document.querySelector('#weeklyMenuRange').textContent,
      items: Object.values(data.slots || {}).map(slot => slot.tempName).sort()};
  });
  const plan = async (page, day, meal, name) => {
    await page.locator('.meal-dates button').nth(day).click();
    await page.locator('.weekly-slot').nth(meal).click();
    if (name === null) {
      page.once('dialog', dialog => dialog.accept());
      await page.click('#removeWeeklySlot');
    } else {
      await page.fill('#weeklyTempDish',name);
      await page.click('#weeklySlotForm [type=submit]');
    }
    await page.waitForSelector('#weeklySlotLayer',{state:'hidden'});
  };
  const viewWeek = async page => {
    await page.goto(root+'#/life/weeklyMenuCard');
    await page.waitForSelector('.meal-dates');
    if (await page.isEnabled('#weeklyToday')) await page.click('#weeklyToday');
  };
  for(const page of devices) await viewWeek(page);
  const before = await week(guest);
  await chef.click('#weeklyNextWeek');
  await exchange();
  assert.equal((await week(guest)).span,before.span);
  assert.notEqual((await week(chef)).span,before.span);
  await guest.click('#weeklyNextWeek');
  await guest.context().setOffline(true);
  await plan(chef,0,0,'手擀面');
  await plan(guest,1,1,'菌菇汤');
  assert.ok((await checkAudit(guest)).queue>0);
  await guest.context().setOffline(false);
  await exchange();
  for(const page of devices) assert.deepEqual((await week(page)).items,['手擀面','菌菇汤'].sort());
  await plan(chef,0,0,'葱油面');
  await plan(guest,0,0,'拌面');
  await plan(chef,1,1,'蛋汤');
  await plan(guest,1,1,'鸡汤');
  await plan(chef,2,0,'蛋炒饭');
  await plan(guest,2,1,'牛腩');
  await sync(chef);
  await sync(guest);
  assert.equal((await checkAudit(guest)).conflicts,1);
  await guest.goto(root+'#/us/cloudSync');
  assert.match(await conflict.innerText(),/午餐.*拌面/);
  assert.match(await conflict.innerText(),/午餐.*葱油面/);
  assert.doesNotMatch(await conflict.innerText(),/牛腩|蛋炒饭/);
  await conflict.locator('[data-cloud-resolve=remote]').click();
  await guest.reload();
  await guest.waitForSelector('.cloud-conflict');
  assert.match(await conflict.innerText(),/晚餐.*鸡汤/);
  assert.match(await conflict.innerText(),/晚餐.*蛋汤/);
  await conflict.locator('[data-cloud-resolve=local]').click();
  await guest.waitForFunction(()=>!window.OURS_CLOUD.getStatus().syncing);
  await exchange();
  for(const page of devices) assert.deepEqual((await week(page)).items,['葱油面','鸡汤','牛腩','蛋炒饭'].sort());
  await viewWeek(guest);
  await guest.click('#weeklyNextWeek');
  await plan(chef,0,0,null);
  await plan(guest,1,1,'玉米汤');
  await exchange();
  for(const page of devices) assert.deepEqual((await week(page)).items,['玉米汤','牛腩','蛋炒饭'].sort());
  for(const page of devices) await plan(page,0,0,'凉面');
  await exchange();
  for(const page of devices) assert.deepEqual((await week(page)).items,['凉面','玉米汤','牛腩','蛋炒饭'].sort());
  console.log('PASS: local week navigation, offline edits, two independent meal resolutions across reload, deletes, identical edits');
  for (const page of devices) {
    await page.goto(root+'#/us/cloudSync');
    await idle(page);
    await page.check('#cloudAutoSync');
  }
  await guest.waitForTimeout(1550);
  await guest.goto(root+'#/memories/daily');
  await guest.context().setOffline(true);
  await guest.fill('#dailyNoteInput','离线临时留言');
  await guest.click('#dailyNoteForm [type=submit]');
  await guest.waitForTimeout(1200);
  assert.ok((await checkAudit(guest)).queue>0);
  const queuedNote=guest.locator('.daily-note-item').filter({hasText:'离线临时留言'});
  assert.match(await queuedNote.innerText(), /等待联网/);
  await snap(guest,'offline-note');
  await guest.context().setOffline(false);
  await chef.waitForFunction(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).some(n=>n.text==='离线临时留言'),null,{timeout:10000});
  assert.equal((await checkAudit(guest)).queue,0);
  assert.match(await queuedNote.innerText(), /已同步/);
  await snap(guest,'delivered-note');
  await guest.goto(root+'#/us/cloudSync');
  await idle(guest);
  await action(guest,'logout');
  await guest.waitForSelector('#cloudEmail');
  await guest.goto(root+'#/memories');
  await guest.reload();
  await guest.waitForSelector('#addMemory');
  assert.equal(await guest.locator('.story-open').count(),0);
  assert.equal(await guest.evaluate(async()=>(await window.OURS_STORE.listPhotos()).length),0);
  await guest.goto(root+'#/us/cloudSync');
  await login(guest,1);
  await guest.waitForFunction(()=>window.OURS_CLOUD?.getAuth()?.paired);
  await guest.goto(root+'#/memories');
  await guest.waitForSelector('.story-open');
  assert.equal(await guest.locator('.story-open').count(),2);
  console.log('PASS: hearts, concurrent notes and todos, offline catchup, auto sync, logout isolation and return');
  console.log('PASS: empty date on first sync, date edit, conflict, clear, unrelated null rejection');
  console.log('PASS: simultaneous stories and comments, failed upload, retry, photo download on partner device');
  // Restoring an earlier backup must not broadcast a deletion to a paired device.
  await guest.goto(root+'#/us/appSiteFooter');
  await guest.waitForSelector('#exportData');
  await guest.waitForFunction(()=>window.OURS_CLOUD.getAuth().paired && !window.OURS_CLOUD.getStatus().syncing);
  const backup = guest.waitForEvent('download');
  guest.once('dialog',dialog=>dialog.accept());
  await guest.click('#exportData');
  const zip=fs.readFileSync(await (await backup).path());
  await guest.goto(root+'#/memories/daily');
  await guest.fill('#dailyNoteInput','备份之后的留言');
  await guest.click('#dailyNoteForm [type=submit]');
  await chef.waitForFunction(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).some(n=>n.text==='备份之后的留言'),null,{timeout:15000});
  await guest.goto(root+'#/us/appSiteFooter');
  await guest.waitForFunction(()=>!window.OURS_CLOUD.getStatus().syncing);
  let warning='';
  guest.once('dialog',dialog=>{warning=dialog.message();return dialog.accept()});
  await Promise.all([
    guest.waitForEvent('load'),
    guest.setInputFiles('#importDataFile',{name:'ours-backup.zip',mimeType:'application/zip',buffer:zip})
  ]);
  await guest.waitForFunction(()=>window.OURS_CLOUD?.getAuth().paired);
  assert.match(warning,/暂停双人同步/);
  assert.equal(await guest.evaluate(()=>window.OURS_CLOUD.getAuth().syncEnabled),false);
  assert.equal(await guest.evaluate(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).some(n=>n.text==='备份之后的留言')),false);
  assert.equal((await checkAudit(guest)).queue,0);
  await sync(chef);
  assert.equal(await chef.evaluate(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).some(n=>n.text==='备份之后的留言')),true);
  await guest.goto(root+'#/us/cloudSync');
  await action(guest,'enable-sync');
  await guest.waitForFunction(()=>window.OURS_CLOUD.getAuth().syncEnabled && !window.OURS_CLOUD.getStatus().syncing);
  assert.equal(await guest.evaluate(()=>window.OURS_STORE.getJSON('ours-daily-notes-v1',[]).some(n=>n.text==='备份之后的留言')),true);
  console.log('PASS: private ZIP restore pauses sync, partner retains newer note, explicit re-enable reconciles it');
  await guest.evaluate(()=>{
    const key='ours-cloud-session-v1';
    const session=window.OURS_STORE.getJSON(key);
    window.OURS_STORE.setJSON(key,{...session,expires_at:1,refresh_token:'local-test-only'});
  });
  await guest.reload();
  await guest.waitForFunction(()=>window.OURS_CLOUD?.getAuth()?.paired && document.querySelector('#cloudAutoSync'));
  await guest.waitForFunction(()=>!window.OURS_CLOUD.getStatus().syncing);
  assert.equal(renewals,1);
  console.log('PASS: one session renewal during simultaneous startup requests');

  // Two people can tap "收进时光" for the same meal before either device has synced.
  for (const page of devices){
    await page.goto(root+'#/us/cloudSync');
    await idle(page);
    await page.uncheck('#cloudAutoSync');
  }
  await exchange();
  const sameMeal='2026-12-28T10:30:00.000Z';
  const mealStories=page=>page.evaluate(order=>window.OURS_TIME.all()
    .filter(m=>m.orderKey===order).map(m=>({id:m.id,text:m.text})),sameMeal);
  for (const page of devices){
    await page.goto(root+'#/memories');
    await page.waitForSelector('#addMemory');
    await page.evaluate(order=>window.OURS_TIME.edit(null,{orderKey:order,type:'food'}),sameMeal);
    await page.fill('#timeForm [name=text]',page===chef?'意面煮了八分钟':'留一点酱汁');
    await page.click('#timeForm [type=submit]');
    await page.waitForSelector('#storyDialog',{state:'hidden'});
    assert.equal((await mealStories(page)).length,1);
  }
  assert.equal((await mealStories(chef))[0].id,(await mealStories(guest))[0].id);
  assert.equal(await sync(chef),true);
  await sync(guest);
  assert.equal((await checkAudit(guest)).conflicts,1);
  await guest.goto(root+'#/us/cloudSync');
  const mealConflict=guest.locator('.cloud-conflict');
  assert.match(await mealConflict.innerText(),/意面煮了八分钟/);
  assert.match(await mealConflict.innerText(),/留一点酱汁/);
  await mealConflict.locator('[data-cloud-resolve=remote]').click();
  await guest.waitForFunction(()=>!window.OURS_CLOUD.getStatus().syncing);
  await exchange();
  for (const page of devices){
    assert.deepEqual((await mealStories(page)).map(m=>m.text),['意面煮了八分钟']);
  }
  console.log('PASS: one dinner, simultaneous saves, both versions visible, one shared memory after resolution');
  assert.deepEqual(errors,[]);
  console.log('PASS: QR decode, pending invite, signup, roles, membership, denied third user, replay, failed photo sync, timestamps, order receipt, reload');
} catch(error) {
  for (const page of [chef,guest].filter(Boolean)) {
    console.log(await page.locator('#cloudSync').innerText().catch(()=>''),await page.evaluate(()=>window.OURS_CLOUD?.getStatus()));
    await page.screenshot({path:shots+'/error-'+(page===chef?'chef':'guest')+'.png'});
  }
  throw error;
} finally { await browser.close(); await db.close(); }
