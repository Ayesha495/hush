'use client';
import { useCallback, useEffect, useState } from 'react';
import { checkout, fmt } from './api';

type B = {
  status: 'held' | 'checking' | 'confirmed' | 'cancelled'; starts_at: string; advance: string;
  services: { name: string }; owners: { name: string; studio: string; tz: string; pay_method: string; pay_account: string; pay_name: string };
};

// The client's page after holding a slot: where to send the advance, then the owner's decision.
// The page never marks anything paid itself; only the owner's Confirm in her app does.
export default function Advance({ id }: { id: string }) {
  const [b, setB] = useState<B | null>(null);
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const load = useCallback((action: 'status' | 'sent') => checkout({ action, booking_id: id })
    .then((r) => (r.ok ? setB(r.booking) : r.error !== 'slow down' && setGone(true))).catch(() => undefined), [id]);
  useEffect(() => { load('status'); const t = setInterval(() => load('status'), 10000); return () => clearInterval(t); }, [load]);

  if (gone) return <main className="page"><h1 className="serif" style={{ fontSize: 32 }}>Booking not found</h1></main>;
  if (!b) return <main className="page"><p className="soft">Loading…</p></main>;
  const o = b.owners, first = o.name.split(' ')[0];
  const time = fmt(b.starts_at, o.tz, { hour: '2-digit', minute: '2-digit', hour12: false });
  const day = fmt(b.starts_at, o.tz, { weekday: 'long', day: 'numeric', month: 'long' });
  const head = { held: 'Held for you', checking: `${first} is checking your advance`, confirmed: "You're booked", cancelled: 'This hold has ended' }[b.status];

  return (
    <main className="page">
      <div className="hero" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4, padding: 22, background: b.status === 'confirmed' ? 'var(--leaf)' : undefined }}>
        <p style={{ fontSize: 13, fontWeight: 600, opacity: 0.85 }}>{head}</p>
        <h1 className="serif" style={{ fontSize: 56, letterSpacing: '-.02em', lineHeight: 1 }}>{time}</h1>
        <p style={{ fontSize: 16, fontWeight: 600 }}>{day} · {b.services.name}</p>
      </div>

      {b.status === 'held' && (<>
        <div className="summary">
          <p style={{ fontSize: 15, fontWeight: 700 }}>Send the {b.advance} advance to</p>
          <p className="serif" style={{ fontSize: 24 }}>{o.pay_method} {o.pay_account}</p>
          <p style={{ fontSize: 15 }}>{o.pay_name}</p>
          <p className="soft" style={{ fontSize: 12 }}>The slot is held for 30 minutes. The rest is paid at your appointment.</p>
        </div>
        <button className="pay" disabled={busy} onClick={() => { setBusy(true); load('sent').finally(() => setBusy(false)); }}>
          {busy ? 'Telling ' + first + '…' : "I've sent it"}
        </button>
        <p className="soft" style={{ fontSize: 12, textAlign: 'center' }}>Then share the screenshot with {o.studio} on Instagram.</p>
      </>)}
      {b.status === 'checking' && <div className="card"><p style={{ fontSize: 15 }}>{first} will confirm as soon as she sees the {b.advance} on {o.pay_method}. This page updates by itself.</p></div>}
      {b.status === 'confirmed' && <div className="card"><p style={{ fontSize: 15 }}>Advance received. See you at {o.studio}! You can close this page.</p></div>}
      {b.status === 'cancelled' && <div className="card"><p style={{ fontSize: 15 }}>The slot was released. Go back to the booking page to pick another time.</p></div>}
    </main>
  );
}
