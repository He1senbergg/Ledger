// Display only supplied, private authored records. No remote images, locations or estimates.
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const text=(x,max=1000)=>typeof x==='string'&&x.trim()?x.trim().slice(0,max):'';
const money=n=>new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',maximumFractionDigits:2}).format(n);
function day(x,year){
 if(typeof x!=='string'||!/^\d{4}-\d{2}(-\d{2})?$/.test(x)||!x.startsWith(year+'-'))return '';
 const d=x.length===7?x+'-01':x,t=Date.parse(d+'T00:00:00Z');
 return Number.isFinite(t)&&new Date(t).toISOString().slice(0,10)===d?x:'';
}
export function normalizeJourney(input,year){
 const cards=(a,kind)=>Array.isArray(a)?a.slice(0,120).flatMap(x=>{
  const date=day(x?.date,year),title=text(x?.title||x?.name,120);
  if(!date||!title)return [];
  return [{date,dateLabel:text(x.dateLabel,80)||date,title,category:text(x.category,40)||kind,detail:text(x.detail,1800),kind}];
 }).sort((a,b)=>a.date.localeCompare(b.date)):[];
 const points=new Map();
 if(Array.isArray(input?.assetPoints))for(const p of input.assetPoints.slice(0,400)){
  const date=day(p?.date,year);if(date.length!==10||typeof p.amount!=='number'||!Number.isFinite(p.amount)||Math.abs(p.amount)>1e13)continue;
  points.set(date,{date,amount:p.amount,label:text(p.label,100)});
 }
 return {moments:cards(input?.moments,'记忆'),mountains:cards(input?.mountains,'山野'),trips:cards(input?.trips,'旅途'),assetPoints:[...points.values()].sort((a,b)=>a.date.localeCompare(b.date))};
}
export function assetGeometry(points){
 if(!points.length)return null;
 const n=points.map(x=>x.amount),min=Math.min(...n),max=Math.max(...n),start=Date.parse(points[0].date),span=Math.max(1,Date.parse(points.at(-1).date)-start),range=Math.max(max-min,1);
 const coords=points.map(x=>({...x,x:60+(Date.parse(x.date)-start)/span*660,y:30+(max-x.amount)/range*174}));
 if(min===max)for(const x of coords)x.y=117;
 return {first:points[0],last:points.at(-1),min,max,coords,net:points.at(-1).amount-points[0].amount};
}
const peaks='<svg class="journey-peaks" viewBox="0 0 480 240" fill="none" aria-hidden="true"><path d="M0 216 135 72 202 142 288 42 378 144 432 106 480 172V240H0Z" fill="#204036"/><path d="m43 232 126-142 36 52 83-100 89 109 23-25 80 114H43Z" fill="#36594c"/><path d="m244 96 44-54 44 54-24-9-20 22-18-22Z" fill="#d8e6d8"/><path d="m111 100 24-28 28 30-29-12Z" fill="#8bb4a8"/><path d="M0 222 80 187 150 220 225 169 308 205 395 181 480 219V240H0Z" fill="#142d2a"/></svg>';
function sceneCard(c,i){
 const variant=c.kind==='山野'?'mountain':c.kind==='旅途'?'travel':(['moment','sunset','night'][i%3]);
 return '<article class="journey-scene '+variant+'"><div class="journey-scene-art" aria-hidden="true">'+(variant==='mountain'?peaks:'<span class="journey-orb"></span><span class="journey-horizon"></span>')+'</div><div class="journey-scene-text"><span class="journey-tag">'+esc(c.category)+'</span><time>'+esc(c.dateLabel)+'</time><h3>'+esc(c.title)+'</h3>'+(c.detail?'<p>'+esc(c.detail)+'</p>':'')+'</div></article>';
}
function assetMarkup(points){
 const g=assetGeometry(points);if(!g)return '';
 const {coords,first,last,min,max,net}=g,line=coords.map(p=>p.x.toFixed(2)+','+p.y.toFixed(2)).join(' ');
 const peak=points.find(p=>p.amount===max), milestones=[['起始观察',first],['区间最高',peak],['最近观察',last]].filter((entry,i,all)=>all.findIndex(x=>x[1].date===entry[1].date)===i);
 const keyMarkup='<div class="journey-asset-milestones">'+milestones.map(([name,p])=>'<div><small>'+esc(name+' · '+p.date)+'</small><b>'+money(p.amount)+'</b>'+(p.label?'<span>'+esc(p.label)+'</span>':'')+'</div>').join('')+'</div>';
 // SVG chart uses only finite, generated numeric coordinates. Accessible dated observations remain below.
 return '<section class="journey-assets"><div class="journey-asset-head"><div><span class="journey-overline">WEALTH · 资产轨迹</span><h2>每一步，都有积累</h2><p>仅连接实际归档的人民币总资产观察点。</p></div><div class="journey-assets-total"><small>最近记录 · '+esc(last.date)+'</small><strong>'+money(last.amount)+'</strong>'+(coords.length>1?'<span class="'+(net>=0?'up':'down')+'">记录区间变化 '+(net>=0?'+':'')+money(net)+'</span>':'')+'</div></div><div class="journey-chart"><svg viewBox="0 0 760 244" role="img" aria-label="实际记录的资产变动，详细数值见下方关键节点"><defs><linearGradient id="journeyFill" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#65d8b8" stop-opacity=".32"/><stop offset="1" stop-color="#65d8b8" stop-opacity="0"/></linearGradient></defs>'+[30,88,146,204].map(y=>'<path d="M60 '+y+'H720" class="journey-gridline"/>').join('')+(coords.length>1?'<path d="M'+coords[0].x+' 204 L'+line.replaceAll(' ',' L')+' L'+coords.at(-1).x+' 204Z" fill="url(#journeyFill)"/><polyline points="'+line+'" class="journey-asset-line"/>':'')+coords.map((p,i)=>'<circle cx="'+p.x+'" cy="'+p.y+'" r="'+(i===coords.length-1?6:3.5)+'" class="journey-point"><title>'+esc(p.date+' '+money(p.amount))+'</title></circle>').join('')+'<text x="60" y="20">'+esc(money(max))+'</text>'+(max!==min?'<text x="60" y="222">'+esc(money(min))+'</text>':'')+'<text x="60" y="241">'+esc(first.date.slice(5))+'</text>'+(coords.length>1?'<text x="720" y="241" text-anchor="end">'+esc(last.date.slice(5))+'</text>':'')+'</svg></div>'+keyMarkup+'<details class="journey-points"><summary>查看实际记录 · '+coords.length+' 个观察点</summary><div>'+points.map(p=>'<div class="journey-point-row"><time>'+esc(p.date)+'</time><span>'+esc(p.label||'资产记录')+'</span><strong>'+money(p.amount)+'</strong></div>').join('')+'</div></details><p class="journey-note">曲线仅示意已记录点之间的变化，不代表逐日实值或投资收益。</p></section>';
}
export function journeyMarkup(input,year){
 const data=normalizeJourney(input,year),scenes=[...data.moments,...data.mountains,...data.trips].sort((a,b)=>a.date.localeCompare(b.date));
 if(!scenes.length&&!data.assetPoints.length)return '';
 return '<div class="journey" data-journey-root aria-label="年度场景与资产轨迹">'+(scenes.length?'<section class="journey-stories"><div class="journey-intro"><div><span class="journey-overline">STORIES · 一年的片段</span><h2>生活不只是一组数字。</h2><p>来自已核对的私人年度纪实；那些被记录下来的时刻。</p></div><span class="journey-count">'+scenes.length+' <small>个片段</small></span></div><div class="journey-carousel"><div class="journey-track" tabindex="0" aria-label="年度回忆卡片，左右滑动">'+scenes.map(sceneCard).join('')+'</div><div class="journey-controls"><button type="button" data-journey-prev aria-label="上一段回忆">← 上一段</button><span data-journey-position aria-live="polite">01 / '+String(scenes.length).padStart(2,'0')+'</span><button type="button" data-journey-next aria-label="下一段回忆">下一段 →</button></div></div></section>':'')+assetMarkup(data.assetPoints)+'</div>';
}
export function initJourney(root=document){
 for(const el of root.querySelectorAll('[data-journey-root]')){
  if(el.dataset.journeyReady)continue;el.dataset.journeyReady='1';
  const track=el.querySelector('.journey-track');if(!track)continue;
  const cards=[...track.children],prev=el.querySelector('[data-journey-prev]'),next=el.querySelector('[data-journey-next]'),position=el.querySelector('[data-journey-position]');
  let index=0,frame=0,width=track.clientWidth,target=null,resizeObserver;
  function go(i,instant=false){const n=Math.min(cards.length-1,Math.max(0,i)),c=cards[n];target=n;track.scrollTo({left:track.scrollLeft+c.getBoundingClientRect().left-track.getBoundingClientRect().left,behavior:instant||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});}
  function paint(){
   frame=0;if(!track.isConnected){resizeObserver?.disconnect();return;}
   // Resizing changes the scroll coordinates. Restore the selected card,
   // rather than interpreting the old pixel offset as a different memory.
   if(track.clientWidth!==width){width=track.clientWidth;go(target??index,true);}
   const r=track.getBoundingClientRect();index=cards.reduce((best,c,i)=>Math.abs(c.getBoundingClientRect().left-r.left)<Math.abs(cards[best].getBoundingClientRect().left-r.left)?i:best,0);
   if(target!==null&&Math.abs(cards[target].getBoundingClientRect().left-r.left)<1.5)target=null;
   prev.disabled=index===0&&target===null;next.disabled=index===cards.length-1&&target===null;
   position.textContent=String(index+1).padStart(2,'0')+' / '+String(cards.length).padStart(2,'0');
  }
  const schedule=()=>{if(!frame)frame=requestAnimationFrame(paint);};
  prev.onclick=()=>go((target??index)-1);next.onclick=()=>go((target??index)+1);
  track.addEventListener('keydown',e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();go((target??index)+(e.key==='ArrowRight'?1:-1));}});
  // Touch or wheel gestures take control from any pending button animation.
  track.addEventListener('pointerdown',()=>{target=null;},{passive:true});
  track.addEventListener('wheel',()=>{target=null;},{passive:true});
  track.addEventListener('scroll',schedule,{passive:true});
  if(typeof ResizeObserver==='function'){resizeObserver=new ResizeObserver(schedule);resizeObserver.observe(track);}
  paint();schedule();
 }
}
