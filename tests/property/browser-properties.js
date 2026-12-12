async (page) => {
  const errors=[]; page.on('pageerror',e=>errors.push(e.message)); page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  const results=[];
  const check=(name,cases,fn)=>{results.push({name,cases,ok:Boolean(fn())})};
  const rng=(seed=>()=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;return(seed>>>0)/4294967296})(0x91c0ffee);
  const rand=(a,b)=>a+Math.floor(rng()*(b-a+1));
  const str=(n=40)=>{const chars=[...'abcXYZ0123中文，。_-/#\n'];let s='';for(let i=0;i<rand(0,n);i++)s+=chars[rand(0,chars.length-1)];return s};
  await page.goto('http://127.0.0.1:4192/?browser-properties=1#/today',{waitUntil:'domcontentloaded'});
  await page.evaluate(async()=>{localStorage.clear();sessionStorage.clear();for(const r of await navigator.serviceWorker.getRegistrations())await r.unregister();for(const k of await caches.keys())await caches.delete(k)});
  await page.reload({waitUntil:'domcontentloaded'}); await page.waitForTimeout(1000);

  const lazyInitial=await page.evaluate(()=>({
    dishes:document.querySelectorAll('#dishGrid .dish-card').length,
    gifts:Boolean(document.querySelector('#giftShelf')),
    preferences:Boolean(document.querySelector('#preferenceShelf')),
    todos:Boolean(document.querySelector('#sharedTodos')),
    calendar:document.querySelector('#scheduleCalendar')?.children.length||0,
    weekly:document.querySelector('#weeklyMenuGrid')?.children.length||0,
  }));
  check('route rendering stays lazy before navigation',5,()=>lazyInitial.dishes===0&&!lazyInitial.gifts&&!lazyInitial.preferences&&!lazyInitial.todos&&lazyInitial.calendar===0&&lazyInitial.weekly===0);

  let relationOk=true;
  for(let i=0;i<80;i++){
    const raw=[];
    for(let j=0;j<rand(0,30);j++) raw.push({id:rng()<.5?str(12):'',type:['daily','date','fight','repair','special','bad',''][rand(0,6)],title:rng()<.6?str(40):'',date:rng()<.7?`2026-${String(rand(1,12)).padStart(2,'0')}-${String(rand(1,28)).padStart(2,'0')}`:'bad',details:str(50),repair:str(50),createdAt:new Date(2026,0,1+j).toISOString(),updatedAt:new Date(2026,1,1+j).toISOString()});
    const got=await page.evaluate(async input=>{localStorage.setItem('ours-relationship-log-v1',JSON.stringify(input));window.OURS_RELATIONSHIP_LOG.reload();return window.OURS_RELATIONSHIP_LOG.getEntries()},raw);
    if(got.some(x=>!x.id||!x.title||!/^\d{4}-\d{2}-\d{2}$/.test(x.date))) relationOk=false;
    for(let k=1;k<got.length;k++) if(got[k-1].date<got[k].date) relationOk=false;
    if(new Set(got.map(x=>x.id)).size!==got.length) relationOk=false;
  }
  check('relationship normalization and sort',80,()=>relationOk);

  let backupOk=true;
  for(let i=0;i<20;i++){
    const entries=Array.from({length:rand(1,8)},(_,j)=>({id:`b-${i}-${j}`,type:'special',title:`备份 ${i}-${j}`,date:'2026-12-12',details:str(50),repair:str(30),author:'宝宝',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}));
    const ok=await page.evaluate(async value=>{localStorage.setItem('ours-relationship-log-v1',JSON.stringify(value));const payload=await window.OURS_STORE.exportData();localStorage.removeItem('ours-relationship-log-v1');await window.OURS_STORE.importData(payload);return JSON.parse(localStorage.getItem('ours-relationship-log-v1')||'[]')},entries);
    if(ok.length!==entries.length||ok[0]?.title!==entries[0].title) backupOk=false;
  }
  check('backup round-trip',20,()=>backupOk);

  const widths=[];for(let i=0;i<24;i++)widths.push(rand(320,1440));
  const layout=[];
  for(const width of widths){
    await page.setViewportSize({width,height:844});
    for(const route of ['today','plans','memories','life','us']){
      await page.evaluate(r=>window.OURS_APP_SHELL.navigate(r,'',{focus:false}),route);
      await page.waitForTimeout(70);
      const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
      if(overflow>0)layout.push({width,route,overflow});
    }
  }
  check('no horizontal overflow',widths.length*5,()=>layout.length===0);

  const aliases=['home','recent','schedule','wishes','daily','menu','cooking','dates','timeline','order','relationship','play','play-more','vault'];
  const routeOk=await page.evaluate(async aliases=>{const expected={home:'today',recent:'today',schedule:'plans',wishes:'plans',daily:'memories',menu:'life',cooking:'life',dates:'plans',timeline:'memories',order:'life',relationship:'memories',play:'memories','play-more':'memories',vault:'us'};const bad=[];for(const alias of aliases){location.hash=`#/${alias}`;window.dispatchEvent(new HashChangeEvent('hashchange'));await new Promise(r=>setTimeout(r,80));if(window.OURS_APP_SHELL.currentRoute()!==expected[alias])bad.push({alias,actual:window.OURS_APP_SHELL.currentRoute()})}return bad},aliases);
  check('legacy routes resolve',aliases.length,()=>routeOk.length===0);

  const duplicateIds=await page.evaluate(()=>{const seen=new Set(),dupes=[];for(const el of document.querySelectorAll('[id]')){if(seen.has(el.id))dupes.push(el.id);seen.add(el.id)}return [...new Set(dupes)]});
  check('unique DOM ids',1,()=>duplicateIds.length===0);
  return JSON.stringify({results,duplicateIds,errors,ok:results.every(r=>r.ok)&&errors.length===0});
}