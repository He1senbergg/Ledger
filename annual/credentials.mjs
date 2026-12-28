// Read existing authorized local credentials without copying them.
export const BOOKS=Object.freeze({
 life:{name:'LifeLedger',repo:'He1senbergg/LifeLedger',keys:['lifeledger-token']},
 finance:{name:'FinanceLedger',repo:'He1senbergg/FinanceLedger-Data',keys:['financeledger-token']},
 time:{name:'TimeLedger',repo:'He1senbergg/TimeLedger-Data',keys:['wl-token']},
 learn:{name:'LearnLedger',repo:'He1senbergg/LearnLedger-Data',keys:['learnledger.reader.token.v1','learnledger-token']},
 weekly:{name:'WeeklyLedger',repo:'He1senbergg/WeeklyLedger-data',keys:['weeklyledger-token']}
});
export const BOOK_KEYS=Object.keys(BOOKS);
export const ANNUAL_TOKEN_KEY='annual.readonly.token.v1';
export function credentials({storage=globalThis.localStorage,session=globalThis.sessionStorage,persistentOnly=false,override={}}={}){
 const read=(s,k)=>{try{return s?.getItem(k)||'';}catch{return '';}};
 return Object.fromEntries(BOOK_KEYS.map(k=>{
  const tokens=(override[k]?[override[k]]:[]).concat([...(persistentOnly?[]:[read(session,ANNUAL_TOKEN_KEY)]),read(storage,ANNUAL_TOKEN_KEY)],BOOKS[k].keys.flatMap(key=>[...(persistentOnly?[]:[read(session,key)]),read(storage,key)]));
  return [k,[...new Set(tokens.filter(t=>typeof t==='string'&&/^[\x21-\x7e]{1,2048}$/.test(t)))]];
 }));
}
