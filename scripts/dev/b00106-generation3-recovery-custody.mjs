// Separate current DELL administrative observation bound to stable protected
// R11 archive evidence. Freshness can be renewed without changing the consent
// manifest. No caller can stage or mint this root-owned file through HTTP.
import {join} from 'node:path';
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {generation3RootObserverConfigured} from '../../artifacts/api-server/src/lib/b00106-generation3-runtime-gate.mjs';
import {readSuccessorRootProtectedFile,SUCCESSOR_ACTIVATION_ROOT} from './b00106-successor-host-checkpoint.mjs';
import {r11CandidateScope,R11_SCOPE_SHA} from './b00106-r11-generation3-candidate.mjs';
const s=r11CandidateScope(),deny=x=>{throw Error('B00106_G3_RECOVERY_CUSTODY_'+x)};
const stableReceipt='929c204f55e14d16400d942301438b9bbf019ad9ef81b8b60cd588881e00279f';
const noGrants={grantsReservation:false,grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false};
const exact=(a,b)=>canonicalJson(a)===canonicalJson(b);
const fields=['kind','environment','scopeSha256','generation','r11Id','nextId','host','observedAt','captureMethod','protectedReceiptSha256',
 'fileHashes','absentQaFiles','processCount','serviceCount','scheduledTaskCount','adminSystemOnlyAcl','parentSafe','sourceUnchanged',
 'nonAdminReadDenied','noPersistentChanges',...Object.keys(noGrants)];
export function inspectGeneration3RecoveryCustody(o,now=Date.now()){
 if(!o||Object.keys(o).sort().join('|')!==fields.slice().sort().join('|')||
 o.kind!=='B00106_G3_RECOVERY_CUSTODY_V1'||o.environment!=='CST-DEV'||o.scopeSha256!==R11_SCOPE_SHA||o.generation!==3||
 o.r11Id!==s.r11Id||o.nextId!==s.nextId||o.host!=='DELL'||o.captureMethod!=='INDEPENDENT_ELEVATED_DELL_CUSTODY_READBACK_V1'||
 o.protectedReceiptSha256!==stableReceipt||!exact(o.fileHashes,s.nativeFiles)||!Array.isArray(o.absentQaFiles)||!exact([...o.absentQaFiles].sort(),[...s.absentFiles].sort())||
 o.processCount!==0||o.serviceCount!==0||o.scheduledTaskCount!==0||
 ['adminSystemOnlyAcl','parentSafe','sourceUnchanged','nonAdminReadDenied','noPersistentChanges'].some(k=>o[k]!==true)||
 Object.keys(noGrants).some(k=>o[k]!==false))deny('EXACT_EXCLUSION');
 const stamp=Date.parse(o.observedAt);
 if(!Number.isFinite(now)||!Number.isFinite(stamp)||new Date(stamp).toISOString()!==o.observedAt||stamp<=Date.parse(s.leaseExpiresAt)||
 stamp>now||now-stamp>=900000)deny('FRESH_ADMIN_OBSERVATION');
 const exclusionSha256=evidenceHash({kind:'B00106_G3_R11_STABLE_EXCLUSION_V1',environment:s.environment,scopeSha256:R11_SCOPE_SHA,
  priorId:s.r11Id,nextId:s.nextId,protectedReceiptSha256:stableReceipt,fileHashes:s.nativeFiles,absentQaFiles:[...s.absentFiles].sort()});
 return Object.freeze({kind:'B00106_G3_RECOVERY_CUSTODY_READBACK_V1',exclusionSha256,currentObservationSha256:evidenceHash(o),
  observedAt:o.observedAt,expiresAt:new Date(stamp+900000).toISOString(),rootCustodyVerified:false,structuralOnly:true,...noGrants});
}
export async function readGeneration3RecoveryCustody(){
 if(arguments.length!==0||process.platform!=='linux'||process.geteuid?.()!==0||!generation3RootObserverConfigured(process.env)||
 process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true')deny('ROOT_DEFAULT_OFF');
 const path=join(SUCCESSOR_ACTIVATION_ROOT,'generation3-activation','custody.json');
 const bytes=await readSuccessorRootProtectedFile(path,32768);let o;
 try{o=JSON.parse(bytes.toString('utf8'))}catch{deny('CANONICAL_FILE')}
 if(bytes.toString('utf8')!==canonicalJson(o)+'\n')deny('CANONICAL_FILE');
 const p=inspectGeneration3RecoveryCustody(o);
 if(!(await readSuccessorRootProtectedFile(path,32768)).equals(bytes))deny('FILE_CHANGED');
 if(!generation3RootObserverConfigured(process.env)||Date.now()>=Date.parse(p.expiresAt))deny('ROOT_DEFAULT_OFF');
 return Object.freeze({...p,rootCustodyVerified:true,structuralOnly:false});
}
