const repo = 'He1senbergg/LifeLedger';
const api = 'https://api.github.com/repos/' + repo;
const decisionsPath = '人生决策记录.md';
const planPath = '长期规划.md';
const dietRoot = '饮食记录';
const oldMealPlan = dietRoot + '/食堂点餐方案.md';
const mealRecord = /^饮食记录\/(\d{4})\/(\d{1,2})月\/(\d{4}-\d{2}(?:-\d{2})?)\.md$/;
const journal = /^每日复盘\/\d{4}\/\d{1,2}月\/(\d{4}-\d{2}-\d{2})\.md$/;
const journalAttachment = /^每日复盘\/\d{4}\/\d{1,2}月\//;
const annualReview = /^年度复盘\/(\d{4}-\d{2}-\d{2})-([^/]+)\.md$/;
const roots = ['体检','租房','知乎文章','职业生涯总结','财务测算','饮食记录','年度复盘','精选文章','卦记原文'];
const featuredIndex = '精选索引.json';
const hexagramIndex = '卦记索引.json';
const healthIndex = '健康索引.json';
const healthRoot = '体检';
const tokenKey = 'lifeledger-token';
const cachePrefix = 'lifeledger-private-v1-';
const indexKey = '/lifeledger-cache-index-v5';
const files = ['个人背景.md','个人背景索引.md',planPath,'财务状况概览.md','分析与复盘流程.md',decisionsPath];
const shortcuts = {
 medical:{folder:'体检'},
 diet:{folder:dietRoot},
 zhihu:{folder:'知乎文章'},
 plan:{file:planPath},
 background:{file:'个人背景.md'},
 finance:{file:'财务状况概览.md'},
};
const $ = id => document.getElementById(id);
let session, generation = 0;
let currentSearch, monthDialog, monthHistoryOpen, monthBackPending=false, monthSequence=0;
const searchHistoryKey='lifeSearch', monthHistoryKey='lifeMonthPicker';
let imageViewer, imageBackPending=false, imageSequence=0;
const imageHistoryKey='lifeImageViewer';
const previewURLs = new Set();
const previewTypes = {pdf:'application/pdf',png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',avif:'image/avif'};

function element(tag, text, className) {
 const el = document.createElement(tag);
 if (text) el.textContent = text;
 if (className) el.className = className;
 return el;
}
function link(label, href, external = false) {
 const el = element('a', label);
 el.href = href;
 if (external) { el.target = '_blank'; el.rel = 'noopener noreferrer'; }
 return el;
}
function returnLink(label,href) {
 const el=link(label,href);el.classList.add('return-link');return el;
}
function contentLink(path, line, ref = session.ref) {
 return 'https://github.com/' + repo + '/blob/' + ref + '/' +
  path.split('/').map(encodeURIComponent).join('/') + (line ? '#L' + line : '');
}
function internal(view, key = '') {
 return '#' + view + (key ? '/' + encodeURIComponent(key) : '');
}
function status(text) {
 $('content').replaceChildren(element('p', text, 'muted'));
}
async function cacheName(token) {
 const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
 return cachePrefix + Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function openCache(s) {
 try { s.cache = await caches.open(await cacheName(s.token)); } catch {}
}
async function cached(s,key) {
 try { return await s.cache?.match(api + key); } catch { return undefined; }
}
async function remember(s,key,response) {
 try {
  if (!s.abort.signal.aborted) await s.cache?.put(api + key,response);
 } catch {}
}
async function deleteCache(token) {
 if (!token) return;
 try { await caches.delete(await cacheName(token)); } catch {}
}
async function request(s, suffix, priority = 'auto') {
 let response;
 try {
  response = await fetch(api + suffix, {headers:{Authorization:'Bearer ' + s.token, Accept:'application/vnd.github+json'},cache:'no-store',redirect:'error',signal:s.abort.signal,priority});
 } catch (error) {
  if (error.name === 'AbortError') throw error;
  throw Error('无法连接 GitHub，请检查网络后重试。');
 }
 if (response.status === 401) {
  const error = Error('GitHub 令牌无效或已过期。');
  error.status = 401;
  throw error;
 }
 if (response.status === 404) {
  const error = Error('无法读取 LifeLedger，请确认令牌已授权该私有仓库。');
  error.status = 404;
  throw error;
 }
 if (response.status === 403 || response.status === 429) throw Error('GitHub 拒绝读取，请检查 Contents 读取权限或稍后重试。');
 if (!response.ok) throw Error('GitHub 读取失败（' + response.status + '）。');
 return response.json();
}
function read(s, path, priority) {
 if (!s.entries.has(path)) return Promise.reject(Error('当前版本中找不到此文件。'));
 if (!s.documents.has(path)) {
  const pending = (async () => {
   return new TextDecoder().decode(await readBytes(s,path,priority));
  })().catch(error => { s.documents.delete(path); throw error; });
  s.documents.set(path, pending);
 }
 return s.documents.get(path);
}
async function readBytes(s,path,priority) {
 const entry = s.entries.get(path);
 if (!entry) throw Error('当前版本中找不到此文件。');
 const key = '/git/blobs/' + entry.sha;
 const hit = await cached(s,key);
 if (hit) {
  try { return new Uint8Array(await hit.arrayBuffer()); } catch {}
 }
 const blob = await request(s,key,priority);
 if (blob.encoding !== 'base64') throw Error('无法读取此文件。');
 const bytes = Uint8Array.from(atob(blob.content.replace(/\s/g,'')), c=>c.charCodeAt(0));
 if (s.cache) void remember(s,key,new Response(bytes));
 return bytes;
}
function previewType(path) {
 const extension = path.split('.').at(-1).toLowerCase();
 return Object.hasOwn(previewTypes,extension) ? previewTypes[extension] : '';
}
function clearPreviews() {
 closeImageViewer(false);
 for (const url of previewURLs) URL.revokeObjectURL(url);
 previewURLs.clear();
}
function preview(path,label) {
 const s = session, current = generation;
 const type = previewType(path), pdf = type === 'application/pdf';
 const container = element('span','','file-preview');
 container.append(element('span','正在加载预览…','muted'));
 readBytes(s,path).then(bytes=>{
  if (s!==session || current!==generation) return;
  if (pdf && new TextDecoder().decode(bytes.subarray(0,5)) !== '%PDF-') throw Error('文件格式不是 PDF。');
  const url = URL.createObjectURL(new Blob([bytes],{type}));
  previewURLs.add(url);
  const media = element(pdf ? 'iframe' : 'img');
  if (pdf) media.title=label;
  else {
   media.alt=label;
   media.addEventListener('error',()=>container.replaceChildren(element('span','图片无法显示。','muted')));
  }
  media.src=url;
  if (pdf) {
   container.replaceChildren(media);
   const download = link('下载 PDF',url);
   download.download=path.split('/').at(-1);
   container.append(download);
  } else {
   const open=element('button','','image-preview-button');open.type='button';
   open.setAttribute('aria-label','放大图片：'+label);
   open.append(media);open.addEventListener('click',()=>openImageViewer(url,label,open));
   container.replaceChildren(open);
  }
 }).catch(error=>{
  if (s===session && current===generation) container.replaceChildren(element('span','预览失败：'+error.message,'muted'));
 });
 return container;
}
// A viewer reuses the already-authorized original blob and never fetches a new copy.
function clearImageHistoryMarker() {
 if(!history.state?.[imageHistoryKey])return;
 const state={...history.state};delete state[imageHistoryKey];
 try{history.replaceState(state,'');}catch{}
}
function closeImageViewer(returnHistory=true) {
 const viewer=imageViewer;if(!viewer)return;
 imageViewer=undefined;
 viewer.resize?.disconnect();
 if(viewer.dialog.open)viewer.dialog.close();
 viewer.dialog.remove();
 if(location.hash===viewer.hash)window.scrollTo(viewer.scrollX,viewer.scrollY);
 if(viewer.opener.isConnected)viewer.opener.focus({preventScroll:true});
 if(viewer.historyId && history.state?.[imageHistoryKey]===viewer.historyId) {
  if(returnHistory&&location.hash===viewer.hash){imageBackPending=true;history.back();}
  else clearImageHistoryMarker();
 }
}
function openImageViewer(url,label,opener) {
 if(imageViewer||imageBackPending||!previewURLs.has(url))return;
 const dialog=element('dialog','','life-image-viewer');dialog.setAttribute('aria-label','图片查看器：'+label);
 const toolbar=element('div','','image-viewer-toolbar'),caption=element('span',label,'image-viewer-caption');
 const actions=element('div','','image-viewer-actions');
 function control(text,title,action){const b=element('button',text);b.type='button';b.setAttribute('aria-label',title);b.addEventListener('click',action);return b;}
 const viewport=element('div','','image-viewer-viewport');viewport.tabIndex=0;viewport.setAttribute('aria-label','图片区域，可拖动平移和缩放');
 const stage=element('div','','image-viewer-stage'),image=element('img');image.alt=label;image.draggable=false;
 stage.append(image);viewport.append(stage);
 let fit=1,zoom=1,ready=false;
 const scaleLabel=element('span','适应','image-viewer-scale');scaleLabel.setAttribute('aria-live','polite');
 const minus=control('−','缩小',()=>setZoom(zoom/1.5));
 const plus=control('+','放大',()=>setZoom(zoom*1.5));
 const reset=control('适应','适应窗口',()=>setZoom(1));
 const original=control('原图','原始大小',()=>setZoom(1/fit));
 const close=control('×','关闭图片',()=>closeImageViewer());
 actions.append(minus,scaleLabel,plus,reset,original,close);toolbar.append(caption,actions);dialog.append(toolbar,viewport);
 function fitSize(){return Math.min(viewport.clientWidth/image.naturalWidth,viewport.clientHeight/image.naturalHeight,1)||1;}
 function setZoom(next,x=viewport.clientWidth/2,y=viewport.clientHeight/2) {
  if(!ready)return;
  const old=image.getBoundingClientRect(),box=viewport.getBoundingClientRect();
  const u=Math.max(0,Math.min(1,(box.left+x-old.left)/Math.max(old.width,1)));
  const v=Math.max(0,Math.min(1,(box.top+y-old.top)/Math.max(old.height,1)));
  zoom=Math.max(1,Math.min(Math.max(8,1/fit),next));
  image.style.width=Math.max(1,image.naturalWidth*fit*zoom)+'px';image.style.height=Math.max(1,image.naturalHeight*fit*zoom)+'px';
  const now=image.getBoundingClientRect();
  viewport.scrollLeft+=now.left+now.width*u-(box.left+x);
  viewport.scrollTop+=now.top+now.height*v-(box.top+y);
  scaleLabel.textContent=Math.round(fit*zoom*100)+'%';minus.disabled=zoom<=1;plus.disabled=zoom>=Math.max(8,1/fit);
 }
 function resize(){if(!ready)return;fit=fitSize();setZoom(zoom);}
 const viewer={dialog,opener,hash:location.hash,historyId:0,scrollX,scrollY};imageViewer=viewer;
 image.addEventListener('load',()=>{if(imageViewer!==viewer)return;ready=true;fit=fitSize();setZoom(1);},{once:true});
 image.addEventListener('error',()=>{if(imageViewer===viewer)stage.replaceChildren(element('p','图片无法显示。','muted'));},{once:true});
 image.src=url;
 for(const c of [minus,plus,reset,original])c.disabled=!ready;
 document.body.append(dialog);dialog.showModal();close.focus({preventScroll:true});
 if(typeof ResizeObserver==='function'){viewer.resize=new ResizeObserver(resize);viewer.resize.observe(viewport);}
 if(image.complete&&image.naturalWidth){ready=true;fit=fitSize();setZoom(1);}
 const enable=()=>{reset.disabled=original.disabled=false;};if(ready)enable();else image.addEventListener('load',enable,{once:true});
 dialog.addEventListener('cancel',event=>{event.preventDefault();closeImageViewer();});
 viewport.addEventListener('wheel',event=>{if(!event.ctrlKey)return;event.preventDefault();const box=viewport.getBoundingClientRect();setZoom(zoom*Math.exp(-event.deltaY/250),event.clientX-box.left,event.clientY-box.top);},{passive:false});
 viewport.addEventListener('dblclick',event=>{const box=viewport.getBoundingClientRect();setZoom(zoom>1?1:2,event.clientX-box.left,event.clientY-box.top);});
 viewport.addEventListener('keydown',event=>{if(!['+','=','-','0'].includes(event.key))return;event.preventDefault();setZoom(event.key==='0'?1:event.key==='-'?zoom/1.5:zoom*1.5);});
 const pointers=new Map();
 const pair=()=>[...pointers.values()].slice(0,2);
 const center=p=>({x:(p[0].x+p[1].x)/2,y:(p[0].y+p[1].y)/2});
 const distance=p=>Math.hypot(p[0].x-p[1].x,p[0].y-p[1].y);
 viewport.addEventListener('pointerdown',event=>{if(event.pointerType==='mouse'&&event.button!==0)return;pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});viewport.setPointerCapture(event.pointerId);});
 viewport.addEventListener('pointermove',event=>{
  const previous=pointers.get(event.pointerId);if(!previous)return;
  const before=pair();pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
  if(pointers.size===1){viewport.scrollLeft-=event.clientX-previous.x;viewport.scrollTop-=event.clientY-previous.y;}
  else if(before.length===2){const after=pair(),a=center(before),b=center(after),box=viewport.getBoundingClientRect();setZoom(zoom*distance(after)/Math.max(1,distance(before)),a.x-box.left,a.y-box.top);viewport.scrollLeft-=b.x-a.x;viewport.scrollTop-=b.y-a.y;}
 });
 for(const event of ['pointerup','pointercancel','lostpointercapture'])viewport.addEventListener(event,e=>pointers.delete(e.pointerId));
 try{const id=++imageSequence;history.pushState({...history.state,[imageHistoryKey]:id},'');viewer.historyId=id;}catch{}
}
function resolveImage(destination,path) {
 if (destination.startsWith('//')) return '';
 const folders = path.split('/').slice(0,-1);
 const base = 'https://archive.invalid/';
 for (let depth=folders.length; depth>=0; depth--) {
  const directory = folders.slice(0,depth).map(encodeURIComponent).join('/');
  const target = new URL(destination.replace(/^\//,''),base+(directory ? directory+'/' : ''));
  if (target.origin!=='https://archive.invalid') return '';
  const candidate = decodeURIComponent(target.pathname.slice(1));
  if (previewType(candidate).startsWith('image/') && session.entries.has(candidate)) return candidate;
 }
 return '';
}
function sections(text) {
 const lines = text.replace(/\r/g,'').split('\n');
 const result = [];
 let current, fenced = false;
 for (const [index, line] of lines.entries()) {
  if (/^\s*```/.test(line)) fenced = !fenced;
  const title = !fenced && line.match(/^##\s+(.+)/)?.[1];
  if (title) {
   current = { title, line:index + 1, lines:[] };
   result.push(current);
  } else if (current) current.lines.push(line);
 }
 return result.map(({lines,...section}) => ({...section,body:lines.join('\n').trim()}));
}
function recorded(body) {
 return body.match(/(?:实际)?记录(?:日期|时间)\**\s*[：:]\s*\**(\d{4}-\d{2}-\d{2})/)?.[1] || '';
}
function decisionRecords(text) {
 return sections(text).flatMap(part => {
  const match = part.title.match(/^((D-\d+(?:-\d+)*)(?:-S\d+)?)(?![\w-])/);
  return match ? [{...part, id:match[1], group:match[2], date:recorded(part.body), path:decisionsPath}] : [];
 });
}
function journalRecords(text, path, date) {
 return sections(text).filter(part => part.title.includes(date)).map(part => ({
  ...part,date:recorded(part.body) || date, observed:date,path
 }));
}
function relatedDecisionIds(text) {
 return [...new Set([...text.matchAll(/(?:^|[^\w-])(D-\d+(?:-\d+)*(?:-S\d+)?)(?![\w-])/g)].map(match=>match[1]))];
}
function appendReviewDecisions(s,container,text) {
 const ids=relatedDecisionIds(text);if(!ids.length)return;
 const related=panel('相关决策'),current=generation;container.append(related);
 related.append(element('p','正在核对相关决策…','muted'));
 const isCurrent=()=>session===s&&generation===current;
 (s.entries.has(decisionsPath)?read(s,decisionsPath).then(decisionRecords):Promise.resolve([])).then(records=>{
  if(!isCurrent())return;
  related.replaceChildren(element('h2','相关决策'));
  for(const id of ids){const record=records.find(entry=>entry.id===id);related.append(record?item(record.title,internal('decisions',id),record.date):element('p',id+' · 未找到对应决策','muted'));}
 }).catch(error=>{
  if(!isCurrent())return;
  if(error.status===401){disconnect();$('auth-status').textContent=error.message;return;}
  related.replaceChildren(element('h2','相关决策'),element('p','暂无法核对相关决策：'+ids.join('、'),'muted'));
 });
}
async function mapLimit(items, callback, limit = 5) {
 const result = new Array(items.length);
 let index = 0;
 await Promise.all(Array.from({length:Math.min(limit,items.length)}, async () => {
  while (index < items.length) {
   const slot = index++;
   result[slot] = await callback(items[slot]);
  }
 }));
 return result;
}
function appendInline(parent, text, path) {
 const pattern = /(`[^`]+`|\*\*[^*]+\*\*|!\[[^\]]*\]\([^)]+\)|\[[^\]]+\]\([^)]+\))/g;
 let offset = 0;
 for (const match of text.matchAll(pattern)) {
  parent.append(text.slice(offset,match.index));
  const value = match[0];
  if (value.startsWith('`')) parent.append(element('code',value.slice(1,-1)));
  else if (value.startsWith('**')) parent.append(element('strong',value.slice(2,-2)));
  else {
   const [,image,label,destination] = value.match(/^(!?)\[([^\]]*)\]\(([^)]+)\)$/);
   let url;
   try {
    if (image) {
     const attachment = resolveImage(destination,path);
     if (attachment) {
      parent.append(preview(attachment,label || attachment.split('/').at(-1)));
      offset = match.index + value.length;
      continue;
     }
    }
    const base = contentLink(path);
    const target = new URL(destination,base);
    if (target.protocol === 'https:') url = target.href;
   } catch {}
   const name = label || (image ? '查看原图' : destination);
   parent.append(url ? link(name,url,true) : document.createTextNode(name));
  }
  offset = match.index + value.length;
 }
 parent.append(text.slice(offset));
}
function markdown(text, path) {
 const body = element('div');
 const lines = text.replace(/\r/g,'').split('\n');
 const cells = row => row.trim().replace(/^\||\|$/g,'').split('|').map(v => v.trim());
 for (let i = 0; i < lines.length; i++) {
  const line = lines[i].trim();
  if (!line) continue;
  if (/^(?:-(?:[ \t]*-){2,}|\*(?:[ \t]*\*){2,}|_(?:[ \t]*_){2,})$/.test(line)) {
   body.append(element('hr'));
   continue;
  }
  if (line.startsWith('```')) {
   const code = [];
   while (++i < lines.length && !lines[i].trim().startsWith('```')) code.push(lines[i]);
   body.append(element('pre',code.join('\n')));
   continue;
  }
  if (line.startsWith('|') && /^\s*\|?\s*:?-{3}/.test(lines[i+1] || '')) {
   const wrap = element('div','','table-wrap'), table = element('table');
   const row = (input, tag) => {
    const tr = table.insertRow();
    for (const value of cells(input)) { const td = element(tag); appendInline(td,value,path); tr.append(td); }
   };
   row(line,'th');
   i++;
   while (lines[i+1]?.trim().startsWith('|')) row(lines[++i],'td');
   wrap.append(table); body.append(wrap);
   continue;
  }
  const heading = line.match(/^(#{1,6})\s+(.+)/);
  const bullet = line.match(/^(?:[-*]|\d+[.)])\s+(.+)/);
  const el = element(heading ? 'h' + Math.min(6,heading[1].length+2) : line.startsWith('> ') ? 'blockquote' : 'p');
  appendInline(el,heading?.[2] || (bullet ? '• ' + bullet[1] : line.replace(/^> /,'')),path);
  body.append(el);
 }
 return body;
}
function panel(title) {
 const el = element('section','','panel');
 el.append(element('h2',title));
 return el;
}
function item(title, href, meta = '', excerpt = '') {
 const el = element('div','','item');
 el.append(link(title,href));
 if (meta) el.append(element('div',meta,'muted'));
 if (excerpt) el.append(element('p',excerpt));
 return el;
}
function source(title, body, path, line = 0, meta = '') {
 const el = element('article','','source');
 el.append(element('h2',title));
 const header = element('div','','meta');
 if (meta) header.append(element('span',meta,'muted'));
 header.append(link('查看原文',contentLink(path,line),true));
 el.append(header,markdown(body,path));
 return el;
}
function reviewDate(path) { return (path.match(journal) || path.match(annualReview))?.[1] || ''; }
function reviewLabel(path, dailyLabel) {
 const annual = path.match(annualReview);
 return annual ? annual[1] + ' · ' + annual[2] : dailyLabel;
}
function reviewMeta(path) {
 return (annualReview.test(path) ? '年度复盘 · ' : '复盘日期 ') + reviewDate(path);
}
function decisionGroups(records) {
 const groups = new Map();
 for (const entry of records) {
  if (!groups.has(entry.group)) groups.set(entry.group,[]);
  groups.get(entry.group).push(entry);
 }
 return groups;
}
const recentOrder = (a,b) => b.date.localeCompare(a.date) || b.line - a.line;
function firstTitle(text, fallback) { return text.match(/^#\s+(.+)/m)?.[1] || fallback; }
async function home(s) {
 const [decisionText, plan] = await Promise.all([read(s,decisionsPath),read(s,planPath)]);
 const reviews = s.reviews.map(path => {
  const date = reviewDate(path);
  return {title: reviewLabel(path,date + ' · 日复盘'),date,path,line:0};
 });
 const decisions = decisionRecords(decisionText);
 const layout = element('div','','layout'), sidebar = element('div','','stack');
 const recent = panel('最近记录');
 for (const entry of [...decisions,...reviews].sort(recentOrder).slice(0,12)) {
  recent.append(item(entry.title,entry.group ? internal('decisions',entry.id) : internal('reviews',entry.path),
   entry.group ? (entry.date ? '记录于 ' + entry.date : '记录日期未标注') : reviewMeta(entry.path)));
 }
 const follow = panel('待回看');
 const checks = decisions.flatMap(entry => entry.body.split('\n').filter(line =>
  /^\s*[-*]\s+\[ \]/.test(line) && /回看|复盘|验证/.test(line)).map(line => ({entry,label:line.replace(/^\s*[-*]\s+\[ \]\s*/,'')})));
 for (const {entry,label} of checks.slice(-6).reverse()) follow.append(item(label,internal('decisions',entry.group)));
 if (!checks.length) follow.append(element('p','没有标记为待回看的事项。','muted'));
 const current = panel('当前规划');
 const focus = sections(plan).find(part => /当前目标/.test(part.title));
 current.append(item(firstTitle(plan,'长期规划'),internal('file',planPath),'',focus?.body.split('\n').find(line=>line.trim().startsWith('- '))?.replace(/^\s*-\s+/,'') || '查看当前目标与阶段安排'));
 const collections = panel('内容存档');
 appendArchiveRoots(collections,s);
 sidebar.append(follow,current,collections);layout.append(recent,sidebar);
 return layout;
}
function reviewSwitch(view = 'dated') {
 const row = element('div','','review-switch');
 row.setAttribute('role','navigation');
 row.setAttribute('aria-label','复盘查看方式');
 const dated = link('按日期',internal('reviews'));
 const selected = link('精选',internal('reviews','featured'));
 const hexagrams = link('卦记',internal('reviews','hexagrams'));
 const current = view==='featured' ? selected : view==='hexagrams' ? hexagrams : dated;
 current.setAttribute('aria-current','page');
 row.append(dated,selected,hexagrams);
 return row;
}
async function featuredReviews(s) {
 if (!s.entries.has(featuredIndex)) return [];
 let value;
 try { value = JSON.parse(await read(s,featuredIndex)); }
 catch (error) {
  if (!(error instanceof SyntaxError)) throw error;
  throw Error('精选索引格式不正确。');
 }
 if (!Array.isArray(value)) throw Error('精选索引格式不正确。');
 const seen = new Set();
 return value.flatMap(entry => {
  if (!entry || !['path','title','label','date'].every(k => typeof entry[k]==='string' && entry[k].trim())) return [];
  const {path,title,label,date} = entry;
  if (!path.endsWith('.md') || path.startsWith('每日复盘/') || files.includes(path) || !s.entries.has(path) || seen.has(path)) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const day = new Date(date+'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10)!==date) return [];
  seen.add(path);
  return [{path,title:title.trim(),label:label.trim(),date}];
 });
}
async function hexagramReviews(s) {
 if (!s.entries.has(hexagramIndex)) return [];
 let value;
 try { value = JSON.parse(await read(s,hexagramIndex)); }
 catch (error) {
  if (!(error instanceof SyntaxError)) throw error;
  throw Error('卦记索引格式不正确。');
 }
 if (!Array.isArray(value)) throw Error('卦记索引格式不正确。');
 const seen = new Set();
 const string = value => typeof value==='string' ? value.trim() : '';
 return value.flatMap(entry => {
  if (!entry || typeof entry!=='object') return [];
  const {path,title,date,question,hexagram,changed,heading} = entry;
  if (typeof path!=='string' || !path.endsWith('.md') || !s.entries.has(path) || !string(title)) return [];
  if (typeof date!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
  const day = new Date(date+'T00:00:00Z');
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0,10)!==date) return [];
  const id = JSON.stringify([path,string(heading)]);
  if (seen.has(id)) return [];
  seen.add(id);
  return [{id,path,title:string(title),date,question:string(question),hexagram:string(hexagram),changed:string(changed),heading:string(heading)}];
 }).sort((a,b)=>b.date.localeCompare(a.date));
}
function hexagramMeta(entry) {
 return [entry.date,entry.hexagram && '本卦：'+entry.hexagram,entry.changed && '变卦：'+entry.changed].filter(Boolean).join(' · ');
}
function exactHeadingSection(text, heading) {
 if (!heading) return;
 const lines = text.replace(/\r/g,'').split('\n'), headings=[];
 let fence;
 for (const [index,line] of lines.entries()) {
  const marker = line.match(/^ {0,3}(\x60{3,}|~{3,})(.*)$/);
  if (marker) {
   const [,run,rest] = marker;
   if (fence && run[0]===fence[0] && run.length>=fence.length && !rest.trim()) fence=undefined;
   else if (!fence) fence=run;
   continue;
  }
  const match = !fence && line.match(/^ {0,3}(#{1,6})[ \t]+(.+)$/);
  if (match) headings.push({index,level:match[1].length,title:match[2].trim().replace(/[ \t]+#+$/,'')});
 }
 const matches = headings.filter(h=>h.title===heading);
 if (matches.length!==1) return;
 const selected = matches[0];
 const next = headings.find(h=>h.index>selected.index && h.level<=selected.level);
 return {line:selected.index+1,body:lines.slice(selected.index+1,next?.index).join('\n').trim()};
}
// Keep the review navigation and heading mounted while only the list loads.
const reviewListTitles = {'':'按日期回看',featured:'精选复盘',hexagrams:'卦记'};
const reviewStateKey='lifeledger-review-ui-v1';
function validateReviewState(value){
 const tab=Object.hasOwn(reviewListTitles,value?.tab)?value.tab:'';
 const month=/^\d{4}-(0[1-9]|1[0-2])$/.test(value?.month||'')?value.month:'';
 const scroll=Object.fromEntries(Object.keys(reviewListTitles).map(key=>[key,Number.isFinite(value?.scroll?.[key])?Math.max(0,value.scroll[key]):0]));
 return {tab,month,scroll};
}
let reviewState=validateReviewState(),reviewListKey=null,reviewSaveTimer;
try{reviewState=validateReviewState(JSON.parse(sessionStorage.getItem(reviewStateKey)));}catch{}
function saveReviewState(){clearTimeout(reviewSaveTimer);try{sessionStorage.setItem(reviewStateKey,JSON.stringify(reviewState));}catch{}}
function saveReviewPosition(defer=false){if(reviewListKey!==null&&location.hash===internal('reviews',reviewListKey)){reviewState.scroll[reviewListKey]=scrollY;if(defer){clearTimeout(reviewSaveTimer);reviewSaveTimer=setTimeout(saveReviewState,120);}else saveReviewState();}}
function rememberReviewList(key,current,s){
 reviewState.tab=key;saveReviewState();
 requestAnimationFrame(()=>{if(current!==generation||session!==s)return;window.scrollTo(0,reviewState.scroll[key]);reviewListKey=key;});
}

function reviewListShell(key) {
 let result = $('content').querySelector(':scope > .review-list-panel');
 if (!result) {
  result = panel(reviewListTitles[key]);
  result.classList.add('review-list-panel');
  result.prepend(reviewSwitch());
  result.append(element('div','','review-list-body'));
  $('content').replaceChildren(result);
 }
 const target = internal('reviews',key);
 for (const tab of result.querySelectorAll('.review-switch a')) {
  if (tab.getAttribute('href')===target) tab.setAttribute('aria-current','page');
  else tab.removeAttribute('aria-current');
 }
 result.querySelector('h2').textContent=reviewListTitles[key];
 return result.querySelector('.review-list-body');
}
function closeMonthPicker(returnHistory=true) {
 const picker=monthDialog;if(!picker)return;
 monthDialog=undefined;
 if(picker.dialog.open)picker.dialog.close();
 picker.trigger.setAttribute('aria-expanded','false');
 if(picker.trigger.isConnected)picker.trigger.focus({preventScroll:true});
 if(returnHistory && picker.id && location.hash===picker.hash && history.state?.[monthHistoryKey]===picker.id){
  monthBackPending=true;history.back();
 }
}
function monthPicker(months, onChange, initial=months[0]||'') {
 const wrap = element('div','','review-month-picker');
 const trigger = element('button','','review-month-trigger');
 trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');
 trigger.setAttribute('aria-expanded','false');
 trigger.setAttribute('aria-controls','review-month-dialog');
 const value = element('span',initial || '暂无月份');
 const arrow = element('span','','review-month-arrow');arrow.setAttribute('aria-hidden','true');
 trigger.append(value,arrow);wrap.append(trigger);
 trigger.disabled=!months.length;
 let selected=initial;
 const updateTrigger=()=>{value.textContent=selected || '暂无月份';trigger.setAttribute('aria-label','选择月份：'+value.textContent);};
 updateTrigger();
 const dialog = element('dialog','','life-picker');dialog.id='review-month-dialog';
 dialog.setAttribute('aria-labelledby','review-month-title');
 wrap.append(dialog);
 const button = (text,cls,action)=>{
  const b=element('button',text,cls);b.type='button';b.addEventListener('click',action);return b;
 };
 const close=()=>closeMonthPicker();
 function open(historyId=0) {
  if(dialog.open || trigger.disabled || monthBackPending || monthDialog)return;
  const head=element('div','','lp-head'),heading=element('div');
  const title=element('h2','选择月份');title.id='review-month-title';
  heading.append(title,element('p','当前：'+selected,'lp-subtitle'));
  const x=button('×','lp-close',close);x.setAttribute('aria-label','取消选择');head.append(heading,x);
  const list=element('div','','lp-options');
  for(const month of months){
   const current=month===selected;
   const option=button('','lp-option',()=>{
    const changed=selected!==month;
    selected=month;updateTrigger();close();
    if(changed)onChange(selected);
   });
   option.setAttribute('aria-pressed',String(current));
   const check=element('span',current?'✓':'','lp-check');check.setAttribute('aria-hidden','true');
   option.append(element('span',month),check);list.append(option);
  }
  const footer=element('div','','lp-footer');footer.append(button('取消','lp-cancel',close));
  dialog.replaceChildren(head,list,footer);dialog.showModal();
  const picker={dialog,trigger,hash:location.hash,id:historyId};monthDialog=picker;
  if(!historyId){
   try{const id=++monthSequence;history.pushState({...history.state,[monthHistoryKey]:id},'');picker.id=id;}catch{}
  }
  trigger.setAttribute('aria-expanded','true');
  const initial=list.querySelector('[aria-pressed="true"]')||list.firstElementChild||x;
  initial.focus({preventScroll:true});initial.scrollIntoView({block:'nearest'});
 }
 trigger.addEventListener('click',()=>open());
 trigger.addEventListener('keydown',event=>{
  if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();open();}
 });
 dialog.addEventListener('keydown',event=>{
  if(!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
  const options=[...dialog.querySelectorAll('.lp-option')];
  if(!options.length)return;
  const current=options.indexOf(document.activeElement);
  const index=event.key==='Home'?0:event.key==='End'?options.length-1:
   event.key==='ArrowDown'?Math.min(options.length-1,current+1):Math.max(0,current-1);
  event.preventDefault();options[index].focus({preventScroll:true});options[index].scrollIntoView({block:'nearest'});
 },true);
 dialog.addEventListener('click',event=>{
  if(event.target===dialog){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)close();}
 });
 dialog.addEventListener('cancel',event=>{event.preventDefault();close();});
 monthHistoryOpen=id=>{if(trigger.isConnected)open(id);};
 return wrap;
}
async function renderReviewList(s,key,current) {
 const body=reviewListShell(key);reviewState.tab=key;saveReviewState();
 const isCurrent=()=>current===generation&&session===s&&body.isConnected;
 if(!key){
  const months=[...new Set(s.reviews.map(path=>reviewDate(path).slice(0,7)))];
  const list=element('div');
  const update=month=>{
   list.replaceChildren(...s.reviews.filter(path=>reviewDate(path).startsWith(month))
    .map(path=>item(reviewLabel(path,reviewDate(path)),internal('reviews',path))));
   if(!s.reviews.length)list.append(element('p','暂无复盘。','muted'));
  };
  const selected=months.includes(reviewState.month)?reviewState.month:months[0]||'';
  if(selected!==reviewState.month){reviewState.month=selected;reviewState.scroll['']=0;}
  update(selected);body.replaceChildren(monthPicker(months,month=>{reviewState.month=month;reviewState.scroll['']=0;saveReviewState();update(month);window.scrollTo(0,0);},selected),list);
  rememberReviewList(key,current,s);
  const marker=history.state?.[monthHistoryKey];
  if(marker&&!monthBackPending)monthHistoryOpen?.(marker);
  return;
 }
 const hexagrams=key==='hexagrams';
 body.replaceChildren(element('p','正在读取'+(hexagrams?'卦记':'精选')+'…','muted'));
 try {
  const entries=hexagrams?await hexagramReviews(s):await featuredReviews(s);
  if(!isCurrent())return;
  const rows=entries.map(entry=>hexagrams?
   item(entry.title,internal('reviews','hexagrams:'+entry.id),hexagramMeta(entry),entry.question&&entry.question!==entry.title?'所问：'+entry.question:''):
   item(entry.title,internal('reviews','featured:'+entry.path),entry.date+' · '+entry.label));
  body.replaceChildren(...(rows.length?rows:[element('p',hexagrams?'暂无卦记。':'暂无精选。','muted')]));
  rememberReviewList(key,current,s);
 } catch(error) {
  if(!isCurrent())return;
  if(error.status===401)throw error;
  body.replaceChildren(element('p','无法读取'+(hexagrams?'卦记':'精选')+'：'+error.message,'muted'));
  reviewState.tab=key;saveReviewState();
 }
}
async function reviews(s, key) {
 if (key.startsWith('hexagrams:')) {
  const entry = (await hexagramReviews(s)).find(x=>x.id===key.slice('hexagrams:'.length));
  if (!entry) throw Error('找不到这条卦记。');
  const text = await read(s,entry.path);
  const part = exactHeadingSection(text,entry.heading);
  const article = source(part ? entry.heading : firstTitle(text,entry.title),part?.body ?? text,entry.path,part?.line ?? 0,hexagramMeta(entry));
  article.prepend(returnLink('返回卦记',internal('reviews','hexagrams')));
  appendReviewDecisions(s,article,part?.body??text);
  return article;
 }
 if (key.startsWith('featured:')) {
  const selected = (await featuredReviews(s)).find(entry=>entry.path===key.slice('featured:'.length));
  if (!selected) throw Error('这篇文章不在精选中。');
  const text = await read(s,selected.path);
  const article = source(firstTitle(text,selected.title),text,selected.path,0,selected.date+' · '+selected.label);
  article.prepend(returnLink('返回精选',internal('reviews','featured')));
  appendReviewDecisions(s,article,text);
  return article;
 }
 if (key) {
  if (!reviewDate(key)) throw Error('复盘路径无效。');
  const text = await read(s,key);
  const stack = element('section');
  const date = reviewDate(key);
  stack.append(returnLink('返回复盘列表',internal('reviews')),element('h1',date));
  stack.append(source(firstTitle(text,date),text,key,0,reviewMeta(key)));
  appendReviewDecisions(s,stack,text);
  return stack;
 }
 throw Error('复盘路径无效。');
}
async function decisions(s,key) {
 const records = decisionRecords(await read(s,decisionsPath));
 const groups = decisionGroups(records);
 const result = element('section');
 if (key) {
  const parent = key.replace(/-S\d+$/,'');
  const group = groups.get(parent);
  if (!group) throw Error('找不到该决策。');
  result.append(returnLink('返回决策列表',internal('decisions')));
  if (key!==parent) {
   const entry = group.find(record=>record.id===key);
   if (!entry) throw Error('找不到该细分决策。');
   result.append(item('查看大决策',internal('decisions',parent)));
   result.append(source(entry.title,entry.body,entry.path,entry.line,entry.date ? '记录于 ' + entry.date : '记录日期未标注'));
   return result;
  }
  const first = group[0];
  result.append(element('h1',first.title,'section-title'));
  for (const [index, entry] of group.entries()) {
   result.append(source(index ? entry.title : '原始记录',entry.body,entry.path,entry.line,entry.date ? '记录于 ' + entry.date : '记录日期未标注'));
  }
  const references = [...new Set(group.flatMap(entry=>entry.body.match(/R-\d{8}/g) || []))];
  const reviewPaths = s.reviews.filter(path=>references.includes('R-' + reviewDate(path).replaceAll('-','')));
  if (reviewPaths.length) {
   const related = panel('相关复盘');
   for (const path of reviewPaths) related.append(item(reviewDate(path),internal('reviews',path)));
   result.append(related);
  }
 } else {
  const list = panel('按决策查看');
  for (const [id, entries] of groups) {
   const [first,...children] = entries;
   const href = internal('decisions',id);
   if (!children.length) {
    list.append(item(first.title,href));
    continue;
   }
   const card = element('details','','decision-card');
   const summary = element('summary');
   summary.append(link(first.title,href),element('span',children.length+' 条细分决策','muted'));
   card.append(summary);
   const childrenList = element('ul');
   for (const entry of children) {
    const child = element('li');
    child.append(link(entry.title,internal('decisions',entry.id)));
    childrenList.append(child);
   }
   card.append(childrenList);
   list.append(card);
  }
  if (!groups.size) list.append(element('p','暂无决策。','muted'));
  result.append(list);
 }
 return result;
}
function archivePaths(s,folder) {
 return [...s.entries.keys()].filter(path=>path.startsWith(folder+'/') &&
  !path.split('/').slice(0,-1).some(part=>/^(img|images|图片)$/i.test(part)));
}
function archiveTitle(name) {
 return name.replace(/\.md$/i,'').replace(/^\d{1,3}(?:[_ .、-]+)(?=\S)/,'');
}
// The archive index already lists private daily files; navigation does not fetch
// their bodies until the user actually opens one.
function mealEntry(path) {
 const m=path.match(mealRecord);if(!m)return null;
 const [,folderYear,folderMonth,date]=m;
 const [year,month,day]=date.split('-');
 if(year!==folderYear||Number(month)!==Number(folderMonth)||Number(month)<1||Number(month)>12)return null;
 const monthly=day===undefined,check=monthly?date+'-01':date;
 if(!Number.isFinite(Date.parse(check))||new Date(check).toISOString().slice(0,10)!==check)return null;
 return {date,path,type:monthly?'monthly':'daily',sortKey:monthly?date+'-32':date,
  ...(monthly?{label:date+' · 月度复盘'}:{})};
}
function dietDays(paths) {
 const result=new Map();
 for(const path of paths){
  const entry=mealEntry(path);if(!entry)continue;
  const [year,month]=entry.date.split('-');
  const canonical=dietRoot+'/'+year+'/'+Number(month)+'月/'+entry.date+'.md';
  if(!result.has(entry.date)||path===canonical)result.set(entry.date,entry);
 }
 return [...result.values()].sort((a,b)=>b.sortKey.localeCompare(a.sortKey));
}
// Reorder only diet hits in the slots they already occupy, preserving search
// ranking and relative order for all other archives and decision entries.
function orderDietSearchRows(rows) {
 const dated=row=>{
  try{return row[1].startsWith('#file/')?mealEntry(decodeURIComponent(row[1].slice(6))):null;}
  catch{return null;}
 };
 const slots=rows.map(dated),ordered=rows.filter((_,i)=>slots[i]).sort((a,b)=>dated(b).sortKey.localeCompare(dated(a).sortKey));
 let i=0;return rows.map((row,index)=>slots[index]?ordered[i++]:row);
}
function dietLevel(days,key='') {
 if(!key||key==='latest')return {mode:'latest',rows:days.slice(0,10)};
 if(key==='dates')return {mode:'dates',rows:[...new Set(days.map(x=>x.date.slice(0,4)))].map(year=>({label:year+'年',key:'dates:'+year}))};
 if(/^dates:\d{4}$/.test(key)){
  const year=key.slice(6);
  return {mode:'dates',parent:'dates',title:year+'年',rows:[...new Set(days.filter(x=>x.date.startsWith(year+'-')).map(x=>x.date.slice(0,7)))].map(month=>({label:Number(month.slice(5))+'月',key:'dates:'+month}))};
 }
 if(/^dates:\d{4}-(0[1-9]|1[0-2])$/.test(key)){
  const month=key.slice(6);
  return {mode:'dates',parent:'dates:'+month.slice(0,4),title:month.slice(0,4)+'年'+Number(month.slice(5))+'月',rows:days.filter(x=>x.date.slice(0,7)===month)};
 }
 throw Error('饮食日期路径无效。');
}
function dietRecords(s,key='') {
 const days=dietDays(archivePaths(s,dietRoot));
 const level=dietLevel(days,key),result=panel(level.title||'饮食记录');
 const row=element('div','','review-switch');
 row.setAttribute('role','navigation');row.setAttribute('aria-label','饮食查看方式');
 for(const [mode,label,target] of [['latest','最新',''],['dates','按日期','dates']]){
  const button=link(label,internal('diet',target));
  if(level.mode===mode)button.setAttribute('aria-current','page');
  row.append(button);
 }
 result.append(row);
 if(level.parent)result.append(returnLink('返回上一级',internal('diet',level.parent)));
 for(const entry of level.rows){
  const href=entry.key?internal('diet',entry.key):level.mode==='dates'?internal('diet','record:'+entry.date):internal('file',entry.path);
  result.append(item(entry.label||entry.date,href));
 }
 if(!level.rows.length)result.append(element('p','暂无饮食记录。','muted'));
 if(level.mode==='latest'&&s.entries.has(oldMealPlan)){
  const history=panel('历史方案');
  history.append(item('华为食堂点餐方案（已过期）',internal('file',oldMealPlan)));
  const layout=element('div','','stack');layout.append(result,history);return layout;
 }
 return result;
}
async function dietView(s,key){
 if(key.startsWith('record:')){
  const entry=dietDays(archivePaths(s,dietRoot)).find(row=>row.date===key.slice(7));
  if(!entry)throw Error('找不到该饮食记录。');
  return archiveDocument(s,entry.path,internal('diet','dates:'+entry.date.slice(0,7)));
 }
 return dietRecords(s,key);
}
function healthSwitch(view) {
 const row = element('div','','review-switch');
 row.setAttribute('role','navigation');
 row.setAttribute('aria-label','健康查看方式');
 for (const [key,label] of [['visits','就医'],['exams','体检']]) {
  const button = link(label,internal('medical',key));
  if (view===key) button.setAttribute('aria-current','page');
  row.append(button);
 }
 return row;
}
function healthDate(path) {
 return path.split('/').at(-1).match(/^\d{4}-\d{2}(?:-\d{2})?(?=[-_.\s]|$)/)?.[0] || '';
}
function parseHealthCategories(text,paths) {
 const value=JSON.parse(text),map=new Map();
 if(!Array.isArray(value))throw Error('健康索引格式不正确。');
 for(const e of value){
  if(!e||typeof e.path!=='string'||!e.path.startsWith(healthRoot+'/')||
     !paths.has(e.path)||!['就医','体检','公共'].includes(e.category)||map.has(e.path))
   throw Error('健康索引包含无效或重复的分类。');
  map.set(e.path,e.category);
 }
 return map;
}
async function healthCategories(s) {
 const entry=s.entries.get(healthIndex);
 if(!entry)return {map:new Map(),error:'当前版本没有健康分类索引。'};
 if(s.healthVerified?.sha===entry.sha)return {map:s.healthVerified.map};
 const key='/git/blobs/'+entry.sha;
 try {
  const hit=await cached(s,key);
  let map;
  if(hit){
   try{map=parseHealthCategories(await hit.text(),s.entries);}catch{}
  }
  if(!map){
   const blob=await request(s,key);
   if(blob.encoding!=='base64')throw Error('无法读取健康分类索引。');
   const bytes=Uint8Array.from(atob(blob.content.replace(/\s/g,'')),c=>c.charCodeAt(0));
   map=parseHealthCategories(new TextDecoder().decode(bytes),s.entries);
   if(s.cache)void remember(s,key,new Response(bytes));
  }
  s.healthVerified={sha:entry.sha,map};
  return {map};
 }catch(error){
  if(error.status===401)throw error;
  return {map:new Map(),error:'健康分类索引读取失败：'+error.message};
 }
}
async function healthRecords(s,key='visits') {
 const view=key==='exams'?'exams':'visits',result=panel('健康');
 result.prepend(healthSwitch(view));
 const {map:categories,error}=await healthCategories(s);
 const category=view==='exams'?'体检':'就医',paths=archivePaths(s,healthRoot);
 const entries=paths.map(path=>({path,date:healthDate(path),category:categories.get(path)}))
  .sort((a,b)=>Number(b.category!=='公共')-Number(a.category!=='公共') ||
   b.date.localeCompare(a.date)||Number(b.path.endsWith('.md'))-Number(a.path.endsWith('.md'))||
   a.path.localeCompare(b.path,'zh-CN',{numeric:true}));
 const confirmed=entries.filter(entry=>entry.category===category||entry.category==='公共'),unknown=entries.filter(entry=>!entry.category);
 if(error){
  const warning=element('div','','health-warning');
  warning.setAttribute('role','status');
  warning.append(element('p',error+' 分类暂未确认，不会按文件名猜测。','muted'));
  const retry=element('button','重试分类');retry.type='button';
  retry.addEventListener('click',()=>s.entries.has(healthIndex)?render():connect(s.token,true));
  warning.append(retry);result.append(warning);
 }
 function append(entry){
  const {path,category:kind}=entry,name=path.split('/').at(-1);
  const href=path.endsWith('.md')||previewType(path)?internal('file',path):contentLink(path);
  const meta=kind==='公共'?'档案说明':!kind?'分类未确认':path.split('/').includes('原始报告')?'原始报告':'';
  result.append(item(archiveTitle(name),href,meta));
 }
 for(const entry of confirmed)append(entry);
 if(!error&&!unknown.length&&!confirmed.some(entry=>entry.category===category))result.append(element('p','暂无记录。','muted'));
 if(unknown.length){
  result.append(element('h3','分类未确认', 'section-title'));
  for(const entry of unknown)append(entry);
 }
 return result;
}

function appendArchiveRoots(result,s) {
 for (const root of roots) {
  const count = archivePaths(s,root).length;
  if (count) result.append(item(root===healthRoot ? '健康' : root,root===healthRoot ? internal('medical') : internal('archive',root),count + ' 个文件'));
 }
}
function archive(s,key) {
 const parts = key.split('/');
 const result = panel(key ? archiveTitle(parts.at(-1)) : '个人档案');
 if (key) {
  if (key===dietRoot) return dietRecords(s);
  const paths = archivePaths(s,key);
  if (!roots.includes(parts[0]) || !paths.length) throw Error('找不到该档案分类。');
  const parentLink = returnLink('返回上一级',internal('archive',parts.slice(0,-1).join('/')));
  parentLink.classList.add('archive-parent-link');
  result.append(parentLink);
  const entries = new Map();
  for (const path of paths) {
   const [name,child] = path.slice(key.length+1).split('/');
   if (!entries.has(name)) entries.set(name,{path,folder:Boolean(child)});
  }
  const names = [...entries.keys()].sort((a,b)=>parts[0]===healthRoot ? healthDate(b).localeCompare(healthDate(a)) || a.localeCompare(b,'zh-CN',{numeric:true}) : a.localeCompare(b,'zh-CN',{numeric:true}));
  for (const name of names) {
   const {path,folder} = entries.get(name);
   const title = archiveTitle(name);
   if (folder) result.append(item(title,internal('archive',key+'/'+name),'文件夹'));
   else if (path.endsWith('.md') || previewType(path)) result.append(item(title,internal('file',path)));
   else result.append(item(title,contentLink(path),'在 GitHub 查看'));
  }
 } else {
  for (const path of files.filter(path=>path!==decisionsPath && s.entries.has(path))) result.append(item(path.slice(0,-3),internal('file',path)));
  appendArchiveRoots(result,s);
 }
 return result;
}
const searchPageSize=80;
function searchTerms(query){return query.toLocaleLowerCase().split(/\s+/).filter(Boolean);}
function searchMatches(text,terms){const normalized=text.toLocaleLowerCase();return terms.every(term=>normalized.includes(term));}
function searchPathHit(path,terms){
 if(!searchMatches(path,terms))return [];
 const date=reviewDate(path),meal=mealEntry(path),title=date?reviewLabel(path,date+' · 日复盘'):meal?.label||archiveTitle(path.split('/').at(-1));
 return [[title,internal(path===decisionsPath?'decisions':date?'reviews':'file',path===decisionsPath?'':path),date||path,'']];
}
function searchDocumentHits(path,text,terms){
 const matched=value=>searchMatches(value,terms);
 if(path===decisionsPath){
  const entries=decisionRecords(text).filter(entry=>matched(entry.title+'\n'+entry.body)).map(entry=>[entry.title,internal('decisions',entry.id),entry.date,entry.body]);
  if(entries.length)return entries;
 }
 if(journal.test(path)){
  const date=reviewDate(path),entry=journalRecords(text,path,date).find(part=>matched(part.title+'\n'+part.body));
  if(entry)return [[entry.title,internal('reviews',path),entry.date,entry.body]];
 }
 // Conventional daily # title and arbitrary ## sections are valid daily entries.
 // Whole-file fallback also finds date/path terms and keywords spanning sections.
 const meal=mealEntry(path);
 return matched(path+'\n'+text)?[[meal?.label||firstTitle(text,path),internal(path===decisionsPath?'decisions':reviewDate(path)?'reviews':'file',path===decisionsPath?'':path),reviewDate(path)||path,text]]:[];
}
async function searchFiles(paths,readPath,onResult,isCurrent,limit=5){
 let cursor=0;
 await Promise.all(Array.from({length:Math.min(limit,paths.length)},async()=>{
  while(isCurrent()&&cursor<paths.length){
   const path=paths[cursor++];
   let value,error;try{value=await readPath(path);}catch(failure){error=failure;}
   if(isCurrent())onResult(path,value,error||null);
  }
 }));
}
function saveSearchPosition(){
 if(!currentSearch||location.hash!==currentSearch.hash)return;
 const {page,hash}=currentSearch;
 try{history.replaceState({...history.state,[searchHistoryKey]:{hash,page,scroll:Math.max(0,scrollY)}},'');}catch{}
}
async function search(s,query,current){
 const result=panel('搜索结果'),terms=searchTerms(query),paths=[...s.entries.keys()].filter(path=>path.endsWith('.md'));
 const searchable=paths.filter(path=>(s.entries.get(path).size||0)<600000),skipped=paths.length-searchable.length;
 s.searchCache??=new Map();
 let cachedSearch=s.searchCache.get(query);
 if(!cachedSearch){
  cachedSearch={hits:new Map(paths.map(path=>[path,searchPathHit(path,terms)]).filter(([,rows])=>rows.length)),processed:new Set(),failed:new Set()};
  s.searchCache.set(query,cachedSearch);
  if(s.searchCache.size>6)s.searchCache.delete(s.searchCache.keys().next().value);
 }
 const {hits,processed}=cachedSearch;
 const summary=element('p','','muted'),list=element('div','','search-result-list'),pager=element('div','','search-pagination');
 const previous=element('button','上一页'),indicator=element('span','','muted'),next=element('button','下一页');
 previous.type=next.type='button';pager.append(previous,indicator,next);result.append(summary,list,pager);
 const hash=location.hash,stored=history.state?.[searchHistoryKey];
 const restore=stored?.hash===hash?stored:{};
 const state={hash,page:Number.isInteger(restore.page)&&restore.page>=0?restore.page:0,restoring:Boolean(restore.scroll||restore.page)};
 currentSearch=state;
 $('content').replaceChildren(result);
 if(!state.restoring)window.scrollTo(0,0);
 const isCurrent=()=>current===generation&&session===s&&result.isConnected;
 let denied=false,queued=false,entries=[],renderedRows=[],emptyShown=false;
 const uniqueHits=()=>{const found=new Map();for(const entry of hits.values())for(const row of entry)if(!found.has(row[1]))found.set(row[1],row);return orderDietSearchRows([...found.values()]);};
 function update(){
  queued=false;if(!isCurrent())return;
  entries=uniqueHits();const last=Math.max(0,Math.ceil(entries.length/searchPageSize)-1);
  const pending=processed.size<searchable.length;
  if(!pending)state.page=Math.min(state.page,last);
  summary.textContent=(pending?'正在检索正文 '+processed.size+'/'+searchable.length+' · ':'')+'找到 '+entries.length+' 条记录'+(cachedSearch.failed.size?' · '+cachedSearch.failed.size+' 篇正文读取失败':'')+(skipped?' · '+skipped+' 篇大文件仅搜索文件名':'');
  const visible=entries.slice(state.page*searchPageSize,(state.page+1)*searchPageSize),empty=!entries.length&&!pending;
  if(visible.length!==renderedRows.length||visible.some((row,index)=>row!==renderedRows[index])||empty!==emptyShown){
   list.replaceChildren(...visible.map(([title,href,meta,body])=>{
    const preview=body.split('\n').find(line=>terms.some(term=>line.toLocaleLowerCase().includes(term)))||'';return item(title,href,meta,preview.trim().slice(0,180));
   }));
   if(empty)list.append(element('p','没有找到匹配记录。','muted'));renderedRows=visible;emptyShown=empty;
  }
  pager.hidden=entries.length<=searchPageSize;previous.disabled=state.page===0;next.disabled=state.page>=last;indicator.textContent=(state.page+1)+' / '+(last+1)+' 页';
  if(state.restoring&&!pending){
   requestAnimationFrame(()=>{if(!isCurrent()||!state.restoring)return;window.scrollTo(0,Math.max(0,Number(restore.scroll)||0));state.restoring=false;saveSearchPosition();});
  }
 }
 function schedule(){if(!queued){queued=true;requestAnimationFrame(update);}}
 function changePage(page){state.restoring=false;state.page=page;update();window.scrollTo(0,0);saveSearchPosition();}
 previous.addEventListener('click',()=>{if(state.page>0)changePage(state.page-1);});
 next.addEventListener('click',()=>{changePage(state.page+1);});
 update();
 const remaining=searchable.filter(path=>!processed.has(path));
 remaining.sort((a,b)=>Number(s.documents.has(b))-Number(s.documents.has(a))||Number(hits.has(b))-Number(hits.has(a)));
 await searchFiles(remaining,path=>read(s,path),(path,value,error)=>{
  processed.add(path);
  if(error){if(error.status===401){denied=true;disconnect();$('auth-status').textContent=error.message;return;}cachedSearch.failed.add(path);}
  else {const rows=searchDocumentHits(path,value,terms);if(rows.length)hits.set(path,rows);else hits.delete(path);}
  schedule();
 },()=>!denied&&isCurrent());
 if(isCurrent())update();
}

async function render(keepContent = false) {
 const s = session;
 if (!s?.entries) return;
 saveReviewPosition();reviewListKey=null;
 if(currentSearch&&!currentSearch.restoring)saveSearchPosition();currentSearch=undefined;
 closeMonthPicker(monthDialog?.hash===location.hash);monthHistoryOpen=undefined;
 closeImageViewer(imageViewer?.hash===location.hash);
 const current = ++generation;
 const previousPreviews = keepContent ? [...previewURLs] : [];
 if (!keepContent) clearPreviews();
 try {
  const [view,keyEncoded] = (location.hash.slice(1) || 'home').split('/');
  const key = decodeURIComponent(keyEncoded || '');
  const query=view==='search'?key:'';
  $('query').value=query;
  const shortcut = Object.hasOwn(shortcuts,view) ? shortcuts[view] : undefined;
  const relatedShortcut = ['archive','file'].includes(view) && Object.entries(shortcuts).find(([,target])=>
   target.file===key || (target.folder && (key===target.folder || key.startsWith(target.folder+'/'))));
  const activeView = relatedShortcut ? relatedShortcut[0] : view==='file' ? 'archive' : view;
  updateNavigation(activeView,query);
  if(query){await search(s,query,current);if(current===generation&&session===s)for(const url of previousPreviews){URL.revokeObjectURL(url);previewURLs.delete(url);}return;}
  if (!query && view==='reviews' && Object.hasOwn(reviewListTitles,key)) {
   await renderReviewList(s,key,current);
   if(current===generation&&session===s)for(const url of previousPreviews){URL.revokeObjectURL(url);previewURLs.delete(url);}
   return;
  }
  if(!keepContent)status(query?'正在搜索私有档案…':'正在读取档案…');
  const result = view==='reviews' ? await reviews(s,key) :
   view==='decisions' ? await decisions(s,key) :
   view==='medical' || (view==='archive' && key===healthRoot) ? await healthRecords(s,key) :
   view==='diet' ? await dietView(s,key) :
   shortcut?.folder ? archive(s,shortcut.folder) :
   shortcut?.file ? await archiveDocument(s,shortcut.file) :
   view==='archive' ? archive(s,key) :
   view==='file' ? await archiveDocument(s,key) : await home(s);
  if (current===generation && session===s) {
   $('content').replaceChildren(result);
   for (const url of previousPreviews) {
    URL.revokeObjectURL(url);
    previewURLs.delete(url);
   }
  }
 } catch (error) {
  if (current===generation && session===s) {
   if (error.status===401) {
    disconnect();
    $('auth-status').textContent=error.message;
   } else if (!keepContent) status(error.message);
  }
 }
}
async function archiveDocument(s,path,dietBack=internal('diet')) {
 const parts = path.split('/');
 const isDiet = parts[0]===dietRoot;
 const isHealth=parts[0]===healthRoot;
 const healthCategory=isHealth ? (await healthCategories(s)).map.get(path) : '';
 const back = isHealth ? returnLink('返回健康',internal('medical',healthCategory==='体检'?'exams':healthCategory==='就医'?'visits':'')) : isDiet ? returnLink('返回饮食记录',dietBack) :
  returnLink('返回档案',internal('archive',parts.slice(0,-1).join('/')));
 if (previewType(path)) {
  if (!s.entries.has(path)) throw Error('当前版本中找不到此文件。');
  const article = panel(archiveTitle(parts.at(-1)));
  article.prepend(back);
  article.append(preview(path,parts.at(-1)));
  return article;
 }
 const text = await read(s,path);
 const article = source(firstTitle(text,archiveTitle(parts.at(-1))),text,path);
 article.prepend(back);
 return article;
}
function savedToken() {
 try { return sessionStorage.getItem(tokenKey) || localStorage.getItem(tokenKey) || ''; }
 catch { return ''; }
}
function persistentToken() {
 try { return localStorage.getItem(tokenKey) || ''; } catch { return ''; }
}
function forgetToken() {
 for (const name of ['sessionStorage','localStorage']) {
  try { window[name].removeItem(tokenKey); } catch {}
 }
}
function saveToken(token) {
 forgetToken();
 try {
  const storage = $('remember').checked ? localStorage : sessionStorage;
  storage.setItem(tokenKey,token);
 }
 catch { return false; }
 return true;
}
function disconnect() {
 reviewListKey=null;clearTimeout(reviewSaveTimer);reviewState=validateReviewState();try{sessionStorage.removeItem(reviewStateKey);}catch{}
 const persistent = persistentToken();
 void deleteCache(session?.token);
 if (persistent!==session?.token) void deleteCache(persistent);
 forgetToken();
 clearPreviews();
 generation++;
 session?.abort.abort();
 session=null;
 $('workspace').hidden=true;
 $('nav').hidden=true;
 $('connect').hidden=false;
 $('disconnect').hidden=true;
 $('content').replaceChildren();
 $('query').value='';
 currentSearch=undefined;closeMonthPicker(false);
 $('auth-status').textContent='';
 $('token').value='';
 $('sync-retry').hidden=true;
 $('token').focus();
}
function useIndex(s,index) {
 s.ref=index.ref;
 s.checkedAt=index.checkedAt || s.checkedAt;
 s.entries=new Map(index.entries);
 s.reviews=[...s.entries.keys()].filter(path=>reviewDate(path)).sort((a,b)=>reviewDate(b).localeCompare(reviewDate(a)) || Number(annualReview.test(b)) - Number(annualReview.test(a)));
 return s;
}
async function loadIndex(s) {
 try {
  const data = await (await cached(s,indexKey))?.json();
  if (typeof data?.ref==='string' && Array.isArray(data.entries)) return data;
 } catch {}
}
async function latestIndex(s) {
 const branch = await request(s,'/branches/main');
 if (!/^[\da-f]{40}$/.test(branch.commit?.sha || '') || !/^[\da-f]{40}$/.test(branch.commit?.commit?.tree?.sha || '')) throw Error('无法确认数据仓版本。');
 if (branch.commit.sha===s.ref) return;
 const tree = await request(s,'/git/trees/' + branch.commit.commit.tree.sha + '?recursive=1');
 if (tree.truncated) throw Error('仓库索引未完整返回。');
 const entries = tree.tree.filter(entry=>entry.type==='blob' &&
  !entry.path.split('/').some(part=>part.startsWith('.')) && (journal.test(entry.path) || (journalAttachment.test(entry.path) && previewType(entry.path).startsWith('image/')) ||
  entry.path===featuredIndex || entry.path===hexagramIndex || entry.path===healthIndex || files.includes(entry.path) || roots.includes(entry.path.split('/')[0]))).map(entry=>[entry.path,{sha:entry.sha,size:entry.size}]);
 return {ref:branch.commit.sha,entries};
}
function showWorkspace() {
 $('connect').hidden=true;
 $('workspace').hidden=false;
 $('nav').hidden=false;
 $('disconnect').hidden=false;
}
function scheduleArchivePrefetch(s) {
 if (!s?.cache || !s.entries || s.prefetchScheduled) return;
 s.prefetchScheduled=true;
 const run = async () => {
  const paths = ['diet','medical','zhihu'].flatMap(view=>
   archivePaths(s,shortcuts[view].folder).filter(path=>path.endsWith('.md')));
  let failed = false;
  await mapLimit(paths,async path=>{
   if (failed || s!==session || s.abort.signal.aborted) return;
   try { await read(s,path,'low'); }
   catch { failed=true; }
  },2);
  if (failed) s.prefetchScheduled=false;
 };
 if ('requestIdleCallback' in window) window.requestIdleCallback(run,{timeout:1500});
 else setTimeout(run,200);
}
function syncStatus(s, message) {
 const version = s?.ref ? ' · 当前版本 '+s.ref.slice(0,7) : '';
 const checked = s?.checkedAt ? ' · 上次成功检查 '+new Date(s.checkedAt).toLocaleString('zh-CN') : ' · 尚无成功检查记录';
 $('session-status').textContent=message+version+checked;
}
async function connect(token, automatic = false) {
 const button = $('open-archive');
 if (button.disabled) return;
 button.disabled=true;
 $('sync-retry').disabled=true;
 const s = automatic && session?.token===token ? session : {token,abort:new AbortController(),documents:new Map()};
 session=s;
 if (automatic) {
  showWorkspace();
  if (!s.entries) status('正在打开档案…');
  syncStatus(s,'正在检查 GitHub 更新…');
 } else $('auth-status').textContent='正在连接 GitHub…';
 let firstRender;
 try {
  if (!/^[\x21-\x7e]+$/.test(token)) throw Error('请输入有效的 GitHub 令牌。');
  if (automatic && !s.entries && persistentToken()===token) {
   await openCache(s);
   const index = await loadIndex(s);
   if (session!==s) return;
   if (index) {
    useIndex(s,index);
    syncStatus(s,'正在使用本地缓存，同时检查 GitHub 更新…');
    firstRender=render();
   }
  }
  const index = await latestIndex(s);
  if (session!==s) return;
  const previousToken = persistentToken();
  const stored = automatic || saveToken(token);
  if (!automatic && previousToken && (previousToken!==token || persistentToken()!==token)) void deleteCache(previousToken);
  if (!automatic && stored && persistentToken()===token) await openCache(s);
  if (session!==s) return;
  $('token').value='';
  showWorkspace();
  const checkedAt = new Date().toISOString();
  const result = index || {ref:s.ref,entries:[...s.entries]};
  result.checkedAt=checkedAt;
  if (s.cache) void remember(s,indexKey,Response.json(result));
  if (index) {
   await firstRender;
   if (session!==s) return;
   const keepContent = Boolean(s.entries);
   session=useIndex({...s,documents:new Map(),searchCache:new Map(),prefetchScheduled:false},index);
   await render(keepContent);
  } else { s.checkedAt=checkedAt; await firstRender; }
  if (session?.abort===s.abort) {
   syncStatus(session,(index ? '已更新' : '已是最新版本') + (stored ? '' : '（浏览器未保存令牌）'));
   $('sync-retry').hidden=false;
   scheduleArchivePrefetch(session);
  }
 } catch (error) {
  if (session!==s) return;
  if (automatic && ![401,404].includes(error.status)) {
   syncStatus(s,(s.entries ? '检查失败，保留当前版本。' : '检查失败。')+error.message);
   if (!s.entries) status('档案暂时无法打开。');
   $('sync-retry').hidden=false;
  } else {
   if (automatic) disconnect();
   $('auth-status').textContent=error.message;
  }
 }
 finally { button.disabled=false; $('sync-retry').disabled=false; }
}
const narrowNavigation=typeof matchMedia==='function'?matchMedia('(max-width:760px)'):null;
function revealActiveTab(active) {
 if (!active||!narrowNavigation.matches) return;
 const menu=$('sidebarMenu'), outer=menu.getBoundingClientRect(), inner=active.getBoundingClientRect();
 if (inner.left<outer.left) menu.scrollLeft+=inner.left-outer.left;
 else if (inner.right>outer.right) menu.scrollLeft+=inner.right-outer.right;
}
function updateNavigation(view,query) {
 let active;
 for (const button of $('nav').querySelectorAll('button')) {
  if (button.dataset.view===view) active=button;
  if (!query && button.dataset.view===view) button.setAttribute('aria-current','page');
  else button.removeAttribute('aria-current');
 }
 $('page-title').textContent=query?'搜索结果':active?.textContent||'首页';
 if(!query) revealActiveTab(active);
}
function init() {
 // Only the desktop sidebar collapses; the narrow navigation remains visible.
 const sidebarToggle=$('sidebarToggle');sidebarToggle.addEventListener('click',()=>{
  const collapsed=document.body.classList.toggle('sidebar-collapsed');
  sidebarToggle.setAttribute('aria-expanded',String(!collapsed));
  sidebarToggle.title=collapsed?'展开菜单':'收起菜单';sidebarToggle.setAttribute('aria-label',sidebarToggle.title);
 });
 clearImageHistoryMarker();
 addEventListener('popstate',()=>{
  imageBackPending=false;if(imageViewer&&history.state?.[imageHistoryKey]!==imageViewer.historyId)closeImageViewer(false);else if(!imageViewer)clearImageHistoryMarker();
  monthBackPending=false;
  const marker=history.state?.[monthHistoryKey];
  if(monthDialog&&marker!==monthDialog.id)closeMonthPicker(false);
  else if(!monthDialog&&marker)monthHistoryOpen?.(marker);
 });
 addEventListener('scroll',()=>{saveReviewPosition(true);if(!currentSearch?.restoring)saveSearchPosition();},{passive:true});
 addEventListener('pagehide',()=>{saveReviewPosition();saveReviewState();if(!currentSearch?.restoring)saveSearchPosition();});
 $('content').addEventListener('click',event=>{if(event.target.closest('a')){saveReviewPosition();saveSearchPosition();}});
narrowNavigation.addEventListener('change',()=>revealActiveTab($('nav').querySelector('[aria-current="page"]')));
$('auth').addEventListener('submit',event=>{
 event.preventDefault();
 connect($('token').value.trim());
});
$('sync-retry').addEventListener('click',()=>{ if (session?.token) connect(session.token,true); });
$('nav').addEventListener('click',event=>{
 const view=event.target.closest('[data-view]')?.dataset.view;
 if (!view) return;
 $('query').value='';
 saveSearchPosition();
 const target=internal(view,view==='reviews'?reviewState.tab:'');
 if (location.hash===target) render(); else location.hash=target;
});
$('search').addEventListener('submit',event=>{event.preventDefault(); const query=$('query').value.trim(); if(query){saveSearchPosition();const target=internal('search',query);if(location.hash===target){const cachedSearch=session?.searchCache?.get(query);if(cachedSearch){for(const path of cachedSearch.failed)cachedSearch.processed.delete(path);cachedSearch.failed.clear();}render();}else location.hash=target;}});
$('disconnect').addEventListener('click',disconnect);
addEventListener('hashchange',()=>render());
const existingToken = savedToken();
if (existingToken) connect(existingToken,true);
else $('connect').hidden=false;

}
if(typeof document!=='undefined')init();
export {searchTerms,searchPathHit,searchDocumentHits,searchFiles,relatedDecisionIds,validateReviewState,parseHealthCategories,dietDays,dietLevel,mealEntry,orderDietSearchRows};

// Only check the previous year's manual review once per day, never in the
// native isolated WebView (the annual assets are not bundled in Android).
{
 let annualStarted=false;
 const startAnnual=()=>{
  if(typeof location==='undefined'||annualStarted||location.hostname.endsWith('.appassets.androidplatform.net')||location.port==='8768')return;
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const get=k=>parts.find(x=>x.type===k)?.value,year=Number(get('year'))-1,day=get('year')+'-'+get('month')+'-'+get('day');
  if(year<2026)return;
  try{const state=JSON.parse(localStorage.getItem('annual.newyear.manual-state.v2')||'{}').years?.[year]||{};if(state.viewedAt||state.promptDay===day)return;}catch{}
  annualStarted=true;
  const run=()=>void import('../annual/entry.mjs?v=annual-audit-1').catch(()=>{annualStarted=false;});
  if('requestIdleCallback' in window)requestIdleCallback(run,{timeout:3500});else setTimeout(run,1500);
 };
 if(typeof location!=='undefined'){startAnnual();document.addEventListener?.('visibilitychange',startAnnual);}
}
