import net from 'node:net';
const paths={writer:'/run/gpt02-prepare/writer.sock',owner:'/run/gpt02-prepare/owner.sock',issuer:'/run/gpt02-prepare/issuer.sock',grant:'/run/gpt02-prepare/grant.sock'};
const deny=x=>{throw Error('GPT02_RPC_'+x)};
function send(role,operation,payload){
 if(process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||process.env.GPT02_PREPARE_OPERATIONAL_ENABLED!=='true')deny('DISABLED');
 const allow={writer:['record'],owner:['sign'],issuer:['sign'],grant:['issue']};
 if(!paths[role]||!allow[role].includes(operation))deny('SCOPE');
 const body=JSON.stringify({operation,payload})+'\n';if(Buffer.byteLength(body)>8192)deny('SIZE');
 return new Promise((resolve,reject)=>{const s=net.createConnection(paths[role]);let buf='',done=false;
 const end=(e,v)=>{if(done)return;done=true;s.destroy();e?reject(e):resolve(v)};
 s.setTimeout(9000,()=>end(Error('GPT02_RPC_TIMEOUT_NO_RETRY')));
 s.on('connect',()=>s.end(body));
 s.on('data',d=>{buf+=d.toString();if(Buffer.byteLength(buf)>8192)return end(Error('GPT02_RPC_RESPONSE_SIZE'));if(buf.includes('\n')){if(!buf.endsWith('\n')||buf.indexOf('\n')!==buf.length-1)return end(Error('GPT02_RPC_FRAMING'));try{const v=JSON.parse(buf);if(v.error)return end(Error('GPT02_RPC_DENIED'));end(null,v)}catch(e){end(e)}}});
 s.on('error',e=>end(e));
 });
}
export const createWriterRpcPort=()=>async op=>op(async(operation,args)=>{if(operation!=='record'||!Array.isArray(args)||args.length!==5)deny('WRITER_OP');return send('writer','record',args)});
export const ownerSign=claims=>send('owner','sign',{claims});
export const issuerSign=envelope=>send('issuer','sign',{envelope});
export const issueGrant=envelope=>send('grant','issue',{envelope});
