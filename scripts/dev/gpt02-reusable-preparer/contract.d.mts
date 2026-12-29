export interface PrepareOnlyClaims {
 readonly v:1;
 readonly environment:"DEV";
 readonly project:"xssrfshdrtdfupgqwfdw";
 readonly purpose:"prepare-only";
 readonly companyId:"default";
 readonly taskId:number;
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
export function canonicalPrepareOnlyClaims(claims:PrepareOnlyClaims):string;
export function signingBytes(claims:PrepareOnlyClaims,kind:"owner"|"issuer"):Buffer;
