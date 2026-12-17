// DEV-only B001-06 HTTP request guard, independent of login/OTP modules.
// Apply AFTER requireAuth and verified Google getUser to a command-bound route.
// No API dispatch, approval, OTP issuance or privileged DB connection here.
import {createHmac,timingSafeEqual} from 'node:crypto';
const deny=x=>{throw Error('B00106_OWNER_HTTP_'+x)};
const same=(a,b)=>Buffer.byteLength(a)===Buffer.byteLength(b)&&
 timingSafeEqual(Buffer.from(a),Buffer.from(b));
const host='dev-ai-task.cstlogistic.co.id';
const origin='https://'+host;
const keys=['csrf','googleAccessToken','consent'];
const sessionCsrf=(bearer,secret)=>createHmac('sha256',Buffer.from(secret,'base64url'))
 .update('CST_DEV_B00106_OWNER_HTTP_CSRF_V1\n'+bearer).digest('base64url');
export function issueB00106OwnerHttpCsrf({authorization,appUser,env=process.env}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
  env?.B00106_OWNER_OTP_ISSUE_ENABLED!=='true')deny('ISSUANCE_FEATURE_DISABLED');
 if(!appUser||appUser.role!=='super_admin'||(appUser.companyId!==null&&appUser.companyId!=='default')||
  appUser.authSource!=='supabase_google_identity')deny('VERIFIED_OWNER_APP_SESSION_REQUIRED');
 if(typeof authorization!=='string'||!authorization.startsWith('Bearer ')||
  authorization.length<55||authorization.length>8500)deny('SIGNED_APP_BEARER_REQUIRED');
 if(typeof env.B00106_OWNER_CSRF_SECRET_BASE64URL!=='string'||
  !/^[A-Za-z0-9_-]{43}$/.test(env.B00106_OWNER_CSRF_SECRET_BASE64URL))
  deny('SERVER_CSRF_SECRET_REQUIRED');
 return sessionCsrf(authorization,env.B00106_OWNER_CSRF_SECRET_BASE64URL);
}
export function inspectB00106OwnerIssueHttpRequest({
 method,headers,body,appUser,env=process.env
}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
  env?.B00106_OWNER_OTP_ISSUE_ENABLED!=='true')
  deny('ISSUANCE_FEATURE_DISABLED');
 if(method!=='POST'||!headers||typeof headers!=='object')
  deny('POST_AND_HEADER_REQUIRED');
 const get=(k)=>headers[k]??headers[k.toLowerCase()];
 if(get('host')!==host||get('origin')!==origin||
  get('sec-fetch-site')==='cross-site'||get('x-forwarded-host')&&
  get('x-forwarded-host')!==host)
  deny('HOST_ORIGIN_INVALID');
 if(!appUser||appUser.role!=='super_admin'||(appUser.companyId!==null&&appUser.companyId!=='default')||
  appUser.authSource!=='supabase_google_identity')
  deny('VERIFIED_OWNER_APP_SESSION_REQUIRED');
 if(!body||typeof body!=='object'||Array.isArray(body)||
  Object.keys(body).sort().join('|')!==keys.slice().sort().join('|')||
  body.consent!=='APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1'||
  typeof body.googleAccessToken!=='string'||body.googleAccessToken.length<20||
  body.googleAccessToken.length>8192)
  deny('EXACT_COMMAND_BODY_REQUIRED');
 const csrfHeader=get('x-b00106-owner-csrf');
 const bearer=get('authorization');
 const expected=issueB00106OwnerHttpCsrf({authorization:bearer,appUser,env});
 if(typeof csrfHeader!=='string'||!/^[A-Za-z0-9_-]{43}$/.test(csrfHeader)||
  typeof body.csrf!=='string'||!same(csrfHeader,body.csrf)||
  !same(body.csrf,expected))deny('SESSION_BOUND_CSRF_INVALID');
 return Object.freeze({
  googleAccessToken:body.googleAccessToken,
  ownerAppUserId:appUser.id,
  command:'APPROVE_B00106_CST_DEV_SINGLE_OWNER_V1',
  authProviderValidatedByThisGuard:false,
  csrfBoundToSessionByThisGuard:true,
  mailSent:false,otpIssued:false,ownerApproved:false,
  grantsClaim:false,releaseDecision:'NO_GO_GOOGLE_AND_REVIEW_NOT_BOUND'
 });
}
