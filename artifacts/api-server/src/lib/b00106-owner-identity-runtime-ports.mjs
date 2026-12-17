// Existing DEV TLS/RLS rate writer + Hostinger sender, identity-only.
// No issuer, approval evidence, reviewer HMAC, consent, or release port.
import {createHash} from 'node:crypto';
import {connectB00106RateWriter} from './b00106-owner-rate-tls-client.mjs';
import {makeB00106HttpRateReservationPort} from './b00106-owner-otp-http-rate-db.mjs';
import {createB00106OwnerIdentityMailPort} from './b00106-owner-identity-mail.mjs';
const fields=['B00106_RATE_DB_HOST','B00106_RATE_DB_PORT','B00106_RATE_DB_USER',
 'B00106_RATE_DB_PASSWORD','B00106_DB_CA_PEM','B00106_DB_CA_SHA256',
 'SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_FROM','SMTP_PASS',
 'B00106_OWNER_CSRF_SECRET_BASE64URL'];
export function createB00106OwnerIdentityRuntimePorts({env=process.env}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
   env.B00106_OWNER_IDENTITY_OTP_ENABLED!=='true'||
   env.B00106_OWNER_OTP_ISSUE_ENABLED!=='false'||
   env.B00106_OWNER_OTP_HTTP_BINDING_ENABLED!=='false'||
   env.B00106_CONFIRMED_CONSENT_STAGE_ENABLED!=='false'||
   fields.some(k=>typeof env[k]!=='string'||!env[k])||
   !/^[A-Za-z0-9_-]{43}$/.test(env.B00106_OWNER_CSRF_SECRET_BASE64URL)||
   !/^[a-f0-9]{64}$/.test(env.B00106_DB_CA_SHA256)||
   createHash('sha256').update(env.B00106_DB_CA_PEM).digest('hex')!==env.B00106_DB_CA_SHA256||
   env.SMTP_HOST!=='smtp.hostinger.com'||env.SMTP_PORT!=='465')
  return Object.freeze({});
 const settings={host:env.B00106_RATE_DB_HOST,
  port:Number(env.B00106_RATE_DB_PORT),database:'postgres',
  user:env.B00106_RATE_DB_USER,password:env.B00106_RATE_DB_PASSWORD,
  caPem:env.B00106_DB_CA_PEM,tlsServerName:env.B00106_RATE_DB_HOST,
  caSha256:env.B00106_DB_CA_SHA256};
 if(settings.port!==5432)return Object.freeze({});
 return Object.freeze({
  checkRateWriterReady:async()=>{
   let client;
   try{client=await connectB00106RateWriter({settings});return true}
   catch{return false}
   finally{if(client)await client.end().catch(()=>{})}
  },
  reserveHttpAttemptOnce:makeB00106HttpRateReservationPort({
   withRateWriter:()=>connectB00106RateWriter({settings})
  }),
  deliverOwnerOtp:async({owner}={})=>createB00106OwnerIdentityMailPort({
   env,verifiedOwnerEmail:owner?.verifiedOwnerEmail})
 });
}
