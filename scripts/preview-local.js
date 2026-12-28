// Local-only preview. The standalone HTML also disables the service worker.
(() => {
  const $=s=>document.querySelector(s);
  const role='owner';
  window.OURS_CLOUD={
    configured:false,
    getAuth:()=>({configured:false,authenticated:false,paired:false,couple:{role},syncEnabled:false}),
    getStatus:()=>({syncing:false,queue:0,conflicts:0}),
    isOrderSynced:()=>false
  };
  const section=document.createElement('section');
  section.id='cloudSync';
  section.innerHTML='<h2>本地预览</h2><p id="cloudStatusBadge">仅本机</p><p>当前记录保存在这台设备的浏览器中，不会连接线上账号。更换设备前请导出备份。</p>';
  $('.app-view--us').prepend(section);
  const scope=document.createElement('div');
  scope.className='cloud-pair-card';
  section.append(scope);
  const render=()=>{
    window.OURS_PAIR.updateViews(role,true,false,false);
    const mode=window.OURS_PAIR.intent();
    scope.innerHTML='<strong>'+(mode==='join'?'加入对方的空间':mode==='create'?'创建我们的空间':'双人空间')+'</strong>'+
      '<small>本地预览不生成邀请，也不需要登录。正式版会在确认同步前显示这些内容。</small>'+window.OURS_PAIR.sharingPreview();
  };
  render();
  document.addEventListener('ours:data-changed',render);
  document.addEventListener('ours:route-changed',render);
  const decorate=()=>{
    $('#hint-cloudSync').previousElementSibling.textContent='本地预览';
    $('#daily .section-aside').textContent='草稿和留言都只保存在本机。';
    $('#cloudSync').insertAdjacentHTML('beforeend','<a class="preview-backup" href="#/us/appSiteFooter">前往数据备份 ›</a>');
    if (window.OURS_PREVIEW_STORAGE) {
      $('#appSiteFooter .app-promo').hidden=true;
      $('#appSiteFooter [data-app-action="check-update"]').hidden=true;
    } else {
      $('.transfer-help li:nth-child(2)').textContent='在新的浏览器或桌面入口打开本机预览。预览数据不会上传。';
    }
    $('#appNotificationsButton').onclick=()=>$('#openReminders').click();
    $('#appNotificationsButton').setAttribute('aria-label','本地提醒');
    render();
  };
  document.addEventListener('DOMContentLoaded',decorate);
})();
