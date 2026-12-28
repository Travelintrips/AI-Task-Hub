// DEV candidate only: pure transformation, no installation or execution.
import {createHash} from 'node:crypto';
export const baseline='5381a21ff97e1baf1df39e09b0e2e757682bd5494d89a70296b09bdaf4ee27b2';
export const candidate='6a6b1e5431e187bc9146d33fe18dc9ac86642070505159f4fefd97a8535bdbb4';
const sha=x=>createHash('sha256').update(x).digest('hex');
const anchor='const t=e.exit.exitCode??0;const n=e.exit.reason===`exit`;';
const replacement='const t=e.exit.exitCode;if(t==null&&e.exit.reason===`exit`)return{status:`failed`,exitCode:null,exitSignal:e.exit.exitSignal,exitReason:e.exit.reason,durationMs:e.durationMs,aggregated:e.aggregated,timedOut:false,noOutputTimedOut:e.exit.noOutputTimedOut,failureKind:`exit-unknown`,message:`OS child exit code unavailable`,reason:joinExecFailureOutput(e.aggregated,`OS child exit code unavailable`)};const n=e.exit.reason===`exit`;';
export function prepare(source,version){
 if(version!=='2026.12.21'||typeof source!=='string'||sha(source)!==baseline)throw Error('BASELINE_DENIED');
 if(source.split(anchor).length!==2)throw Error('ANCHOR_DENIED');
 const patched=source.replace(anchor,replacement);
 if(sha(patched)!==candidate)throw Error('CANDIDATE_DENIED');
 return patched;
}
export function verifyRollback(original){
 if(sha(original)!==baseline)throw Error('ROLLBACK_DENIED');
 return true;
}
