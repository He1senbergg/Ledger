import test from 'node:test';
import assert from 'node:assert/strict';
import {searchDocumentHits, searchTerms, parseHealthCategories} from '../life/app.mjs';

test('document-level decision match retains the decisions overview while explicit decision content retains its card',()=>{
 const path='人生决策记录.md',body='# 人生决策记录\n\n## D-001 测试决策\n\n细分词';
 assert.equal(searchDocumentHits(path,body,searchTerms('人生决策记录'))[0][1],'#decisions');
 assert.equal(searchDocumentHits(path,body,searchTerms('细分词'))[0][1],'#decisions/D-001');
});

test('health classification uses authoritative entries rather than filenames and rejects corrupt or ambiguous indices',()=>{
 const path='体检/2026-03-01-测试.pdf',visit='体检/2026-03-02-测试.md';
 const entries=new Map([[path,{}],[visit,{}]]);
 const index=[{path,category:'体检'},{path:visit,category:'就医'}];
 assert.equal(parseHealthCategories(JSON.stringify(index),entries).get(path),'体检');
 for(const payload of ['{','{}',JSON.stringify([...index,{path,category:'就医'}]),JSON.stringify([{path,category:'未知'}]),JSON.stringify([{path:'其它.md',category:'就医'}])]){
  assert.throws(()=>parseHealthCategories(payload,entries));
 }
 assert.equal(parseHealthCategories(JSON.stringify([]),entries).get(path),undefined);
});
