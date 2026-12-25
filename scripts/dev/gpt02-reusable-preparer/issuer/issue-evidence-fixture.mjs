// Ephemeral synthetic signs only; produces no real credential or grant.
import {createHash,generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {createPrepareOnlyEvidenceProjector,signingBytes} from '../contract.mjs';
const taskId=Number(process.argv[2]), now=Date.now(),instruction='Synthetic coding instruction for task '+taskId;
const h=x=>createHash('sha256').update(x).digest('hex');
const owner=generateKeyPairSync('ed25519'),issuer=generateKeyPairSync('ed25519');
const key=k=>k.publicKey.export({type:'spki',format:'pem'}),pin=k=>h(k.publicKey.export({type:'spki',format:'der'}));
const config={ownerPublicKeyPem:key(owner),ownerFingerprint:pin(owner),issuerPublicKeyPem:key(issuer),issuerFingerprint:pin(issuer)};
const claims={v:1,environment:'DEV',project:'xssrfshdrtdfupgqwfdw',purpose:'prepare-only',companyId:'default',taskId,picId:5,picAuditId:3000+taskId,instructionSha256:h(instruction),ownerSubject:'google_fixture_super_admin',requestId:randomUUID(),grantId:randomUUID(),nonceDigest:h(randomUUID()),issuedAtMs:now-1000,expiresAtMs:now+150000};
const envelope={claims,ownerSignature:sign(null,signingBytes(claims,'owner'),owner.privateKey).toString('base64url'),issuerSignature:sign(null,signingBytes(claims,'issuer'),issuer.privateKey).toString('base64url')};
const r=createPrepareOnlyEvidenceProjector(config)(envelope,{companyId:'default',taskId,status:'new_inquiry',source:'manual',title:'Synthetic task '+taskId,instruction,picId:5,picAuditId:3000+taskId,ownerSubject:claims.ownerSubject,picActive:true,freshGoogleSuperAdmin:true,existingExecutionCount:0,existingPreparationCount:0},now);
if(!r.matched||r.issued!==false)throw Error('synthetic evidence projection failed');
process.stdout.write(JSON.stringify(r.evidenceRow));
