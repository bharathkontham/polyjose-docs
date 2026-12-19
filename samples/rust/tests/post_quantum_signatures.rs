//! The samples of the Post-quantum signatures (ML-DSA) guide.
//!
//! ML-DSA (FIPS 204) in JOSE, as RFC 9964 specifies it: an ML-DSA-65 key generated as an AKP JWK
//! (RFC 9964 §3, §4), its JWK Thumbprint over `alg`, `kty` and `pub` (RFC 9964 §6) used as the
//! `kid`, a JWT signed with `ML-DSA-65` (RFC 9964 §5), and that JWT verified against a JWK Set
//! (RFC 7517 §5) that holds the AKP key beside RSA, EC and OKP keys, with an explicit allow-list
//! (RFC 8725 §3.1). The RSA, EC and OKP members are the public fixture keys (RFC 7515 A.2.1 and
//! A.3.1, RFC 8037 A.1); the ML-DSA key is generated, so only its shape is checked.

use std::time::{SystemTime, UNIX_EPOCH};

use polyjose::Error;
use polyjose::header::Header;
use polyjose::json::{self, Object, Value};
use polyjose::jwa::SigningAlg;
use polyjose::jwk::{Jwk, JwkSet, KeyMaterial, KeyType};
use polyjose::jws::{self, ProtectedHeader, SignOptions, VerifyOptions};
use polyjose::jwt::{self, Audience, Claims, IssueOptions, Keys, NumericDate, Policy, SystemClock};
use polyjose::keys::{self, KeyFormat};
use polyjose::util::b64url_decode;
use polyjose_samples::fixture_public_jwk;

/// The JWK Set an issuer publishes at its `jwks_uri` (RFC 7517 §5): public P-256 and Ed25519 keys.
const JWKS_JSON: &str = include_str!("../../fixtures/jwks.json");

/// The issuer and audience of every token here (RFC 7519 §4.1.1, §4.1.3).
const ISSUER: &str = "https://issuer.example";
const AUDIENCE: &str = "https://api.example";

/// Public key and signature sizes in octets, per parameter set (RFC 9964 §5 Table 1, FIPS 204
/// Table 2).
const SIZES: [(SigningAlg, usize, usize); 3] = [
    (SigningAlg::MlDsa44, 1312, 2420),
    (SigningAlg::MlDsa65, 1952, 3309),
    (SigningAlg::MlDsa87, 2592, 4627),
];

/// The string member `name` of `jwk`, if it has one.
fn member(jwk: &Jwk, name: &str) -> Option<String> {
    jwk.to_object()
        .get(name)
        .and_then(Value::as_str)
        .map(str::to_owned)
}

/// `jwk` with its `kid` (RFC 7517 §4.5) set, which `jwt::sign` copies into the header
/// (RFC 7515 §4.1.4).
fn with_kid(jwk: &Jwk, kid: &str) -> Result<Jwk, Error> {
    let mut object = jwk.to_object();
    object.insert("kid", kid);
    Jwk::from_object(&object)
}

/// Claims from [`ISSUER`] for [`AUDIENCE`], valid for five minutes (RFC 7519 §4.1.4).
fn claims() -> Claims {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("the system clock is after 1970")
        .as_secs();
    let mut claims = Claims::new();
    claims.iss = Some(ISSUER.into());
    claims.sub = Some("user-123".into());
    claims.aud = Some(Audience::One(AUDIENCE.into()));
    claims.exp = NumericDate::from_secs(i64::try_from(now).expect("in range") + 300);
    claims
}

/// The set the issuer publishes: an RSA key, then the EC and OKP keys of `jwks.json`, then the
/// public AKP key (RFC 7517 §5).
fn published_jwks(akp_public: &Jwk) -> String {
    let mut rsa = fixture_public_jwk("rsa-public").to_object();
    rsa.insert("kid", "rsa-2026");
    rsa.insert("alg", "RS256");
    rsa.insert("use", "sig");
    let mut keys = vec![Value::from(rsa)];
    let existing = json::parse(JWKS_JSON.as_bytes()).expect("jwks.json is JSON");
    let Some(Value::Array(members)) = existing.get("keys") else {
        panic!("jwks.json has a keys array");
    };
    keys.extend(members.iter().cloned());
    keys.push(Value::from(akp_public.to_object()));
    let mut document = Object::new();
    document.insert("keys", keys);
    document.to_json()
}

/// A protected header holding only `alg` (RFC 7515 §4.1.1).
fn alg_header(alg: &str) -> Result<ProtectedHeader, Error> {
    let mut header = Header::new();
    header.alg = Some(alg.into());
    ProtectedHeader::new(header)
}

#[test]
fn generate_sign_and_verify_with_a_set() -> Result<(), Error> {
    // docs:start post-quantum-signatures/generate
    // An ML-DSA-65 key as an AKP JWK: kty, alg, pub (1952 bytes) and priv (the 32-byte seed).
    let private_key = keys::generate_for(SigningAlg::MlDsa65)?;
    let public_key = private_key
        .to_public()
        .expect("an AKP key has a public half");
    // The JWK Thumbprint covers alg, kty and pub (RFC 9964 §6); use it as the kid.
    let kid = public_key.thumbprint_sha256();
    // docs:end post-quantum-signatures/generate
    assert_eq!(private_key.key_type(), KeyType::Akp);
    assert_eq!(member(&private_key, "alg").as_deref(), Some("ML-DSA-65"));
    let pub_bytes = b64url_decode(&member(&private_key, "pub").expect("pub"))?;
    let seed = b64url_decode(&member(&private_key, "priv").expect("priv"))?;
    assert_eq!(pub_bytes.len(), 1952, "RFC 9964 §5 Table 1");
    assert_eq!(seed.len(), 32, "RFC 9964 §4: priv is the 32-byte seed");
    assert_eq!(member(&public_key, "priv"), None, "RFC 9964 §3");
    let mut names: Vec<String> = private_key
        .to_object()
        .iter()
        .map(|(name, _)| name.to_owned())
        .collect();
    names.sort();
    assert_eq!(names, ["alg", "kty", "priv", "pub"]);
    assert_eq!(
        private_key.thumbprint_sha256(),
        kid,
        "the private key has the same thumbprint"
    );
    let KeyMaterial::Akp(akp) = public_key.material() else {
        panic!("an AKP key");
    };
    assert_eq!(akp.alg(), SigningAlg::MlDsa65);

    let claims = claims();
    // docs:start post-quantum-signatures/sign
    // The signing key carries the kid, so the JWT header names it (RFC 7515 §4.1.4).
    let mut signing_key = private_key.to_object();
    signing_key.insert("kid", kid.as_str());
    let signing_key = Jwk::from_object(&signing_key)?;
    let token = jwt::sign(
        &claims,
        &IssueOptions::new(SigningAlg::MlDsa65),
        &signing_key,
    )?;
    // docs:end post-quantum-signatures/sign
    let signature = b64url_decode(token.rsplit('.').next().expect("three parts"))?;
    assert_eq!(signature.len(), 3309, "RFC 9964 §5 Table 1");

    let published_jwks = published_jwks(&with_kid(&public_key, &kid)?);
    // docs:start post-quantum-signatures/verify-jwks
    // Your published JWK Set holds the new AKP key beside your RSA, EC and OKP keys:
    // {"keys":[{"kty":"RSA",...},{"kty":"EC",...},{"kty":"OKP",...},
    //          {"kty":"AKP","alg":"ML-DSA-65","pub":"...","kid":"..."}]}
    let jwks = JwkSet::from_json(published_jwks.as_bytes())?;
    let algs = [
        SigningAlg::RS256,
        SigningAlg::ES256,
        SigningAlg::Ed25519,
        SigningAlg::MlDsa65,
    ];
    let policy = Policy::new(&SystemClock, &algs)?
        .issuer(ISSUER)
        .audience(AUDIENCE);

    let verified = jwt::verify(&token, Keys::Set(&jwks), &policy)?;
    assert_eq!(verified.kid.as_deref(), Some(kid.as_str()));
    // docs:end post-quantum-signatures/verify-jwks
    assert_eq!(jwks.len(), 4, "every member of the mixed set is imported");
    assert_eq!(jwks.skipped(), 0);
    assert_eq!(verified.key_index, Some(3));
    assert_eq!(verified.alg, SigningAlg::MlDsa65);
    assert_eq!(verified.claims.sub.as_deref(), Some("user-123"));

    // Without ML-DSA-65 in the allow-list the token is refused (RFC 8725 §3.1).
    let classic = [SigningAlg::RS256, SigningAlg::ES256, SigningAlg::Ed25519];
    let classic_policy = Policy::new(&SystemClock, &classic)?
        .issuer(ISSUER)
        .audience(AUDIENCE);
    assert_eq!(
        jwt::verify(&token, Keys::Set(&jwks), &classic_policy)
            .unwrap_err()
            .code(),
        "AlgorithmNotAllowed"
    );
    Ok(())
}

#[test]
fn alg_binding() -> Result<(), Error> {
    let private_key = keys::generate_for(SigningAlg::MlDsa65)?;
    // docs:start post-quantum-signatures/alg-binding
    // The key's alg names one parameter set, so it can't sign (or verify) ML-DSA-87.
    let mut header = Header::new();
    header.alg = Some("ML-DSA-87".into());
    let protected = ProtectedHeader::new(header)?;
    let result = jws::sign_compact(&protected, b"hello", &private_key, &SignOptions::new());
    assert_eq!(result.unwrap_err().code(), "KeyAlgorithmMismatch");
    // docs:end post-quantum-signatures/alg-binding

    // RFC 9964 §3: alg is REQUIRED on an AKP key.
    let mut no_alg = private_key.to_public().expect("public half").to_object();
    no_alg.remove("alg");
    assert_eq!(Jwk::from_object(&no_alg).unwrap_err().code(), "InvalidKey");
    // RFC 9964 §4: priv is exactly 32 octets.
    let mut short_seed = private_key.to_object();
    short_seed.insert("priv", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    assert_eq!(
        Jwk::from_object(&short_seed).unwrap_err().code(),
        "InvalidKey"
    );
    // A seed that doesn't derive pub is refused at import (RFC 9964 §7.4).
    let mut other_seed = private_key.to_object();
    other_seed.insert("priv", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    assert_eq!(
        Jwk::from_object(&other_seed).unwrap_err().code(),
        "InvalidKey"
    );
    Ok(())
}

#[test]
fn sizes_hedged_signing_and_no_pem() -> Result<(), Error> {
    for (alg, pub_len, sig_len) in SIZES.iter() {
        let key = keys::generate_for(alg.clone())?;
        let public_key = key.to_public().expect("public half");
        let pub_bytes = b64url_decode(&member(&key, "pub").expect("pub"))?;
        assert_eq!(pub_bytes.len(), *pub_len, "{}", alg.as_str());
        let protected = alg_header(alg.as_str())?;
        // Hedged signing (FIPS 204 Algorithm 2 with fresh randomness): two signatures of the same
        // input differ, and both verify.
        let first = jws::sign_compact(&protected, b"hello", &key, &SignOptions::new())?;
        let second = jws::sign_compact(&protected, b"hello", &key, &SignOptions::new())?;
        assert_ne!(first, second, "{}", alg.as_str());
        let allowed = [alg.clone()];
        for token in [&first, &second] {
            jws::verify_compact(token, &public_key, &VerifyOptions::new(&allowed)?)?;
            let signature = b64url_decode(token.rsplit('.').next().expect("three parts"))?;
            assert_eq!(signature.len(), *sig_len, "{}", alg.as_str());
        }
        // No PEM or DER form for ML-DSA keys.
        for format in [KeyFormat::Pkcs8, KeyFormat::Spki] {
            assert_eq!(
                key.to_pem(format).unwrap_err().code(),
                "UnsupportedAlgorithm"
            );
            assert_eq!(
                public_key.to_der(format).unwrap_err().code(),
                "UnsupportedAlgorithm"
            );
        }
    }
    Ok(())
}

#[test]
fn reuse_key() -> Result<(), Error> {
    let generated = keys::generate_for(SigningAlg::MlDsa65)?;
    let private_jwk = generated.to_json();
    let public_jwk = generated
        .to_public()
        .expect("an AKP key has a public half")
        .to_json();
    drop(generated);
    let claims = claims();
    // docs:start post-quantum-signatures/reuse-key
    // Parse each key once. Importing the private key expands its seed, the costly step.
    let signer = Jwk::from_json(private_jwk.as_bytes())?;
    let verifier = Jwk::from_json(public_jwk.as_bytes())?;

    let token = jwt::sign(&claims, &IssueOptions::new(SigningAlg::MlDsa65), &signer)?;

    let algs = [SigningAlg::MlDsa65];
    let policy = Policy::new(&SystemClock, &algs)?
        .issuer(ISSUER)
        .audience(AUDIENCE);
    // The first verification decodes the public key and keeps it; later ones reuse it.
    let verified = jwt::verify(&token, Keys::One(&verifier), &policy)?;
    drop(signer); // wipes the seed and the expanded signing key
    // docs:end post-quantum-signatures/reuse-key
    assert_eq!(verified.alg, SigningAlg::MlDsa65);
    assert_eq!(verified.claims.sub.as_deref(), Some("user-123"));
    // A second verification with the same key gives the same result.
    let again = jwt::verify(&token, Keys::One(&verifier), &policy)?;
    assert_eq!(again.claims.sub.as_deref(), Some("user-123"));
    Ok(())
}
