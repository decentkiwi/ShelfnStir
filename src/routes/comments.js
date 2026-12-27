import { db } from "../db.js";
import { getSessionUser } from "../auth.js";
import { json, jsonError } from "../respond.js";
import { contentProblem, REPORT_REASONS, REPORTS_TO_HIDE } from "../moderation.js";

const MAX_COMMENTS = 100;

export async function listComments(request, env, ctx, params) {
  const sql = db(env);
  const user = await getSessionUser(request, env);
  const viewerId = user ? user.id : 0;
  const rows = await sql`
    select c.id, c.body, c.created_at, c.user_id, u.display_name
    from comments c
    join users u on u.id = c.user_id
    where c.recipe_id = ${params.recipeId}
      and c.hidden_at is null
      and u.banned_at is null
      and not exists (select 1 from user_blocks b where b.blocker_id = ${viewerId} and b.blocked_id = c.user_id)
    order by c.created_at desc, c.id desc
    limit ${MAX_COMMENTS}
  `;
  return json({
    comments: rows.map((r) => ({
      id: Number(r.id),
      body: r.body,
      createdAt: r.created_at,
      displayName: r.display_name,
      mine: Number(r.user_id) === viewerId,
    })),
  });
}

export async function postComment(request, env, ctx, params) {
  const user = await getSessionUser(request, env);
  if (!user) return jsonError("Sign in to leave a comment", 401);

  const body = await request.json().catch(() => null);
  if (!body) return jsonError("Invalid JSON body");

  const text = typeof body.body === "string" ? body.body.trim() : "";
  if (!text || text.length > 2000) return jsonError("Comment must be 1-2000 characters");
  const problem = contentProblem(text);
  if (problem) return jsonError(problem);

  const sql = db(env);
  const [recipe] = await sql`select id from recipes where id = ${params.recipeId}`;
  if (!recipe) return jsonError("Recipe not found", 404);

  const [comment] = await sql`
    insert into comments (recipe_id, user_id, body)
    values (${params.recipeId}, ${user.id}, ${text})
    returning id, body, created_at
  `;

  return json({
    id: Number(comment.id),
    body: comment.body,
    createdAt: comment.created_at,
    displayName: user.displayName,
    mine: true,
  });
}

export async function deleteComment(request, env, ctx, params) {
  const user = await getSessionUser(request, env);
  if (!user) return jsonError("Not signed in", 401);
  const deleted = await db(env)`delete from comments where id = ${params.commentId} and user_id = ${user.id} returning id`;
  return deleted.length ? json({ ok: true }) : jsonError("Comment not found", 404);
}

// Finds a comment by someone other than the signed-in user.
async function othersComment(request, env, params) {
  const user = await getSessionUser(request, env);
  if (!user) return { error: jsonError("Sign in to do that", 401) };
  const [comment] = await db(env)`select id, user_id from comments where id = ${params.commentId}`;
  if (!comment) return { error: jsonError("Comment not found", 404) };
  if (Number(comment.user_id) === user.id) return { error: jsonError("That's your own comment") };
  return { user, comment };
}

export async function reportComment(request, env, ctx, params) {
  const { error, user, comment } = await othersComment(request, env, params);
  if (error) return error;
  const body = await request.json().catch(() => null);
  if (!REPORT_REASONS.includes(body?.reason)) return jsonError("Choose a reason for the report");

  const sql = db(env);
  await sql`
    insert into comment_reports (comment_id, user_id, reason)
    values (${comment.id}, ${user.id}, ${body.reason})
    on conflict (comment_id, user_id) do update set reason = excluded.reason
  `;
  await sql`
    update comments set hidden_at = now()
    where id = ${comment.id} and hidden_at is null
      and (select count(*) from comment_reports where comment_id = ${comment.id}) >= ${REPORTS_TO_HIDE}
  `;
  return json({ ok: true });
}

// Blocks the comment's author, so people never handle each other's user ids.
export async function blockCommenter(request, env, ctx, params) {
  const { error, user, comment } = await othersComment(request, env, params);
  if (error) return error;
  await db(env)`
    insert into user_blocks (blocker_id, blocked_id) values (${user.id}, ${comment.user_id}) on conflict do nothing
  `;
  return json({ ok: true });
}

export async function listBlocks(request, env) {
  const user = await getSessionUser(request, env);
  if (!user) return jsonError("Not signed in", 401);
  const rows = await db(env)`
    select b.blocked_id, u.display_name from user_blocks b join users u on u.id = b.blocked_id
    where b.blocker_id = ${user.id} order by b.created_at desc
  `;
  return json({ blocks: rows.map((r) => ({ id: Number(r.blocked_id), displayName: r.display_name })) });
}

export async function removeBlock(request, env, ctx, params) {
  const user = await getSessionUser(request, env);
  if (!user) return jsonError("Not signed in", 401);
  await db(env)`delete from user_blocks where blocker_id = ${user.id} and blocked_id = ${params.userId}`;
  return json({ ok: true });
}
