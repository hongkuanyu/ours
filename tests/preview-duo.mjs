import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const readOnly=process.argv.includes('--read-only');
const port=Number(process.argv[2]||(readOnly?4219:4290)),origin='http://127.0.0.1:'+port;
let server;
if(!readOnly){
  process.argv[2]=String(port);
  server=await import('../scripts/preview-duo.mjs');
}
const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||undefined});
const page=await browser.newPage({viewport:{width:1440,height:920},locale:'zh-CN',serviceWorkers:'block'});
page.setDefaultTimeout(8500);
const errors=[],remote=[];
page.on('pageerror',e=>{console.log(e);errors.push(e.message)});
page.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,170),m.location().url.slice(0,96))});
page.on('requestfailed',r=>{
  if (r.failure()?.errorText==='net::ERR_ABORTED') return;
  const url=new URL(r.url());
  console.log('Failed resource',r.failure()?.errorText,url.protocol,url.pathname.slice(0,85));
});
page.on('response',r=>{if(r.status()>=400) console.log('response',r.url().slice(0,100),r.status())});
await page.route(/^https?:/,r=>{
  const url=new URL(r.request().url());
  if (url.hostname!=='127.0.0.1'||![port,port+1,port+2].includes(+url.port)){
    remote.push(url.hostname);return r.abort();
  }
  return r.continue();
});
const shot=async name=>{await page.waitForTimeout(510);await page.screenshot({path:'output/phase2/preview-'+name+'.png'})};
const frame=n=>page.frameLocator('iframe').nth(n);
try{
  await page.goto(origin+'/?scene=constructor');
  const first=frame(0),second=frame(1);
  await first.locator('#todayFocus [data-pair=create]').waitFor();
  await shot('solo');
  await page.selectOption('#device','320x568');
  await first.locator('[data-pair=join]').click();
  await first.locator('#cloudSync:visible').waitFor();
  assert.match(await first.locator('#cloudSync').innerText(),/加入对方的空间/);
  await page.selectOption('#device','390x664');
  await page.click('#pair');
  await first.locator('#todayFocus [data-head-action=advance]').waitFor();
  await second.locator('#todayFocus strong').filter({hasText:'意面'}).waitFor();
  await shot('pair');
  await page.setViewportSize({width:1190,height:726});
  await shot('smaller');
  for (const width of [320,390,720,926,975]) {
    await page.setViewportSize({width,height:815});
    await page.waitForTimeout(180);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    if(width<700){
      await page.locator('.neighbor').first().click();
      await page.waitForFunction(()=>{
        const main=document.querySelector('main');
        return main.scrollLeft+main.clientWidth>=main.scrollWidth-1
      });
      const rect=await page.locator('.screen').last().boundingBox();
      assert.ok(rect.x>=0 && rect.x+rect.width<=width+1);
      if (width===390) await shot('narrow');
      await page.locator('.neighbor').last().click();
      await page.waitForFunction(()=>document.querySelector('main').scrollLeft<1);
    }else{
      assert.ok(await page.evaluate(()=>document.querySelector('main').scrollWidth<=document.querySelector('main').clientWidth+1));
      if(width===720)await shot('tablet');
    }
  }
  await page.setViewportSize({width:1190,height:726});
  await page.waitForTimeout(250);
  if(!process.argv.includes('--read-only')){
    await first.locator('#todayFocus [data-head-action=advance]').click();
    await first.locator('.app-view--life [data-table-action=advance]').waitFor();
    await second.locator('#todayFocus').filter({hasText:'正在做菜'}).waitFor({timeout:16500});
    await shot('order');
    await first.locator('.app-view--life [data-table-action=advance]').click();
    await second.locator('#todayFocus [data-head-action=remember]').waitFor({timeout:16500});
    await second.locator('#todayFocus [data-head-action=remember]').click();
    await second.locator('#timeForm [name=text]').fill('两人份的松露奶油意面。');
    const file={name:'sea.webp',mimeType:'image/webp',buffer:fs.readFileSync('assets/shore-small.webp')};
    await second.locator('#timeFiles').setInputFiles(file);
    await second.locator('#timePreview img').waitFor();
    await second.locator('#storyDialog [data-close]').click();
    await page.locator('#scenes button').nth(3).click();
    await second.locator('#timeDraftEntry').waitFor();
    assert.equal(await first.locator('#timeDraftEntry').isVisible(),false);
    await second.locator('#timeDraftEntry').click();
    await second.locator('#timeForm [type=submit]').click();
    await first.locator('#timeBody .story-open').filter({hasText:'意面'}).waitFor({timeout:17000});
    await first.locator('#timeBody img[src^="blob"]').first().waitFor({timeout:15000});
    await shot('photos');
    await page.locator('#scenes button').first().click();
    await first.locator('#todayFocus').filter({hasText:'查看时光'}).waitFor();
    await first.locator('[data-head-action=remember]').click();
    await first.locator('#storyDialog .story-full').waitFor();
    await first.locator('#storyDialog [data-close]').click();
    console.log('PASS: both sides accept, complete, private photo draft, publish once, other device opens the existing memory');
  }
  await page.locator('#scenes button').nth(1).click();
  await second.locator('#dailyNotesList [data-reply]').first().waitFor();
  await first.locator('#dailyNotesList [data-note-edit]').first().waitFor();
  assert.equal(await second.locator('#dailyNotesList [data-note-edit]').count(),0);
  await shot('notes');
  if(!process.argv.includes('--read-only')){
    await second.locator('#dailyNotesList [data-reply]').first().click();
    await second.locator('#dailyNoteInput').fill('好呀，等我一起回家。');
    await second.locator('#dailyNoteForm button[type=submit]').click();
    const reply=first.locator('.daily-note-item').filter({hasText:'等我一起回家'});
    await reply.waitFor({timeout:17000});
    assert.equal(await reply.locator('[data-note-edit]').count(),0);
    await shot('reply');
    await page.locator('#scenes button').last().click();
    await second.locator('#appSettingsButton').click();
    await second.locator('#displayTheme').selectOption('dark');
    await page.locator('#scenes button').nth(1).click();
    await second.locator('#dailyNotesList blockquote').first().waitFor();
    assert.equal(await second.locator('html').getAttribute('data-appearance'),'dark');
    assert.equal(await first.locator('html').getAttribute('data-appearance'),'light');
    await shot('reply-dark');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(remote,[]);
  console.log('PASS: working local preview, viewport switch, QR-free demo sessions, own vs other notes, zero external requests');
} catch(error) {
  await shot('error');
  console.log('errors',errors,remote);
  for(const frame of page.frames().slice(1))console.log(frame.url(),(await frame.locator('body').innerText()).slice(0,250));
  throw error;
} finally{await browser.close();await server?.stopPreview();}
