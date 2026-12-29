export const PURPOSE: string, ORIGIN: string, HOST: string, PROJECT: string, LOGIN: string, RECEIVER_LOGIN: string;
export const SHA: RegExp, UUID4: RegExp, HEX64: RegExp, UUID: RegExp;
export function exactBody(value:unknown, keys:string[]):value is Record<string,unknown>;
export function taskId(value:unknown):boolean;
export function exactTime(value:unknown):boolean;
export function configuredScope(env:NodeJS.ProcessEnv,hostname:string,buildSha:string|undefined):boolean;
export function dedicatedDbConfig(env:NodeJS.ProcessEnv,role:'hub'|'receiver'):import('pg').ClientConfig|null;
export function verifiedDedicatedReceiver(env:NodeJS.ProcessEnv,header:unknown):'UNCONFIGURED'|'DENIED'|'VERIFIED';
export const GITHUB_OWNER_PREFIX: string;
export function validHubApprover(value:unknown,proof?:string):boolean;
export function assertSingleton(row:unknown,buildSha:string,ownerProof?:string):Record<string,any>;
export function verifySourceSnapshot(row:unknown,expectedJobId:string,expectedTaskId:number,expectedResultId:string,buildSha:string,coreSha:string,ownerProof?:string):{jobId:string;hubTaskId:number;resultId:string;sourceDigest:string;exitEvidenceRef:string};
export function verifySignedExit(row:Record<string,any>,env:NodeJS.ProcessEnv):{exitEvidenceRef:string;exitSignatureVerified:true};

