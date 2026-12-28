// Serve the actual built worker over loopback. No real logins or push delivery.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import {chromium} from 'playwright';

const preview = path.resolve(process.argv.includes('--duo')?'output/phase2/app':'output/pwa');
const production = path.resolve('_site');
const dir = 'output/phase1';
fs.mkdirSync(dir, {recursive:true});
const types = {
  '.html':'text/html; charset=utf-8', '.js':'application/javascript; charset=utf-8', '.css':'text/css',
  '.png':'image/png', '.jpg':'image/jpeg', '.svg':'image/svg+xml', '.webp':'image/webp',
  '.webmanifest':'application/manifest+json'
};
let failPicture = true;
let secondVersion = false;
const requests = [];
const server = http.createServer((req, res) => {
  const url = new URL(req.url,'http://localhost');
  requests.push(url.pathname);
  const [,scope,...parts] = url.pathname.split('/');
  const root = scope === 'ours' ? preview : production;
  const file = path.resolve(root, parts.join('/') || 'index.html');
  if (!['ours','live'].includes(scope)) {
    res.writeHead(200,{'Content-Type':'text/html'});
    res.end('<title>Other site</title>');
    return;
  }
  if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || (failPicture && file.endsWith('dessert.webp'))) {
    res.writeHead(404);res.end();return;
  }
  res.writeHead(200, {'Content-Type':types[path.extname(file)] || 'text/plain','Cache-Control':'no-cache'});
  let data = fs.readFileSync(file);
  if (secondVersion && file.endsWith('service-worker.js')) {
    data = data.toString().replace(/ours-supper-[a-f0-9]{10}/, 'ours-supper-abcd123456');
  }
  res.end(data);
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const root = origin + '/ours/';
const browser = await chromium.launch({executablePath:process.env.CHROME_BIN || undefined});
const errors = [], external = [];
const phone = {viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,reducedMotion:'reduce',locale:'zh-CN',timezoneId:'Asia/Shanghai'};
let page;
const contextFor = async (extra={}) => {
  const context = await browser.newContext({...phone,...extra});
  context.setDefaultTimeout(6500);
  context.on('page', p => p.on('pageerror',e=>errors.push(e.message)));
  context.on('request', request => {
    if (!request.url().startsWith(origin+'/') && /^https?:/.test(request.url())) external.push(request.url());
  });
  return context;
};
const shot = async name=>page.screenshot({path:dir+'/'+name+'.png',animations:'disabled'});
const visible = selector=>page.waitForSelector(selector,{state:'visible'});
const ready = async () => {
  await page.waitForFunction(()=>!!navigator.serviceWorker.controller);
  await page.waitForFunction(()=>/可以离线使用|当前离线/.test(document.querySelector('#offlineTitle').textContent));
};
const tap = async selector => { await page.locator(selector).first().tap(); await page.waitForTimeout(100); };
const back = async () => { await page.goBack(); await page.waitForTimeout(180); };
const saved = async key => page.evaluate(k=>window.OURS_STORE.getJSON(k,null),key);
const visit = async route=>{await page.goto(root+'#/'+route);await visible('.app-view.is-active');await page.waitForTimeout(100)};
try {
  const context = await contextFor();
  page = await context.newPage();
  await visit('us/appSiteFooter');
  await ready();
  assert.match(await page.textContent('#offlineDetails'),/还有 1 张/);
  await shot('offline-partial');
  failPicture = false;
  await tap('#offlineRetry');
  await page.waitForFunction(()=>document.querySelector('#offlineRetry').hidden && document.querySelector('#offlineDetails').textContent.includes('本机记录'));
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    return (await (await caches.open(names[0])).keys()).map(r=>r.url);
  });
  assert.ok(cached.some(url=>url.endsWith('/assets/zip-core.min.js')));
  assert.ok(cached.some(url=>url.endsWith('/assets/menu/dessert.webp')));
  assert.ok(cached.every(url=>url.startsWith(root) && !url.includes('?')));
  await shot('offline-ready');
  console.log('PASS: scoped first installation, optional asset failure, retry and complete offline cache',cached.length);
  await page.evaluate(()=>{
    const prompt=new Event('beforeinstallprompt',{cancelable:true});
    prompt.prompt=async()=>window.testPromptCount=(window.testPromptCount||0)+1;
    prompt.userChoice=Promise.resolve({outcome:'dismissed'});
    window.dispatchEvent(prompt);
  });
  await tap('#installAppFooter');
  await visible('#installNow');
  await tap('#installNow');
  assert.equal(await page.evaluate(()=>window.testPromptCount),1);
  assert.equal(await page.isVisible('#installNow'),false);
  assert.ok(await page.isVisible('#installSteps'));
  await back();
  await page.waitForSelector('#installLayer',{state:'hidden'});
  await page.evaluate(()=>window.dispatchEvent(new Event('appinstalled')));
  assert.equal(await page.isVisible('#installAppFooter'),false);
  console.log('PASS: synthetic native-prompt cancellation, manual fallback and installed state');

  await visit('plans');
  assert.equal(await page.locator('[data-select-day]').count(),7);
  await tap('#calendarMonthLabel');
  assert.ok(await page.locator('[data-select-day]').count()>=28);
  await tap('#scheduleNextMonth');
  const picked = await page.locator('[data-select-day]').evaluateAll(buttons=>buttons[16].dataset.selectDay);
  await tap('[data-select-day="'+picked+'"]');
  await tap('#addEvent');
  assert.equal(await page.inputValue('#eventDate'),picked);
  await page.fill('#eventTitle','雨天约会');
  await page.fill('#eventPlaceName','湖边');
  await back();
  assert.equal(await page.isVisible('#eventForm'),false);
  assert.equal(await page.isVisible('#scheduleDrafts'),true);
  await visit('life');
  await tap('.dish-add');
  await tap('#orderFab');
  await page.fill('#orderNote','米饭多煮一点');
  await page.fill('#mealTime','18:40');
  await back();
  await visit('life/weeklyMenuCard');
  await tap('.weekly-slot');
  await page.fill('#weeklyTempDish','热汤');
  await back();
  await context.setOffline(true);
  await page.close();
  page = await context.newPage();
  await visit('us/appSiteFooter');
  await ready();
  assert.match(await page.innerText('#offlineTitle'),/当前离线/);
  await shot('offline-cold-start');
  await visit('life');
  await tap('#orderFab');
  assert.equal(await page.inputValue('#orderNote'),'米饭多煮一点');
  assert.equal(await page.inputValue('#mealTime'),'18:40');
  await tap('#submitOrder');
  assert.equal(await saved('ours-order-draft-v1'),null);
  assert.equal((await saved('ours-supper-last-order-v2')).mealTime,'18:40');
  await back();
  await visit('life/weeklyMenuCard');
  await tap('.weekly-slot');
  assert.equal(await page.inputValue('#weeklyTempDish'),'热汤');
  await tap('#weeklySlotForm [type=submit]');
  await visit('plans');
  await tap('[data-continue-date]');
  assert.equal(await page.inputValue('#eventTitle'),'雨天约会');
  assert.equal(await page.inputValue('#eventDate'),picked);
  assert.equal(await page.inputValue('#eventPlaceName'),'湖边');
  await shot('restored-event');
  await tap('#eventForm [type=submit]');
  assert.equal(await saved('ours-form-drafts-v1'),null);
  assert.equal((await saved('ours-events-v1')).find(item=>item.title==='雨天约会').date,picked);
  const all = await page.evaluate(async urls=>Promise.all(urls.map(url=>fetch(url).then(res=>res.ok).catch(()=>false))),cached);
  assert.ok(all.every(Boolean));
  console.log('PASS: offline cold relaunch, all cached files, selected date, back, meal, order and event drafts');
  await visit('us/appSiteFooter');
  const download = page.waitForEvent('download');
  page.once('dialog', d=>d.accept());
  await tap('#exportData');
  const file = await download;
  const zip = {name:'OURS.zip',mimeType:'application/zip',buffer:fs.readFileSync(await file.path())};
  await page.evaluate(()=>window.OURS_STORE.setJSON('ours-events-v1',[]));
  let confirmation='';
  page.once('dialog',d=>{confirmation=d.message();return d.dismiss()});
  await page.setInputFiles('#importDataFile',zip);
  await page.waitForFunction(()=>!document.querySelector('#importData').disabled);
  assert.match(confirmation,/1 条约会/);
  assert.deepEqual(await saved('ours-events-v1'),[]);
  await page.setInputFiles('#importDataFile',{name:'broken.zip',mimeType:'application/zip',buffer:Buffer.from('invalid')});
  await page.waitForFunction(()=>!document.querySelector('#importData').disabled);
  assert.deepEqual(await saved('ours-events-v1'),[]);
  page.once('dialog',d=>d.accept());
  await Promise.all([page.waitForEvent('load'),page.setInputFiles('#importDataFile',zip)]);
  await ready();
  assert.ok((await saved('ours-events-v1')).some(item=>item.title==='雨天约会'));
  assert.equal(await page.evaluate(()=>window.OURS_CLOUD.configured),false);
  assert.deepEqual(external,[]);
  console.log('PASS: offline ZIP export, preflight counts, cancelled and broken backups, verified restore after reload');
  await context.setOffline(false);
  await page.waitForFunction(()=>document.querySelector('#offlineTitle').textContent==='可以离线使用');
  secondVersion = true;
  await page.evaluate(async()=>{await (await navigator.serviceWorker.ready).update()});
  await visible('#appUpdateToast');
  await page.waitForFunction(async()=>!!(await navigator.serviceWorker.ready).waiting);
  assert.equal((await page.evaluate(()=>caches.keys())).length,2);
  await tap('#appUpdateLater');
  await page.waitForTimeout(300);
  assert.equal(await page.isVisible('#appUpdateToast'),false);
  await tap('[data-app-action=check-update]');
  await visible('#appUpdateToast');
  page.once('dialog',d=>d.accept());
  await Promise.all([page.waitForEvent('load'),tap('#appUpdateNow')]);
  await ready();
  const version = await page.evaluate(()=>caches.keys());
  assert.equal(version.length,1);
  assert.match(version[0],/abcd123456/);
  assert.ok((await saved('ours-events-v1')).some(item=>item.title==='雨天约会'));
  console.log('PASS: delayed update, explicit activation, previous cache removed, saved data retained');
  const ios = await contextFor({userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1'});
  page=await ios.newPage();
  await ios.addInitScript(()=>window.addEventListener('beforeinstallprompt',e=>e.stopImmediatePropagation(),true));
  await visit('us/appSiteFooter');
  await tap('#installAppFooter');
  await visible('#installSteps');
  assert.match(await page.innerText('#installCopy'),/Safari/);
  assert.match(await page.innerText('#installSteps'),/添加到主屏幕/);
  assert.equal(await page.isVisible('#installNow'),false);
  await shot('ios-instructions');
  await tap('#closeInstall');
  await ios.addInitScript(()=>Object.defineProperty(navigator,'standalone',{value:true}));
  await page.reload();
  await ready();
  assert.match(await page.innerText('#installHeading'),/已安装/);
  assert.equal(await page.isVisible('#installAppFooter'),false);
  console.log('PASS: simulated iPhone manual install instructions and standalone mode');
  await ios.close();
  // Test the production worker and app without credentials, an external service or a real notification.
  const pushContext = await contextFor();
  await pushContext.route('**/*',r=>r.request().url().startsWith(origin+'/') ? r.continue() : r.abort());
  page = await pushContext.newPage();
  const liveRoot = origin+'/live/';
  await page.goto(liveRoot+'#/today');
  await ready();
  const worker = pushContext.serviceWorkers().find(sw=>sw.url().startsWith(liveRoot));
  assert.ok(worker);
  await tap('#appNotificationsButton');
  await visible('#notificationLayer');
  assert.equal(await page.isVisible('#notificationMarkAll'),false);
  assert.equal(await page.isVisible('#notificationUnreadSummary'),false);
  await shot('guest-notification');
  await back();
  await page.waitForSelector('#notificationLayer',{state:'hidden'});
  const other = await pushContext.newPage();
  await other.goto(origin+'/another-site/');
  await other.evaluate(()=>navigator.serviceWorker.addEventListener('message',()=>window.unrelatedMessage=true));
  const dispatch = async (kind, data)=>worker.evaluate(async ({kind,data}) => {
    let work, notification, opened;
    const old = self.registration.showNotification;
    const oldOpen = self.clients.openWindow;
    self.registration.showNotification=async(title,options)=>{notification={title,...options}};
    self.clients.openWindow=async(url)=>{opened=url};
    try {
      const event = new Event(kind);
      event.waitUntil = p=>{work=p};
      if (kind==='push') event.data = {json:()=>data};
      else event.notification = {data,close(){}};
      self.dispatchEvent(event);
      await work;
      return {notification,opened};
    } finally {
      self.registration.showNotification=old;
      self.clients.openWindow=oldOpen;
    }
  },{kind,data});
  const eventId='test-local-event';
  const {notification}=await dispatch('push',{eventId,targetRoute:'plans',targetAnchor:'schedule',category:'dates'});
  assert.deepEqual(notification.data,{eventId,route:'plans',anchor:'schedule'});
  const bad = await dispatch('push',{targetRoute:'https://example.invalid/',targetAnchor:'bad'});
  assert.equal(bad.notification.data.route,'today');
  assert.equal(bad.notification.data.anchor,'');
  await dispatch('notificationclick',notification.data);
  await visible('#notificationLayer');
  await back();
  await page.waitForTimeout(600);
  assert.equal(await page.isVisible('#notificationLayer'),false);
  assert.equal(await other.evaluate(()=>Boolean(window.unrelatedMessage)),false);
  await page.evaluate(eventId=>{
    const api=window.OURS_CLOUD;
    const data = [{id:'local-event',title:'两个人去看展',date:'2032-04-02',status:'planned',allDay:true}];
    window.OURS_STORE.setJSON('ours-events-v1',data);
    document.dispatchEvent(new CustomEvent('ours:data-changed',{detail:{source:'cloud'}}));
    window.pushMarks=[];
    api.getAuth=()=>({authenticated:true,configured:true,paired:true,syncEnabled:false,user:{id:'offline-fixture'}});
    api.rpc=async(name,args)=>{
      if(name==='ours_list_notifications')return [{event_id:eventId,target_route:'plans',target_anchor:'schedule',
        category:'dates',entity_type:'event',entity_id:'local-event',title:'测试通知',created_at:new Date().toISOString()}];
      if(name==='ours_mark_notification_read')window.pushMarks.push(args.p_event_id);
      return [];
    };
    window.dispatchEvent(new CustomEvent('ours:cloud-session-changed'));
  },eventId);
  await visible('#eventForm');
  assert.equal(await page.inputValue('#eventTitle'),'两个人去看展');
  await back();
  await tap('#addEvent');
  await page.fill('#eventTitle','没有写完的约会');
  await dispatch('notificationclick',notification.data);
  await page.waitForTimeout(600);
  assert.equal(await page.inputValue('#eventTitle'),'没有写完的约会');
  assert.equal(await page.evaluate(()=>window.pushMarks.length),1);
  await back();
  await page.waitForFunction(()=>document.querySelector('#eventTitle').value==='两个人去看展'&&!document.querySelector('#eventEditorLayer').hidden);
  assert.equal(await page.evaluate(()=>window.pushMarks.length),2);
  assert.ok(Object.values(await saved('ours-form-drafts-v1')).some(d=>d.fields.eventTitle==='没有写完的约会'));
  await back();
  const outside = await pushContext.newPage();
  await outside.goto(origin+'/outside/');
  // Stub the window list only for the cold-start case. Open the returned URL as a fresh navigation.
  await worker.evaluate(()=>{self.clients.matchAll=async()=>[]});
  const cold=await dispatch('notificationclick',{...notification.data,url:'https://example.invalid/'});
  assert.ok(cold.opened.startsWith(liveRoot+'?push_event='));
  assert.equal(new URL(cold.opened).hash,'#/plans/schedule');
  await outside.goto(cold.opened);
  await outside.waitForSelector('#notificationLayer');
  assert.ok(!outside.url().includes('push_event'));
  assert.match(await outside.innerText('#notificationLayer'),/登录/);
  console.log('PASS: synthetic push dispatch and click, scoped windows, guest gate, pending deep link, draft protection and cold URL');
  await pushContext.close();
  page=await context.newPage();
  await page.goto(root+'?shortcut=event#/plans');
  await visible('#eventForm');
  assert.equal(new URL(page.url()).search,'');
  await back();
  await page.goto(root+'?shortcut=memory#/memories');
  await visible('#timeForm');
  await back();
  console.log('PASS: app shortcuts for events and memories');
  assert.deepEqual(external,[]);
  assert.deepEqual(errors,[]);
} catch (e) {
  if (page && !page.isClosed()) {
    console.log('Failed at',page.url(),'errors',errors,'requests',requests.length);
    console.log((await page.locator('body').innerText()).slice(0,520));
    await shot('pwa-error');
  }
  throw e;
} finally {
  await browser.close();
  server.close();
}
