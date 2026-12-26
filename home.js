// Secondary navigation uses the same URLs as search, reminders and quick actions.
(() => {
  const $ = selector => document.querySelector(selector);
  const shell = window.OURS_APP_SHELL;
  const pages = {
    life: [['menu','选菜'],['weeklyMenuCard','一周菜单'],['cooking','做饭记录']],
    memories: [['memories','相册与记录'],['daily','心里话']],
    plans: [['schedule','约会'],['sharedTodos','待办'],['wishes','愿望']],
    us: [['ourHome','我们'],['preferenceShelf','彼此的喜好'],['giftShelf','礼物与惊喜'],['cloudSync','双人空间'],['appSiteFooter','备份与安装']]
  };
  const home = $('.app-view--us .app-page-intro');
  home.id='ourHome';
  const basics = document.createElement('section');
  basics.id='ourThings';
  const details = [
    ['preferenceShelf','us','彼此的喜好','喜欢和不喜欢的事'],
    ['giftShelf','gift','礼物与惊喜','仅存本机'],
    ['cloudSync','pair','双人空间','登录与同步'],
    ['appSiteFooter','backup','备份与安装','导入、导出与更新']
  ];
  basics.innerHTML='<div id="ourDates"></div><div class="home-links">'+details.map(([id,icon,title,desc])=>
    '<a href="#/us/'+id+'">'+shell.icon(icon)+'<strong>'+title+'</strong><small id="hint-'+id+'">'+desc+'</small>'+shell.icon('chevron')+'</a>').join('')+'</div>';
  home.after(basics);
  const heart=$('#heartButton');
  heart.insertAdjacentHTML('afterbegin',shell.icon('us'));
  heart.setAttribute('aria-label','送一颗爱心');
  heart.setAttribute('aria-describedby','heartCount');
  basics.prepend(heart);
  const review=$('#openYearReview');
  review.textContent='年度回顾';
  home.querySelector('.app-page-intro-actions').append(review);
  const backup=$('#appSiteFooter');
  backup.prepend(backup.querySelector('.backup-actions'));
  backup.append(home.querySelector('[data-app-action="check-update"]'));
  const overview=$('#todayWeekGrid');
  overview.setAttribute('aria-label','今天的安排');
  const syncLine=document.createElement('button');
  syncLine.className='sync-line';
  syncLine.type='button';
  syncLine.dataset.appAction='cloud';
  syncLine.hidden=true;
  $('#todayWeek').before(syncLine);
  function syncState(info){
    syncLine.hidden=!info.active;
    if(info.active){
      syncLine.dataset.status=info.review?'review':info.pending?'pending':'ok';
      const title=document.createElement('span'),time=document.createElement('small');
      title.textContent=info.label;
      time.textContent=info.partner?'对方上次同步 '+info.partner:info.paired?'对方尚未同步':'等待对方加入';
      syncLine.replaceChildren(title,time);
    }
    const foot=$('.app-sidebar-foot small');
    if(foot)foot.textContent=info.label;
  }
  document.addEventListener('ours:sync-state',e=>syncState(e.detail));
  const panels={};
  for(const [route,items] of Object.entries(pages)){
    const nav=document.createElement('nav');
    nav.className='section-switch';
    nav.setAttribute('aria-label',route==='us'?'返回我们':'切换栏目');
    if(route==='us') nav.innerHTML='<a href="#/us">‹　返回我们</a>';
    else nav.innerHTML=items.map(([id,label])=>'<a href="#/'+route+'/'+id+'" data-panel="'+id+'">'+label+'</a>').join('');
    $('.app-view--'+route).prepend(nav);
    panels[route]=nav;
  }
  function names() {
    const role=window.OURS_NAMES.role();
    for(const el of document.querySelectorAll('#preferencePerson option, [data-preference-filter]')){
      const value=el.dataset.preferenceFilter || el.value;
      if(value==='all') continue;
      el.textContent=(value==='me')===(role==='owner')?'我':'对方';
    }
    const badge=$('#cloudStatusBadge')?.textContent;
    $('#hint-cloudSync').textContent=badge || '登录与同步';
    const foot=$('.app-sidebar-foot small');
    if(foot && !window.OURS_CLOUD?.getAuth()?.authenticated)foot.textContent='当前保存在本机';
    const pair=$('.app-sidebar-foot strong');
    if(pair)pair.textContent=window.OURS_NAMES.self()+' × '+window.OURS_NAMES.other();
    const data=window.OURS_STORE.getJSON('ours-profile-v1',{}) || {};
    const prefs=window.OURS_STORE.getJSON('ours-preferences-v1',[]);
    const gifts=window.OURS_STORE.getJSON('ours-gifts-v1',[]);
    $('#hint-preferenceShelf').textContent=prefs?.length ? prefs.length+' 条记录':'添加喜好';
    const activeGifts=Array.isArray(gifts)?gifts.filter(g=>g.status!=='given').length:0;
    $('#hint-giftShelf').textContent=activeGifts?activeGifts+' 件 · 仅本机':'仅本机';
    const tint=/^#[0-9a-f]{6}$/i.test(data.favoriteColor)?data.favoriteColor:'#9f4856';
    document.documentElement.style.setProperty('--heart-tint',tint);
    const tools=window.OURS_LIFE_TOOLS;
    if(!tools)return;
    const dates=window.OURS_PROFILE.birthdays(data);
    if(data.relationshipStart){
      const [,month,day]=data.relationshipStart.split('-').map(Number);
      if(month&&day)dates.push({month,day,title:'在一起纪念日'});
    }
    const list=$('#ourDates');
    list.replaceChildren();
    for(const d of dates)d.left=tools.dayDiff(tools.annualDate(d.month,d.day),new Date());
    for(const d of dates.sort((a,b)=>a.left-b.left)){
      const b=document.createElement('button');
      b.dataset.appAction='profile';
      const name=document.createElement('span'),date=document.createElement('small'),count=document.createElement('strong');
      name.textContent=d.title;
      date.textContent=d.month+' 月 '+d.day+' 日';
      count.textContent=d.left===0?'今天':d.left===1?'明天':'还有 '+d.left+' 天';
      b.append(name,date,count);
      list.append(b);
    }
    const meeting=tools.nextEvent();
    if(meeting){
      const b=document.createElement('button');
      const name=document.createElement('span'),date=document.createElement('small'),link=document.createElement('strong');
      name.textContent='下次见面';
      date.textContent=meeting.title;
      const [,month,day]=meeting.date.split('-').map(Number);
      link.textContent=month+' 月 '+day+' 日 ›';
      b.append(name,date,link);
      b.addEventListener('click',()=>tools.openEventEditor(meeting.id));
      list.prepend(b);
    }
  }
  function show({route,anchor}){
    const items=pages[route];
    if(!items)return;
    const current=items.find(([key])=>key===anchor || (anchor && $('#'+key)?.contains(document.getElementById(anchor)))) || items[0];
    // Weekly menu and cooking live inside the menu, so keep their parent mounted.
    const key=items.some(([id])=>id===anchor)?anchor:current[0];
    for(const [id] of items){
      const node=$('#'+id);
      if(node && id!=='menu') node.hidden=id!==key;
    }
    const view=$('.app-view--'+route);
    view.dataset.panel=key;
    panels[route].querySelectorAll('[data-panel]').forEach(a=>{
      if(a.dataset.panel===key) a.setAttribute('aria-current','page');
      else a.removeAttribute('aria-current');
    });
    if(route==='us'){
      panels.us.hidden=key==='ourHome';
      basics.hidden=!panels.us.hidden;
      names();
    }
    if(route==='life'){
      view.querySelector('.app-page-intro').hidden=key!=='menu';
      document.body.classList.toggle('browsing-menu',key==='menu');
    }
  }
  window.OURS_SECTIONS={isRoot:id=>Object.values(pages).some(items=>items.some(([key])=>id===key))};
  document.addEventListener('ours:section',event=>show(event.detail));
  document.addEventListener('ours:data-changed',names);
  const init=()=>{
    names();
    show({route:shell.currentRoute(),anchor:location.hash.split('/')[2] || ''});
    const badge=$('#cloudStatusBadge');
    if(badge)new MutationObserver(names).observe(badge,{childList:true});
  };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
