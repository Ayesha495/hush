// One client message in, one reply out. The simulator (agent function) and real Instagram DMs (instagram function) both call this.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { runAgent, claudeBrain, scriptedBrain, PAID_RE, type Tools } from './agent.ts';
import { createHold, markSent, dayIn, label } from './pay.ts';

const DAY = 86400000;
// deno-lint-ignore no-explicit-any
type Row = Record<string, any>;
export type Handled = { reply: string | null; status: string; tools: string[]; brain?: string };

export async function handleMessage(db: SupabaseClient, owner: Row, thread: Row, text: string, extra: { ig_mid?: string | null } = {}): Promise<Handled> {
  const KEY = Deno.env.get('ANTHROPIC_API_KEY');
  const { data: past } = await db.from('messages').select('role, body, meta').eq('thread_id', thread.id).order('created_at').limit(30);
  // A duplicate Instagram message id fails the unique index: Meta retried, we already answered.
  const { error } = await db.from('messages').insert({ owner_id: owner.id, thread_id: thread.id, role: 'client', body: text, ...extra });
  if (error) return { reply: null, status: thread.status, tools: ['duplicate'] };
  await db.from('threads').update({ last_client_msg_at: new Date().toISOString() }).eq('id', thread.id);

  if (thread.status === 'human_only') return { reply: null, status: thread.status, tools: [] };

  // "Bhej diya!" (or a screenshot) on a live hold: the owner checks her account. Decided in code, never by the model.
  if (PAID_RE.test(text)) {
    const { data: hold } = await db.from('bookings').select('id').eq('owner_id', owner.id).eq('thread_id', thread.id).eq('status', 'held')
      .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
    if (hold) {
      const r = await markSent(db, hold.id);
      if (r.ok) return { reply: r.reply, status: 'needs_owner', tools: ['advance_sent'] };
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

  // The client just wrote, so Instagram's 24-hour reply window is open; owner replies later are checked when sent.
  if (r.reply) {
    const offered = r.offer && r.offer !== lastOffer ? r.offer : null;
    await db.from('messages').insert({ owner_id: owner.id, thread_id: thread.id, role: 'hush', body: r.reply, meta: offered });
  }
  if (r.status !== 'auto') await db.from('threads').update({ status: r.status }).eq('id', thread.id);
  return { reply: r.reply, status: r.status, tools: r.calls, brain: KEY ? 'claude' : 'scripted' };
}
