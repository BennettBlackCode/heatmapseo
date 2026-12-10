/**
 * Seals the provider keys typed into the Settings page before they are stored.
 *
 *   key      AES-256-GCM, derived with HKDF-SHA-256 from the HEATMAPSEO_SECRET secret
 *   value    "v1.<iv>.<ciphertext+tag>", base64url, a fresh 12-byte IV every time
 *   bound    the setting's name is authenticated with it, so one row's value can't
 *            be moved into another row
 *
 * HKDF does no stretching, so the secret itself has to be long and random
 * (`openssl rand -base64 32`). Anything shorter than MIN_SECRET is refused.
 *
 * Web Crypto only: runs the same on Workers and Node, with no Next.js imports,
 * because the Worker entry and the cron scheduler load it directly.
 */
export const MIN_SECRET = 32;

const enc = new TextEncoder();
const dec = new TextDecoder();
const keys = new Map<string, Promise<CryptoKey>>();

export const usableSecret = (secret: string | undefined): secret is string => typeof secret === "string" && secret.trim().length >= MIN_SECRET;

function b64url(bytes: Uint8Array) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text: string) {
  const bin = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function keyFor(secret: string) {
  const s = secret.trim();
  let key = keys.get(s);
  if (!key) {
    key = crypto.subtle
      .importKey("raw", enc.encode(s), "HKDF", false, ["deriveKey"])
      .then((raw) => crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("openlocal/settings") /* pre-rename; changing it would lock every saved key */, info: enc.encode("v1") }, raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]));
    keys.set(s, key);
  }
  return key;
}

/** Encrypt `value` for the setting called `name`. */
export async function seal(secret: string, name: string, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(name) }, await keyFor(secret), enc.encode(value));
  return `v1.${b64url(iv)}.${b64url(new Uint8Array(data))}`;
}

/** The value back, or null when it can't be read: a different secret, another row's value, or damage. */
export async function unseal(secret: string, name: string, sealed: string): Promise<string | null> {
  const [version, iv, data] = sealed.split(".");
  if (version !== "v1" || !iv || !data) return null;
  try {
    return dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64url(iv), additionalData: enc.encode(name) }, await keyFor(secret), fromB64url(data)));
  } catch {
    return null;
  }
}

/** SHA-256 as hex. API keys are 256 random bits, so a plain hash is enough to store them by. */
export async function sha256Hex(text: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(text)));
  let hex = "";
  for (const b of digest) hex += b.toString(16).padStart(2, "0");
  return hex;
}

/** `bytes` random bytes as base64url. */
export function randomToken(bytes: number) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
