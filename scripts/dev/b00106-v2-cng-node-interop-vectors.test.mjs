// Fixed public-only interoperability vectors captured from disposable DELL QA.
// No private key material is present. The CNG-to-Node vector is high-S at source;
// normalize to low-S before it can be accepted by the v2 wire contract.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createPublicKey, verify} from 'node:crypto';

const N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const HALF_N = N / 2n;
const DOMAIN = 'CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V2_ECDSA_P256_SHA256\n';
const CLAIMS = '{"algorithm":"ECDSA_P256_SHA256","jobKey":"B001-06","protocolVersion":2}';
const MESSAGE = Buffer.from(DOMAIN + CLAIMS + '\n', 'utf8');

function scalar(bytes) { return BigInt('0x' + bytes.toString('hex')); }
function fixed32(value) { return Buffer.from(value.toString(16).padStart(64, '0'), 'hex'); }
function normalizeLowS(signature) {
  assert.equal(signature.length, 64);
  const r = scalar(signature.subarray(0, 32));
  const s = scalar(signature.subarray(32, 64));
  assert.ok(r > 0n && r < N);
  assert.ok(s > 0n && s < N);
  return Buffer.concat([fixed32(r), fixed32(s > HALF_N ? N - s : s)]);
}
function verifyP1363(publicKey, message, signature) {
  return verify('sha256', message, {key: publicKey, dsaEncoding: 'ieee-p1363'}, signature);
}

test('DELL Microsoft Software KSP P-256 signature verifies in Node after mandatory low-S normalization', () => {
  const pem = [
    '-----BEGIN PUBLIC KEY-----',
    'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEbUuCG/yludkvG7RU1GgUWCjoOGBE',
    'M6CUTavjwYhI9H/iFk7t7NQGgANQ6iyibsXW3MRdJM4pcCgpEzmNiT7KtQ==',
    '-----END PUBLIC KEY-----',
    '',
  ].join('\n');
  const raw = Buffer.from('a6l1Ch1jxlcIsQFA1ncHoajWubfQlv1dtrLg9+2VJ0GCQbNQBgJbp4XD5P95aCgmgmqD4nHAr8OgeS/qw9jRPA==', 'base64');
  const key = createPublicKey(pem);
  assert.equal(key.asymmetricKeyType, 'ec');
  assert.equal(key.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.equal(raw.length, 64);
  assert.equal(verifyP1363(key, MESSAGE, raw), true);
  const s = scalar(raw.subarray(32));
  assert.ok(s > HALF_N, 'captured CNG vector must exercise high-S normalization');
  const normalized = normalizeLowS(raw);
  assert.ok(scalar(normalized.subarray(32)) <= HALF_N);
  assert.equal(verifyP1363(key, MESSAGE, normalized), true);
});

test('Node/OpenSSL P-256 public-only vector uses the same message and 64-byte P1363 encoding', () => {
  const x = Buffer.from('bEk3n7meTd+ewXtL3vrMaEpjKk0zsZpZWeq6v6JImh4=', 'base64').toString('base64url');
  const y = Buffer.from('WgeMVFJt3NyngI/uVj4642vbxZ9Dv1tU+Frs+DJBJvk=', 'base64').toString('base64url');
  const publicKey = createPublicKey({key:{kty:'EC',crv:'P-256',x,y},format:'jwk'});
  const signature = Buffer.from('dWlGMFfOLeWt8cEasIzYF12ckNr3ExNPkWlUdfAapK1wzh2c+pzutjzKmqXbRoegp1doUjrmvcHvaJdFeD3zkw==','base64');
  assert.equal(signature.length,64);
  assert.equal(publicKey.asymmetricKeyDetails.namedCurve,'prime256v1');
  assert.equal(verifyP1363(publicKey,MESSAGE,signature),true);
});
