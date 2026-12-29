export interface Issue1947PreconsentRuntimePorts {
  expectedOwnerId:number;
  expectedHubOwnerId:string;
  expectedOwnerEmail:string;
  bundleDigestSha256:string;
  secretBase64url:string;
  store:unknown;
  sendOtp:(email:string,otp:string,scope:unknown)=>Promise<{ok:boolean}>;
  verifyCurrentGithubReview:(scope:unknown)=>Promise<boolean>;
}
export function createIssue1947Phase0PreconsentRuntimePorts(args?:{
  env?:NodeJS.ProcessEnv;
}):Promise<Issue1947PreconsentRuntimePorts|null>;
