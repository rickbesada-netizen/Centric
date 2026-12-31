\set ON_ERROR_STOP 1
\set QUIET 1
-- Stand-ins for what Supabase provides
create role anon; create role authenticated;
create schema auth; create table auth.users(id uuid primary key, phone text, phone_confirmed_at timestamptz);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('t.uid', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated; -- as Supabase does
\i cloud/setup.sql
\i cloud/setup.sql
create function public.ok(b boolean, what text) returns void language plpgsql as $$ begin if b is not true then raise exception 'FAILED: %', what; end if; raise notice 'ok - %', what; end $$;
create function public.fails(q text, what text) returns void language plpgsql as $$ begin
  begin execute q; exception when others then raise notice 'ok - % (%)', what, sqlerrm; return; end; raise exception 'FAILED: % was allowed', what; end $$;
create function public.pt(lat float, lng float, ago int, speed float default 0) returns jsonb language sql as $$
  select jsonb_build_object('lat', lat, 'lng', lng, 't', extract(epoch from clock_timestamp()) * 1000 - ago * 1000, 'speed', speed, 'acc', 10) $$;
create function public.who(st jsonb, n text) returns jsonb language sql as $$ select x from jsonb_array_elements(st->'members') x where x->>'name' = n $$;
create temp table v(k text primary key, val text); grant all on v to authenticated, anon;
insert into auth.users select ('00000000-0000-0000-0000-00000000000' || i)::uuid, case when i < 4 then '6141234567' || i end, case when i < 4 then now() end from generate_series(1, 4) i;
\set A '00000000-0000-0000-0000-000000000001'
\set B '00000000-0000-0000-0000-000000000002'
\set C '00000000-0000-0000-0000-000000000003'
\set D '00000000-0000-0000-0000-000000000004'

set role anon;
select fails('select public.hm_home()', 'signed-out call');
set role authenticated;
select fails('select public.hm_home()', 'call with no user');
select fails('select * from centric.point', 'direct table read');
set t.uid = :'A';
select fails('select centric.drop_member(null, null)', 'internal helper');
select hm_profile('Ana', '#0B7A75');
insert into v select 'c', hm_create_circle('Family');
insert into v select 'code', hm_invite((select val::uuid from v where k = 'c'))->>'code';
set t.uid = :'D';
select fails($$select hm_profile('Dee', '#222222')$$, 'an account with no confirmed mobile');
set t.uid = :'A';
select ok(length(val) = 8, 'invite code is 8 characters') from v where k = 'code';
set t.uid = :'B'; select hm_profile('Ben', '#E4572E');
select fails(format('select hm_state(%L)', val), 'outsider reads a group') from v where k = 'c';
select fails(format('select hm_history(%L, %L, now() - interval ''1 day'', now())', val, '00000000-0000-0000-0000-000000000001'), 'outsider reads a trail') from v where k = 'c';
select ok(hm_join('WRONGONE') ? 'error', 'wrong code refused');
select ok(hm_join(lower(substr(val, 1, 4)) || '-' || substr(val, 5)) ? 'id', 'right code works in lower case with a dash') from v where k = 'code';
select fails(format('select hm_invite(%L)', val), 'non-admin invites') from v where k = 'c';
select fails(format('select hm_remove(%L, %L)', val, '00000000-0000-0000-0000-000000000001'), 'non-admin removes someone') from v where k = 'c';

-- places
set t.uid = :'A';
select hm_place(val::uuid, 'Home', -37.9, 145.1, 120) from v where k = 'c';
reset role; update centric.member set joined = joined - interval '2 hours'; update centric.sharing set since = since - interval '2 hours'; set role authenticated;
set t.uid = :'B';
select hm_post(jsonb_build_array(pt(-36, 145.1, 10800), pt(-37.92, 145.1, 600)), 80, false, 0);
select hm_post(jsonb_build_array(pt(-37.9, 145.1, 500)), 80, false, 0);
select hm_post(jsonb_build_array(pt(-37.90135, 145.1, 480)), 80, false, 0); -- 150 m: past the edge, inside the margin
set t.uid = :'A';
select ok(who(hm_state(val::uuid), 'Ben')->>'place' = 'Home', 'Ben shows at Home') from v where k = 'c';
select ok((select count(*) from jsonb_array_elements(hm_state(val::uuid)->'events') e where e->>'kind' = 'arrive') = 1, 'one arrival, no flicker at the edge') from v where k = 'c';
select ok(jsonb_array_length(hm_post('[]', 50, false, 0)) = 2, 'the other phone receives join and arrival');
select ok(who(hm_state(val::uuid), 'Ana')->>'battery' = '50', 'battery is shared') from v where k = 'c';
set t.uid = :'B';
select hm_post(jsonb_build_array(pt(-37.95, 145.1, 400, 40), pt(-37.95, 145.1, 400, 40)), 12, false, 0);
set t.uid = :'A';
select ok((select count(*) from jsonb_array_elements(hm_state(val::uuid)->'events') e where e->>'kind' in ('leave', 'battery')) = 2, 'leaving and low battery alerts') from v where k = 'c';
select hm_speed_limit(val::uuid, 110) from v where k = 'c';
set t.uid = :'B';
select hm_post(jsonb_build_array(pt(-37.96, 145.1, 390, 40), pt(-37.961, 145.1, 380, 41)), 12, false, 0);
select ok((select count(*) from jsonb_array_elements(hm_state(val::uuid)->'events') e where e->>'kind' = 'speed') = 1, 'one speed alert, not one per point') from v where k = 'c';

-- sharing choices
select hm_share(val::uuid, 'area') from v where k = 'c';
select hm_post(jsonb_build_array(pt(-37.98765, 145.12345, 0)), 60, false, 0);
set t.uid = :'A';
select ok(who(s, 'Ben')->>'lat' = '-37.98' and who(s, 'Ben')->>'speed' is null and who(s, 'Ben')->>'battery' is null, 'area mode hides the exact spot: ' || (who(s, 'Ben')->>'lat')) from (select hm_state(val::uuid) s from v where k = 'c') q;
set t.uid = :'B';
select hm_share(val::uuid, 'off', 60) from v where k = 'c';
select hm_share(val::uuid, 'off', 30) from v where k = 'c';
select pg_sleep(0.01);
select hm_post(jsonb_build_array(pt(-37.9, 145.1, 0)), 60, false, 0);
set t.uid = :'A';
select ok(who(s, 'Ben')->>'lat' is null and who(s, 'Ben')->>'at' is null and who(s, 'Ben')->>'mode' = 'off', 'paused shows nothing') from (select hm_state(val::uuid) s from v where k = 'c') q;
select ok(who(hm_state(val::uuid), 'Ben')->>'until' is not null, 'pause has an end') from v where k = 'c';
select ok(not exists (select 1 from jsonb_array_elements(hm_history(val::uuid, :'B', now() - interval '1 day', now())->'points') p where (p->>0)::float in (-37.98765) ), 'trail leaves out points from area or paused time') from v where k = 'c';
select ok(jsonb_array_length(h) = 7 and not exists (select 1 from jsonb_array_elements(h) p where (p->>0)::float = -36), 'points from before joining stay private, the other 7 show') from (select hm_history(val::uuid, :'B', now() - interval '1 day', now())->'points' h from v where k = 'c') q;
reset role;
select ok((select mode from centric.sharing where user_id = :'B' order by since desc limit 1) = 'area', 'pause goes back to the earlier choice, even when set twice');
select ok(centric.mode_at(val::uuid, :'B', now() + interval '31 minutes') = 'area', 'pause ends by itself') from v where k = 'c';
update centric.sharing set since = since - interval '2 days'; update centric.member set joined = joined - interval '2 days';
delete from centric.sharing where user_id = :'B' and mode <> 'exact';
set role authenticated; set t.uid = :'B';
select hm_post(jsonb_build_array(pt(-37.7, 145.0, 1)), 60, false, 0);
set t.uid = :'A';
select ok(jsonb_array_length(hm_history(val::uuid, :'B', now() - interval '1 day', now())->'points') = 8, 'new exact points show in the trail') from v where k = 'c';
set t.uid = :'B';
select ok((select count(*) from jsonb_array_elements(hm_state(val::uuid)->'events') e where e->>'kind' = 'view') = 1, 'Ben is told once that Ana looked') from v where k = 'c';
set t.uid = :'A';
select ok(not exists (select 1 from jsonb_array_elements(hm_state(val::uuid)->'events') e where e->>'kind' = 'view'), 'only Ben sees that note') from v where k = 'c';

-- SOS
set t.uid = :'B';
select hm_share(val::uuid, 'off') from v where k = 'c';
select hm_sos(true, -37.8, 144.9); select hm_sos(true, -37.8, 144.9);
set t.uid = :'A';
select ok(who(s, 'Ben')->>'lat' = '-37.8' and (who(s, 'Ben')->>'sos')::boolean, 'SOS shows the exact spot even when paused') from (select hm_state(val::uuid) s from v where k = 'c') q;
select ok((select count(*) from jsonb_array_elements(hm_state(val::uuid)->'events') e where e->>'kind' = 'sos') = 1, 'pressing twice sends one SOS') from v where k = 'c';
set t.uid = :'B'; select hm_sos(false); set t.uid = :'A';
select ok(who(hm_state(val::uuid), 'Ben')->>'lat' is null, 'after "I am safe" the pause applies again') from v where k = 'c';

-- timers
set t.uid = :'B'; select hm_timer(val::uuid, 'Home from work', now() + interval '1 hour') from v where k = 'c';
reset role; update centric.timer set due = now() - interval '1 minute'; set role authenticated; set t.uid = :'A';
select ok((select count(*) from jsonb_array_elements(hm_post('[]', 50, false, 0)) e where e->>'kind' = 'late') = 1, 'running late alerts the group');
select ok((select count(*) from jsonb_array_elements(hm_post('[]', 50, false, 0)) e where e->>'kind' = 'late') = 1, 'and only once');
select fails(format('select hm_say(%L, ''sos'')', val), 'faking another alert type') from v where k = 'c';

-- drives
set t.uid = :'B'; select hm_share(val::uuid, 'exact') from v where k = 'c';
select hm_drive(jsonb_build_object('id', gen_random_uuid(), 'started', extract(epoch from now() - interval '1 hour') * 1000, 'ended', extract(epoch from now()) * 1000, 'metres', 9000, 'top', 80, 'brakes', 1, 'starts', 0, 'path', '[]'::jsonb));
select ok(jsonb_array_length(hm_history(val::uuid, :'B', now() - interval '1 day', now())->'drives') = 1, 'Ben sees his own drive') from v where k = 'c';
set t.uid = :'A';
select ok(jsonb_array_length(hm_history(val::uuid, :'B', now() - interval '1 day', now())->'drives') = 0, 'a drive partly made while paused stays private') from v where k = 'c';

-- guessing, removal, deletion
set t.uid = :'C'; select hm_profile('Cy', '#222222');
do $$ begin for i in 1..10 loop perform hm_join('WRONG' || i); end loop; end $$;
select ok(hm_join(val)->>'error' like 'Too many%', 'guessing codes gets blocked') from v where k = 'code';
set t.uid = :'A'; select hm_remove(val::uuid, :'B') from v where k = 'c';
set t.uid = :'B';
select fails(format('select hm_state(%L)', val), 'removed person reads the group') from v where k = 'c';
select ok(hm_join(val) ? 'error', 'old invite stops working after a removal') from v where k = 'code';
select fails(format('select hm_timer_done(null); select hm_place(%L, ''X'', 0, 0, 100)', val), 'removed person adds a place') from v where k = 'c';
set t.uid = :'A'; select hm_delete_account();
reset role;
select ok(not exists (select 1 from auth.users where id = :'A') and not exists (select 1 from centric.point where user_id = :'A') and not exists (select 1 from centric.circle), 'deleting an account removes everything, and the empty group');
\echo ALL DATABASE CHECKS PASSED
