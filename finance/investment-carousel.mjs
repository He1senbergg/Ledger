// Mobile category cards: the selected page is always a whole card.
export function swipePage(index,delta,width,count,peak=delta){
 // A short deliberate drag is sufficient; returning halfway toward its
 // starting point cancels it. Compare against gesture travel, not card width.
 const minTravel=Math.max(10,Math.min(18,width*.04));
 const step=width>0&&Math.abs(peak)>=minTravel&&Math.sign(delta)===Math.sign(peak)&&Math.abs(delta)>Math.abs(peak)/2?(peak<0?1:-1):0;
 return Math.max(0,Math.min(count-1,index+step));
}

export function createInvestmentCarousel(cards,summary,dots){
 const key='financeledger-investment-card-layout';
 let preferred=false;
 try{preferred=localStorage.getItem(key)==='carousel';}catch{}
 let enabled=false,active=false,page=0,gesture=null,taps=null,suppressUntil=0;
 const children=()=>[...cards.children];
 const interactive=target=>target.closest('button,a,input,select,textarea,[contenteditable]');
 function paint(){
  const slides=children();
  page=Math.max(0,Math.min(slides.length-1,page));
  cards.classList.toggle('category-carousel-capable',enabled);
  cards.classList.toggle('category-carousel',active);
  cards.style.setProperty('--investment-page',String(page));
  slides.forEach((card,i)=>{
   card.inert=active&&i!==page;
   if(active&&i!==page)card.setAttribute('aria-hidden','true');
   else card.removeAttribute('aria-hidden');
  });
  dots.hidden=!active||cards.hidden||!slides.length;
  dots.replaceChildren(...slides.map((slide,i)=>{
   const dot=document.createElement('span');
   dot.className=i===page?'active':'';
   return dot;
  }));
  dots.setAttribute('aria-label',`${slides[page]?.querySelector('.investment-card-title')?.textContent||''}（${page+1}/${slides.length}）`);
 }
 function stopDrag(){
  gesture=null;
  cards.classList.remove('category-dragging');
  cards.style.setProperty('--investment-drag','0px');
 }
 function refresh(){
  const width=summary.getBoundingClientRect().width;
  if(width){
   const style=getComputedStyle(cards);
   const min=parseFloat(style.getPropertyValue('--investment-card-min'));
   const gap=parseFloat(style.getPropertyValue('--investment-card-gap'));
   enabled=width<4*min+3*gap;
  }
  const next=enabled&&preferred;
  if(next!==active){stopDrag();taps=null;active=next;}
  paint();
 }
 function switchMode(index){
  if(!enabled)return;
  const slide=children()[index];
  if(!slide)return;
  const oldTop=slide.getBoundingClientRect().top;
  preferred=!preferred;page=index;stopDrag();
  try{localStorage.setItem(key,preferred?'carousel':'grid');}catch{}
  refresh();
  // Keep the card that was tapped in the same viewport position, even
  // when its preceding cards are added back or removed from the layout.
  const shift=slide.getBoundingClientRect().top-oldTop;
  if(shift)window.scrollBy({top:shift,behavior:'instant'});
 }
 cards.addEventListener('click',ev=>{
  if(ev.detail>0&&performance.now()<suppressUntil){
   ev.preventDefault();ev.stopImmediatePropagation();return;
  }
  if(!enabled||interactive(ev.target)||ev.detail===0){taps=null;return;}
  const index=children().indexOf(ev.target.closest('.investment-card'));
  if(index<0){taps=null;return;}
  const now=performance.now(),x=ev.clientX,y=ev.clientY;
  if(taps&&index===taps.index&&now-taps.time<=380&&Math.hypot(x-taps.x,y-taps.y)<=28)
   taps={index,time:now,x,y,count:taps.count+1};
  else taps={index,time:now,x,y,count:1};
  if(taps.count===3){taps=null;switchMode(index);}
 },true);
 cards.addEventListener('pointerdown',ev=>{
  if(!active||!ev.isPrimary||ev.button!==0)return;
  stopDrag();suppressUntil=0;
  gesture={id:ev.pointerId,x:ev.clientX,y:ev.clientY,width:cards.clientWidth,axis:null,peak:0};
 });
 cards.addEventListener('pointermove',ev=>{
  if(!gesture||gesture.id!==ev.pointerId)return;
  const dx=ev.clientX-gesture.x,dy=ev.clientY-gesture.y;
  if(!gesture.axis&&Math.max(Math.abs(dx),Math.abs(dy))>=8){
   gesture.axis=Math.abs(dx)>Math.abs(dy)?'x':'y';
   taps=null;
   if(gesture.axis==='x'){
    cards.classList.add('category-dragging');
    // Touch can transfer implicit capture from an inner element.
    try{cards.setPointerCapture(ev.pointerId);}catch{}
   }
  }
  if(gesture.axis!=='x')return;
  if(!gesture.peak||(Math.sign(dx)===Math.sign(gesture.peak)&&Math.abs(dx)>Math.abs(gesture.peak)))gesture.peak=dx;
  if(ev.cancelable)ev.preventDefault();
  const width=gesture.width,edge=(page===0&&dx>0)||(page===children().length-1&&dx<0);
  cards.style.setProperty('--investment-drag',Math.max(-width,Math.min(width,edge?0:dx))+'px');
 });
 function finish(ev,cancel=false){
  if(!gesture||gesture.id!==ev.pointerId)return;
  if(gesture.axis==='x'){
   if(!cancel){
    const dx=ev.clientX-gesture.x;
    const peak=!gesture.peak||(Math.sign(dx)===Math.sign(gesture.peak)&&Math.abs(dx)>Math.abs(gesture.peak))?dx:gesture.peak;
    page=swipePage(page,dx,gesture.width,children().length,peak);
   }
   suppressUntil=performance.now()+350;
   taps=null;
  }
  stopDrag();paint();
 }
 cards.addEventListener('pointerup',ev=>finish(ev));
 cards.addEventListener('pointercancel',ev=>finish(ev,true));
 cards.addEventListener('lostpointercapture',ev=>{if(ev.target===cards)finish(ev,true);});
 new ResizeObserver(refresh).observe(summary);
 return {refresh};
}
