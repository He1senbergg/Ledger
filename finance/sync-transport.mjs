// Transport envelopes must never be merged as ledger data.
export const localBridgeOrigin=location=>['localhost','127.0.0.1','[::1]'].includes(location.hostname)&&location.port==='8768';
export function authHeaders(value){const token=String(value||'').trim();if(!token||/[^\x21-\x7e]/.test(token))throw Error('GitHub 令牌含空白或非英文字符，请到同步与备份重新填写有效令牌；本地账本仍保留。');return {Authorization:'Bearer '+token,Accept:'application/vnd.github+json'};}
export async function readLedgerEnvelope(meta,fetchBlob,decode,validate){
 if(!meta||!/^([a-f0-9]{40})$/.test(meta.sha||''))throw Error('GitHub 未返回有效文件版本，请稍后重试；未修改本地账本。');
 let ledger;if(meta.encoding==='base64'&&meta.content){ledger=JSON.parse(decode(meta.content));}else{
  const blob=await fetchBlob(meta.sha);
  if(typeof blob==='string')ledger=JSON.parse(blob);
  else{if(blob?.sha!==meta.sha||blob?.encoding!=='base64'||!blob.content)throw Error('GitHub 大文件内容暂不可用，请稍后重试');ledger=JSON.parse(decode(blob.content));}
 }
 try{validate(ledger);}catch(e){throw Error('云端账本内容校验失败：'+e.message+'；本地修改仍保留。');}return {ledger,sha:meta.sha};
}
