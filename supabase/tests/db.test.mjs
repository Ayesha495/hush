// Database tests: runs every migration in an in-memory Postgres (PGlite) and checks RLS, slots and booking rules.
// Run: npm test (from the repo root)
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { btree_gist } from '@electric-sql/pglite/contrib/btree_gist';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'migrations');
const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const TZ = 'Asia/Karachi';
let db;

// Run a query as a signed-in owner (role authenticated, auth.uid() = uid), like PostgREST does.
async function as(uid, sql, params) {
  await db.exec(`reset role; select set_config('test.uid', '${uid ?? ''}', false); set role ${uid ? 'authenticated' : 'anon'};`);
  try { return await db.query(sql, params); } finally { await db.exec('reset role'); }
}
const rows = async (uid, sql, params) => (await as(uid, sql, params)).rows;

before(async () => {
  db = new PGlite({ extensions: { btree_gist } });
  // Minimal stand-ins for what Supabase provides.
  await db.exec(`
    create schema auth; create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    create role anon; create role authenticated; create role service_role;
    grant usage on schema auth to anon, authenticated; grant execute on function auth.uid() to anon, authenticated;
    insert into auth.users values ('${A}'), ('${B}');`);
  for (const f of fs.readdirSync(dir).sort()) await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
  await rows(A, `select setup_demo('${TZ}')`);
  await rows(B, `select setup_demo('${TZ}')`);
});

test('setup_demo seeds one lash studio per owner and is safe to call twice', async () => {
  await rows(A, `select setup_demo('${TZ}')`);
  const [o] = await rows(A, 'select studio, pay_method, (select count(*)::int from services) n from owners');
  assert.equal(o.studio, 'Maya Lash Studio');
  assert.equal(o.pay_method, 'JazzCash');
  assert.equal(o.n, 5);
});

test('setup_demo refuses callers who are not signed in', async () => {
  await assert.rejects(() => as(null, `select setup_demo('${TZ}')`), /not signed in|permission denied/);
});

test('RLS: an owner only ever sees her own rows', async () => {
  for (const t of ['owners', 'services', 'threads', 'messages', 'bookings', 'approvals']) {
    const mine = await rows(A, `select count(*)::int n from ${t} where ${t === 'owners' ? 'id' : 'owner_id'} <> $1`, [A]);
    assert.equal(mine[0].n, 0, `${t} leaks other owners' rows`);
    const total = await rows(A, `select count(*)::int n from ${t}`);
    assert.ok(total[0].n > 0, `${t} should have A's own rows`);
  }
});

test('RLS: an owner cannot change, delete or plant rows in another studio', async () => {
  await rows(A, `update services set price_cents = 1 where owner_id = $1`, [B]);
  await rows(A, `delete from bookings where owner_id = $1`, [B]);
  const [svc] = await rows(B, `select min(price_cents)::int p, (select count(*)::int from bookings) b from services`);
  assert.equal(svc.p, 250000);
  assert.equal(svc.b, 4);
  const [bSvc] = await rows(B, 'select id from services limit 1');
  await assert.rejects(() => as(A, `insert into services (owner_id, name, minutes, price_cents, deposit_cents) values ($1, 'x', 60, 1, 0)`, [B]), /row-level security/);
  // Her own owner_id, but pointing at B's service, thread or booking.
  const [bT] = await rows(B, 'select id from threads limit 1');
  const [bB] = await rows(B, 'select id from bookings limit 1');
  const [aT] = await rows(A, 'select id from threads limit 1');
  for (const [sql, params] of [
    [`insert into bookings (owner_id, service_id, client_name, starts_at, ends_at) values ($1, $2, 'x', now() + interval '9 days', now() + interval '9 days 1 hour')`, [A, bSvc.id]],
    [`insert into messages (owner_id, thread_id, role, body) values ($1, $2, 'hush', 'x')`, [A, bT.id]],
    [`insert into approvals (owner_id, thread_id, reason, draft) values ($1, $2, 'x', 'x')`, [A, bT.id]],
    [`insert into approvals (owner_id, thread_id, booking_id, reason, draft) values ($1, $2, $3, 'x', 'x')`, [A, aT.id, bB.id]],
  ]) await assert.rejects(() => as(A, sql, params), /row-level security/, sql);
});

test('anonymous clients cannot read any table directly', async () => {
  for (const t of ['owners', 'services', 'bookings', 'messages']) {
    await assert.rejects(() => as(null, `select * from ${t}`), /permission denied/, t);
  }
});

test('public_studio shows only the studio name and services, never pay details or client data', async () => {
  const [{ slug }] = await rows(A, 'select slug from owners');
  const [{ j }] = await rows(null, 'select public_studio($1) j', [slug]);
  assert.deepEqual(Object.keys(j).sort(), ['id', 'services', 'studio', 'tagline', 'tz']);
  assert.equal(j.services.length, 5);
});

test('open_slots hides confirmed, checking and live held bookings, and frees expired holds', async () => {
  await rows(A, `update owners set open_days = '{1,2,3,4,5,6,7}'`);
  const [{ id: svc }] = await rows(A, `select id from services where name = 'Lash lift + tint'`);
  const [{ d }] = await rows(A, `select ((now() at time zone '${TZ}')::date + 3)::text d`);
  const slots = async () => (await rows(A, 'select s from open_slots($1, $2, $3::date) s', [A, svc, d])).map((r) => r.s.toISOString());
  const all = await slots();
  assert.equal(all.length, 15); // 10:00 to 17:00 every 30 min for a 1-hour service

  for (const [status, expires] of [['confirmed', null], ['checking', null], ['held', "now() + interval '30 minutes'"]]) {
    const start = all[0];
    const [b] = await rows(A, `insert into bookings (owner_id, service_id, client_name, starts_at, ends_at, status, expires_at)
      values ($1, $2, 't', $3, $3::timestamptz + interval '1 hour', $4, ${expires ?? 'null'}) returning id`, [A, svc, start, status]);
    assert.ok(!(await slots()).includes(start), `${status} booking should block its slot`);
    await rows(A, 'delete from bookings where id = $1', [b.id]);
  }
  await rows(A, `insert into bookings (owner_id, service_id, client_name, starts_at, ends_at, status, expires_at)
    values ($1, $2, 't', $3, $3::timestamptz + interval '1 hour', 'held', now() - interval '1 minute')`, [A, svc, all[0]]);
  assert.ok((await slots()).includes(all[0]), 'an expired hold should free the slot');
});

test('the database blocks double booking even when two holds race', async () => {
  const [{ id: svc }] = await rows(A, `select id from services limit 1`);
  const ins = () => as(A, `insert into bookings (owner_id, service_id, client_name, starts_at, ends_at, status)
    values ($1, $2, 'race', now() + interval '20 days', now() + interval '20 days 2 hours', 'confirmed')`, [A, svc]);
  await ins();
  await assert.rejects(ins, /no_overlap/);
});

test('an advance can never be more than the price', async () => {
  await assert.rejects(() => as(A, `insert into services (owner_id, name, minutes, price_cents, deposit_cents) values ($1, 'bad', 60, 1000, 2000)`, [A]), /check constraint/);
});

test('Instagram tokens are invisible to the apps, and one client maps to one thread', async () => {
  await db.query(`insert into ig_links (owner_id, ig_user_id, token, expires_at) values ($1, 'igA', 'secret-token', now() + interval '60 days')`, [A]);
  await assert.rejects(() => as(A, 'select token from ig_links'), /permission denied/);
  await assert.rejects(() => as(A, `insert into ig_links values ('${A}', 'x', 'y', now())`), /permission denied/);
  await assert.rejects(() => as(null, 'select token from ig_links'), /permission denied/);
  await rows(A, `insert into threads (owner_id, client_name, ig_sender) values ($1, 'IG one', 'c-9')`, [A]);
  await assert.rejects(() => as(A, `insert into threads (owner_id, client_name, ig_sender) values ($1, 'IG dup', 'c-9')`, [A]), /duplicate key/);
});
