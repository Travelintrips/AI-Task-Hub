// Internal orchestration only. Production supplies the existing authenticated
// observation, consent and atomic writer callbacks; this module admits no proof,
// opens no database connection, and cannot grant execution or ACK.
export async function reconcileBlockedReservationOnce({reserve,observe,match,readConsent,writeOnce}){
 const observation=await observe();
 const {checkpoint}=observation;
 if(checkpoint.replacementAbsenceVerified===false)return match(observation);
 if(checkpoint.replacementAbsenceVerified!==true)throw Error('B00106_RECOVERY_RUNTIME_REPLACEMENT_VISIBILITY_REQUIRED');
 if(!reserve)return null;
 const consent=await readConsent(checkpoint);
 let committed;
 try{committed=await writeOnce(consent,observation)}
 catch(error){
  // A failed or uncertain write can only be reconciled by an independent
  // authenticated observation. Never attempt a second write here.
  try{return match(await observe())}catch{throw error}
 }
 return match(await observe(),committed);
}

// Closing remains best-effort, as in the previous outer finally. Close the
// reader before starting a writer; close the writer before independent readback.
export async function withClosedClient(connect,operation){
 const client=await connect();
 try{return await operation(client)}
 finally{try{await client.end()}catch{}}
}
