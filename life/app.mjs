const repo = 'He1senbergg/LifeLedger';
const api = 'https://api.github.com/repos/' + repo;
const decisionsPath = '人生决策记录.md';
const planPath = '长期规划.md';
const dietRoot = '饮食记录';
const oldMealPlan = dietRoot + '/食堂点餐方案.md';
const mealRecord = /^饮食记录\/\d{4}\/\d{1,2}月\/(\d{4}-\d{2}-\d{2})\.md$/;
const journal = /^每日复盘\/\d{4}\/\d{1,2}月\/(\d{4}-\d{2}-\d{2})\.md$/;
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
let session, generation = 0, activeQuery = '';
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
  container.replaceChildren(media);
  if (pdf) {
   const download = link('下载 PDF',url);
   download.download=path.split('/').at(-1);
   container.append(download);
  }
 }).catch(error=>{
  if (s===session && current===generation) container.replaceChildren(element('span','预览失败：'+error.message,'muted'));
 });
 return container;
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
  const match = part.title.match(/^((D-\d+)(?:-S\d+)?)\b/);
  return match ? [{...part, id:match[1], group:match[2], date:recorded(part.body), path:decisionsPath}] : [];
 });
}
function journalRecords(text, path, date) {
 return sections(text).filter(part => part.title.includes(date)).map(part => ({
  ...part,date:recorded(part.body) || date, observed:date,path
 }));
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
function monthPicker(months, onChange) {
 const wrap = element('div','','review-month-picker');
 const trigger = element('button','','review-month-trigger');
 trigger.type='button';trigger.setAttribute('aria-haspopup','dialog');
 trigger.setAttribute('aria-expanded','false');
 trigger.setAttribute('aria-controls','review-month-dialog');
 const value = element('span',months[0] || '暂无月份');
 const arrow = element('span','','review-month-arrow');arrow.setAttribute('aria-hidden','true');
 trigger.append(value,arrow);wrap.append(trigger);
 trigger.disabled=!months.length;
 let selected=months[0] || '';
 const updateTrigger=()=>{value.textContent=selected || '暂无月份';trigger.setAttribute('aria-label','选择月份：'+value.textContent);};
 updateTrigger();
 const dialog = element('dialog','','life-picker');dialog.id='review-month-dialog';
 dialog.setAttribute('aria-labelledby','review-month-title');
 wrap.append(dialog);
 const button = (text,cls,action)=>{
  const b=element('button',text,cls);b.type='button';b.addEventListener('click',action);return b;
 };
 const close=()=>{if(dialog.open)dialog.close();};
 function open(inputMode) {
  if(dialog.open || trigger.disabled)return;
  dialog.dataset.inputMode=inputMode;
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
  trigger.setAttribute('aria-expanded','true');
  const initial=list.querySelector('[aria-pressed="true"]')||list.firstElementChild||x;
  initial.focus({preventScroll:true});initial.scrollIntoView({block:'nearest'});
 }
 trigger.addEventListener('click',event=>open(event.detail===0?'keyboard':'pointer'));
 trigger.addEventListener('keydown',event=>{
  if(['ArrowDown','ArrowUp'].includes(event.key)){event.preventDefault();open('keyboard');}
 });
 dialog.addEventListener('pointerdown',()=>{dialog.dataset.inputMode='pointer';},true);
 dialog.addEventListener('keydown',event=>{
  dialog.dataset.inputMode='keyboard';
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
 dialog.addEventListener('close',()=>{trigger.setAttribute('aria-expanded','false');if(trigger.isConnected)trigger.focus({preventScroll:true});});
 return wrap;
}
async function renderReviewList(s,key,current) {
 const body=reviewListShell(key);
 const isCurrent=()=>current===generation&&session===s&&body.isConnected;
 if(!key){
  const months=[...new Set(s.reviews.map(path=>reviewDate(path).slice(0,7)))];
  const list=element('div');
  const update=month=>{
   list.replaceChildren(...s.reviews.filter(path=>reviewDate(path).startsWith(month))
    .map(path=>item(reviewLabel(path,reviewDate(path)),internal('reviews',path))));
   if(!s.reviews.length)list.append(element('p','暂无复盘。','muted'));
  };
  update(months[0]||'');body.replaceChildren(monthPicker(months,update),list);return;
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
 } catch(error) {
  if(!isCurrent())return;
  if(error.status===401)throw error;
  body.replaceChildren(element('p','无法读取'+(hexagrams?'卦记':'精选')+'：'+error.message,'muted'));
 }
}
async function reviews(s, key) {
 if (key.startsWith('hexagrams:')) {
  const entry = (await hexagramReviews(s)).find(x=>x.id===key.slice('hexagrams:'.length));
  if (!entry) throw Error('找不到这条卦记。');
  const text = await read(s,entry.path);
  const part = exactHeadingSection(text,entry.heading);
  const article = source(part ? entry.heading : firstTitle(text,entry.title),part?.body ?? text,entry.path,part?.line ?? 0,hexagramMeta(entry));
  article.prepend(link('返回卦记',internal('reviews','hexagrams')));
  return article;
 }
 if (key.startsWith('featured:')) {
  const selected = (await featuredReviews(s)).find(entry=>entry.path===key.slice('featured:'.length));
  if (!selected) throw Error('这篇文章不在精选中。');
  const text = await read(s,selected.path);
  const article = source(firstTitle(text,selected.title),text,selected.path,0,selected.date+' · '+selected.label);
  article.prepend(link('返回精选',internal('reviews','featured')));
  return article;
 }
 if (key) {
  if (!reviewDate(key)) throw Error('复盘路径无效。');
  const text = await read(s,key);
  const stack = element('section');
  const date = reviewDate(key);
  stack.append(link('返回复盘列表',internal('reviews')),element('h1',date));
  stack.append(source(firstTitle(text,date),text,key,0,reviewMeta(key)));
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
  result.append(link('返回决策列表',internal('decisions')));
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
function dietRecords(s) {
 const result = panel('饮食记录');
 const records = archivePaths(s,dietRoot).flatMap(path=>{
  const date = path.match(mealRecord)?.[1];
  return date ? [{date,path}] : [];
 }).sort((a,b)=>b.date.localeCompare(a.date));
 for (const {date,path} of records) result.append(item(date,internal('file',path)));
 if (!records.length) result.append(element('p','暂无每日饮食记录。','muted'));
 if (s.entries.has(oldMealPlan)) {
  const history = panel('历史方案');
  history.append(item('华为食堂点餐方案（已过期）',internal('file',oldMealPlan)));
  const layout = element('div','','stack');
  layout.append(result,history);
  return layout;
 }
 return result;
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
function defaultHealthCategory(path) {
 const parts = path.split('/').slice(1);
 if (parts.at(-1)==='README.md') return '公共';
 if (parts.slice(0,-1).includes('就医')) return '就医';
 if (parts.slice(0,-1).includes('体检')) return '体检';
 return /体检/.test(parts.at(-1)) && !/门诊|就医|复诊/.test(parts.at(-1)) ? '体检' : '就医';
}
async function healthCategories(s) {
 const map = new Map();
 if (s.entries.has(healthIndex)) {
  try {
   const value = JSON.parse(await read(s,healthIndex));
   if (Array.isArray(value)) for (const e of value) {
    if (e && typeof e.path==='string' && e.path.startsWith(healthRoot+'/') &&
        s.entries.has(e.path) && ['就医','体检','公共'].includes(e.category)) map.set(e.path,e.category);
   }
  } catch (error) {
   if (error.status===401) throw error;
  }
 }
 return map;
}
async function healthRecords(s,key='visits') {
 const view = key==='exams' ? 'exams' : 'visits';
 const result = panel('健康');
 result.prepend(healthSwitch(view));
 const categories = await healthCategories(s);
 const category = view==='exams' ? '体检' : '就医';
 const paths = archivePaths(s,healthRoot);
 const entries=paths.map(path=>({path,date:healthDate(path),category:categories.get(path)||defaultHealthCategory(path)}))
  .filter(entry=>entry.category===category || entry.category==='公共')
  .sort((a,b)=>Number(b.category!=='公共')-Number(a.category!=='公共') ||
    b.date.localeCompare(a.date) ||
    Number(b.path.endsWith('.md'))-Number(a.path.endsWith('.md')) ||
    a.path.localeCompare(b.path,'zh-CN',{numeric:true}));
 for (const {path,category:kind} of entries) {
  const name=path.split('/').at(-1);
  const title=archiveTitle(name);
  const href=path.endsWith('.md') || previewType(path) ? internal('file',path) : contentLink(path);
  const meta=kind==='公共' ? '档案说明' : path.split('/').includes('原始报告') ? '原始报告' : '';
  result.append(item(title,href,meta));
 }
 if (!entries.some(entry=>entry.category===category)) result.append(element('p','暂无记录。','muted'));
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
  const parentLink = link('返回上一级',internal('archive',parts.slice(0,-1).join('/')));
  if (parts[0]===shortcuts.zhihu.folder) parentLink.classList.add('archive-parent-link');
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
async function search(s, query) {
 const result = panel('搜索结果');
 const terms = query.toLocaleLowerCase().split(/\s+/).filter(Boolean);
 const paths = [...s.entries.keys()].filter(path=>path.endsWith('.md') && (s.entries.get(path).size || 0) < 600000);
 const matched = text => terms.every(term => text.toLocaleLowerCase().includes(term));
 const hits = await mapLimit(paths, async path => {
  const text = await read(s,path);
  if (path===decisionsPath) return decisionRecords(text).filter(entry=>matched(entry.title+'\n'+entry.body)).map(entry=>[entry.title,internal('decisions',entry.id),entry.date,entry.body]);
  if (journal.test(path)) return journalRecords(text,path,reviewDate(path)).filter(entry=>matched(entry.title+'\n'+entry.body)).map(entry=>[entry.title,internal('reviews',path),entry.date,entry.body]);
  return matched(path+'\n'+text) ? [[firstTitle(text,path),internal(annualReview.test(path) ? 'reviews' : 'file',path),path,text]] : [];
 });
 const entries = hits.flat();
 result.append(element('p',entries.length ? '找到 ' + entries.length + ' 条记录' : '没有找到匹配记录。','muted'));
 for (const [title,href,meta,body] of entries.slice(0,80)) {
  const preview = body.split('\n').find(line=>terms.some(term=>line.toLocaleLowerCase().includes(term))) || '';
  result.append(item(title,href,meta,preview.trim().slice(0,180)));
 }
 if (entries.length > 80) result.append(element('p','显示前 80 条。可缩小搜索范围。','muted'));
 return result;
}
async function render(query = '', keepContent = false) {
 const s = session;
 if (!s?.entries) return;
 activeQuery = query;
 const current = ++generation;
 const previousPreviews = keepContent ? [...previewURLs] : [];
 if (!keepContent) clearPreviews();
 try {
  const [view,keyEncoded] = (location.hash.slice(1) || 'home').split('/');
  const key = decodeURIComponent(keyEncoded || '');
  const shortcut = Object.hasOwn(shortcuts,view) ? shortcuts[view] : undefined;
  const relatedShortcut = ['archive','file'].includes(view) && Object.entries(shortcuts).find(([,target])=>
   target.file===key || (target.folder && (key===target.folder || key.startsWith(target.folder+'/'))));
  const activeView = relatedShortcut ? relatedShortcut[0] : view==='file' ? 'archive' : view;
  updateNavigation(activeView,query);
  if (!query && view==='reviews' && Object.hasOwn(reviewListTitles,key)) {
   await renderReviewList(s,key,current);
   if(current===generation&&session===s)for(const url of previousPreviews){URL.revokeObjectURL(url);previewURLs.delete(url);}
   return;
  }
  if(!keepContent)status(query?'正在搜索私有档案…':'正在读取档案…');
  const result = query ? await search(s,query) :
   view==='reviews' ? await reviews(s,key) :
   view==='decisions' ? await decisions(s,key) :
   view==='medical' || (view==='archive' && key===healthRoot) ? await healthRecords(s,key) :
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
async function archiveDocument(s,path) {
 const parts = path.split('/');
 const isDiet = parts[0]===dietRoot;
 const isHealth=parts[0]===healthRoot;
 const healthCategory=isHealth ? (await healthCategories(s)).get(path)||defaultHealthCategory(path) : '';
 const back = isHealth ? link('返回健康',internal('medical',healthCategory==='体检'?'exams':'visits')) : isDiet ? link('返回饮食记录',internal('diet')) :
  link('返回档案',internal('archive',parts.slice(0,-1).join('/')));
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
 activeQuery='';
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
  !entry.path.split('/').some(part=>part.startsWith('.')) && (journal.test(entry.path) ||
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
   session=useIndex({...s,documents:new Map(),prefetchScheduled:false},index);
   await render(activeQuery,keepContent);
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
// Only the desktop sidebar collapses; the narrow navigation remains visible.
const sidebarToggle = $('sidebarToggle');
sidebarToggle.addEventListener('click',()=>{
 const collapsed=document.body.classList.toggle('sidebar-collapsed');
 sidebarToggle.setAttribute('aria-expanded',String(!collapsed));
 sidebarToggle.title=collapsed?'展开菜单':'收起菜单';
 sidebarToggle.setAttribute('aria-label',sidebarToggle.title);
});
const narrowNavigation=matchMedia('(max-width:760px)');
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
 const target=internal(view);
 if (location.hash===target) render(); else location.hash=target;
});
$('search').addEventListener('submit',event=>{event.preventDefault(); const query=$('query').value.trim(); if(query)render(query);});
$('disconnect').addEventListener('click',disconnect);
addEventListener('hashchange',()=>render());
const existingToken = savedToken();
if (existingToken) connect(existingToken,true);
else $('connect').hidden=false;
