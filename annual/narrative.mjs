/* Optional authored narrative. Only generic rendering helpers are public.
   The text is fetched from the annual PRIVATE repository for the chosen year. */
const VIEWS=new Set(['life','finance','time','learn','weekly']);
const text=(x,max=2000)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const paragraphs=(a,max=20)=>Array.isArray(a)&&a.length>0&&a.length<=max&&a.every(x=>text(x));
export function validNarrative(r,year){
 return !!r&&r.schema===1&&r.year===year&&(r.status===undefined||['draft','ready'].includes(r.status))&&Number.isInteger(year)&&typeof r.asOf==='string'&&r.asOf.startsWith(year+'-')&&/^\d{4}-\d{2}-\d{2}$/.test(r.asOf)&&Number.isFinite(Date.parse(r.asOf+'T00:00:00Z'))&&new Date(r.asOf+'T00:00:00Z').toISOString().slice(0,10)===r.asOf&&text(r.author,80)&&text(r.title,160)&&text(r.subtitle,160)&&paragraphs(r.opening)&&Array.isArray(r.chapters)&&r.chapters.length<=5&&new Set(r.chapters.map(c=>c?.view)).size===r.chapters.length&&r.chapters.every(c=>VIEWS.has(c?.view)&&text(c.heading,160)&&paragraphs(c.paragraphs))&&r.closing&&text(r.closing.heading,160)&&paragraphs(r.closing.paragraphs)&&Array.isArray(r.slides)&&r.slides.length>=2&&r.slides.length<=16&&r.slides.every(x=>text(x?.heading,100)&&text(x.title,160)&&text(x.text,1000))&&paragraphs(r.notes,20);
}
export function narrativeMarkdown(r){
 if(!validNarrative(r,r?.year))throw Error('年度纪实格式无效');
 return ['# '+r.title,'',r.subtitle,'','> 撰写：'+r.author+'；资料截至 '+r.asOf+'。仅供个人私有阅读。','',...r.opening.flatMap(p=>[p,'']),...r.chapters.flatMap(c=>['## '+c.heading,'',...c.paragraphs.flatMap(p=>[p,''])]),'## '+r.closing.heading,'',...r.closing.paragraphs.flatMap(p=>[p,'']),'## 事实依据与统计口径','',...r.notes.map(p=>'- '+p),''].join('\n');
}

// Bound and normalize private map data before passing to the legacy canvas/UI.
export function curatedFootprint(input,year){
 if(input?.year!==year||!Array.isArray(input.stops))return null;
 const txt=(x,n=500)=>typeof x==='string'?x.slice(0,n):'';
 const day=x=>/^\d{4}-\d{2}-\d{2}$/.test(x||'')&&x.startsWith(year+'-')&&Number.isFinite(Date.parse(x+'T00:00:00Z'));
 const point=x=>x&&Number.isFinite(x.lat)&&Number.isFinite(x.lon)&&Math.abs(x.lat)<=90&&Math.abs(x.lon)<=180&&txt(x.name,100)?{name:txt(x.name,100),country:txt(x.country,100),lat:x.lat,lon:x.lon}:null;
 const stops=input.stops.slice(0,200).flatMap(x=>{
  const p=point(x);if(!p||!day(x.date)||!txt(x.id,80))return [];
  return [{...p,id:txt(x.id,80),date:x.date,dateLabel:txt(x.dateLabel,100),tripId:txt(x.tripId,80),tripTitle:txt(x.tripTitle,100),title:txt(x.title,100),source:txt(x.source),evidence:txt(x.evidence,1000),path:txt(x.path),kind:['city','mountain','transit','base'].includes(x.kind)?x.kind:'city',transportFromPrevious:['highspeed','ferry','plane','metro','shinkansen','train'].includes(x.transportFromPrevious)?x.transportFromPrevious:'',confirmed:x.confirmed===true,connectFromPrevious:x.connectFromPrevious===true}];
 });
 const canceled=(Array.isArray(input.canceled)?input.canceled:[]).slice(0,100).flatMap(x=>{
  const from=point(x?.from),to=point(x?.to);if(!from||!to||!day(x.date))return [];
  return [{from,to,date:x.date,status:'canceled',tripId:txt(x.tripId,80),flight:txt(x.flight,32),note:txt(x.note),
   transport:['highspeed','ferry','plane','metro','shinkansen','train'].includes(x.transport||x.transportFromPrevious)?(x.transport||x.transportFromPrevious):'',reason:txt(x.reason),source:txt(x.source),id:txt(x.id,80)}];
 });
 const unlocatedCanceled=(Array.isArray(input.unlocatedCanceled)?input.unlocatedCanceled:[]).slice(0,100).filter(x=>day(x?.date)).map(x=>({date:x.date,reason:txt(x.reason),path:txt(x.path)}));
 const actual=stops.filter(x=>['city','mountain'].includes(x.kind));
 return {year,real:true,curated:true,source:txt(input.source),complete:input.complete===true,stops,canceled,unlocatedCanceled,duplicates:0,rejectedCount:0,rejected:[],cityCount:new Set(actual.map(x=>x.id)).size,countryCount:new Set(actual.map(x=>x.country).filter(Boolean)).size};
}
