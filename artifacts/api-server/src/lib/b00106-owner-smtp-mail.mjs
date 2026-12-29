// CST-DEV B001-06 ONLY. Dedicated delivery port to the verified Owner email.
// Separate from engineering DESIGN_ONLY SMTP routes and credentials.
// This module cannot authenticate Owner/provider/receipt or grant any approval.
// Caller must supply the real verified Owner email from current DB + fresh Google session.
// No public route; no email sent unless the server explicitly binds this factory.
const deny=x=>{throw Error('B00106_OWNER_MAIL_'+x)};
const cleanEmail=x=>typeof x==='string'?x.trim().toLowerCase():'';
const validEmail=x=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&x.length<=254;
const SUBJECT='Persetujuan B001-06 CST-DEV';
const TXT=/^Kode B001-06: ([0-9]{8})$/;
// Each server-owned caller selects exactly one purpose. No generic email sender.
const PURPOSES=Object.freeze({legacy:Object.freeze({subject:SUBJECT,text:TXT}),
 recovery:Object.freeze({subject:'OTP pemulihan khusus B001-06 CST-DEV',text:/^Kode persetujuan pemulihan B001-06 CST-DEV: [0-9]{8}\. Berlaku 5 menit, hanya untuk generasi pemulihan ini\.$/}),
 successor:Object.freeze({subject:'OTP successor khusus B001-06 CST-DEV',text:/^Kode persetujuan successor B001-06 CST-DEV: [0-9]{8}\. Berlaku 5 menit, hanya untuk generasi successor ini\.$/}),
 replacement:Object.freeze({subject:'OTP pengganti khusus B001-06 CST-DEV',text:/^Kode persetujuan pengganti B001-06 CST-DEV: [0-9]{8}\. Berlaku 5 menit, hanya untuk generasi pengganti ini\.$/})});
// Select the server-owned generation, never a caller-supplied mail purpose.
export const b00106GenerationMailPurpose=(successor,replacement)=>replacement?'replacement':successor?'successor':'recovery';
export async function createB00106OwnerMailPort({
 env=process.env,verifiedOwnerEmail,createTransport,purpose='legacy'
}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development')
  deny('DEV_ONLY');
 if(!Object.hasOwn(PURPOSES,purpose))deny('EXACT_MAIL_PURPOSE_REQUIRED');
 const profile=PURPOSES[purpose];
 const recipient=cleanEmail(verifiedOwnerEmail);
 if(!validEmail(recipient)||verifiedOwnerEmail!==recipient)
  deny('VERIFIED_OWNER_ADDRESS_REQUIRED');
 const host=env.SMTP_HOST,port=Number(env.SMTP_PORT);
 const user=cleanEmail(env.SMTP_USER),from=cleanEmail(env.SMTP_FROM);
 const pass=env.SMTP_PASS;
 if(host!=='smtp.hostinger.com'||port!==465||!validEmail(user)||
    from!==user||env.SMTP_FROM!==user||env.SMTP_USER!==user||
    typeof pass!=='string'||pass.length===0)
  deny('HOSTINGER_SMTP_TLS_CONFIGURATION_REQUIRED');
 if(createTransport!==undefined&&
  !(process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'))
  deny('TEST_TRANSPORT_INJECTION_FORBIDDEN');
 const factory=createTransport??(await import('nodemailer')).default.createTransport;
 const transport=factory({host,port,secure:true,auth:{user,pass},
  tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},pool:false,
  connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
 if(!transport||typeof transport.sendMail!=='function')
  deny('SMTP_TRANSPORT_NOT_AVAILABLE');
 return async function deliverB00106Otp(message){
  if(!message||typeof message!=='object'||Array.isArray(message)||
     Object.keys(message).sort().join('|')!==['subject','text','to'].sort().join('|')||
     cleanEmail(message.to)!==recipient||message.to!==recipient||
     message.subject!==profile.subject||typeof message.text!=='string'||
     !profile.text.test(message.text))
   return {ok:false};
  try{
   const result=await transport.sendMail({from,to:recipient,
    subject:profile.subject,text:message.text});
   const accepted=Array.isArray(result?.accepted)?result.accepted:[];
   const rejected=Array.isArray(result?.rejected)?result.rejected:[];
   return {ok:accepted.length===1&&cleanEmail(accepted[0])===recipient&&rejected.length===0};
  }catch{return {ok:false}}
 };
}
export const B00106_OWNER_MAIL_SUBJECT=SUBJECT;
