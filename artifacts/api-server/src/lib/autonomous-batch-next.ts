/** Pure, fail-closed event-driven batch transition. No polling and no worker side effects. */
export type BatchJobState = 'PENDING'|'RUNNING'|'PARTIAL'|'FAILED'|'BLOCKED'|'PASS';
export type BatchJob = {job_key:string;status:BatchJobState};
export type BatchEvent = {jobKey:string;status:BatchJobState;evidence:string[]};
export function nextBatchDispatch(jobs:readonly BatchJob[], event:BatchEvent):string|null {
  if(event.status!=='PASS'||event.evidence.length===0) return null;
  const current=jobs.find(j=>j.job_key===event.jobKey);
  if(!current||current.status!=='PASS') return null;
  // Never dispatch in parallel while a previous job is active or needs attention.
  if(jobs.some(j=>['RUNNING','PARTIAL','FAILED','BLOCKED'].includes(j.status)))return null;
  const sorted=[...jobs].sort((a,b)=>a.job_key.localeCompare(b.job_key));
  const index=sorted.findIndex(j=>j.job_key===event.jobKey);
  if(index<0)return null;
  // Reject ambiguous registry rows, unfinished predecessors and stale PASS events.
  if(new Set(sorted.map(j=>j.job_key)).size!==sorted.length) return null;
  if(index<0||sorted.slice(0,index+1).some(j=>j.status!=='PASS')) return null;
  const remaining=sorted.slice(index+1);
  if(remaining.some(j=>j.status!=='PENDING')) return null;
  return remaining[0]?.job_key??null;
}
