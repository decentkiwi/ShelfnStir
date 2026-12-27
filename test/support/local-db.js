// An in-process Postgres (PGlite) with the real schema and recipe content,
// exposed through the same tagged-template interface as Neon's HTTP driver.
// Used by the API tests and `npm run dev`, so neither can touch real data.
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require("@electric-sql/pglite");
const { seedContent } = require("../../db/seed.js");

// Runs when awaited, like a Neon query, so transaction() can order them.
function lazyQuery(client, strings, values) {
  const text = strings.reduce((sql, part, i) => `${sql}$${i}${part}`);
  const run = (target = client) => target.query(text, values).then((result) => result.rows);
  return { run, then: (resolve, reject) => run().then(resolve, reject) };
}

async function createLocalDb() {
  const pg = new PGlite();
  await pg.exec(fs.readFileSync(path.join(__dirname, "../../db/schema.sql"), "utf8"));
  const log = console.log;
  console.log = () => {};
  try {
    await seedContent(pg);
  } finally {
    console.log = log;
  }
  const sql = (strings, ...values) => lazyQuery(pg, strings, values);
  sql.transaction = (build) =>
    pg.transaction(async (tx) => {
      const results = [];
      for (const query of build(sql)) results.push(await query.run(tx));
      return results;
    });
  return { pg, sql };
}

module.exports = { createLocalDb };
