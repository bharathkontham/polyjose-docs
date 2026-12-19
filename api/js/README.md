# polyjose JavaScript API

The API of the `@polyjose/node` and `@polyjose/wasm` packages. Both export the same functions, types and errors, so this one reference covers both.

This reference is generated from the TypeScript declarations of the JavaScript packages in the polyjose repository at commit `08233f9` (the 0.6.0 release). They are the `.d.ts` files of the published `@polyjose/node` 0.6.0 and `@polyjose/wasm` 0.6.0 packages, with two changes for this reference: internal cross-references are left out of the doc comments, and the entry point exports the `Key` and `KeySet` classes directly, which declares the same values and types, so their members are documented here.

- Every function returns a Promise. A polyjose failure rejects it with a `PolyjoseError`: a subclass of `Error` whose `name` is `"PolyjoseError"` and whose read-only `code` is one of `ERROR_CODES`. Branch on `code`, never on `message`. [Errors](/concepts/errors/) explains each code.
- Each exported function is described on the {@link PolyjoseApi} interface, under the same name.
- `Key.fromJwk` parses a JWK once into a {@link Key}, and `KeySet.fromJwks` parses a JWK Set once into a {@link KeySet}. Pass the object wherever an operation takes a `key` or a `jwks`, and release it with `dispose()` (or `using`) when you're done. [Manage keys](/guides/manage-keys/) shows them in use.
- Algorithm names are the IANA JOSE registry strings. `ML-DSA-44`, `ML-DSA-65` and `ML-DSA-87` (RFC 9964) sign and verify like any other `alg`, with `AKP` keys. [Post-quantum signatures](/guides/post-quantum-signatures/) explains them.
- `ERROR_CODES` is the same list on every platform. `KeyNotFound`, `UserAuthenticationRequired` and `PlatformKeyFailed` come from platform keys, which Kotlin, Swift and Rust have; Node.js and the Web never report them.
- Verify and decrypt options take a required list of allowed algorithms (`allowedAlgs`, and `allowedEnc` for JWE). `none` is never accepted.
- [One API on every platform](/concepts/one-api/) lists the same operations in Rust, Kotlin and Swift.
