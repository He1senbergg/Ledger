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
