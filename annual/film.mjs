import {vista} from './vista.mjs?v=film-1';
import {validNarrative} from './narrative.mjs?v=film-1';
import {normalizeJourney, assetGeometry} from './journey.mjs?v=film-1';

const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const landscapes = ['harbor','rail','sky','summit'];
const kinds = new Set([...landscapes,'ticket','assets','calendar','candles','credits','night','print','record']);
const two = n => String(n).padStart(2,'0');
const cash = n => new Intl.NumberFormat('zh-CN',{style:'currency',currency:'CNY',maximumFractionDigits:0}).format(n);

// An editorial cut can change prose, never the source observations or receipts.
export function withEdition(original,edition){
  if (!original || edition?.schema!==1 || edition.year!==original.year || edition.asOf!==original.asOf) return original;
  const {author,title,subtitle,opening,chapters,closing,slides}=edition;
  const edited={...original,author,title,subtitle,opening,chapters,closing,slides};
  if (!validNarrative(edited,original.year) || !slides.every(s=>kinds.has(s.kind))) return original;
  if(Array.isArray(edition.sourceNotes)&&edition.sourceNotes.every(x=>typeof x==='string'&&x.length<=500)){
    const notes=[...edition.sourceNotes,...original.notes];
    if(notes.length<=20)edited.notes=notes;
  }
  const journey={...original.journey};
  for (const key of ['moments','mountains','trips']){
    if(!Array.isArray(journey[key])) continue;
    journey[key]=journey[key].map(item=>{
      const copy=edition.captions?.[key]?.[item?.date];
      return item && typeof copy?.title==='string' && typeof copy.detail==='string'
        ? {...item,title:copy.title.slice(0,120),detail:copy.detail.slice(0,1800)} : item;
    });
  }
  return {...edited,journey};
}

export function filmPages({year,narrative,report,footprint,readOnly=false}){
  const sections=report?.sections;
  const read=k=>sections?.[k]?.state==='ready'?sections[k].value:null;
  const life=read('life'),time=read('time'),learn=read('learn'),weekly=read('weekly');
  const dates=new Set((life?.reviewDates||[]).filter(d=>typeof d==='string'&&d.startsWith(year+'-')));
  const reviews=new Map((life?.review||[]).filter(r=>r?.path&&dates.has(r.date)).map(r=>[r.date,r.path]));
  const points=normalizeJourney(narrative?.journey,year).assetPoints;
  const stats=[
    ['写下复盘',life?.reviewDays,'天'],['有完整打卡',time?.complete,'天'],
    ['有完成日期的学习任务',learn?.recordedCompletions,'项'],['归档周报',weekly?.published,'篇'],
    ['到访地点',footprint?.cityCount,'处']
  ].filter(([,n])=>Number.isFinite(n)&&n>0);
  const pages=(narrative?.slides||[]).map((s,i)=>({
    ...s,kind:kinds.has(s.kind)?s.kind:landscapes[i%landscapes.length]
  }));
  if(!pages.length && footprint?.cityCount) pages.push({kind:'harbor',heading:'年度足迹',title:footprint.cityCount+' 个地方',text:[...new Set(footprint.stops.filter(p=>!['base','transit'].includes(p.kind)).map(p=>p.name))].slice(0,10).join('、')});
  if(points.length>1&&!pages.some(s=>s.kind==='assets')) pages.push({kind:'assets',heading:'账面资产',title:cash(points.at(-1).amount),text:points[0].date+' 至 '+points.at(-1).date});
  if(dates.size&&!pages.some(s=>s.kind==='calendar')) pages.push({kind:'calendar',heading:'每日复盘',title:dates.size+' 天',text:'每个亮点，都是一篇复盘。'});
  if(!dates.size)for(const p of pages)if(p.kind==='calendar')p.kind='night';
  if(!pages.some(s=>s.kind==='credits')) pages.push({kind:'credits',heading:'LEDGER  /  '+year,title:'片尾',text:''});
  return pages.map(s=>({...s,year,dates,reviews,points,stats,readOnly,asOf:narrative?.asOf||report?.to,
    route:typeof s.tripId==='string' ? (footprint?.stops||[]).filter(p=>p.tripId===s.tripId) : []}));
}

function calendar({year,dates,reviews}){
  const months=Array.from({length:12},(_,i)=>{
    const start=new Date(Date.UTC(year,i,1)).getUTCDay();
    const length=new Date(Date.UTC(year,i+1,0)).getUTCDate();
    let days='';
    for(let d=1;d<=length;d++){
      const iso=year+'-'+two(i+1)+'-'+two(d);
      const style=d===1?'style="grid-column:'+(start+1)+'" ':'';
      if(reviews.has(iso)){
        days+='<a '+style+'class="written" aria-label="'+iso+' 复盘" title="'+iso+'" href="../life/#reviews/'+encodeURIComponent(reviews.get(iso))+'"></a>';
      }else days+='<i '+style+(dates.has(iso)?'class="written" title="'+iso+'"':'')+'></i>';
    }
    return '<figure><b>'+two(i+1)+'</b><div>'+days+'</div></figure>';
  });
  return '<div class="film-dates" aria-label="'+dates.size+' 天有复盘">'+months.join('')+'</div>';
}
function graph(points){
  const g=assetGeometry(points);
  if(!g)return '';
  const line=g.coords.map(({x,y})=>x+','+y).join(' ');
  return '<figure class="film-graph"><svg viewBox="0 0 780 250" aria-label="账面资产变化">'+
    [30,88,146,204].map(y=>'<path stroke="#bcead54d" stroke-dasharray="3 7" d="M60 '+y+'h660"/>').join('')+
    '<polyline points="'+line+'" fill="none" stroke="#ffe0a2" stroke-width="5" pathLength="1"/>'+
    g.coords.map(({x,y,date,amount})=>'<circle cx="'+x+'" cy="'+y+'" r="7" fill="#ffe0a2"><title>'+esc(date+' '+cash(amount))+'</title></circle>').join('')+
    '</svg><figcaption>'+[g.first,g.last].map(p=>'<span>'+esc(p.date)+'<br>'+cash(p.amount)+'</span>').join('')+'</figcaption></figure>';
}
function ticket({route,year,tripId,from,to,readOnly}){
  if(!route.length)return '';
  const names=[...new Set(route.filter(p=>p.kind!=='transit'&&p.kind!=='base').map(p=>p.name))];
  const start=route.some(p=>p.name===from)?from:route[0].name;
  const end=route.some(p=>p.name===to)?to:names.find(n=>n!==start)||route.at(-1).name;
  const link='../atlas/?year='+year+(readOnly?'&amp;readonly=1':'')+'#trip='+encodeURIComponent(year+':'+tripId);
  return '<a class="film-ticket" href="'+link+'"><small>LEDGER &nbsp; / &nbsp; '+year+'</small><strong>'+esc(start)+'<i>✈</i>'+esc(end)+'</strong><span>'+names.map(esc).join('　')+'</span><b>在地球上看 &nbsp; ↗</b></a>';
}

function art(p){
  if(landscapes.includes(p.kind))return vista(p.kind);
  if(p.kind==='calendar')return calendar(p);
  if(p.kind==='assets')return graph(p.points);
  if(p.kind==='ticket')return ticket(p);
  if(p.kind==='candles')return '<div class="film-cake" aria-hidden="true"><div><i></i><i></i><i></i></div></div>';
  if(p.kind==='record')return '<div class="film-vinyl" aria-hidden="true"><b>'+p.year+'</b></div>';
  if(p.kind==='print')return '<div class="film-print">'+(Array.isArray(p.lines)?p.lines:[]).slice(0,5).map((line,i)=>'<div style="--i:'+i+'">'+esc(line)+'</div>').join('')+'</div>';
  if(p.kind==='credits')return '<div class="film-credits">'+p.stats.map(([label,n,unit])=>'<div><span>'+label+'</span><strong>'+n+' '+unit+'</strong></div>').join('')+
    '<small>截至 '+esc(p.asOf)+'　 ·　 LEDGER '+p.year+'</small></div>';
  return '<div class="film-night" aria-hidden="true"></div>';
}

export function setupFilm(){
  const $=id=>document.getElementById(id);
  const dialog=$('story'),stage=$('storyStage'),next=$('storyNext'),prev=$('storyPrev'),progress=$('storyProgress');
  const play=$('filmPlay');
  let pages=[],index=0,auto=false,timer,gesture;
  function schedule(){
    clearTimeout(timer);
    play.textContent=index===pages.length-1?'重播':auto?'暂停':'自动播放';
    play.setAttribute('aria-pressed',String(auto));
    if(auto&&!document.hidden)timer=setTimeout(()=>move(1),Math.max(6200,2400+pages[index].text.length*170));
  }
  function show(i){
    index=i;
    const p=pages[index],last=index===pages.length-1;
    dialog.dataset.paper=landscapes.includes(p.kind)?'light':'dark';
    stage.innerHTML='<article class="film-shot shot-'+p.kind+'">'+art(p)+'<div class="film-copy"><small>'+esc(p.heading)+'</small><h2>'+esc(p.title)+'</h2><p>'+esc(p.text)+'</p></div></article>';
    stage.scrollTop=0;
    $('storyCount').textContent=two(index+1)+' / '+two(pages.length);
    progress.innerHTML=pages.map((_,j)=>'<button type="button" aria-label="第 '+(j+1)+' 页" data-page="'+j+'" '+(j<=index?'class="lit"':'')+(j===index?' aria-current="step"':'')+'></button>').join('');
    prev.disabled=index===0;
    next.textContent=last?'回到封面':'下一幕 ↑';
    if(last)auto=false;
    schedule();
  }
  function move(delta){
    const target=index+delta;
    if(target>=pages.length)dialog.close();
    else if(target>=0)show(target);
  }
  play.onclick=()=>{if(index===pages.length-1){auto=true;show(0);}else{auto=!auto;schedule();}};
  progress.onclick=e=>{if(e.target.dataset.page!==undefined)show(Number(e.target.dataset.page));};
  next.onclick=()=>move(1);
  prev.onclick=()=>move(-1);
  $('storyClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{clearTimeout(timer);auto=false;pages=[];stage.replaceChildren();});
  document.addEventListener('visibilitychange',()=>{if(dialog.open&&auto)schedule();});
  dialog.addEventListener('keydown',e=>{
    if(['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key)){
      if(stage.scrollHeight>stage.clientHeight+1&&['ArrowUp','ArrowDown'].includes(e.key))return;
      e.preventDefault();move(['ArrowRight','ArrowDown'].includes(e.key)?1:-1);
    }
  });
  stage.addEventListener('touchstart',e=>{
    gesture=e.touches.length===1?{x:e.touches[0].clientX,y:e.touches[0].clientY,top:stage.scrollTop}:null;
  },{passive:true});
  stage.addEventListener('touchcancel',()=>{gesture=null;});
  stage.addEventListener('touchend',e=>{
    if(!gesture)return;
    const {x,y,top}=gesture;gesture=null;
    const dx=x-e.changedTouches[0].clientX,dy=y-e.changedTouches[0].clientY;
    if(Math.max(Math.abs(dx),Math.abs(dy))<48)return;
    if(Math.abs(dx)>Math.abs(dy))move(Math.sign(dx));
    else if(dy>0?top+stage.clientHeight>=stage.scrollHeight-2:top<=1)move(Math.sign(dy));
  },{passive:true});
  return data=>{
    pages=filmPages(data);
    auto=false;
    dialog.showModal();
    show(0);
    $('storyClose').focus({preventScroll:true});
  };
}
