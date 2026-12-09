-- Rows an owner writes may only point at her own services, threads and bookings.
-- Found by supabase/tests/db.test.mjs: RLS checked owner_id but not the ids a row references.
-- The subqueries run under RLS, so they only see the caller's own rows.
drop policy own on bookings;
create policy own on bookings for all using (owner_id = auth.uid()) with check (
  owner_id = auth.uid()
  and service_id in (select id from services)
  and (thread_id is null or thread_id in (select id from threads)));

drop policy own on messages;
create policy own on messages for all using (owner_id = auth.uid()) with check (
  owner_id = auth.uid() and thread_id in (select id from threads));

drop policy own on approvals;
create policy own on approvals for all using (owner_id = auth.uid()) with check (
  owner_id = auth.uid()
  and thread_id in (select id from threads)
  and (booking_id is null or booking_id in (select id from bookings)));
