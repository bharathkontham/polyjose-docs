// The samples of Guides › Post-quantum signatures (src/content/docs/guides/post-quantum-signatures.mdx).
//
// ML-DSA (FIPS 204) in JOSE, as RFC 9964 specifies it: an ML-DSA-65 key generated as an AKP JWK
// (RFC 9964 §3, §4), its JWK Thumbprint over alg, kty and pub (RFC 9964 §6) used as the kid, a JWT
// signed with ML-DSA-65 (RFC 9964 §5), and that JWT verified against a JWK Set (RFC 7517 §5) that
// holds the AKP key beside RSA, EC and OKP keys, with an explicit allow-list (RFC 8725 §3.1). The
// RSA, EC and OKP members are the public fixture keys (RFC 7515 A.2.1 and A.3.1, RFC 8037 A.1);
// the ML-DSA keys are generated, so only their shape is checked.

import dev.polyjose.*
import java.time.Instant
import java.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotEquals
import org.junit.jupiter.api.Test

class PostQuantumSignaturesTest {
    /** Public key and signature sizes in octets (RFC 9964 §5 Table 1, FIPS 204 Table 2). */
    private val sizes = mapOf(
        "ML-DSA-44" to (1312 to 2420),
        "ML-DSA-65" to (1952 to 3309),
        "ML-DSA-87" to (2592 to 4627),
    )

    /** The number of octets a base64url string (RFC 4648 §5) encodes. */
    private fun octets(text: String): Int = Base64.getUrlDecoder().decode(text).size

    /** JWT claims from ISSUER for AUDIENCE, valid for five minutes (RFC 7519 §4.1.4). */
    private fun claims(): String {
        val exp = Instant.now().epochSecond + 300
        return """{"iss":"$ISSUER","sub":"$SUBJECT","aud":"$AUDIENCE","exp":$exp}"""
    }

    /** The set an issuer publishes: an RSA key, the EC and OKP keys of jwks.json, then [akpPublic]. */
    private fun publishedJwks(akpPublic: String): String {
        val rsa = JSONObject(fixturePublicJwk("rsa-public")).put("kid", "rsa-2026").put("alg", "RS256").put("use", "sig")
        val keys = JSONArray().put(rsa)
        val existing = JSONObject(fixtureJwks()).getJSONArray("keys")
        for (i in 0 until existing.length()) keys.put(existing.getJSONObject(i))
        keys.put(JSONObject(akpPublic))
        return JSONObject().put("keys", keys).toString()
    }

    @Test
    fun generateSignAndVerifyWithASet() {
        // docs:start post-quantum-signatures/generate
        // An ML-DSA-65 key as an AKP JWK: kty, alg, pub (1952 bytes) and priv (the 32-byte seed).
        val privateJwk = jwkGenerateForAlg("ML-DSA-65")
        val publicJwk = jwkToPublic(privateJwk)
        // The JWK Thumbprint covers alg, kty and pub (RFC 9964 §6); use it as the kid.
        val kid = jwkThumbprint(publicJwk)
        // docs:end post-quantum-signatures/generate
        val key = JSONObject(privateJwk)
        assertEquals(setOf("kty", "alg", "pub", "priv"), key.keySet())
        assertEquals("AKP", key.getString("kty"))
        assertEquals("ML-DSA-65", key.getString("alg"))
        assertEquals(1952, octets(key.getString("pub")), "RFC 9964 §5 Table 1")
        assertEquals(32, octets(key.getString("priv")), "RFC 9964 §4")
        assertEquals(setOf("kty", "alg", "pub"), JSONObject(publicJwk).keySet(), "RFC 9964 §3: no priv")
        assertEquals(kid, jwkThumbprint(privateJwk), "the private key has the same thumbprint")

        val claims = claims()
        // docs:start post-quantum-signatures/sign
        // The signing key carries the kid, so the JWT header names it (RFC 7515 §4.1.4).
        val signingKey = JSONObject(privateJwk).put("kid", kid).toString()
        val token = jwtSign(claims, signingKey, JwtSignOptions(alg = "ML-DSA-65"))
        // docs:end post-quantum-signatures/sign
        assertEquals(3309, octets(token.substringAfterLast('.')), "RFC 9964 §5 Table 1")

        val jwks = publishedJwks(withKid(publicJwk, kid))
        // docs:start post-quantum-signatures/verify-jwks
        // Your published JWK Set holds the new AKP key beside your RSA, EC and OKP keys:
        // {"keys":[{"kty":"RSA",...},{"kty":"EC",...},{"kty":"OKP",...},
        //          {"kty":"AKP","alg":"ML-DSA-65","pub":"...","kid":"..."}]}
        val verified = jwtVerifyWithJwks(
            token = token,
            jwks = jwks,
            options = JwtVerifyOptions(
                allowedAlgs = listOf("RS256", "ES256", "Ed25519", "ML-DSA-65"),
                issuers = listOf(ISSUER),
                audiences = listOf(AUDIENCE),
            ),
        )
        // verified.kid == kid, verified.keyIndex == 3u
        // docs:end post-quantum-signatures/verify-jwks
        assertEquals(kid, verified.kid)
        assertEquals(3u, verified.keyIndex)
        assertEquals("ML-DSA-65", verified.alg)
        assertEquals(SUBJECT, JSONObject(verified.claims).getString("sub"))

        // Without ML-DSA-65 in the allow-list the token is refused (RFC 8725 §3.1).
        val classic = JwtVerifyOptions(allowedAlgs = listOf("RS256", "ES256", "Ed25519"), issuers = listOf(ISSUER), audiences = listOf(AUDIENCE))
        assertEquals("AlgorithmNotAllowed", errorCodeOf { jwtVerifyWithJwks(token, jwks, classic) })
    }

    @Test
    fun algBinding() {
        val privateJwk = jwkGenerateForAlg("ML-DSA-65")
        // docs:start post-quantum-signatures/alg-binding
        // The key's alg names one parameter set, so it can't sign (or verify) ML-DSA-87.
        val code = try {
            jwsSignCompact("hello".toByteArray(), privateJwk, JwsSignOptions(protectedHeader = """{"alg":"ML-DSA-87"}"""))
            null
        } catch (e: PolyjoseException) {
            e.code() // "KeyAlgorithmMismatch"
        }
        // docs:end post-quantum-signatures/alg-binding
        assertEquals("KeyAlgorithmMismatch", code)
        // RFC 9964 §3: alg is REQUIRED on an AKP key.
        val noAlg = JSONObject(jwkToPublic(privateJwk)).apply { remove("alg") }.toString()
        assertEquals("InvalidKey", errorCodeOf { jwkParse(noAlg) })
        // RFC 9964 §4: priv is exactly 32 octets, and it must derive pub (RFC 9964 §7.4).
        assertEquals("InvalidKey", errorCodeOf { jwkParse(JSONObject(privateJwk).put("priv", "A".repeat(42)).toString()) })
        assertEquals("InvalidKey", errorCodeOf { jwkParse(JSONObject(privateJwk).put("priv", "A".repeat(43)).toString()) })
    }

    @Test
    fun sizesHedgedSigningAndNoPem() {
        for ((alg, size) in sizes) {
            val privateJwk = jwkGenerateForAlg(alg)
            val publicJwk = jwkToPublic(privateJwk)
            assertEquals(size.first, octets(JSONObject(privateJwk).getString("pub")), alg)
            val options = JwsSignOptions(protectedHeader = """{"alg":"$alg"}""")
            // Hedged signing: two signatures of the same input differ, and both verify.
            val first = jwsSignCompact("hello".toByteArray(), privateJwk, options)
            val second = jwsSignCompact("hello".toByteArray(), privateJwk, options)
            assertNotEquals(first, second, alg)
            for (token in listOf(first, second)) {
                jwsVerifyCompact(token, publicJwk, JwsVerifyOptions(allowedAlgs = listOf(alg)))
                assertEquals(size.second, octets(token.substringAfterLast('.')), alg)
            }
            for (format in listOf("pkcs8", "spki")) {
                assertEquals("UnsupportedAlgorithm", errorCodeOf { jwkToPem(privateJwk, format) }, "$alg $format")
            }
        }
    }

    @Test
    fun reuseKey() {
        val privateJwk = jwkGenerateForAlg("ML-DSA-65")
        val publicJwk = jwkToPublic(privateJwk)
        val claims = claims()
        // docs:start post-quantum-signatures/reuse-key
        // Parse each key once. Importing the private key expands its seed, the costly step.
        val signer = Key.fromJwk(privateJwk)
        val verifier = Key.fromJwk(publicJwk)

        val token = jwtSignWithKey(claims, signer, JwtSignOptions(alg = "ML-DSA-65"))
        // The first verification decodes the public key and keeps it; later ones reuse it.
        val verified = jwtVerifyWithKey(
            token,
            verifier,
            JwtVerifyOptions(allowedAlgs = listOf("ML-DSA-65"), issuers = listOf(ISSUER), audiences = listOf(AUDIENCE)),
        )
        signer.close() // wipes the seed and the expanded signing key
        verifier.close()
        // docs:end post-quantum-signatures/reuse-key
        assertEquals("ML-DSA-65", verified.alg)
        assertEquals(SUBJECT, JSONObject(verified.claims).getString("sub"))
        assertEquals(3309, octets(token.substringAfterLast('.')), "RFC 9964 §5 Table 1")
        assertEquals("InvalidKey", errorCodeOf { jwtSignWithKey(claims, signer, JwtSignOptions(alg = "ML-DSA-65")) })
        assertEquals("InvalidKey", errorCodeOf { verifier.alg() })
    }
}
