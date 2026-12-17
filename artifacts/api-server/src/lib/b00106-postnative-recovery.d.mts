export const POSTNATIVE_CUSTODIAN:string;
export const POSTNATIVE_OWNER:string;
export const POSTNATIVE_REFRESH_CUSTODIAN:string;
export const POSTNATIVE_REFRESH_OWNER:string;
export const POSTNATIVE_RUN:string;
export const POSTNATIVE_SOURCE:string;
export const POSTNATIVE_IMMUTABLE:Readonly<{
 instructionSha256:string;intentSha256:string;stdoutSha256:string;captureSha256:string;
 receiptSha256:string;originalSha256:string;qaArtifactSha256:string;
 protectedReadbackSha256:string;retry1JournalSha256:string;postnativeJournalSha256:string;
}>;
export function enabledPostnative(env:Record<string,string|undefined>):boolean;
export function basePostnative(row:any,events:any[],at:number,opts?:{allowUnexpired?:boolean}):{
 first:any;third:any;oldEvents:any[];oldFenceSha256:string;
};
export function postnativeCustodianIntent(row:any,events:any[],body:any,at:number):{
 first:any;third:any;oldFenceSha256:string;attestation:Record<string,string>;
};
export function postnativeOwnerIntent(row:any,events:any[],body:any,at:number):{
 first:any;third:any;oldFenceSha256:string;custodian:any;
};
export function postnativeRefreshCustodianIntent(row:any,events:any[],body:any,at:number):{
 first:any;third:any;oldFenceSha256:string;old:{custodian:any;owner:any};
 attestation:Record<string,string>;
};
export function postnativeRefreshOwnerIntent(row:any,events:any[],body:any,at:number):{
 first:any;third:any;oldFenceSha256:string;old:{custodian:any;owner:any};
 custodian:any;
};
export function postnativeClaimIntent(row:any,events:any[],body:any,at:number):{
 first:any;third:any;oldFenceSha256:string;oldLeaseToken:string;custodian:any;owner:any;
};
export function postnativeReadiness(row:any,events:any[],at:number):{
 enabled:boolean;readiness:string;bridgeJobId:string;thirdClaimReceiptId?:string;
 custodianReceiptId?:string;previousOwnerReceiptId?:string;evidenceSha256?:string;
};
