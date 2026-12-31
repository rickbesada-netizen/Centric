-- Centric: private storage and the only ways in or out of it.
-- Run once in a new Supabase project (SQL Editor > paste > Run). Safe to run again.
--
-- Tables live in a schema the web API does not expose, with row security on and no policies,
-- so an app can never read them directly. Everything goes through the hm_* functions below,
-- which check who is asking and apply each person's own sharing choice.

create schema if not exists centric;
revoke all on schema centric from public;

create table if not exists centric.profile (
  id uuid primary key references auth.users(id) on delete cascade,
  name text not null check (length(name) between 1 and 40),
  color text not null default '#0B7A75' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  battery int check (battery between 0 and 100), charging boolean,
  lat double precision, lng double precision, acc real, speed real, at timestamptz,
  sos_since timestamptz, bad_codes int not null default 0, bad_since timestamptz
);
create table if not exists centric.circle (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 40),
  code text unique, code_until timestamptz,
  speed_limit int check (speed_limit between 40 and 200)
);
create table if not exists centric.member (
  circle_id uuid references centric.circle(id) on delete cascade,
  user_id uuid references centric.profile(id) on delete cascade,
  admin boolean not null default false,
  joined timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists member_user on centric.member(user_id);
-- What someone shares with a group, from when. The newest row not in the future applies.
create table if not exists centric.sharing (
  circle_id uuid, user_id uuid, since timestamptz not null default now(),
  mode text not null check (mode in ('exact','area','off')),
  primary key (circle_id, user_id, since),
  foreign key (circle_id, user_id) references centric.member(circle_id, user_id) on delete cascade
);
create table if not exists centric.point (
  user_id uuid references centric.profile(id) on delete cascade, at timestamptz,
  lat double precision not null, lng double precision not null, acc real, speed real,
  circles uuid[] not null default '{}', -- groups that had exact sharing at that moment
  primary key (user_id, at)
);
create table if not exists centric.drive (
  id uuid primary key, user_id uuid not null references centric.profile(id) on delete cascade,
  started timestamptz not null, ended timestamptz not null,
  metres int not null, top_kmh int not null, brakes int not null, starts int not null,
  kind text not null default 'drive' check (kind in ('drive','passenger','transit')),
  path jsonb not null, circles uuid[] not null default '{}'
);
create index if not exists drive_user on centric.drive(user_id, started);
create table if not exists centric.place (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references centric.circle(id) on delete cascade,
  by_user uuid references centric.profile(id) on delete set null,
  name text not null check (length(name) between 1 and 40),
  lat double precision not null, lng double precision not null,
  radius int not null check (radius between 80 and 2000)
);
create table if not exists centric.presence (
  place_id uuid references centric.place(id) on delete cascade,
  user_id uuid references centric.profile(id) on delete cascade,
  inside boolean not null, primary key (place_id, user_id)
);
create table if not exists centric.event (
  id bigint generated always as identity primary key,
  circle_id uuid not null references centric.circle(id) on delete cascade,
  user_id uuid not null references centric.profile(id) on delete cascade,
  to_user uuid references centric.profile(id) on delete cascade, -- private to this person when set
  kind text not null, body text check (length(body) <= 500),
  lat double precision, lng double precision, at timestamptz not null default now()
);
create index if not exists event_circle on centric.event(circle_id, id);
create table if not exists centric.timer (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null, user_id uuid not null,
  label text not null check (length(label) between 1 and 60),
  due timestamptz not null, late boolean not null default false,
  foreign key (circle_id, user_id) references centric.member(circle_id, user_id) on delete cascade
);
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'centric' loop
    execute format('alter table centric.%I enable row level security', t);
    execute format('revoke all on centric.%I from public', t);
  end loop;
end $$;

-- ---------- helpers (not reachable from the app) ----------
create or replace function centric.me() returns uuid language plpgsql stable set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first' using errcode = '28000'; end if;
  return auth.uid();
end $$;

create or replace function centric.must_be_in(c uuid, u uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from centric.member where circle_id = c and user_id = u) then
    raise exception 'Not in this group' using errcode = '42501'; end if;
end $$;

create or replace function centric.must_be_admin(c uuid) returns void language plpgsql stable set search_path = '' as $$
begin
  if not exists (select 1 from centric.member where circle_id = c and user_id = centric.me() and admin) then
    raise exception 'Only a group admin can do that' using errcode = '42501'; end if;
end $$;

create or replace function centric.mode_at(c uuid, u uuid, t timestamptz) returns text language sql stable set search_path = '' as $$
  select coalesce((select mode from centric.sharing where circle_id = c and user_id = u and since <= t order by since desc limit 1), 'off')
$$;

create or replace function centric.metres(a1 double precision, o1 double precision, a2 double precision, o2 double precision)
returns double precision language sql immutable set search_path = '' as $$
  select 12742000 * asin(sqrt(least(1, power(sin(radians(a2 - a1) / 2), 2)
    + cos(radians(a1)) * cos(radians(a2)) * power(sin(radians(o2 - o1) / 2), 2))))
$$;

create or replace function centric.new_code() returns text language sql volatile set search_path = '' as $$
  -- 31 clear letters and digits; bytes from a cryptographic source
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) * 256 + get_byte(b, i + 8)) % 31, 1), '')
  from (select uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()) as b) r, unnest(array[0,1,2,3,4,5,7,16]) i
$$;

-- "Home by" timers that ran out, for every group this person is in.
create or replace function centric.check_timers(u uuid) returns void language sql volatile set search_path = '' as $$
  with ran_out as (
    update centric.timer t set late = true
    where not late and due < now() and exists (select 1 from centric.member m where m.circle_id = t.circle_id and m.user_id = u)
    returning circle_id, user_id, label)
  insert into centric.event(circle_id, user_id, kind, body, lat, lng)
  select r.circle_id, r.user_id, 'late', r.label, p.lat, p.lng from ran_out r join centric.profile p on p.id = r.user_id
$$;

create or replace function centric.events_for(u uuid, after bigint, c uuid, n int) returns jsonb language sql stable set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id), '[]') from (
    select e.id, e.circle_id, c2.name as circle, e.user_id, p.name as who, e.to_user, e.kind, e.body, e.lat, e.lng, e.at
    from centric.event e join centric.member m on m.circle_id = e.circle_id and m.user_id = u
      join centric.circle c2 on c2.id = e.circle_id join centric.profile p on p.id = e.user_id
    where e.id > after and (c is null or e.circle_id = c) and e.at >= m.joined - interval '1 minute'
      and (e.to_user is null or e.to_user = u or (e.user_id = u and e.kind <> 'view'))
    order by e.id desc limit n) e
$$;

-- ---------- what the app can call ----------
create or replace function public.hm_profile(p_name text, p_color text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from auth.users where id = centric.me() and phone_confirmed_at is not null and coalesce(phone, '') <> '') then
    raise exception 'Confirm your mobile number first' using errcode = '42501'; end if;
  insert into centric.profile(id, name, color) values (centric.me(), trim(p_name), p_color)
  on conflict (id) do update set name = excluded.name, color = excluded.color;
end $$;

create or replace function public.hm_home() returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me();
begin
  return jsonb_build_object(
    'me', (select jsonb_build_object('id', id, 'name', name, 'color', color, 'sos', sos_since is not null) from centric.profile where id = u),
    'circles', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name) order by m.joined), '[]')
                from centric.member m join centric.circle c on c.id = m.circle_id where m.user_id = u),
    'last_event', (select coalesce(max(id), 0) from centric.event));
end $$;

create or replace function public.hm_create_circle(p_name text) returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); c uuid;
begin
  if (select count(*) from centric.member where user_id = u) >= 20 then raise exception 'You can be in up to 20 groups'; end if;
  insert into centric.circle(name) values (trim(p_name)) returning id into c;
  insert into centric.member(circle_id, user_id, admin) values (c, u, true);
  insert into centric.sharing(circle_id, user_id, mode) values (c, u, 'exact');
  return c;
end $$;

create or replace function public.hm_invite(p_circle uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  perform centric.must_be_admin(p_circle);
  k := centric.new_code();
  update centric.circle set code = k, code_until = now() + interval '3 days' where id = p_circle;
  return jsonb_build_object('code', k, 'until', now() + interval '3 days');
end $$;

-- Returns an error instead of raising one, so that wrong guesses are still counted.
create or replace function public.hm_join(p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); c centric.circle; n int;
begin
  update centric.profile set bad_codes = 0, bad_since = null where id = u and bad_since < now() - interval '1 hour';
  select bad_codes into n from centric.profile where id = u for update;
  if n is null then return jsonb_build_object('error', 'Add your name first'); end if;
  if n >= 10 then return jsonb_build_object('error', 'Too many wrong codes. Try again in an hour.'); end if;
  select * into c from centric.circle where code = upper(regexp_replace(p_code, '[^A-Za-z0-9]', '', 'g')) and code_until > now();
  if c.id is null then
    update centric.profile set bad_codes = bad_codes + 1, bad_since = coalesce(bad_since, now()) where id = u;
    return jsonb_build_object('error', 'That code is wrong or has expired');
  end if;
  if exists (select 1 from centric.member where circle_id = c.id and user_id = u) then return jsonb_build_object('id', c.id); end if;
  if (select count(*) from centric.member where circle_id = c.id) >= 50 then return jsonb_build_object('error', 'That group is full'); end if;
  insert into centric.member(circle_id, user_id) values (c.id, u);
  insert into centric.sharing(circle_id, user_id, mode) values (c.id, u, 'exact');
  insert into centric.event(circle_id, user_id, kind) values (c.id, u, 'join');
  return jsonb_build_object('id', c.id);
end $$;

create or replace function centric.drop_member(c uuid, u uuid) returns void language plpgsql set search_path = '' as $$
begin
  update centric.point set circles = array_remove(circles, c) where user_id = u and c = any(circles);
  update centric.drive set circles = array_remove(circles, c) where user_id = u and c = any(circles);
  delete from centric.presence where user_id = u and place_id in (select id from centric.place where circle_id = c);
  delete from centric.member where circle_id = c and user_id = u;
  if not exists (select 1 from centric.member where circle_id = c) then delete from centric.circle where id = c;
  elsif not exists (select 1 from centric.member where circle_id = c and admin) then
    update centric.member set admin = true where circle_id = c and user_id =
      (select user_id from centric.member where circle_id = c order by joined limit 1);
  end if;
end $$;

create or replace function public.hm_leave(p_circle uuid) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me();
begin
  perform centric.must_be_in(p_circle, u);
  insert into centric.event(circle_id, user_id, kind) values (p_circle, u, 'left');
  perform centric.drop_member(p_circle, u);
end $$;

create or replace function public.hm_remove(p_circle uuid, p_user uuid) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform centric.must_be_admin(p_circle);
  perform centric.must_be_in(p_circle, p_user);
  if p_user = centric.me() then raise exception 'Use Leave group instead'; end if;
  perform centric.drop_member(p_circle, p_user);
  update centric.circle set code = null where id = p_circle; -- so an old invite cannot let them back in
end $$;

create or replace function public.hm_speed_limit(p_circle uuid, p_kmh int) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform centric.must_be_admin(p_circle);
  update centric.circle set speed_limit = p_kmh where id = p_circle;
end $$;

-- Only ever changes the caller's own sharing. With minutes, it goes back to what it was afterwards.
create or replace function public.hm_share(p_circle uuid, p_mode text, p_minutes int default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); was text;
begin
  perform centric.must_be_in(p_circle, u);
  -- If a timed choice is running, return to what it was going to return to.
  select mode into was from centric.sharing where circle_id = p_circle and user_id = u and since > now() order by since limit 1;
  was := coalesce(was, centric.mode_at(p_circle, u, now()));
  delete from centric.sharing where circle_id = p_circle and user_id = u and since >= now();
  insert into centric.sharing(circle_id, user_id, mode, since) values (p_circle, u, p_mode, now());
  if p_minutes is not null and was <> p_mode then
    insert into centric.sharing(circle_id, user_id, mode, since) values (p_circle, u, was, now() + make_interval(mins => least(greatest(p_minutes, 1), 10080)));
  end if;
  delete from centric.presence where user_id = u and place_id in (select id from centric.place where circle_id = p_circle);
end $$;

create or replace function public.hm_post(p_points jsonb, p_battery int, p_charging boolean, p_after bigint) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); me centric.profile; r record; g record; pl record; was boolean; d double precision; ins boolean; cs uuid[];
begin
  if jsonb_typeof(p_points) <> 'array' or jsonb_array_length(p_points) > 500 then raise exception 'Bad points'; end if;
  select * into me from centric.profile where id = u for update;
  if me.id is null then raise exception 'Add your name first'; end if;
  for r in
    select * from (select distinct on (at) to_timestamp((x->>'t')::double precision / 1000) as at, (x->>'lat')::double precision as lat, (x->>'lng')::double precision as lng,
      (x->>'acc')::real as acc, greatest((x->>'speed')::real, 0) as speed from jsonb_array_elements(p_points) x) q
    where at > now() - interval '7 days' and at < now() + interval '2 minutes' and lat between -90 and 90 and lng between -180 and 180
    order by at
  loop
    select coalesce(array_agg(circle_id), '{}') into cs from centric.member where user_id = u and centric.mode_at(circle_id, u, r.at) = 'exact';
    insert into centric.point(user_id, at, lat, lng, acc, speed, circles) values (u, r.at, r.lat, r.lng, r.acc, r.speed, cs) on conflict do nothing;
    continue when me.at is not null and r.at <= me.at;
    if coalesce(r.acc, 0) <= 150 then
      for pl in select * from centric.place where circle_id = any(cs) loop
        d := centric.metres(r.lat, r.lng, pl.lat, pl.lng);
        select inside into was from centric.presence where place_id = pl.id and user_id = u;
        ins := case when was then d < pl.radius + 60 else d < pl.radius end; -- a margin, so standing on the edge does not flicker
        if was is distinct from ins then
          insert into centric.presence(place_id, user_id, inside) values (pl.id, u, ins) on conflict (place_id, user_id) do update set inside = excluded.inside;
          if was is not null then
            insert into centric.event(circle_id, user_id, kind, body, at) values (pl.circle_id, u, case when ins then 'arrive' else 'leave' end, pl.name, r.at);
          end if;
        end if;
      end loop;
      for g in select id, speed_limit from centric.circle where id = any(cs) and r.speed * 3.6 > speed_limit loop
        if not exists (select 1 from centric.event where circle_id = g.id and user_id = u and kind = 'speed' and at > r.at - interval '15 minutes') then
          insert into centric.event(circle_id, user_id, kind, body, at) values (g.id, u, 'speed', round(r.speed * 3.6)::text, r.at);
        end if;
      end loop;
    end if;
    me.lat := r.lat; me.lng := r.lng; me.acc := r.acc; me.speed := r.speed; me.at := r.at;
  end loop;
  if p_battery <= 15 and not coalesce(p_charging, false) and coalesce(me.battery, 100) > 15 then
    insert into centric.event(circle_id, user_id, kind, body)
      select circle_id, u, 'battery', p_battery::text from centric.member where user_id = u and centric.mode_at(circle_id, u, now()) = 'exact';
  end if;
  update centric.profile set lat = me.lat, lng = me.lng, acc = me.acc, speed = me.speed, at = me.at,
    battery = coalesce(p_battery, battery), charging = coalesce(p_charging, charging) where id = u;
  perform centric.check_timers(u);
  return centric.events_for(u, p_after, null, 50);
end $$;

create or replace function public.hm_state(p_circle uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me();
begin
  perform centric.must_be_in(p_circle, u);
  perform centric.check_timers(u);
  return jsonb_build_object(
    'circle', (select jsonb_build_object('id', c.id, 'name', c.name, 'speed_limit', c.speed_limit, 'admin', m.admin)
               from centric.circle c join centric.member m on m.circle_id = c.id and m.user_id = u where c.id = p_circle),
    'members', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'color', p.color, 'admin', m.admin, 'mode', s.mode,
        'until', (select min(since) from centric.sharing x where x.circle_id = p_circle and x.user_id = p.id and x.since > now()),
        'sos', p.sos_since is not null,
        'at', case when s.show <> 'off' then p.at end,
        -- "Area" snaps to a grid about 2 km wide before anything leaves the database
        'lat', case s.show when 'exact' then p.lat when 'area' then round((p.lat / 0.02)::numeric) * 0.02 end,
        'lng', case s.show when 'exact' then p.lng when 'area' then round((p.lng / 0.02)::numeric) * 0.02 end,
        'acc', case s.show when 'exact' then p.acc when 'area' then 1500 end,
        'speed', case s.show when 'exact' then p.speed end,
        'battery', case s.show when 'exact' then p.battery end, 'charging', case s.show when 'exact' then p.charging end,
        'place', case s.show when 'exact' then (select pl.name from centric.presence z join centric.place pl on pl.id = z.place_id
                   where z.user_id = p.id and z.inside and pl.circle_id = p_circle order by pl.radius limit 1) end
      ) order by p.id = u desc, m.joined)
      from centric.member m join centric.profile p on p.id = m.user_id
      cross join lateral (select md as mode, case when p.sos_since is not null then 'exact' else md end as show
                          from centric.mode_at(p_circle, p.id, now()) md) s
      where m.circle_id = p_circle),
    'places', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'lat', lat, 'lng', lng, 'radius', radius) order by name), '[]') from centric.place where circle_id = p_circle),
    'timers', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'user_id', user_id, 'label', label, 'due', due, 'late', late) order by due), '[]') from centric.timer where circle_id = p_circle),
    'events', centric.events_for(u, 0, p_circle, 100));
end $$;

create or replace function public.hm_place(p_circle uuid, p_name text, p_lat double precision, p_lng double precision, p_radius int) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform centric.must_be_in(p_circle, centric.me());
  if (select count(*) from centric.place where circle_id = p_circle) >= 200 then raise exception 'That is the most places a group can have'; end if;
  insert into centric.place(circle_id, by_user, name, lat, lng, radius) values (p_circle, centric.me(), trim(p_name), p_lat, p_lng, p_radius);
end $$;

create or replace function public.hm_place_delete(p_place uuid) returns void language plpgsql security definer set search_path = '' as $$
declare p centric.place;
begin
  select * into p from centric.place where id = p_place;
  if p.id is null then return; end if;
  if p.by_user is distinct from centric.me() then perform centric.must_be_admin(p.circle_id); end if;
  perform centric.must_be_in(p.circle_id, centric.me());
  delete from centric.place where id = p_place;
end $$;

create or replace function public.hm_say(p_circle uuid, p_kind text, p_body text default null, p_to uuid default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me();
begin
  perform centric.must_be_in(p_circle, u);
  if p_to is not null then perform centric.must_be_in(p_circle, p_to); end if;
  if p_kind not in ('msg', 'checkin', 'ask') or (p_kind = 'msg' and length(trim(coalesce(p_body, ''))) = 0) then raise exception 'Nothing to send'; end if;
  if (select count(*) from centric.event where circle_id = p_circle and user_id = u and at > now() - interval '1 minute') > 30 then raise exception 'Slow down a little'; end if;
  insert into centric.event(circle_id, user_id, to_user, kind, body) values (p_circle, u, p_to, p_kind, p_body);
end $$;

create or replace function public.hm_sos(p_on boolean, p_lat double precision default null, p_lng double precision default null) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me();
begin
  if p_on = exists (select 1 from centric.profile where id = u and sos_since is not null) then return; end if;
  update centric.profile set sos_since = case when p_on then now() end,
    lat = coalesce(p_lat, lat), lng = coalesce(p_lng, lng), at = case when p_lat is not null then now() else at end where id = u;
  insert into centric.event(circle_id, user_id, kind, lat, lng)
    select m.circle_id, u, case when p_on then 'sos' else 'safe' end, case when p_on then p.lat end, case when p_on then p.lng end
    from centric.member m join centric.profile p on p.id = u where m.user_id = u;
end $$;

create or replace function public.hm_timer(p_circle uuid, p_label text, p_due timestamptz) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me();
begin
  perform centric.must_be_in(p_circle, u);
  if p_due < now() or p_due > now() + interval '3 days' then raise exception 'Pick a time in the next 3 days'; end if;
  insert into centric.timer(circle_id, user_id, label, due) values (p_circle, u, trim(p_label), p_due);
end $$;

create or replace function public.hm_timer_done(p_timer uuid) returns void language plpgsql security definer set search_path = '' as $$
declare t centric.timer;
begin
  delete from centric.timer where id = p_timer and user_id = centric.me() returning * into t;
  if t.late then insert into centric.event(circle_id, user_id, kind, body) values (t.circle_id, t.user_id, 'made', t.label); end if;
end $$;

-- Looking at someone else's trail tells them so, at most once an hour.
create or replace function public.hm_history(p_circle uuid, p_user uuid, p_from timestamptz, p_to timestamptz) returns jsonb language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); j timestamptz;
begin
  perform centric.must_be_in(p_circle, u); perform centric.must_be_in(p_circle, p_user);
  select joined into j from centric.member where circle_id = p_circle and user_id = u;
  if u <> p_user and not exists (select 1 from centric.event where circle_id = p_circle and user_id = u and to_user = p_user and kind = 'view' and at > now() - interval '1 hour') then
    insert into centric.event(circle_id, user_id, to_user, kind) values (p_circle, u, p_user, 'view');
  end if;
  return jsonb_build_object(
    'points', (select coalesce(jsonb_agg(jsonb_build_array(round(lat::numeric, 5), round(lng::numeric, 5), floor(extract(epoch from at)), round((coalesce(speed, 0) * 3.6)::numeric)) order by at), '[]')
      from (select * from centric.point where user_id = p_user and at between greatest(p_from, now() - interval '30 days') and p_to
        and (u = p_user or (p_circle = any(circles) and at >= j)) order by at limit 5000) q),
    'drives', (select coalesce(jsonb_agg(to_jsonb(d) - 'circles' - 'user_id' order by started desc), '[]') from centric.drive d
      where user_id = p_user and started between p_from and p_to and (u = p_user or (p_circle = any(circles) and started >= j))));
end $$;

-- A drive is shared with a group only if exact sharing was on for all of it.
create or replace function public.hm_drive(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); a timestamptz := to_timestamp((p->>'started')::double precision / 1000); b timestamptz := to_timestamp((p->>'ended')::double precision / 1000);
begin
  if b <= a or a < now() - interval '7 days' or b > now() + interval '2 minutes' or jsonb_array_length(p->'path') > 400 then raise exception 'Bad drive'; end if;
  insert into centric.drive(id, user_id, started, ended, metres, top_kmh, brakes, starts, path, circles)
  select (p->>'id')::uuid, u, a, b, (p->>'metres')::int, (p->>'top')::int, (p->>'brakes')::int, (p->>'starts')::int, p->'path',
    (select coalesce(array_agg(m.circle_id), '{}') from centric.member m where m.user_id = u and centric.mode_at(m.circle_id, u, a) = 'exact'
      and not exists (select 1 from centric.sharing s where s.circle_id = m.circle_id and s.user_id = u and s.since between a and b and s.mode <> 'exact'))
  on conflict (id) do nothing;
end $$;

create or replace function public.hm_drive_kind(p_drive uuid, p_kind text) returns void language sql security definer set search_path = '' as $$
  update centric.drive set kind = p_kind where id = p_drive and user_id = centric.me()
$$;

create or replace function public.hm_erase_trail() returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from centric.point where user_id = centric.me(); delete from centric.drive where user_id = centric.me();
end $$;

create or replace function public.hm_delete_account() returns void language plpgsql security definer set search_path = '' as $$
declare u uuid := centric.me(); c uuid;
begin
  for c in select circle_id from centric.member where user_id = u loop perform centric.drop_member(c, u); end loop;
  delete from auth.users where id = u;
end $$;

create or replace function centric.tidy() returns void language sql set search_path = '' as $$
  delete from centric.point where at < now() - interval '30 days';
  delete from centric.drive where ended < now() - interval '30 days';
  delete from centric.event where at < now() - interval '30 days';
  delete from centric.timer where due < now() - interval '3 days';
$$;

-- Signed-in people only, and only the hm_ functions.
do $$ declare f record; begin
  for f in select p.oid::regprocedure as sig, n.nspname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'centric' or (n.nspname = 'public' and p.proname like 'hm\_%') loop
    execute format('revoke all on function %s from public, anon, authenticated', f.sig);
    if f.nspname = 'public' then execute format('grant execute on function %s to authenticated', f.sig); end if;
  end loop;
end $$;

-- Clears anything older than 30 days, every night.
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('centric-tidy', '17 16 * * *', 'select centric.tidy()');
exception when others then raise notice 'Nightly clean-up not scheduled: %', sqlerrm; end $$;
notify pgrst, 'reload schema';
