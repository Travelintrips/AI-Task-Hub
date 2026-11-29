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
 return index<0?null:sorted.slice(index+1).find(j=>j.status==='PENDING')?.job_key??null;
}
