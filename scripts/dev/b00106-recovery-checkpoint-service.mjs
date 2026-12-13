// Fixed read-only socket service. Existing systemd observer connector is the
// sole DB connection; no request parameters, credentials, raw events or writes.
import {createServer} from 'node:http';
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {readB00106RecoveryCurrentCheckpoint} from './b00106-recovery-current-checkpoint.mjs';
import {readSuccessorHostCheckpoint} from './b00106-successor-host-checkpoint.mjs';
import {readSuccessorRootReceiver} from './b00106-successor-root-receiver.mjs';
const SOCKET='/run/cst-b00106-recovery/read.sock';
if(process.platform!=='linux'||process.geteuid?.()!==0||
 process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
 process.env.B00106_LINUX_FIXED_DB_ADAPTER_ENABLED!=='true'||
 process.env.B00106_RECOVERY_CHECKPOINT_SERVICE_ENABLED!=='true')
 throw Error('B00106_RECOVERY_CHECKPOINT_SERVICE_DEFAULT_OFF');
let busy=false;
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('Content-Type','application/json');
 const enabled=process.env.B00106_SUCCESSOR_CHECKPOINT_SERVICE_ENABLED==='true';
 const successor=req.url==='/v1/successor-checkpoint'&&enabled;
 const receiver=enabled&&['/v1/successor-receiver','/v1/successor-final-readback'].includes(req.url);
 if(req.method!=='GET'||(!successor&&!receiver&&req.url!=='/v1/checkpoint')||req.headers['content-length']||req.headers['transfer-encoding']){
  res.writeHead(404);res.end('{"error":"NOT_FOUND"}');return
 }
 if(busy){res.writeHead(503);res.end('{"error":"BUSY"}');return}
 busy=true;let c;
 try{
  let proof;
  if(successor)proof=await readSuccessorHostCheckpoint();
  else if(receiver)proof=await readSuccessorRootReceiver({terminal:req.url==='/v1/successor-final-readback'});
  else{c=await connectAuthenticatedB00106ObserverClient();proof=await readB00106RecoveryCurrentCheckpoint({client:c})}
  res.writeHead(200);res.end(JSON.stringify(proof));
 }catch{res.writeHead(503);res.end('{"error":"CHECKPOINT_UNAVAILABLE"}')}
 finally{if(c)await c.end().catch(()=>{});busy=false}
});
server.requestTimeout=10000;server.headersTimeout=5000;server.keepAliveTimeout=1000;
// The systemd socket creates the root-owned socket and controls its mode.
if(process.env.LISTEN_FDS!=='1'||Number(process.env.LISTEN_PID)!==process.pid)
 throw Error('B00106_RECOVERY_CHECKPOINT_SOCKET_ACTIVATION_REQUIRED');
server.listen({fd:3});
