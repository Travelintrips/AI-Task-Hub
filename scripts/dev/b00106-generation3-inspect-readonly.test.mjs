import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {inspectOnly} from './b00106-generation3-inspect-readonly.mjs';
import {G3_REPAIR as scope} from '../../artifacts/api-server/src/lib/b00106-generation3-repair.mjs';

function setup(statusCode=200){
  const calls=[],reads=[];
  const grants=Object.fromEntries(['Reservation','Claim','Execution','Result','Ack'].map(k=>['grants'+k,false]));
  const proof={kind:'B00106_GENERATION3_OPERATIONAL_CHECKPOINT_V1',environment:'CST-DEV',generation:3,...grants,
    state:{...grants,...scope,status:'RUNNING',eventCount:2,independentDbAuthenticated:true,observedAt:new Date().toISOString()},
    custody:{...grants,rootCustodyVerified:true,structuralOnly:false,expiresAt:new Date(Date.now()+60000).toISOString()}};
  const deps={uid:0,secure:async()=>{},openStore:async()=>({
    readEntry:async name=>{
      reads.push(name);
      return name==='state.json'?{found:true,value:{steps:{reserve:{result:scope}}}}:{found:false};
    },
    write(){calls.push('write')},writeState(){calls.push('writeState')},withLock(){calls.push('lock')}
  }),httpGet(options,callback){
    calls.push([options.method,options.socketPath,options.path]);
    const res=Readable.from([Buffer.from(JSON.stringify(proof))]);
    Object.assign(res,{statusCode,complete:true});
    callback(res);
    return res;
  }};
  return {calls,reads,deps,proof};
}

test('no action, override or non-root request can start IO',async()=>{
  for(const arg of ['dispatch','retry','POST','continue-native-noeffect','complete','--url']){
    const x=setup();
    await assert.rejects(inspectOnly([arg],x.deps));
    await assert.rejects(inspectOnly([],{...x.deps,uid:1001}));
    assert.deepEqual([...x.calls,...x.reads],[]);
  }
});
test('fixed GET once, no dispatch, writes or retry, including 503 and malformed evidence',async()=>{
  for(const mode of ['two','four','503','stale','grant','wrong reservation','unauthenticated']){
    const {calls,reads,deps,proof}=setup(mode==='503'?503:200);
    if(mode==='four')proof.state.physicalEventCount=4;
    if(mode==='stale')proof.state.observedAt='2000-01-01T00:00:00Z';
    if(mode==='grant')proof.grantsExecution=true;
    if(mode==='wrong reservation')proof.state.receiptId='other';
    if(mode==='unauthenticated')proof.state.independentDbAuthenticated=false;
    const result=await inspectOnly([],deps);
    assert.equal(result.checkpoint,['two','four'].includes(mode)?'OBSERVED':'HOLD');
    assert.equal(result.physicalEventCount,mode==='two'?2:mode==='four'?4:undefined);
    assert.equal(result.allowDispatch,false);
    assert.equal(result.allowRetry,false);
    assert.equal(reads.length,6);
    assert.deepEqual(calls,[['GET','/run/cst-b00106-recovery/read.sock','/v1/generation3-operational-checkpoint']]);
    assert(!JSON.stringify(result).includes(scope.receiptId));
  }
});
test('untrusted socket or inaccessible journal prevents network access',async()=>{
  const {deps,calls}=setup();
  const denied=async()=>{throw Error('denied')};
  assert.equal((await inspectOnly([],{...deps,secure:denied})).checkpoint,'HOLD');
  await assert.rejects(inspectOnly([],{...deps,openStore:denied}));
  assert.deepEqual(calls,[]);
});
