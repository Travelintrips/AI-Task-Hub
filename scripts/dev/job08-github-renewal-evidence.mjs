// Root-only read-only CLI. Merely obtaining evidence never registers a job.
import {open} from 'node:fs/promises';
import {constants as FS} from 'node:fs';
import {readJob08GithubRenewalReview} from '../../artifacts/api-server/src/lib/job08-github-renewal-review.mjs';
const PATH='/etc/job08-dev-supervisor/github-renewal-consent.json';
async function main(){
 if(process.geteuid?.()!==0||process.argv.length!==2||process.env.APP_ENV!=='development'||process.env.NODE_ENV!=='development')throw Error('JOB08_GITHUB_CUSTODY_REQUIRED');
 const f=await open(PATH,FS.O_RDONLY|FS.O_NOFOLLOW);
 let m;
 try{
  const s=await f.stat();
  if(!s.isFile()||s.uid!==0||s.gid!==0||s.nlink!==1||(s.mode&0o777)!==0o400||s.size<32||s.size>4096)throw Error('JOB08_GITHUB_MANIFEST_CUSTODY');
  m=JSON.parse(await f.readFile('utf8'));
 }finally{await f.close();}
 if(!m||Object.keys(m).sort().join(',')!=='approvalHead,expected,prNumber')throw Error('JOB08_GITHUB_MANIFEST_KEYS');
 const p=await readJob08GithubRenewalReview(m);
 console.log(JSON.stringify(p));
 console.log('JOB08_GITHUB_RENEWAL_EVIDENCE_PASS_NO_MUTATION_NO_LAUNCH');
}
main().catch(e=>{console.error(/^JOB08_GITHUB_[A-Z_]+$/.test(e?.message??'')?e.message:'JOB08_GITHUB_EVIDENCE_HOLD');process.exitCode=1;});
