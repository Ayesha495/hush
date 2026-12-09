-- Pakistan pilot (Arfah Lash Bar). Prices are rupees, stored in paisa in the *_cents columns.
-- The advance is sent by JazzCash, Easypaisa or bank transfer; the owner checks it and confirms. No payment API.

alter table owners
  add column pay_method text not null default 'JazzCash' check (length(pay_method) between 1 and 30),
  add column pay_account text not null default '0300 1234567' check (length(pay_account) between 1 and 40),
  add column pay_name text not null default 'Maya Ahmed' check (length(pay_name) between 1 and 60);
alter table owners
  alter column studio set default 'Maya Lash Studio',
  alter column tagline set default 'Lashes in Islamabad · replies in under a minute',
  alter column voice set default 'Hii jaan! Saturday 11 is yours, just send the advance and you''re all set 💕',
  alter column tz set default 'Asia/Karachi';

-- 'checking': the client says she sent the advance; the slot stays blocked until the owner confirms or releases it.
alter table bookings drop constraint bookings_status_check;
alter table bookings add constraint bookings_status_check check (status in ('held','checking','confirmed','cancelled'));
alter table bookings drop column stripe_session;

alter table approvals
  add column booking_id uuid references bookings on delete cascade,
  add column kind text not null default 'reply' check (kind in ('reply','payment'));

create or replace function open_slots(p_owner uuid, p_service uuid, p_day date)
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
        and (b.status in ('confirmed','checking') or (b.status = 'held' and b.expires_at > now()))
        and tstzrange(b.starts_at, b.ends_at) && tstzrange(s, s + make_interval(mins => sv.minutes)))
  order by s
$$;

create or replace function setup_demo(p_tz text default 'UTC')
returns void language plpgsql security invoker set search_path = public as $$
declare
  u uuid := auth.uid();
  d date;
  s_cls uuid; s_hyb uuid; s_vol uuid; s_lift uuid; s_ref uuid;
  t_hira uuid; t_mah uuid; t_zara uuid; t_fat uuid; t_sana uuid; t_amna uuid;
  b_mah uuid;
  at timestamptz;
begin
  if u is null then raise exception 'not signed in'; end if;
  if exists (select 1 from owners where id = u) then return; end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'Asia/Karachi'; end if;
  d := (now() at time zone p_tz)::date;

  insert into owners (id, slug, tz) values (u, 'demo-' || substr(md5(u::text), 1, 6), p_tz);
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values (u, 'Classic full set', 120, 450000, 100000) returning id into s_cls;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values (u, 'Hybrid full set', 150, 550000, 150000) returning id into s_hyb;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values (u, 'Volume full set', 150, 650000, 150000) returning id into s_vol;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values (u, 'Lash lift + tint', 60, 300000, 50000) returning id into s_lift;
  insert into services (owner_id, name, minutes, price_cents, deposit_cents) values (u, 'Refill, within 3 weeks', 60, 250000, 50000) returning id into s_ref;

  insert into threads (owner_id, client_name, client_handle, status, last_client_msg_at)
    values (u, 'Hira Khan', '@hira.k', 'needs_owner', now() - interval '2 minutes') returning id into t_hira;
  insert into threads (owner_id, client_name, client_handle, status, last_client_msg_at)
    values (u, 'Mahnoor Ali', '@mahnoor.ali', 'needs_owner', now() - interval '5 minutes') returning id into t_mah;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Zara Ahmed', '@zara.ahmd', now() - interval '1 hour') returning id into t_zara;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Fatima Malik', '@fatima.m', now() - interval '2 hours') returning id into t_fat;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Sana Iqbal', '@sana.iqbal', now() - interval '3 hours') returning id into t_sana;
  insert into threads (owner_id, client_name, client_handle, last_client_msg_at)
    values (u, 'Amna Raza', '@amna.raza', now() - interval '1 day') returning id into t_amna;

  insert into messages (owner_id, thread_id, role, body, created_at) values
    (u, t_hira, 'client', 'Assalam o alaikum! Volume set kitne ka hai?', now() - interval '6 minutes'),
    (u, t_hira, 'hush', 'Walaikum assalam Hira! A volume full set is Rs 6,500 and takes about 2.5 hours. I have Sat 11:00 or Sun 14:00 open. Want one?', now() - interval '5 minutes'),
    (u, t_hira, 'client', 'Sat theek hai! Agar main refill bhi saath book karun to discount mil sakta hai?', now() - interval '2 minutes'),
    (u, t_mah, 'client', 'Aaj 3 baje refill ho sakta hai?', now() - interval '12 minutes'),
    (u, t_mah, 'hush', 'Yes! 15:00 today is held for you for 30 minutes. Please send the Rs 500 advance to JazzCash 0300 1234567 (Maya Ahmed) and share the screenshot here.', now() - interval '11 minutes'),
    (u, t_mah, 'client', 'Bhej diya! Screenshot attached ✅', now() - interval '5 minutes'),
    (u, t_mah, 'hush', 'Thank you! Maya will check the advance and confirm your booking shortly.', now() - interval '5 minutes'),
    (u, t_zara, 'hush', 'Advance received, thank you! Your classic full set is confirmed for 10:00 today. See you then 💕', now() - interval '61 minutes'),
    (u, t_zara, 'client', 'Thank you! See you at 10', now() - interval '1 hour'),
    (u, t_fat, 'client', 'Lash lift ka price kya hai?', now() - interval '121 minutes'),
    (u, t_fat, 'hush', 'A lash lift + tint is Rs 3,000 and takes about 1 hour. Want me to find you a time?', now() - interval '2 hours'),
    (u, t_sana, 'client', 'Do you do bottom lashes?', now() - interval '181 minutes'),
    (u, t_sana, 'hush', 'Yes, bottom lashes can be added to any full set.', now() - interval '3 hours'),
    (u, t_amna, 'client', 'Booked the lash lift, thanks!', now() - interval '1 day 1 minute'),
    (u, t_amna, 'hush', 'Your lash lift + tint is confirmed for Thu 11:00.', now() - interval '1 day');

  at := (d + time '10:00') at time zone p_tz;
  insert into bookings (owner_id, service_id, thread_id, client_name, starts_at, ends_at, status) values
    (u, s_cls, t_zara, 'Zara Ahmed', at, at + interval '120 minutes', 'confirmed');
  at := (d + time '12:30') at time zone p_tz;
  insert into bookings (owner_id, service_id, client_name, starts_at, ends_at, status) values
    (u, s_lift, 'Sara Hussain', at, at + interval '60 minutes', 'confirmed');
  at := (d + time '15:00') at time zone p_tz;
  insert into bookings (owner_id, service_id, thread_id, client_name, starts_at, ends_at, status) values
    (u, s_ref, t_mah, 'Mahnoor Ali', at, at + interval '60 minutes', 'checking') returning id into b_mah;
  at := (d + time '17:00') at time zone p_tz;
  insert into bookings (owner_id, service_id, thread_id, client_name, starts_at, ends_at, status, expires_at) values
    (u, s_vol, t_hira, 'Hira Khan', at, at + interval '150 minutes', 'held', now() + interval '2 hours');

  insert into approvals (owner_id, thread_id, reason, draft) values
    (u, t_hira, 'Discounts are outside your rules',
     'I keep prices the same for everyone, but a refill within 3 weeks is Rs 2,500. Shall I hold Sat 11:00 for your volume set?');
  insert into approvals (owner_id, thread_id, booking_id, kind, reason, draft) values
    (u, t_mah, b_mah, 'payment', 'Advance to check',
     'Advance received, thank you! Your refill is confirmed for 15:00 today. See you then 💕');
end $$;

-- Demo data only: wipe the old nail-studio sandboxes so each visitor is re-seeded as the lash studio.
delete from owners;
