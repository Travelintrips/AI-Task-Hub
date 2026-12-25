// One-shot stdin/stdout protocol, no raw signing operation, no worker or timer.
// The authorized caller must route output into a protected handoff, not logs.
import {createServiceSigner,createServiceGrantIssuer} from './operational-flow.mjs';
async function main(){
 const kind=process.argv[2];
 if(process.argv.length!==3||!['owner','issuer','grant'].includes(kind))throw Error('SCOPE');
 const action=kind==='grant'?createServiceGrantIssuer():createServiceSigner(kind);
 let size=0;const chunks=[];
 for await(const chunk of process.stdin){size+=chunk.length;if(size>8192)throw Error('SIZE');chunks.push(chunk)}
 const value=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 process.stdout.write(JSON.stringify(await action(value))+'\n');
}
main().catch(()=>{process.stderr.write('PREP_OPERATIONAL_DENIED_OR_UNKNOWN_NO_RETRY\n');process.exitCode=1});
