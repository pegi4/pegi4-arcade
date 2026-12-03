-- Run by run.sh after stub.sql and the migration. Prints one line per check.
\set ON_ERROR_STOP on
\set QUIET on
set client_min_messages = warning;

create schema t;
grant usage on schema t to anon, authenticated;
create table t.log (n int generated always as identity, ok boolean, what text, got text);
grant insert, select on t.log to anon, authenticated;

create function t.is(what text, got text, want text) returns void language sql security definer as $$
  insert into t.log (ok, what, got) values (got is not distinct from want, what, got)
$$;
-- Runs SQL as the caller, returns its value or the SQLSTATE of the error.
create function t.try(q text) returns text language plpgsql as $$
declare r text;
begin
  execute q into r;
  return coalesce(r, '(null)');
exception when others then
  return sqlstate;
end $$;
create function t.login(id uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', id, 'role', 'authenticated')::text, false)
$$;
grant execute on all functions in schema t to anon, authenticated;

-- a, b: accounts; g: guest; o: an old account; x: banned; z: signed in but deleted since
insert into auth.users (id, email, is_anonymous, created_at, banned_until) values
  ('00000000-0000-0000-0000-00000000000a', 'a@x', false, now(), null),
  ('00000000-0000-0000-0000-00000000000b', 'b@x', false, now(), null),
  ('00000000-0000-0000-0000-00000000000c', null, true, now(), null),
  ('00000000-0000-0000-0000-00000000000d', 'o@x', false, now() - interval '1000 hours', null),
  ('00000000-0000-0000-0000-00000000000e', 'x@x', false, now(), now() + interval '1 day');

-- ---- signed out ------------------------------------------------------------
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select t.is('anon reads profiles', t.try('select count(*) from public.profiles'), '42501');
select t.is('anon reads scores', t.try('select count(*) from public.scores'), '42501');
select t.is('anon reads saves', t.try('select count(*) from public.saves'), '42501');
select t.is('anon reads submit_log', t.try('select count(*) from public.submit_log'), '42501');
select t.is('anon reads auth.users', t.try('select count(*) from auth.users'), '42501');
select t.is('anon reads private.boards', t.try('select count(*) from private.boards'), '42501');
select t.is('anon calls set_nickname', t.try($$select public.set_nickname('Hacker')$$), '42501');
select t.is('anon calls submit_scores', t.try($$select public.submit_scores('back-stack', '{"best_wave":5}')$$), '42501');
select t.is('anon calls put_save', t.try($$select public.put_save('back-stack', '{}', 0)$$), '42501');
select t.is('anon calls delete_my_account', t.try('select public.delete_my_account()'), '42501');
select t.is('anon calls delete_guest', t.try('select public.delete_guest()'), '42501');
select t.is('anon calls my_profile', t.try('select public.my_profile()'), '42501');
select t.is('anon calls private.caller', t.try('select private.caller()'), '42501');
select t.is('anon reads a leaderboard', t.try($$select public.leaderboard('back-stack', 'best_wave') ->> 'rows'$$), '[]');
select t.is('unknown board', t.try($$select public.leaderboard('back-stack', 'nope') ->> 'error'$$), 'unknown_board');

-- ---- direct writes by a player ---------------------------------------------
reset role;
set role authenticated;
select t.login('00000000-0000-0000-0000-00000000000a');
select t.is('insert profile', t.try($$insert into public.profiles values ('00000000-0000-0000-0000-00000000000a', 'Direct') returning 1$$), '42501');
select t.is('insert score', t.try($$insert into public.scores values ('00000000-0000-0000-0000-00000000000a', 'back-stack', 'best_wave', 9) returning 1$$), '42501');
select t.is('insert save', t.try($$insert into public.saves values ('00000000-0000-0000-0000-00000000000a', 'back-stack', '{}') returning 1$$), '42501');
select t.is('update save', t.try($$update public.saves set rev = 9 returning 1$$), '42501');
select t.is('delete save', t.try('delete from public.saves returning 1'), '42501');
select t.is('clear the rate log', t.try('delete from public.submit_log returning 1'), '42501');
select t.is('read scores directly', t.try('select count(*) from public.scores'), '42501');
select t.is('read profiles directly', t.try('select count(*) from public.profiles'), '42501');
select t.is('use the log sequence', t.try($$select nextval('public.submit_log_id_seq')$$), '42501');
select t.is('raise a board cap', t.try('update private.boards set base = 1e30 returning 1'), '42501');
select t.is('call private.allow', t.try($$select private.allow('00000000-0000-0000-0000-00000000000a', 'x', 1, '1 hour')$$), '42501');

-- ---- nicknames -------------------------------------------------------------
select t.is('score before a nickname', t.try($$select public.submit_scores('back-stack', '{"best_wave":5}') ->> 'error'$$), 'no_nickname');
select t.is('no nickname yet', t.try($$select public.my_profile() ->> 'nickname'$$), '(null)');
select t.is('too short', t.try($$select public.set_nickname(' ab ') ->> 'error'$$), 'length');
select t.is('too long', t.try($$select public.set_nickname('abcdefghijklmnopq') ->> 'error'$$), 'length');
select t.is('markup', t.try($$select public.set_nickname('<b>hi</b>') ->> 'error'$$), 'charset');
select t.is('digits only', t.try($$select public.set_nickname('12345') ->> 'error'$$), 'charset');
select t.is('rude', t.try($$select public.set_nickname('Big Fuuck') ->> 'error'$$), 'rude');
select t.is('rude with digits', t.try($$select public.set_nickname('5h1t lord') ->> 'error'$$), 'rude');
select t.is('official', t.try($$select public.set_nickname('The Admin') ->> 'error'$$), 'rude');
select t.is('good, trimmed', t.try($$select public.set_nickname('  Žiga   Classic ') ->> 'nickname'$$), 'Žiga Classic');
select t.is('nickname limit', t.try($$select public.set_nickname('Other Name') ->> 'error'$$), 'rate_limited');
select t.is('own nickname', t.try($$select public.my_profile() ->> 'nickname'$$), 'Žiga Classic');
select t.login('00000000-0000-0000-0000-00000000000b');
select t.is('taken, any case', t.try($$select public.set_nickname('žiga classic') ->> 'error'$$), 'taken');
select t.is('second player', t.try($$select public.set_nickname('Bob_B') ->> 'ok'$$), 'true');
select t.is('rename', t.try($$select public.set_nickname('Bob-2') ->> 'nickname'$$), 'Bob-2');
select t.is('rename, only the case', t.try($$select public.set_nickname('BOB-2') ->> 'nickname'$$), 'BOB-2');
select t.is('null nickname', t.try($$select public.set_nickname(null) ->> 'error'$$), 'length');
select t.login('00000000-0000-0000-0000-00000000000c');
select t.is('guest nickname', t.try($$select public.set_nickname('Guest One') ->> 'ok'$$), 'true');
select t.is('guest flag', t.try($$select public.my_profile() ->> 'guest'$$), 'true');
select t.login('00000000-0000-0000-0000-00000000000e');
select t.is('banned player', t.try($$select public.set_nickname('Banned') ->> 'ok'$$), '28000');
select t.login('00000000-0000-0000-0000-0000000000ff');
select t.is('player that no longer exists', t.try($$select public.submit_scores('back-stack', '{}') ->> 'ok'$$), '28000');
select set_config('request.jwt.claims', '{}', false);
select t.is('no token at all', t.try($$select public.set_nickname('Nobody') ->> 'ok'$$), '28000');

-- ---- nickname filter ---------------------------------------------------------
reset role;
select t.is('rude: ' || n, private.bad_name(n)::text, 'true') from unnest(array['niggger', 'N1gggers', 'nigger', 'puussy', 'pusssy', 'faggggot', 'fa99ot', 'assshole', 'a55hole', 'vvhore', 'VVhoore', 'f.u.c.k', 'Fuuuck', 'ass', 'The Admin', 'sh1ttt']) n;
select t.is('fine: ' || n, private.bad_name(n)::text, 'false') from unnest(array['Niger', 'Nigeria', 'Finnigan', 'Savvy', 'Moody', 'Cassandra', 'Assembler', 'Bassist', 'Passion', 'Titan', 'Peacock', 'Essex', 'Scunner', 'Fagus', 'Classic 99', 'Bobby', 'Analyst', 'Žiga']) n;
set role authenticated;

-- ---- scores ----------------------------------------------------------------
select t.login('00000000-0000-0000-0000-00000000000a');
select t.is('first scores', t.try($$select public.submit_scores('back-stack', '{"best_wave":40,"lifetime_gold":1234567.9,"seasons":2}') ->> 'results'$$), '{"seasons": "saved", "best_wave": "saved", "lifetime_gold": "saved"}');
select t.is('lower is kept', t.try($$select public.submit_scores('back-stack', '{"best_wave":30}') #>> '{results,best_wave}'$$), 'kept');
select t.is('equal is kept', t.try($$select public.submit_scores('back-stack', '{"best_wave":40}') #>> '{results,best_wave}'$$), 'kept');
select t.is('higher is saved', t.try($$select public.submit_scores('back-stack', '{"best_wave":55}') #>> '{results,best_wave}'$$), 'saved');
select t.is('an account may be further than a guest', t.try($$select public.submit_scores('back-stack', '{"spire_stage":45}') #>> '{results,spire_stage}'$$), 'saved');
select t.is('more trophies than there are', t.try($$select public.submit_scores('back-stack', '{"trophies":130}') #>> '{results,trophies}'$$), 'held');
select t.is('implausible is held', t.try($$select public.submit_scores('back-stack', '{"best_wave":2500}') #>> '{results,best_wave}'$$), 'held');
select t.is('over the hard cap', t.try($$select public.submit_scores('back-stack', '{"lifetime_gold":1e400}') #>> '{results,lifetime_gold}'$$), 'held');
select t.is('negative', t.try($$select public.submit_scores('back-stack', '{"best_wave":-1}') #>> '{results,best_wave}'$$), 'invalid');
select t.is('text value', t.try($$select public.submit_scores('back-stack', '{"best_wave":"NaN"}') #>> '{results,best_wave}'$$), 'invalid');
select t.is('null value', t.try($$select public.submit_scores('back-stack', '{"best_wave":null}') #>> '{results,best_wave}'$$), 'invalid');
select t.is('unknown board', t.try($$select public.submit_scores('back-stack', '{"cheats":1}') #>> '{results,cheats}'$$), 'unknown');
select t.is('unknown game', t.try($$select public.submit_scores('chess', '{"best_wave":1}') ->> 'error'$$), 'unknown_game');
select t.is('array', t.try($$select public.submit_scores('back-stack', '[1]') ->> 'error'$$), 'invalid');
select t.is('null', t.try($$select public.submit_scores('back-stack', null) ->> 'error'$$), 'invalid');
select t.is('huge payload', t.try($$select public.submit_scores('back-stack', jsonb_build_object('x', repeat('a', 5000))) ->> 'error'$$), 'invalid');
select t.login('00000000-0000-0000-0000-00000000000d');
select t.is('old account nickname', t.try($$select public.set_nickname('Old Timer') ->> 'ok'$$), 'true');
select t.is('old account may be further', t.try($$select public.submit_scores('back-stack', '{"best_wave":2500}') #>> '{results,best_wave}'$$), 'saved');
select t.is('but not past the hard cap', t.try($$select public.submit_scores('back-stack', '{"seasons":10001}') #>> '{results,seasons}'$$), 'held');
select t.login('00000000-0000-0000-0000-00000000000b');
select t.is('equal score, later', t.try($$select public.submit_scores('back-stack', '{"best_wave":55,"spire_stage":0}') #>> '{results,best_wave}'$$), 'saved');
select t.login('00000000-0000-0000-0000-00000000000c');
select t.is('a fresh guest cannot fill the boards', t.try($$select string_agg(distinct v, ',') from jsonb_each_text(public.submit_scores('back-stack', '{"lifetime_gold":1e13,"best_wave":2000,"seasons":300,"spire_stage":150,"siege_rank":60,"trophies":150}') -> 'results') x(k, v)$$), 'held');
select t.is('guests start with less room than accounts', t.try($$select public.submit_scores('back-stack', '{"best_wave":500}') #>> '{results,best_wave}'$$), 'held');
select t.is('guests may score', t.try($$select public.submit_scores('back-stack', '{"best_wave":7}') #>> '{results,best_wave}'$$), 'saved');
select count(public.submit_scores('back-stack', '{"best_wave":7}')) as _ from generate_series(1, 37) \gset
select t.is('score limit', t.try($$select public.submit_scores('back-stack', '{"best_wave":8}') ->> 'error'$$), 'rate_limited');

-- ---- leaderboard -----------------------------------------------------------
select t.is('rows, ranks, ties', t.try($$select string_agg((r ->> 'rank') || ' ' || (r ->> 'nickname') || ' ' || (r ->> 'value') || ' ' || (r ->> 'me'), ', ') from jsonb_array_elements(public.leaderboard('back-stack', 'best_wave') -> 'rows') r$$),
  '1 Old Timer 2500 false, 2 Žiga Classic 55 false, 2 BOB-2 55 false, 4 Guest One 7 true');
select t.is('own rank outside the list', t.try($$select (b ->> 'my_rank') || ' ' || (b ->> 'my_value') || ' ' || jsonb_array_length(b -> 'rows') from public.leaderboard('back-stack', 'best_wave', 2) b$$), '4 7 2');
select t.is('no own score', t.try($$select coalesce(b ->> 'my_rank', 'none') from public.leaderboard('back-stack', 'seasons') b$$), 'none');
select t.is('only these fields', t.try($$select string_agg(distinct k, ',' order by k) from jsonb_array_elements(public.leaderboard('back-stack', 'best_wave') -> 'rows') r, jsonb_object_keys(r) k$$), 'me,nickname,rank,value');
select t.is('zero is not listed', t.try($$select jsonb_array_length(public.leaderboard('back-stack', 'spire_stage') -> 'rows')$$), '1');
reset role;
insert into auth.users (id) select ('10000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid from generate_series(1, 150) i;
insert into public.profiles (id, nickname) select ('10000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, ('Bot' || i)::extensions.citext from generate_series(1, 150) i;
insert into public.scores (user_id, game, board, value) select ('10000000-0000-0000-0000-' || lpad(i::text, 12, '0'))::uuid, 'back-stack', 'trophies', i from generate_series(1, 150) i;
set role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', false);
select t.is('at most 100 rows', t.try($$select jsonb_array_length(public.leaderboard('back-stack', 'trophies', 5000) -> 'rows')$$), '100');
select t.is('at least 1 row', t.try($$select jsonb_array_length(public.leaderboard('back-stack', 'trophies', -5) -> 'rows')$$), '1');
select t.is('50 by default', t.try($$select jsonb_array_length(public.leaderboard('back-stack', 'trophies') -> 'rows')$$), '50');
select t.is('first is the highest', t.try($$select public.leaderboard('back-stack', 'trophies') #>> '{rows,0,value}'$$), '150');

-- ---- hidden players ----------------------------------------------------------
reset role;
update public.profiles set hidden = true where nickname = 'Old Timer';
set role anon;
select t.is('hidden players are not listed', t.try($$select string_agg((r ->> 'rank') || ' ' || (r ->> 'nickname'), ', ') from jsonb_array_elements(public.leaderboard('back-stack', 'best_wave') -> 'rows') r$$), '1 Žiga Classic, 1 BOB-2, 3 Guest One');
reset role;
set role authenticated;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.is('nor counted', t.try($$select public.leaderboard('back-stack', 'best_wave') ->> 'my_rank'$$), '3');
select t.login('00000000-0000-0000-0000-00000000000d');
select t.is('a hidden player still sees their score', t.try($$select public.leaderboard('back-stack', 'best_wave') ->> 'my_value'$$), '2500');
select t.is('and cannot unhide themselves', t.try('update public.profiles set hidden = false returning 1'), '42501');

-- ---- saves -----------------------------------------------------------------
reset role;
set role authenticated;
select t.login('00000000-0000-0000-0000-00000000000c');
select t.is('guest save', t.try($$select public.put_save('back-stack', '{"a":1}', 0) ->> 'error'$$), 'guest');
select t.login('00000000-0000-0000-0000-00000000000a');
select t.is('first save', t.try($$select public.put_save('back-stack', '{"a":1}', 0) ->> 'rev'$$), '1');
select t.is('next save', t.try($$select public.put_save('back-stack', '{"a":2}', 1) ->> 'rev'$$), '2');
select t.is('stale revision', t.try($$select (r ->> 'error') || ' ' || (r ->> 'rev') from public.put_save('back-stack', '{"a":3}', 1) r$$), 'conflict 2');
select t.is('create over an existing one', t.try($$select public.put_save('back-stack', '{"a":3}', 0) ->> 'error'$$), 'conflict');
select t.is('future revision', t.try($$select public.put_save('back-stack', '{"a":3}', 9) ->> 'error'$$), 'conflict');
select t.is('conflicts change nothing', t.try('select data::text from public.saves'), '{"a": 2}');
select t.is('too large', t.try($$select public.put_save('back-stack', jsonb_build_object('x', repeat('a', 262144)), 2) ->> 'error'$$), 'too_large');
select t.is('just fits', t.try($$select public.put_save('back-stack', jsonb_build_object('x', repeat('a', 262000)), 2) ->> 'rev'$$), '3');
select t.is('not an object', t.try($$select public.put_save('back-stack', '[1]', 3) ->> 'error'$$), 'invalid');
select t.is('unknown game save', t.try($$select public.put_save('chess', '{}', 0) ->> 'error'$$), 'unknown_game');
select t.login('00000000-0000-0000-0000-00000000000b');
select t.is('another player sees nothing', t.try('select count(*) from public.saves'), '0');
select t.is('another player asks for it by id', t.try($$select count(*) from public.saves where user_id = '00000000-0000-0000-0000-00000000000a'$$), '0');
select t.is('own first save', t.try($$select public.put_save('back-stack', '{"b":1}', 0) ->> 'rev'$$), '1');
select t.is('sees only their own', t.try($$select count(*) || ' ' || min(data::text) from public.saves$$), '1 {"b": 1}');
select count(public.put_save('back-stack', '{"b":1}', 0)) as _ from generate_series(1, 119) \gset
select t.is('save limit', t.try($$select public.put_save('back-stack', '{"b":2}', 1) ->> 'error'$$), 'rate_limited');

-- ---- guests that signed in to an account -------------------------------------
select t.login('00000000-0000-0000-0000-00000000000b');
select t.is('delete_guest never removes an account', t.try($$select public.delete_guest() ->> 'error'$$), 'not_guest');
select t.is('the account is still there', t.try($$select public.my_profile() ->> 'nickname'$$), 'BOB-2');
select t.login('00000000-0000-0000-0000-00000000000c');
select t.is('delete_guest removes a guest', t.try($$select public.delete_guest() ->> 'ok'$$), 'true');
select t.is('once', t.try($$select public.delete_guest() ->> 'ok'$$), '28000');
reset role;
select t.is('with nickname and scores', t.try($$select (select count(*) from public.profiles p where p.nickname = 'Guest One') || ' ' || (select count(*) from public.scores s where s.user_id = '00000000-0000-0000-0000-00000000000c')$$), '0 0');
set role authenticated;

-- ---- delete ----------------------------------------------------------------
select t.login('00000000-0000-0000-0000-00000000000a');
select t.is('delete my account', t.try($$select public.delete_my_account() ->> 'ok'$$), 'true');
select t.is('token is dead afterwards', t.try($$select public.set_nickname('Zombie') ->> 'ok'$$), '28000');
reset role;
select t.is('everything is gone', t.try($$select (select count(*) from auth.users u where u.id = x) || ' ' || (select count(*) from public.profiles p where p.id = x) || ' ' || (select count(*) from public.scores s where s.user_id = x) || ' ' || (select count(*) from public.saves s where s.user_id = x) || ' ' || (select count(*) from public.submit_log l where l.user_id = x) from (select '00000000-0000-0000-0000-00000000000a'::uuid x) i$$), '0 0 0 0 0');
select t.is('others are untouched', t.try($$select count(*) from public.saves$$), '1');

-- ---- structure -------------------------------------------------------------
select t.is('RLS on every table', (select string_agg(c.relname, ',') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('public', 'private') and c.relkind = 'r' and not c.relrowsecurity), null);
select t.is('SECURITY DEFINER functions all have an empty search_path', (select string_agg(p.proname, ',') from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'], false)), null);
select t.is('functions open to anon', (select string_agg(p.proname, ',' order by 1) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('public', 'private') and p.prosecdef and has_function_privilege('anon', p.oid, 'execute')), 'leaderboard');
select t.is('table privileges of the API roles', (select string_agg(distinct r || ':' || c.relname || ':' || p, ',') from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['anon', 'authenticated']) r, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p where n.nspname in ('public', 'private') and c.relkind = 'r' and has_table_privilege(r, c.oid, p)), 'authenticated:saves:SELECT');

\pset format unaligned
\pset tuples_only on
select case when ok then 'PASS ' else 'FAIL ' end || what || case when ok then '' else '  got: ' || coalesce(got, '(null)') end from t.log order by n;
select count(*) filter (where ok) || ' passed, ' || count(*) filter (where not ok) || ' failed' from t.log;
