// Real Instagram DMs (Instagram API with Instagram Login).
// GET  ?hub.mode=subscribe  Meta's webhook check
// GET  ?code&state          OAuth callback after "Connect Instagram"
// POST (signed by Meta)     new DMs -> handleMessage -> reply sent back on Instagram
// POST (owner JWT)          { action: 'connect' | 'disconnect' | 'send' }
import { createClient } from 'npm:@supabase/supabase-js@2';
import { cors, json } from '../_shared/pay.ts';
import { handleMessage } from '../_shared/handle.ts';
import { parseEvents, readState, signState, verifySignature, type InEvent } from '../_shared/instagram.ts';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void };
const env = (k: string) => Deno.env.get(k) ?? '';
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
const APP_ID = env('IG_APP_ID'), SECRET = env('IG_APP_SECRET'), VERIFY = env('IG_VERIFY_TOKEN');
const SELF = `${env('SUPABASE_URL')}/functions/v1/instagram`;
const OWNER_WEB = env('OWNER_URL') || 'https://hush-owner.vercel.app';
const G = 'https://graph.instagram.com/v23.0';
const DAY = 86400000;

// deno-lint-ignore no-explicit-any
async function ig(path: string, token: string, body?: unknown): Promise<any> {
  const r = await fetch(`${G}${path}${path.includes('?') ? '&' : '?'}access_token=${encodeURIComponent(token)}`,
    body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b?.error?.message ?? `Instagram ${r.status}`);
  return b;
}
const sendText = (token: string, to: string, text: string) => ig('/me/messages', token, { recipient: { id: to }, message: { text } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  if (req.method === 'GET') {
    if (url.searchParams.get('hub.mode') === 'subscribe') {
      return VERIFY && url.searchParams.get('hub.verify_token') === VERIFY
        ? new Response(url.searchParams.get('hub.challenge') ?? '') : new Response('forbidden', { status: 403 });
    }
    if (url.searchParams.has('state')) return callback(url);
    return new Response('not found', { status: 404 });
  }
  if (req.method !== 'POST') return new Response('method', { status: 405 });
  if (req.headers.has('x-hub-signature-256')) return webhook(req);
  return ownerAction(req);
});

async function webhook(req: Request) {
  const raw = await req.text();
  if (!(await verifySignature(SECRET, raw, req.headers.get('x-hub-signature-256')))) return new Response('bad signature', { status: 401 });
  let events: InEvent[] = [];
  try { events = parseEvents(JSON.parse(raw)); } catch { return new Response('bad body', { status: 400 }); }
  // Answer Meta at once; replying can take a few seconds with Claude. In order, so one client's messages don't race.
  EdgeRuntime.waitUntil((async () => { for (const e of events) await onDM(e).catch(console.error); })());
  return new Response('ok');
}

async function onDM(e: InEvent) {
  const { data: link } = await db.from('ig_links').select('*').eq('ig_user_id', e.account).maybeSingle();
  if (!link) return;
  let token = link.token as string;
  // Long-lived tokens last 60 days; refresh in the last week so an active studio never drops off.
  if (Date.parse(link.expires_at) - Date.now() < 7 * DAY) {
    const r = await fetch(`https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`).then((x) => x.json()).catch(() => ({}));
    if (r.access_token) {
      token = r.access_token;
      await db.from('ig_links').update({ token, expires_at: new Date(Date.now() + r.expires_in * 1000).toISOString(), updated_at: new Date().toISOString() }).eq('owner_id', link.owner_id);
    }
  }
  const { data: owner } = await db.from('owners').select('*').eq('id', link.owner_id).single();
  if (!owner) return;
  const find = () => db.from('threads').select('*').eq('owner_id', owner.id).eq('ig_sender', e.sender).maybeSingle();
  let thread = (await find()).data;
  if (!thread) {
    const who = await ig(`/${e.sender}?fields=name,username`, token).catch(() => ({}));
    const { data } = await db.from('threads').insert({
      owner_id: owner.id, ig_sender: e.sender,
      client_name: String(who.name || who.username || 'Instagram client').slice(0, 60),
      client_handle: who.username ? `@${who.username}` : null,
    }).select().single();
    thread = data ?? (await find()).data; // two first messages at once: the unique index keeps one thread
  }
  if (!thread) return;
  const r = await handleMessage(db, owner, thread, e.text, { ig_mid: e.mid || null });
  if (!r.reply) return;
  try {
    await sendText(token, e.sender, r.reply);
  } catch (err) {
    console.error(err);
    await db.from('approvals').insert({ owner_id: owner.id, thread_id: thread.id, reason: 'Instagram did not accept the reply', draft: r.reply });
    await db.from('threads').update({ status: 'needs_owner' }).eq('id', thread.id);
  }
}

async function callback(url: URL) {
  const st = await readState(SECRET, url.searchParams.get('state') ?? '');
  if (!st) return new Response('This link has expired. Start again from Hush.', { status: 400 });
  const back = (s: string) => Response.redirect(st.ret === 'app' ? `hush://rules?ig=${s}` : `${OWNER_WEB}/rules?ig=${s}`, 302);
  const code = url.searchParams.get('code');
  if (!code) return back('cancelled');
  try {
    const form = new URLSearchParams({ client_id: APP_ID, client_secret: SECRET, grant_type: 'authorization_code', redirect_uri: SELF, code });
    const s = await fetch('https://api.instagram.com/oauth/access_token', { method: 'POST', body: form }).then((r) => r.json());
    const short = s.access_token ?? s.data?.[0]?.access_token;
    if (!short) throw new Error('code exchange failed');
    const l = await fetch(`https://graph.instagram.com/access_token?grant_type=ig_exchange_token&client_secret=${encodeURIComponent(SECRET)}&access_token=${encodeURIComponent(short)}`).then((r) => r.json());
    if (!l.access_token) throw new Error('long-lived token failed');
    const me = await ig('/me?fields=user_id,username', l.access_token);
    await ig('/me/subscribed_apps?subscribed_fields=messages', l.access_token, {});
    // One Instagram account belongs to one studio: a new connect moves it.
    const { data: old } = await db.from('ig_links').delete().eq('ig_user_id', String(me.user_id)).select('owner_id');
    for (const o of old ?? []) await db.from('owners').update({ ig_username: null }).eq('id', o.owner_id);
    await db.from('ig_links').upsert({ owner_id: st.owner, ig_user_id: String(me.user_id), token: l.access_token,
      expires_at: new Date(Date.now() + (l.expires_in ?? 5184000) * 1000).toISOString(), updated_at: new Date().toISOString() });
    await db.from('owners').update({ ig_username: me.username }).eq('id', st.owner);
    return back('connected');
  } catch (e) {
    console.error(e);
    return back('failed');
  }
}

async function ownerAction(req: Request) {
  const jwt = req.headers.get('authorization')?.replace('Bearer ', '') ?? '';
  const { data: { user } } = await db.auth.getUser(jwt);
  if (!user) return json({ error: 'auth' }, 401);
  const b = await req.json().catch(() => ({}));

  if (b.action === 'connect') {
    if (!APP_ID || !SECRET) return json({ error: 'Instagram is not set up on the server yet.' }, 503);
    const q = new URLSearchParams({ client_id: APP_ID, redirect_uri: SELF, response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_manage_messages', state: await signState(SECRET, user.id, b.ret === 'app' ? 'app' : 'web') });
    return json({ url: `https://www.instagram.com/oauth/authorize?${q}` });
  }
  if (b.action === 'disconnect') {
    await db.from('ig_links').delete().eq('owner_id', user.id);
    await db.from('owners').update({ ig_username: null }).eq('id', user.id);
    return json({ ok: true });
  }
  if (b.action === 'send') {
    const text = typeof b.text === 'string' ? b.text.trim().slice(0, 1000) : '';
    const { data: t } = await db.from('threads').select('ig_sender, last_client_msg_at').eq('id', String(b.thread_id)).eq('owner_id', user.id).maybeSingle();
    if (!t?.ig_sender || !text) return json({ error: 'bad input' }, 400);
    if (Date.now() - Date.parse(t.last_client_msg_at) > DAY) return json({ error: 'Instagram only allows replies within 24 hours of their last message. Reply from the Instagram app.' }, 409);
    const { data: link } = await db.from('ig_links').select('token').eq('owner_id', user.id).maybeSingle();
    if (!link) return json({ error: 'Instagram is not connected.' }, 409);
    try { await sendText(link.token, t.ig_sender, text); return json({ ok: true }); }
    catch (e) { return json({ error: `Instagram: ${(e as Error).message}` }, 502); }
  }
  return json({ error: 'unknown action' }, 400);
}
