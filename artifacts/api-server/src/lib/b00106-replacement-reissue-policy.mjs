import {createHash} from 'node:crypto';
// Fixed CST-DEV replacement only. Never retry an active or attempted ticket.
export function replacementOtpPolicy(state){
 const {issues,attempts,confirmations,total_issues:total,total_attempts:used,recent_issues:recent}=state??{};
 const rolling=recent!==undefined, budget=rolling?recent:total;
 if(![issues,attempts,confirmations,used].every(x=>x===0||x===1)||
    !Number.isSafeInteger(total)||total<0||(!rolling&&total>2)||issues>total||used>total||
    (rolling&&(!Number.isSafeInteger(recent)||recent<0||recent>total||recent<issues))||
    attempts>issues||attempts>used||confirmations>used)
  throw Error('B00106_REPLACEMENT_REISSUE_STATE_INVALID');
 const terminal=used!==0||confirmations!==0;
 return Object.freeze({mayIssue:!terminal&&issues===0&&budget<2,
  mayConfirm:!terminal&&issues===1,terminal,issueAlreadyReserved:issues===1||terminal||budget>=2,
  retryAfterExpiry:!terminal&&issues===1&&(rolling||total===1)});
}

// Must run inside the dedicated read-only ledger transaction. Do not advertise
// reissue until the reviewed native guards are installed, enabled and exact.
const action='APPROVE_EXACT_CST_DEV_B00106_REPLACEMENT_RESERVATION_V1';
const v4='APPROVE_EXACT_CST_DEV_B00106_SUCCESSOR_RESERVATION_V4';
const guardSha='5eea0a2920ea994a417141ab19af69f2963416de2d2a2dbfdb28a288ac1b69ed';
const index="CREATE UNIQUE INDEX b00106_otp_historical_issue_once ON ai_task_bridge.b00106_recovery_otp_issues USING btree (job_id, action) WHERE (action <> ALL (ARRAY['"+v4+"'::text, '"+action+"'::text]))";
const attemptIndex="CREATE UNIQUE INDEX b00106_otp_historical_attempt_once ON ai_task_bridge.b00106_recovery_otp_attempts USING btree (job_id, action) WHERE (action <> '"+v4+"'::text)";
const exclusion="EXCLUDE USING gist (tstzrange(issued_at, expires_at, '[)'::text) WITH &&) WHERE ((action = '"+action+"'::text))";
const trigger=(stem,table)=>"CREATE TRIGGER b00106_otp_replacement_"+stem+"_guard BEFORE INSERT ON ai_task_bridge.b00106_recovery_otp_"+table+" FOR EACH ROW WHEN ((new.action = '"+action+"'::text)) EXECUTE FUNCTION ai_task_bridge.b00106_otp_replacement_reissue_guard()";
export async function requireReplacementReissueLayout(c,{cooldown=false}={}){
 await c.query('SET LOCAL search_path=pg_catalog');
 const q=await c.query(`SELECT
  (SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_issue_once') AND i.indisvalid AND i.indisunique) AS issue_index,
  (SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indexrelid=to_regclass('ai_task_bridge.b00106_otp_historical_attempt_once') AND i.indisvalid AND i.indisunique) AS attempt_index,
  (SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conname='b00106_otp_replacement_no_overlap' AND k.conrelid=to_regclass('ai_task_bridge.b00106_recovery_otp_issues') AND k.convalidated AND k.contype='x') AS exclusion,
  p.prosrc AS source,p.prosecdef AND p.proconfig=ARRAY['search_path=pg_catalog'] AND pg_get_userbyid(p.proowner)='postgres' AND p.prorettype='trigger'::regtype
   AND NOT has_function_privilege('ai_task_b00106_v2_owner_issuer_dev',p.oid,'EXECUTE')
   AND NOT has_function_privilege('ai_task_b00106_consent_writer_dev',p.oid,'EXECUTE')
   AND NOT has_function_privilege('ai_task_b00106_owner_approval_reader_dev',p.oid,'EXECUTE') AS scoped,
  ARRAY(SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t WHERE t.tgfoid=p.oid AND t.tgenabled='O' AND NOT t.tgisinternal ORDER BY t.tgname) AS triggers
 FROM pg_proc p WHERE p.oid=to_regprocedure('ai_task_bridge.b00106_otp_replacement_reissue_guard()')`);
 const r=q.rows?.[0],expected=[trigger('attempt','attempts'),trigger('confirm','confirmations'),trigger('issue','issues')];
 if(q.rowCount!==1||r?.issue_index!==index||r.attempt_index!==attemptIndex||r.exclusion!==exclusion||r.scoped!==true||
  typeof r.source!=='string'||createHash('sha256').update(r.source).digest('hex')!==(cooldown?'bb48c7616d761469221f2ba0d42820c10c50b69e6b3c9cfe57b49e15d3a87e98':guardSha)||
  JSON.stringify(r.triggers)!==JSON.stringify(expected))throw Error('B00106_REPLACEMENT_REISSUE_LAYOUT_NOT_APPLIED');
 return true;
}
