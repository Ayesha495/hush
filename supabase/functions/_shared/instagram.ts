// Pure helpers for the Instagram webhook and login, kept here so they can be tested without Meta.
const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
async function hmac(secret: string, data: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
}
// Constant-time compare so the signature can't be guessed byte by byte.
const same = (a: string, b: string) => a.length === b.length && [...a].reduce((d, c, i) => d | (c.charCodeAt(0) ^ b.charCodeAt(i)), 0) === 0;

// Meta signs every webhook body with the app secret (X-Hub-Signature-256: sha256=<hex>).
export async function verifySignature(secret: string, raw: string, header: string | null) {
  if (!secret || !header?.startsWith('sha256=')) return false;
  return same(header.slice(7), await hmac(secret, raw));
}

export type InEvent = { account: string; sender: string; text: string; mid: string };

// Client DMs only: skips echoes of our own sends, reactions, reads and anything without text or a photo.
// A photo becomes "[photo]", which counts as a payment screenshot when a hold is live.
// deno-lint-ignore no-explicit-any
export function parseEvents(p: any): InEvent[] {
  if (p?.object !== 'instagram' || !Array.isArray(p.entry)) return [];
  // deno-lint-ignore no-explicit-any
  return p.entry.flatMap((e: any) => (Array.isArray(e?.messaging) ? e.messaging : []).flatMap((m: any) => {
    const msg = m?.message, sender = m?.sender?.id;
    if (!msg || msg.is_echo || typeof sender !== 'string' || sender === String(e.id)) return [];
    const photo = Array.isArray(msg.attachments) && msg.attachments.some((a: { type?: string }) => a?.type === 'image');
    const text = typeof msg.text === 'string' && msg.text.trim() ? msg.text.trim().slice(0, 1000) : photo ? '[photo]' : '';
    return text ? [{ account: String(e.id), sender, text, mid: String(msg.mid ?? '') }] : [];
  }));
}

// OAuth state: which studio started "Connect Instagram", signed and short-lived so a callback can't attach an account to someone else.
export async function signState(secret: string, owner: string, ret: 'web' | 'app', now = Date.now()) {
  const body = `${owner}.${ret}.${now}`;
  return `${body}.${await hmac(secret, `state:${body}`)}`;
}
export async function readState(secret: string, state: string, now = Date.now()) {
  const p = state.split('.');
  if (!secret || p.length !== 4) return null;
  const [owner, ret, ts, sig] = p;
  if (!same(sig, await hmac(secret, `state:${owner}.${ret}.${ts}`))) return null;
  if (!(now - Number(ts) < 15 * 60000) || (ret !== 'web' && ret !== 'app')) return null;
  return { owner, ret: ret as 'web' | 'app' };
}
