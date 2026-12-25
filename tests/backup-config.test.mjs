import test from 'node:test';
import assert from 'node:assert/strict';
import {readBackupLabel,backupLabel} from '../finance/backup-config.mjs';
const repo='example/FinanceLedger-Data';
test('only the configured private repository can supply a masked backup destination',async()=>{
 const urls=[];
 const label=await readBackupLabel(repo,'test-value',async(url,options)=>{
   urls.push(url);
   assert.equal(options.cache,'no-store');
   assert.equal(options.redirect,'error');
   assert.equal(options.headers.Authorization,'Bearer test-value');
   return Response.json(urls.length===1?{private:true,full_name:repo}:{schema:1,nasPath:'X:\\folder-123456\\ledger'});
 });
 assert.equal(label,'X:\\folder-••••\\ledger');
 assert.deepEqual(urls,['https://api.github.com/repos/'+repo,'https://api.github.com/repos/'+repo+'/contents/config/backup.json?ref=main']);
});
test('missing credentials, public, renamed or inaccessible repositories do not fetch private settings',async()=>{
 for(const r of [{private:false,full_name:repo},{private:true,full_name:'other/repo'},null]){
  let count=0;
  await assert.rejects(readBackupLabel(repo,'test-value',async()=>{count++;return r?Response.json(r):new Response(null,{status:404})}));
  assert.equal(count,1);
 }
 await assert.rejects(readBackupLabel(repo,'',()=>assert.fail('unexpected request')));
});
test('reject invalid destinations without echoing their contents',()=>{
 for(const bad of [null,'','relative','C:\\..\\private','https://invalid','\\\\server\\share','C:\\a\nb'])
   assert.throws(()=>backupLabel(bad),/私仓备份目录无效/);
});
