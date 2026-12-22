// Pure protocol selection and time bounds; no authority is minted here.
export const REFRESH_V1='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V1';
export const REFRESH_V2='CST_DEV_B00106_REPLACEMENT_AUTHORIZATION_REFRESH_V2';
export const CLICK_FLAG='B00106_REPLACEMENT_CLICK_REVIEW_ENABLED';
export const validRefreshDomain=x=>x===REFRESH_V1||x===REFRESH_V2;
export function runtimeRefreshDomain(env=process.env){
 const value=env[CLICK_FLAG];
 if(value==='true')return REFRESH_V2;
 if(value===undefined||value==='false')return REFRESH_V1;
 throw Error('B00106_REFRESH_DOMAIN_CONFIGURATION');
}
// V1 may read the pre-migration ledger with no domain column; V2 never may.
export const matchesRefreshLedgerDomain=(domain,ledgerDomain)=>validRefreshDomain(domain)&&
 (domain===ledgerDomain||(domain===REFRESH_V1&&ledgerDomain==null));
export function validRefreshConsumptionWindow(domain,reviewed,deadline,consumed){
 if(!validRefreshDomain(domain))return false;
 const instant=x=>x instanceof Date?x.getTime():Date.parse(x);
 const r=instant(reviewed),d=instant(deadline),c=instant(consumed);
 const maxDeadline=domain===REFRESH_V2?14400000:2400000;
 const maxConsumption=domain===REFRESH_V2?14400000:600000;
 return [r,d,c].every(Number.isFinite)&&r<=c&&c<d&&d<=r+maxDeadline&&c<=r+maxConsumption;
}
export const maxReservationDeadlineMs=domain=>domain===REFRESH_V2?14400000:1800000;
