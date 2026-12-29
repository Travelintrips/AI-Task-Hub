export interface Task200PrepareOnlyClaims {
 readonly v:1;
 readonly environment:"DEV";
 readonly project:"xssrfshdrtdfupgqwfdw";
 readonly purpose:"prepare-only";
 readonly companyId:"default";
 readonly taskId:200;
 readonly picId:number;
 readonly picAuditId:number;
 readonly instructionSha256:string;
 readonly ownerSubject:string;
 readonly requestId:string;
 readonly grantId:string;
 readonly nonceDigest:string;
 readonly issuedAtMs:number;
 readonly expiresAtMs:number;
}
export interface OwnerSignatureEnvelope {
 readonly claims:Task200PrepareOnlyClaims;
 readonly ownerSignature:string;
}
export interface DualSignatureEnvelope extends OwnerSignatureEnvelope {
 readonly issuerSignature:string;
}
export interface GrantIssueReceipt {
 readonly grantIssued:boolean;
 readonly grantId:string;
 readonly claimsSha256:string;
 readonly prepared:false;
 readonly dispatchPermitted:false;
 readonly finalAckVerified:false;
}
export function createWriterRpcPort(): <T>(operation:(call:(name:string,args:unknown[])=>Promise<unknown>)=>Promise<T>)=>Promise<T>;
export function ownerSign(claims:Task200PrepareOnlyClaims):Promise<OwnerSignatureEnvelope>;
export function issuerSign(envelope:OwnerSignatureEnvelope):Promise<DualSignatureEnvelope>;
export function issueGrant(envelope:DualSignatureEnvelope):Promise<GrantIssueReceipt>;
