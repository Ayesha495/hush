// The simulator's way in: the owner app posts a pretend client DM. Real Instagram DMs go through the instagram function; both use handleMessage.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, json } from '../_shared/pay.ts';
import { handleMessage } from '../_shared/handle.ts';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
const lastCall = new Map<string, number>();

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const jwt = req.headers.get('authorization')?.replace('Bearer ', '') ?? '';
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user) return json({ error: 'auth' }, 401);
  // shortcut: in-memory rate limit per owner (per function instance); move to a table if the simulator is abused.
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
  return json({ thread_id: thread.id, ...(await handleMessage(db, owner, thread, text)) });
});
