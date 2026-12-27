import { neon } from "@neondatabase/serverless";

// `env.SQL` is only set by the tests and the local dev server, which run the
// same queries against an in-process Postgres instead of Neon.
export function db(env) {
  return env.SQL || neon(env.DATABASE_URL);
}
