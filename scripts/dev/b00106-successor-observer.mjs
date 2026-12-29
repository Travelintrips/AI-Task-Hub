// DEV-only independent readback through the existing pinned observer connector.
// No new role, credential, write port, dispatch, HTTP mount, or worker authority.
import {connectAuthenticatedB00106ObserverClient} from './b00106-postnative-direct-reader.mjs';
import {readSuccessorObserverSnapshot,readSuccessorReservationFromScopedObserver}
 from '../../artifacts/api-server/src/lib/b00106-successor-reservation.mjs';
function gate(){
 if(process.env.NODE_ENV!=='development'||process.env.APP_ENV!=='development'||
  process.env.B00106_SUCCESSOR_OBSERVER_ENABLED!=='true'||
  process.env.AI_TASK_DEV_B00106_POSTNATIVE_CLAIM_ENABLED!=='false'||
  process.env.NODE_TEST_CONTEXT!==undefined)
  throw Error('B00106_SUCCESSOR_OBSERVER_DEFAULT_OFF');
}
async function observe(read){
 gate();
 const client=await connectAuthenticatedB00106ObserverClient();
 try{
  const proof=await read(client);
  if(proof.scopePolicyVerified!==true||proof.grantsClaim!==false||
   proof.grantsExecution!==false||proof.grantsAck!==false)
   throw Error('B00106_SUCCESSOR_OBSERVER_PROOF_INVALID');
  return Object.freeze({...proof,observerTransportAuthenticated:true,
   independentDbAuthenticated:true,grantsClaim:false,grantsExecution:false,grantsAck:false});
 }finally{await client.end()}
}
export const readAuthenticatedB00106SuccessorSnapshot=()=>observe(client=>readSuccessorObserverSnapshot({client}));
export const readAuthenticatedB00106SuccessorReservation=({plan,receiptId}={})=>
 observe(client=>readSuccessorReservationFromScopedObserver({client,plan,receiptId}));
