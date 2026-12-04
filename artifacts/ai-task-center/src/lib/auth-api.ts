import { setAuthTokenGetter } from "@workspace/api-client-react";

const TOKEN_KEY = "ai_task_center_token";
const USER_KEY  = "ai_task_center_user";

export interface AuthUser {
  id: number;
  companyId: string;
  name: string;
  email: string;
  role: string;
  division: string | null;
  phone: string | null;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function getStoredUser(): AuthUser | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    return raw ? JSON.parse(raw) as AuthUser : null;
  } catch {
    return null;
  }
}

export function storeAuth(token: string, user: AuthUser): void {
  localStorage.setItem(TOKEN_KEY, token);
  localStorage.setItem(USER_KEY, JSON.stringify(user));
  setAuthTokenGetter(() => localStorage.getItem(TOKEN_KEY));
}

export function clearAuth(): void {
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(USER_KEY);
  setAuthTokenGetter(null);
}

export function initAuthTokenGetter(): void {
  const token = getStoredToken();
  if (token) {
    setAuthTokenGetter(() => localStorage.getItem(TOKEN_KEY));
  }
}

async function authFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers as Record<string, string> | undefined ?? {}),
  };
  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText })) as { error?: string };
    throw new Error(body.error ?? `HTTP ${res.status}`);
  }
  if (res.status === 204) return undefined as unknown as T;
  return res.json() as Promise<T>;
}

export type B00106NoEffectReadiness = {
  enabled: boolean;
  readiness: 'DISABLED' | 'WAITING_CUSTODIAN' | 'READY_OWNER_APPROVAL' |
    'OWNER_APPROVED' | 'LEASE_RECLAIMED' | 'EVIDENCE_EXPIRED_OR_CHANGED' |
    'IDENTITY_MISMATCH' | 'RECONCILIATION_REQUIRED';
  bridgeJobId?: string;
  originalClaimReceiptId?: string;
  custodianReceiptId?: string;
  evidenceSha256?: string;
  checkedAt?: string;
};

export type B00106OwnerApprovalBody = {
  originalClaimReceiptId: string;
  custodianReceiptId: string;
  evidenceSha256: string;
};

const B006_OWNER_PATH = '/api/autonomous-batches/cca69bba-0582-474b-aec8-1c478afbf09e/jobs/B001-06';

export function readB00106NoEffectReadiness(): Promise<B00106NoEffectReadiness> {
  return authFetch<B00106NoEffectReadiness>(B006_OWNER_PATH + '/no-effect-reclaim-readiness', {
    method: 'GET', signal: AbortSignal.timeout(15000),
  });
}

export function approveB00106NoEffectReclaim(body: B00106OwnerApprovalBody):
    Promise<{recorded: boolean; receiptId: string; bridgeJobId: string}> {
  return authFetch(B006_OWNER_PATH + '/no-effect-reclaim-approve', {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
}

export type B00106Retry1Readiness = {
  enabled: boolean;
  readiness: 'RETRY_DISABLED' | 'WAITING_RETRY_CUSTODIAN' | 'READY_RETRY_OWNER_APPROVAL' |
    'RETRY_EVIDENCE_EXPIRED_OR_CHANGED' | 'RETRY_OWNER_APPROVED' |
    'RETRY_LEASE_RECLAIMED' | 'RETRY_LEASE_EXPIRED';
  bridgeJobId?: string;
  originalClaimReceiptId?: string;
  currentClaimReceiptId?: string;
  custodianReceiptId?: string;
  evidenceSha256?: string;
};

export function readB00106Retry1Readiness(): Promise<B00106Retry1Readiness> {
  return authFetch<B00106Retry1Readiness>(B006_OWNER_PATH + '/no-effect-retry1-readiness', {
    method: 'GET', signal: AbortSignal.timeout(15000),
  });
}

export function approveB00106Retry1(body: {
  currentClaimReceiptId: string; custodianReceiptId: string; evidenceSha256: string;
}): Promise<{recorded: boolean; receiptId: string; bridgeJobId: string}> {
  return authFetch(B006_OWNER_PATH + '/no-effect-retry1-owner-approve', {
    method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
}

export type B00106PostnativeReadiness = {
  enabled:boolean;
  readiness: 'POSTNATIVE_DISABLED' | 'WAITING_POSTNATIVE_CUSTODIAN' |
    'POSTNATIVE_EVIDENCE_EXPIRED_OR_CHANGED' | 'READY_POSTNATIVE_OWNER' |
    'POSTNATIVE_OWNER_APPROVED' | 'POSTNATIVE_APPROVAL_EXPIRED' |
    'READY_POSTNATIVE_OWNER_REAPPROVAL' | 'POSTNATIVE_OWNER_REAPPROVED' | 'POSTNATIVE_RENEWAL_EXHAUSTED' |
    'POSTNATIVE_LEASE_CLAIMED' | 'POSTNATIVE_LEASE_EXPIRED';
  bridgeJobId?:string;
  thirdClaimReceiptId?:string;
  custodianReceiptId?:string;
  previousOwnerReceiptId?:string;
  evidenceSha256?:string;
};

export function readB00106PostnativeReadiness(): Promise<B00106PostnativeReadiness> {
  return authFetch<B00106PostnativeReadiness>(B006_OWNER_PATH + '/postnative-readiness',{
    method:'GET',signal:AbortSignal.timeout(15000)
  });
}

export function approveB00106PostnativeOwner(body:{
  thirdClaimReceiptId:string;custodianReceiptId:string;evidenceSha256:string;
}): Promise<{recorded:boolean;receiptId:string;bridgeJobId:string}> {
  return authFetch(B006_OWNER_PATH + '/postnative-owner-approve',{
    method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
  });
}

export function reapproveB00106PostnativeOwner(body:{
  thirdClaimReceiptId:string;previousOwnerReceiptId:string;
  custodianReceiptId:string;evidenceSha256:string;
}): Promise<{recorded:boolean;receiptId:string;bridgeJobId:string}> {
  return authFetch(B006_OWNER_PATH + '/postnative-owner-reapprove',{
    method:'POST',body:JSON.stringify(body),signal:AbortSignal.timeout(15000)
  });
}

export async function apiGoogleLogin(accessToken: string): Promise<{ token: string; user: AuthUser }> {
  return authFetch("/api/auth/google", {
    method: "POST",
    body: JSON.stringify({ accessToken }),
  });
}

export async function apiLogin(email: string, password: string): Promise<{ token: string; user: AuthUser }> {
  return authFetch("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export async function apiGetMe(): Promise<AuthUser> {
  return authFetch("/api/auth/me");
}

export async function apiListUsers(): Promise<AuthUser[]> {
  return authFetch("/api/auth/users");
}

export async function apiCreateUser(data: {
  name: string;
  email: string;
  password: string;
  role: string;
  division?: string;
  phone?: string;
}): Promise<AuthUser> {
  return authFetch("/api/auth/users", {
    method: "POST",
    body: JSON.stringify(data),
  });
}

export async function apiUpdateUser(
  id: number,
  data: Partial<{ name: string; role: string; division: string; phone: string; isActive: boolean }>,
): Promise<AuthUser> {
  return authFetch(`/api/auth/users/${id}`, {
    method: "PATCH",
    body: JSON.stringify(data),
  });
}

export async function apiDeleteUser(id: number): Promise<void> {
  return authFetch(`/api/auth/users/${id}`, { method: "DELETE" });
}

export async function apiChangePassword(currentPassword: string, newPassword: string): Promise<void> {
  return authFetch("/api/auth/password", {
    method: "PATCH",
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function apiResetUserPassword(
  id: number,
  newPassword?: string,
): Promise<{ message: string; tempPassword?: string }> {
  return authFetch(`/api/auth/users/${id}/reset-password`, {
    method: "POST",
    body: JSON.stringify({ newPassword }),
  });
}
