import {validDay} from './data.mjs';
// City-level static dictionary only; no geocoding service or live location.
export const CITIES=Object.freeze({
 SA:{name:'上海',country:'中国',lat:31.2304,lon:121.4737},BJ:{name:'北京',country:'中国',lat:39.9042,lon:116.4074},
 HZ:{name:'杭州',country:'中国',lat:30.2741,lon:120.1551},NJ:{name:'南京',country:'中国',lat:32.0603,lon:118.7969},
 NC:{name:'南昌',country:'中国',lat:28.682,lon:115.8579},SZ:{name:'深圳',country:'中国',lat:22.5431,lon:114.0579},
 GZ:{name:'广州',country:'中国',lat:23.1291,lon:113.2644},CD:{name:'成都',country:'中国',lat:30.5728,lon:104.0668},
 CQ:{name:'重庆',country:'中国',lat:29.563,lon:106.5516},JN:{name:'济南',country:'中国',lat:36.6512,lon:117.1201},
 TA:{name:'泰安',country:'中国',lat:36.2003,lon:117.0876},HS:{name:'黄山市',country:'中国',lat:29.7147,lon:118.3375},
 HK:{name:'香港',country:'中国',lat:22.3193,lon:114.1694},MO:{name:'澳门',country:'中国',lat:22.1987,lon:113.5439},
 TK:{name:'东京',country:'日本',lat:35.6762,lon:139.6503},OS:{name:'大阪',country:'日本',lat:34.6937,lon:135.5023},
 KY:{name:'京都',country:'日本',lat:35.0116,lon:135.7681},NA:{name:'奈良',country:'日本',lat:34.6851,lon:135.805},
 NG:{name:'名古屋',country:'日本',lat:35.1815,lon:136.9066},FK:{name:'福冈',country:'日本',lat:33.5902,lon:130.4017},
 SE:{name:'首尔',country:'韩国',lat:37.5665,lon:126.978},IC:{name:'仁川',country:'韩国',lat:37.4563,lon:126.7052},
 SG:{name:'新加坡',country:'新加坡',lat:1.3521,lon:103.8198},KL:{name:'吉隆坡',country:'马来西亚',lat:3.139,lon:101.6869},
 LD:{name:'伦敦',country:'英国',lat:51.5072,lon:-0.1276},DB:{name:'都柏林',country:'爱尔兰',lat:53.3498,lon:-6.2603},
 SF:{name:'旧金山',country:'美国',lat:37.7749,lon:-122.4194},NY:{name:'纽约',country:'美国',lat:40.7128,lon:-74.006},
 BO:{name:'波士顿',country:'美国',lat:42.3601,lon:-71.0589},PH:{name:'费城',country:'美国',lat:39.9526,lon:-75.1652},
 WA:{name:'华盛顿特区',country:'美国',lat:38.9072,lon:-77.0369},SJ:{name:'圣何塞',country:'美国',lat:37.3382,lon:-121.8863},
 LA:{name:'洛杉矶',country:'美国',lat:34.0522,lon:-118.2437},PA:{name:'巴黎',country:'法国',lat:48.8566,lon:2.3522},
 SY:{name:'悉尼',country:'澳大利亚',lat:-33.8688,lon:151.2093}
});
const aliases={...Object.fromEntries(Object.entries(CITIES).map(([id,c])=>[c.name,id])),旧金山:'SF',三藩市:'SF',新加坡市:'SG',黄山:'HS',华盛顿DC:'WA','华盛顿 DC':'WA','Washington DC':'WA',SanFrancisco:'SF','San Francisco':'SF','New York':'NY',Boston:'BO',Philadelphia:'PH',Tokyo:'TK','Hong Kong':'HK',London:'LD',Dublin:'DB'};
const place=Object.keys(aliases).sort((a,b)=>b.length-a.length).map(x=>x.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')).join('|');
const arrival=new RegExp('(?:我(?:们)?[^，。！？；;\\n]{0,20}|^\\s*[-*#> ]*)?(?:已经|已|终于|顺利|成功|刚刚|刚|今日|今天|现已)?(?:抵达|到达|到达了|落地|飞抵|飞到|回到|返回|来到|现人在|人已到|已在|到达了)\\s*(?:了)?\\s*('+place+')','u');
const presence=new RegExp('(?:我(?:们)?(?:现在|此时|目前|刚刚|已经|正)?(?:在|位于)|我(?:现在|此时)?人(?:正在|已)?在|目前人在|此时人在)\\s*('+place+')','u');
const route=new RegExp('(?:从|由)\\s*('+place+')[^，。！？；;\\n]{0,40}?(?:抵达|到达|到达了|落地|飞抵|飞到|回到|返回|来到)\\s*(?:了)?\\s*('+place+')','u');
const planRoute=new RegExp('(?:从|由)?\\s*('+place+')[^，。！？；;\\n]{0,40}?(?:前往|飞往|飞至|飞|到|去|→)\\s*('+place+')','u');
const negative=/计划|打算|原定|预计|还没|尚未|未能|没有到|未去|未到|取消|改签|退票|预订|订票|希望|将要|明天|后天|下周|下月|将于|如果|假如|是否|可能|考虑|想去|之前|此前|昨天|去年|次日|上一站|他人|朋友|同事|家人|父母|姐姐|妹妹|新闻|他抵达|她抵达|他们抵达|以前|当年|那时|期间|回忆|航班号|机票价格|转机计划|能否/;
function datedOther(clause,date){
 const m=clause.match(/(\d{1,2})月(\d{1,2})日|\b(\d{4}-\d{2}-\d{2})\b/);
 if(!m)return false;
 return m[3]?m[3]!==date:Number(date.slice(5,7))!==Number(m[1])||Number(date.slice(8))!==Number(m[2]);
}
function clauses(text){
 let fenced=false;const out=[];
 for(const raw of String(text).split('\n')){
  if(/^\s*```/.test(raw)){fenced=!fenced;continue;}if(fenced||/^\s*>/.test(raw)||raw.includes(']('))continue;
  for(const s of raw.split(/[。！？；;]/u))if(s.trim())out.push(s.trim().slice(0,200));
 }
 return out;
}
const matches=clause=>[...new Set(Object.keys(aliases).filter(a=>clause.includes(a)).map(a=>aliases[a]))];
const record=(date,id,path,clause,fromId=null)=>({date,id,...CITIES[id],source:'LifeLedger 复盘',evidence:clause,path,fromId,confirmed:!!fromId,connectFromPrevious:false});
export function extractFootprint(notes,year,{complete=false,curated=[]}={}){
 const stops=new Map(),canceled=new Map(),rejected=[],unlocatedCanceled=[];let duplicates=0;
 function add(r){
  const key=r.date+'|'+r.id,old=stops.get(key);
  if(old){duplicates++;if(!old.confirmed&&r.confirmed)stops.set(key,r);return;}
  stops.set(key,r);
 }
 function cancel(date,fromId,toId,source,evidence,path){
  const key=date+'|'+fromId+'|'+toId;
  canceled.set(key,{id:key,date,fromId,toId,from:CITIES[fromId],to:CITIES[toId],status:'canceled',reason:evidence,source,path,precision:'记录日期，不是到访日期'});
 }
 for(const note of notes){
  if(!validDay(note.date)||!note.date.startsWith(String(year)+'-'))continue;
  for(const clause of clauses(note.text)){
   const cityIds=matches(clause);
   if(!cityIds.length||datedOther(clause,note.date))continue;
   if(/取消|未成行|没去成/.test(clause)){
    const c=clause.match(planRoute);
    if(c&&aliases[c[1]]!==aliases[c[2]])cancel(note.date,aliases[c[1]],aliases[c[2]],'LifeLedger 取消记录',clause,note.path);
    else if(/原定|航班|行程|旅行|飞往|没去成|未成行/.test(clause))unlocatedCanceled.push({date:note.date,source:'LifeLedger 取消记录',reason:clause,path:note.path});
    continue;
   }
   if(negative.test(clause)){if(/抵达|到达|前往|飞往|计划|航班|旅行/.test(clause))rejected.push({date:note.date,source:'LifeLedger 复盘',reason:'计划、否定或时间不明确；不作实到',path:note.path});continue;}
   const linked=clause.match(route);
   if(linked){add(record(note.date,aliases[linked[2]],note.path,clause,aliases[linked[1]]));continue;}
   const m=clause.match(arrival)||clause.match(presence);
   if(m){add(record(note.date,aliases[m[1]],note.path,clause));continue;}
   if(/旅行|航班|机场|地铁|车站|城市|酒店/.test(clause))rejected.push({date:note.date,source:'LifeLedger 复盘',reason:'没有明确已到达陈述，不能确认到访',path:note.path});
  }
 }
 // Optional manually verified private evidence entries. No inferred route or
 // private facts are included in this public source. A reader must have access
 // to LifeLedger's explicit evidence file to obtain these entries.
 for(const item of Array.isArray(curated)?curated:[]){
  if(!validDay(item?.date)||!item.date.startsWith(String(year)+'-')||!Object.hasOwn(CITIES,item.cityId)||typeof item.evidence!=='string'||!item.evidence.trim()||item.evidence.length>300||typeof item.path!=='string'||!item.path.endsWith('.md')||item.path.includes('..')||item.path.includes('\\'))continue;
  const fromId=Object.hasOwn(CITIES,item.fromId)?item.fromId:null,source='已人工核对的私有足迹记录';
  if(item.status==='visited'){add({...record(item.date,item.cityId,item.path,item.evidence,fromId),source});}
  else if(item.status==='canceled'){
   if(fromId&&fromId!==item.cityId)cancel(item.date,fromId,item.cityId,source,item.evidence,item.path);
   else unlocatedCanceled.push({date:item.date,source,reason:item.evidence,path:item.path});
  }
 }
 const list=[...stops.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 // Only connect a matching explicitly recorded departure and destination, not
 // adjacent dates from unrelated trips. Same-day unordered stops are not joined.
 for(let i=1;i<list.length;i++)list[i].connectFromPrevious=list[i].confirmed&&list[i-1].id===list[i].fromId&&list[i-1].date<list[i].date;
 return {year:Number(year),real:true,source:'明确到达陈述或人工已核对的地点；仅城市级别',complete,stops:list,canceled:[...canceled.values()],unlocatedCanceled:unlocatedCanceled.slice(0,100),duplicates,rejectedCount:rejected.length,rejected:rejected.slice(0,100),cityCount:new Set(list.map(x=>x.id)).size,countryCount:new Set(list.map(x=>x.country)).size};
}
