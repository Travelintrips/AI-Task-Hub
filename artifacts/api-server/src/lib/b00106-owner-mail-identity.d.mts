import type {
 B00106V2SignedOwner,
 B00106V2ExternalIdentity,
 B00106V2ActiveOwner
} from './b00106-postnative-v2-live-owner-identity.mjs';
export function bindB00106OwnerMailRecipient(input?:{
 signedAppUser?: B00106V2SignedOwner | null;
 liveSupabaseUser?: B00106V2ExternalIdentity | null;
 activeDbUser?: B00106V2ActiveOwner | null;
 verifiedGoogleAt?: number | null;
 nowMs?: number;
 env?: NodeJS.ProcessEnv;
}):Readonly<{
 kind:'B00106_SINGLE_OWNER_MAIL_RECIPIENT_FIELDS_PRECHECK';
 verifiedOwnerEmail:string;
 emailMatchedAcrossJwtProviderAndDatabase:true;
 independentlyAuthenticatedByThisModule:false;
 emailSent:false;
 otpIssueReserved:false;
 otpConsumed:false;
 ownerApprovalRecorded:false;
 grantsClaim:false;
 grantsAck:false;
 releaseDecision:'NO_GO_OWNER_MAIL_AUTHENTICATED_HOST_NOT_BOUND';
}>;
