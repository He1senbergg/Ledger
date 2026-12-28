'use strict';
// Reading navigation, two equivalent map projections, and a mock annual question loop.
function priorQuestionView(y,v){
 let old=readLetter(y-1),raw=old.question.trim(),sample = !raw&&y===2026?'去年制定的学习计划，有没有转化成可以独立复现的实践？':'';
 let q=v.previousQuestion||raw||sample;
 if(!q)return '<div class="prior-question"><small>上一年度尚无可回读的问题</small><p>当上一年留下问题并保存后，可以在这里回答，形成跨年的思考记录。</p></div>';
 return '<div class="prior-question"><small>'+(v.previousQuestion?'当时回答依据的上一年度问题':raw?(y-1)+' 年留下的问题':'上一年度的虚构示例问题')+'</small><p id="priorQuestion">'+esc(q)+'</p><label for="annualAnswer">今年的回答或新证据</label><textarea id="annualAnswer" rows="3" placeholder="一年后回看：结果是什么？有什么证据？">'+esc(v.answer)+'</textarea><p class="use-note">回答单独保存于今年，不改写上一年的问题。</p></div>';
}
let readingIndex=[];
const jumpNames={'这一年的四个数字':'年度数字','年度足迹':'年度足迹','五个 Ledger，五份年报':'五维年报','年度叙事':'年度叙事','年度总结怎么生成':'生成与归档','一年大事 · 五维时间轴':'时间轴','年初目标 vs 年末结果':'目标与结果','数据覆盖与完整性':'数据覆盖','写给未来的自己':'年度信件'};
function prepareReadingIndex(i){
 document.querySelector('.reading-fab')?.remove();readingIndex=[];if(i!==0)return;
 const hero=el('content').querySelector('.hero');let row=document.createElement('div');row.className='reading-index';
 [...el('content').querySelectorAll('.section-title h2')].forEach((h,j)=>{if(!jumpNames[h.textContent])return;let sec=h.closest('.section-title'),id='annual-section-'+j;sec.id=id;sec.classList.add('reading-anchor');readingIndex.push({id,title:jumpNames[h.textContent]})});
 row.innerHTML='<span class="reading-label">快速定位</span><div class="reading-chips">'+readingIndex.map(x=>'<button data-jump="'+x.id+'">'+x.title+'</button>').join('')+'</div>';
 hero.after(row);
 let fab=document.createElement('button');fab.className='reading-fab';fab.setAttribute('aria-label','打开年报目录');fab.setAttribute('data-reading-index','');fab.textContent='☰ 目录';fab.hidden=window.scrollY<650;document.body.appendChild(fab);
}
window.addEventListener('scroll',()=>{let b=document.querySelector('.reading-fab');if(b)b.hidden=active!==0||window.scrollY<650},{passive:true});
document.addEventListener('click',e=>{let b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-jump')){if(el('detail').open)el('detail').close();let x=el(b.dataset.jump);x?.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}
 else if(b.hasAttribute('data-reading-index'))modal(year+' 年度回顾 · 目录','<div class="reading-modal">'+readingIndex.map(x=>'<button data-jump="'+x.id+'">'+x.title+'</button>').join('')+'</div><p class="use-note">仅跳转当前年报对应章节，不增加新的账本入口。</p>');
});
function drawFlatGlobe(s){
 const ctx=s.ctx,W=s.width,H=s.height;if(!W||!H||!ctx)return;let ww=Math.min(W-20,(H-36)*2),hh=ww/2,x0=(W-ww)/2,y0=(H-hh)/2;
 const proj=(lat,lon)=>[x0+(lon+180)/360*ww,y0+(90-lat)/180*hh];
 ctx.clearRect(0,0,W,H);ctx.fillStyle='#153740';ctx.fillRect(x0,y0,ww,hh);ctx.strokeStyle='#4b9ba06d';ctx.lineWidth=1;ctx.strokeRect(x0,y0,ww,hh);
 ctx.save();ctx.beginPath();ctx.rect(x0,y0,ww,hh);ctx.clip();ctx.strokeStyle='#7ed9cf25';ctx.lineWidth=.6;
 for(let a=-60;a<=60;a+=30){let y=proj(a,0)[1];ctx.beginPath();ctx.moveTo(x0,y);ctx.lineTo(x0+ww,y);ctx.stroke()}
 for(let l=-180;l<=180;l+=30){let x=proj(0,l)[0];ctx.beginPath();ctx.moveTo(x,y0);ctx.lineTo(x,y0+hh);ctx.stroke()}
 ctx.fillStyle='#76bca4';ctx.globalAlpha=.72;let r=clamp(ww/300,.65,1.7);
 for(let [lat,lon] of LAND_POINTS){let p=proj(lat,lon);ctx.beginPath();ctx.arc(p[0],p[1],r*.72,0,Math.PI*2);ctx.fill()}
 ctx.globalAlpha=1;
 const end=s.showAll?s.f.stops.length-1:s.index;
 for(let i=1;i<=end;i++){
  let a=s.f.stops[i-1],b=s.f.stops[i];if(a.id===b.id)continue;let av=v3(a.lat,a.lon),bv=v3(b.lat,b.lon),prev=null;ctx.beginPath();
  for(let j=0;j<=90;j++){let v=vectorMix(av,bv,j/90),lat=deg(Math.asin(clamp(v[1],-1,1))),lon=deg(Math.atan2(v[2],v[0])),p=proj(lat,lon);if(prev&&Math.abs(p[0]-prev[0])<ww*.5)ctx.lineTo(p[0],p[1]);else ctx.moveTo(p[0],p[1]);prev=p}
  ctx.strokeStyle=b.confirmed?'#cce8b3cf':'#e5bf7dba';ctx.lineWidth=i===s.index&&!s.showAll?2:1.15;ctx.setLineDash(b.confirmed?[]:[4,3]);ctx.stroke()
 }
 ctx.setLineDash([]);let cancelProject=v=>[...proj(deg(Math.asin(clamp(v[1],-1,1))),deg(Math.atan2(v[2],v[0]))),1];drawCancelLines(s,ctx,cancelProject,true);ctx.restore();
 let stops=s.f.stops,done=new Map();for(let i=0;i<=end;i++)done.set(stops[i].id,i);done.set(stops[s.index].id,s.index);s.markers=[];let boxes=[];
 let ordered=[...done.values()].sort((a,b)=>(stops[b].id===stops[s.index].id?1:0)-(stops[a].id===stops[s.index].id?1:0));
 for(let i of ordered){let city=stops[i],p=proj(city.lat,city.lon),selected=city.id===stops[s.index].id;ctx.fillStyle=selected?'#fff0ad':'#b9e8c3';ctx.shadowColor=ctx.fillStyle;ctx.shadowBlur=selected?13:5;ctx.beginPath();ctx.arc(p[0],p[1],selected?5:3.3,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;s.markers.push({x:p[0],y:p[1],index:i});
  ctx.font=(selected?'600 13px':'500 11px')+' system-ui,sans-serif';let txt=city.name,tw=ctx.measureText(txt).width;
  for(let q of [[p[0]+7,p[1]-7],[p[0]-tw-7,p[1]-7],[p[0]+7,p[1]+13],[p[0]-tw-7,p[1]+13]]){let x=clamp(q[0],3,W-tw-4),y=clamp(q[1],13,H-5),box={x:x-2,y:y-14,r:x+tw+2,b:y+3};if(boxes.some(z=>box.x<z.r&&box.r>z.x&&box.y<z.b&&box.b>z.y))continue;boxes.push(box);ctx.lineWidth=4;ctx.strokeStyle='#0d2430';ctx.strokeText(txt,x,y);ctx.fillStyle=selected?'#fff1c8':'#d7f0da';ctx.fillText(txt,x,y);break}
 }
 drawCancelMarks(s,ctx,cancelProject,boxes);
}
let storyGlobeState=null,storyGlobeRAF=0;
function storyGlobeMarkup(y){let f=makeFootprint(y);return '<div class="story-kicker">WORLD IN MOTION · '+y+'</div><h2 class="story-travel-heading">这一年，走过的世界。</h2><div class="story-globe-wrap"><canvas id="storyGlobeCanvas" aria-label="自动播放年度足迹地球仪"></canvas><div class="story-globe-place"><strong id="storyGlobeCity">'+f.stops[0].name+'</strong><span id="storyGlobeDate">'+f.stops[0].date+'</span></div></div><div class="story-travel-data"><b>'+f.cityCount+' 城市</b><b>'+f.countryCount+' 国家/地区</b><b>'+f.stops.length+' 到访节点</b>'+(f.canceled?.length?'<b class="story-canceled-count">'+f.canceled.length+' 未成行计划</b>':'')+'</div><div class="story-globe-actions"><button id="storyGlobePlay">Ⅱ 暂停</button><button data-story-globe>查看完整足迹</button></div><p class="story-travel-note">虚构示意 · 路径只连接已知地点，不表示实际轨迹。</p>'}
function stopStoryGlobe(){cancelAnimationFrame(storyGlobeRAF);storyGlobeState?.resize?.disconnect();storyGlobeState=null}
function storyGlobeCity(s){let p=s.f.stops[s.index];el('storyGlobeCity').textContent=p.name;el('storyGlobeDate').textContent=p.date}
function initStoryGlobe(y){
 let canvas=el('storyGlobeCanvas');if(!canvas||!el('story').open||storyIndex!==2)return;stopStoryGlobe();
 let f=makeFootprint(y),p=f.stops[0],s={canvas,ctx:canvas.getContext('2d'),f,index:0,showAll:false,lat:p.lat*.74,lon:p.lon,zoom:1,mode:'sphere',width:0,height:0,markers:[],playing:!matchMedia('(prefers-reduced-motion: reduce)').matches,anim:null,at:performance.now()+800};
 storyGlobeState=s;
 function fit(){let r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;let dpr=Math.min(2,window.devicePixelRatio||1);s.width=r.width;s.height=r.height;canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);s.ctx.setTransform(dpr,0,0,dpr,0,0);drawGlobe(s)}
 s.resize=new ResizeObserver(fit);s.resize.observe(canvas);fit();el('storyGlobePlay').textContent=s.playing?'Ⅱ 暂停':'▶ 播放';el('storyGlobePlay').addEventListener('click',()=>{if(s.playing){s.playing=false;el('storyGlobePlay').textContent='▶ 继续';}else{if(s.index===s.f.stops.length-1){s.index=0;s.lat=s.f.stops[0].lat*.74;s.lon=s.f.stops[0].lon;storyGlobeCity(s)}s.playing=true;s.at=performance.now()+200;el('storyGlobePlay').textContent='Ⅱ 暂停';cancelAnimationFrame(storyGlobeRAF);storyGlobeRAF=requestAnimationFrame(storyGlobeTick)}});if(s.playing)storyGlobeRAF=requestAnimationFrame(storyGlobeTick);
}
function storyGlobeTick(t){let s=storyGlobeState;if(!s||!el('story').open||storyIndex!==2)return;if(s.anim){let a=s.anim,p=clamp((t-a.t)/a.ms,0,1),q=p*p*(3-2*p);s.lon=a.lon0+(a.lon1-a.lon0)*q;s.lat=a.lat0+(a.lat1-a.lat0)*q;if(p>=1)s.anim=null}
 if(s.playing&&t>=s.at){if(s.index===s.f.stops.length-1){s.playing=false;el('storyGlobePlay').textContent='▶ 重播'}else{s.index++;let p=s.f.stops[s.index],lon=s.lon+((((p.lon-s.lon)+180)%360+360)%360-180);s.anim={t,ms:600,lon0:s.lon,lon1:lon,lat0:s.lat,lat1:p.lat*.74};s.at=t+1300;storyGlobeCity(s)}}
 drawGlobe(s);if(s.playing||s.anim)storyGlobeRAF=requestAnimationFrame(storyGlobeTick);
}
el('story').addEventListener('close',stopStoryGlobe);
render();
