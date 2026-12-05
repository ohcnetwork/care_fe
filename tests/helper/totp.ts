import { createHmac } from "node:crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Decodes an RFC 4648 base32 string; spaces, dashes, padding and case are ignored. */
export function decodeBase32(input: string): Buffer {
  const clean = input.replace(/[\s=-]/g, "").toUpperCase();
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of clean) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error(`Invalid base32 character: ${char}`);
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Returns the RFC 6238 TOTP code (HMAC-SHA1, 30-second steps, 6 digits) for
 * a base32 secret, as authenticator apps and the backend (pyotp) compute it.
 * Use the `secret_key` from `POST /api/v1/mfa/totp/setup/` or the `secret`
 * of its `otpauth://` URI ({@link totpSecretFromUri}).
 *
 * The backend also accepts the previous and next code. To avoid a code that
 * expires mid-request, see {@link freshTotp}.
 */
export function totp(
  secret: string,
  { time = Date.now(), step = 30, digits = 6 } = {},
): string {
  const counter = Math.floor(time / 1000 / step);
  const message = Buffer.alloc(8);
  message.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac("sha1", decodeBase32(secret))
    .update(message)
    .digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 10 ** digits;
  return code.toString().padStart(digits, "0");
}

/**
 * Returns the current TOTP code, but waits for the next step when fewer than
 * `minSecondsLeft` (default 5) remain, so the code is still valid when the
 * request lands.
 */
export async function freshTotp(
  secret: string,
  { minSecondsLeft = 5 } = {},
): Promise<string> {
  const secondsLeft = 30 - ((Date.now() / 1000) % 30);
  if (secondsLeft < minSecondsLeft) {
    await new Promise((resolve) =>
      setTimeout(resolve, secondsLeft * 1000 + 50),
    );
  }
  return totp(secret);
}

/** Returns the `secret` parameter of an `otpauth://totp/…` URI. */
export function totpSecretFromUri(uri: string): string {
  const secret = new URL(uri).searchParams.get("secret");
  if (!secret) throw new Error(`No secret in ${uri}`);
  return secret;
}
