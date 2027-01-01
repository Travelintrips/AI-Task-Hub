// Candidate only: fail closed before any credential payload is opened.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url);
function deny(){throw Error("TASK200_PROCESS_CONTAINMENT_REQUIRED")}
export function assertTask200ProcessNoDump(){
 if(process.platform!=='linux')deny();
 // Relative to this trusted deployment artifact, never a caller-selected path.
 const guard=require('./task200-process-guard.node');
 if(guard.enforce()!==0)deny();
}
export function assertTask200ProcessContainment(){
 assertTask200ProcessNoDump();
 const cg=readFileSync('/proc/self/cgroup','utf8');
 const match=/^0::(\/[^\n]*)\n$/.exec(cg);
 if(!match||match[1].split('/').some(p=>p==='.'||p==='..'))deny();
 const path='/sys/fs/cgroup'+(match[1]==='/'?'':match[1]);
 if(readFileSync(path+'/memory.swap.max','utf8')!=='0\n'||
    readFileSync(path+'/memory.swap.current','utf8')!=='0\n')deny();
}
