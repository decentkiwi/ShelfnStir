const test = require("node:test");
const assert = require("node:assert/strict");

globalThis.crypto ??= require("node:crypto").webcrypto;
const { createLocalDb } = require("./support/local-db.js");
const { commands } = require("../db/moderate.js");

const ORIGIN = "https://shelf.test";
let worker;
let env;
let pg;

test.before(async () => {
  worker = (await import("../src/worker.js")).default;
  const local = await createLocalDb();
  pg = local.pg;
  const limiter = { limit: async () => ({ success: true }) };
  env = { SQL: local.sql, JWT_SECRET: "x".repeat(40), AUTH_LIMITER: limiter, WRITE_LIMITER: limiter };
});

test.after(() => pg.close());

// A tiny browser: remembers the session cookie between calls.
function visitor() {
  let cookie = "";
  return async function call(method, path, body, headers = {}) {
    const response = await worker.fetch(
      new Request(`${ORIGIN}/api/${path}`, {
        method,
        headers: { Origin: ORIGIN, ...(cookie ? { Cookie: cookie } : {}), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
      env,
      {},
    );
    const set = response.headers.get("Set-Cookie");
    if (set) cookie = set.split(";")[0];
    return { status: response.status, data: await response.json(), setCookie: set };
  };
}

let counter = 0;
async function member(name = "Sam") {
  counter += 1;
  const call = visitor();
  const email = `person${counter}@example.test`;
  const signup = await call("POST", "auth/signup", { email, password: "correct horse", displayName: name });
  assert.equal(signup.status, 200);
  return { call, email, id: signup.data.id, recoveryCode: signup.data.recoveryCode, setCookie: signup.setCookie };
}

test("the catalog lists every recipe and serves recipe details", async () => {
  const call = visitor();
  const list = await call("GET", "recipes");
  assert.equal(list.data.recipes.length, 43);
  const negroni = await call("GET", "recipes/negroni");
  assert.equal(negroni.data.name, "Negroni");
  assert.equal(negroni.data.glassInfo.name, "Rocks glass");
  assert.ok(negroni.data.about && negroni.data.variations.length);
  assert.equal((await call("GET", "recipes/nope")).status, 404);
});

test("sign up, sign out, and sign in", async () => {
  const { call, email, setCookie } = await member("Robin");
  assert.match(setCookie, /HttpOnly; Secure; SameSite=Lax/);
  assert.equal((await call("GET", "me")).data.displayName, "Robin");
  await call("POST", "auth/logout");
  const guest = await call("GET", "me");
  assert.deepEqual([guest.status, guest.data], [200, null]);
  assert.equal((await call("POST", "auth/login", { email, password: "wrong password" })).status, 401);
  assert.equal((await call("POST", "auth/login", { email: email.toUpperCase(), password: "correct horse" })).status, 200);
});

test("sign up rejects bad input and duplicate emails", async () => {
  const { email } = await member();
  const call = visitor();
  const good = { email: "new@example.test", password: "long enough", displayName: "New" };
  assert.equal((await call("POST", "auth/signup", { ...good, email })).status, 409);
  assert.equal((await call("POST", "auth/signup", { ...good, email: "nope" })).status, 400);
  assert.equal((await call("POST", "auth/signup", { ...good, password: "short" })).status, 400);
  assert.equal((await call("POST", "auth/signup", { ...good, displayName: "visit spam.com" })).status, 400);
});

test("a recovery code resets the password once and ends other sessions", async () => {
  const { call: oldSession, email, recoveryCode } = await member();
  const call = visitor();
  const attempt = { email, recoveryCode, newPassword: "brand new pass" };
  assert.equal((await call("POST", "auth/recover", { ...attempt, recoveryCode: "00000-00000-00000-00000" })).status, 401);
  assert.equal((await call("POST", "auth/recover", { ...attempt, email: "nobody@example.test" })).status, 401);

  const recovered = await call("POST", "auth/recover", { ...attempt, recoveryCode: recoveryCode.toLowerCase().replaceAll("-", " ") });
  assert.equal(recovered.status, 200);
  assert.notEqual(recovered.data.recoveryCode, recoveryCode);
  assert.equal((await call("GET", "me")).data.email, email);
  assert.equal((await oldSession("GET", "me")).data, null);

  assert.equal((await visitor()("POST", "auth/recover", attempt)).status, 401);
  assert.equal((await visitor()("POST", "auth/login", { email, password: "correct horse" })).status, 401);
  assert.equal((await visitor()("POST", "auth/login", { email, password: "brand new pass" })).status, 200);
});

test("changing the password needs the current one and ends other sessions", async () => {
  const { call, email } = await member();
  const other = visitor();
  await other("POST", "auth/login", { email, password: "correct horse" });
  assert.equal((await call("POST", "me/password", { currentPassword: "nope nope", newPassword: "another pass" })).status, 403);
  assert.equal((await call("POST", "me/password", { currentPassword: "correct horse", newPassword: "another pass" })).status, 200);
  assert.equal((await call("GET", "me")).data.email, email);
  assert.equal((await other("GET", "me")).data, null);
});

test("a new recovery code replaces the old one", async () => {
  const { call, email, recoveryCode } = await member();
  assert.equal((await call("POST", "me/recovery-code", { password: "nope nope" })).status, 403);
  const fresh = await call("POST", "me/recovery-code", { password: "correct horse" });
  const reset = (code) => visitor()("POST", "auth/recover", { email, recoveryCode: code, newPassword: "brand new pass" });
  assert.equal((await reset(recoveryCode)).status, 401);
  assert.equal((await reset(fresh.data.recoveryCode)).status, 200);
});

test("favorites and shelf belong to one account", async () => {
  const a = await member();
  const b = await member();
  await a.call("PUT", "favorites/negroni");
  await a.call("PUT", "shelf", { ingredientIds: ["gin", "campari", "gin"] });
  assert.deepEqual((await a.call("GET", "favorites")).data.recipeIds, ["negroni"]);
  assert.deepEqual((await a.call("GET", "shelf")).data.ingredientIds.sort(), ["campari", "gin"]);
  assert.deepEqual((await b.call("GET", "favorites")).data.recipeIds, []);
  assert.equal((await a.call("PUT", "shelf", { ingredientIds: ["unobtainium"] })).status, 400);
  await a.call("DELETE", "favorites/negroni");
  assert.deepEqual((await a.call("GET", "favorites")).data.recipeIds, []);
  assert.equal((await visitor()("GET", "favorites")).status, 401);
});

test("one device counts once per drink in ratings", async () => {
  const call = visitor();
  const rate = (rating, voterToken) => call("POST", "recipes/bijou/ratings", { rating, voterToken });
  await rate(2, "device-one");
  await rate(4, "device-one");
  await rate(5, "device-two");
  assert.deepEqual((await call("GET", "recipes/bijou/ratings")).data, { average: 4.5, count: 2 });
  assert.equal((await rate(6, "device-one")).status, 400);
});

test("comments can be posted, and deleted only by their author", async () => {
  const author = await member("Author");
  const other = await member("Other");
  const path = "recipes/daiquiri/comments";
  assert.equal((await visitor()("POST", path, { body: "hi" })).status, 401);
  assert.equal((await author.call("POST", path, { body: "Buy at http://spam.example" })).status, 400);
  const { data } = await author.call("POST", path, { body: "Great with aged rum." });
  assert.equal((await author.call("GET", path)).data.comments[0].mine, true);
  assert.equal((await other.call("GET", path)).data.comments[0].mine, false);
  assert.equal((await other.call("DELETE", `comments/${data.id}`)).status, 404);
  assert.equal((await author.call("DELETE", `comments/${data.id}`)).status, 200);
  assert.equal((await author.call("GET", path)).data.comments.length, 0);
});

test("three different people reporting a comment hides it, and it can be restored", async () => {
  const author = await member("Author");
  const path = "recipes/sazerac/comments";
  const { data } = await author.call("POST", path, { body: "Something unpleasant." });
  const report = (person, reason = "abuse") => person.call("POST", `comments/${data.id}/report`, { reason });
  const visible = async () => (await visitor()("GET", path)).data.comments.length;

  assert.equal((await report(author)).status, 400);
  const people = [await member(), await member(), await member()];
  assert.equal((await report(people[0], "because")).status, 400);
  await report(people[0]);
  await report(people[0], "spam");
  await report(people[1]);
  assert.equal(await visible(), 1);
  await report(people[2]);
  assert.equal(await visible(), 0);

  const queue = await commands.reported(pg);
  assert.equal(queue.rows.find((row) => Number(row.comment) === data.id).reports, 3);
  await commands.restore(pg, data.id);
  assert.equal(await visible(), 1);
  await commands.hide(pg, data.id);
  assert.equal(await visible(), 0);
});

test("blocking hides someone's comments from the blocker only", async () => {
  const author = await member("Blocked");
  const reader = await member();
  const path = "recipes/vesper/comments";
  const { data } = await author.call("POST", path, { body: "Hello." });
  await reader.call("POST", `comments/${data.id}/block`);
  assert.equal((await reader.call("GET", path)).data.comments.length, 0);
  assert.equal((await visitor()("GET", path)).data.comments.length, 1);
  const { blocks } = (await reader.call("GET", "blocks")).data;
  assert.equal(blocks[0].displayName, "Blocked");
  await reader.call("DELETE", `blocks/${blocks[0].id}`);
  assert.equal((await reader.call("GET", path)).data.comments.length, 1);
});

test("a banned account is signed out, can't return, and its comments disappear", async () => {
  const { call, email, id } = await member("Trouble");
  const path = "recipes/paloma/comments";
  await call("POST", path, { body: "Hello." });
  await commands.ban(pg, id);
  assert.equal((await call("GET", "me")).data, null);
  assert.equal((await visitor()("POST", "auth/login", { email, password: "correct horse" })).status, 403);
  assert.equal((await visitor()("GET", path)).data.comments.length, 0);
  await commands.unban(pg, id);
  assert.equal((await visitor()("GET", path)).data.comments.length, 1);
});

test("deleting an account needs the password and removes its data", async () => {
  const { call, email, id } = await member();
  await call("PUT", "favorites/negroni");
  await call("POST", "recipes/mojito/comments", { body: "Bye." });
  await call("POST", "recipes/mojito/ratings", { rating: 5, voterToken: "device-three" });
  assert.equal((await call("DELETE", "me", { password: "nope nope" })).status, 403);
  assert.equal((await call("DELETE", "me", { password: "correct horse" })).status, 200);
  assert.equal((await visitor()("POST", "auth/login", { email, password: "correct horse" })).status, 401);
  for (const table of ["favorites", "comments"]) {
    const { rows } = await pg.query(`select 1 from ${table} where user_id = $1`, [id]);
    assert.equal(rows.length, 0, table);
  }
  assert.equal((await visitor()("GET", "recipes/mojito/ratings")).data.count, 1);
});

test("a session cookie from before an account was deleted stops working", async () => {
  const { call } = await member();
  const stale = (await call("GET", "me")).data;
  await pg.query("delete from users where id = $1", [stale.id]);
  assert.equal((await call("GET", "me")).data, null);
});

test("writes from other sites, oversized bodies, and rate-limited calls are refused", async () => {
  const call = visitor();
  assert.equal((await call("POST", "auth/login", {}, { Origin: "https://evil.test" })).status, 403);
  assert.equal((await call("POST", "auth/login", {}, { "Content-Length": "99999" })).status, 413);
  const limited = { ...env, AUTH_LIMITER: { limit: async () => ({ success: false }) } };
  const response = await worker.fetch(new Request(`${ORIGIN}/api/auth/login`, { method: "POST", body: "{}" }), limited, {});
  assert.equal(response.status, 429);
});

test("the API refuses to sign sessions with a weak secret", async () => {
  const error = console.error;
  console.error = () => {};
  const response = await worker.fetch(
    new Request(`${ORIGIN}/api/auth/signup`, {
      method: "POST",
      body: JSON.stringify({ email: "weak@example.test", password: "long enough", displayName: "Weak" }),
    }),
    { ...env, JWT_SECRET: "short" },
    {},
  );
  console.error = error;
  assert.equal(response.status, 500);
});
