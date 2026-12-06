import type {B00106V2SignedOwner} from './b00106-postnative-v2-live-owner-identity.mjs';
export function issueB00106OwnerHttpCsrf(input?:{
 authorization?:string;
 appUser?:B00106V2SignedOwner|null;
 env?:NodeJS.ProcessEnv;
}):string;
export function inspectB00106OwnerIssueHttpRequest(input?:{
 method?:string;
 headers?:Record<string,string|undefined>;
 body?:unknown;
 appUser?:B00106V2SignedOwner|null;
 env?:NodeJS.ProcessEnv;
}):Readonly<{
 googleAccessToken:string;
 ownerAppUserId:number|string;
 command:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1';
 authProviderValidatedByThisGuard:false;
 csrfBoundToSessionByThisGuard:true;
 mailSent:false;
 otpIssued:false;
 ownerApproved:false;
 grantsClaim:false;
 releaseDecision:'NO_GO_GOOGLE_AND_REVIEW_NOT_BOUND';
}>;
