// Only public values here. The anon key is safe to ship: RLS and the checkout function guard everything.
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'content-type': 'application/json' };

export type Service = { id: string; name: string; minutes: number; price_cents: number; deposit_cents: number };
export type Studio = { id: string; studio: string; tagline: string; tz: string; services: Service[] };

export async function getStudio(slug: string): Promise<Studio | null> {
  const r = await fetch(`${URL}/rest/v1/rpc/public_studio`, { method: 'POST', headers, body: JSON.stringify({ p_slug: slug }), cache: 'no-store' });
  return r.ok ? r.json() : null;
}
export async function checkout(body: Record<string, unknown>) {
  const r = await fetch(`${URL}/functions/v1/checkout`, { method: 'POST', headers, body: JSON.stringify(body) });
  return r.json();
}
// Amounts are stored in paisa, shown as whole rupees: 450000 -> Rs 4,500.
export const money = (c: number) => `Rs ${Math.round(c / 100).toLocaleString('en-US')}`;
export const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, ...o }).format(new Date(iso));
