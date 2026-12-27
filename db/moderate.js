// Comment moderation from the terminal. There is no admin page on purpose:
// only someone with the database connection string can use this.
//
//   npm run moderate                     reported and hidden comments
//   npm run moderate -- recent           the 30 newest comments
//   npm run moderate -- hide <comment>   hide a comment
//   npm run moderate -- restore <comment>  show it again and clear its reports
//   npm run moderate -- ban <user>       suspend an account and hide its comments
//   npm run moderate -- unban <user>     lift the suspension
const COLUMNS = `
  c.id as comment, c.user_id as user, u.display_name as name, c.recipe_id as recipe, c.body,
  (c.hidden_at is not null) as hidden, (u.banned_at is not null) as banned,
  (select count(*)::int from comment_reports r where r.comment_id = c.id) as reports,
  (select string_agg(distinct reason, ', ') from comment_reports r where r.comment_id = c.id) as reasons`;
const FROM = "from comments c join users u on u.id = c.user_id";

const commands = {
  reported: (client) =>
    client.query(`select ${COLUMNS} ${FROM}
      where c.hidden_at is not null or exists (select 1 from comment_reports r where r.comment_id = c.id)
      order by reports desc, c.created_at desc`),
  recent: (client) => client.query(`select ${COLUMNS} ${FROM} order by c.created_at desc limit 30`),
  hide: (client, id) => client.query("update comments set hidden_at = now() where id = $1 returning id", [id]),
  restore: async (client, id) => {
    await client.query("delete from comment_reports where comment_id = $1", [id]);
    return client.query("update comments set hidden_at = null where id = $1 returning id", [id]);
  },
  // Comments of banned accounts are filtered out when listed, so unbanning
  // brings them back without having to remember which were hidden.
  ban: (client, id) => client.query("update users set banned_at = now() where id = $1 returning id", [id]),
  unban: (client, id) => client.query("update users set banned_at = null where id = $1 returning id", [id]),
};
const LISTS = ["reported", "recent"];

async function main([name = "reported", id]) {
  const command = Object.hasOwn(commands, name) ? commands[name] : null;
  if (!command || (!LISTS.includes(name) && !/^\d+$/.test(id || ""))) {
    console.error("Usage: npm run moderate -- [reported | recent | hide <comment> | restore <comment> | ban <user> | unban <user>]");
    process.exitCode = 1;
    return;
  }
  const { Client } = require("pg");
  require("./env.js").loadEnvLocal();
  const client = new Client({ connectionString: process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL });
  await client.connect();
  try {
    const { rows } = await command(client, id);
    if (!LISTS.includes(name)) console.log(rows.length ? `Done: ${name} ${id}` : `Nothing found with id ${id}`);
    else if (!rows.length) console.log(name === "reported" ? "No reported or hidden comments." : "No comments yet.");
    else {
      rows.forEach((row) => {
        const flags = [row.hidden && "HIDDEN", row.banned && "BANNED", row.reports && `${row.reports} report(s): ${row.reasons}`].filter(Boolean);
        console.log(`\ncomment ${row.comment} on ${row.recipe}, by ${row.name} (user ${row.user}) ${flags.join(" | ")}\n  ${row.body.replace(/\s+/g, " ")}`);
      });
    }
  } finally {
    await client.end();
  }
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

module.exports = { commands };
