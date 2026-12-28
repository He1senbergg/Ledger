/* Optional authored narrative. Only generic rendering helpers are public.
   The text is fetched from the annual PRIVATE repository for the chosen year. */
const VIEWS=new Set(['life','finance','time','learn','weekly']);
const text=(x,max=2000)=>typeof x==='string'&&x.trim().length>0&&x.length<=max;
const paragraphs=(a,max=20)=>Array.isArray(a)&&a.length>0&&a.length<=max&&a.every(x=>text(x));
export function validNarrative(r,year){
 return !!r&&r.schema===1&&r.year===year&&Number.isInteger(year)&&typeof r.asOf==='string'&&r.asOf.startsWith(year+'-')&&/^\d{4}-\d{2}-\d{2}$/.test(r.asOf)&&Number.isFinite(Date.parse(r.asOf+'T00:00:00Z'))&&new Date(r.asOf+'T00:00:00Z').toISOString().slice(0,10)===r.asOf&&text(r.author,80)&&text(r.title,160)&&text(r.subtitle,160)&&paragraphs(r.opening)&&Array.isArray(r.chapters)&&r.chapters.length===5&&new Set(r.chapters.map(c=>c?.view)).size===5&&r.chapters.every(c=>VIEWS.has(c?.view)&&text(c.heading,160)&&paragraphs(c.paragraphs))&&r.closing&&text(r.closing.heading,160)&&paragraphs(r.closing.paragraphs)&&Array.isArray(r.slides)&&r.slides.length>=2&&r.slides.length<=16&&r.slides.every(x=>text(x?.heading,100)&&text(x.title,160)&&text(x.text,1000))&&paragraphs(r.notes,20);
}
export function narrativeMarkdown(r){
 if(!validNarrative(r,r?.year))throw Error('年度纪实格式无效');
 return ['# '+r.title,'',r.subtitle,'','> 撰写：'+r.author+'；资料截至 '+r.asOf+'。仅供个人私有阅读。','',...r.opening.flatMap(p=>[p,'']),...r.chapters.flatMap(c=>['## '+c.heading,'',...c.paragraphs.flatMap(p=>[p,''])]),'## '+r.closing.heading,'',...r.closing.paragraphs.flatMap(p=>[p,'']),'## 事实依据与统计口径','',...r.notes.map(p=>'- '+p),''].join('\n');
}
