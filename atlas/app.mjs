import {loadAtlas,saveVisit,removeVisit,saveRoute} from './data.mjs?v=9';
import {attachVideoExport} from './video-export.mjs?v=5';
import {showWorld,setLighting,overview,seek,center,position,zoomBy,previewCanceled} from './camera.mjs?v=14';

const $=id=>document.getElementById(id);
const esc=globeEsc;
const year=$('yearFilter'),trip=$('tripFilter'),range=$('globeRange'),form=$('visit');
const modes={local:'仅本机',cloud:'年度私仓',readonly:'只读',unavailable:'连接异常'};
const kinds={base:'居住',city:'城市',mountain:'山峰',transit:'中转',pass:'途经',place:'地点'};
const when=v=>v.dateLabel||v.date||'日期不详';
const period=v=>v.date.slice(0,4)||'?';
const unique=items=>[...new Set(items)];
const url=new URL(location.href);
let lighting=true;
let data={visits:[],storageMode:'unavailable'},shown=[],editUid,picking=false,loading=true;
const writable=()=>!loading&&['cloud','local'].includes(data.storageMode);
const selectOptions=(el,items,value)=>{
 el.replaceChildren(...items.map(([v,label])=>new Option(label,v)));
 if(items.some(([v])=>v===value))el.value=value;
};

function update(s){
 const p=s.f.stops[s.index];
 if(!p)return;
 const leg=currentLeg(s);
 const label=leg?(p.legLabel||leg.from.name+' → '+p.name):s.showAll?'全部足迹':p.kind==='pass'?'途经 '+p.name:p.name;
 const meta=leg?[p.localHop?'':transportName(leg.mode),p.via&&'途经'+p.via,p.localHop?p.date:when(p)].filter(Boolean).join(' · '):s.showAll?(shown.length-Number(!!shown[0]?.carry))+' 条记录':when(p);
 $('current').querySelector('b').textContent=label;
 $('current').querySelector('small').textContent=meta;
 $('current').setAttribute('aria-label',label+'，'+meta+'，点击查看记录');
 for(const button of [$('globePlay'),$('screenPlay')]){
  button.querySelector('use').setAttribute('href',s.play?'#pause':'#play');
  button.setAttribute('aria-label',s.play?'暂停足迹':'播放足迹');
 }
 range.value=s.index;
 range.setAttribute('aria-valuetext',(p.kind==='pass'?'途经 ':'')+p.name+' '+when(p));
}
function syncPosition(){
 if(!picking)return;
 const {lat,lon}=position();
 $('coords').value=lat.toFixed(5)+'° , '+lon.toFixed(5)+'°';
}
function render(){
 const latest=[...year.options].find(o=>/^\d{4}$/.test(o.value));
 $('lights').hidden=!latest;
 $('lights').setAttribute('aria-pressed',lighting);
 const past=year.value&&year.value!=='?'?data.visits.filter(v=>v.date&&period(v)<year.value&&v.kind!=='pass'):[];
 const within=data.visits.filter(v=>!year.value||period(v)===year.value);
 const trips=new Map(within.filter(v=>v.tripId).map(v=>[v.tripId,v.tripTitle||v.tripId]));
 selectOptions(trip,[['','全部行程'],...trips],trip.value);
 trip.parentElement.hidden=!trips.size;
 shown=within.filter(v=>!trip.value||v.tripId===trip.value);
 // Retain the departure for an overnight leg across New Year. It belongs
 // to the previous year's lights and never adds to this year's count.
 const first=shown[0],previous=data.visits[data.visits.indexOf(first)-1];
 if(first?.connectFromPrevious&&previous&&period(previous)<year.value){
  shown.unshift({...previous,carry:true,connectFromPrevious:false});
 }
 const visits=shown.filter(v=>!v.carry&&v.kind!=='pass');
 const places=unique(visits.map(v=>v.id)).length;
 const displayCount=(n,unit,total,note='')=>{
  $('summary').innerHTML=shown.length?'<b>'+n+'</b> '+unit+(total?'　<b>'+total+'</b> 个国家和地区':''):'我的足迹';
  $('coverage').textContent=note;
  $('coverage').hidden=!note;
 };
 function regionCount({cities,countries,unmatched,countryOnly}){
  if(!lighting||!latest)return displayCount(places,'个地点',countries);
  const notes=[];
  if(cities&&countryOnly)notes.push(countryOnly+' 个地点仅点亮国家或地区');
  if(unmatched)notes.push(unmatched+' 个地点未匹配边界');
  displayCount(cities||places,cities?'座城市':'个地点',countries,notes.join(' · '));
 }
 displayCount(places,'个地点',0);
 $('screenPlay').hidden=!shown.length;
 $('exportVideo').disabled=!shown.length;
 $('filters').hidden=!data.visits.length;
 $('empty').hidden=!!shown.length;
 $('player').hidden=!shown.length;
 if(!loading&&!shown.length){
  $('empty').innerHTML=data.storageMode==='unavailable'?'暂时无法读取足迹。请检查左下角的数据连接。':
   writable()?'<b>从哪里开始？</b>点右上角的 ＋ 选个地方。日期可以以后再填。':'暂无足迹';
 }
 $('library').disabled=!shown.length&&!writable();
 $('add').disabled=!writable();
 $('storage').disabled=loading;
 $('storage').textContent=loading?'正在连接':modes[data.storageMode]+(data.warning&&data.storageMode==='cloud'?' · 部分记录待核':'');
 $('storage').classList.toggle('warn',!!data.warning);
 range.max=Math.max(0,shown.length-1);
 range.disabled=shown.length<=1;
 showWorld(shown,update,v=>{if(!picking)place(v);},syncPosition,past,isImmersive,regionCount,lighting&&!!latest,!trip.value);
}
async function refresh(uid,first=false){
 loading=true;
 $('add').disabled=$('library').disabled=$('storage').disabled=true;
 try{data=await loadAtlas();}
 catch{data={visits:[],storageMode:'unavailable',warning:'足迹读取失败，请重试。'};}
 loading=false;
 const years=unique(data.visits.map(period)).sort().reverse();
 selectOptions(year,[['','全部年份'],...years.map(y=>[y,y==='?'?'日期不详':y+' 年'])],
  uid?'':first?url.searchParams.get('year'):year.value);
 if(uid)trip.value='';
 render();
 if(first){
  const key=new URLSearchParams(location.hash.slice(1)).get('trip');
  if(key&&shown.some(v=>v.tripId===key)){trip.value=key;render();}
 }
 const match=shown.find(v=>uid?v.uid===uid:first&&v.id===url.searchParams.get('place'));
 if(match)place(match);
 if(uid&&!match)panel('请刷新核对','<p>已提交足迹，暂未重新读到这条记录。</p>');
}
year.onchange=()=>{
 trip.value='';
 if(year.value)url.searchParams.set('year',year.value);else url.searchParams.delete('year');
 url.searchParams.delete('place');
 history.replaceState(null,'',url);
 render();
};
trip.onchange=render;
$('lights').onclick=()=>{
 lighting=!lighting;
 $('lights').setAttribute('aria-pressed',lighting);
 setLighting(lighting);
};
const main=document.querySelector('main');
const isImmersive=()=>main.classList.contains('immersive');
function exitView(){
 main.classList.remove('immersive');
 if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
}
function backFromView(){
 if(!isImmersive())return;
 exitView();
 if(history.state?.atlasScreen)history.back();
}
$('fullscreen').onclick=()=>{
 if(isImmersive())return;
 history.pushState({atlasScreen:true},'',location.href);
 main.classList.add('immersive');
 $('globeCanvas').focus({preventScroll:true});
 // Mobile browsers may turn the fullscreen API into a rotating video player.
 // Use the entire visual viewport without invoking that player or its controls.
 const mobile=/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)||
  matchMedia('(pointer:coarse)').matches||navigator.maxTouchPoints>0&&navigator.platform==='MacIntel';
 if(!mobile)document.documentElement.requestFullscreen?.({navigationUI:'hide'}).catch(()=>{});
};
window.addEventListener('popstate',e=>{
 if(isImmersive()&&!e.state?.atlasScreen)exitView();
 else if(e.state?.atlasScreen)main.classList.add('immersive');
});
document.addEventListener('fullscreenchange',()=>{if(!document.fullscreenElement)backFromView();});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape')backFromView();
 if(e.code==='Space'&&main.classList.contains('immersive')){
  e.preventDefault();
  if(!e.repeat&&shown.length)$('globePlay').click();
 }
});
$('world').onclick=()=>{overview();syncPosition();};
$('zoomIn').onclick=()=>zoomBy(1.6);
$('zoomOut').onclick=()=>zoomBy(1/1.6);
$('screenPlay').onclick=$('globePlay').onclick=()=>footprintState.play?pausePlayback():startPlayback();
range.oninput=()=>seek(+range.value);
$('current').onclick=()=>footprintState.showAll?library():place(shown[+range.value]);

// Keep only the depth in browser history. The actual views (including
// the search input, list position and unsaved editor) stay in memory.
const layers=[];
let navigation;
function enterLayer(kind){
 const top=layers.at(-1);
 if(top?.kind==='detail'){
  top.title=$('detailTitle').textContent;
  top.nodes=[...$('detailBody').childNodes];
  top.scroll=$('detail').scrollTop;
 }else if(top?.kind==='editor')top.scroll=$('editor').scrollTop;
 layers.push({kind});
 history.pushState({atlasDepth:layers.length},'',location.href);
 $('panelBack').hidden=layers.length<2;
}
function returnTo(depth){
 if(navigation)return navigation.done;
 if(layers.length<=depth)return Promise.resolve();
 let finish;
 const done=new Promise(resolve=>{finish=resolve;});
 navigation={done,finish};
 history.go(depth-layers.length);
 return done;
}
function backOne(){return returnTo(Math.max(0,layers.length-1));}
function dismiss(){return returnTo(0);}
window.addEventListener('popstate',event=>{
 const depth=event.state?.atlasDepth||0;
 if(depth>=layers.length)return;
 if(!navigation&&($('editor').inert||$('detail').inert)){
  history.pushState({atlasDepth:layers.length},'',location.href);
  return;
 }
 if($('detail').classList.contains('canceled')){
  $('detail').classList.remove('canceled');
  previewCanceled(null);
 }
 layers.length=depth;
 const top=layers.at(-1);
 if(picking)pick(false);
 if(top?.kind!=='editor'){
  $('editor').close();
  editingIndex=null;
 }
 if(top?.kind==='detail'){
  $('detailTitle').textContent=top.title;
  $('detailBody').replaceChildren(...top.nodes);
  $('panelBack').hidden=depth<2;
  if(!$('detail').open)$('detail').showModal();
  $('detail').scrollTop=top.scroll;
 }else $('detail').close();
 if(top?.kind==='editor')$('editor').scrollTop=top.scroll;
 if(!depth)draft=null;
 navigation?.finish();
 navigation=null;
});
$('panelBack').onclick=backOne;
$('close').addEventListener('click',e=>{
 e.stopImmediatePropagation();
 dismiss();
},true);
for(const id of ['editor','detail']){
 $(id).addEventListener('cancel',e=>{
  e.preventDefault();
  if(!$(id).inert)backOne();
 });
}
function panel(title,body,replace=false){
 pausePlayback();
 if(!replace)enterLayer('detail');
 modal(title,body);
 $('detail').scrollTop=0;
}
let draft=null, editingIndex=null;
function chooseRoute(){
 const options=new Map(data.visits.filter(v=>v.tripId).map(v=>[v.tripId,v]));
 panel('编辑行程','<button class="wide" data-route="">＋ 新建行程</button>'+
  [...options].reverse().map(([id,v])=>'<button class="row" data-route="'+esc(id)+'"><span>'+esc(v.tripTitle||id)+'</span><small>'+esc(period(v))+'　›</small></button>').join(''));
}
function beginRoute(id){
 const stops=data.visits.filter(v=>v.tripId===id&&id).map(v=>({...v,
  transportFromPrevious:v.routeLink?v.transportFromPrevious||'unknown':''
 }));
 draft={id,title:stops[0]?.tripTitle||'',stops};
 routePanel();
}
function routePanel(focusIndex){
 const {id,title,stops}=draft;
 editingIndex=null;
 const rows=stops.map((v,i)=>{
  const mode=i?transportName(v.transportFromPrevious)||(v.transportFromPrevious?'交通待定':'不连线'):'起点';
  return '<li><button data-stop="'+i+'"><b>'+String(i+1).padStart(2,'0')+'　'+esc(v.name)+'</b><small>'+esc(when(v))+' · '+esc(mode)+'</small></button>'+
   '<button aria-label="上移第 '+(i+1)+' 站" data-up="'+i+'" '+(i?'':'disabled')+'>↑</button>'+
   '<button aria-label="下移第 '+(i+1)+' 站" data-down="'+i+'" '+(i===stops.length-1?'disabled':'')+'>↓</button>'+
   '<button aria-label="移除第 '+(i+1)+' 站" class="danger" data-drop="'+i+'">−</button></li>';
 });
 const imported=/^\d{4}:/.test(id);
 const local=stops[0]?.uid?.startsWith('local:')||data.storageMode==='local';
 panel(id?'编辑行程':'新建行程','<label>行程名称<input maxlength="100" id="routeTitle" value="'+esc(title)+'" placeholder="给这趟旅程取个名字"></label>'+
  '<p>点站名改地点、日期和交通方式。按列表顺序回放，点箭头调整，减号移除一站。</p>'+
  '<ol class="route-list">'+rows.join('')+'</ol><button class="wide" data-new-stop>＋ 添加一站</button>'+
  '<small>'+(local?'只存本机':'保存到年度私仓')+(imported?' · 保留原始年报':'')+'</small>'+
  '<p class="danger" role="alert" id="routeError"></p><button class="wide primary" data-save-route>保存行程</button>'+
  (id&&!imported?'<button class="wide danger" data-restore>删除整趟行程</button>':data.visits.some(v=>v.tripId===id&&v.edited)?'<button class="wide" data-restore>恢复年报原路线</button>':''),focusIndex!=null);
 $('routeTitle').oninput=e=>{draft.title=e.target.value;};
 if(focusIndex!=null)$('detail').querySelector('[data-stop="'+focusIndex+'"]')?.scrollIntoView({block:'center',behavior:'instant'});
}
async function commitRoute(reset){
 const deleting=reset&&!/^\d{4}:/.test(draft.id);
 if(reset&&!confirm(deleting?'删除手动行程及其中所有站点？':'放弃对这趟行程的修改，恢复年报中的路线？'))return;
 const dialog=$('detail');
 dialog.inert=true;
 dialog.oncancel=e=>e.preventDefault();
 try{
  const id=await saveRoute(draft,reset);
  draft=null;
  await dismiss();
  year.value=trip.value='';
  await refresh();
  if(deleting)return;
  if([...trip.options].some(o=>o.value===id)){
   trip.value=id;render();
  }else panel('请刷新核对','<p>已提交，暂时没有读到这趟行程。</p>');
 }catch(e){$('routeError').textContent=e.message;}
 finally{dialog.inert=false;dialog.oncancel=null;}
}
function routeAction(d){
 if(d.routes!==undefined)return chooseRoute();
 if(d.route!==undefined)return beginRoute(d.route);
 if(d.saveRoute!==undefined||d.restore!==undefined)return commitRoute(d.restore!==undefined);
 if(d.stop!==undefined||d.newStop!==undefined){
  editingIndex=d.stop!==undefined?Number(d.stop):draft.stops.length;
  edit(draft.stops[editingIndex]||{});
  return;
 }
 const i=Number(d.up??d.down??d.drop),stops=draft.stops;
 if(d.drop!==undefined){
  stops.splice(i,1);
  if(stops[i])stops[i].transportFromPrevious='';
  return routePanel(Math.min(i,stops.length-1));
 }
 const j=i+(d.up!==undefined?-1:1);
 [stops[i],stops[j]]=[stops[j],stops[i]];
 routePanel(j);
}

function library(){
 const plans=(data.canceled||[]).filter(v=>(!year.value||period(v)===year.value)&&(!trip.value||v.tripId===trip.value));
 panel('足迹记录',(writable()?'<button class="wide" data-routes>编辑行程</button>':'')+'<input type="search" id="query" placeholder="查找地点或行程" aria-label="查找地点或行程"><div id="plans"></div><div id="results"></div>');
 const search=()=>{
  const q=$('query').value.toLowerCase().trim();
  const rows=plans.map((v,i)=>[v.from.name,v.to.name,v.flight,v.note,v.reason,'未成行'].some(t=>t.toLowerCase().includes(q))?
   '<button class="row" data-plan="'+i+'"><span>'+esc(v.from.name+' → '+v.to.name)+'</span><small>未成行 · '+esc(v.flight||v.date)+'</small></button>':'').join('');
  $('plans').hidden=!rows;
  $('plans').innerHTML=rows;
  $('results').innerHTML=shown.map((v,i)=>
   [v.name,v.overviewName,v.tripTitle,v.country,v.title].some(t=>t?.toLowerCase().includes(q))?
   '<button class="row" data-visit="'+i+'"><span>'+esc(v.name)+'</span><small>'+esc(when(v))+'</small></button>':'').reverse().join('')||(rows?'':'<p>没有匹配的记录</p>');
 };
 $('plans').onclick=e=>{
  const v=plans[e.target.closest('[data-plan]')?.dataset.plan];
  if(!v)return;
  const status=v.transport==='plane'?'航班取消':'未成行';
  panel(v.from.name+' → '+v.to.name,'<small>'+esc([status,v.flight,v.date].filter(Boolean).join(' · '))+'</small><p>'+esc(v.note||v.reason)+'</p>');
  $('detail').classList.add('canceled');
  previewCanceled(v);
 };
 $('query').oninput=search;
 search();
}
$('library').onclick=library;
function place(v){
 const entries=data.visits.filter(x=>x.id===v.id);
 const cards=entries.map(x=>{
  const date=[when(x),kinds[x.kind],x.tripTitle].filter(Boolean).join(' · ');
  const text=[x.title!==x.name?x.title:'',x.evidence].filter(Boolean).join('\n');
  const controls=x.tripId&&writable()?'<button data-route="'+esc(x.tripId)+'">编辑行程</button>':x.manual&&writable()?'<button data-edit="'+esc(x.uid)+'">编辑</button><button class="danger" data-remove="'+esc(x.uid)+'">删除</button>':'';
  return '<article class="entry"><small>'+esc(date)+'</small><p>'+esc(text)+'</p><button data-locate="'+esc(x.uid)+'">定位</button>'+controls+'</article>';
 });
 panel(v.name,'<p>'+esc(v.country)+'　'+v.lat.toFixed(4)+'°, '+v.lon.toFixed(4)+'°</p><p>历年共 '+entries.length+' 条记录</p>'+
  (writable()?'<button class="wide" data-again="'+esc(v.uid)+'">在这里再记一次</button>':'')+cards.join(''));
}
$('detailBody').onclick=async e=>{
 const b=e.target.closest('button');
 if(!b)return;
 const d=b.dataset;
 if(['routes','route','saveRoute','restore','up','down','drop','stop','newStop'].some(k=>d[k]!==undefined))return routeAction(d);
 if(d.visit!==undefined)return place(shown[+d.visit]);
 if(d.refresh!==undefined){await dismiss();return refresh();}
 if(d.library!==undefined)return library();
 const v=data.visits.find(x=>x.uid===(d.edit||d.again||d.locate||d.remove));
 if(!v)return;
 if(d.remove){
  if(!confirm('删除这条足迹？\n'+v.name+' · '+when(v)))return;
  b.disabled=true;
  try{await removeVisit(v.uid);await dismiss();await refresh();}
  catch(err){panel('删除失败','<p>'+esc(err.message)+'</p>');}
  return;
 }
 if(d.locate){
  await dismiss();
  if(!shown.includes(v)){year.value='';trip.value='';render();}
  if(!trip.value&&v.tripId&&v.overviewName){
   trip.value=v.tripId;
   render();
  }
  seek(shown.indexOf(v));
 }else edit(v,!!d.again);
};

$('storage').onclick=()=>panel('足迹数据',
 '<p>'+esc(data.warning||'已连接年度私仓，补录与年报分开保存。')+'</p>'+
 '<p>在「记录」中编辑行程，改动单独保存，可恢复年报原路线。本机记录不会自动上传。</p>'+
 '<a href="../annual/#overview">前往年度回顾管理连接</a>'+
 '<button class="wide" data-refresh>重新读取</button>');
$('about').onclick=()=>panel('关于足迹',
 '<p>拖动旋转，双指或滚轮缩放。点标记查看这个地方的历次记录。地球按钮可恢复全览。</p>'+
 '<p>全屏后用系统返回手势、返回键或 Esc 退出。右侧按钮或空格键可播放和暂停。</p>'+
 '<p>「全部行程」按城市或区域回放，市内接驳会加快。选中单趟行程，可以逐站看原名和交通方式。编辑站点时可在「行程与交通」里设置总览地名。</p>'+
 '<p>「点亮」只切换地图图层。到访国家铺底色，城市亮青色，往年足迹淡蓝。部分地区按当地行政区显示，缺少边界时保留地点标记。点标记可查看记录。</p>'+
 '<p>圆点代表地点，三角代表山峰，菱形代表中转。下车或下飞机换乘也会点亮。只经过、没下车的站选「途经」，不点亮。虚线表示路线未经确认。连线只示意方向，不代表实际轨迹。</p>'+
 '<p>地图采用 Natural Earth，东亚、东南亚、西欧及北美局部采用 NASA Blue Marble 2004 年地形图。地图仅供回忆，无法精确定位到街道。</p>'+
 '<p class="globe-attrib">中国界线与岛礁采用 <a href="https://docs.gmt-china.org/latest/dataset/CN-border/" target="_blank" rel="noopener noreferrer">GMT 中文社区 CN-border</a>。引自全国地理信息资源目录服务系统 www.webmap.cn。其他图层采用 Natural Earth、国土测绘中心 2025 年县市界和 China-GeoData（© 2025 圈集，MIT）。图形经简化，仅供行程回顾。<br>图例　┄ 地区界　┄·┄ 印巴停火线</p>'+
 '<a href="../annual/TERRAIN-SOURCES.md">底图来源及许可</a>　<a href="./BOUNDARIES.md">行政区数据来源</a>');

const fields=form.elements;
function edit(v={},again=false){
 if(!writable())return;
 stopPlayback();
 form.reset();
 editUid=again?undefined:v.uid;
 $('formTitle').textContent=editUid?'编辑足迹':'记一站';
 $('saveMode').textContent=editUid?.startsWith('local:')||data.storageMode==='local'?'仅保存在此浏览器':'保存到年度私仓';
 $('formError').textContent='';
 const names=unique(data.visits.map(v=>v.name));
 const titles=unique(data.visits.filter(v=>v.manual&&v.tripTitle).map(v=>v.tripTitle));
 $('known').replaceChildren(...names.map(name=>new Option(name,name)));
 $('trips').replaceChildren(...titles.map(t=>new Option(t,t)));
 for(const key of ['name','lat','lon','country','kind','overviewName'])if(v[key]!=null)fields[key].value=v[key];
 if(editUid){
  for(const key of ['date','evidence','tripTitle','transportFromPrevious'])fields[key].value=v[key]||'';
 }
 const inRoute=editingIndex!==null;
 fields.tripTitle.parentElement.hidden=inRoute;
 $('more').querySelector('small').hidden=inRoute;
 fields.transportFromPrevious.parentElement.hidden=inRoute&&editingIndex===0;
 $('more').querySelector('summary').textContent=inRoute&&editingIndex===0?'总览地名':'行程与交通';
 $('more').open=inRoute||!!v.tripTitle;
 form.querySelector('button[type=submit]').textContent=inRoute?'完成此站':'保存';
 if(inRoute){
  $('formTitle').textContent='第 '+(editingIndex+1)+' 站';
  $('saveMode').textContent='返回行程后，点「保存行程」生效。';
  fields.transportFromPrevious.value=v.transportFromPrevious||'';
 }
 enterLayer('editor');
 $('detail').close();
 $('editor').showModal();
 $('editor').scrollTop=0;
}
$('add').onclick=()=>edit();
$('cancel').onclick=backOne;
fields.name.onchange=()=>{
 if(fields.lat.value||fields.lon.value)return;
 const matches=data.visits.filter(x=>x.name===fields.name.value);
 if(unique(matches.map(v=>v.id)).length===1){
  for(const key of ['lat','lon','country','kind','overviewName'])fields[key].value=matches[0][key]??'';
 }
};

function pick(active){
 picking=active;
 $('target').hidden=$('pick').hidden=!active;
 $('player').hidden=active||!shown.length;
 $('empty').hidden=active||!!shown.length;
 for(const el of document.querySelectorAll('main>header,.summary,footer'))el.hidden=active;
 if(active){
  $('editor').close();
  if(fields.lat.value&&fields.lon.value&&fields.lat.validity.valid&&fields.lon.validity.valid)center(+fields.lat.value,+fields.lon.value);
  syncPosition();
 }else $('editor').showModal();
}
$('mapPick').onclick=()=>{enterLayer('pick');pick(true);};
$('exitPick').onclick=backOne;
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&picking)backOne();});
$('accept').onclick=()=>{
 const {lat,lon}=position();
 fields.lat.value=lat;
 fields.lon.value=lon;
 backOne();
};
form.onsubmit=async e=>{
 e.preventDefault();
 const record=Object.fromEntries(new FormData(form));
 record.uid=editUid;
 record.lat=Number(record.lat);
 record.lon=Number(record.lon);
 if(editingIndex!==null){
  const prev=draft.stops[editingIndex];
  const changed=prev&&(prev.lat!==record.lat||prev.lon!==record.lon||prev.name!==record.name);
  draft.stops[editingIndex]={...prev,...record,uid:prev?.uid,
   title:changed?'':prev?.title,dateLabel:prev?.date===record.date?prev.dateLabel:record.date,confirmed:changed||prev?.confirmed!==false};
  const focus=editingIndex;
  await backOne();
  routePanel(focus);
  return;
 }
 record.tripTitle=record.tripTitle.trim();
 record.tripId=record.tripTitle?'manual:'+record.tripTitle:'';
 record.connectFromPrevious=!!record.transportFromPrevious;
 if(record.connectFromPrevious&&(!record.tripId||!record.date)){
  $('formError').textContent='连线需要日期和行程名称。';
  return;
 }
 const button=form.querySelector('button[type=submit]');
 if(button.disabled)return;
 button.disabled=$('cancel').disabled=true;
 $('editor').oncancel=e=>e.preventDefault();
 form.inert=true;
 button.textContent='保存中…';
 try{
  const uid=await saveVisit(record);
  await dismiss();
  await refresh(uid);
 }catch(err){$('formError').textContent=err.message;}
 finally{
  button.disabled=$('cancel').disabled=false;
  $('editor').oncancel=null;
  form.inert=false;
  button.textContent='保存';
 }
};
render();
refresh(null,true);

attachVideoExport();
