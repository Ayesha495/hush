// Public endpoint for the booking page: list slots, hold a slot, show the advance, tell the owner it was sent.
// No JWT: clients have no account. Everything is validated here and scoped by the studio slug.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, json, createHold, markSent, bookingStatus } from '../_shared/pay.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const uuid = /^[0-9a-f-]{36}$/i;
const ok = (v: unknown, re: RegExp, max = 200) => typeof v === 'string' && v.length <= max && re.test(v);
// shortcut: in-memory, per function instance; stops one browser holding every slot. Move to a table with real traffic.
const lastWrite = new Map<string, number>();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'method' }, 405);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'book' || b.action === 'sent') {
    const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
    if (Date.now() - (lastWrite.get(ip) ?? 0) < 5000) return json({ error: 'slow down' }, 429);
    lastWrite.set(ip, Date.now());
  }
  try {
    if (b.action === 'status' || b.action === 'sent') {
      if (!ok(b.booking_id, uuid)) return json({ error: 'bad input' }, 400);
      if (b.action === 'sent') await markSent(db, b.booking_id);
      return json(await bookingStatus(db, b.booking_id));
    }
    if (!ok(b.slug, /^[a-z0-9-]{3,40}$/)) return json({ error: 'bad input' }, 400);
    const { data: owner } = await db.from('owners').select('id, name, tz, hold_minutes, pay_method, pay_account, pay_name').eq('slug', b.slug).maybeSingle();
    if (!owner) return json({ error: 'not found' }, 404);

    if (b.action === 'slots') {
      if (!ok(b.service_id, uuid) || !ok(b.day, /^\d{4}-\d{2}-\d{2}$/)) return json({ error: 'bad input' }, 400);
      const { data } = await db.rpc('open_slots', { p_owner: owner.id, p_service: b.service_id, p_day: b.day });
      return json({ slots: data ?? [] });
    }
    if (b.action === 'book') {
      if (!ok(b.service_id, uuid) || !ok(b.start, /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/) || !ok(b.name, /^[^<>]{1,80}$/)) return json({ error: 'bad input' }, 400);
      return json(await createHold(db, owner, b.service_id, b.start, { name: b.name.trim() }));
    }
    return json({ error: 'unknown action' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
