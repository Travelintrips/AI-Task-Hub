#!/usr/bin/env node
// One-shot DEV worker: explicit opt-in; worker reports evidence, receiver ACK remains separate.
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
const [batchId, jobKey] = process.argv.slice(2);
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const env=process.env;
const base=env.AI_TASK_DEV_BRIDGE_BASE_URL;
const owner='gpt02-dev-recovery';
if(!uuid.test(batchId??'')||!/^B[0-9]{3}-[0-9]{2}$/.test(jobKey??''))throw Error('INVALID_BATCH_IDENTITY');
if(env.AI_TASK_DEV_RECOVERY_EXECUTE!=='true')throw Error('RECOVERY_EXECUTION_NOT_ENABLED');
if(!base||!/^https?:\/\//.test(base)||!env.AI_TASK_BRIDGE_TOKEN||!env.OPENCLAW_NODE_BIN||!env.OPENCLAW_CLI_PATH)throw Error('RECOVERY_CONFIGURATION_MISSING');
const endpoint=new URL(base);if(endpoint.hostname==='localhost'&&env.AI_TASK_DEV_RECOVERY_ALLOW_LOOPBACK!=='true')throw Error('LOOPBACK_NOT_AUTHORIZED');
const headers={Authorization:`Bearer ${env.AI_TASK_BRIDGE_TOKEN}`,'Content-Type':'application/json'};
async function post(path,data){const r=await fetch(new URL(path,base),{method:'POST',headers,body:JSON.stringify(data),signal:AbortSignal.timeout(15000)});const body=await r.json();if(!r.ok)throw Error(`BRIDGE_HTTP_${r.status}:${body.error??'unknown'}`);return body;}
// Fail closed before claiming: the selected runtime must actually expose gpt02-dev.
const agentList=await new Promise((resolve,reject)=>{
 const child=spawn(env.OPENCLAW_NODE_BIN,[env.OPENCLAW_CLI_PATH,'agents','list','--json'],{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let output='';child.stdout.on('data',b=>{output+=b;if(output.length>1024*1024)child.kill()});
 child.on('error',reject);child.on('close',code=>code===0?resolve(output):reject(Error('OPENCLAW_AGENT_DISCOVERY_FAILED')));
});
let agents;try{agents=JSON.parse(agentList)}catch{throw Error('OPENCLAW_AGENT_LIST_INVALID')}
if(!Array.isArray(agents)||!agents.some(a=>a.id==='gpt02-dev'&&typeof a.model==='string'&&a.model.startsWith('openai/')))throw Error('GPT02_DEV_AGENT_NOT_AVAILABLE');
const message=`Execute the actual DEV job ${jobKey} for batch ${batchId}. Report verifiable results and unresolved blockers; never assert PASS without complete evidence. Do not modify credentials, PROD, or emit receiver ACK.`;
const result=await new Promise((resolve,reject)=>{
 const child=spawn(env.OPENCLAW_NODE_BIN,[env.OPENCLAW_CLI_PATH,'agent','--agent','gpt02-dev','--session-key',`batch-${batchId}-${jobKey}-recovery`,'--message',message,'--timeout','420','--json'],{shell:false,windowsHide:true,stdio:['ignore','pipe','pipe']});
 let out='',err='';const max=1024*1024;
 child.stdout.on('data',b=>{out+=b;if(out.length>max)child.kill()});
 child.stderr.on('data',b=>{err+=b;if(err.length>max)child.kill()});
 child.on('error',reject);child.on('close',code=>code===0?resolve(out):reject(Error(`OPENCLAW_EXIT_${code}`)));
});
let report;try{report=JSON.parse(result)}catch{throw Error('OPENCLAW_RESULT_NOT_JSON')}
const text=report?.result?.payloads?.map(x=>x.text).filter(Boolean).join('\n')??report?.finalAssistantVisibleText??'';
if(typeof text!=='string'||text.trim().length<50)throw Error('OPENCLAW_EVIDENCE_INSUFFICIENT');
// An agent narrative alone is not an independently verified completion receipt.
// Explicit blockers and partial outcomes must never be submitted as a successful result.
if(report.status!=='ok'||/\b(PARTIAL|BLOCKED|PENDING|FAILED|incomplete|not verified|unverified|not yet|cannot|unable to|remaining blockers|requires authorization|timeout|no (?:receiver )?ACK|awaiting ACK)\b/i.test(text)){
 console.log(JSON.stringify({jobKey,status:'PARTIAL_EVIDENCE_ONLY',leaseClaimed:false,receiverAckRequired:true}));
 process.exit(2);
}
if(env.AI_TASK_DEV_RECOVERY_RESULT_APPROVED!=='true')throw Error('INDEPENDENT_RESULT_APPROVAL_REQUIRED');
const path=`/api/bridge/dev/batches/${batchId}/jobs/${jobKey}/recovery-claim`;
const claim=await post(path,{owner,leaseSeconds:600});
const task=claim.task;
if(!uuid.test(task?.id??'')||!uuid.test(task?.lease_token??''))throw Error('INVALID_LEASE_RECEIPT');
const callbackId=`openclaw-recovery:${batchId}:${jobKey}:${randomUUID()}`;
const response=await post(`/api/bridge/jobs/${task.id}/result`,{owner,leaseToken:task.lease_token,eventId:`recovery-result:${randomUUID()}`,callbackId,resultSummary:text.slice(0,1900)});
console.log(JSON.stringify({jobKey,bridgeJobId:task.id,recorded:response.accepted,status:response.status,receiverAckRequired:true}));
