export function isB00106SuccessorLiveEnabled(env?:NodeJS.ProcessEnv):boolean;
export function isB00106SuccessorLifecycleEnabled():boolean;
export function successorReviewSettings():Readonly<{prNumber:number;candidateSha:string;expectedMergeSha:string}>;

export function successorReleaseRequested(env?:NodeJS.ProcessEnv):boolean;
export function successorReleaseConfigured(env:NodeJS.ProcessEnv):boolean;

export function isB00106SuccessorExecutionEnabled():boolean;
