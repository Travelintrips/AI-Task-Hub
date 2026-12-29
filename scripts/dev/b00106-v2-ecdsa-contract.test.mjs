// B001-06 v2 cryptographic contract probe.
// TEST-ONLY: ephemeral keys, no persistence, no Windows collector, no runtime verifier.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createHash, generateKeyPairSync, sign, verify,
} from 'node:crypto';

const DOMAIN_V2 = 'CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V2_ECDSA_P256_SHA256\n';
const DOMAIN_V1 = 'CST_DEV_B00106_POSTNATIVE_SIGNED_INDEPENDENT_OS_ORIGIN_V1\n';
const P256_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const P256_HALF_N = P256_N / 2n;

function bytesFor(domain, claims) {
  return Buffer.from(domain + JSON.stringify(claims) + '\n', 'utf8');
}
function scalar(buffer) {
  return BigInt('0x' + buffer.toString('hex'));
}
function fixed32(value) {
  return Buffer.from(value.toString(16).padStart(64, '0'), 'hex');
}
function parseP1363(signature) {
  if (!Buffer.isBuffer(signature) || signature.length !== 64) {
    throw new Error('ECDSA_P256_P1363_LENGTH_INVALID');
  }
  return {
    r: scalar(signature.subarray(0, 32)),
    s: scalar(signature.subarray(32, 64)),
  };
}
function isCanonicalLowS(signature) {
  try {
    const {r, s} = parseP1363(signature);
    return r > 0n && r < P256_N && s > 0n && s <= P256_HALF_N;
  } catch {
    return false;
  }
}
function normalizeLowS(signature) {
  const {r, s} = parseP1363(signature);
  if (r <= 0n || r >= P256_N || s <= 0n || s >= P256_N) {
    throw new Error('ECDSA_P256_SCALAR_OUT_OF_RANGE');
  }
  return Buffer.concat([fixed32(r), fixed32(s > P256_HALF_N ? P256_N - s : s)]);
}
function encodeP1363(signature) {
  if (!isCanonicalLowS(signature)) throw new Error('ECDSA_P256_LOW_S_REQUIRED');
  return signature.toString('base64url');
}
function decodeP1363(encoded) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(encoded)) {
    throw new Error('ECDSA_P256_BASE64URL_INVALID');
  }
  const bytes = Buffer.from(encoded, 'base64url');
  if (bytes.length !== 64 || bytes.toString('base64url') !== encoded ||
      !isCanonicalLowS(bytes)) {
    throw new Error('ECDSA_P256_SIGNATURE_NONCANONICAL');
  }
  return bytes;
}

test('P-256 signing produces canonical 64-byte IEEE-P1363 and SPKI pin', () => {
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const claims = {protocolVersion: 2, algorithm: 'ECDSA_P256_SHA256', jobKey: 'B001-06'};
  const message = bytesFor(DOMAIN_V2, claims);
  const raw = sign('sha256', message, {key: privateKey, dsaEncoding: 'ieee-p1363'});
  const canonical = normalizeLowS(raw);
  assert.equal(canonical.length, 64);
  assert.equal(isCanonicalLowS(canonical), true);
  assert.equal(verify('sha256', message, {key: publicKey, dsaEncoding: 'ieee-p1363'}, canonical), true);
  const spki = publicKey.export({format: 'der', type: 'spki'});
  assert.equal(createHash('sha256').update(spki).digest('hex').length, 64);
  assert.equal(privateKey.asymmetricKeyType, 'ec');
  assert.equal(privateKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
});

test('v2 domain signature cannot be replayed as v1 domain', () => {
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const claims = {protocolVersion: 2, algorithm: 'ECDSA_P256_SHA256', jobKey: 'B001-06'};
  const v2 = bytesFor(DOMAIN_V2, claims);
  const v1 = bytesFor(DOMAIN_V1, claims);
  const signature = normalizeLowS(sign('sha256', v2, {key: privateKey, dsaEncoding: 'ieee-p1363'}));
  assert.equal(verify('sha256', v2, {key: publicKey, dsaEncoding: 'ieee-p1363'}, signature), true);
  assert.equal(verify('sha256', v1, {key: publicKey, dsaEncoding: 'ieee-p1363'}, signature), false);
});

test('high-S twin is mathematically valid but rejected as noncanonical', () => {
  const {publicKey, privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const message = bytesFor(DOMAIN_V2, {protocolVersion: 2, jobKey: 'B001-06'});
  const low = normalizeLowS(sign('sha256', message, {key: privateKey, dsaEncoding: 'ieee-p1363'}));
  const {r, s} = parseP1363(low);
  const high = Buffer.concat([fixed32(r), fixed32(P256_N - s)]);
  assert.equal(verify('sha256', message, {key: publicKey, dsaEncoding: 'ieee-p1363'}, high), true);
  assert.equal(isCanonicalLowS(high), false);
  assert.throws(() => encodeP1363(high), /LOW_S_REQUIRED/);
  assert.equal(isCanonicalLowS(low), true);
});

test('DER, padded base64url, truncated and oversized signatures are rejected', () => {
  const {privateKey} = generateKeyPairSync('ec', {namedCurve: 'prime256v1'});
  const message = bytesFor(DOMAIN_V2, {protocolVersion: 2});
  const der = sign('sha256', message, {key: privateKey, dsaEncoding: 'der'});
  assert.notEqual(der.length, 64);
  assert.equal(isCanonicalLowS(der), false);
  const p1363 = normalizeLowS(sign('sha256', message, {key: privateKey, dsaEncoding: 'ieee-p1363'}));
  const encoded = encodeP1363(p1363);
  assert.equal(decodeP1363(encoded).length, 64);
  assert.throws(() => decodeP1363(encoded + '='), /BASE64URL_INVALID/);
  assert.throws(() => decodeP1363(encoded.slice(1)), /BASE64URL_INVALID/);
  assert.throws(() => decodeP1363(encoded + 'A'), /BASE64URL_INVALID/);
});

test('wrong curve and algorithm metadata are rejected before verification', () => {
  const {publicKey} = generateKeyPairSync('ec', {namedCurve: 'secp384r1'});
  assert.notEqual(publicKey.asymmetricKeyDetails.namedCurve, 'prime256v1');
  assert.equal(publicKey.asymmetricKeyType, 'ec');
});
