// The DM agent. In demo mode the owner app's simulator posts here; the Instagram webhook would call the same runAgent.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { runAgent, claudeBrain, scriptedBrain, PAID_RE, type Tools } from '../_shared/agent.ts';
import { cors, json, createHold, markSent, dayIn, label } from '../_shared/pay.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const KEY = Deno.env.get('ANTHROPIC_API_KEY');
const DAY = 86400000;
const lastCall = new Map<string, number>();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const jwt = req.headers.get('authorization')?.replace('Bearer ', '') ?? '';
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user) return json({ error: 'auth' }, 401);
  // shortcut: in-memory rate limit per owner (per function instance); move to a table for real Instagram traffic.
  if (Date.now() - (lastCall.get(user.id) ?? 0) < 1500) return json({ error: 'slow down' }, 429);
  lastCall.set(user.id, Date.now());

  const b = await req.json().catch(() => ({}));
  const text = typeof b.text === 'string' ? b.text.trim().slice(0, 1000) : '';
  if (!text) return json({ error: 'bad input' }, 400);
  const { data: owner } = await db.from('owners').select('*').eq('id', user.id).single();
  if (!owner) return json({ error: 'no studio' }, 404);

  let thread = null;
  if (typeof b.thread_id === 'string') {
    thread = (await db.from('threads').select('*').eq('id', b.thread_id).eq('owner_id', owner.id).maybeSingle()).data;
    if (!thread) return json({ error: 'not found' }, 404);
  } else {
    const name = typeof b.client_name === 'string' && b.client_name.trim() ? b.client_name.trim().slice(0, 60) : 'Test client';
    thread = (await db.from('threads').insert({ owner_id: owner.id, client_name: name, client_handle: '@simulator' }).select().single()).data;
  }
  const withinWindow = Date.now() - Date.parse(thread.last_client_msg_at) < DAY;
  const { data: past } = await db.from('messages').select('role, body, meta').eq('thread_id', thread.id).order('created_at').limit(30);
  await db.from('messages').insert({ owner_id: owner.id, thread_id: thread.id, role: 'client', body: text });
  await db.from('threads').update({ last_client_msg_at: new Date().toISOString() }).eq('id', thread.id);

  if (thread.status === 'human_only') return json({ thread_id: thread.id, reply: null, status: thread.status });

  // "Bhej diya!" on a live hold: the owner checks her account. Decided in code, never by the model.
  if (PAID_RE.test(text)) {
    const { data: hold } = await db.from('bookings').select('id').eq('owner_id', owner.id).eq('thread_id', thread.id).eq('status', 'held')
      .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (hold) {
      const r = await markSent(db, hold.id);
      if (r.ok) return json({ thread_id: thread.id, reply: r.reply, status: 'needs_owner', tools: ['advance_sent'] });
    }
  }

  const tools: Tools = {
    async list_services() {
      return (await db.from('services').select('id, name, minutes, price_cents, deposit_cents').eq('owner_id', owner.id).order('price_cents')).data ?? [];
    },
    async find_open_slots(service_id, from_date, days) {
      const out: string[] = [];
      for (let i = 0; i < days && out.length < 6; i++) {
        const day = new Date(Date.parse(from_date) + i * DAY).toISOString().slice(0, 10);
        const { data } = await db.rpc('open_slots', { p_owner: owner.id, p_service: service_id, p_day: day });
        // Spread the offer across the day instead of three back-to-back half hours.
        out.push(...((data as string[]) ?? []).filter((_, k) => k % 3 === 0).slice(0, 2));
      }
      return out.map((s) => new Date(s).toISOString());
    },
    hold_slot: (service_id, start) => createHold(db, owner, service_id, start, { name: thread.client_name, thread_id: thread.id }),
    async escalate(reason, draft_reply) {
      await db.from('approvals').insert({ owner_id: owner.id, thread_id: thread.id, reason, draft: draft_reply || '(no draft: reply yourself)' });
      return { ok: true };
    },
  };

  const lastOffer = [...(past ?? [])].reverse().find((m) => m.meta)?.meta ?? null;
  const today = dayIn(new Date().toISOString(), owner.tz);
  const brain = KEY ? claudeBrain(KEY) : scriptedBrain((iso) => label(iso, owner.tz));
  const r = await runAgent({
    owner: { name: owner.name, voice: owner.voice, autopilot: owner.autopilot, today: `${today} (${label(new Date().toISOString(), owner.tz).split(' ')[0]})` },
    history: (past ?? []).map((m) => ({ role: m.role, body: m.body })),
    offer: lastOffer,
    text,
  }, brain, tools).catch(async (e) => {
    console.error(e);
    await tools.escalate('Hush hit an error', '');
    return { reply: null, status: 'needs_owner' as const, offer: lastOffer, calls: ['escalate'] };
  });

  // Instagram only allows replies inside 24h of the client's last message; after that it is a manual card.
  const reply = r.reply && withinWindow ? r.reply : null;
  if (r.reply && !withinWindow) await tools.escalate('24-hour reply window closed', r.reply);
  if (reply) {
    const offered = r.offer && r.offer !== lastOffer ? r.offer : null;
    await db.from('messages').insert({ owner_id: owner.id, thread_id: thread.id, role: 'hush', body: reply, meta: offered });
  }
  if (r.status !== 'auto') await db.from('threads').update({ status: r.status }).eq('id', thread.id);
  return json({ thread_id: thread.id, reply, status: r.status, tools: r.calls, brain: KEY ? 'claude' : 'scripted' });
});
