// Exercise the production bundle against isolated, offline fixtures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {chromium} from 'playwright';
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
const dir='output/redesign';
fs.mkdirSync(dir,{recursive:true});
const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},reducedMotion:'reduce'});
const errors=[];
page.on('pageerror',e=>{errors.push(e.message); console.error(e.stack)});
page.setDefaultTimeout(3500);
const root='http://127.0.0.1:4197/';
await page.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.origin+'/'!==root)return r.abort();
  const path='_site/'+(u.pathname.slice(1)||'index.html');
  return fs.existsSync(path)?r.fulfill({path}):r.abort();
});
const visit=async route=>{
  await page.goto(root+'#/'+route);
  await page.waitForSelector('[data-app-view="'+route.split('/')[0]+'"]:visible');
  await page.waitForTimeout(150);
};
const shot=async name=>page.screenshot({path:dir+'/'+name+'.png'});
const date=new Date();date.setDate(date.getDate()+1);
const iso=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
try{
  for (const width of [390,320,768,1440]){
    await page.setViewportSize({width,height:width===320?694:850});
    for(const route of ['today','life','life/weeklyMenuCard','life/cooking','plans','plans/sharedTodos','plans/wishes','memories','memories/daily','us','us/giftShelf','us/preferenceShelf','us/cloudSync','us/appSiteFooter']){
      await visit(route);
      const panel=route.split('/')[1];
      if(panel)assert.ok(await page.locator('#'+panel).isVisible(),route);
      const over=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      if(over>0)errors.push(route+' overflow '+width+': '+over);
      if(route==='plans') assert.ok(await page.locator('.calendar-grid').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(width===390 || width===1440 && ['today','plans','us','life'].includes(route) || width===320&&['plans','life','us','plans/wishes'].includes(route)) await shot(width+'-'+route.replace('/','-'));
    }
  }
  await page.setViewportSize({width:390,height:844});
  await visit('life');
  const cartState=await page.evaluate(()=>{
    const a=window.OURS_FEATURES_API;
    a.generateShoppingFromSelections([{ingredients:['番茄 2 个']}]);
    a.getShopping()[0].checked=true;
    a.saveShopping();
    a.generateShoppingFromSelections([{ingredients:['番茄 6 个']}]);
    const {quantity,checked}=a.getShopping()[0];
    return {quantity,checked};
  });
  assert.deepEqual(cartState,{quantity:6,checked:false});
  await visit('us/giftShelf');
  await page.click('#giftWriter summary');
  await page.fill('#giftTitle','手织围巾');
  await page.click('#giftSubmit');
  await page.waitForSelector('[data-gift-id]');
  await visit('today');
  await page.click('#appQuickAdd');
  await page.click('[data-app-quick-action=todo]');
  await page.fill('#todoTitle','买菜');
  await page.click('#todoSubmit');
  await page.waitForSelector('[data-todo-id]');
  await visit('plans');
  await page.click('#addEvent');
  await page.fill('#eventTitle','沿湖散步');
  await page.fill('#eventDate',iso);
  await page.selectOption('#eventStatus','confirmed');
  await page.click('#eventForm [type=submit]');
  await page.waitForSelector('#eventEditorLayer',{state:'hidden'});
  const matches=await page.evaluate(()=>window.OURS_LIFE_TOOLS.reminders().filter(r=>r.title==='沿湖散步'));
  assert.equal(matches.length,1);
  await shot('agenda');
  await visit('plans/wishes');
  await page.locator('[data-join-wish]').first().click();
  assert.match(await page.locator('[data-join-wish]').first().innerText(),/♥/);
  await visit('memories/daily');
  await page.fill('#dailyNoteInput','明天一起散步吧');
  await page.click('#dailyNoteForm [type=submit]');
  await page.click('[data-reply]');
  await page.fill('#dailyNoteInput','好呀');
  await page.click('#dailyNoteForm [type=submit]');
  assert.match(await page.innerText('#dailyNotesList blockquote'),/散步/);
  await visit('today');
  await shot('with-records');
  await page.click('[data-read-note]');
  await page.waitForSelector('#daily:visible');
  await visit('today');
  await page.click('#appSearchButton');
  await page.fill('#globalSearchInput','好呀');
  await page.click('[data-search-type=note]');
  await page.waitForSelector('#daily:visible');
  await visit('today');
  await page.click('#appSearchButton');
  await page.fill('#globalSearchInput','看一次海');
  await page.click('[data-search-type=wish]');
  await page.waitForSelector('#wishes:visible');
  await visit('memories');
  await page.click('#addMemory');
  await page.fill('#timeForm [name=text]','test');
  page.once('dialog',d=>d.dismiss());
  await page.click('#storyDialog [data-close]');
  assert.equal(await page.inputValue('#timeForm [name=text]'),'test');
  page.once('dialog',d=>d.accept());
  await page.keyboard.press('Escape');
  await page.waitForSelector('#storyDialog',{state:'hidden'});
  assert.deepEqual(errors,[]);
  console.log('PASS: 56 responsive views, agenda, reminders, wishes, replies, search, unsaved edits');
}finally{await browser.close();}
