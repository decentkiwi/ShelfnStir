import { SignJWT, jwtVerify } from "jose";
import { db } from "./db.js";

const PBKDF2_ITERATIONS = 100000;
const SESSION_COOKIE = "shelfnstir_session";
const SESSION_TTL_SECONDS = 60 * 60 * 24 * 30; // 30 days

function toHex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Number.parseInt(hex.substr(i * 2, 2), 16);
  return bytes;
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let mismatch = 0;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt, iterations: PBKDF2_ITERATIONS, hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return `pbkdf2$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(new Uint8Array(derivedBits))}`;
}

export async function verifyPassword(password, stored) {
  const parts = stored.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2") return false;
  const [, iterationsStr, saltHex, hashHex] = parts;
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const derivedBits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: fromHex(saltHex), iterations: Number(iterationsStr), hash: "SHA-256" },
    keyMaterial,
    256,
  );
  return timingSafeEqual(toHex(new Uint8Array(derivedBits)), hashHex);
}

// Recovery codes are 100 random bits, so a plain SHA-256 is enough to store
// them: unlike a password, there is nothing to guess. The alphabet leaves out
// I, L, O and U, which are easy to misread when copied by hand.
const RECOVERY_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export function createRecoveryCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  const letters = [...bytes].map((b) => RECOVERY_ALPHABET[b % 32]).join("");
  return letters.match(/.{5}/g).join("-");
}

export async function hashRecoveryCode(code) {
  const normalized = String(code).toUpperCase().replace(/[^0-9A-Z]/g, "").replace(/O/g, "0").replace(/[IL]/g, "1");
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(normalized));
  return toHex(new Uint8Array(digest));
}

export async function verifyRecoveryCode(code, storedHash) {
  return Boolean(storedHash) && timingSafeEqual(await hashRecoveryCode(code), storedHash);
}

// Refuse to run with a missing or weak signing secret instead of silently
// signing sessions with an empty key.
function jwtSecretKey(env) {
  if (typeof env.JWT_SECRET !== "string" || env.JWT_SECRET.length < 32) {
    throw new Error("JWT_SECRET must be set to at least 32 characters");
  }
  return new TextEncoder().encode(env.JWT_SECRET);
}

export async function issueSessionToken(env, user) {
  return new SignJWT({ sv: user.session_version })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(jwtSecretKey(env));
}

// The Secure attribute requires HTTPS. Browsers quietly treat localhost as
// HTTPS-equivalent for this, but native clients (iOS's URLSession) don't, so
// this needs to be conditional to let `wrangler dev` work for app testing.
function secureAttr(request) {
  return new URL(request.url).protocol === "https:" ? "Secure; " : "";
}

export function sessionCookieHeader(request, token) {
  return `${SESSION_COOKIE}=${token}; HttpOnly; ${secureAttr(request)}SameSite=Lax; Path=/; Max-Age=${SESSION_TTL_SECONDS}`;
}

export function clearSessionCookieHeader(request) {
  return `${SESSION_COOKIE}=; HttpOnly; ${secureAttr(request)}SameSite=Lax; Path=/; Max-Age=0`;
}

function readCookie(request, name) {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  const match = header.match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return match ? match[1] : null;
}

// Verifies the JWT AND that the account can still use it. JWTs are stateless,
// so signature+expiry alone would keep authenticating a deleted or banned
// account, or a session from before a password change, for the rest of the
// token's 30-day life. This lookup makes all three take effect immediately.
export async function getSessionUser(request, env) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const key = jwtSecretKey(env);
  let userId;
  let sessionVersion;
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    userId = Number(payload.sub);
    sessionVersion = Number(payload.sv ?? 0);
  } catch {
    return null;
  }
  const sql = db(env);
  const [user] = await sql`select id, email, display_name from users
    where id = ${userId} and session_version = ${sessionVersion} and banned_at is null`;
  if (!user) return null;
  return { id: Number(user.id), email: user.email, displayName: user.display_name };
}
