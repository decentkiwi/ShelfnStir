import { db } from "../db.js";
import {
  hashPassword,
  verifyPassword,
  issueSessionToken,
  sessionCookieHeader,
  clearSessionCookieHeader,
  getSessionUser,
  createRecoveryCode,
  hashRecoveryCode,
  verifyRecoveryCode,
} from "../auth.js";
import { contentProblem } from "../moderation.js";
import { json, jsonError } from "../respond.js";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 128;

// A well-formed hash that matches nothing. Login verifies against it when the
// email isn't registered, so "no such account" takes as long as "wrong
// password" and response timing can't be used to discover who has an account.
const DUMMY_HASH = `pbkdf2$100000$${"0".repeat(32)}$${"0".repeat(64)}`;

function normalizeEmail(email) {
  return typeof email === "string" ? email.trim().toLowerCase() : "";
}

function passwordProblem(password) {
  if (password.length < 8) return "Password must be at least 8 characters";
  if (password.length > MAX_PASSWORD_LENGTH) return `Password must be at most ${MAX_PASSWORD_LENGTH} characters`;
  return null;
}

async function signedInResponse(request, env, user, extra = {}) {
  const token = await issueSessionToken(env, user);
  return json(
    { id: Number(user.id), email: user.email, displayName: user.display_name, ...extra },
    { headers: { "Set-Cookie": sessionCookieHeader(request, token) } },
  );
}

export async function handleSignup(request, env) {
  const body = await request.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";
  const displayName = typeof body.displayName === "string" ? body.displayName.trim() : "";

  if (!EMAIL_RE.test(email) || email.length > MAX_EMAIL_LENGTH) return jsonError("Enter a valid email address");
  const weak = passwordProblem(password);
  if (weak) return jsonError(weak);
  if (!displayName || displayName.length > 40) return jsonError("Display name must be 1-40 characters");
  if (contentProblem(displayName)) return jsonError("Please choose a different display name");

  const sql = db(env);
  const [existing] = await sql`select id from users where email = ${email}`;
  if (existing) return jsonError("An account with that email already exists", 409);

  const passwordHash = await hashPassword(password);
  const recoveryCode = createRecoveryCode();
  const [user] = await sql`
    insert into users (email, password_hash, display_name, recovery_hash)
    values (${email}, ${passwordHash}, ${displayName}, ${await hashRecoveryCode(recoveryCode)})
    on conflict (email) do nothing
    returning id, email, display_name, session_version
  `;
  // Two sign-ups with the same email can both pass the check above.
  if (!user) return jsonError("An account with that email already exists", 409);

  // The only time the code is ever sent; only its hash is stored.
  return signedInResponse(request, env, user, { recoveryCode });
}

export async function handleLogin(request, env) {
  const body = await request.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const email = normalizeEmail(body.email);
  const password = typeof body.password === "string" ? body.password : "";

  if (password.length > MAX_PASSWORD_LENGTH || email.length > MAX_EMAIL_LENGTH) {
    return jsonError("Incorrect email or password", 401);
  }

  const sql = db(env);
  const [user] = await sql`select id, email, password_hash, display_name, session_version, banned_at from users where email = ${email}`;
  const passwordOk = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !passwordOk) {
    return jsonError("Incorrect email or password", 401);
  }

  if (user.banned_at) return jsonError("This account has been suspended for breaking the Terms of Use", 403);

  return signedInResponse(request, env, user);
}

// Forgotten password: the recovery code stands in for the password. It works
// once; a new code is issued with the new password.
export async function handleRecover(request, env) {
  const body = await request.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const email = normalizeEmail(body.email);
  const code = typeof body.recoveryCode === "string" ? body.recoveryCode.slice(0, 100) : "";
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const weak = passwordProblem(newPassword);
  if (weak) return jsonError(weak);

  const sql = db(env);
  const [found] = await sql`select id, recovery_hash, banned_at from users where email = ${email}`;
  // Same answer for an unknown email and a wrong code.
  if (!found || found.banned_at || !(await verifyRecoveryCode(code, found.recovery_hash))) {
    return jsonError("That email and recovery code don't match", 401);
  }

  const passwordHash = await hashPassword(newPassword);
  const recoveryCode = createRecoveryCode();
  const [user] = await sql`
    update users
    set password_hash = ${passwordHash},
        recovery_hash = ${await hashRecoveryCode(recoveryCode)},
        session_version = session_version + 1
    where id = ${found.id} and recovery_hash = ${found.recovery_hash}
    returning id, email, display_name, session_version
  `;
  if (!user) return jsonError("That email and recovery code don't match", 401);
  return signedInResponse(request, env, user, { recoveryCode });
}

// Loads the signed-in user and checks the password they just typed. Returns
// { error } or { user, body }.
async function confirmPassword(request, env, field) {
  const user = await getSessionUser(request, env);
  if (!user) return { error: jsonError("Not signed in", 401) };
  const body = await request.json().catch(() => null);
  const password = typeof body?.[field] === "string" ? body[field] : "";
  if (!password || password.length > MAX_PASSWORD_LENGTH) return { error: jsonError("Enter your current password") };
  const [row] = await db(env)`select password_hash from users where id = ${user.id}`;
  // 403, not 401: the session is fine, the typed password isn't.
  if (!row || !(await verifyPassword(password, row.password_hash))) return { error: jsonError("Incorrect password", 403) };
  return { user, body };
}

export async function handleChangePassword(request, env) {
  const { error, user, body } = await confirmPassword(request, env, "currentPassword");
  if (error) return error;
  const newPassword = typeof body.newPassword === "string" ? body.newPassword : "";
  const weak = passwordProblem(newPassword);
  if (weak) return jsonError(weak);

  const passwordHash = await hashPassword(newPassword);
  const [updated] = await db(env)`
    update users set password_hash = ${passwordHash}, session_version = session_version + 1
    where id = ${user.id}
    returning id, email, display_name, session_version
  `;
  return signedInResponse(request, env, updated);
}

export async function handleNewRecoveryCode(request, env) {
  const { error, user } = await confirmPassword(request, env, "password");
  if (error) return error;
  const recoveryCode = createRecoveryCode();
  await db(env)`update users set recovery_hash = ${await hashRecoveryCode(recoveryCode)} where id = ${user.id}`;
  return json({ recoveryCode });
}

export async function handleLogout(request) {
  return json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookieHeader(request) } });
}

export async function handleMe(request, env) {
  // null for guests: being signed out is normal, not an error.
  return json(await getSessionUser(request, env));
}

// Required by App Store Review Guideline 5.1.1(v): any app that lets people
// create an account must also let them delete it, in-app. Requires the
// current password so a stolen session cookie alone can't destroy the
// account. Deleting the user row cascades to favorites/shelves/comments and
// nulls out ratings.user_id (schema.sql), so no orphaned-but-owned data
// remains, while anonymous rating counts stay intact.
export async function handleDeleteAccount(request, env) {
  const { error, user } = await confirmPassword(request, env, "password");
  if (error) return error;
  await db(env)`delete from users where id = ${user.id}`;
  return json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookieHeader(request) } });
}
