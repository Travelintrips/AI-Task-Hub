import { Router } from "express";
import { timingSafeEqual } from "node:crypto";
import { Pool } from "pg";
type Env = NodeJS.ProcessEnv;
type Reservation = { revision: string; clearance: string; action: string; key: string };
type Authority = { read:()=>Promise<unknown>; reserve:(r:Reservation)=>Promise<unknown> };
const actions=new Set(["consolidate-runtime-entries","official-review","controlled-dev-release","new-runtime-acceptance"]);
const sha=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
function enabled(e:Env){return e.CST_SOP198_COORDINATION_QA==="1"&&e.APP_ENV==="development"&&e.NODE_ENV!=="production"&&
 e.AI_DEV_SAFE_WORKERS_ENABLED==="false"&&e.AI_DISPATCHER_ENABLED==="false"&&e.AI_PRODUCTION_WORKERS_ENABLED==="false";}
function tokenMatches(header:unknown,token:string){if(typeof header!=="string")return false;const a=Buffer.from(header),b=Buffer.from("Bearer "+token);return a.length===b.length&&timingSafeEqual(a,b);}
function createAuthority(e:Env):Authority|null {
 if(e.CST_SOP198_QA_DB_HOST!=="qa-db"||e.CST_SOP198_QA_DB_USER!=="qa_sop198_login"||!sha.test(e.CST_SOP198_QA_DB_PASSWORD??""))return null;
 const pool=new Pool({host:"qa-db",user:"qa_sop198_login",password:e.CST_SOP198_QA_DB_PASSWORD,database:"postgres",port:5432,max:1,
 connectionTimeoutMillis:3000,statement_timeout:3500,allowExitOnIdle:true,idleTimeoutMillis:2000});
 return {read:async()=>{const r=await pool.query("SELECT sop198_qa.read_authority() AS result");return r.rows[0]?.result;},
 reserve:async q=>{const r=await pool.query("SELECT sop198_qa.reserve_next($1::text,$2::uuid,$3::text,$4::text) AS result",[q.revision,q.clearance,q.action,q.key]);return r.rows[0]?.result;}};
}
// Disposable authority only: never maps to shared pool, generic work claim or dispatcher.
export function createSop198CoordinationQaRouter(e:Env=process.env,injected?:Authority){
 const router=Router();let authority:Authority|null|undefined;
 const prefix="/ai-tasks/198/sop-native-coordination-qa";
 router.use(prefix,(req,res,next)=>{
   res.set("Cache-Control","no-store");
   if(!enabled(e)){res.status(404).json({error:"NOT_FOUND"});return;}
   if(!req.secure){res.status(403).json({error:"TLS_REQUIRED"});return;}
   const t=e.CST_SOP198_QA_TOKEN??"";
   if(!/^[a-f0-9]{64,128}$/.test(t)){res.status(503).json({error:"QA_AUTHORITY_UNAVAILABLE"});return;}
   if(!tokenMatches(req.headers.authorization,t)){res.status(401).json({error:"AUTH_REQUIRED"});return;}
   authority??=injected??createAuthority(e);
   if(!authority){res.status(503).json({error:"QA_AUTHORITY_UNAVAILABLE"});return;}next();
 });
 router.get(prefix+"/status",async(_req,res)=>{try{res.json(await authority!.read());}catch{res.status(503).json({error:"QA_AUTHORITY_UNAVAILABLE"});}});
 router.post(prefix+"/reserve",async(req,res)=>{
  const b=req.body as Record<string,unknown>|null;
  if(!b||typeof b!=="object"||Array.isArray(b)||Object.keys(b).sort().join(",")!=="action,clearance,revision"||
   typeof b.action!=="string"||!actions.has(b.action)||typeof b.revision!=="string"||!sha.test(b.revision)||
   typeof b.clearance!=="string"||!uuid.test(b.clearance)){res.status(400).json({error:"FIELDS_DENIED"});return;}
  try{const x=await authority!.reserve({revision:b.revision,clearance:b.clearance,action:b.action,key:"sop198:"+b.revision+":"+b.action});
   if(!x||typeof x!=="object"){res.status(503).json({error:"QA_AUTHORITY_UNAVAILABLE"});return;}
   const result=x as Record<string,unknown>;res.status(result.accepted===true?200:409).json(result);
  }catch{res.status(503).json({error:"RESERVATION_UNCERTAIN_RECONCILE_ONLY"});}
 });
 return router;
}
export default createSop198CoordinationQaRouter();
