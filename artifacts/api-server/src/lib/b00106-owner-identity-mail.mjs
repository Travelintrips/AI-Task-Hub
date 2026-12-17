// Separate DEV identity-only SMTP template, not approval/event13 mail.
const fail=s=>{throw Error('B00106_IDENTITY_SMTP_'+s)};
const subject='Verifikasi identitas B001-06 CST-DEV';
const valid=x=>typeof x==='string'&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)&&
 x.length<=254&&x===x.trim().toLowerCase();
export async function createB00106OwnerIdentityMailPort({
 env=process.env,verifiedOwnerEmail,createTransport
}={}){
 if(env?.NODE_ENV!=='development'||env?.APP_ENV!=='development'||
    !valid(verifiedOwnerEmail))fail('DEV_VERIFIED_OWNER_REQUIRED');
 if(env.SMTP_HOST!=='smtp.hostinger.com'||env.SMTP_PORT!=='465'||
    !valid(env.SMTP_USER)||env.SMTP_USER!==env.SMTP_FROM||
    typeof env.SMTP_PASS!=='string'||!env.SMTP_PASS)
  fail('EXISTING_HOSTINGER_TLS_SENDER_REQUIRED');
 if(createTransport!==undefined&&
   !(process.env.NODE_ENV==='test'&&process.env.APP_ENV==='development'))
  fail('TEST_ONLY_TRANSPORT_INJECTION');
 const factory=createTransport??(await import('nodemailer')).default.createTransport;
 const transport=factory({host:env.SMTP_HOST,port:465,secure:true,
  auth:{user:env.SMTP_USER,pass:env.SMTP_PASS},
  tls:{rejectUnauthorized:true,minVersion:'TLSv1.2'},pool:false,
  connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000});
 if(typeof transport?.sendMail!=='function')fail('SMTP_UNBOUND');
 return async m=>{
  if(!m||Object.keys(m).sort().join('|')!=='subject|text|to'||
    m.to!==verifiedOwnerEmail||m.subject!==subject||
    typeof m.text!=='string'||
    !/^Kode verifikasi identitas B001-06: [0-9]{8}$/.test(m.text))
   return {ok:false};
  try{const sent=await transport.sendMail({from:env.SMTP_FROM,to:m.to,
   subject,text:m.text});
   return {ok:Array.isArray(sent?.accepted)&&sent.accepted.length===1&&
     sent.accepted[0]===verifiedOwnerEmail&&
     Array.isArray(sent?.rejected)&&sent.rejected.length===0};
  }catch{return {ok:false}}
 };
}
