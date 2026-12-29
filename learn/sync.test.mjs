import assert from 'node:assert/strict';
import test from 'node:test';
import {mergeTasks} from './sync.mjs';
const task=(overrides={})=>({id:'example',title:'Original',notes:'Original note',completed:false,quadrant:'now',...overrides});
test('merge changes to independent fields',()=>{
 const base=task(),local=task({notes:'Edited note'}),cloud=task({completed:true});
 assert.deepEqual(mergeTasks([cloud],[local],[base]),{conflicts:[],tasks:[task({notes:'Edited note',completed:true})]});
});
test('selection only applies to the exact conflicting versions',()=>{
 const base=task(),local=task({title:'Local'}),cloud=task({title:'Cloud'});
 const original=mergeTasks([cloud],[local],[base]);
 const [conflict]=original.conflicts;
 assert.equal(conflict.field,'title');
 const chooseLocal=new Map([[conflict.key,'local']]);
 assert.deepEqual(mergeTasks([cloud],[local],[base],chooseLocal),{conflicts:[],tasks:[local]});
 assert.equal(mergeTasks([task({title:'New cloud'})],[local],[base],chooseLocal).conflicts.length,1);
});
test('edit versus delete is not silently applied in either direction',()=>{
 const base=task(),edited=task({notes:'Edited'});
 const cloud = mergeTasks([],[edited],[base]);
 assert.equal(cloud.conflicts.length,1);
 assert.deepEqual(mergeTasks([],[edited],[base],new Map([[cloud.conflicts[0].key,'remote']])).tasks,[]);
 const local = mergeTasks([edited],[],[base]);
 assert.equal(local.conflicts.length,1);
 assert.deepEqual(mergeTasks([edited],[],[base],new Map([[local.conflicts[0].key,'remote']])).tasks,[edited]);
});

test('completion timestamps belong only to new completion events', async () => {
 const {setTaskCompleted} = await import('./sync.mjs');
 const first = new Date('2026-12-29T01:00:00Z'), second = new Date('2026-12-30T01:00:00Z');
 const legacy = task({completed:true});
 assert.equal(setTaskCompleted(legacy,true,first),legacy);
 assert.deepEqual(setTaskCompleted(legacy,false,first),task());
 const completed = setTaskCompleted(task(),true,first);
 assert.equal(completed.completedAt,first.toISOString());
 assert.equal(setTaskCompleted(completed,true,second),completed);
 assert.deepEqual(setTaskCompleted(completed,false,second),task());
 assert.equal(setTaskCompleted(setTaskCompleted(completed,false,second),true,second).completedAt,second.toISOString());
});

test('completion status and timestamp merge as one field; choosing a side keeps both',()=>{
 const base = task({completed:true,completedAt:'2026-12-27T00:00:00Z'});
 const device = task({completed:false,notes:'New note'});
 const cloud = task({completed:true,completedAt:'2026-12-28T00:00:00Z'});
 const result = mergeTasks([cloud],[device],[base]);
 assert.equal(result.conflicts.length,1);
 assert.equal(result.conflicts[0].field,'completed');
 const key=result.conflicts[0].key;
 assert.deepEqual(mergeTasks([cloud],[device],[base],new Map([[key,'local']])).tasks,[device]);
 assert.deepEqual(mergeTasks([cloud],[device],[base],new Map([[key,'remote']])).tasks,[{...cloud,notes:'New note'}]);
});

test('completion timestamp stays intact with independent notes edited remotely',()=>{
 const base = task();
 const completed = task({completed:true,completedAt:'2026-12-29T01:00:00Z'});
 assert.deepEqual(mergeTasks([task({notes:'New note'})],[completed],[base]),{
  conflicts:[],tasks:[{...completed,notes:'New note'}],
 });
});

test('malformed cloud record cannot replace valid synchronized tasks',()=>{
 assert.throws(()=>mergeTasks([{id:'example'}],[task()],[task()]),/格式有误/);
});
