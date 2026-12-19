/**
 * The polyjose JavaScript API, shared unchanged by
 * `@polyjose/node` and `@polyjose/wasm`. Each package's entry binds it to its native layer:
 *
 * ```ts
 * export const { version, errorCodes, jwsVerifyCompact, ... } = createApi(backend);
 * export { PolyjoseError, ERROR_CODES } from "./api.js";
 * ```
 *
 * The facade adds idiom only: Promises, object↔JSON, JS type checks
 * (`TypeError`), `null` → `undefined`, the JS clock for JWT `now`, and `PolyjoseError`.
 * Policy, defaults and every JOSE check stay in the core.
 *
 * Key objects: `Key.fromJwk` and `KeySet.fromJwks` parse a key once; the
 * operations that take a `key` or `jwks` accept one in place of the JWK text and call the
 * backend's `…WithKey` twin, which the packages don't export.
 */
/// <reference lib="esnext.disposable" preserve="true" />
import type { Backend } from "./backend.js";
import { type ErrorCode } from "./error-codes.js";
import type { EcCurve, JsonInput, JsonObject, JweDecrypted, JweDecryptOptions, JweEncryptOptions, JweJsonForm, JweRecipient, Jwk, JwkObject, JwkSelector, JwkSet, JwsSigner, JwsSignOptions, JwsUnverified, JwsVerified, JwsVerifyOptions, JwtNestedVerified, JwtSignOptions, JwtUnverified, JwtVerified, JwtVerifyOptions, KeyFormat, OkpCurve, ThumbprintHash } from "./types.js";
export type * from "./types.js";
export type { Backend } from "./backend.js";
export { ERROR_CODES, type ErrorCode } from "./error-codes.js";
/**
 * A polyjose failure. `code` is one of {@link ERROR_CODES}, the core's stable
 * `Error::code()`: match on it, never on `message`, which may be reworded. Neither
 * ever contains key material or input bytes.
 */
export declare class PolyjoseError extends Error {
    readonly name = "PolyjoseError";
    /** The stable error code. */
    readonly code: ErrorCode;
    constructor(code: ErrorCode, message: string);
}
/**
 * A key parsed once from a JWK, for every operation that takes a `key`: pass it in
 * place of the JWK. Make one with `Key.fromJwk` and release it with `dispose()` (or `using`) when
 * you're done: release is the only timely wipe of its secret, since garbage collection may never
 * run.
 *
 * - It holds its key in Rust and returns public data only: `JSON.stringify` gives
 *   `{}` and `util.inspect` no member.
 * - It is bound to what its JWK allows, and to `alg` if given at construction.
 *   Verify and decrypt still need their allow-lists; a key never adds an algorithm to one
 *   (RFC 8725 §3.1).
 * - The members are methods: `alg()`, `kty()`, `crv()`, `kid()` and `isPrivate()`
 *   return synchronously; `publicJwk()` and `thumbprint()` return Promises, as operations do.
 * - After `dispose()` every member and every operation given the key rejects or throws a
 *   `PolyjoseError` with code `InvalidKey`; an operation already running completes.
 * - A key object of the other polyjose package, or of another API, is `InvalidKey`.
 */
export declare class Key {
    /** Key objects are made by the package's `Key.fromJwk` only. */
    private constructor();
    /**
     * Parses `jwk` once (RFC 7517 §4) with every check of the JWK operations, so a key they would
     * refuse is refused here with the same code. With `alg`, the key is bound to that one
     * algorithm, which its type must serve and its JWK `alg` (if any) must equal, or
     * `KeyAlgorithmMismatch` (RFC 8725 §3.1). Call it on the `Key` your package exports.
     */
    static fromJwk(jwk: Jwk, alg?: string): Promise<Key>;
    /** The bound algorithm (the JWK's `alg` or the one given to `fromJwk`), or `undefined` (RFC 7517 §4.4). */
    alg(): string | undefined;
    /** The key type: `oct`, `RSA`, `EC`, `OKP` or `AKP` (RFC 7517 §4.1). */
    kty(): string;
    /** The curve of an `EC` or `OKP` key (RFC 7518 §6.2.1.1, RFC 8037 §2), else `undefined`. */
    crv(): string | undefined;
    /** The key ID (RFC 7517 §4.5), or `undefined`. */
    kid(): string | undefined;
    /** Whether the key holds secret material: a private key, or any `oct` key (RFC 7518 §6.4). */
    isPrivate(): boolean;
    /**
     * The public JWK (RFC 7517 §4, RFC 7518 §6.2.2, §6.3.2, RFC 8037 §2) as an object: no private
     * member. An `oct` key has none and rejects with `UnsupportedAlgorithm` (RFC 7518 §6.4).
     */
    publicJwk(): Promise<JwkObject>;
    /**
     * The JWK Thumbprint (RFC 7638 §3) under `hash`, as `jwkThumbprint` computes it (absent is
     * SHA-256, RFC 9278 §5). Never publish the thumbprint of a low-entropy `oct` key (RFC 7638 §7).
     */
    thumbprint(hash?: ThumbprintHash): Promise<string>;
    /** Releases the key: idempotent; its secret is wiped once no operation holds it. */
    dispose(): void;
    /** `dispose()`, for `using` (ECMAScript explicit resource management). */
    [Symbol.dispose](): void;
}
/**
 * A JWK Set parsed once (RFC 7517 §5), for `jwtVerifyWithJwks` and
 * `jwtDecryptNestedWithJwks`: pass it in place of the set. Key selection is unchanged.
 * Release it with `dispose()` (or `using`), as a {@link Key}.
 */
export declare class KeySet {
    /** Key set objects are made by the package's `KeySet.fromJwks` only. */
    private constructor();
    /**
     * Parses `jwks` once, as `jwtVerifyWithJwks` does: members polyjose can't use are skipped
     * (RFC 7517 §5). Call it on the `KeySet` your package exports.
     */
    static fromJwks(jwks: JwkSet): Promise<KeySet>;
    /** Releases the set: idempotent. */
    dispose(): void;
    /** `dispose()`, for `using`. */
    [Symbol.dispose](): void;
}
/** `jweEncryptCompact`'s options with exactly one recipient whose `key` is a {@link Key}. */
type JweEncryptToKeyOptions = Omit<JweEncryptOptions, "recipients"> & Record<"recipients", readonly [Omit<JweRecipient, "key"> & Record<"key", Key>]>;
/** Every operation of the JavaScript API, each returning a Promise. */
export interface PolyjoseApi {
    /** The polyjose crate version. */
    version(): Promise<string>;
    /** The stable error codes, equal to the core's `Error::CODES`. */
    errorCodes(): Promise<string[]>;
    /** base64url without padding (RFC 4648 §5, RFC 7515 §2). */
    base64urlEncode(bytes: Uint8Array): Promise<string>;
    /** Strict, canonical base64url decoding (RFC 4648 §5, §3.5). */
    base64urlDecode(text: string): Promise<Uint8Array>;
    /**
     * This doesn't check the signature: anyone can write these values, so don't use them for
     * authorization or trust decisions until you verify the token. Verify it with `jwtVerify` or
     * `jwsVerifyCompact`.
     *
     * Reads the protected header of a compact JWS (3 parts, RFC 7515 §7.1) or JWE (5 parts,
     * RFC 7516 §7.1) without verifying or decrypting anything. Only the first part
     * is read, so for a nested JWT this is the outer JWE's header. It runs the same strict checks
     * as verify: at most 1 MiB, strict base64url, one I-JSON object with no duplicate member, and
     * the registered parameter types.
     *
     * Sanitise a `kid` before using it in a lookup, and take keys from your own configuration, not
     * from `jku` or `x5u` (RFC 8725 §3.10). After reading `iss` to choose a key set, verify with
     * that issuer in `issuers` (RFC 8725 §3.8). A JWK Set already selects by `kid` in
     * `jwtVerifyWithJwks`.
     *
     * Rejects with `InvalidFormat` (over 1 MiB, not 3 or 5 parts), `InvalidBase64`, `InvalidJson`
     * or `InvalidHeader`.
     */
    decodeProtectedHeaderUnverified(token: string): Promise<JsonObject>;
    /**
     * This doesn't check the signature: anyone can write these values, so don't use them for
     * authorization or trust decisions until you verify the token. Verify it with `jwsVerifyCompact`.
     *
     * Reads the protected header and the payload of a compact JWS without verifying it
     * (RFC 7515 §7.1). It runs exactly verify's parsing steps and nothing after
     * them, so `alg: "none"`, an unknown `alg` and an unknown `crit` entry come back as data. A
     * `b64: false` payload is the payload part's octets (RFC 7797 §3); a detached payload is empty
     * (RFC 7515 Appendix F). The JWS JSON serialization is not accepted.
     *
     * Sanitise a `kid` before using it in a lookup, and take keys from your own configuration, not
     * from `jku` or `x5u` (RFC 8725 §3.10).
     *
     * Rejects with `InvalidFormat` (over 1 MiB, not 3 parts, a JSON serialization),
     * `InvalidBase64`, `InvalidJson` or `InvalidHeader`.
     */
    decodeJwsUnverified(jws: string): Promise<JwsUnverified>;
    /**
     * This doesn't check the signature: anyone can write these values, so don't use them for
     * authorization or trust decisions until you verify the token. Verify it with `jwtVerify`.
     *
     * Reads the header and the claims of a compact signed JWT without verifying or validating it
     * (RFC 7519 §7.2). Registered claims are type-checked, but none is validated:
     * there is no `exp`, `nbf`, `iat`, `iss`, `sub`, `aud` or `typ` check and no clock.
     *
     * After reading `iss` to choose a key set, verify with that issuer in `issuers`
     * (RFC 8725 §3.8). Sanitise a `kid` before using it in a lookup, and take keys from your own
     * configuration, not from `jku` or `x5u` (RFC 8725 §3.10). A JWK Set already selects by `kid`
     * in `jwtVerifyWithJwks`.
     *
     * Rejects as `decodeJwsUnverified` does, plus `InvalidHeader` for `b64: false` or `cty: "JWT"`
     * (RFC 7797 §7, RFC 7519 §5.2), `InvalidJson` for claims that are not one JSON object, and
     * `InvalidClaim` for a mistyped registered claim. A five-part token (a nested JWT) is
     * `InvalidFormat`.
     */
    decodeJwtUnverified(token: string): Promise<JwtUnverified>;
    /** Validates a JWK (RFC 7517 §4, RFC 7518 §6, RFC 8037 §2) and returns the core's serialization. */
    jwkParse(jwk: Jwk): Promise<JwkObject>;
    /** The public half of a JWK (RFC 7517 §4, RFC 7518 §6.2.1, §6.3.1). */
    jwkToPublic(jwk: Jwk): Promise<JwkObject>;
    /**
     * The JWK Thumbprint (RFC 7638 §3, §3.4), base64url: 43, 64 or 86 characters for SHA-256,
     * SHA-384 or SHA-512. An absent `hash` (or `null`) is the core default, SHA-256
     * (RFC 9278 §5). Any other name fails with `UnsupportedAlgorithm` from the core, after the key's
     * own import errors. Never publish the thumbprint of a password or other
     * low-entropy `oct` key, or use it as a `kid`: it is an unsalted fast hash of the secret
     * (RFC 7638 §7).
     */
    jwkThumbprint(jwk: Jwk, hash?: ThumbprintHash): Promise<string>;
    /**
     * The JWK Thumbprint URI (RFC 9278 §3), `urn:ietf:params:oauth:jwk-thumbprint:<name>:<thumbprint>`,
     * always with the IANA hash name (`sha-256`, `sha-384`, `sha-512`; RFC 9278 §4). `hash` is as
     * for `jwkThumbprint`.
     */
    jwkThumbprintUri(jwk: Jwk, hash?: ThumbprintHash): Promise<string>;
    /**
     * The one key of a JWK Set (RFC 7517 §5) that `selector` picks by `kid`, `alg` and `keyUse`,
     * under the core rule (`JwkSet::select`). An absent selector (or `{}`) matches
     * every member. No match rejects with `NoMatchingKey`, two or more with `MultipleMatchingKeys`
     * (RFC 7517 §5.1 gives a set's order no meaning); an `alg` or `keyUse` the core refuses with
     * `UnsupportedAlgorithm`, after the set's own import errors.
     *
     * The key may be private (`d`, `k`): call `jwkToPublic` before publishing it. Selection never
     * authorizes an algorithm, so pass the key only to an operation with an allow-list, and pair a
     * `kid` from an untrusted header with `alg`. A server maps `NoMatchingKey` and
     * `MultipleMatchingKeys` to one opaque client error, such as `invalid_token` (RFC 6750 §3.1).
     */
    jwksSelect(jwks: JwkSet, selector?: JwkSelector): Promise<JwkObject>;
    /** A random `oct` key of `lenBytes` octets (RFC 7518 §6.4), from the OS CSPRNG. */
    jwkGenerateOct(lenBytes: number): Promise<JwkObject>;
    /** A random EC private key (RFC 7518 §6.2). */
    jwkGenerateEc(crv: EcCurve): Promise<JwkObject>;
    /** A random OKP private key (RFC 8037 §2). */
    jwkGenerateOkp(crv: OkpCurve): Promise<JwkObject>;
    /** A random key for a JWS `alg`, JWE `alg` or `enc` (RFC 7518 §7.1 registry), with `alg` set. */
    jwkGenerateForAlg(alg: string): Promise<JwkObject>;
    /** Imports one RFC 7468 PEM block. */
    jwkFromPem(pem: string): Promise<JwkObject>;
    /** Imports DER in the structure `format` names; no sniffing. */
    jwkFromDer(der: Uint8Array, format: KeyFormat): Promise<JwkObject>;
    /** Exports a JWK as PEM (RFC 7468). */
    jwkToPem(jwk: Jwk, format: KeyFormat): Promise<string>;
    /** Exports a JWK as DER. */
    jwkToDer(jwk: Jwk, format: KeyFormat): Promise<Uint8Array>;
    /** Signs in the JWS Compact Serialization (RFC 7515 §5.1, §7.1); `key` is a JWK or a {@link Key}. */
    jwsSignCompact(payload: Uint8Array, key: Jwk | Key, options: JwsSignOptions): Promise<string>;
    /** Signs in the flattened JWS JSON Serialization (RFC 7515 §7.2.2); returns JSON text. */
    jwsSignFlattened(payload: Uint8Array, signer: JwsSigner, detached?: boolean): Promise<string>;
    /** Signs in the general JWS JSON Serialization (RFC 7515 §7.2.1); returns JSON text. */
    jwsSignGeneral(payload: Uint8Array, signers: readonly JwsSigner[], detached?: boolean): Promise<string>;
    /** Verifies a compact JWS against an explicit allow-list (RFC 7515 §5.2, RFC 8725 §3.1). */
    jwsVerifyCompact(token: string, key: Jwk | Key, options: JwsVerifyOptions): Promise<JwsVerified>;
    /** Verifies a flattened or general JWS JSON Serialization (RFC 7515 §7.2, §5.2). */
    jwsVerifyJson(jws: JsonInput, key: Jwk | Key, options: JwsVerifyOptions): Promise<JwsVerified>;
    /**
     * Encrypts to one recipient in the JWE Compact Serialization (RFC 7516 §5.1, §7.1). The one
     * recipient's `key` may be a {@link Key}; with several recipients, and in
     * `jweEncryptJson` and `jwtEncryptNested`, keys are JWKs.
     */
    jweEncryptCompact(plaintext: Uint8Array, options: JweEncryptOptions | JweEncryptToKeyOptions): Promise<string>;
    /** Encrypts in a JWE JSON Serialization (RFC 7516 §7.2); returns JSON text. */
    jweEncryptJson(plaintext: Uint8Array, options: JweEncryptOptions, form: JweJsonForm): Promise<string>;
    /** Decrypts a compact JWE against explicit allow-lists (RFC 7516 §5.2, RFC 8725 §3.1). */
    jweDecryptCompact(token: string, key: Jwk | Key, options: JweDecryptOptions): Promise<JweDecrypted>;
    /** Decrypts a flattened or general JWE JSON Serialization (RFC 7516 §7.2, §5.2). */
    jweDecryptJson(jwe: JsonInput, key: Jwk | Key, options: JweDecryptOptions): Promise<JweDecrypted>;
    /** Issues a signed JWT (RFC 7519 §7.1). */
    jwtSign(claims: JsonInput, key: Jwk | Key, options: JwtSignOptions): Promise<string>;
    /** Validates a signed JWT with one key (RFC 7519 §7.2). */
    jwtVerify(token: string, key: Jwk | Key, options: JwtVerifyOptions): Promise<JwtVerified>;
    /** Validates a signed JWT with a JWK Set or a {@link KeySet} (RFC 7517 §5). */
    jwtVerifyWithJwks(token: string, jwks: JwkSet | KeySet, options: JwtVerifyOptions): Promise<JwtVerified>;
    /** Encrypts a signed JWT as a nested JWT, `cty: "JWT"` (RFC 7519 §5.2, §11.2). */
    jwtEncryptNested(signedJwt: string, options: JweEncryptOptions): Promise<string>;
    /** Decrypts and validates a nested JWT with one verification key (RFC 7519 §7.2 step 8). */
    jwtDecryptNested(token: string, decryptKey: Jwk | Key, decryptOptions: JweDecryptOptions, key: Jwk | Key, verifyOptions: JwtVerifyOptions): Promise<JwtNestedVerified>;
    /** Decrypts and validates a nested JWT with a JWK Set for the inner signature. */
    jwtDecryptNestedWithJwks(token: string, decryptKey: Jwk | Key, decryptOptions: JweDecryptOptions, jwks: JwkSet | KeySet, verifyOptions: JwtVerifyOptions): Promise<JwtNestedVerified>;
    /** The error class every operation rejects with for a core failure. */
    readonly PolyjoseError: typeof PolyjoseError;
    /** The key object class of this API: `Key.fromJwk` makes keys its operations accept. */
    readonly Key: typeof Key;
    /** The key set object class of this API. */
    readonly KeySet: typeof KeySet;
}
/** Binds the facade to one native layer. Internal to the packages. */
export declare function createApi(backend: Backend): PolyjoseApi;
