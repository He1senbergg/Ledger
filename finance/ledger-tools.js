
(function(root){
'use strict';
const cents = input => {
  const v = String(input ?? '').trim().replace(/^[¥￥]\s*/,'').replace(/^([+-]?(?:\d{1,3}(?:,\d{3})+|\d{1,4}(?:,\d{4})+))(\.\d{1,2})?$/,(_,a,b)=>a.replace(/,/g,'')+(b||''));
  if(!/^[+-]?\d+(?:\.\d{1,2})?$/.test(v)) return null;
  const [whole,part=''] = v.replace(/^[+-]/,'').split('.');
  const result = (Number(whole)*100 + Number(part.padEnd(2,'0'))) * (v[0]==='-'?-1:1);
  return Number.isSafeInteger(result) ? result : null;
};
const dateOnly = value => {
  const m = /^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?(?=$|[ T])/.exec(String(value??'').trim());
  if(!m) return null;
  const date = [m[1],m[2].padStart(2,'0'),m[3].padStart(2,'0')].join('-');
  const d = new Date(date+'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10)===date ? date : null;
};
const today = () => new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const uid = () => root.crypto.randomUUID();
const toCurrency = value => ({'人民币':'CNY','元':'CNY','RMB':'CNY','￥':'CNY','¥':'CNY','美元':'USD','港币':'HKD','港元':'HKD','日元':'JPY','欧元':'EUR','英镑':'GBP'}[String(value??'').trim()]||String(value??'').trim().toUpperCase());
const acctCurrency = a=>toCurrency(a?.currency||'CNY');
const nameOf = a=>a?.name||a?.id;
function buildTransfer({from,to,date,amount,fee='',description='', group=uid()}) {
  const d = dateOnly(date), c = cents(amount), f = fee==='' ? 0 : cents(fee);
  if (!from || !to || from.id===to.id) throw Error('转出、转入账户必须不同。');
  if (acctCurrency(from)!==acctCurrency(to)) throw Error('暂不支持跨币种转账，避免把不同币种的金额直接相加。');
  if (!d || c===null || c<=0 || f===null || f<0) throw Error('请输入有效日期、正数金额和非负手续费，金额最多两位小数。');
  const base={transferId:group,date:d,currency:acctCurrency(from),description:description.trim()||'内部转账'};
  const entries=[
    {...base,id:group+'-out',accountId:from.id,type:'transfer-out',amount:c/100},
    {...base,id:group+'-in',accountId:to.id,type:'transfer-in',amount:c/100},
  ];
  if (f) entries.push({...base,id:group+'-fee',accountId:from.id,type:'expense',amount:f/100,category:'手续费',description:'转账手续费'+(description.trim()?' · '+description.trim():'')});
  return entries;
}
function parseCSV(input) {
  const content = String(input).replace(/^\uFEFF/,'');
  if(content.length>3e6) throw Error('文件超过 3 MB，建议按月拆分后再导入。');
  const first = content.split(/\r?\n/).find(l=>l.trim())||'';
  const delimiter = first.includes('\t')&&!first.includes(',')?'\t':',';
  const rows=[]; let row=[], cell='', state=0;
  const pushCell=()=>{row.push(cell);cell='';state=0;};
  const pushRow=()=>{pushCell(); if(row.some(v=>v.trim()))rows.push(row); row=[];};
  for(let i=0;i<content.length;i++) {
    const ch=content[i];
    if(state===1) {
      if(ch==='"') {if(content[i+1]==='"'){cell+='"';i++;}else state=2;}
      else cell+=ch;
    } else if(ch===delimiter) pushCell();
    else if(ch==='\n'||ch==='\r') { pushRow(); if(ch==='\r'&&content[i+1]==='\n') i++; }
    else if(ch==='"'&&state===0&&!cell) state=1;
    else {
      if(state===2) {if(ch===' ') continue; throw Error('CSV 的引号后有多余字符。');}
      if(ch==='"') throw Error('CSV 引号格式有误。');
      cell+=ch;
    }
  }
  if(state===1) throw Error('CSV 中有未闭合的引号。');
  if(row.length||cell||state===2) pushRow();
  if(rows.length>5001) throw Error('单次最多预览 5,000 行。');
  return rows;
}
const normalize = v => String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
const typeFrom = v => ({'支出':'expense','消费':'expense','out':'expense','expense':'expense','debit':'expense','收入':'income','in':'income','income':'income','credit':'income','退款':'income'}[normalize(v)]||null);
const signature = e=>JSON.stringify([e.accountId,e.date,e.type,cents(e.amount),normalize(e.description)]);
function classifyPreview(raw, existing) {
  const keys=new Set(existing.map(e=>e.sourceKey).filter(Boolean));
  const signatures=new Set(existing.filter(e=>e.type==='income'||e.type==='expense').map(signature));
  return raw.map(item=>{
    if(!item.entry) return item;
    const e=item.entry;
    const status=e.sourceKey&&keys.has(e.sourceKey)?'duplicate':signatures.has(signature(e))?'possible':'new';
    if(e.sourceKey) keys.add(e.sourceKey);
    signatures.add(signature(e));
    return {...item,status};
  });
}
function importPreview(input, {account, source, existing=[]}={}){
  if(!account || !normalize(source)) throw Error('请选择账户并填写账单来源。重复导入同一来源时，请使用相同名称。');
  const rows=parseCSV(input);
  if(rows.length<2) throw Error('找不到可导入的流水，请保留首行表头。');
  const [header,...records]=rows;
  const idx = names=>header.findIndex(h=>names.includes(normalize(h)));
  const col={
    date:idx(['日期','交易日期','交易时间','时间','记账日期','date','datetime']),
    amount:idx(['金额','交易金额','金额(元)','金额（元）','amount']),
    type:idx(['收支','收/支','收支类型','收支类别','类型','type','direction']),
    desc:idx(['备注','摘要','交易说明','商品说明','描述','description','memo']),
    id:idx(['交易单号','商户订单号','银行流水号','参考号','流水号','id','transaction_id']),
    currency:idx(['币种','货币','currency']),
    category:idx(['分类','一级分类','category']),
  };
  if(col.date<0||col.amount<0) throw Error('表头必须包括“日期”“金额”；正数金额必须同时提供“收支”列。');
  const value = (r,k) => String(r[col[k]]??'').trim();
  const raw=records.map((row,i)=>{
    const line=i+2, invalid=error=>({line,status:'invalid',error});
    if(row.length!==header.length) return invalid('列数与表头不一致');
    const date=dateOnly(value(row,'date')), c=cents(value(row,'amount')), literal=value(row,'type'), marker=typeFrom(literal);
    if(!date||c===null||c===0) return invalid('日期或金额无效');
    if(literal&&!marker) return invalid('收支类型未识别；转账和投资不自动导入');
    if(marker==='income'&&c<0) return invalid('负数金额与收入类型冲突');
    const type=marker||(c<0?'expense':null);
    if(!type) return invalid('正数金额缺少收支方向');
    const currency=toCurrency(value(row,'currency'))||acctCurrency(account);
    if(currency!==acctCurrency(account)) return invalid('币种与导入账户不一致');
    const ref=value(row,'id'), desc=value(row,'desc');
    const sourceKey=ref?JSON.stringify([normalize(source),account.id,ref]):undefined;
    return {line, entry:{id:uid(),date,amount:Math.abs(c)/100,accountId:account.id,type,currency,category:value(row,'category')||'未分类',description:desc,sourceKey}};
  });
  return classifyPreview(raw,existing);
}
function reconciliation(account, asOf, reported, ledger){
  const ownDate=dateOnly(asOf), r=cents(reported), l=cents(ledger);
  if (!account || !ownDate || r===null || l===null) throw Error('请选择账户和对账日，并填写有效的账单账户余额。');
  return {asOf:ownDate,accountId:account.id,reported:r/100,ledger:l/100,difference:(r-l)/100,currency:acctCurrency(account)};
}
function mountTransfer(node,adapter,draft){
  const accounts=()=>adapter.getTransferAccounts?.()??adapter.getAccounts();
  const form=document.createElement('form');
  form.dataset.tool='transfer';
  form.innerHTML='<div class="flab-tool-grid"><label>转出账户<select name="from" required></select></label><label>转入账户<select name="to" required></select></label>'+
  '<label>金额<input name="amount" type="text" inputmode="decimal" placeholder="0.00" required></label><label>手续费（可选）<input name="fee" type="text" inputmode="decimal" placeholder="0.00"></label>'+
  '<label>日期<input name="date" type="date" required></label><label>备注（可选）<input name="description" maxlength="150"></label></div>'+
  '<p class="flab-tools-hint">同币种内部转账不改变总资产，也不计入收支；实际手续费单列为支出。</p>'+
  (draft?'':'<button type="submit">保存转账</button>')+'<p role="status" data-msg></p>';
  const choices=accounts();
  for(const name of ['from','to']){
    const select=form.elements[name];
    select.add(new Option('请选择',''));
    for(const a of choices)select.add(new Option(nameOf(a)+' · '+acctCurrency(a),a.id));
    select.value=draft?.[name]||'';
  }
  form.elements.date.value=draft?.date||today();
  for(const name of ['amount','fee','description'])form.elements[name].value=draft?.[name]??'';
  const submit=adapter.submit||form.querySelector('button'),status=form.querySelector('[data-msg]');
  if(draft)form.id=submit.getAttribute('form');
  let group;
  form.addEventListener('input',()=>{group=undefined;status.textContent='';});
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    try {
      const {from,to,...values}=Object.fromEntries(new FormData(form));
      group ||= draft?.group||uid();
      const available=accounts();
      const rows=buildTransfer({...values,from:available.find(a=>String(a.id)===from),to:available.find(a=>String(a.id)===to),group});
      await adapter.commit(rows);
      if(draft)return;
      for(const field of ['amount','fee','description'])form.elements[field].value='';
      group=undefined;
      status.classList.remove('flab-error');
      status.textContent=rows.length===3?'已保存 1 笔转账及手续费。':'已保存 1 笔转账。';
    }catch(err){status.classList.add('flab-error');status.textContent=err.message;}
    finally{submit.disabled=false;}
  });
  node.append(form);
}
function mount(node, adapter){
  if(!node || !adapter) throw new TypeError('Container and adapter required');
  node.classList.add('flab-tools');
  const esc = x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
  const fmt=adapter.formatMoney||((value,currency='CNY')=>new Intl.NumberFormat('zh-CN',{style:'currency',currency,useGrouping:false}).formatToParts(value).map(p=>p.type==='integer'?p.value.replace(/\B(?=(\d{4})+(?!\d))/g,','):p.value).join(''));
  const options=(accounts=adapter.getAccounts())=>'<option value="">请选择</option>'+accounts.map(a=>'<option value="'+esc(a.id)+'">'+esc(nameOf(a))+' · '+esc(acctCurrency(a))+'</option>').join('');
  const day = today();
  node.innerHTML='<div class="flab-tools-panels">'+
  '<details id="lab-transfer"><summary>账户转账 <small>成对记录</small></summary></details>'+
  '<details id="lab-import"><summary>导入 CSV <small>先预览，再写入</small></summary><form data-tool="csv">'+
  '<div class="flab-tool-grid"><label>入账账户<select name="account" required>'+options()+'</select></label><label>账单来源<input name="source" placeholder="例如：手工账单" required maxlength="50"></label>'+
  '<label>CSV 文件<input type="file" name="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" required></label><label>编码<select name="encoding"><option value="utf-8">UTF-8（默认）</option><option value="gb18030">GB18030（常见于中文导出）</option></select></label></div>'+
  '<p class="flab-tools-hint">原始 CSV 文件不上传；确认写入的流水会随账本同步。支持带表头的规范 CSV；不会识别原生支付平台的非标准导出。<button data-template type="button" class="flab-link">下载示例</button></p>'+ 
  '<button type="submit">生成导入预览</button><p role="status" data-msg></p></form><div data-preview></div></details>'+
  '<details id="lab-reconcile"><summary>账户对账 <small>核对差额</small></summary><form data-tool="reconcile">'+
  '<div class="flab-tool-grid"><label>对账账户<select name="account" required>'+options(adapter.getReconcileAccounts?.())+'</select></label><label>对账日<input name="day" type="date" value="'+day+'" required></label>'+
  '<label>账单实际余额<input name="reported" inputmode="decimal" placeholder="可填负数" required></label></div>'+
  '<p class="flab-tools-hint">按所选日期比较账单余额和账本余额，不会自动补差额或生成流水。</p>'+
  '<button type="submit">核对余额</button><p role="status" data-msg></p><div data-reconciled></div></form></details></div>';
  const get = id=>adapter.getAccounts().find(a=>String(a.id)===String(id));
  function message(el,result,fail=false){
    const m=el.querySelector('[data-msg]');
    m.textContent=result; m.classList.toggle('flab-error',fail);
  }
  mountTransfer(node.querySelector('#lab-transfer'),adapter);
  const form=node.querySelector('[data-tool=csv]'), preview=node.querySelector('[data-preview]');
  form.querySelector('[data-template]').addEventListener('click',()=>{
    const template='\uFEFF日期,收支,金额,备注,交易单号,币种,分类\n'+day+',支出,18.00,测试地铁费,demo-001,CNY,交通\n'+day+',收入,100.00,模拟返款,demo-002,CNY,其他收入\n';
    const url=URL.createObjectURL(new Blob([template],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='账单模板.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  const clearCSV=()=>{preview.replaceChildren();message(form,'');};
  form.addEventListener('input',clearCSV);
  form.addEventListener('submit',async e=>{
    e.preventDefault();
    preview.replaceChildren();
    try {
      const data=new FormData(form), file=data.get('file');
      if(!file?.size||file.size>3e6) throw Error('请选择非空文件，单个文件最多 3 MB。');
      const txt=new TextDecoder(data.get('encoding'),{fatal:true}).decode(await file.arrayBuffer());
      const rows=importPreview(txt,{account:get(data.get('account')),source:data.get('source'),existing:adapter.getEntries()});
      const stats=rows.reduce((x,r)=>(x[r.status]=(x[r.status]||0)+1,x),{});
      const label={new:'新增',possible:'疑似重复，确认后可选',duplicate:'交易单号重复',invalid:'未识别'};
      const fieldset=document.createElement('fieldset');
      fieldset.innerHTML='<legend>确认导入流水</legend><p>新增 '+(stats.new||0)+' · 疑似重复 '+(stats.possible||0)+' · 跳过 '+((stats.duplicate||0)+(stats.invalid||0))+'</p>'+
        '<div class="flab-preview-rows">'+rows.map((r,i)=>{
          const labelText=r.entry?esc(r.entry.date)+' · '+esc(r.entry.type==='income'?'收入':'支出')+' '+esc(fmt(r.entry.amount,r.entry.currency))+' · '+esc(r.entry.description||'无备注'):'第 '+r.line+' 行 · '+esc(r.error);
          return '<label class="flab-preview-row"><input type="checkbox" data-index="'+i+'" '+(r.status==='new'?'checked':r.status==='possible'?'':'disabled')+'><span>'+labelText+'<small>'+esc(label[r.status])+'</small></span></label>';
        }).join('')+'</div><button type="button" data-commit>写入所选流水</button>';
      preview.append(fieldset);
      const submitBtn=fieldset.querySelector('[data-commit]');
      const count=()=>{const n=fieldset.querySelectorAll('input:checked').length; submitBtn.textContent='写入 '+n+' 笔流水'; submitBtn.disabled=!n;};
      count(); fieldset.addEventListener('change',count);
      submitBtn.addEventListener('click',async ()=>{
        const items=[...fieldset.querySelectorAll('input:checked')].map(i=>rows[Number(i.dataset.index)]);
        if(!items.length||submitBtn.disabled) return;
        submitBtn.disabled=true;
        try {
          const checked=classifyPreview(items,adapter.getEntries());
          const stale=checked.some((r,i)=>r.status==='duplicate'||(r.status==='possible'&&items[i].status==='new'));
          if(stale) { preview.replaceChildren(); throw Error('账本已有新的重复项，请重新生成预览。'); }
          await adapter.commit(checked.map(r=>r.entry));
          preview.replaceChildren();
          form.elements.file.value='';
          message(form,'已写入 '+checked.length+' 笔流水。');
        } catch(err){message(form,err.message,true);count();}
      });
      message(form,'已生成预览，尚未写入。');
    } catch(err){message(form,err.message,true);}
  });
  const rec=node.querySelector('[data-tool=reconcile]'), output=rec.querySelector('[data-reconciled]');
  rec.addEventListener('input',()=>{output.replaceChildren();message(rec,'');});
  rec.addEventListener('submit',async e=>{
    e.preventDefault();output.replaceChildren();
    try {
      const data=new FormData(rec), account=(adapter.getReconcileAccounts?.()||adapter.getAccounts()).find(a=>String(a.id)===String(data.get('account'))), asOf=data.get('day');
      if(!account || !dateOnly(asOf)) throw Error('请选择账户和有效日期。');
      const balance=adapter.getBalance?await adapter.getBalance(account.id,asOf):(asOf===day?account.balance:null);
      if(balance===null||balance===undefined || !Number.isFinite(Number(balance)))throw Error('该日期没有可用的期初余额或历史流水。');
      const r=reconciliation(account,asOf,data.get('reported'),balance), f=v=>esc(fmt(v,r.currency));
      output.innerHTML='<dl class="flab-compare"><div><dt>账单实际</dt><dd>'+f(r.reported)+'</dd></div><div><dt>账本记录</dt><dd>'+f(r.ledger)+'</dd></div><div><dt>差额（实际－账本）</dt><dd>'+f(r.difference)+'</dd></div></dl>';
      message(rec,r.asOf+' · '+(r.difference===0?'已对平。':'存在差额，建议先找漏记或重复的流水。'));
    } catch(err){message(rec,err.message,true);}
  });
  return {open(key){ const item=[...node.querySelectorAll('details')].find(d=>d.id==='lab-'+key); if(item){if(key==='reconcile'){const sel=rec.elements.account,old=sel.value;sel.innerHTML=options(adapter.getReconcileAccounts?.());sel.value=old;}item.open=true;item.scrollIntoView({block:'start'});} }};
}
const api={parseCSV,buildTransfer,importPreview,classifyPreview,reconciliation,mountTransfer,mount};
if(typeof module!=='undefined'&&module.exports)module.exports=api;
else root.FinanceLedgerTools=api;
})(globalThis);

