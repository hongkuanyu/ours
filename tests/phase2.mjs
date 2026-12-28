import {chromium,webkit} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const base='http://127.0.0.1:4962/';
const out='output/phase2';
fs.mkdirSync(out,{recursive:true});
async function mobile(engine,{width,height},colorScheme='light') {
  const isWebKit=engine===webkit;
  // A regular, disposable profile is required to exercise Blob persistence in WebKit.
  const context=await engine.launchPersistentContext('',{
    executablePath:(isWebKit?process.env.WEBKIT_BIN:process.env.CHROME_BIN)||undefined,
    headless:true,viewport:{width,height},locale:'zh-CN',timezoneId:'Asia/Shanghai',
    colorScheme,serviceWorkers:'block',isMobile:true,hasTouch:true,deviceScaleFactor:1
  });
  const errors=[];
  context.setDefaultTimeout(6500);
  context.on('weberror',e=>errors.push(e.error().message));
  await context.route(/^https?:/,r=>{
    const u=new URL(r.request().url());
    if (u.origin+'/'!==base || r.request().method()!=='GET') return r.abort();
    const path='_site/'+(u.pathname.slice(1)||'index.html');
    return fs.existsSync(path)?r.fulfill({path}):r.abort();
  });
  let page=context.pages()[0]||await context.newPage();
  const goto=async route=>{
    await page.goto(base+'#/'+route);
    await page.waitForSelector('[data-app-view="'+route.split('/')[0]+'"]:visible');
    await page.waitForTimeout(100);
  };
  const tap=async s=>{await page.locator(s).first().tap(); await page.waitForTimeout(145)};
  const hidden=s=>page.waitForSelector(s,{state:'hidden'});
  const snap=async (name,verify=true)=>{
    await page.waitForTimeout(320);
    await page.screenshot({path:out+'/'+(isWebKit?'i-':'a-')+name+'.png'});
    if(verify) assert.ok(await page.evaluate(()=>{
      const work=document.querySelector('.app-workspace');
      return document.documentElement.scrollWidth<=innerWidth+1 && work.scrollWidth<=work.clientWidth+1;
    }),'overflow at '+name);
  };
  const reopen=async route=>{
    const next=await context.newPage();
    await page.close({runBeforeUnload:false});
    page=next;
    await goto(route);
    return next;
  };
  return {context,errors,page,goto,tap,hidden,snap,reopen};
}
// Chromium receives genuine touch input through its driver. Exercise the same
// handlers with DOM events in WebKit, whose driver only exposes single taps.
async function touchDriver(page,isWebKit) {
  const client=isWebKit?null:await page.context().newCDPSession(page);
  async function stroke(selector,positions) {
    const element=page.locator(selector).first();
    const rect=await element.boundingBox();
    assert.ok(rect,selector);
    const center={x:rect.x+rect.width/2,y:rect.y+rect.height/2};
    if (!client) {
      await element.evaluate((target,{positions,center})=>{
        const photo=target.matches('.photo-stage');
        const points=positions.map(frame=>frame.map(([x,y],i)=>({identifier:i,clientX:center.x+x,clientY:center.y+y})));
        points.forEach((p,i)=>{
          if (photo) {
            const event=new Event(i?'touchmove':'touchstart',{bubbles:true,cancelable:true});
            Object.assign(event,{touches:p,changedTouches:p});
            target.dispatchEvent(event);
          } else target.dispatchEvent(new PointerEvent(i?'pointermove':'pointerdown',{...p[0],bubbles:true,pointerId:1,isPrimary:true,button:0,pointerType:'touch'}));
        });
        if (photo) {
          const event=new Event('touchend',{bubbles:true,cancelable:true});
          Object.assign(event,{touches:[],changedTouches:points.at(-1)});
          target.dispatchEvent(event);
        } else target.dispatchEvent(new PointerEvent('pointerup',{...points.at(-1)[0],bubbles:true,pointerId:1,isPrimary:true,button:0,pointerType:'touch'}));
      },{positions,center});
    } else {
      for (const [i,frame] of positions.entries()) {
        await client.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',
          touchPoints:frame.map(([x,y],id)=>({id,x:center.x+x,y:center.y+y}))});
        await page.waitForTimeout(24);
      }
      await client.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    }
    await page.waitForTimeout(110);
  }
  return stroke;
}
const deviceSizes={chromium:{width:412,height:839},webkit:{width:390,height:664}};
const files=['shore-small.webp','pig-icon.jpg'].map((name,i)=>({
  name,mimeType:i?'image/jpeg':'image/webp',buffer:fs.readFileSync('assets/'+name)
}));
async function exercise(engine){
  const label=engine.name(),isWebKit=engine===webkit;
  const {page:initial,context,errors,goto,tap,hidden,snap,reopen}=await mobile(engine,deviceSizes[label]);
  let page=initial;
  try {
    await goto('today');
    await snap('home');
    assert.equal(await page.locator('#todayFocus [data-pair=join]').isVisible(),true);
    assert.ok(await page.evaluate(()=>document.querySelector('#todayFocus').getBoundingClientRect().bottom<=document.querySelector('.app-liquid-dock').getBoundingClientRect().top));
    await tap('[data-pair=join]');
    await page.waitForSelector('#cloudEmail');
    assert.match(await page.innerText('#cloudAuthForm'),/加入对方的空间/);
    await snap('join');
    await goto('today');
    await tap('[data-pair=create]');
    assert.match(await page.innerText('#cloudAuthForm'),/创建我们的空间/);
    await goto('today');
    await tap('[data-pair=later]');
    assert.equal(await page.isVisible('#todayFocus'),false);
    console.log('PASS',label,'invite, join and skip, no account');
    await goto('memories');
    await tap('#addMemory');
    await page.fill('#timeForm textarea[name=text]','上次说好的，再看一次日落。');
    await page.check('#timeForm [name=original]');
    await page.setInputFiles('#timeFiles',files);
    await page.waitForSelector('#timePreview [data-first="1"]');
    await tap('#timePreview [data-first="1"]');
    const drafts=()=>page.evaluate(()=>window.OURS_STORE.getJSON('ours-time-drafts-v1',{}));
    const before=(await drafts()).new;
    assert.equal(before.photos.length,2);
    assert.ok(before.photos.every(id=>id.startsWith('draft-photo-')));
    assert.ok(await page.evaluate(()=>window.OURS_TIME.all().length===0));
    assert.match(await page.innerText('#timeDraftLabel'),/本机/);
    await snap('draft');
    page=await reopen('memories');
    await tap('#timeDraftEntry');
    assert.equal(await page.inputValue('#timeForm textarea[name=text]'),before.fields.text);
    assert.ok(await page.isChecked('#timeForm [name=original]'));
    assert.deepEqual((await drafts()).new.photos,before.photos);
    await page.waitForFunction(()=>document.querySelectorAll('#timePreview img').length===2 && [...document.querySelectorAll('#timePreview img')].every(img=>img.naturalWidth));
    await snap('restored');
    const stroke=await touchDriver(page,isWebKit);
    if (!isWebKit) {
      await stroke('#storyDialog header',[[[0,0]],[[0,30]],[[0,84]],[[0,138]]]);
      await hidden('#storyDialog');
      await page.waitForFunction(()=>!history.state?.oursLayer && !document.body.classList.contains('modal-open'));
      await page.waitForTimeout(330);
    } else {
      await tap('#storyDialog [data-close]');
      await hidden('#storyDialog');
    }
    assert.equal((await drafts()).new.fields.text,before.fields.text);
    await page.evaluate(async()=>{
      const store=window.OURS_STORE;
      const {blob}=await store.archive();
      window.zipBackup=new File([blob],'ours.zip',{type:'application/zip'});
    });
    await tap('#timeDraftEntry');
    page.once('dialog',d=>d.accept());
    await tap('#discardTimeDraft');
    await hidden('#storyDialog');
    await page.waitForFunction(async()=>!(await window.OURS_STORE.listPhotoIds()).length);
    assert.deepEqual(await drafts(),{});
    await page.evaluate(async()=>{await window.OURS_STORE.restoreFile(window.zipBackup,()=>true);window.OURS_TIME.render()});
    await tap('#timeDraftEntry');
    assert.equal(await page.inputValue('#timeForm textarea[name=text]'),before.fields.text);
    await page.evaluate(()=>{const form=document.querySelector('#timeForm');form.requestSubmit();form.requestSubmit()});
    await hidden('#storyDialog');
    await page.waitForFunction(async()=> (await window.OURS_STORE.listPhotoIds()).length===2);
    await page.reload();
    assert.deepEqual(await drafts(),{});
    const memories=()=>page.evaluate(()=>window.OURS_TIME.all());
    const list=await memories();
    assert.equal(list.length,1);
    assert.equal(await page.evaluate(()=>window.OURS_STORE.getPhoto(window.OURS_TIME.all()[0].photoId).then(b=>b.size)),files[1].buffer.length);
    assert.ok(!JSON.stringify(list).includes('draft-photo-'));
    console.log('PASS',label,'forced close, cover order, original blobs, draft discard, ZIP restore, double submit');
    await tap('[data-view=wall]');
    await tap('.photo-wall [data-zoom="0"]');
    const ready=()=>page.waitForFunction(()=>document.querySelector('#photoViewer img')?.naturalWidth);
    await ready();
    const stage='.photo-stage';
    await stroke(stage,[[[-40,0],[40,0]],[[-66,0],[66,0]],[[-105,0],[105,0]]]);
    assert.ok(await page.evaluate(()=>new DOMMatrix(getComputedStyle(document.querySelector('#photoViewer img')).transform).a>1.5));
    await stroke(stage,[[[0,0]],[[0,60]],[[0,133]]]);
    assert.ok(await page.isVisible('#photoViewer'));
    await snap('zoom');
    await stroke(stage,[[[-110,0],[110,0]],[[-50,0],[50,0]],[[-23,0],[23,0]]]);
    await stroke(stage,[[[90,0]],[[20,0]],[[-72,0]]]);
    await ready();
    assert.match(await page.innerText('#photoViewer header'),/2 \/ 2/);
    await stroke(stage,[[[0,0]],[[0,60]],[[0,141]]]);
    await hidden('#photoViewer');
    assert.ok(await page.isVisible('.photo-wall'));
    console.log('PASS',label,'pinch, pan without dismissal, return to scale, swipe, drag down');
    await goto('life/weeklyMenuCard');
    await tap('[data-weekly-slot$="|dinner"]');
    await page.selectOption('#weeklyDishSelect',{index:2});
    await tap('#weeklySlotForm [type=submit]');
    await hidden('#weeklySlotLayer');
    const dish=await page.evaluate(()=>window.OURS_APP.getAllDishes()[1].name);
    await goto('today');
    assert.match(await page.innerText('#todayFocus .today-detail'),/晚餐/);
    assert.equal(await page.locator('#todayFocus strong').innerText(),dish);
    assert.equal(await page.isVisible('.meal-next'),false);
    await snap('tonight');
    await tap('[data-start-dish]');
    assert.equal(await page.innerText('#cookingModeTitle'),dish);
    await tap('#cookNext');
    await tap('#cookTimerMinutes');
    await page.fill('#cookTimerMinutes','7');
    await tap('#cookTimerStart');
    await page.waitForFunction(()=>document.querySelector('#cookTimerDisplay').textContent.startsWith('06:'));
    await page.waitForTimeout(1250);
    await snap('timer');
    const time=()=>page.textContent('#cookTimerDisplay');
    const secs=async()=>{const [m,s]=(await time()).split(':');return 60*Number(m)+Number(s)};
    assert.ok(await secs()<419);
    await tap('#cookTimerStart');
    const paused=await secs();
    await page.waitForTimeout(1300);
    assert.equal(await secs(),paused);
    await tap('#cookTimerStart');
    await tap('#cookPause');
    await hidden('#cookingModeLayer');
    await page.waitForTimeout(1300);
    await page.reload();
    await tap('[data-start-dish]');
    assert.ok(await secs()<paused);
    assert.equal(await page.inputValue('#cookTimerMinutes'),'7');
    await tap('#cookTimerReset');
    assert.equal(await time(),'05:00');
    assert.ok(await page.isEnabled('#cookTimerMinutes'));
    await tap('#cookPause');
    await hidden('#cookingModeLayer');
    await goto('life/weeklyMenuCard');
    await tap('[data-cook-meal=dinner]');
    await page.fill('#cookTimerMinutes','1');
    await tap('#cookTimerStart');
    const timerTime=()=>page.getAttribute('#cookTimerDisplay','data-state');
    assert.equal(await timerTime(),'running');
    // Simulate returning after a native clock jump, without forcing a background notification.
    await page.evaluate(()=>{const now=Date.now.bind(Date);Date.now=()=>now()+61000;document.dispatchEvent(new Event('visibilitychange'))});
    await page.waitForFunction(()=>document.querySelector('#cookTimerDisplay').dataset.state==='done');
    assert.equal(await time(),'00:00');
    await tap('#cookTimerReset');
    console.log('PASS',label,'dinner first, timer from weekly menu and home, pause, reload, resume, expiry, reset');
    for(let i=0;i<16 && !await page.locator('#cookModeFinish').evaluate(el=>el.classList.contains('is-ready'));i++) await tap('#cookNext');
    await tap('#cookModeFinish');
    await page.waitForSelector('#resultCookNotes');
    await page.fill('#resultCookNotes','大火快炒，刚刚好。');
    await tap('#saveCookingResult');
    await page.waitForSelector('[data-cook-result=memory]');
    await snap('dinner-done');
    await tap('[data-cook-result=memory]');
    await page.waitForSelector('#timeForm');
    assert.ok((await page.inputValue('#timeForm input[name=title]')).includes(dish));
    assert.match(await page.inputValue('#timeForm textarea[name=text]'),/刚刚好/);
    await tap('#timeForm [type=submit]');
    await hidden('#storyDialog');
    assert.equal((await memories()).filter(m=>m.cookingLogId).length,1);
    await goto('plans');
    await snap('plans');
    assert.equal(await page.locator('[data-select-day]').count(),7);
    const selected=()=>page.getAttribute('[data-select-day][aria-pressed=true]','data-select-day');
    const today=await selected();
    await tap('#scheduleNextMonth');
    assert.equal(Date.parse(await selected())-Date.parse(today),7*86400000);
    await tap('#schedulePrevMonth');
    assert.equal(await selected(),today);
    await tap('#calendarMonthLabel');
    assert.ok(await page.locator('[data-select-day]').count()>=28);
    await tap('#calendarMonthLabel');
    await tap('#scheduleOptions');
    await tap('[data-schedule-view=list]');
    await tap('[data-show-calendar]');
    await tap('#addEvent');
    await page.fill('#eventTitle','湖边散步');
    await page.fill('#eventPlaceName','老码头');
    await page.locator('#eventPrepItems').evaluate(el=>{
      const parent=el.closest('details');
      if (parent) parent.open=true;
      el.value='带相机\n带外套';
      el.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await page.selectOption('#eventStatus','confirmed');
    if(await page.isChecked('#eventAllDay')) await page.uncheck('#eventAllDay');
    await page.fill('#eventStartTime','23:58');
    await page.fill('#eventEndTime','23:59');
    await tap('#eventForm [type=submit]');
    await hidden('#eventEditorLayer');
    await snap('agenda');
    assert.match(await page.innerText('#agendaLead'),/湖边散步/);
    assert.equal(await page.locator('#schedule [data-event-card]:visible').count(),1);
    await tap('#agendaLead summary');
    await tap('#agendaLead [data-prep-event]');
    assert.equal(await page.locator('#agendaLead details[open] [data-prep-event]:checked').count(),1);
    assert.match(await page.innerText('#agendaLead summary'),/1\/2/);
    await snap('agenda-tools');
    await tap('#agendaLead summary');
    await goto('today');
    await snap('evening');
    assert.match(await page.innerText('#todayFocus'),/湖边散步/);
    await tap('#todayFocus .is-main');
    assert.equal(await page.inputValue('#eventTitle'),'湖边散步');
    await tap('#closeEventEditor');
    await hidden('#eventEditorLayer');
    console.log('PASS',label,'cooking result → memory, week & month, list, next event reopens correct editor');
    await goto('us');
    await tap('#appSettingsButton');
    await page.selectOption('#displayTheme','dark');
    await page.selectOption('#displaySize','large');
    await snap('display');
    await page.reload();
    assert.equal(await page.getAttribute('html','data-appearance'),'dark');
    assert.equal(await page.getAttribute('html','data-text-size'),'large');
    await goto('plans');
    await snap('night-agenda');
    await goto('today');
    await snap('night-home');
    await goto('life');
    await snap('night-life');
    await goto('memories');
    await snap('night-journal');
    assert.deepEqual(errors,[]);
    console.log('PASS',label,'dark mode, large text, persists on restart');
  } catch(error) {
    await snap('failure',false).catch(()=>{});
    console.error(label,page.url(),errors);
    throw error;
  } finally { await context.close(); }
}
for (const engine of process.argv.includes('--webkit')?[webkit]:process.argv.includes('--both')?[chromium,webkit]:[chromium]) await exercise(engine);
