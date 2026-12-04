// This pure candidate builder does not authenticate its caller; caller assertions
// must originate from a separately verified root publisher, never HTTP input.
import {createHash,randomUUID} from 'node:crypto';
import {canonicalBytes,preparePostnativeGeneration,POSTNATIVE_GENERATION_INDEX} from './b00106-postnative-generation-contract.mjs';
import {POSTNATIVE_IMMUTABLE,POSTNATIVE_RUN,POSTNATIVE_SOURCE} from '../../artifacts/api-server/src/lib/b00106-postnative-recovery.mjs';
import {B006_RECLAIM_BRIDGE} from '../../artifacts/api-server/src/lib/b00106-noeffect-reclaim.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
const deny=x=>{throw Error('B00106_ROOT_CANDIDATE_'+x)};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const parse=b=>{if(!Buffer.isBuffer(b)||b.length<1||b.length>1048576)deny('BYTES');
let j;try{j=JSON.parse(b.toString('utf8'))}catch{deny('JSON')}
if(!b.equals(canonicalBytes(j)))deny('NONCANONICAL');return j};
export function candidateRootRelease({claimBytes,readbackBytes,planBytes,toolCommit,
now=Date.now(),generationId=randomUUID(),producerVerified=false,readerVerified=false,rootVerified=false}={}){
if(producerVerified!==true||readerVerified!==true||rootVerified!==true)deny('AUTH_REQUIRED');
if(!Number.isFinite(now)||!uuid.test(generationId)||generationId===B006_RECLAIM_BRIDGE||!/^[0-9a-f]{40}$/.test(toolCommit??''))deny('IDENTITY');
const claim=parse(claimBytes),db=parse(readbackBytes),plan=parse(planBytes);
if(claim?.task?.id!==B006_RECLAIM_BRIDGE||!uuid.test(claim?.task?.lease_token??'')||
claim?.custodianReceiptId!==db?.custodianReceiptId||claim?.ownerReceiptId!==db?.ownerReceiptId||
db?.leaseFenceSha256!==sha(claim.task.lease_token)||db?.claimEventId!=='claimed:'+claim.task.lease_token||
![11,13].includes(db.historicalEventCount)||!Number.isFinite(Date.parse(db.observedAt))||
now-Date.parse(db.observedAt)>30000||Date.parse(db.observedAt)>now+5000||
plan?.config?.sourceCommit!==POSTNATIVE_SOURCE)deny('FACTS');
const until=Date.parse(claim.task.lease_until);
if(!Number.isFinite(until)||until-now<600000||until-now>905000)deny('LEASE');
const release={kind:'B00106_POSTNATIVE_ROOT_RELEASE',scope:'CST-DEV-B001-06-POSTNATIVE',
bridgeId:B006_RECLAIM_BRIDGE,generationId,generationIndex:POSTNATIVE_GENERATION_INDEX,
frozenSourceCommit:POSTNATIVE_SOURCE,reviewedToolCommit:toolCommit,originalNativeRunId:POSTNATIVE_RUN,
previousJournalSha256:POSTNATIVE_IMMUTABLE.postnativeJournalSha256,
protectedReadbackSha256:POSTNATIVE_IMMUTABLE.protectedReadbackSha256,
newLeaseFenceSha256:sha(claim.task.lease_token),claimSha256:sha(claimBytes),
dbReadbackSha256:sha(readbackBytes),planSha256:sha(planBytes),
custodianReceiptId:claim.custodianReceiptId,ownerReceiptId:claim.ownerReceiptId,
claimReceiptId:db.claimReceiptId,issuedAt:new Date(now).toISOString(),
expiresAt:new Date(now+90000).toISOString()};
const rootReleaseBytes=canonicalBytes(release);
const checked=preparePostnativeGeneration({claimBytes,readbackBytes,planBytes,rootReleaseBytes,now});
return {kind:'B00106_POSTNATIVE_ROOT_RELEASE_CANDIDATE',validation:checked.kind,
files:{'claim.json':claimBytes,'db-readback.json':readbackBytes,
'root-release.json':rootReleaseBytes,'plan.json':planBytes},
writesPerformed:0,grantsClaim:false,grantsExecution:false,grantsAck:false};
}
