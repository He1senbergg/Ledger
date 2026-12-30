// Keep native form fields and values, but use the same custom picker UI
// across touch, desktop and landscape viewports.
const pad=n=>String(n).padStart(2,'0');
const monthKey=(y,m)=>String(y).padStart(4,'0')+'-'+pad(m);
export const daysInMonth=(y,m)=>[31,(y%4===0&&(y%100!==0||y%400===0))?29:28,31,30,31,30,31,31,30,31,30,31][m-1];
export function calendarDays(y,m){
 const d=new Date(0);d.setUTCFullYear(y,m-1,1);
 return [...Array((d.getUTCDay()+6)%7).fill(null),...Array.from({length:daysInMonth(y,m)},(_,i)=>monthKey(y,m)+'-'+pad(i+1))];
}
export function shiftMonth(y,m,delta){
 const n=Math.max(12,Math.min(9999*12+11,y*12+m-1+delta));
 return [Math.floor(n/12),n%12+1];
}
const permitted=(value,min,max)=>(!min||value>=min)&&(!max||value<=max);
const monthPermitted=(value,min,max)=>permitted(value,min?.slice(0,7),max?.slice(0,7));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai'}).format(new Date());
const selector='select:not([multiple]),input[type="date"],input[type="month"]';
const enabled=control=>control&&!control.disabled&&!control.readOnly&&!control.matches(':disabled')&&!(control instanceof HTMLSelectElement&&control.size>1);
const fieldName=control=>{
 const label=control.labels?.[0]?.cloneNode(true);
 label?.querySelectorAll('input,select,textarea,button,small').forEach(n=>n.remove());
 return control.getAttribute('aria-label')||label?.textContent.trim()||control.title||({date:'选择日期',month:'选择月份','select-one':'选择选项'}[control.type]);
};
const make=(tag,cls='',txt='')=>{const el=document.createElement(tag);if(cls)el.className=cls;if(txt)el.textContent=txt;return el;};
const button=(txt,cls,action)=>{const el=make('button',cls,txt);el.type='button';el.addEventListener('click',action);return el;};
// An empty selection means unrestricted. Single values retain their native
// option so existing programmatic select changes still behave as before.
export function filterValues(control){
 const option=control.selectedOptions?.[0];
 if(option?.dataset?.filterValues)return JSON.parse(option.dataset.filterValues);
 const value=control.value,all=control.options?.[0]?.value;
 return !value||value===all||(!control.options&&value==='ALL')?[]:[value];
}
export function setFilterValues(control,values){
 if(!control.options){control.value=values[0]||'';return;}
 const options=[...control.options];
 for(const option of options)if(option.dataset.filterValues)option.remove();
 const choices=[...control.options].slice(1),selected=choices.filter(o=>values.includes(o.value)&&!o.disabled);
 if(!selected.length){control.selectedIndex=0;return;}
 if(selected.length===1){control.value=selected[0].value;return;}
 const summary=control.ownerDocument.createElement('option');
 let key='__ledger_filter_selection__';
 while([...control.options].some(o=>o.value===key))key+='_';
 summary.value=key;summary.dataset.filterValues=JSON.stringify(selected.map(o=>o.value));
 summary.textContent='已选 '+selected.length+' 项';summary.title=selected.map(o=>o.label).join('、');summary.hidden=true;
 control.append(summary);control.value=key;
}
export function installMobilePickers(){
 const dialog=make('dialog','finance-picker');
 dialog.setAttribute('aria-labelledby','financePickerTitle');
 document.body.append(dialog);
 let control=null,touch=null,ignoreTouchClick=false,mode='',draft='',year=0,month=0,yearBase=0;
 let body,footer,subtitle,title,confirm,multiDraft=[];
 function close(){if(dialog.open)dialog.close();}
 function commit(value,index=null){
  const target=control;
  if(!enabled(target)||!target.isConnected){close();return;}
  const old=target.value,oldIndex=target.selectedIndex;
  if(index===null)target.value=value;else target.selectedIndex=index;
  close();
  if(old!==target.value||(index!==null&&oldIndex!==target.selectedIndex)){
   target.dispatchEvent(new Event('input',{bubbles:true}));
   target.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
 function updateSelection(){
  subtitle.textContent=draft?draft.replaceAll('-',' / '):'尚未选择';
  if(confirm)confirm.disabled=!draft||!permitted(draft,control.min,control.max);
 }
 function dates(){
  body.replaceChildren();
  const nav=make('div','fp-nav');
  const current=monthKey(year,month);
  const titleButton=button(year+'年 '+month+'月','fp-period',()=>{mode='months';renderDate();});
  const yearButton=button(year+'年','fp-period',()=>{yearBase=Math.floor(year/12)*12;mode='years';renderDate();});
  const previous=shiftMonth(year,month,-1),next=shiftMonth(year,month,1);
  function navButton(direction,action,allowed){
   const b=button(direction==='prev'?'‹':'›','fp-nav-btn',action);b.setAttribute('aria-label',direction==='prev'?'上一页日期':'下一页日期');b.disabled=!allowed;return b;
  }
  if(mode==='years'){
   const base=Math.max(1,yearBase),end=Math.min(9999,base+11);
   const minYear=Number(control.min?.slice(0,4))||1,maxYear=Number(control.max?.slice(0,4))||9999;
   nav.append(navButton('prev',()=>{yearBase=Math.max(1,base-12);renderDate();},base>minYear),
    make('strong','fp-period',base+'–'+end+'年'),navButton('next',()=>{yearBase=Math.min(9999,base+12);renderDate();},end<maxYear));
   body.append(nav);
   const grid=make('div','fp-year-grid');
   for(let y=base;y<=end;y++){
    const b=button(y+'年','fp-cell',()=>{year=y;mode='months';renderDate();});b.disabled=y<minYear||y>maxYear;
    b.setAttribute('aria-pressed',String(y===year));grid.append(b);
   }body.append(grid);return;
  }
  if(mode==='months'){
   const minYear=Number(control.min?.slice(0,4))||1,maxYear=Number(control.max?.slice(0,4))||9999;
   nav.append(navButton('prev',()=>{year--;renderDate();},year>minYear),yearButton,navButton('next',()=>{year++;renderDate();},year<maxYear));
   body.append(nav);
   const grid=make('div','fp-month-grid');
   for(let m=1;m<=12;m++){
    const key=monthKey(year,m),b=button(m+'月','fp-cell',()=>{
     month=m;
     if(control.type==='month')draft=key;else mode='days';
     updateSelection();renderDate();
    });
    b.disabled=!monthPermitted(key,control.min,control.max);
    b.setAttribute('aria-label',year+'年'+m+'月');
    b.setAttribute('aria-pressed',String(draft?.slice(0,7)===key));
    if(today().slice(0,7)===key)b.classList.add('fp-today');
    grid.append(b);
   }body.append(grid);return;
  }
  nav.append(navButton('prev',()=>{[year,month]=previous;renderDate();},monthKey(...previous)!==current&&monthPermitted(monthKey(...previous),control.min,control.max)),titleButton,
   navButton('next',()=>{[year,month]=next;renderDate();},monthKey(...next)!==current&&monthPermitted(monthKey(...next),control.min,control.max)));
  body.append(nav);
  const weekdays=make('div','fp-weekdays');
  for(const name of ['一','二','三','四','五','六','日'])weekdays.append(make('span','',name));
  const grid=make('div','fp-day-grid');const now=today();
  for(const key of calendarDays(year,month)){
   if(!key){grid.append(make('span'));continue;}
   const b=button(String(Number(key.slice(-2))),'fp-cell',()=>{draft=key;updateSelection();renderDate();});
   b.setAttribute('aria-label',key);b.setAttribute('aria-pressed',String(key===draft));
   if(now===key)b.classList.add('fp-today');
   b.disabled=!permitted(key,control.min,control.max);grid.append(b);
  }body.append(weekdays,grid);
 }
 function renderDate(){dates();updateSelection();}
 function multiOptions(){
  const list=make('div','fp-options');
  const options=[...control.options].filter(o=>!o.dataset.filterValues);
  const all=options[0],rows=[];
  function paint(){
   const selected=options.slice(1).filter(o=>multiDraft.includes(o.value));
   subtitle.textContent=selected.length?'已选 '+selected.length+' 项：'+selected.map(o=>o.label).join('、'):'当前：'+all.label;
   for(const [opt,b,check] of rows){
    const checked=opt===all?!multiDraft.length:multiDraft.includes(opt.value);
    b.setAttribute('aria-pressed',String(checked));
    check.textContent=checked?'☑':'☐';
   }
  }
  for(const opt of options){
   const b=button('','fp-option',()=>{
    if(opt===all)multiDraft=[];
    else multiDraft=multiDraft.includes(opt.value)?multiDraft.filter(v=>v!==opt.value):[...multiDraft,opt.value];
    paint();
   });
   b.disabled=opt.disabled;
   const check=make('span','fp-option-check');
   b.append(make('span','fp-option-text',opt.label||'（空）'),check);
   rows.push([opt,b,check]);list.append(b);
  }
  body.append(list);paint();
 }
 function commitMulti(){
  const target=control;
  if(!enabled(target)||!target.isConnected){close();return;}
  const old=JSON.stringify(filterValues(target));setFilterValues(target,multiDraft);
  close();
  if(old!==JSON.stringify(filterValues(target))){
   target.dispatchEvent(new Event('input',{bubbles:true}));
   target.dispatchEvent(new Event('change',{bubbles:true}));
  }
 }
 function selectOptions(){
  const list=make('div','fp-options');
  const options=[...control.options];
  for(const opt of options){
   const parent=opt.parentElement;
   if(parent.tagName==='OPTGROUP'&&parent.firstElementChild===opt)list.append(make('div','fp-option-group',parent.label));
   const b=button('','fp-option',()=>commit(opt.value,opt.index));
   const selected=opt.index===control.selectedIndex;
   b.disabled=opt.disabled||(parent.tagName==='OPTGROUP'&&parent.disabled);
   b.setAttribute('aria-pressed',String(selected));
   b.append(make('span','fp-option-text',opt.label||'（空）'),make('span','fp-option-check',selected?'✓':''));
   list.append(b);
  }
  body.append(list);
 }
 function open(target,inputMode='pointer'){
  if(!enabled(target)||dialog.open)return;
  dialog.dataset.inputMode=inputMode;
  control=target;dialog.replaceChildren();
  const head=make('div','fp-head'),headText=make('div');
  title=make('h2','',fieldName(control));title.id='financePickerTitle';
  subtitle=make('p','fp-subtitle');
  headText.append(title,subtitle);
  const x=button('×','fp-close',close);x.setAttribute('aria-label','取消选择');
  head.append(headText,x);
  body=make('div','fp-body');footer=make('div','fp-footer');
  dialog.append(head,body,footer);
  confirm=null;
  if(control.tagName==='SELECT'){
   dialog.dataset.kind='options';
   if(control.hasAttribute('data-multi-filter')){
    multiDraft=filterValues(control);
    multiOptions();footer.append(button('取消','fp-secondary',close),button('确定','fp-primary',commitMulti));
   }else{
    subtitle.textContent='当前：'+(control.selectedOptions[0]?.label||'未选择');
    selectOptions();footer.append(button('取消','fp-secondary',close));
   }
  }else{
   dialog.dataset.kind='calendar';draft=control.value;
   const now=control.type==='month'?today().slice(0,7):today();
   const base=draft||[control.min,control.max].find(v=>v&&!permitted(now,control.min,control.max)&&((v===control.min&&now<v)||(v===control.max&&now>v)))||now;
   [year,month]=base.split('-').map(Number);mode=control.type==='month'?'months':'days';
   const clear=button('清除','fp-text',()=>commit(''));clear.disabled=control.required;
   const nowBtn=button(control.type==='month'?'本月':'今天','fp-text',()=>{draft=now;[year,month]=now.split('-').map(Number);mode=control.type==='month'?'months':'days';renderDate();});
   nowBtn.disabled=!permitted(now,control.min,control.max);
   confirm=button('确定','fp-primary',()=>commit(draft));footer.append(clear,nowBtn,button('取消','fp-secondary',close),confirm);
   renderDate();
  }
  dialog.showModal();
  const initial=dialog.querySelector('[aria-pressed="true"]')||x;
  initial.focus({preventScroll:true});
  if(dialog.dataset.kind==='options')initial.scrollIntoView({block:'nearest'});
 }
 // Native controls remain the real fields. Open on click (mouse, keyboard
 // and assistive technology), or a completed touch tap. Never open on
 // pointerup: the following compatibility click can hit an option in the
 // newly shown dialog at the same screen position.
 document.addEventListener('pointerdown',ev=>{
  if(ev.pointerType!=='touch')ignoreTouchClick=false;
  const target=ev.target.closest?.(selector);
  if(!enabled(target)||dialog.open||!ev.isPrimary||ev.button!==0)return;
  ev.preventDefault(); // suppress native mouse-down picker activation
 },true);
 document.addEventListener('touchstart',ev=>{
  ignoreTouchClick=false;
  const target=ev.target.closest?.(selector),finger=ev.changedTouches[0];
  touch=!dialog.open&&enabled(target)&&ev.touches.length===1&&finger?
   {target,id:finger.identifier,x:finger.clientX,y:finger.clientY,moved:false}:null;
 },{capture:true,passive:true});
 document.addEventListener('touchmove',ev=>{
  if(!touch)return;
  const finger=[...ev.changedTouches].find(t=>t.identifier===touch.id);
  if(ev.touches.length!==1||finger&&Math.hypot(finger.clientX-touch.x,finger.clientY-touch.y)>10)touch.moved=true;
 },{capture:true,passive:true});
 document.addEventListener('touchcancel',()=>{touch=null;},{capture:true,passive:true});
 document.addEventListener('touchend',ev=>{
  if(!touch)return;
  const finger=[...ev.changedTouches].find(t=>t.identifier===touch.id);
  if(!finger)return;
  const {target,moved,x,y}=touch;touch=null;
  if(moved||Math.hypot(finger.clientX-x,finger.clientY-y)>10||!ev.cancelable||
     dialog.open||!enabled(target)||!target.isConnected)return;
  // Cancel the touch's default native popup and synthetic click. Suppress
  // any late compatibility click from this same gesture, not a new tap.
  ev.preventDefault();
  ignoreTouchClick=true;
  open(target);
 },{capture:true,passive:false});
 document.addEventListener('click',ev=>{
  if(ignoreTouchClick&&ev.detail!==0){
   ignoreTouchClick=false;
   ev.preventDefault();ev.stopImmediatePropagation();return;
  }
  const target=ev.target.closest?.(selector);
  if(!enabled(target))return;
  ev.preventDefault();
  if(!dialog.open)open(target,ev.detail===0?'keyboard':'pointer');
 },true);
 document.addEventListener('keydown',ev=>{
  const target=ev.target.closest?.(selector);
  if(!enabled(target)||dialog.open||!['Enter',' ','ArrowDown'].includes(ev.key))return;
  ev.preventDefault();open(target,'keyboard');
 },true);
 // Keep programmatic initial focus for screen readers and scroll positioning,
 // but draw a focus indicator only for keyboard navigation.
 dialog.addEventListener('pointerdown',()=>{dialog.dataset.inputMode='pointer';},true);
 dialog.addEventListener('keydown',()=>{dialog.dataset.inputMode='keyboard';},true);
 dialog.addEventListener('click',ev=>{
  if(ev.target===dialog){const r=dialog.getBoundingClientRect();if(ev.clientX<r.left||ev.clientX>r.right||ev.clientY<r.top||ev.clientY>r.bottom)close();}
 });
 dialog.addEventListener('close',()=>{const old=control;control=null;touch=null;if(old?.isConnected)old.focus({preventScroll:true});});
}
if(typeof document!=='undefined')installMobilePickers();
