import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { supabase, useLoad, type Booking } from '../../lib/supabase';
import { Avatar, Btn, C, Card, Chip, H, T, Top, hm, hrs, money } from '../../lib/theme';

async function load() {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const end = new Date(start.getTime() + 86400000);
  const [o, b, a, m] = await Promise.all([
    supabase.from('owners').select('name, autopilot').single(),
    supabase.from('bookings').select('*, services(name, deposit_cents, minutes)').neq('status', 'cancelled').gte('starts_at', start.toISOString()).lt('starts_at', end.toISOString()).order('starts_at'),
    supabase.from('approvals').select('id, reason, thread_id, threads(client_name)').eq('status', 'open').order('created_at', { ascending: false }),
    supabase.from('messages').select('role, created_at').gte('created_at', start.toISOString()),
  ]);
  const bookings = ((b.data ?? []) as (Booking & { services: { minutes: number } })[]).filter((x) => x.status !== 'held' || Date.parse(x.expires_at!) > Date.now());
  const madeToday = bookings.filter((x) => x.status === 'confirmed' && Date.parse(x.created_at) >= start.getTime());
  return {
    name: o.data?.name ?? 'Maya', autopilot: o.data?.autopilot ?? true, bookings,
    approvals: (a.data ?? []) as unknown as { id: string; reason: string; thread_id: string; threads: { client_name: string } }[],
    newBookings: madeToday.length,
    deposits: madeToday.reduce((s, x) => s + x.services.deposit_cents, 0),
    answered: (m.data ?? []).filter((x) => x.role === 'hush').length,
  };
}

// Re-render every 30s so held-slot countdowns stay true.
function useTick() { const [, s] = useState(0); useEffect(() => { const t = setInterval(() => s((n) => n + 1), 30000); return () => clearInterval(t); }, []); }
const short = (n: string) => { const [f, l] = n.split(' '); return l ? `${f} ${l[0]}.` : f; };
const greet = () => { const h = new Date().getHours(); return h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening'; };

export default function Today() {
  const [d] = useLoad(useCallback(load, []), 10000);
  useTick();
  if (!d) return <View style={{ flex: 1, backgroundColor: C.cream }} />;
  const needs = new Set(d.approvals.map((a) => a.thread_id));
  const first = d.approvals[0];
  const date = new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <ScrollView style={{ backgroundColor: C.cream }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 16 }}>
      <Top />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <View style={{ gap: 2 }}>
          <T w={500} size={13} color={C.inkSoft}>{date}</T>
          <H>{greet()}, {d.name}</H>
        </View>
        <Avatar init={d.name[0]} bg={C.terra} size={44} />
      </View>

      <Card bg={C.tomato} p={20} gap={14} r={28}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <T w={600} size={13} color={C.tomatoSoft}>While you were working</T>
          <Chip label={d.autopilot ? 'Autopilot on' : 'Autopilot off'} bg={C.cream} fg={d.autopilot ? C.leafDark : C.terra} />
        </View>
        <T serif size={36} ls={-2} color={C.cream}>{d.newBookings} new booking{d.newBookings === 1 ? '' : 's'}</T>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          {[[String(d.answered), 'DMs answered'], [money(d.deposits), 'advances in'], ['0', 'left on read']].map(([n, l]) => (
            <View key={l}><T serif size={24} color={C.cream}>{n}</T><T w={500} size={12} color={C.tomatoSoft}>{l}</T></View>
          ))}
        </View>
      </Card>

      {first && (
        <Card bg={C.marigoldSoft} p={14} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T w={700} size={14}>{d.approvals.length} need{d.approvals.length === 1 ? 's' : ''} you</T>
            <T size={14} lh={19}>{first.threads.client_name.split(' ')[0]}: {first.reason.toLowerCase()}.</T>
          </View>
          <Btn label="Review" onPress={() => router.push(`/thread/${first.thread_id}`)} />
        </Card>
      )}

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <H size={22}>Today</H>
        <T w={500} size={13} color={C.inkSoft}>{d.bookings.length} appointment{d.bookings.length === 1 ? '' : 's'}</T>
      </View>
      <Card p={0} gap={0}>
        {d.bookings.map((b, i) => {
          const need = b.thread_id && needs.has(b.thread_id);
          const [label, kind, bar] = b.status === 'checking' ? ['Check advance', 'needs', C.tomato] as const
            : need ? ['Needs you', 'needs', C.tomato] as const
            : b.status === 'held' ? [`Held · ${Math.max(0, Math.round((Date.parse(b.expires_at!) - Date.now()) / 60000))} min`, 'held', C.marigold] as const
            : [`Paid ${money(b.services.deposit_cents)}`, 'paid', C.leaf] as const;
          return (
            <Pressable key={b.id} disabled={!b.thread_id} onPress={() => router.push(`/thread/${b.thread_id}`)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: i < d.bookings.length - 1 ? 1 : 0, borderBottomColor: C.line }}>
              <View style={{ width: 48 }}><T w={700} size={15}>{hm(b.starts_at)}</T><T size={12} color={C.inkSoft}>{hrs(b.services.minutes)}</T></View>
              <View style={{ width: 4, height: 36, borderRadius: 2, backgroundColor: bar }} />
              <View style={{ flex: 1, gap: 1 }}><T w={600} size={15}>{short(b.client_name)}</T><T size={13} color={C.inkSoft}>{b.services.name}</T></View>
              <Chip label={label} kind={kind} />
            </Pressable>
          );
        })}
        {!d.bookings.length && <T size={14} color={C.inkSoft} style={{ padding: 16 }}>Nothing booked today yet.</T>}
      </Card>
    </ScrollView>
  );
}
