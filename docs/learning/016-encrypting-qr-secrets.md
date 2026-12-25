# 016 · Encrypting QR secrets

**In one sentence:** `QrSecretCipher` encrypts each member's QR secret with AES-256-GCM before it goes into `credentials.qr_secret`, and ties the result to its gym and credential, so a stolen database dump, or a secret copied onto another row, is useless without `QR_SECRET_KEY`.

```mermaid
flowchart LR
  secret["QR secret<br/>20 random bytes"] --> enc["QrSecretCipher.encrypt"]
  key["QR_SECRET_KEY<br/>32 bytes, env only"] --> enc
  aad["orgId:credentialId<br/>(not secret, but checked)"] --> enc
  iv["fresh 12-byte IV"] --> enc
  enc --> stored["v1.&lt;iv&gt;.&lt;ciphertext&gt;.&lt;tag&gt;<br/>credentials.qr_secret"]
  stored --> dec["QrSecretCipher.decrypt"]
  key --> dec
  aad --> dec
  dec -->|tag matches| ok["secret bytes"]
  dec -->|wrong key, row, gym or any changed byte| err["UnreadableQrSecretError"]
```

## Terms

- **AES-256-GCM:** a standard way to encrypt with a 32-byte key. Besides the ciphertext it produces a 16-byte **tag**, a checksum that only the key holder can compute. If any byte of the ciphertext, the IV or the AAD changes, decryption fails instead of returning garbage. This is called *authenticated encryption*.
- **IV (initialisation vector):** 12 random bytes used once per encryption. It isn't secret, so it's stored next to the ciphertext. Reusing an IV with the same key breaks GCM badly, so `encrypt` makes a new one every time.
- **AAD (additional authenticated data):** text that isn't encrypted but is covered by the tag. Ours is `orgId:credentialId`. A ciphertext copied to another credential or another gym has the wrong AAD there, so it fails to decrypt.
- **base64url:** base64 with `-` and `_` instead of `+` and `/`, and no `=` padding, so the stored value matches the database check `credentials_qr_secret_format`.

## Walk-through

1. **Startup:** `apps/api/src/config/config.ts` reads `QR_SECRET_KEY`. It must look exactly like the output of `openssl rand -base64 32` (43 characters plus `=`), or the API refuses to start, without printing the value. In production it also refuses a key whose bytes are all the same (the all-zero key or the test key), so a placeholder can't be copied into a real `.env`. The key is kept as a Node `KeyObject` in `AppConfig.qrSecretKey`: unlike a `Buffer`, a `KeyObject` prints as `SecretKeyObject {}`, so a stray `console.log(config)` can't show the key. The log redaction list also hides `qrSecretKey` and `authSecret`.
2. **Wiring:** `apps/api/src/app.module.ts` provides one `QrSecretCipher`, built from the config and exported like `AuditLog`, so the credentials and check-in modules can inject it. The cipher keeps the key in a `#key` field, which JavaScript really hides (TypeScript's `private` is only checked at compile time).
3. **Encrypting** (`apps/api/src/crypto/qr-secret-cipher.ts`, `encrypt`): the gym and credential ids must be lowercase UUIDs (they can't contain `:`, so `orgId:credentialId` always splits one way), then a new IV → `createCipheriv('aes-256-gcm', key, iv, { authTagLength: 16 })` → `setAAD(orgId:credentialId)` → ciphertext and tag → `v1.<iv>.<ct>.<tag>`.
4. **Decrypting** (`decrypt`): `parseStored` first rejects anything that isn't `v1` with exactly three non-empty base64url parts, a 12-byte IV and a 16-byte tag. Then GCM checks the tag. Every failure throws `UnreadableQrSecretError`, whose message names only the credential id.

The credentials module (next PR) will call `encrypt` when it issues a QR, and `GET /me/qr-secret` and the check-in scan will call `decrypt`.

## Why this way

- **Encrypt, don't hash.** Passwords are hashed because the server only ever compares them. A TOTP secret has to be *used*: the server computes the current code from it. So it must be readable by the server, and only by the server.
- **The key lives in the environment, the ciphertext in the database.** A dump of one is useless without the other. **Trade-off:** losing the key means reissuing every member's QR, so it's backed up with the other production secrets (ADR 0009, Consequences).
- **Node's `crypto`, no library.** AES-GCM is built in. A wrapper library would add a dependency without making the few lines here safer.
- **`v1.` prefix.** When the key is rotated, new values become `v2.` under a new key. The database guard from 015 only lets `qr_secret` change to a new version, so a rotation is visible and a silent swap isn't possible.
- **Strict parsing before decrypting.** Node's base64 decoder skips characters it doesn't understand and accepts short tags unless told otherwise. Checking the shape first means a corrupted value always fails the same way.

## What could go wrong

| Risk | Test (`apps/api/src/crypto/qr-secret-cipher.test.ts` unless noted) |
|---|---|
| A secret copied to another credential or gym still works | › refuses a secret copied to another credential / another gym |
| A changed byte goes unnoticed | › refuses a secret whose IV / ciphertext / tag was changed |
| A truncated tag weakens the check | › refuses a short tag |
| The same secret encrypts to the same text (leaks equal secrets) | › uses a fresh IV every time |
| A change to the format makes every stored secret unreadable | › reads a value written by plain AES-256-GCM |
| An error message leaks the secret | › names only the credential when it refuses |
| The output fails the database check | › writes v1 and three base64url parts |
| The API starts with a weak or missing key | `config.test.ts` › refuses to start with no / an empty / a 16-byte / a non-base64 QR secret key; › refuses the all-zero key / the test key in production |
| The key ends up in a log | › never shows the key when the cipher is printed or serialised; `logger.test.ts` › hides … secrets |

## Exercise

Add a `rotate(stored, binding, newCipher)` function in a test file only: decrypt with the old cipher, encrypt with a new one, and check that the old cipher can no longer read the result. Then think about this: what would have to change in `parseStored` and in the config so that the API can read both `v1` and `v2` values during a rotation?
