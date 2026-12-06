/** Structural comparison only: requires verified getUser + requireAuth by caller. */
export interface B00106V2SignedOwner {
  id: number | string;
  email: string;
  role: string;
  companyId: string | null;
  authSource?: string;
  authSupabaseId?: string;
  authVerifiedAt?: number;
}
export interface B00106V2ExternalIdentity {
  id: string;
  email?: string;
  email_confirmed_at?: string;
}
export interface B00106V2ActiveOwner {
  id: number | string;
  email: string | null;
  role: string;
  companyId: string | null;
  isActive: boolean | null;
  loginStatus: string | null;
}
export function inspectB00106V2LiveOwnerIdentity(input?:{
  signedAppUser?: B00106V2SignedOwner | null;
  liveSupabaseUser?: B00106V2ExternalIdentity | null;
  activeDbUser?: B00106V2ActiveOwner | null;
  verifiedGoogleAt?: number | null;
  nowMs?: number;
  env?: NodeJS.ProcessEnv;
}):Readonly<{
  kind: 'B00106_V2_LIVE_OWNER_IDENTITY_FIELDS_PRECHECK';
  signedAppJwtClaimsMatched: true;
  providerIdentityFieldsMatched: true;
  currentDbOwnerFieldsMatched: true;
  recentGoogleOAuthEventMatched: true;
  providerResponseAuthenticatedByThisModule: false;
  ownerSessionAuthenticated: false;
  consentRecorded: false;
  signerInvoked: false;
  independentDbAuthenticated: false;
  producerCasAuthenticated: false;
  grantsClaim: false;
  grantLease: false;
  grantsExecution: false;
  grantsResult: false;
  grantsAck: false;
  writesPerformed: 0;
  releaseDecision: 'NO_GO_V2_COMMAND_BOUND_OWNER_CONSENT_REQUIRED';
}>;
