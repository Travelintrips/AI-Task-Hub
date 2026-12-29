import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {canRenderBatchMonitorReadback} from '../src/lib/batch-monitor-readback.ts';
const page=readFileSync(new URL('../src/pages/autonomous-batches.tsx',import.meta.url),'utf8');
const snapshot={jobs:[{job_key:'SYNTHETIC-01',status:'PASS'}]};
test('monitor: successful snapshot including empty list remains displayable',()=>{
 for(const data of [snapshot,[]])assert.equal(canRenderBatchMonitorReadback({isSuccess:true,isError:false,data}),true);
});
test('monitor: initial pending and unavailable response do not display a snapshot',()=>{
 for(const data of [undefined,null,snapshot])assert.equal(canRenderBatchMonitorReadback({isSuccess:false,isError:false,data}),false);
});
test('monitor: failed refresh never renders retained cache even with contradictory success flag',()=>{
 for(const isSuccess of [true,false])assert.equal(canRenderBatchMonitorReadback({isSuccess,isError:true,data:snapshot}),false);
});
test('monitor: successful flag without data does not display',()=>{
 for(const data of [undefined,null])assert.equal(canRenderBatchMonitorReadback({isSuccess:true,isError:false,data}),false);
});
test('monitor: list and detail render only after the readback guard, label refresh and hide cached error',()=>{
 for(const needle of ['const displayBatches=canRenderBatchMonitorReadback(batches);','const displayDetail=canRenderBatchMonitorReadback(detail);','{displayBatches&&batches.data?.map(','{displayBatches&&batches.data?.length===0','{displayDetail&&detail.data?.jobs.map(','{displayDetail?(detail.data?.batch.label','{displayBatches&&batches.isFetching','{displayDetail&&detail.isFetching'])assert.ok(page.includes(needle),needle);
 assert.equal(page.split('Data lama tidak ditampilkan.').length-1,2);
});
test('monitor: cached mutation success notices are not presented when readback is unavailable',()=>{
 for(const action of ['bridgeLink','accept','b00104Link'])assert.ok(page.includes('{displayDetail&&'+action+'.isSuccess&&'));
});
