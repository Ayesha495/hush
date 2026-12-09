-- Hush schema. Every row is scoped to owner_id = auth.uid() by RLS.
-- shortcut: unpaid holds are "expired" by expires_at checks in queries, not a cron job; add pg_cron if rows pile up.
-- shortcut: client name/contact live on threads/bookings, no separate clients table; split it when clients get history.

create table owners (
  id uuid primary key references auth.users on delete cascade,
  name text not null default 'Maya',
  studio text not null default 'Maya Nail Studio',
  tagline text not null default 'Nails · replies in under a minute',
  slug text not null unique,
  tz text not null default 'UTC',
  autopilot boolean not null default true,
  open_hour int not null default 10 check (open_hour between 0 and 23),
  close_hour int not null default 18 check (close_hour between 1 and 23),
  open_days int[] not null default '{2,3,4,5,6}', -- ISO: 1 Mon .. 7 Sun
  hold_minutes int not null default 30 check (hold_minutes between 5 and 240),
  voice text not null default 'Hiii babe! Sat 11 is yours, just pop the deposit through x',
  check (close_hour > open_hour)
);

create table services (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references owners on delete cascade,
  name text not null check (length(name) between 1 and 60),
  minutes int not null check (minutes between 15 and 480),
  price_cents int not null check (price_cents >= 0),
  deposit_cents int not null check (deposit_cents >= 0 and deposit_cents <= price_cents)
);

create table threads (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references owners on delete cascade,
  client_name text not null,
  client_handle text,
  status text not null default 'auto' check (status in ('auto','needs_owner','human_only')),
  last_client_msg_at timestamptz not null default now()
);

create table messages (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references owners on delete cascade,
  thread_id uuid not null references threads on delete cascade,
  role text not null check (role in ('client','hush','owner')),
  body text not null check (length(body) between 1 and 2000),
  meta jsonb, -- last slot offer: {service_id, slots: [iso]}
  created_at timestamptz not null default now()
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references owners on delete cascade,
  service_id uuid not null references services on delete cascade,
  thread_id uuid references threads on delete set null,
  client_name text not null,
  client_email text,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'held' check (status in ('held','confirmed','cancelled')),
  expires_at timestamptz,
  stripe_session text unique,
  created_at timestamptz not null default now()
);

create table approvals (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references owners on delete cascade,
  thread_id uuid not null references threads on delete cascade,
  reason text not null,
  draft text not null,
  status text not null default 'open' check (status in ('open','sent','dismissed')),
  created_at timestamptz not null default now()
);

create index on messages (thread_id, created_at);
-- No double booking, even when two holds race. Expired holds are cancelled before each new hold.
create extension if not exists btree_gist;
alter table bookings add constraint no_overlap
  exclude using gist (owner_id with =, tstzrange(starts_at, ends_at) with &&) where (status <> 'cancelled');
create index on bookings (owner_id, starts_at);

alter table owners enable row level security;
alter table services enable row level security;
alter table threads enable row level security;
alter table messages enable row level security;
alter table bookings enable row level security;
alter table approvals enable row level security;

create policy own on owners for all using (id = auth.uid()) with check (id = auth.uid());
create policy own on services for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own on threads for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own on messages for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own on bookings for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy own on approvals for all using (owner_id = auth.uid()) with check (owner_id = auth.uid());

-- The one place slots are computed: used by the agent, the booking page and hold validation.
create function open_slots(p_owner uuid, p_service uuid, p_day date)
returns setof timestamptz language sql stable security definer set search_path = public as $$
  select s
  from owners o
  join services sv on sv.id = p_service and sv.owner_id = o.id,
  generate_series(
    (p_day + make_time(o.open_hour, 0, 0)) at time zone o.tz,
    (p_day + make_time(o.close_hour, 0, 0)) at time zone o.tz
      - make_interval(mins => sv.minutes),
    interval '30 minutes') s
  where o.id = p_owner
    and extract(isodow from p_day)::int = any (o.open_days)
    and s > now()
    and not exists (
      select 1 from bookings b
      where b.owner_id = o.id
        and (b.status = 'confirmed' or (b.status = 'held' and b.expires_at > now()))
        and tstzrange(b.starts_at, b.ends_at) && tstzrange(s, s + make_interval(mins => sv.minutes)))
  order by s
$$;

-- Public read for the booking page: studio name and services only.
create function public_studio(p_slug text)
returns json language sql stable security definer set search_path = public as $$
  select json_build_object(
    'id', o.id, 'studio', o.studio, 'tagline', o.tagline, 'tz', o.tz,
    'services', coalesce((select json_agg(json_build_object(
        'id', s.id, 'name', s.name, 'minutes', s.minutes,
        'price_cents', s.price_cents, 'deposit_cents', s.deposit_cents) order by s.price_cents)
      from services s where s.owner_id = o.id), '[]'))
  from owners o where o.slug = p_slug
$$;

revoke all on function open_slots(uuid, uuid, date) from public;
revoke all on function public_studio(text) from public;
grant execute on function open_slots(uuid, uuid, date) to anon, authenticated, service_role;
grant execute on function public_studio(text) to anon, authenticated, service_role;

-- Demo sandbox: every anonymous visitor gets their own studio with the Figma's sample day.
create function setup_demo(p_tz text default 'UTC')
returns void language plpgsql security invoker set search_path = public as $$
declare
  u uuid := auth.uid();
  d date;
  s_ext uuid; s_acr uuid; s_man uuid; s_inf uuid;
  t_jade uuid; t_hana uuid; t_aal uuid; t_pri uuid; t_zoe uuid; t_mia uuid;
  at timestamptz;
begin
  if u is null then raise exception 'not signed in'; end if;
  if exists (select 1 from owners where id = u) then return; end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'UTC'; end if;
  d := (now() at time zone p_tz)::date;

  insert into owners (id, slug, tz) values (u, 'demo-' || substr(md5(u::text), 1, 6), p_tz);
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values
    (u, 'Gel extensions', 120, 8500, 2000) returning id into s_ext;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values
    (u, 'Acrylic full set', 150, 9500, 2500) returning id into s_acr;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values
    (u, 'Gel manicure', 60, 4000, 1000) returning id into s_man;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values
    (u, 'Infill, within 3 wks', 60, 5000, 1000) returning id into s_inf;

  insert into threads (owner_id, client_name, client_handle, status, last_client_msg_at)
    values (u, 'Jade Okafor', '@jade.nails', 'needs_owner', now() - interval '2 minutes') returning id into t_jade;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Hana Kim', '@hanakim', now() - interval '9 minutes') returning id into t_hana;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Aaliyah Rahman', '@aaliyah.r', now() - interval '1 hour') returning id into t_aal;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Priya Shah', '@priyashah', now() - interval '2 hours') returning id into t_pri;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Zoe Bennett', '@zoe.b', now() - interval '3 hours') returning id into t_zoe;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Mia Lopez', '@mialopez', now() - interval '1 day') returning id into t_mia;

  insert into messages (owner_id, thread_id, role, body, created_at) values
    (u, t_jade, 'client', 'Hi! How much is an acrylic full set?', now() - interval '6 minutes'),
    (u, t_jade, 'hush', 'Hi Jade! An acrylic full set is $95 and takes about 2.5 hours. I have Sat 11:00 or Sun 14:00 open. Want one?', now() - interval '5 minutes'),
    (u, t_jade, 'client', 'Sat works! Any chance of a discount if I book a full set + infill?', now() - interval '2 minutes'),
    (u, t_hana, 'client', 'Can I get an infill today?', now() - interval '10 minutes'),
    (u, t_hana, 'hush', '15:00 today is held for you. Deposit link below.', now() - interval '9 minutes'),
    (u, t_aal, 'hush', 'Your gel extensions are booked for 10:00.', now() - interval '61 minutes'),
    (u, t_aal, 'client', 'Paid! See you at 10', now() - interval '1 hour'),
    (u, t_pri, 'client', 'How much are gel extensions?', now() - interval '121 minutes'),
    (u, t_pri, 'hush', 'Gel extensions are $85 and take about 2 hours.', now() - interval '2 hours'),
    (u, t_zoe, 'client', 'Do you do nail art?', now() - interval '181 minutes'),
    (u, t_zoe, 'hush', 'Yes, simple nail art is included with any full set.', now() - interval '3 hours'),
    (u, t_mia, 'client', 'Booked the gel mani, thanks!', now() - interval '1 day 1 minute'),
    (u, t_mia, 'hush', 'Your gel manicure is confirmed for Thu 11:00.', now() - interval '1 day');

  insert into approvals (owner_id, thread_id, reason, draft) values
    (u, t_jade, 'Discounts are outside your rules',
     'I keep prices the same for everyone, but infills within 3 weeks are $50. Shall I hold Sat 11:00 for your full set?');

  at := (d + time '10:00') at time zone p_tz;
  insert into bookings (owner_id, service_id, thread_id, client_name, starts_at, ends_at, status) values
    (u, s_ext, t_aal, 'Aaliyah Rahman', at, at + interval '120 minutes', 'confirmed');
  at := (d + time '12:30') at time zone p_tz;
  insert into bookings (owner_id, service_id, client_name, starts_at, ends_at, status) values
    (u, s_man, 'Sofia Marsh', at, at + interval '60 minutes', 'confirmed');
  at := (d + time '15:00') at time zone p_tz;
  insert into bookings (owner_id, service_id, thread_id, client_name, starts_at, ends_at, status, expires_at) values
    (u, s_inf, t_hana, 'Hana Kim', at, at + interval '60 minutes', 'held', now() + interval '18 minutes');
  at := (d + time '17:00') at time zone p_tz;
  insert into bookings (owner_id, service_id, thread_id, client_name, starts_at, ends_at, status, expires_at) values
    (u, s_acr, t_jade, 'Jade Okafor', at, at + interval '150 minutes', 'held', now() + interval '2 hours');
end $$;

grant execute on function setup_demo(text) to authenticated;

-- New Supabase projects no longer expose new tables to the API by default. RLS above still scopes every row.
grant usage on schema public to anon, authenticated, service_role;
grant select, insert, update, delete on owners, services, threads, messages, bookings, approvals to authenticated, service_role;
