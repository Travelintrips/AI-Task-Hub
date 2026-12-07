// Owner-facing B001-06 status. Presentation only: never grants authority or
// substitutes for the server-side Google/custodian/review/lease/ACK checks.
export type B00106OwnerNextAction = 'reclaim'|'retry'|'accept'|null;
export type B00106OwnerVisibleState = 'complete'|'ready_owner'|'waiting_engineering'|'blocked';
const ACTION_LABELS: Record<Exclude<B00106OwnerNextAction,null>,string> = {
  reclaim:'Setujui pemulihan lease DEV',
  retry:'Setujui pemulihan ulang DEV',
  accept:'Verifikasi dan terima hasil fungsional',
};
export function summarizeB00106OwnerSteps({
  jobStatus,checkpoint,availableActions,readinessError=false,
}: {
  jobStatus:string;checkpoint:string|null;
  availableActions:readonly B00106OwnerNextAction[];
  readinessError?:boolean;
}): {
  state:B00106OwnerVisibleState; action:B00106OwnerNextAction;
  nextInstruction:string; approvalGranted:false; workerAuthorized:false;
  ackAuthorized:false; prodAuthorized:false;
} {
  const locked={approvalGranted:false,workerAuthorized:false,
    ackAuthorized:false,prodAuthorized:false} as const;
  const complete=jobStatus==='PASS'&&typeof checkpoint==='string'&&
    checkpoint.startsWith('FUNCTIONAL_COMPLETE_B00106 ');
  if(complete) return {...locked,state:'complete',action:null,
    nextInstruction:'B001-06 telah dinyatakan PASS fungsional oleh server.'};
  const actions=[...new Set(availableActions.filter(a=>a!==null))];
  const one=actions.length===1?actions[0]:null;
  const inconsistentAction=one!==null&&(
    (one==='accept'&&jobStatus!=='FAILED')||
    ((one==='reclaim'||one==='retry')&&jobStatus!=='PENDING'));
  if(actions.some(a=>!(a in ACTION_LABELS))||actions.length>1||readinessError||
     inconsistentAction||(jobStatus==='PASS'&&!complete))
    return {...locked,state:'blocked',action:null,
      nextInstruction:'Status atau bukti belum konsisten. Tim engineering perlu memeriksa; jangan menyetujui atau menjalankan ulang.'};
  if(actions.length===1){
    return {...locked,state:'ready_owner',action:actions[0],
      nextInstruction:'Bukti telah dinyatakan siap untuk langkah Owner: '+ACTION_LABELS[actions[0]!]+'. Persetujuan ini bukan izin worker/ACK/PROD.'};
  }
  return {...locked,state:'waiting_engineering',action:null,
    nextInstruction:'Belum ada persetujuan yang perlu diklik. Diperlukan bukti review OpenClaw dan custodian yang sah; OTP identitas tidak perlu diulang untuk memantau status.'};
}
