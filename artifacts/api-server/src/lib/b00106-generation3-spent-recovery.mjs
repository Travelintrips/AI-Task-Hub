// #596/#599: both transports are spent. The old claim remains unchanged.
// These pins never derive from a caller's request ID, consent or journal name.
const successor='dd5bcc43-1613-4a6d-96af-26b0cd7c6f92';
const receipt='1b0c7f86-eb73-483d-8542-992b9f0f8ea8';
const reservation='83354752d0afc769201d1b2427fba738cdd01cbe3474312bef2b1692f2870879';
export const spentStateDigest='f8a1f0605e191b83a9776dfeb5f9201583d920c9352d92722c078280b429d836';
const intent='7fbcb5b6cc6411a5649bde95e2f57021e9a60965f44936ad500ff26260512b17';
const recovery='996f942a09652d2f2de41bc8f80e9d5a54f2bb0d43501fcadf6b71b2f25515e0';

// Only invoked on live continuation, after loading the locked database plan.
// Any overlap is enough to reject. A partial match is never a new reservation.
export function rejectSpentContinuation(plan){
 const id=plan?.identity?.bridgeJobId;
 if(!id||!plan.receiptId||!plan.reservationSha256)throw Error('B00106_G3_MISSING_IDENTITY');
 if(id===successor||plan.receiptId===receipt||plan.reservationSha256===reservation)
  throw Error('B00106_G3_SPENT_CONTINUATION_HOLD');
}

// Structural archive classification only. No positive authorization outcome.
export function classifySpentRecovery({stateHash,intentHash,recoveryHash}={}){
 const intact=stateHash===spentStateDigest&&intentHash===intent&&recoveryHash===recovery;
 return Object.freeze({decision:'HOLD',waiting:true,
  reason:intact?'UNRESOLVED_PRIOR_INTENT':'RECOVERY_EVIDENCE_MISSING_OR_CHANGED',
  commitOutcome:'UNDETERMINED',remainingAttempts:0,grantsReservation:false,
  grantsClaim:false,grantsExecution:false,grantsResult:false,grantsAck:false});
}
