-- Shelf&Stir schema.
-- Recipes stay the build-time source of truth for static page generation;
-- users/favorites/shelves/ratings/comments are read and written at runtime
-- by the Cloudflare Worker API (src/).

create table if not exists recipes (
  id text primary key,              -- slug, e.g. 'margarita'
  name text not null,
  type text not null,
  summary text not null,
  time_minutes integer not null,
  strength text not null,
  image_path text not null,
  created_at timestamptz not null default now()
);

-- Serving glass (a key from data/glassware.js, e.g. 'coupe'). Added after the
-- table existed, so it's an ALTER; seeded by db/migrate.js.
alter table recipes add column if not exists glass text;

-- Editorial notes shown on each recipe page: a short background paragraph and
-- a list of variations. Seeded from db/recipe-notes.js by db/migrate.js.
alter table recipes add column if not exists about text;
alter table recipes add column if not exists variations text[] not null default '{}';

create table if not exists recipe_tags (
  recipe_id text not null references recipes(id) on delete cascade,
  tag text not null,
  primary key (recipe_id, tag)
);

create table if not exists recipe_ingredients (
  recipe_id text not null references recipes(id) on delete cascade,
  position integer not null,
  display_text text not null,
  primary key (recipe_id, position)
);

create table if not exists recipe_method_steps (
  recipe_id text not null references recipes(id) on delete cascade,
  position integer not null,
  instruction text not null,
  primary key (recipe_id, position)
);

create table if not exists ingredients (
  id text primary key,              -- canonical name, e.g. 'blanco tequila'
  category text not null            -- spirits | liqueurs | produce | mixers | pantry
);

-- false for category-alias ingredients like 'whiskey' that only exist via
-- ingredientEquivalents (picking 'bourbon' or 'rye whiskey' satisfies it)
-- and should never appear as their own checkbox in the pantry picker.
alter table ingredients add column if not exists is_selectable boolean not null default true;

create table if not exists recipe_required_ingredients (
  recipe_id text not null references recipes(id) on delete cascade,
  ingredient_id text not null references ingredients(id) on delete cascade,
  primary key (recipe_id, ingredient_id)
);

create table if not exists users (
  id bigint generated always as identity primary key,
  email text not null unique,
  password_hash text not null,
  display_name text not null,
  created_at timestamptz not null default now()
);

-- Bumped when the password changes, which signs out every other session.
alter table users add column if not exists session_version integer not null default 0;
-- SHA-256 of the one-time recovery code shown at sign-up. It is the only way
-- back into an account with a forgotten password, since no email is sent.
alter table users add column if not exists recovery_hash text;
alter table users add column if not exists banned_at timestamptz;

create table if not exists favorites (
  user_id bigint not null references users(id) on delete cascade,
  recipe_id text not null references recipes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, recipe_id)
);

create table if not exists shelves (
  user_id bigint not null references users(id) on delete cascade,
  ingredient_id text not null references ingredients(id) on delete cascade,
  primary key (user_id, ingredient_id)
);

create table if not exists ratings (
  id bigint generated always as identity primary key,
  recipe_id text not null references recipes(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  voter_token text not null,        -- random token stored client-side, no login required
  user_id bigint references users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (recipe_id, voter_token)
);

create index if not exists ratings_recipe_id_idx on ratings(recipe_id);

create table if not exists comments (
  id bigint generated always as identity primary key,
  recipe_id text not null references recipes(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create index if not exists comments_recipe_id_idx on comments(recipe_id);

-- Moderation. A hidden comment stays in the table so it can be restored.
alter table comments add column if not exists hidden_at timestamptz;

create table if not exists comment_reports (
  comment_id bigint not null references comments(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  reason text not null,
  created_at timestamptz not null default now(),
  primary key (comment_id, user_id)
);

create table if not exists user_blocks (
  blocker_id bigint not null references users(id) on delete cascade,
  blocked_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
