import test from 'node:test';
import assert from 'node:assert/strict';
import {mountRegionFullscreen} from '../finance/projects.mjs';

// A minimal DOM and history double tests the actual reading-page mount/restore logic
// without external data. Actual document dimensions are covered by browser QA.
function fixture(tag='summary'){
 const doc={createElement(type){return new El(type);},modalOpen:false,querySelector(selector){return selector==='dialog:modal'&&this.modalOpen?{}:null;}};
 class El{
  constructor(type){this.type=type;this.tagName=type.toUpperCase();this.ownerDocument=doc;this.children=[];this.parent=null;this.listeners={};this.attrs=new Map();this.classes=new Set();this.style={};this.scrollTop=0;this.scrollLeft=0;this.classList={add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),contains:k=>this.classes.has(k)};this.isConnected=true;}
  detach(){if(this.parent){this.parent.children.splice(this.parent.children.indexOf(this),1);this.parent=null;}}
  append(...els){for(const x of els){x.detach();x.parent=this;this.children.push(x);}}
  before(x){x.detach();const n=this.parent.children.indexOf(this);x.parent=this.parent;this.parent.children.splice(n,0,x);}
  replaceWith(x){this.before(x);this.detach();}
  setAttribute(k,v){this.attrs.set(k,String(v));}
  getAttribute(k){return this.attrs.get(k)??null;}
  hasAttribute(k){return this.attrs.has(k);}
  removeAttribute(k){this.attrs.delete(k);}
  set tabIndex(value){this.setAttribute('tabindex',value);}
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);}
  fire(type,event={}){for(const fn of this.listeners[type]??[])fn(event);}
  focus(opts){this.focusOptions=opts;}
 }
 const win={listeners:{},scrollX:0,scrollY:450,scrollTo({left,top}){this.scrollX=left;this.scrollY=top;},requestAnimationFrame(fn){fn();},addEventListener(type,fn){(this.listeners[type]??=[]).push(fn);},fire(type,event){for(const fn of this.listeners[type]??[])fn(event);}};
 const entries=[{view:'overview'}];let pos=0;win.history={scrollRestoration:'auto',get state(){return entries[pos];},pushState(state){entries.splice(++pos);entries.push(state);},back(){if(pos>0){pos--;win.fire('popstate',{state:this.state});}}};
 doc.defaultView=win;doc.documentElement=new El('html');doc.body=new El('body');doc.documentElement.append(doc.body);
 const parent=new El('details'),heading=new El(tag),content=new El('div'),action=new El('button');content.id='detail';content.append(action);parent.append(heading,content);doc.body.append(parent);
 return {doc,win,parent,heading,content,action};
}
function activate(button){const event={preventDefault(){this.prevented=true;},stopPropagation(){this.stopped=true;}};button.fire('click',event);return event;}

test('expanded reading page preserves live detail ID, listeners, original document and inline scroll',()=>{
 const f=fixture('h3'),{doc,win,content,parent,action,heading}=f;let clicks=0;action.addEventListener('click',()=>clicks++);
 content.setAttribute('role','region');content.setAttribute('aria-labelledby','inlineTitle');content.tabIndex=0;content.scrollTop=217;content.scrollLeft=35;
 const {page,button,isOpen}=mountRegionFullscreen({heading,content,title:'区间内各月收支'});const event=activate(button);
 assert.equal(event.prevented,true);assert.equal(event.stopped,true);
 assert.equal(page.type,'section');assert.equal(page.hidden,false);assert.equal(isOpen(),true);assert.equal(content.parent,page);assert.equal(content.children[0],action);action.fire('click');assert.equal(clicks,1);
 assert.equal(doc.documentElement.classList.contains('ledger-region-reading'),true);assert.equal(win.scrollY,0);assert.equal(win.history.scrollRestoration,'manual');
 assert.equal(content.getAttribute('aria-labelledby'),'detailFullscreenPageTitle');assert.ok(win.history.state.financeRegionPage);assert.equal(win.history.state.view,'overview');
 // Actual scroll now belongs to the page, rather than the content element.
 content.scrollTop=0;content.scrollLeft=0;win.scrollTo({left:0,top:2500});win.history.back();
 assert.equal(content.parent,parent);assert.deepEqual(parent.children,[heading,content]);assert.equal(content.scrollTop,217);assert.equal(content.scrollLeft,35);assert.equal(win.scrollY,450);
 assert.equal(content.getAttribute('aria-labelledby'),'inlineTitle');assert.equal(content.getAttribute('tabindex'),'0');assert.equal(content.classes.has('ledger-region-expanded'),false);assert.equal(button.focusOptions.preventScroll,true);
 assert.equal(win.history.scrollRestoration,'auto');assert.equal(doc.documentElement.classList.contains('ledger-region-reading'),false);assert.equal(page.hidden,true);
});
test('normal exit and Back after nested modal preserve the active reading page until the modal closes',()=>{
 const {doc,win,parent,heading,content}=fixture('h3'), {page,button,isOpen}=mountRegionFullscreen({heading,content,title:'已关联流水与计算依据'});
 for(let i=0;i<2;i++){
  activate(button);assert.equal(isOpen(),true);assert.equal(content.getAttribute('role'),'region');assert.equal(content.getAttribute('tabindex'),'0');
  win.history.pushState({...win.history.state,financeDialogDepth:1});doc.modalOpen=true;
  page.children[0].children[1].fire('click');assert.equal(isOpen(),true); // underlying exit is inert
  doc.modalOpen=false;win.history.back();assert.equal(isOpen(),true);assert.equal(content.parent,page);
  page.children[0].children[1].fire('click');assert.equal(isOpen(),false);assert.equal(content.parent,parent);
  for(const attr of ['role','aria-labelledby','tabindex'])assert.equal(content.hasAttribute(attr),false);
 }
});
test('exit while native modal close history is pending waits and unwinds the reading page exactly once',()=>{
 const {win,heading,content}=fixture('h3');const {page,button,isOpen}=mountRegionFullscreen({heading,content,title:'已关联流水与计算依据'});
 activate(button);win.history.pushState({...win.history.state,financeDialogDepth:1});page.children[0].children[1].fire('click');
 assert.equal(isOpen(),true);win.history.back();assert.equal(isOpen(),false);assert.equal(win.history.state.view,'overview');assert.equal(win.history.state.financeRegionPage,undefined);
});
test('expand in a closed disclosure does not toggle it; table remains keyboard-scrollable when restored',()=>{
 const {parent,heading,content,win}=fixture('summary');parent.open=false;const {page,button}=mountRegionFullscreen({heading,content,title:'区间内各月收支'});
 assert.equal(content.getAttribute('tabindex'),'0');assert.equal(content.getAttribute('aria-labelledby'),'detailInlineTitle');
 let stopped=0;for(const type of ['keydown','keyup'])button.fire(type,{key:'Enter',stopPropagation(){stopped++;}});assert.equal(stopped,2);
 const ev=activate(button);assert.equal(ev.prevented,true);assert.equal(parent.open,false);assert.equal(content.parent,page);
 win.history.back();assert.equal(parent.open,false);assert.equal(content.parent,parent);assert.equal(content.getAttribute('role'),'region');assert.equal(content.getAttribute('aria-labelledby'),'detailInlineTitle');
});
