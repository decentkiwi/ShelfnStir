// Applies db/schema.sql, then seeds recipes/ingredients from data/recipes-data.js.
// Safe to re-run: schema uses IF NOT EXISTS, seed data uses upserts.
// Usage: npm run migrate  (reads DATABASE_URL_UNPOOLED from .env.local)

const fs = require("fs");
const path = require("path");
const { Client } = require("pg");
const { loadEnvLocal } = require("./env.js");

loadEnvLocal();

const { seedContent } = require("./seed.js");

async function main() {
  const connectionString = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Missing DATABASE_URL(_UNPOOLED) - run `neon link` first or check .env.local");
  }

  const client = new Client({ connectionString });
  await client.connect();

  try {
    console.log("Applying schema.sql...");
    const schemaSql = fs.readFileSync(path.join(__dirname, "schema.sql"), "utf8");
    await client.query(schemaSql);

    console.log("Seeding ingredients and recipes...");
    await client.query("BEGIN");
    await seedContent(client);
    await client.query("COMMIT");
    console.log("Migration complete.");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
