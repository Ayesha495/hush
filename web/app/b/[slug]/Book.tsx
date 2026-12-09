'use client';
import { useEffect, useState } from 'react';
import { checkout, fmt, money, type Studio } from '@/lib/api';

const DAYS = 5;
const hours = (m: number) => `${+(m / 60).toFixed(2)} ${m === 60 ? 'hour' : 'hours'}`;

export default function Book({ slug, studio }: { slug: string; studio: Studio }) {
  const tz = studio.tz;
  const [svc, setSvc] = useState(studio.services[0]);
  const [picking, setPicking] = useState(false);
  const [days, setDays] = useState<{ day: string; slots: string[] }[]>([]);
  const [day, setDay] = useState(0);
  const [slot, setSlot] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    const list = Array.from({ length: DAYS }, (_, i) => new Intl.DateTimeFormat('en-CA', { timeZone: tz }).format(new Date(Date.now() + i * 864e5)));
    setDays([]); setSlot(null);
    Promise.all(list.map((d) => checkout({ action: 'slots', slug, service_id: svc.id, day: d }).then((r) => ({ day: d, slots: (r.slots ?? []) as string[] }))))
      .then((all) => { setDays(all); setDay(Math.max(0, all.findIndex((x) => x.slots.length))); });
  }, [svc, slug, tz]);

  async function pay() {
    if (!slot) return;
    if (!name.trim()) { setErr('Add your name so the studio knows who is coming.'); return; }
    setBusy(true); setErr('');
    const r = await checkout({ action: 'book', slug, service_id: svc.id, start: slot, name: name.trim() }).catch(() => ({}));
    if (r.ok && r.booking_id) { window.location.href = `/pay/${r.booking_id}`; return; }
    setBusy(false);
    setErr(r.error === 'slot not open' ? 'That time just went. Pick another one.' : r.error === 'slow down' ? 'One moment, then try again.' : 'Something went wrong. Try again.');
  }

  const cur = days[day];
  const noon = (d: string) => new Date(`${d}T12:00:00Z`).toISOString();
  const when = slot ? fmt(slot, tz, { weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).replace(',', '') : '';
  return (
    <main className="page">
      <div className="hero">
        <div className="avatar serif" aria-hidden>{studio.studio[0]}</div>
        <div>
          <h1 className="serif" style={{ fontSize: 22 }}>{studio.studio}</h1>
          <p style={{ fontSize: 13, lineHeight: '17px', color: 'var(--tomatoSoft)' }}>{studio.tagline}</p>
        </div>
      </div>

      <div className="card">
        {(picking ? studio.services : [svc]).map((s) => (
          <button key={s.id} className="svc row" onClick={() => { if (picking) { setSvc(s); setPicking(false); } else setPicking(true); }}>
            <span>
              <span style={{ display: 'block', fontSize: 16, fontWeight: 600 }}>{s.name}</span>
              <span className="soft" style={{ fontSize: 13 }}>{hours(s.minutes)} · {money(s.price_cents)}</span>
            </span>
            {!picking && <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--tomato)' }}>Change</span>}
          </button>
        ))}
      </div>

      <p className="label">Pick a day</p>
      <div className="days">
        {(days.length ? days : Array.from({ length: DAYS }, () => null)).map((d, i) => {
          const off = d && !d.slots.length;
          return (
            <button key={i} disabled={!d || !!off} className={d && i === day ? 'on' : off ? 'off' : ''} onClick={() => { setDay(i); setSlot(null); }}
              aria-pressed={i === day} aria-label={d ? fmt(noon(d.day), 'UTC', { weekday: 'long', day: 'numeric' }) : 'loading'}>
              <span className="d">{d ? fmt(noon(d.day), 'UTC', { weekday: 'short' }) : '·'}</span>
              <span className="n">{d ? +d.day.slice(8) : ''}</span>
            </button>
          );
        })}
      </div>

      {cur && (<>
        <p className="label">{fmt(noon(cur.day), 'UTC', { weekday: 'long' })}</p>
        <div className="slots">
          {cur.slots.map((s) => (
            <button key={s} className={s === slot ? 'on' : ''} onClick={() => setSlot(s)} aria-pressed={s === slot}>{fmt(s, tz, { hour: '2-digit', minute: '2-digit', hour12: false })}</button>
          ))}
        </div>
      </>)}

      <div className="summary">
        <div className="row"><b style={{ fontSize: 15 }}>Advance to hold it</b><span className="serif" style={{ fontSize: 20 }}>{money(svc.deposit_cents)}</span></div>
        <div className="row"><span style={{ fontSize: 15 }}>At your appointment</span><span className="serif" style={{ fontSize: 16 }}>{money(svc.price_cents - svc.deposit_cents)}</span></div>
        <p className="soft" style={{ fontSize: 12 }}>Send it by JazzCash, Easypaisa or bank transfer after you pick a time.</p>
      </div>

      <input className="field" placeholder="Your name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} aria-label="Your name" autoComplete="name" />
      {err && <p role="alert" style={{ color: 'var(--terra)', fontWeight: 600, fontSize: 13 }}>{err}</p>}

      <button className="pay" onClick={pay} disabled={!slot || busy}>
        {busy ? 'Holding it…' : slot ? `Hold ${when}  ·  ${money(svc.deposit_cents)} advance` : 'Pick a time'}
      </button>
      <p className="soft" style={{ fontSize: 12, textAlign: 'center' }}>No account needed · the studio confirms once your advance arrives</p>
    </main>
  );
}
