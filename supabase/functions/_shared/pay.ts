// Holds and advances. Runs only inside Edge Functions with the service-role client; nothing here reaches the apps.
// No payment API: the client sends the advance by JazzCash, Easypaisa or bank, and the owner confirms it in the app.
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { rs } from './agent.ts';

export const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });

export const dayIn = (iso: string, tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(iso));
export const label = (iso: string, tz: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso)).replace(',', '');

type Owner = { id: string; name: string; tz: string; hold_minutes: number; pay_method: string; pay_account: string; pay_name: string };
export const sendTo = (o: Owner) => `${o.pay_method} ${o.pay_account} (${o.pay_name})`;

// Holds a slot only if open_slots() still lists it. Booking-page clients get a thread too, so the owner sees every booking in her Inbox.
export async function createHold(db: SupabaseClient, owner: Owner, serviceId: string, start: string,
  client: { name: string; thread_id?: string | null }) {
  const { data: svc } = await db.from('services').select('*').eq('id', serviceId).eq('owner_id', owner.id).maybeSingle();
  if (!svc) return { ok: false, error: 'unknown service' };
  const { data: open } = await db.rpc('open_slots', { p_owner: owner.id, p_service: serviceId, p_day: dayIn(start, owner.tz) });
  const startMs = Date.parse(start);
  if (!(open as string[] ?? []).some((s) => Date.parse(s) === startMs)) return { ok: false, error: 'slot not open' };

  await db.from('bookings').update({ status: 'cancelled' }).eq('owner_id', owner.id).eq('status', 'held').lt('expires_at', new Date().toISOString());
  let threadId = client.thread_id ?? null;
  if (!threadId) {
    const { data: t } = await db.from('threads').insert({ owner_id: owner.id, client_name: client.name, client_handle: 'Booking page' }).select('id').single();
    threadId = t!.id;
    await db.from('messages').insert({ owner_id: owner.id, thread_id: threadId, role: 'client', body: `Booked ${svc.name.toLowerCase()} for ${label(start, owner.tz)} on your booking page.` });
  }
  const { data: b, error } = await db.from('bookings').insert({
    owner_id: owner.id, service_id: svc.id, thread_id: threadId, client_name: client.name,
    starts_at: new Date(startMs).toISOString(), ends_at: new Date(startMs + svc.minutes * 60000).toISOString(),
    status: 'held', expires_at: new Date(Date.now() + owner.hold_minutes * 60000).toISOString(),
  }).select('id').single();
  if (error) return { ok: false, error: 'slot not open' }; // the no_overlap constraint lost a race
  return { ok: true, booking_id: b.id, advance: rs(svc.deposit_cents), send_to: sendTo(owner), hold_minutes: owner.hold_minutes };
}

// The client says she sent the advance: keep the slot blocked and ask the owner to check her account.
// Idempotent: only a live hold moves to 'checking', so a second call changes nothing.
export async function markSent(db: SupabaseClient, bookingId: string) {
  const { data: b } = await db.from('bookings').update({ status: 'checking', expires_at: null })
    .eq('id', bookingId).eq('status', 'held').gt('expires_at', new Date().toISOString())
    .select('*, services(name, deposit_cents), owners(name, tz, pay_method)').maybeSingle();
  if (!b) return { ok: false, reply: null };
  await db.from('approvals').insert({
    owner_id: b.owner_id, thread_id: b.thread_id, booking_id: b.id, kind: 'payment', reason: 'Advance to check',
    draft: `Advance received, thank you! Your ${b.services.name.toLowerCase()} is confirmed for ${label(b.starts_at, b.owners.tz)}. See you then 💕`,
  });
  await db.from('threads').update({ status: 'needs_owner' }).eq('id', b.thread_id);
  const reply = `Thank you! ${b.owners.name} will check the advance and confirm your booking shortly.`;
  await db.from('messages').insert({ owner_id: b.owner_id, thread_id: b.thread_id, role: 'hush', body: reply });
  return { ok: true, reply };
}

// What the client's advance page shows. The booking id is an unguessable uuid; the account details are the ones clients are sent anyway.
export async function bookingStatus(db: SupabaseClient, bookingId: string) {
  const { data: b } = await db.from('bookings')
    .select('status, starts_at, expires_at, services(name, deposit_cents), owners(name, studio, tz, pay_method, pay_account, pay_name)')
    .eq('id', bookingId).maybeSingle();
  if (!b) return { ok: false };
  const expired = b.status === 'held' && Date.parse(b.expires_at!) < Date.now();
  return { ok: true, booking: { ...b, status: expired ? 'cancelled' : b.status, advance: rs((b.services as unknown as { deposit_cents: number }).deposit_cents) } };
}
