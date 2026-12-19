// The samples of Guides › Post-quantum signatures (src/content/docs/guides/post-quantum-signatures.mdx).
// The Web run executes this same file with `@polyjose/node` replaced by `@polyjose/wasm`.
//
// ML-DSA (FIPS 204) in JOSE, as RFC 9964 specifies it: an ML-DSA-65 key generated as an AKP JWK
// (RFC 9964 §3, §4), its JWK Thumbprint over `alg`, `kty` and `pub` (RFC 9964 §6) used as the
// `kid`, a JWT signed with `ML-DSA-65` (RFC 9964 §5), and that JWT verified against a JWK Set
// (RFC 7517 §5) holding the AKP key beside RSA, EC and OKP keys, with an explicit allow-list
// (RFC 8725 §3.1). The RSA, EC and OKP members are the public fixture keys (RFC 7515 A.2.1 and
// A.3.1, RFC 8037 A.1); the ML-DSA keys are generated, so only their shape is checked.
//
// The interop tests check that ML-DSA JWTs pass both ways between polyjose and jose (the exact
// version in samples/js/package.json), which uses the runtime's Web Crypto API.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as jose from 'jose';
import {
  jwkFromDer,
  jwkFromPem,
  jwkGenerateForAlg,
  jwkThumbprint,
  jwkToPem,
  jwkToPublic,
  jwsSignCompact,
  jwsVerifyCompact,
  jwtSign,
  jwtVerify,
  jwtVerifyWithJwks,
  Key,
  PolyjoseError,
} from '@polyjose/node';
import { fixturePublicJwk } from './lib/fixtures.mjs';

const ISSUER = 'https://issuer.example';
const AUDIENCE = 'https://api.example';
const nowSeconds = () => Math.floor(Date.now() / 1000);
const claims = () => ({ iss: ISSUER, sub: 'user-123', aud: AUDIENCE, exp: nowSeconds() + 300 });

/** Public key and signature sizes in octets (RFC 9964 §5 Table 1, FIPS 204 Table 2). */
const SIZES = {
  'ML-DSA-44': { pub: 1312, signature: 2420 },
  'ML-DSA-65': { pub: 1952, signature: 3309 },
  'ML-DSA-87': { pub: 2592, signature: 4627 },
};

/**
 * The parsed samples/fixtures/jwks.json, found by walking up from this file (the Web run executes
 * a copy of it from another directory).
 */
function readJwksFixture() {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const candidate = join(dir, 'fixtures', 'jwks.json');
    if (existsSync(candidate)) return JSON.parse(readFileSync(candidate, 'utf8'));
    const parent = dirname(dir);
    if (parent === dir) throw new Error('samples/fixtures/jwks.json not found');
    dir = parent;
  }
}

/** The keys an issuer already publishes: an RSA key, then the EC and OKP keys of jwks.json. */
function existingKeys() {
  const rsa = { ...fixturePublicJwk('rsa-public'), kid: 'rsa-2026', alg: 'RS256', use: 'sig' };
  return [rsa, ...readJwksFixture().keys];
}

/** The PolyjoseError code `promise` rejects with; fails the test if it resolves. */
async function codeOf(promise) {
  try {
    await promise;
  } catch (err) {
    if (err instanceof PolyjoseError) return err.code;
    throw err;
  }
  assert.fail('expected a PolyjoseError');
}

/** The number of octets a base64url string (RFC 4648 §5) encodes. */
const octets = (text) => Buffer.from(text, 'base64url').length;
const signatureOf = (token) => token.split('.')[2];

test('generate an ML-DSA-65 key, sign a JWT and verify it against a JWK Set', async () => {
  // docs:start post-quantum-signatures/generate
  // An ML-DSA-65 key as an AKP JWK: kty, alg, pub (1952 bytes) and priv (the 32-byte seed).
  const privateJwk = await jwkGenerateForAlg('ML-DSA-65');
  const publicJwk = await jwkToPublic(privateJwk);
  // The JWK Thumbprint covers alg, kty and pub (RFC 9964 §6); use it as the kid.
  const kid = await jwkThumbprint(publicJwk);
  // docs:end post-quantum-signatures/generate
  assert.deepEqual(Object.keys(privateJwk).sort(), ['alg', 'kty', 'priv', 'pub']);
  assert.equal(privateJwk.kty, 'AKP');
  assert.equal(privateJwk.alg, 'ML-DSA-65');
  assert.equal(octets(privateJwk.pub), 1952, 'RFC 9964 §5 Table 1');
  assert.equal(octets(privateJwk.priv), 32, 'RFC 9964 §4');
  assert.deepEqual(Object.keys(publicJwk).sort(), ['alg', 'kty', 'pub'], 'RFC 9964 §3: no priv');
  assert.equal(await jwkThumbprint(privateJwk), kid, 'the private key has the same thumbprint');
  assert.equal(kid, await jose.calculateJwkThumbprint(publicJwk), 'jose computes the same thumbprint');

  const publishedKeys = existingKeys();
  // docs:start post-quantum-signatures/sign
  // The signing key carries the kid, so the JWT header names it (RFC 7515 §4.1.4).
  const token = await jwtSign(
    { iss: 'https://issuer.example', sub: 'user-123', aud: 'https://api.example', exp: Math.floor(Date.now() / 1000) + 300 },
    { ...privateJwk, kid },
    { alg: 'ML-DSA-65' },
  );
  // docs:end post-quantum-signatures/sign
  assert.equal(octets(signatureOf(token)), 3309, 'RFC 9964 §5 Table 1');

  // docs:start post-quantum-signatures/verify-jwks
  // Your published JWK Set holds the new AKP key beside your RSA, EC and OKP keys:
  // {"keys":[{"kty":"RSA",...},{"kty":"EC",...},{"kty":"OKP",...},
  //          {"kty":"AKP","alg":"ML-DSA-65","pub":"...","kid":"..."}]}
  const jwks = { keys: [...publishedKeys, { ...publicJwk, kid }] };

  const verified = await jwtVerifyWithJwks(token, jwks, {
    allowedAlgs: ['RS256', 'ES256', 'Ed25519', 'ML-DSA-65'],
    issuers: ['https://issuer.example'],
    audiences: ['https://api.example'],
  });
  // verified.kid === kid, verified.keyIndex === 3
  // docs:end post-quantum-signatures/verify-jwks
  assert.equal(verified.kid, kid);
  assert.equal(verified.keyIndex, 3);
  assert.equal(verified.alg, 'ML-DSA-65');
  assert.equal(verified.claims.sub, 'user-123');
  assert.deepEqual(jwks.keys.map((k) => k.kty), ['RSA', 'EC', 'OKP', 'AKP']);

  // Without ML-DSA-65 in the allow-list the token is refused (RFC 8725 §3.1).
  const classic = { allowedAlgs: ['RS256', 'ES256', 'Ed25519'], issuers: [ISSUER], audiences: [AUDIENCE] };
  assert.equal(await codeOf(jwtVerifyWithJwks(token, jwks, classic)), 'AlgorithmNotAllowed');
});

test('an AKP key is bound to the algorithm its alg names', async () => {
  const privateJwk = await jwkGenerateForAlg('ML-DSA-65');
  const payload = new TextEncoder().encode('hello');
  // docs:start post-quantum-signatures/alg-binding
  // The key's alg names one parameter set, so it can't sign (or verify) ML-DSA-87.
  let code;
  try {
    await jwsSignCompact(payload, privateJwk, { protectedHeader: { alg: 'ML-DSA-87' } });
  } catch (err) {
    if (!(err instanceof PolyjoseError)) throw err;
    code = err.code; // "KeyAlgorithmMismatch"
  }
  // docs:end post-quantum-signatures/alg-binding
  assert.equal(code, 'KeyAlgorithmMismatch');
  // RFC 9964 §3: alg is REQUIRED on an AKP key.
  const { alg: _alg, ...noAlg } = await jwkToPublic(privateJwk);
  const token = await jwsSignCompact(payload, privateJwk, { protectedHeader: { alg: 'ML-DSA-65' } });
  assert.equal(await codeOf(jwsVerifyCompact(token, noAlg, { allowedAlgs: ['ML-DSA-65'] })), 'InvalidKey');
  // RFC 9964 §4: priv is the 32-byte seed; any other length is refused.
  const shortSeed = { ...privateJwk, priv: 'A'.repeat(42) };
  assert.equal(await codeOf(jwsSignCompact(payload, shortSeed, { protectedHeader: { alg: 'ML-DSA-65' } })), 'InvalidKey');
  // A seed that doesn't derive pub is refused (RFC 9964 §7.4).
  const otherSeed = { ...privateJwk, priv: 'A'.repeat(43) };
  assert.equal(await codeOf(jwsSignCompact(payload, otherSeed, { protectedHeader: { alg: 'ML-DSA-65' } })), 'InvalidKey');
});

test('sizes, hedged signing, and no PEM or DER form', async () => {
  const payload = new TextEncoder().encode('hello');
  for (const [alg, size] of Object.entries(SIZES)) {
    const privateJwk = await jwkGenerateForAlg(alg);
    const publicJwk = await jwkToPublic(privateJwk);
    assert.equal(octets(privateJwk.pub), size.pub, alg);
    // Hedged signing: two signatures of the same input differ, and both verify.
    const first = await jwsSignCompact(payload, privateJwk, { protectedHeader: { alg } });
    const second = await jwsSignCompact(payload, privateJwk, { protectedHeader: { alg } });
    assert.notEqual(first, second, alg);
    for (const token of [first, second]) {
      await jwsVerifyCompact(token, publicJwk, { allowedAlgs: [alg] });
      assert.equal(octets(signatureOf(token)), size.signature, alg);
    }
    for (const format of ['pkcs8', 'spki']) {
      assert.equal(await codeOf(jwkToPem(privateJwk, /** @type {any} */ (format))), 'UnsupportedAlgorithm', `${alg} ${format}`);
    }
    // An ML-DSA key in PEM, here one made by node:crypto, is refused too (RFC 9881 forms).
    const nodeKeys = generateKeyPairSync(/** @type {any} */ (alg.toLowerCase()));
    const pem = nodeKeys.privateKey.export({ type: 'pkcs8', format: 'pem' });
    assert.equal(await codeOf(jwkFromPem(String(pem))), 'UnsupportedAlgorithm', `${alg} PEM import`);
    const spkiPem = nodeKeys.publicKey.export({ type: 'spki', format: 'pem' });
    assert.equal(await codeOf(jwkFromPem(String(spkiPem))), 'UnsupportedAlgorithm', `${alg} SPKI PEM import`);
    const der = new Uint8Array(nodeKeys.privateKey.export({ type: 'pkcs8', format: 'der' }));
    assert.equal(await codeOf(jwkFromDer(der, 'pkcs8')), 'UnsupportedAlgorithm', `${alg} DER import`);
  }
  // An ML-DSA-87 JWT with a kid and the usual claims is about 6,400 bytes.
  const key87 = await jwkGenerateForAlg('ML-DSA-87');
  const kid87 = await jwkThumbprint(await jwkToPublic(key87));
  const token87 = await jwtSign(claims(), { ...key87, kid: kid87 }, { alg: 'ML-DSA-87' });
  assert.ok(token87.length > 6300 && token87.length < 6500, `ML-DSA-87 JWT is ${token87.length} bytes`);
  // The same claims with ML-DSA-65 make about 4,600 bytes.
  const key65 = await jwkGenerateForAlg('ML-DSA-65');
  const kid65 = await jwkThumbprint(await jwkToPublic(key65));
  const token65 = await jwtSign(claims(), { ...key65, kid: kid65 }, { alg: 'ML-DSA-65' });
  assert.ok(token65.length > 4500 && token65.length < 4700, `ML-DSA-65 JWT is ${token65.length} bytes`);
});

test('interop: polyjose and jose verify each other\'s ML-DSA JWTs', async () => {
  for (const alg of Object.keys(SIZES)) {
    // polyjose signs, jose verifies.
    const privateJwk = await jwkGenerateForAlg(alg);
    const publicJwk = await jwkToPublic(privateJwk);
    const token = await jwtSign(claims(), privateJwk, { alg });
    const joseKey = await jose.importJWK(publicJwk, alg);
    const { payload } = await jose.jwtVerify(token, joseKey, { algorithms: [alg], issuer: ISSUER, audience: AUDIENCE });
    assert.equal(payload.sub, 'user-123', `${alg}: jose verifies polyjose`);

    // jose signs with a key it generated and exported, polyjose verifies.
    const { publicKey, privateKey } = await jose.generateKeyPair(alg, { extractable: true });
    const josePrivateJwk = await jose.exportJWK(privateKey);
    const josePublicJwk = await jose.exportJWK(publicKey);
    assert.equal(josePublicJwk.kty, 'AKP');
    assert.equal(octets(String(josePrivateJwk.priv)), 32, `${alg}: jose exports the seed`);
    const joseToken = await new jose.SignJWT({ sub: 'user-123' })
      .setProtectedHeader({ alg })
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setExpirationTime('5m')
      .sign(privateKey);
    const verified = await jwtVerify(joseToken, { ...josePublicJwk, alg }, { allowedAlgs: [alg], issuers: [ISSUER], audiences: [AUDIENCE] });
    assert.equal(verified.claims.sub, 'user-123', `${alg}: polyjose verifies jose`);
    // And jose's private JWK imports into polyjose and signs a token jose accepts.
    const reSigned = await jwtSign(claims(), { ...josePrivateJwk, alg }, { alg });
    await jose.jwtVerify(reSigned, publicKey, { algorithms: [alg], issuer: ISSUER, audience: AUDIENCE });
  }
});

test('reuse ML-DSA-65 keys: parse once, sign and verify, release', async () => {
  const privateJwk = await jwkGenerateForAlg('ML-DSA-65');
  const publicJwk = await jwkToPublic(privateJwk);
  let releasedSigner;
  let releasedVerifier;
  {
    // docs:start post-quantum-signatures/reuse-key
    // Parse each key once. Importing the private key expands its seed, the costly step.
    using signer = await Key.fromJwk(privateJwk);
    using verifier = await Key.fromJwk(publicJwk);

    const token = await jwtSign(
      { iss: 'https://issuer.example', sub: 'user-123', aud: 'https://api.example', exp: Math.floor(Date.now() / 1000) + 300 },
      signer,
      { alg: 'ML-DSA-65' },
    );
    // The first verification decodes the public key and keeps it; later ones reuse it.
    const verified = await jwtVerify(token, verifier, {
      allowedAlgs: ['ML-DSA-65'],
      issuers: ['https://issuer.example'],
      audiences: ['https://api.example'],
    });
    // Leaving the block disposes of both keys; the signer's seed and signing key are wiped.
    // docs:end post-quantum-signatures/reuse-key
    assert.equal(verified.alg, 'ML-DSA-65');
    assert.equal(verified.claims.sub, 'user-123');
    assert.equal(octets(signatureOf(token)), 3309, 'RFC 9964 §5 Table 1');
    assert.equal(signer.kty(), 'AKP');
    assert.equal(signer.alg(), 'ML-DSA-65');
    assert.equal(verifier.isPrivate(), false);
    const again = await jwtVerify(token, verifier, { allowedAlgs: ['ML-DSA-65'], issuers: [ISSUER], audiences: [AUDIENCE] });
    assert.equal(again.claims.sub, 'user-123');
    releasedSigner = signer;
    releasedVerifier = verifier;
  }
  assert.equal(await codeOf(jwtSign(claims(), releasedSigner, { alg: 'ML-DSA-65' })), 'InvalidKey');
  assert.throws(() => releasedVerifier.alg(), (err) => err instanceof PolyjoseError && err.code === 'InvalidKey');
});
