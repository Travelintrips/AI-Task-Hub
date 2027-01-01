// One-shot role-scoped stdin/stdout protocol. No generic SQL/sign API.
import {assertTask200ProcessContainment} from './task200-process-guard.mjs';
async function main(){
 assertTask200ProcessContainment();
 const {createServiceSigner,createServiceGrantIssuer}=await import('./operational-flow.mjs');
 const {createOperationalPort}=await import('./role-port.mjs');
 const kind=process.argv[2];
 if(process.argv.length!==3||!['writer','owner','issuer','grant'].includes(kind))throw Error('SCOPE');
 const action=kind==='grant'?await createServiceGrantIssuer():(kind==='writer'?null:await createServiceSigner(kind));
 let size=0;const chunks=[];
 for await(const chunk of process.stdin){size+=chunk.length;if(size>8192)throw Error('SIZE');chunks.push(chunk)}
 const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 let result;
 if(kind==='writer'){
  if(!Array.isArray(value)||value.length!==5)throw Error('WRITER_SCOPE');
  result=await createOperationalPort('writer')(call=>call('record',value));
 }else if(kind==='owner'){
  if(!value||Object.keys(value).length!==1||!Object.hasOwn(value,'claims'))throw Error('OWNER_SCOPE');
  result=await action(value.claims);
 }else if(kind==='issuer'){
  if(!value||Object.keys(value).length!==1||!Object.hasOwn(value,'envelope'))throw Error('ISSUER_SCOPE');
  result=await action(value.envelope);
 }else{
  if(!value||Object.keys(value).length!==1||!Object.hasOwn(value,'envelope'))throw Error('GRANT_SCOPE');
  result=await action(value.envelope);
 }
 process.stdout.write(JSON.stringify(result)+'\n');
}
main().catch(()=>{process.stderr.write('PREP_OPERATIONAL_DENIED_OR_UNKNOWN_NO_RETRY\n');process.exitCode=1});
