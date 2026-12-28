const $=s=>document.querySelector(s);
const main=$('main'), list=$('#devices');
const scenes=[
  ['今天','today','落日封面下可以邀请对方，也可以点“稍后”先自己用。','阿禾点了松露奶油意面。在小满这边点“我来做”，看另一台的菜单如何变化。'],
  ['心里话','memories/daily','先写一行字，切走再回来。未发送的内容会作为本机草稿保留。','从任意一台写下留言。另一台稍后会收到，可以回复或折叠，原文由作者管理。'],
  ['一周菜单','life/weeklyMenuCard','安排今晚的菜，再从晚餐进入做饭模式。试着启动计时、退出，再回来看看。','在一台安排晚餐，另一台会跟着更新。计时只在各自的设备上运行。'],
  ['时光相册','memories','写一句话、选一张图，关闭再打开。可以继续写，也可以丢弃草稿。','先写一条草稿，再点保存。双人空间只同步已保存的时光和照片。'],
  ['见面日历','plans','点月份展开整月，选好日期后点“＋ 约会”。日历右上角有提醒和更多选项。','一人约好时间，另一人可以确认。点月份能从一周切换到整月。'],
  ['显示与触感','us','打开右上角的设置，可以试试深色、大号文字和高对比度。','两边可以使用不同外观和字号。点“编辑小档案”则会共同更新昵称和纪念日。']
];
let paired=false;
const choices=scenes.map(([title],i)=>{
  const button=document.createElement('button');
  button.innerHTML='<i>0'+(i+1)+'</i>'+title;
  button.onclick=()=>{switchScene(i);layout()};
  $('#scenes').append(button);
  return button;
});
function layout(){
  const compact=matchMedia('(max-width:959px)').matches;
  const count=list.childElementCount;
  const gap=parseFloat(getComputedStyle(list).columnGap);
  let w=390,h=Math.min(844,Math.max(664,main.clientHeight-94));
  if(compact){
    const sideBySide=count===2 && main.clientWidth>=700;
    w=Math.min(390,sideBySide?Math.floor((main.clientWidth-40-gap)/2):Math.max(280,main.clientWidth-40));
    h=Math.max(568,Math.min(760,innerHeight-$('aside').offsetHeight-88));
  }
  else if($('#device').value!=='auto') [w,h]=$('#device').value.split('x').map(Number);
  const scale=compact?1:Math.max(0.5,Math.min(1,(main.clientWidth-60-gap*(count-1))/(count*w),(main.clientHeight-80)/h));
  for(const fig of list.children){
    const frame=fig.querySelector('iframe'), screen=fig.querySelector('.screen');
    screen.style.width=Math.floor(w*scale)+'px';
    screen.style.height=Math.floor(h*scale)+'px';
    frame.width=w; frame.height=h;
    frame.style.transform='scale('+scale+')';
    fig.querySelector('small').textContent=w+' × '+h;
  }
}
function switchScene(i){
  const [title,route,solo,pair]=scenes[i];
  $('#hint').textContent=paired?pair:solo;
  $('#heading').textContent=paired?'小满和阿禾的日常':'一起过的日子';
  choices.forEach((el,n)=>el.setAttribute('aria-current',String(i===n)));
  for (const [n,fig] of Array.from(list.children).entries()){
    const root=paired?'http://127.0.0.1:'+(Number(location.port)+n+1)+'/':'/app/';
    const url=root+'#/'+route;
    const frame=fig.querySelector('iframe');
    if (frame.getAttribute('src')===url) frame.src=url;
    else frame.setAttribute('src',url);
    fig.querySelector('a').href=url;
  }
  main.scrollLeft=0;
  history.replaceState(null,'',(paired?'?mode=pair':'?mode=single')+'&scene='+i);
}
function show(value,index=0){
  paired=value;
  $('#solo').setAttribute('aria-pressed',String(!paired));
  $('#pair').setAttribute('aria-pressed',String(paired));
  $('#privacy').textContent=paired?'两个独立测试账号，共用临时数据库。请用示例内容，勿填真实隐私。':'本机浏览器会保留记录，不连接正式账号。双人演示使用单独的测试数据。';
  list.replaceChildren();
  for(const label of paired?['小满','阿禾']:['我的手机']){
    const fig=document.createElement('figure');
    fig.innerHTML='<figcaption><div><strong>'+label+'</strong><small></small></div><a target="_blank" rel="noopener">单独打开 ↗</a></figcaption><div class="screen"><iframe title="'+label+'的本机预览" allow="clipboard-write"></iframe></div>';
    if(paired){
      const next=document.createElement('button');
      next.className='neighbor';
      next.textContent=label==='小满'?'看阿禾 →':'← 看小满';
      next.onclick=()=>{
        const dest=Array.from(list.children).find(el=>el!==fig);
        const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
        main.scrollTo({left:dest===list.firstElementChild?0:main.scrollWidth-main.clientWidth,behavior});
        dest.querySelector('.neighbor').focus({preventScroll:true});
      };
      fig.querySelector('a').before(next);
    }
    list.append(fig);
  }
  switchScene(index);
  layout();
}
$('#solo').onclick=()=>{if(paired)show(false)};
$('#pair').onclick=()=>{if(!paired)show(true)};
$('#device').onchange=layout;
const params=new URLSearchParams(location.search);
const idx=Number(params.get('scene'));
show(params.get('mode')==='pair',Number.isInteger(idx)&&idx>=0&&idx<scenes.length?idx:0);
window.addEventListener('resize',layout);
