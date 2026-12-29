// Pure offline precondition. Supply independently pinned inputs, never values derived from state.
import {sourcePlan} from './b00106-openai-solution-orchestration.mjs';
import {successorIdentity} from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
import {evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
export function requireJournalBinding({config,manifest,successorId,reservationSha256,state}){
 const plan=sourcePlan(config,manifest),identity=successorIdentity(successorId);
 if(state?.version!==1||state.planHash!==evidenceHash({config,plan,identity}))throw Error('PLAN_CHANGED');
 const reserve=state.steps?.reserve,claim=state.steps?.['claim-initial'];
 if(!/^[a-f0-9]{64}$/.test(reservationSha256)||reserve?.inputHash!==evidenceHash({successorId,candidateSha:config.sourceCommit})||
 reserve.result?.successorId!==successorId||reserve.result.reservationSha256!==reservationSha256||
 ['grantsClaim','grantsExecution','grantsAck'].some(k=>reserve.result[k]!==false))throw Error('RESERVE_CHANGED');
 if(claim?.inputHash!==evidenceHash({parentBridgeId:identity.parentBridgeId,successorId,reservationSha256})||
 claim.result?.accepted!==true||claim.result.reservationSha256!==reservationSha256||
 claim.result.task?.id!==successorId)throw Error('CLAIM_CHANGED');
}
