// Local-only single-device preview. No account, network API or service worker.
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
  const render=()=>window.OURS_PAIR.updateViews(role,true,false,false);
  render();
  document.addEventListener('ours:data-changed',render);
  document.addEventListener('ours:route-changed',render);
  const decorate=()=>{
    $('#hint-cloudSync').previousElementSibling.textContent='本地预览';
    $('#daily .section-aside').textContent='草稿和留言都只保存在本机。';
    $('#cloudSync').insertAdjacentHTML('beforeend','<a class="preview-backup" href="#/us/appSiteFooter">前往数据备份 ›</a>');
    $('#appSiteFooter .app-promo').hidden=true;
    $('#appSiteFooter [data-app-action="check-update"]').hidden=true;
    $('#appNotificationsButton').onclick=()=>$('#openReminders').click();
    $('#appNotificationsButton').setAttribute('aria-label','本地提醒');
    render();
  };
  document.addEventListener('DOMContentLoaded',decorate);
})();
