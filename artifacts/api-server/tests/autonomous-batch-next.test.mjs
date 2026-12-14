import test from 'node:test';
import assert from 'node:assert/strict';
import {nextBatchDispatch} from '../src/lib/autonomous-batch-next.ts';
const jobs=[{job_key:'B001-01',status:'PASS'},{job_key:'B001-02',status:'PENDING'},{job_key:'B001-03',status:'PENDING'}];
test('PASS event immediately selects next PENDING job without timer',()=>assert.equal(nextBatchDispatch(jobs,{jobKey:'B001-01',status:'PASS',evidence:['ack-verified']}),'B001-02'));
test('reject missing proof',()=>assert.equal(nextBatchDispatch(jobs,{jobKey:'B001-01',status:'PASS',evidence:[]}),null));
test('reject PARTIAL event',()=>assert.equal(nextBatchDispatch(jobs,{jobKey:'B001-01',status:'PARTIAL',evidence:['partial']}),null));
test('reject unpersisted PASS',()=>assert.equal(nextBatchDispatch(jobs,{jobKey:'B001-02',status:'PASS',evidence:['ack']}),null));
test('block if another job is active',()=>assert.equal(nextBatchDispatch([...jobs,{job_key:'B001-04',status:'RUNNING'}],{jobKey:'B001-01',status:'PASS',evidence:['ack']}),null));
test('do not wrap around at end',()=>assert.equal(nextBatchDispatch([{job_key:'B001-01',status:'PASS'},{job_key:'B001-02',status:'PASS'}],{jobKey:'B001-02',status:'PASS',evidence:['ack']}),null));
test('does not skip an unfinished earlier predecessor',()=>{
 const rows=[{job_key:'B001-05',status:'PENDING'},{job_key:'B001-06',status:'PASS'},{job_key:'B001-07',status:'PENDING'}];
 assert.equal(nextBatchDispatch(rows,{jobKey:'B001-06',status:'PASS',evidence:['synthetic']}),null);
});
test('rejects stale PASS after a later job has already completed',()=>{
 assert.equal(nextBatchDispatch([{...jobs[0]},{...jobs[1],status:'PASS'},jobs[2]],{jobKey:'B001-01',status:'PASS',evidence:['synthetic']}),null);
});
test('rejects duplicate registry identity',()=>assert.equal(nextBatchDispatch([...jobs,jobs[0]],{jobKey:'B001-01',status:'PASS',evidence:['synthetic']}),null));
test('B001-07 synthetic candidate requires a contiguous completed prefix',()=>{
 const rows=Array.from({length:8},(_,i)=>({job_key:'B001-0'+(i+1),status:i<6?'PASS':'PENDING'}));
 assert.equal(nextBatchDispatch(rows,{jobKey:'B001-06',status:'PASS',evidence:['synthetic']}),'B001-07');
 for(const status of ['PENDING','RUNNING','PARTIAL','FAILED','BLOCKED']) {
  const changed=rows.map(j=>j.job_key==='B001-06'?{...j,status}:j);
  assert.equal(nextBatchDispatch(changed,{jobKey:'B001-06',status:'PASS',evidence:['synthetic']}),null);
 }
});
