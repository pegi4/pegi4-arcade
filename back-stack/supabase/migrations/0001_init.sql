-- Online features of the pegi4 arcade: leaderboards and cloud saves.
--
-- Rules:
--   * RLS is on for every table. The only thing a player may read directly is
--     their own save; nothing may be written directly.
--   * All writes go through SECURITY DEFINER functions with an empty
--     search_path, executable by signed-in players only.
--   * leaderboard() is the only public read. It never returns user ids or emails.
--   * No real email address is ever stored: guests are anonymous users, accounts
--     use a made-up address built from their username.
--
-- Run it as the project's `postgres` role (SQL editor or `supabase db push`).
-- Tests: supabase/tests/run.sh. Project settings: supabase/README.md.

create schema if not exists extensions;
create extension if not exists citext with schema extensions;

-- Helpers and reference data; not exposed by the API.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- tables

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  nickname extensions.citext not null unique,
  created_at timestamptz not null default now(),
  -- cheaters: kept off the leaderboards without them noticing
  hidden boolean not null default false,
  -- 3-16 letters, digits and single separators, with a letter in it somewhere
  constraint nickname_form check (
    char_length(nickname::text) between 3 and 16
    and nickname::text ~ '^[A-Za-z0-9ČŠŽĆĐčšžćđ]+([ ._-][A-Za-z0-9ČŠŽĆĐčšžćđ]+)*$'
    and nickname::text ~ '[A-Za-zČŠŽĆĐčšžćđ]'
  )
);

create table public.scores (
  user_id uuid not null references public.profiles (id) on delete cascade,
  game text not null,
  board text not null,
  value numeric not null check (value >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, game, board)
);
create index scores_board_idx on public.scores (game, board, value desc, updated_at);

create table public.saves (
  user_id uuid not null references auth.users (id) on delete cascade,
  game text not null,
  data jsonb not null,
  rev int not null default 1 check (rev > 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, game),
  constraint save_size check (octet_length(data::text) <= 262144),
  constraint save_object check (jsonb_typeof(data) = 'object')
);

-- One line per accepted call, for rate limits (kept for a day).
create table public.submit_log (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  at timestamptz not null default now()
);
create index submit_log_idx on public.submit_log (user_id, action, at);

-- Boards that exist, and what is plausible on them: at most `hard_max`, and at
-- most `base` + `per_hour` for every hour since the account was created.
-- `base` leaves room for players who were far along before they joined, for
-- guests (made in seconds, by any script) less of it: `guest_base`. A score past
-- that is held, and sent again by the game until the account is old enough.
create table private.boards (
  game text not null,
  board text not null,
  base numeric not null,
  guest_base numeric not null,
  per_hour numeric not null,
  hard_max numeric not null,
  primary key (game, board)
);
insert into private.boards (game, board, base, guest_base, per_hour, hard_max) values
  ('back-stack', 'lifetime_gold', 1e12, 1e10, 1e12, 1e18),
  ('back-stack', 'best_wave', 600, 300, 60, 50000),
  ('back-stack', 'seasons', 60, 30, 2, 10000),
  ('back-stack', 'spire_stage', 60, 30, 4, 2000),
  ('back-stack', 'siege_rank', 20, 10, 3, 1000),
  -- hard_max: as many as there are (src/game/achievements.ts)
  ('back-stack', 'trophies', 110, 60, 20, 122);

-- Basic list. `whole` words only count as a separate word, the others anywhere.
create table private.banned_words (
  word text primary key,
  whole boolean not null default false
);
insert into private.banned_words (word, whole) values
  ('fuck', false), ('shit', false), ('cunt', false), ('nigger', false), ('nigga', false), ('faggot', false),
  ('whore', false), ('slut', false), ('bitch', false), ('bastard', false), ('asshole', false), ('dickhead', false),
  ('pussy', false), ('wanker', false), ('retard', false), ('rapist', false), ('pedophile', false), ('hitler', false),
  ('porn', false), ('penis', false), ('vagina', false), ('blowjob', false), ('kurac', false), ('kurba', false),
  ('kurva', false), ('pizda', false), ('picka', true), ('jebem', false), ('jebi', false), ('fukat', false),
  ('peder', true), ('prasica', false), ('drek', true), ('fuk', true), ('ass', true), ('cock', true), ('dick', true),
  ('cum', true), ('tit', true), ('tits', true), ('fag', true), ('rape', true), ('nazi', true), ('sex', true),
  ('anal', true), ('hure', true), ('scheisse', false), ('fotze', false), ('arschloch', false),
  -- nobody should look official
  ('admin', true), ('administrator', true), ('moderator', true), ('mod', true), ('official', true), ('system', true),
  ('support', true), ('anthropic', true), ('claude', true), ('supabase', true);

alter table public.profiles enable row level security;
alter table public.scores enable row level security;
alter table public.saves enable row level security;
alter table public.submit_log enable row level security;
alter table private.boards enable row level security;
alter table private.banned_words enable row level security;

-- Supabase grants new tables to the API roles by default: take it all back.
revoke all on public.profiles, public.scores, public.saves, public.submit_log from public, anon, authenticated;
revoke all on sequence public.submit_log_id_seq from public, anon, authenticated;
revoke all on private.boards, private.banned_words from public, anon, authenticated;

grant select on public.saves to authenticated;
create policy "players read their own save" on public.saves
  for select to authenticated using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- helpers

-- The caller. Raises when not signed in, deleted or banned.
create function private.caller() returns auth.users
language plpgsql stable security definer set search_path = ''
as $$
declare
  u auth.users;
begin
  select * into u from auth.users
    where id = auth.uid() and deleted_at is null and (banned_until is null or banned_until < now());
  if u.id is null then
    raise exception 'not_signed_in' using errcode = '28000';
  end if;
  return u;
end;
$$;

-- True (and counted) while the caller made fewer than p_max calls in the window.
create function private.allow(p_user uuid, p_action text, p_max int, p_window interval) returns boolean
language plpgsql security definer set search_path = ''
as $$
declare
  n int;
begin
  -- calls made at the same time queue up here, so none slips past the count
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_action, 0));
  delete from public.submit_log where user_id = p_user and action = p_action and at < now() - interval '1 day';
  select count(*) into n from public.submit_log where user_id = p_user and action = p_action and at > now() - p_window;
  if n >= p_max then
    return false;
  end if;
  insert into public.submit_log (user_id, action) values (p_user, p_action);
  return true;
end;
$$;

-- Rude or official-sounding? Looks through digits for letters, separators, vv
-- for w and letters that are repeated more often than in the word itself.
create function private.bad_name(p_name text) returns boolean
language plpgsql stable security definer set search_path = ''
as $$
declare
  spaced text := translate(lower(p_name), '0134579ČŠŽĆĐčšžćđ._-', 'oieastgcszcdcszcd   ');
  joined text := replace(spaced, ' ', '');
begin
  return exists (
    select 1 from private.banned_words b
    where case when b.whole then b.word = any (string_to_array(spaced, ' ')) or b.word = joined
      -- 'nigger' looks for n+i+g+g+e+r+: more of a letter is found, fewer (niger) are not
      else joined ~ regexp_replace(b.word, '(.)', '\1+', 'g')
        or replace(joined, 'vv', 'w') ~ regexp_replace(b.word, '(.)', '\1+', 'g') end
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- API. Expected failures come back as {"ok": false, "error": code}.

create function public.set_nickname(p_nickname text) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u auth.users := private.caller();
  nick text := regexp_replace(btrim(coalesce(p_nickname, '')), '\s+', ' ', 'g');
begin
  if not private.allow(u.id, 'nickname', 8, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if char_length(nick) < 3 or char_length(nick) > 16 then
    return jsonb_build_object('ok', false, 'error', 'length');
  end if;
  if private.bad_name(nick) then
    return jsonb_build_object('ok', false, 'error', 'rude');
  end if;
  begin
    insert into public.profiles (id, nickname) values (u.id, nick::extensions.citext)
      on conflict (id) do update set nickname = excluded.nickname;
  exception
    when unique_violation then
      return jsonb_build_object('ok', false, 'error', 'taken');
    when check_violation then
      return jsonb_build_object('ok', false, 'error', 'charset');
  end;
  return jsonb_build_object('ok', true, 'nickname', nick);
end;
$$;

-- The caller's own nickname (null while not chosen).
create function public.my_profile() returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  u auth.users := private.caller();
begin
  return jsonb_build_object('ok', true, 'guest', coalesce(u.is_anonymous, false),
    'nickname', (select p.nickname::text from public.profiles p where p.id = u.id));
end;
$$;

-- p_scores: {"board": number, ...}. Scores only ever go up. Result per board:
-- saved, kept (not higher), held (not plausible yet), unknown or invalid.
create function public.submit_scores(p_game text, p_scores jsonb) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u auth.users := private.caller();
  hours numeric := greatest(0, extract(epoch from now() - u.created_at) / 3600);
  res jsonb := '{}';
  b private.boards;
  k text;
  raw jsonb;
  v numeric;
  hit int;
begin
  if not exists (select 1 from private.boards x where x.game = p_game) then
    return jsonb_build_object('ok', false, 'error', 'unknown_game');
  end if;
  if not exists (select 1 from public.profiles p where p.id = u.id) then
    return jsonb_build_object('ok', false, 'error', 'no_nickname');
  end if;
  if p_scores is null or jsonb_typeof(p_scores) <> 'object' or octet_length(p_scores::text) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if not private.allow(u.id, 'scores:' || p_game, 40, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  for k, raw in select * from jsonb_each(p_scores) loop
    select * into b from private.boards x where x.game = p_game and x.board = k;
    if b.board is null then
      res := res || jsonb_build_object(left(k, 40), 'unknown');
      continue;
    end if;
    if jsonb_typeof(raw) <> 'number' then
      res := res || jsonb_build_object(k, 'invalid');
      continue;
    end if;
    v := (raw #>> '{}')::numeric;
    if v < 0 then
      res := res || jsonb_build_object(k, 'invalid');
      continue;
    end if;
    if v > least(b.hard_max, case when u.is_anonymous then b.guest_base else b.base end + b.per_hour * hours) then
      res := res || jsonb_build_object(k, 'held');
      continue;
    end if;
    insert into public.scores as s (user_id, game, board, value) values (u.id, p_game, k, floor(v))
      on conflict (user_id, game, board) do update set value = excluded.value, updated_at = now()
      where s.value < excluded.value;
    get diagnostics hit = row_count;
    res := res || jsonb_build_object(k, case when hit > 0 then 'saved' else 'kept' end);
  end loop;
  return jsonb_build_object('ok', true, 'results', res);
end;
$$;

-- Accounts only (guests can't reach a save from anywhere else anyway). Writes
-- revision p_expected_rev + 1; anything else in the cloud is a conflict.
create function public.put_save(p_game text, p_data jsonb, p_expected_rev int) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u auth.users := private.caller();
  expected int := coalesce(p_expected_rev, 0);
  r int;
  t timestamptz;
begin
  if coalesce(u.is_anonymous, false) then
    return jsonb_build_object('ok', false, 'error', 'guest');
  end if;
  if not exists (select 1 from private.boards x where x.game = p_game) then
    return jsonb_build_object('ok', false, 'error', 'unknown_game');
  end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if octet_length(p_data::text) > 262144 then
    return jsonb_build_object('ok', false, 'error', 'too_large');
  end if;
  if not private.allow(u.id, 'save:' || p_game, 120, interval '1 hour') then
    return jsonb_build_object('ok', false, 'error', 'rate_limited');
  end if;
  if expected = 0 then
    insert into public.saves (user_id, game, data) values (u.id, p_game, p_data)
      on conflict do nothing returning rev, updated_at into r, t;
  else
    update public.saves s set data = p_data, rev = s.rev + 1, updated_at = now()
      where s.user_id = u.id and s.game = p_game and s.rev = expected returning s.rev, s.updated_at into r, t;
  end if;
  if r is null then
    select s.rev, s.updated_at into r, t from public.saves s where s.user_id = u.id and s.game = p_game;
    return jsonb_build_object('ok', false, 'error', 'conflict', 'rev', coalesce(r, 0), 'updated_at', t);
  end if;
  return jsonb_build_object('ok', true, 'rev', r, 'updated_at', t);
end;
$$;

-- Removes the login, the nickname, every score and every save, in all games.
create function public.delete_my_account() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u auth.users := private.caller();
begin
  delete from auth.users where id = u.id;
  return jsonb_build_object('ok', true);
end;
$$;

-- The same for a guest login whose player signed in to an account, with the
-- guest's own token. Never removes an account: a guest may have become one.
create function public.delete_guest() returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  u auth.users := private.caller();
begin
  delete from auth.users where id = u.id and is_anonymous;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'not_guest');
  end if;
  return jsonb_build_object('ok', true);
end;
$$;

-- Public. Equal values share a rank; whoever got there first is listed first.
create function public.leaderboard(p_game text, p_board text, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare
  n int := least(100, greatest(1, coalesce(p_limit, 50)));
  me uuid := auth.uid();
  list jsonb;
  mine numeric;
  above bigint;
begin
  if not exists (select 1 from private.boards x where x.game = p_game and x.board = p_board) then
    return jsonb_build_object('ok', false, 'error', 'unknown_board');
  end if;
  select coalesce(jsonb_agg(jsonb_build_object('rank', t.rank, 'nickname', t.nickname, 'value', t.value, 'me', t.me) order by t.rank, t.updated_at), '[]')
    into list
    from (
      select rank() over (order by s.value desc) as rank, p.nickname::text as nickname, s.value, s.updated_at, coalesce(s.user_id = me, false) as me
      from public.scores s join public.profiles p on p.id = s.user_id
      where s.game = p_game and s.board = p_board and s.value > 0 and not p.hidden
      order by s.value desc, s.updated_at
      limit n
    ) t;
  if me is not null then
    select s.value into mine from public.scores s where s.user_id = me and s.game = p_game and s.board = p_board and s.value > 0;
    if mine is not null then
      select count(*) into above from public.scores s join public.profiles p on p.id = s.user_id
        where s.game = p_game and s.board = p_board and s.value > mine and not p.hidden;
    end if;
  end if;
  return jsonb_build_object('ok', true, 'rows', list, 'my_rank', above + 1, 'my_value', mine);
end;
$$;

-- ---------------------------------------------------------------------------
-- who may call what (Supabase and Postgres both grant EXECUTE by default)

revoke all on all functions in schema private from public, anon, authenticated;
revoke all on function
  public.set_nickname(text), public.my_profile(), public.submit_scores(text, jsonb),
  public.put_save(text, jsonb, int), public.delete_my_account(), public.delete_guest(), public.leaderboard(text, text, int)
  from public, anon, authenticated;
grant execute on function
  public.set_nickname(text), public.my_profile(), public.submit_scores(text, jsonb),
  public.put_save(text, jsonb, int), public.delete_my_account(), public.delete_guest()
  to authenticated;
grant execute on function public.leaderboard(text, text, int) to anon, authenticated;
