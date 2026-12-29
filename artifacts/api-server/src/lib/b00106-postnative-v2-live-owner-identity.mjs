// CST-DEV B001-06: match the real, provider-validated Google identity to
// the already-signed app JWT and a unique currently active database profile.
// The caller MUST use requireAuth and Supabase Auth getUser(accessToken).
// This pure matcher cannot authenticate inputs or issue Owner consent.
// No signer, nonce, claim, lease, worker, result or ACK is issued.
import {hasRecentVerifiedGpt02DevGoogleOperator} from './gpt02-google-auth-gate.mjs';

const deny=reason=>{throw Error('B00106_V2_OWNER_LIVE_IDENTITY_'+reason)};
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const email=value=>typeof value==='string'?value.trim().toLowerCase():'';

export function inspectB00106V2LiveOwnerIdentity({
 signedAppUser,liveSupabaseUser,activeDbUser,verifiedGoogleAt,
 nowMs=Date.now(),env=process.env
}={}){
 if(!Number.isSafeInteger(nowMs)||nowMs<0||
   !hasRecentVerifiedGpt02DevGoogleOperator(signedAppUser,env,nowMs))
  deny('FRESH_SIGNED_APP_SESSION_REQUIRED');
 if(signedAppUser.companyId!=='default'&&signedAppUser.companyId!==null)
  deny('WRONG_COMPANY');
 if(!liveSupabaseUser||!uuid.test(liveSupabaseUser.id??'')||
    liveSupabaseUser.id.toLowerCase()!==signedAppUser.authSupabaseId.toLowerCase()||
    !liveSupabaseUser.email_confirmed_at||
    email(liveSupabaseUser.email)!==email(signedAppUser.email))
  deny('SUPABASE_UID_OR_EMAIL_MISMATCH');
 // The external caller must check getUser(accessToken), Google AMR and
 // identities before supplying verifiedGoogleAt. A linked provider alone
 // cannot produce this value.
 if(!Number.isSafeInteger(verifiedGoogleAt)||
    verifiedGoogleAt>nowMs+30000||nowMs-verifiedGoogleAt>600000||
    Math.abs(verifiedGoogleAt-signedAppUser.authVerifiedAt)>90000)
  deny('FRESH_GOOGLE_OAUTH_EVENT_MISMATCH');
 if(!activeDbUser||activeDbUser.isActive!==true||
    activeDbUser.loginStatus!=='active'||
    activeDbUser.role!=='super_admin'||
    String(activeDbUser.id)!==String(signedAppUser.id)||
    email(activeDbUser.email)!==email(signedAppUser.email)||
    activeDbUser.companyId!==signedAppUser.companyId)
  deny('CURRENT_OWNER_DATABASE_PROFILE_MISMATCH');
 return Object.freeze({
  kind:'B00106_V2_LIVE_OWNER_IDENTITY_FIELDS_PRECHECK',
  signedAppJwtClaimsMatched:true,
  providerIdentityFieldsMatched:true,
  currentDbOwnerFieldsMatched:true,
  recentGoogleOAuthEventMatched:true,
  // Never treat caller-supplied objects as authenticated proof.
  providerResponseAuthenticatedByThisModule:false,
  ownerSessionAuthenticated:false,
  consentRecorded:false,signerInvoked:false,
  independentDbAuthenticated:false,producerCasAuthenticated:false,
  grantsClaim:false,grantLease:false,grantsExecution:false,
  grantsResult:false,grantsAck:false,writesPerformed:0,
  releaseDecision:'NO_GO_V2_COMMAND_BOUND_OWNER_CONSENT_REQUIRED'
 });
}
