/** Explicit, tenant-scoped mapping; never infer bridge identity from a title or batch UUID. */
export type BatchBridgeIdentity={batchId:string;companyId:string;jobKey:string;bridgeJobId:string;callbackId:string};
export type BridgeAck={bridgeJobId:string;callbackId:string;status:string;verifiedAt:string|null};
export function verifiedBatchAck(identity:BatchBridgeIdentity|null,ack:BridgeAck):boolean {
 return !!identity && identity.bridgeJobId===ack.bridgeJobId &&
  identity.callbackId===ack.callbackId && ack.status==='COMPLETED' &&
  typeof ack.verifiedAt==='string' && !Number.isNaN(Date.parse(ack.verifiedAt));
}
export function nextAfterVerifiedBridgeAck(identity:BatchBridgeIdentity|null,ack:BridgeAck,jobs:readonly {job_key:string;status:string}[]):string|null {
 if(!verifiedBatchAck(identity,ack)||!identity)return null;
 const current=jobs.find(j=>j.job_key===identity.jobKey);
 if(!current||current.status!=='PASS')return null;
 if(jobs.some(j=>['RUNNING','PARTIAL','FAILED','BLOCKED'].includes(j.status)))return null;
 const sorted=[...jobs].sort((a,b)=>a.job_key.localeCompare(b.job_key));
 const index=sorted.findIndex(j=>j.job_key===identity.jobKey);
  // Reject ambiguous registry rows, unfinished predecessors and stale PASS events.
  if(new Set(sorted.map(j=>j.job_key)).size!==sorted.length) return null;
  if(index<0||sorted.slice(0,index+1).some(j=>j.status!=='PASS')) return null;
  const remaining=sorted.slice(index+1);
  if(remaining.some(j=>j.status!=='PENDING')) return null;
  return remaining[0]?.job_key??null;
}

// Advisory plan from persisted, tenant-scoped readback; not dispatch authority.
// The eventual server caller must independently authenticate the receipt and
// recheck the current database state before any mutation.
export function planNextVerifiedBatchJob(input: {
 scope: {batchId:string;companyId:string};
 snapshot: {batchId:string;companyId:string;jobs:readonly {job_key:string;status:string;evidence:readonly string[];bridge_job_id:string|null;bridge_callback_id:string|null}[]};
 identity: BatchBridgeIdentity|null;
 ack: BridgeAck;
}): {batchId:string;companyId:string;predecessor:string;nextJobKey:string}|null {
 const {scope,snapshot,identity,ack}=input;
 if(!identity||!scope.batchId||!scope.companyId||
   snapshot.batchId!==scope.batchId||snapshot.companyId!==scope.companyId||
   identity.batchId!==scope.batchId||identity.companyId!==scope.companyId||
   !identity.bridgeJobId||!identity.callbackId) return null;
 const predecessor=snapshot.jobs.find(j=>j.job_key===identity.jobKey);
 if(!predecessor||predecessor.bridge_job_id!==identity.bridgeJobId||
   predecessor.bridge_callback_id!==identity.callbackId) return null;
 if(snapshot.jobs.some(j=>j.status==='PASS'&&
   (!Array.isArray(j.evidence)||!j.evidence.some(e=>typeof e==='string'&&e.trim().length>0)))) return null;
 const nextJobKey=nextAfterVerifiedBridgeAck(identity,ack,snapshot.jobs);
 return nextJobKey?{...scope,predecessor:identity.jobKey,nextJobKey}:null;
}
