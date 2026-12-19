// The samples of Guides › Post-quantum signatures (src/content/docs/guides/post-quantum-signatures.mdx).
//
// ML-DSA (FIPS 204) in JOSE, as RFC 9964 specifies it: an ML-DSA-65 key generated as an AKP JWK
// (RFC 9964 §3, §4), its JWK Thumbprint over alg, kty and pub (RFC 9964 §6) used as the kid, a JWT
// signed with ML-DSA-65 (RFC 9964 §5), and that JWT verified against a JWK Set (RFC 7517 §5) that
// holds the AKP key beside RSA, EC and OKP keys, with an explicit allow-list (RFC 8725 §3.1). The
// RSA, EC and OKP members are the public fixture keys (RFC 7515 A.2.1 and A.3.1, RFC 8037 A.1);
// the ML-DSA keys are generated, so only their shape is checked.
//
// The last test records the compatibility note of the guide: JOSESwift (the exact version in
// Package.resolved) fails a JWK Set that holds an AKP key, as a whole (its issue #494).

import Foundation
import JOSESwift
import Polyjose
import XCTest

final class PostQuantumSignaturesTests: XCTestCase {
    /// Public key and signature sizes in octets (RFC 9964 §5 Table 1, FIPS 204 Table 2).
    private let sizes: [(alg: String, pub: Int, signature: Int)] = [
        ("ML-DSA-44", 1312, 2420),
        ("ML-DSA-65", 1952, 3309),
        ("ML-DSA-87", 2592, 4627),
    ]

    /// The number of octets a base64url string (RFC 4648 §5) encodes.
    private func octets(_ text: String) throws -> Int {
        try base64urlDecode(text: text).count
    }

    /// The string member `name` of the JWK `jwk`.
    private func member(_ jwk: String, _ name: String) throws -> String? {
        try jsonObject(jwk)[name] as? String
    }

    /// JWT claims from `issuer` for `audience`, valid for five minutes (RFC 7519 §4.1.4).
    private func claims() -> String {
        let exp = Int64(Date().timeIntervalSince1970) + 300
        return #"{"iss":"\#(issuer)","sub":"\#(subject)","aud":"\#(audience)","exp":\#(exp)}"#
    }

    /// The public RSA fixture key as an issuer publishes it, with kid, alg and use.
    private func rsaMember() throws -> [String: Any] {
        var rsa = try jsonObject(try fixturePublicJwk("rsa-public"))
        rsa["kid"] = "rsa-2026"
        rsa["alg"] = "RS256"
        rsa["use"] = "sig"
        return rsa
    }

    /// The set an issuer publishes: an RSA key, the EC and OKP keys of jwks.json, then `akpPublic`.
    private func publishedJwks(_ akpPublic: String) throws -> String {
        let existing = try jsonObject(try fixtureJwks())["keys"] as? [[String: Any]] ?? []
        return try jsonText(["keys": [try rsaMember()] + existing + [try jsonObject(akpPublic)]])
    }

    func testGenerateSignAndVerifyWithASet() throws {
        // docs:start post-quantum-signatures/generate
        // An ML-DSA-65 key as an AKP JWK: kty, alg, pub (1952 bytes) and priv (the 32-byte seed).
        let privateJwk = try jwkGenerateForAlg(alg: "ML-DSA-65")
        let publicJwk = try jwkToPublic(jwk: privateJwk)
        // The JWK Thumbprint covers alg, kty and pub (RFC 9964 §6); use it as the kid.
        let kid = try jwkThumbprint(jwk: publicJwk)
        // docs:end post-quantum-signatures/generate
        XCTAssertEqual(Set(try jsonObject(privateJwk).keys), ["kty", "alg", "pub", "priv"])
        XCTAssertEqual(try member(privateJwk, "kty"), "AKP")
        XCTAssertEqual(try member(privateJwk, "alg"), "ML-DSA-65")
        XCTAssertEqual(try octets(try XCTUnwrap(try member(privateJwk, "pub"))), 1952, "RFC 9964 §5 Table 1")
        XCTAssertEqual(try octets(try XCTUnwrap(try member(privateJwk, "priv"))), 32, "RFC 9964 §4")
        XCTAssertEqual(Set(try jsonObject(publicJwk).keys), ["kty", "alg", "pub"], "RFC 9964 §3: no priv")
        XCTAssertEqual(try jwkThumbprint(jwk: privateJwk), kid, "the private key has the same thumbprint")

        let claims = claims()
        // docs:start post-quantum-signatures/sign
        // The signing key carries the kid, so the JWT header names it (RFC 7515 §4.1.4).
        // withKid is a helper of these samples: it adds the "kid" member to the JWK's JSON.
        let signingKey = try withKid(privateJwk, kid: kid)
        let token = try jwtSign(claims: claims, key: signingKey, options: JwtSignOptions(alg: "ML-DSA-65"))
        // docs:end post-quantum-signatures/sign
        XCTAssertEqual(try octets(token.components(separatedBy: ".")[2]), 3309, "RFC 9964 §5 Table 1")

        let jwks = try publishedJwks(try withKid(publicJwk, kid: kid))
        // docs:start post-quantum-signatures/verify-jwks
        // Your published JWK Set holds the new AKP key beside your RSA, EC and OKP keys:
        // {"keys":[{"kty":"RSA",...},{"kty":"EC",...},{"kty":"OKP",...},
        //          {"kty":"AKP","alg":"ML-DSA-65","pub":"...","kid":"..."}]}
        let verified = try jwtVerifyWithJwks(
            token: token,
            jwks: jwks,
            options: JwtVerifyOptions(
                allowedAlgs: ["RS256", "ES256", "Ed25519", "ML-DSA-65"],
                issuers: [issuer],
                audiences: [audience]
            )
        )
        // verified.kid == kid, verified.keyIndex == 3
        // docs:end post-quantum-signatures/verify-jwks
        XCTAssertEqual(verified.kid, kid)
        XCTAssertEqual(verified.keyIndex, 3)
        XCTAssertEqual(verified.alg, "ML-DSA-65")
        XCTAssertEqual(try jsonObject(verified.claims)["sub"] as? String, subject)

        // Without ML-DSA-65 in the allow-list the token is refused (RFC 8725 §3.1).
        let classic = JwtVerifyOptions(allowedAlgs: ["RS256", "ES256", "Ed25519"], issuers: [issuer], audiences: [audience])
        XCTAssertEqual(
            try errorCode { _ = try jwtVerifyWithJwks(token: token, jwks: jwks, options: classic) }, "AlgorithmNotAllowed")
    }

    func testAlgBinding() throws {
        let privateJwk = try jwkGenerateForAlg(alg: "ML-DSA-65")
        // docs:start post-quantum-signatures/alg-binding
        // The key's alg names one parameter set, so it can't sign (or verify) ML-DSA-87.
        var code: String?
        do {
            _ = try jwsSignCompact(
                payload: Data("hello".utf8), key: privateJwk,
                options: JwsSignOptions(protectedHeader: #"{"alg":"ML-DSA-87"}"#))
        } catch let error as PolyjoseError {
            code = error.code()  // "KeyAlgorithmMismatch"
        }
        // docs:end post-quantum-signatures/alg-binding
        XCTAssertEqual(code, "KeyAlgorithmMismatch")
        // RFC 9964 §3: alg is REQUIRED on an AKP key.
        var noAlg = try jsonObject(try jwkToPublic(jwk: privateJwk))
        noAlg["alg"] = nil
        let noAlgJwk = try jsonText(noAlg)
        XCTAssertEqual(try errorCode { _ = try jwkParse(jwk: noAlgJwk) }, "InvalidKey")
        // RFC 9964 §4: priv is exactly 32 octets, and it must derive pub (RFC 9964 §7.4).
        for seed in [String(repeating: "A", count: 42), String(repeating: "A", count: 43)] {
            var key = try jsonObject(privateJwk)
            key["priv"] = seed
            let jwk = try jsonText(key)
            XCTAssertEqual(try errorCode { _ = try jwkParse(jwk: jwk) }, "InvalidKey")
        }
    }

    func testSizesHedgedSigningAndNoPem() throws {
        for size in sizes {
            let privateJwk = try jwkGenerateForAlg(alg: size.alg)
            let publicJwk = try jwkToPublic(jwk: privateJwk)
            XCTAssertEqual(try octets(try XCTUnwrap(try member(privateJwk, "pub"))), size.pub, size.alg)
            let options = JwsSignOptions(protectedHeader: #"{"alg":"\#(size.alg)"}"#)
            // Hedged signing: two signatures of the same input differ, and both verify.
            let first = try jwsSignCompact(payload: Data("hello".utf8), key: privateJwk, options: options)
            let second = try jwsSignCompact(payload: Data("hello".utf8), key: privateJwk, options: options)
            XCTAssertNotEqual(first, second, size.alg)
            for token in [first, second] {
                _ = try jwsVerifyCompact(token: token, key: publicJwk, options: JwsVerifyOptions(allowedAlgs: [size.alg]))
                XCTAssertEqual(try octets(token.components(separatedBy: ".")[2]), size.signature, size.alg)
            }
            for format in ["pkcs8", "spki"] {
                XCTAssertEqual(
                    try errorCode { _ = try jwkToPem(jwk: privateJwk, format: format) }, "UnsupportedAlgorithm",
                    "\(size.alg) \(format)")
            }
        }
    }

    /// JOSESwift reads a JWK Set of RSA and EC keys, but fails the whole set once it also holds an
    /// AKP key (JOSESwift issue #494). polyjose imports every member of the same set.
    func testJoseSwiftFailsASetWithAnAkpKey() throws {
        let ec = (try jsonObject(try fixtureJwks())["keys"] as? [[String: Any]] ?? []).filter { $0["kty"] as? String == "EC" }
        let classic = try jsonText(["keys": [try rsaMember()] + ec])
        XCTAssertNoThrow(try JWKSet(data: Data(classic.utf8)))

        let publicJwk = try jwkToPublic(jwk: try jwkGenerateForAlg(alg: "ML-DSA-65"))
        let withAkp = try jsonText(["keys": [try rsaMember()] + ec + [try jsonObject(publicJwk)]])
        XCTAssertThrowsError(try JWKSet(data: Data(withAkp.utf8)))

        // polyjose takes the same set and picks the AKP key for an ML-DSA-65 token.
        let privateJwk = try jwkGenerateForAlg(alg: "ML-DSA-65")
        let set = try jsonText(["keys": [try rsaMember()] + ec + [try jsonObject(try jwkToPublic(jwk: privateJwk))]])
        let token = try jwtSign(claims: claims(), key: privateJwk, options: JwtSignOptions(alg: "ML-DSA-65"))
        let verified = try jwtVerifyWithJwks(
            token: token, jwks: set,
            options: JwtVerifyOptions(allowedAlgs: ["ML-DSA-65"], issuers: [issuer], audiences: [audience]))
        XCTAssertEqual(verified.keyIndex, 2)
    }

    func testReuseKey() throws {
        let privateJwk = try jwkGenerateForAlg(alg: "ML-DSA-65")
        let publicJwk = try jwkToPublic(jwk: privateJwk)
        let claims = claims()
        // docs:start post-quantum-signatures/reuse-key
        // Parse each key once. Importing the private key expands its seed, the costly step.
        let signer = try Key.fromJwk(jwk: privateJwk)
        let verifier = try Key.fromJwk(jwk: publicJwk)

        let token = try jwtSignWithKey(claims: claims, key: signer, options: JwtSignOptions(alg: "ML-DSA-65"))
        // The first verification decodes the public key and keeps it; later ones reuse it.
        let verified = try jwtVerifyWithKey(
            token: token,
            key: verifier,
            options: JwtVerifyOptions(
                allowedAlgs: ["ML-DSA-65"], issuers: ["https://issuer.example"], audiences: ["https://api.example"])
        )
        signer.close()  // wipes the seed and the expanded signing key
        verifier.close()
        // docs:end post-quantum-signatures/reuse-key
        XCTAssertEqual(verified.alg, "ML-DSA-65")
        XCTAssertEqual(try jsonObject(verified.claims)["sub"] as? String, subject)
        XCTAssertEqual(try octets(token.components(separatedBy: ".")[2]), 3309, "RFC 9964 §5 Table 1")
        let options = JwtSignOptions(alg: "ML-DSA-65")
        XCTAssertEqual(
            try errorCode { _ = try jwtSignWithKey(claims: claims, key: signer, options: options) }, "InvalidKey")
        XCTAssertEqual(try errorCode { _ = try verifier.alg() }, "InvalidKey")
    }
}
