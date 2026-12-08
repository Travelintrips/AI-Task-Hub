/**
 * CST-DEV Issue1947 Phase-0 source-review port. Source-only, DEFAULT OFF.
 * Does not grant schema execution, GitHub writes, OTP, merge or release.
 * The build/source SHA must equal a distinct human-approved bot-authored
 * PR's exact current HEAD that includes ALL Phase-0 source paths.
 */
import {
  PHASE0_PROJECT,PHASE0_PURPOSE,PHASE0_SOURCE_SHA,
  PHASE0_MIGRATION_SHA256
} from "./issue1947_policy_b_phase0_bootstrap_intent.mjs";

const API="https://api.github.com/repos/Travelintrips/Core-AI-Foundation";
const RULESET_ID=28858616;
const CHECK_APP_ID=15368;
const MAX_SIZE=250_000;
const FILE_PAGE_SIZE=10;
const MAX_FILES=100;
const MAX_FILES_TOTAL_BYTES=1_000_000;
const HEAD=/^[a-f0-9]{40}$/;
const TOKEN=/^[A-Za-z0-9_.-]{40,512}$/;
export const PHASE0_REVIEW_REQUIRED_FILES=Object.freeze([
  "scripts/dev/issue1947_policy_b_phase0_bootstrap_intent.mjs",
  "scripts/dev/issue1947_policy_b_phase0_private_file_audit.mjs",
  "scripts/dev/issue1947_policy_b_phase0_github_current_source.mjs",
  "scripts/dev/issue1947_policy_b_phase0_shared_legacy_pool.mjs",
  "scripts/dev/test_issue1947_policy_b_phase0_bootstrap_intent.mjs",
  "scripts/dev/test_issue1947_policy_b_phase0_shared_legacy_pool.mjs",
  "scripts/dev/test_issue1947_policy_b_phase0_private_file_audit.mjs",
  "scripts/dev/test_issue1947_policy_b_phase0_github_current_source.mjs",
  "scripts/dev/test_issue1947_policy_b_phase0_http_local.mjs",
  "scripts/dev/test_issue1947_policy_b_phase0_trusted_owner.mjs",
  "artifacts/api-server/src/routes/engineeringStage2PolicyBPhase0Http.ts",
  "artifacts/api-server/src/services/engineeringStage2PolicyBPhase0TrustedOwner.ts",
  "artifacts/api-server/src/services/engineeringOwnerOtpPhase0Optional.ts",
  "scripts/dev/test_issue1947_policy_b_phase0_legacy_runtime_mount.mjs",
  "docs/dev/issue1947-policy-b-phase0-authenticated-bootstrap-local-20261206.md"
]);
const record=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const fail=()=>false;
async function boundedJson(fetcher,token,suffix,allowFilesLink=false){
  // Root-socket mode never exposes a GitHub token to the container;
  // its fixed-path Unix transport returns complete authenticated metadata.
  const headers={
    Accept:"application/vnd.github+json",
    "X-GitHub-Api-Version":"2022-11-28",
    "User-Agent":"CST-DEV-PolicyB-Phase0-ReadOnly",
    ...(token===undefined?{}:{Authorization:"Bearer "+token})
  };
  const response=await fetcher(API+suffix,{
    method:"GET",redirect:"error",cache:"no-store",
    headers,
    signal:AbortSignal.timeout(5000)
  });
  const hasNext=/\brel\s*=\s*"?next\b/i.test(response?.headers?.get("link")??"");
  if(!response||response.status!==200||
     !/application\/json/i.test(response.headers.get("content-type")??"")||
     (hasNext&&!allowFilesLink))
    throw Error("PHASE0_SOURCE_NOT_AVAILABLE");
  const declared=Number(response.headers.get("content-length"));
  if(Number.isFinite(declared)&&declared>MAX_SIZE)
    throw Error("PHASE0_SOURCE_RESPONSE_TOO_LARGE");
  if(!response.body)throw Error("PHASE0_SOURCE_EMPTY_RESPONSE");
  let bytes=0,parts=[];
  const reader=response.body.getReader();
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      bytes+=value.byteLength;
      if(bytes>MAX_SIZE){
        await reader.cancel().catch(()=>{});
        throw Error("PHASE0_SOURCE_TOO_LARGE");
      }
      parts.push(Buffer.from(value));
    }
  }finally{reader.releaseLock()}
  const parsed=JSON.parse(Buffer.concat(parts).toString("utf8"));
  return allowFilesLink?{data:parsed,hasNext,bytes}:parsed;
}
/**
 * GitHub's files endpoint returns PATCH DATA as well as file metadata.
 * A PR with 57 harmless source files may exceed the 250KB single-response
 * bound. Preserve that bound for EACH response instead of weakening it.
 * Only follow deterministic GET page numbers; never follow Link URLs.
 * Reject missing/extra pages, duplicate/malformed status metadata, changed
 * PR count, or aggregate response over 1MB. No schema/release authority.
 */
async function boundedPullFiles(fetcher,token,prNumber,expected){
  if(!Number.isSafeInteger(expected)||expected<1||expected>=MAX_FILES)
    throw Error("PHASE0_PR_FILE_COUNT_INVALID");
  const pages=Math.ceil(expected/FILE_PAGE_SIZE);
  let all=[],totalBytes=0;
  for(let page=1;page<=pages;page++){
    const suffix="/pulls/"+prNumber+"/files?per_page="+FILE_PAGE_SIZE+
      "&page="+page;
    const result=await boundedJson(fetcher,token,suffix,true);
    const needed=Math.min(FILE_PAGE_SIZE,expected-all.length);
    if(!Array.isArray(result.data)||result.data.length!==needed||
       result.hasNext!==(page<pages))
      throw Error("PHASE0_FILE_PAGINATION_INCOMPLETE");
    totalBytes+=result.bytes;
    if(totalBytes>MAX_FILES_TOTAL_BYTES)
      throw Error("PHASE0_FILES_TOTAL_BYTES_EXCEEDED");
    all.push(...result.data);
  }
  if(all.length!==expected||new Set(all.map(x=>x?.filename)).size!==expected)
    throw Error("PHASE0_FILES_DUPLICATED_OR_TRUNCATED");
  return all;
}
function goodRuleset(ruleset){
  const parameters=ruleset?.rules;
  return record(ruleset)&&ruleset.enforcement==="active"&&
    Array.isArray(ruleset.bypass_actors)&&ruleset.bypass_actors.length===0&&
    Array.isArray(ruleset.conditions?.ref_name?.include)&&
    ruleset.conditions.ref_name.include.includes("refs/heads/develop")&&
    Array.isArray(ruleset.conditions?.ref_name?.exclude)&&
    !ruleset.conditions.ref_name.exclude.includes("refs/heads/develop")&&
    Array.isArray(parameters)&&
    parameters.some(rule=>rule?.type==="pull_request") &&
    parameters.some(rule=>rule?.type==="required_status_checks"&&
      Array.isArray(rule.parameters?.required_status_checks)&&
      ["Finalize CI Verify","OpenClaw Advisory Evidence"].every(name=>
        rule.parameters.required_status_checks.some(check=>
          check?.context===name&&check?.integration_id===CHECK_APP_ID)));
}
function goodReviews(reviews,sha){
  if(!Array.isArray(reviews)||reviews.length===0||reviews.length>=100)return false;
  let accepted=false;
  for(const review of reviews){
    if(!record(review)||!record(review.user))return false;
    if(review.commit_id===sha&&review.state==="CHANGES_REQUESTED")return false;
    if(review.user.login==="Travelintrips" &&
       ["APPROVED","DISMISSED","CHANGES_REQUESTED"].includes(review.state))
      accepted=review.state==="APPROVED" &&
        review.commit_id===sha&&review.user.type==="User" &&
        review.author_association==="OWNER";
  }
  return accepted;
}
// A trusted GitHub Actions retry does not erase the prior failed check-run.
// For duplicates only, require a completely ordered, nonoverlapping history
// and trust ONLY the latest completed run from the pinned GitHub Actions app.
// Never accept a current failure, pending run, ambiguous tie, forged app, or
// wrong commit. Single-run behavior remains identical to the approved gate.
function effectiveCheckSuccess(matches,sha){
  if(!matches.length || matches.some(c=>
    c?.head_sha!==sha || c?.app?.id!==CHECK_APP_ID))return false;
  if(matches.length===1)return matches[0].status==="completed" &&
    matches[0].conclusion==="success";
  const timeOk=value=>typeof value==="string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString()===value.replace("Z",".000Z");
  const seen=new Set();
  const history=[];
  for(const run of matches){
    if(!Number.isSafeInteger(run.id)||run.id<=0||seen.has(run.id)||
       run.status!=="completed"||
       !["success","failure","cancelled","skipped","timed_out",
         "neutral","action_required","startup_failure"].includes(run.conclusion)||
       !timeOk(run.started_at)||!timeOk(run.completed_at))return false;
    seen.add(run.id);
    const start=Date.parse(run.started_at),end=Date.parse(run.completed_at);
    if(start>end)return false;
    history.push({start,end,ok:run.conclusion==="success"});
  }
  history.sort((a,b)=>b.start-a.start);
  const newest=history[0];
  return newest.ok && history.slice(1).every((old,i)=>
    old.start<newest.start && old.end<newest.start &&
    (i===0 || old.start<history[i].start));
}
function goodChecks(checks,sha){
  if(!record(checks)||!Array.isArray(checks.check_runs)||
     checks.check_runs.length===0||checks.check_runs.length>=100)return false;
  const required=["Finalize CI Verify","OpenClaw Advisory Evidence"];
  return required.every(name=>effectiveCheckSuccess(
    checks.check_runs.filter(c=>c?.name===name),sha));
}
function goodFiles(files){
  if(!Array.isArray(files)||files.length===0||files.length>=100)return false;
  const names=files.map(f=>record(f)?f.filename:null);
  if(names.some(n=>typeof n!=="string")||new Set(names).size!==names.length)
    return false;
  // A deleted filename is not a reviewed executable available at HEAD.
  // All mandatory source paths must exist after the PR is applied.
  return PHASE0_REVIEW_REQUIRED_FILES.every(name=>files.some(f=>
    f.filename===name && ["added","modified","renamed"].includes(f.status)
  ));
}
function goodPacket(body,files,sha){
  if(typeof body!=="string"||body.length>50_000)return false;
  const match=[...body.matchAll(/<!--\s*CST_OPENCLAW_REVIEW_V1\s*\n([\s\S]*?)\n-->/g)];
  if(match.length!==1)return false;
  let p;
  try{p=JSON.parse(match[0][1])}catch{return false;}
  if(!record(p)||Object.keys(p).sort().join(",")!==
    ["reviewerAgent","executorAgent","sourceSha","runId","verdict","reviewedPaths"].sort().join(","))
    return false;
  const paths=p.reviewedPaths;
  return p.reviewerAgent==="cst-engineering-reviewer"&&
    p.executorAgent==="gpt02-dev"&&p.sourceSha===sha&&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(p.runId)&&
    p.verdict==="PASS_ADVISORY_SOURCE_ONLY"&&
    Array.isArray(paths)&&paths.length===files.length&&
    new Set(paths).size===paths.length&&
    files.every(x=>paths.includes(x.filename));
}
export function createPhase0CurrentGithubReview({
  enabled=false,reviewedHeadSha,builtSourceSha,prNumber,
  readonlyToken,trustedRootSocket=false,fetcher=fetch
}={}){
  const fixedSocketMode=trustedRootSocket===true&&readonlyToken===undefined;
  const scopedTokenMode=trustedRootSocket===false&&TOKEN.test(readonlyToken??"");
  if(enabled!==true||!HEAD.test(reviewedHeadSha??"")||
     reviewedHeadSha!==builtSourceSha||
     reviewedHeadSha===PHASE0_SOURCE_SHA||
     !Number.isSafeInteger(prNumber)||prNumber<1||prNumber>999999999||
     !(fixedSocketMode||scopedTokenMode)||typeof fetcher!=="function")
    throw Error("PHASE0_CURRENT_SOURCE_VERIFIER_DEFAULT_OFF");
  return Object.freeze({
    verifyCurrentGithubReview:async(input)=>{
      if(!record(input)||input.project!==PHASE0_PROJECT||
         input.purpose!==PHASE0_PURPOSE||
         input.sourceSha!==PHASE0_SOURCE_SHA||
         input.migrationSha256!==PHASE0_MIGRATION_SHA256)
        return fail();
      const sha=reviewedHeadSha;
      try{
        const [pr,ruleset,reviews,checks]=await Promise.all([
          boundedJson(fetcher,readonlyToken,"/pulls/"+prNumber),
          boundedJson(fetcher,readonlyToken,"/rulesets/"+RULESET_ID),
          boundedJson(fetcher,readonlyToken,
            "/pulls/"+prNumber+"/reviews?per_page=100"),
          boundedJson(fetcher,readonlyToken,
            "/commits/"+sha+"/check-runs?per_page=100")
        ]);
        // Do not trust the count if GitHub is unavailable or PR moved.
        if(!record(pr)||pr.head?.sha!==sha||
           !Number.isSafeInteger(pr.changed_files)||
           pr.changed_files<1||pr.changed_files>=MAX_FILES)return fail();
        const files=await boundedPullFiles(fetcher,readonlyToken,
          prNumber,pr.changed_files);
        // Fail closed if head/base, file-count, or reviewer packet changed
        // while pages were fetched, instead of combining distinct PR states.
        const current=await boundedJson(fetcher,readonlyToken,
          "/pulls/"+prNumber);
        if(!record(current)||current.head?.sha!==pr.head?.sha||
           current.base?.ref!==pr.base?.ref||
           current.changed_files!==pr.changed_files||
           current.state!==pr.state||current.draft!==pr.draft||
           current.merged!==pr.merged||current.body!==pr.body)return fail();
        return record(pr)&&pr.state==="open"&&pr.draft===false&&
          pr.merged===false&&pr.head?.sha===sha&&
          pr.head?.repo?.full_name==="Travelintrips/Core-AI-Foundation"&&
          pr.base?.ref==="develop"&&
          pr.user?.login==="github-actions[bot]"&&
          pr.user?.type==="Bot"&&
          goodRuleset(ruleset)&&goodFiles(files)&&
          goodReviews(reviews,sha)&&goodChecks(checks,sha)&&
          goodPacket(pr.body,files,sha);
      }catch{return fail()}
    }
  });
}
