// Verify touch targets and flows against the built app. Block all remote connections.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const dir = 'output/phase1';
fs.mkdirSync(dir,{recursive:true});
const base = 'http://127.0.0.1:4912/';
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
const sizes = [[320,568],[360,640],[360,740],[375,667],[390,740],[390,844],[412,915],[430,932],[844,390]];
const routes = ['today','life','life/weeklyMenuCard','life/cooking','plans','plans/sharedTodos','plans/wishes',
  'memories','memories/daily','us','us/preferenceShelf','us/giftShelf','us/cloudSync','us/appSiteFooter'];
const report = [], errors = [];
async function mobile(width,height,reducedMotion = 'reduce') {
  const page = await browser.newPage({locale:'zh-CN',timezoneId:'Asia/Shanghai',viewport:{width,height},
    isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block',reducedMotion});
  page.setDefaultTimeout(4800);
  page.on('pageerror',e=>errors.push(e.stack));
  await page.clock.setFixedTime(new Date('2026-12-27T12:00:00+08:00'));
  await page.route('**/*', route=>{
    const u=new URL(route.request().url());
    if (u.origin+'/'!==base || route.request().method()!=='GET') return route.abort();
    const path='_site/'+(u.pathname.slice(1)||'index.html');
    return fs.existsSync(path)?route.fulfill({path}):route.abort();
  });
  const visit = async route=>{
    await page.goto(base+'#/'+route);
    await page.waitForSelector('[data-app-view="'+route.split('/')[0]+'"]:visible');
    await page.waitForTimeout(135);
  };
  const snap = async name=>page.screenshot({path:dir+'/'+name+'.png',animations:'disabled'});
  const tap = async selector=>{await page.locator(selector).first().tap();await page.waitForTimeout(120)};
  return {page,visit,snap,tap};
}

async function measure([w,h]) {
  const {page,visit,snap} = await mobile(w,h);
  const id = w+'x'+h;
  const state = {id,views:[],targets:[]};
  const target = async (selector,n=0,tap=false)=>{
    const result = await page.locator(selector).nth(n).evaluate(el=>{
      const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      const t=document.elementFromPoint(x,y);
      const dock = document.querySelector('.app-liquid-dock');
      const bottom = getComputedStyle(dock).display==='none' || getComputedStyle(dock).visibility==='hidden'
        ? innerHeight : dock.getBoundingClientRect().top;
      const edges = [[x,r.top+3],[x,r.bottom-3],[r.left+3,y],[r.right-3,y]];
      const clearEdges = edges.every(([a,b])=>el.contains(document.elementFromPoint(a,b)));
      return {hit:el.contains(t),clearEdges,x,y,width:r.width,height:r.height,clearance:bottom-r.bottom};
    });
    state.targets.push({selector,n,...result});
    assert.equal(result.hit,true,id+' center hit '+selector+' '+n);
    assert.equal(result.clearEdges,true,id+' edge hit '+selector+' '+n);
    assert.ok(result.width>=40 && result.height>=40,id+' small tap area '+selector);
    assert.ok(result.clearance>=-1,id+' clipped by bottom bar '+selector+' '+result.clearance);
    if (tap) {
      await page.touchscreen.tap(result.x,result.y);
      await page.waitForTimeout(160);
    }
  };
  try {
    for (const route of routes) {
      await visit(route);
      const info=await page.evaluate(()=>{
        const work=document.querySelector('.app-workspace');
        const dock=document.querySelector('.app-liquid-dock');
        const gap=getComputedStyle(dock).display==='none' ? 0 : dock.getBoundingClientRect().top-work.getBoundingClientRect().bottom;
        return {overflow:Math.max(document.documentElement.scrollWidth-innerWidth,work.scrollWidth-work.clientWidth),gap};
      });
      state.views.push({route,...info});
      assert.ok(info.overflow<=1 && info.gap>=-1,id+' '+route+' '+JSON.stringify(info));
      if (w===390 && h===844 || ['320x568','360x640','375x667','844x390'].includes(id) && ['life','life/weeklyMenuCard','plans','us/cloudSync','today'].includes(route)) {
        await snap(id+'-'+route.replace('/','-'));
      }
      if (route==='life/weeklyMenuCard') {
        await target('.weekly-day.is-today .weekly-slot',0,true);
        assert.ok(await page.isVisible('#weeklySlotForm'));
        assert.equal(await page.inputValue('#weeklySlotKey'),'2026-12-27|lunch');
        await page.goBack();
        await page.waitForSelector('#weeklySlotLayer',{state:'hidden'});
        assert.equal(new URL(page.url()).hash,'#/life/weeklyMenuCard');
      }
      if(route==='us/cloudSync'){
        await target('#cloudAuthForm [type=submit]',0,true);
        assert.equal(new URL(page.url()).hash,'#/us/cloudSync');
        assert.ok(await page.isVisible('#cloudAuthForm'));
      }
    }
    await visit('life');
    await target('.dish-add',0,true);
    await target('.dish-add',2,true);
    assert.equal(await page.isVisible('#orderLayer'),false);
    assert.equal(await page.textContent('#orderFabCount'),'2');
    assert.equal(new URL(page.url()).hash,'#/life');
    await snap(id+'-cart');
    await target('#orderFab',0,true);
    await page.waitForSelector('#orderDrawer.is-open');
    await page.waitForFunction(()=>{
      const dock=document.querySelector('.app-liquid-dock');
      return dock.inert && getComputedStyle(dock).pointerEvents==='none' && getComputedStyle(dock).visibility==='hidden';
    });
    await target('#submitOrder');
    assert.equal(await page.locator('#orderLines .order-line').count(),2);
    await snap(id+'-submit');
    await target('#orderLines [data-cart-action=plus]',0,true);
    assert.equal(await page.textContent('#orderFabCount'),'3');
    await target('#orderLines [data-cart-action=minus]',0,true);
    assert.equal(await page.textContent('#orderFabCount'),'2');
    await target('#orderLines [data-cart-action=remove]',1,true);
    assert.equal(await page.textContent('#orderFabCount'),'1');
    await page.goBack();
    await page.waitForSelector('#orderLayer',{state:'hidden'});
    console.log('PASS:',id,'14 views, Sunday, login, two dish additions, cart, submit, back');
  } catch(e) {
    errors.push(id+' '+page.url()+' '+e.message);
    await snap(id+'-error');
  } finally {
    report.push(state);
    await page.close();
  }
}

async function moreFlows() {
  const {page,visit,tap,snap}=await mobile(390,844,'no-preference');
  const back=async()=>{await page.goBack();await page.waitForTimeout(400)};
  try {
    await visit('today');
    await tap('#appSearchButton');
    await page.fill('#globalSearchInput','番茄');
    await page.waitForSelector('[data-search-type=dish]');
    await tap('[data-search-type=dish]');
    await page.waitForSelector('#dishDialog');
    await back();
    assert.equal(await page.isVisible('#globalSearchInput'),true);
    assert.equal(await page.inputValue('#globalSearchInput'),'番茄');
    assert.equal(await page.isVisible('#dishDialog'),false);
    await snap('search-back');
    await page.keyboard.press('Escape');
    await page.waitForSelector('#searchLayer',{state:'hidden'});
    assert.equal(new URL(page.url()).hash,'#/today');
    await visit('plans');
    assert.equal(await page.locator('[data-select-day]').count(),7);
    await tap('#calendarMonthLabel');
    assert.ok(await page.locator('[data-select-day]').count()>=28);
    await tap('#scheduleNextMonth');
    await tap('[data-select-day="2027-01-16"]');
    await tap('#addEvent');
    assert.equal(await page.inputValue('#eventDate'),'2027-01-16');
    await page.fill('#eventTitle','约会，含中文、换行符和长备注');
    await page.fill('#eventNotes','第一行\n第二行。'.repeat(20));
    await page.setViewportSize({width:390,height:410});
    await page.waitForTimeout(200);
    await page.fill('#eventPlaceName','湖畔');
    await tap('#eventForm [type=submit]');
    await page.waitForSelector('#eventEditorLayer',{state:'hidden'});
    await page.setViewportSize({width:390,height:844});
    await page.evaluate(()=>{
      window.OURS_STORE.setJSON('ours-profile-v1',{myName:'甲',herName:'乙',birthdayMonth:1,birthdayDay:27});
      window.OURS_STORE.setJSON('ours-todos-v1',[{id:'offline',title:'送卡片',dueDate:'2027-01-27'}]);
      window.OURS_STORE.setJSON('ours-reminders-v1',{custom:[{id:'custom',title:'提醒二人',date:'2027-01-06',days:[0,3]}]});
      document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'cloud'}}));
    });
    await tap('#openReminders');
    const exportIcs=async()=>{
      const download=page.waitForEvent('download');
      await tap('#exportRemindersIcs');
      const body=fs.readFileSync(await (await download).path(),'utf8');
      assert.ok(body.split('\r\n').every(row=>Buffer.byteLength(row)<=75));
      return body.replace(/\r\n /g,'');
    };
    const before=await exportIcs();
    const birthday=before.split('BEGIN:VEVENT').find(block=>block.includes('UID:birthday@'));
    assert.ok(birthday && birthday.includes('TRIGGER:-P7D') && birthday.includes('TRIGGER:PT0S'));
    assert.equal((before.match(/BEGIN:VEVENT/g)||[]).length,4);
    assert.match(before,/TRIGGER:-P3D/);
    await tap('[data-reminder-source=birthday]');
    const after=await exportIcs();
    assert.doesNotMatch(after,/UID:birthday@/);
    assert.equal((after.match(/BEGIN:VEVENT/g)||[]).length,3);
    await tap('[data-reminder-source=events]');
    const meetingOnly=await exportIcs();
    assert.equal((meetingOnly.match(/BEGIN:VEVENT/g)||[]).length,3);
    await tap('[data-reminder-source=nextMeeting]');
    const neither=await exportIcs();
    assert.equal((neither.match(/BEGIN:VEVENT/g)||[]).length,2);
    await back();
    console.log('PASS: search stack, keyboard-sized viewport, chosen date, UTF-8 calendar, reminders and alarm toggles');
    await visit('life/weeklyMenuCard');
    assert.equal(await page.isVisible('#openTodayCooking'),false);
    await tap('#weeklyNextWeek');
    assert.equal(await page.textContent('#weeklyMenuTitle'),'下周菜单');
    for(const type of ['lunch','dinner']){
      await tap('[data-weekly-slot$="|'+type+'"]');
      await page.selectOption('#weeklyDishSelect',{index:type==='lunch'?1:2});
      await tap('#weeklySlotForm [type=submit]');
      await page.waitForSelector('#weeklySlotLayer',{state:'hidden'});
    }
    const ids=await page.evaluate(()=>window.OURS_APP.getAllDishes().map(d=>d.name));
    await tap('[data-cook-meal=dinner]');
    assert.equal(await page.innerText('#cookingModeTitle'),ids[1]);
    await back();
    await tap('#weeklyToday');
    assert.ok(await page.isVisible('.weekly-day.is-today'));
    assert.equal(await page.isVisible('#generateWeeklyShopping'),false);
    console.log('PASS: week selection, empty actions, matching dinner recipe, return to today');
  } catch(e) {
    await snap('flows-error');
    errors.push(e.stack);
  } finally { await page.close(); }
}

try {
  for(let i=0;i<sizes.length;i+=3) await Promise.all(sizes.slice(i,i+3).map(measure));
  await moreFlows();
  fs.writeFileSync(dir+'/mobile-report.json',JSON.stringify({report,errors},null,2));
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
