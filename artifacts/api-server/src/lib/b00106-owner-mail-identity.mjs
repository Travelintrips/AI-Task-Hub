// B001-06 CST-DEV: bind one Owner email recipient to the same source
// used by the authenticated Google operator-identity preflight route.
// The ROUTE (not this function) must authenticate requireAuth JWT, perform
// Supabase getUser(accessToken) and load a unique active database user.
// Never accept a browser-provided email or treat this as authorization to send.
import {inspectB00106V2LiveOwnerIdentity} from './b00106-postnative-v2-live-owner-identity.mjs';
const deny=x=>{throw Error('B00106_OWNER_MAIL_IDENTITY_'+x)};
const email=x=>typeof x==='string'?x.trim().toLowerCase():'';
const valid=x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x.length<=254;
export function bindB00106OwnerMailRecipient({
 signedAppUser,liveSupabaseUser,activeDbUser,verifiedGoogleAt,
 nowMs=Date.now(),env=process.env
}={}){
 const identity=inspectB00106V2LiveOwnerIdentity({
  signedAppUser,liveSupabaseUser,activeDbUser,verifiedGoogleAt,nowMs,env
 });
 if(identity.kind!=='B00106_V2_LIVE_OWNER_IDENTITY_FIELDS_PRECHECK'||
    identity.ownerSessionAuthenticated!==false||
    identity.grantsClaim!==false)
  deny('IDENTITY_PRECHECK_UNEXPECTED');
 const recipient=email(activeDbUser?.email);
 if(!valid(recipient)||email(signedAppUser.email)!==recipient||
    email(liveSupabaseUser.email)!==recipient||
    activeDbUser.email!==recipient||
    signedAppUser.id!==activeDbUser.id)
  deny('OWNER_CANONICAL_EMAIL_MISMATCH');
 return Object.freeze({
  kind:'B00106_SINGLE_OWNER_MAIL_RECIPIENT_FIELDS_PRECHECK',
  verifiedOwnerEmail:recipient,
  // Only the caller's actual network and requireAuth checks can prove
  // that these input objects came from trusted sources.
  emailMatchedAcrossJwtProviderAndDatabase:true,
  independentlyAuthenticatedByThisModule:false,
  emailSent:false,otpIssueReserved:false,otpConsumed:false,
  ownerApprovalRecorded:false,grantsClaim:false,grantsAck:false,
  releaseDecision:'NO_GO_OWNER_MAIL_AUTHENTICATED_HOST_NOT_BOUND'
 });
}
