// Run only on the examiner's computer. No local authority file, copied
// template, file-input mode, credential forwarding, automatic review or retry.
import {execFileSync} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {createInterface} from 'node:readline/promises';
import {pathToFileURL} from 'node:url';

const repo='Travelintrips/AI-Task-Hub',api='repos/'+repo;
const head='7a7cca9f6d397b8bedb8810de13cc4ebebdd2c96';
const base='ff55d9e1c5904970835a324a87e2694899ee1060';
const url='https://github.com/'+repo+'/pull/447';
const sha=x=>createHash('sha256').update(x).digest('hex');
const pins=Object.freeze({
  "policySha256": "bc058f91d2e2153ba2ff5d25f3613a052f767baacfb0d78504cb397a0b61a5fa",
  "scopeSha256": "dbbe35aa30dc19b296736a93cceb99c3140d7d16605a8afde2fbc006583b8f65",
  "successorId": "7a29013cfc931ede968c9b828ae50381b938979dce9add8da2f5b38ec3709186",
  "archiveFileSha256": "37a94da32407cc3c73165b115a2a3e154db3f38092044c5e34adf3877b84f5de",
  "journalFileSha256": "4d48cea085a31115de4f4df163b8e86812b24bee216778c11fa5e4920d6f5998",
  "jobSha256": "f2d67e4890672d50afaee8191e0b10aedc85def1030d3436a99e58a442b7a76f",
  "eventsSha256": "a73c0895915859cc5e248abc2dc9442183ac0e732e34289ed3492f639a7f3cfe",
  "confirmationRecordSha256": "6cb015100b9821222613ff543fbc0b1693c220f69a1da4a242b47fa641a51abd"
});
const facts=Object.keys(pins);
const noGrants=['nativeOriginAuthenticated','grantsClaim','grantsExecution','grantsAck','grantsResult'];
const kind='CST_B00106_ARCHIVAL_EVIDENCE_REVIEW_V1',decision='ACCEPT_ARCHIVAL_DISPOSITION_ONLY';
const block=message=>{throw new Stop(message)};
class Stop extends Error{}
const exact=(o,fields)=>o!==null&&typeof o==='object'&&!Array.isArray(o)&&
 Object.keys(o).length===fields.length&&fields.every(f=>Object.hasOwn(o,f));
const valuesMatch=x=>facts.every(k=>typeof x[k]==='string'&&sha(k+'|'+x[k])===pins[k]);
const login=x=>typeof x==='string'&&/^[a-z0-9][a-z0-9-]{0,38}$/i.test(x);
const states=['APPROVED','CHANGES_REQUESTED','DISMISSED','PENDING','COMMENTED'];
const eligible=r=>r?.user?.type==='User'&&login(r.user.login)&&
 ['OWNER','COLLABORATOR','MEMBER'].includes(r.author_association);

function complete(body){
 if(typeof body!=='string'||body.length>8192)return false;
 try{
  const x=JSON.parse(body);
  if([...body.matchAll(/("(?:[^"\\]|\\.)*")\s*:/g)].length!==16)return false;
  return exact(x,[...facts,'kind','decision','independentlyExaminedArchiveAndLedger',...noGrants])&&
   x.kind===kind&&x.decision===decision&&x.independentlyExaminedArchiveAndLedger===true&&
   noGrants.every(k=>x[k]===false)&&valuesMatch(x);
 }catch{return false}
}
export function inspect({pr,reviews,checks}){
 if(pr?.number!==447||pr.state!=='open'||pr.merged!==false||pr.draft!==false||pr.auto_merge!=null||
   pr.base?.ref!=='develop'||pr.base?.repo?.full_name!==repo||pr.head?.repo?.full_name!==repo||
   pr.head.sha!==head||pr.base.sha!==base||pr.user?.login!=='Travelintrips')
  block('PR, pengaturan merge, cabang, atau commit telah berubah. Jangan gunakan versi alat ini.');
 if(!Array.isArray(reviews)||reviews.length>=100||!Array.isArray(checks?.check_runs)||
   checks.total_count!==checks.check_runs.length||checks.total_count>100)
  block('Data GitHub belum lengkap.');
 for(const name of ['AI Task DEV test, typecheck, build','B00106 actual Linux OS and PostgreSQL 17 composition']){
  const found=checks.check_runs.filter(c=>c.name===name&&c.head_sha===head&&c.app?.slug==='github-actions');
  if(found.length!==1||found[0].status!=='completed'||found[0].conclusion!=='success'||
   !/^https:\/\/github\.com\/Travelintrips\/AI-Task-Hub\/actions\/runs\/\d+\/job\/\d+$/.test(found[0].details_url))
   block('CI wajib belum lulus untuk commit ini.');
 }
 const latest=new Map();
 for(const r of reviews){
  if(!login(r?.user?.login)||!states.includes(r.state)||!Number.isSafeInteger(r.id)||r.id<=0)
   block('Data review tidak lengkap.');
  if(['PENDING','COMMENTED'].includes(r.state))continue;
  const key=r.user.login.toLowerCase(),time=Date.parse(r.submitted_at),old=latest.get(key);
  if(!Number.isFinite(time))block('Waktu review tidak valid.');
  if(!old||old.time<time||(old.time===time&&r.id>old.r.id))latest.set(key,{r,time});
 }
 const current=[...latest.values()].map(t=>t.r);
 if(current.some(r=>r.state==='CHANGES_REQUESTED'))block('Permintaan perubahan masih terbuka.');
 const approved=current.filter(r=>r.state==='APPROVED'&&eligible(r)&&r.commit_id===head&&
   r.user.login.toLowerCase()!==pr.user.login.toLowerCase());
 const existing=approved.find(r=>complete(r.body));
 return {existing:existing?.id??null,approved:approved.length>0,author:pr.user.login};
}
export function checkReading(x,nonce,id,now=Date.now()){
 const fields=['version','nonce','head','examinerId','observed','environment','decision','status','expired','eventCount','archiveCount',...facts];
 if(!exact(x,fields)||x.version!==1||x.head!==head||x.environment!=='CST-DEV'||x.nonce!==nonce||
   !/^[a-f0-9]{64}$/.test(nonce)||!Number.isSafeInteger(id)||id<1||x.examinerId!==String(id)||
   x.decision!=='HOLD'||x.status!=='RUNNING'||x.expired!==true||x.eventCount!==2||x.archiveCount!==8||!valuesMatch(x))
  block('Akses pemeriksa atau bukti DEV tidak cocok. Tidak ada persetujuan.');
 const t=Date.parse(x.observed);
 if(!Number.isFinite(t)||new Date(t).toISOString()!==x.observed||!Number.isFinite(now)||t>now+1000||now-t>15000)
  block('Hasil pembacaan sudah kedaluwarsa.');
 return Object.freeze(Object.fromEntries(facts.map(k=>[k,x[k]])));
}
function command(bin,args,input,limit=2500000){
 const env=bin==='gh'?{...process.env,GH_PROMPT_DISABLED:'1',GH_NO_UPDATE_NOTIFIER:'1',GH_DEBUG:''}:
  Object.fromEntries(['PATH','HOME','USER','USERPROFILE','SystemRoot','WINDIR','SSH_AUTH_SOCK'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
 return execFileSync(bin,args,{encoding:'utf8',shell:false,input,timeout:20000,maxBuffer:limit,
   stdio:['pipe','pipe','pipe'],env});
}
function github(path,post){
 const args=['api','--hostname','github.com','-H','Accept: application/vnd.github+json',
  '-H','X-GitHub-Api-Version: 2022-11-28','--method',post?'POST':'GET',path];
 if(post)args.push('--input','-');
 try{return JSON.parse(command('gh',args,post?JSON.stringify(post):undefined))}
 catch{block(post?'Hasil pengiriman belum pasti. Periksa GitHub dan jangan kirim ulang.':'GitHub tidak dapat dibaca. Periksa akses GitHub CLI.')}
}
function current(){
 return inspect({pr:github(api+'/pulls/447'),reviews:github(api+'/pulls/447/reviews?per_page=100'),
   checks:github(api+'/commits/'+head+'/check-runs?filter=latest&per_page=100')});
}
function actor(author){
 const me=github('user');
 if(!login(me?.login)||me.type!=='User'||me.login.toLowerCase()===author.toLowerCase()||
   !Number.isSafeInteger(me.id)||me.id<=0)block('Gunakan akun pemeriksa independen yang berwenang.');
 const permission=github(api+'/collaborators/'+me.login+'/permission');
 if(permission.user?.id!==me.id||!['admin','write','maintain','triage','read'].includes(permission.permission))
  block('Akses pemeriksa ke repositori belum terverifikasi.');
 return me;
}
function read(id){
 const nonce=randomBytes(32).toString('hex');
 let x;
 try{
  // A pre-approved, forced read-only command. No shell, executable input,
  // remote path, GitHub login or database locator is provided by the user.
  const raw=command('ssh',['-T','-o','StrictHostKeyChecking=yes','-o','BatchMode=yes',
   '-o','ForwardAgent=no','-o','ClearAllForwardings=yes','-o','ForwardX11=no',
   'cst-dev-review-447','b00106-review-read'],nonce+'\n',8192);
  x=JSON.parse(raw);
 }catch{block('Jalur baca independen belum tersedia atau bukti tidak lengkap. Observer tidak diaktifkan oleh alat.')}
 return {data:checkReading(x,nonce,id),at:x.observed};
}
function done(id){console.log('Bukti sudah tercatat. Tidak perlu mengulang review.\n'+url+'#pullrequestreview-'+id)}
async function run(){
 const mode=process.argv[2]??'--status';
 if(!['--status','--review'].includes(mode)||process.argv.length>3)block('Gunakan --status atau --review.');
 if(mode==='--review'&&(!process.stdin.isTTY||!process.stdout.isTTY||process.env.CI!==undefined||
   process.env.NODE_TEST_CONTEXT!==undefined||process.geteuid?.()===0))
  block('Hanya pemeriksa di terminal pribadi interaktif yang dapat menyetujui.');
 const state=current();
 if(state.existing)return done(state.existing);
 console.log('PR #447 · '+head.slice(0,8)+' · CI lulus · '+(state.approved?'Kode disetujui':'Review kode belum tercatat'));
 if(mode==='--status'){
  console.log('Bukti independen belum lengkap. Tidak ada permintaan review yang dikirim.');return;
 }
 const me=actor(state.author),first=read(me.id);
 console.log('\nPemeriksa @'+me.login+' · CST-DEV · '+first.at+'\n'+url+'/files');
 console.log('Arsip 8/8 cocok, jurnal cocok, tugas RUNNING kedaluwarsa, dua peristiwa asli dan konfirmasi V4 cocok.');
 for(const key of facts)console.log(key.padEnd(26)+first.data[key]);
 console.log('\nHanya pencatatan administratif RUNNING → FAILED. Riwayat dan masa sewa tetap.');
 console.log('Asal native belum terverifikasi. Tanpa eksekusi, ACK, akses baru, merge atau rilis.');
 console.log('Persetujuan akan dipublikasikan ke GitHub atas nama Anda beserta hash dan ID kasus.');
 const rl=createInterface({input:process.stdin,output:process.stdout});
 let answer;
 try{answer=await rl.question('Jika Anda sendiri sudah memeriksa kode, arsip dan ledger serta setuju, ketik SETUJU 447. Enter membatalkan. ',{signal:AbortSignal.timeout(300000)})}
 finally{rl.close()}
 if(answer!=='SETUJU 447')return console.log('Dibatalkan. Tidak ada review yang dikirim.');
 const final=current();
 if(final.existing)return done(final.existing);
 const again=actor(final.author);
 if(again.id!==me.id||again.login!==me.login)block('Akun pemeriksa berubah.');
 const second=read(me.id);
 if(facts.some(k=>first.data[k]!==second.data[k]))block('Bukti berubah saat ditinjau.');
 // Serialize the examiner's explicit decision only here. Never emit a
 // reusable JSON template or derive a positive decision from a blank review.
 const statement={kind,...second.data,independentlyExaminedArchiveAndLedger:true,
   nativeOriginAuthenticated:false,decision,grantsClaim:false,grantsExecution:false,grantsAck:false,grantsResult:false};
 const body=JSON.stringify(statement);
 if(!complete(body))block('Format pernyataan tidak cocok.');
 const submitted=github(api+'/pulls/447/reviews',{commit_id:head,event:'APPROVE',body});
 if(!Number.isSafeInteger(submitted?.id)||submitted.id<1||submitted.user?.id!==me.id||
   submitted.user.login!==me.login||!eligible(submitted)||submitted.state!=='APPROVED'||
   submitted.commit_id!==head||submitted.body!==body)
  block('GitHub belum mengonfirmasi review secara lengkap. Periksa riwayat sebelum melanjutkan.');
 console.log('GitHub mencatat review. Keputusan Owner dan tindakan DEV tetap terpisah.\n'+url+'#pullrequestreview-'+submitted.id);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 run().catch(e=>{console.error('HOLD · '+(e instanceof Stop?e.message:'Pemeriksaan terhenti. Periksa GitHub sebelum mencoba kembali.'));process.exitCode=1});
}
