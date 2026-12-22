// Source candidate for one fixed administrative disposition, not recovery consent.
import {canonicalJson,evidenceHash} from '../../artifacts/api-server/src/lib/b00106-openai-solution.mjs';
import {r11CandidateScope,R11_SCOPE_SHA} from './b00106-r11-generation3-candidate.mjs';
const s=r11CandidateScope(),deny=x=>{throw Error('B00106_R11_ADMIN_'+x)};
const exact=(o,k)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join('|')===k.slice().sort().join('|');
const hex=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x),sha=x=>typeof x==='string'&&/^[a-f0-9]{40}$/.test(x);
const stamp=x=>{const n=Date.parse(x);if(!Number.isFinite(n)||new Date(n).toISOString()!==x)deny('CLOCK');return n};
const grants=['grantsClaim','grantsExecution','grantsResult','grantsAck'];
const noGrants=x=>grants.every(k=>x?.[k]===false);
export const R11_ADMIN_REQUIRED_OFF=Object.freeze([
 'AI_TASK_DEV_B00106_ENABLED','AI_TASK_DEV_B00106_EXECUTE','B00106_SUCCESSOR_RELEASE_ENABLED',
 'B00106_SUCCESSOR_RUNTIME_ENABLED','B00106_SUCCESSOR_LIFECYCLE_ENABLED','B00106_SUCCESSOR_RECEIVER_EXECUTE',
 'B00106_REPLACEMENT_RUNTIME_ENABLED','B00106_REPLACEMENT_REFRESH_REVIEW_ENABLED','B00106_REPLACEMENT_CLICK_REVIEW_ENABLED',
 'AI_TASK_DEV_B00106_WORKER_EXECUTE','AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_ENABLED',
 'AI_TASK_DEV_B00106_NOEFFECT_RECLAIM_ENABLED','AI_TASK_DEV_B00106_RETRY1_ENABLED','AI_TASK_DEV_B00107_NEXT_INTENT_ENABLED',
 'B00106_SUCCESSOR_COORDINATOR_ENABLED','B00106_SUCCESSOR_OTP_HTTP_ENABLED','B00106_RECOVERY_OTP_HTTP_ENABLED',
 'B00106_EXPIRED_INITIAL_ADMIN_ENABLED','B00106_EXPIRED_INITIAL_ADMIN_APPLY_ENABLED','B00106_ARCHIVAL_ADMIN_ENABLED',
 'B00106_ARCHIVAL_ADMIN_APPLY_ENABLED','B00106_HOST_EXECUTE','B00106_OWNER_IDENTITY_OTP_ENABLED','B00106_RECOVERY_PLAN_ENABLED',
 'AI_TASK_DEV_B00106_POSTNATIVE_RECEIVER_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_RESULT_ENABLED','AI_TASK_DEV_B00106_POSTNATIVE_SIGNED_ACK_ENABLED','AI_DISPATCHER_ENABLED','AI_DEV_SAFE_WORKERS_ENABLED','AI_PRODUCTION_WORKERS_ALLOWED']);
export function requireR11AdminOffGates(env,apply=false){
 if(env?.APP_ENV!=='development'||env.NODE_ENV!=='development'||env.NODE_TEST_CONTEXT!==undefined||
 env.B00106_R11_ADMIN_ENABLED!=='true'||![undefined,'false'].includes(env.B00106_GENERATION3_RUNTIME_ENABLED)||
 ![undefined,'false'].includes(env.B00106_GENERATION3_OBSERVER_ENABLED)||
 env.B00106_SUCCESSOR_DISPOSABLE_REGISTRY!==undefined||env.B00106_INITIAL_RECONCILE_FIXTURE!==undefined||
 env.B00106_ARCHIVAL_DISPOSITION_FIXTURE!==undefined||R11_ADMIN_REQUIRED_OFF.some(k=>env[k]!=='false')||
 (apply&&env.B00106_R11_ADMIN_APPLY_ENABLED!=='true'))deny('EXACT_DEV_ADMIN_OFF_GATES');
}
export const R11_PIN=Object.freeze({
 row:'f49bedf0a5beae69566286edb5df3ab791a657702e59299081eafceb5858e6f0',
 events:'02d6048b1295631b18692da46a344e66ce03616b008d14662cff921ee54e508d',
 ledger:'87abbbbcd7aeb6abe6444e990f8379c2078adc36e49cdd72572f468c45b3eebe',
 parentHistory:'f5a21f41c732fcf66403e08c1ae83b3e9796fab0305cb98600b5929c2d230cf5',
 archiveHistory:'9332f12d8c500a8f53b32c6711894f850207d42138e0132e3ac8d8da6749d5b0',
 parentRow:'acc8576386bb55748f1714d46a5e51f160d6207e52b724902782879be4467a2c',
 archiveRow:'aa4e724c373e290165bb81dc1e16d6535024b6c727785ce3c1330c05820d194d',
 predecessor:'ff2f1939a1892525823dee4e92e1f44a31111a06f509bf12fa8e7602192ffab6',
 claim:'a4d01bcf-ffc3-48f9-8bd5-26861cb49e6c'});
// These structural checks cannot create custody or authenticate Owner authority.
// Only the no-input root runner may stage actual authenticated files and review.
export function inspectR11AdminAuthority({origin:o,approval:a,sourceManifest:m,now=Date.now()}={}){
 if(!exact(o,['kind','environment','scopeSha256','r11Id','host','observedAt','captureMethod','protectedReceiptSha256','fileHashes','absentQaFiles','processCount','serviceCount','scheduledTaskCount','adminSystemOnlyAcl','parentSafe','sourceUnchanged','nonAdminReadDenied',...grants])||
 o.kind!=='B00106_R11_ADMIN_PROTECTED_ORIGIN_V1'||o.environment!=='CST-DEV'||o.scopeSha256!==R11_SCOPE_SHA||o.r11Id!==s.r11Id||o.host!=='DELL'||
 o.captureMethod!=='INDEPENDENT_ELEVATED_DELL_CUSTODY_READBACK_V1'||!hex(o.protectedReceiptSha256)||
 canonicalJson(o.fileHashes)!==canonicalJson(s.nativeFiles)||!Array.isArray(o.absentQaFiles)||canonicalJson([...o.absentQaFiles].sort())!==canonicalJson([...s.absentFiles].sort())||
 o.processCount!==0||o.serviceCount!==0||o.scheduledTaskCount!==0||
 [o.adminSystemOnlyAcl,o.parentSafe,o.sourceUnchanged,o.nonAdminReadDenied].some(x=>x!==true)||!noGrants(o))deny('EXACT_CUSTODY_REQUIRED');
 if(!exact(a,['kind','environment','scopeSha256','r11Id','decision','ownerDecisionRef','issuedAt','expiresAt','reviewPr','reviewHead','reviewMerge','custodySha256','sourceManifestSha256',...grants])||
 a.kind!=='B00106_R11_ADMIN_OWNER_DECISION_V1'||a.environment!=='CST-DEV'||a.scopeSha256!==R11_SCOPE_SHA||a.r11Id!==s.r11Id||
 a.decision!=='RECONCILE_R11_NO_EFFECT_ONLY'||!/^[-a-z0-9_.:]{12,180}$/i.test(a.ownerDecisionRef??'')||a.reviewPr!==555||
 !sha(a.reviewHead)||!sha(a.reviewMerge)||a.reviewHead===a.reviewMerge||a.custodySha256!==evidenceHash(o)||
 !m||m.kind!=='B00106_EXPIRED_INITIAL_REVIEWED_SOURCE'||m.reviewHead!==a.reviewHead||m.reviewMerge!==a.reviewMerge||a.sourceManifestSha256!==evidenceHash(m)||!noGrants(a))deny('SEPARATE_OWNER_DECISION_REQUIRED');
 const obs=stamp(o.observedAt),issued=stamp(a.issuedAt),expires=stamp(a.expiresAt);
 if(!Number.isFinite(now)||obs<=stamp(s.leaseExpiresAt)||obs>issued||issued>now||now>=expires||expires-obs>900000)deny('FRESH_ADMIN_WINDOW_REQUIRED');
 return Object.freeze({scopeSha256:R11_SCOPE_SHA,custodySha256:evidenceHash(o),approvalSha256:evidenceHash(a),expiresAt:a.expiresAt,
 reviewPr:a.reviewPr,reviewHead:a.reviewHead,reviewMerge:a.reviewMerge,structuralOnly:true,liveApplyAllowed:false,...Object.fromEntries(grants.map(k=>[k,false]))});
}
