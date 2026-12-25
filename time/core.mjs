export const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export const blank=()=>({schema:1,days:{}});
export function validDate(d){return /^\d{4}-\d{2}-\d{2}$/.test(d)&&!isNaN(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;}
export function minutes(t){if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))throw Error('时间格式应为 HH:mm');return +t.slice(0,2)*60+ +t.slice(3);}
export function duration(r){if(r?.leave==='excluded'||!r?.start||!r?.end)return 0;const n=minutes(r.end)-minutes(r.start)+(r.overnight?1440:0)-Number(r.breakMinutes||0);if(n<0||n>1440)throw Error('离岗早于到岗时，请勾选次日；扣除时间不能超过在岗时间');return n;}
export function validate(db){if(db?.schema!==1||!db.days||typeof db.days!=='object'||Array.isArray(db.days))throw Error('不支持的数据格式');for(const[d,r]of Object.entries(db.days)){if(!validDate(d)||!r||!['auto','work','off'].includes(r.type)||(r.leave!==undefined&&!['excluded','full','half-am','half-pm'].includes(r.leave))||!Number.isFinite(r.breakMinutes)||r.breakMinutes<0||r.breakMinutes>1440||typeof r.note!=='string'||typeof r.version!=='string')throw Error('无效日期记录');if(r.start)minutes(r.start);if(r.end)minutes(r.end);duration(r);}return db;}
export function isWork(d,r){return r?.type==='work'||(r?.type!=='off'&&![0,6].includes(new Date(d+'T12:00:00Z').getUTCDay()));}
export function dates(month){const n=new Date(+month.slice(0,4),+month.slice(5),0).getDate();return Array.from({length:n},(_,i)=>month+'-'+String(i+1).padStart(2,'0'));}
export const baseline=(d,r)=>!isWork(d,r)?0:r?.leave?.startsWith('half-')?300:600;
export const isPendingToday = (date, record, cutoff = today()) =>
  date === cutoff && isWork(date, record) && !(record?.start && record?.end);
export function stats(db,month,cutoff=today(),includeCutoff=true){const ds=dates(month),elapsed=ds.filter(d=>(d<cutoff||(includeCutoff&&d===cutoff))&&!isPendingToday(d,db.days[d],cutoff)),work=elapsed.filter(d=>isWork(d,db.days[d]));const total=elapsed.reduce((a,d)=>a+duration(db.days[d]),0),target=work.reduce((sum,d)=>sum+baseline(d,db.days[d]),0);return {total,target,balance:total-target,average:work.length?total/work.length:0,count:work.length,missing:work.filter(d=>!db.days[d]?.start||!db.days[d]?.end).length,remaining:ds.filter(d=>d>cutoff&&isWork(d,db.days[d])).length,monthTarget:ds.reduce((sum,d)=>sum+baseline(d,db.days[d]),0)};}
export function plan(balance,n,arrival){if(!Number.isInteger(n)||n<1||n>366)throw Error('未来天数应为 1–366');const required=Math.max(0,Math.ceil(600-balance/n));if(required>1440)throw Error('每天需超过 24 小时，无法实现；请补齐漏登记录或增加分摊天数。');const end=minutes(arrival)+required;return {required,end:String(Math.floor(end%1440/60)).padStart(2,'0')+':'+String(end%60).padStart(2,'0'),next:Math.floor(end/1440)};}

export function checkoutToday(db, date, record) {
  const target = baseline(date, record);
  if (!record?.start || !target) return null;
  const priorBalance = stats(db, date.slice(0, 7), date, false).balance;
  const required = Math.max(0, target - priorBalance);
  const breaks = required ? Number(record.breakMinutes || 0) : 0;
  if (required + breaks > 1440) throw Error('今天无法补足全部欠时');
  const end = minutes(record.start) + required + breaks;
  return {
    time: String(Math.floor(end % 1440 / 60)).padStart(2, '0') + ':' + String(end % 60).padStart(2, '0'),
    overnight: end >= 1440,
  };
}
