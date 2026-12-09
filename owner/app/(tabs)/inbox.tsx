import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { supabase, useLoad, type Thread } from '../../lib/supabase';
import { Avatar, Btn, C, Chip, H, T, Top, accent, ago } from '../../lib/theme';

type Row = Thread & { tag: 'needs' | 'held' | 'booked' | 'handled'; last: Thread['messages'][number]; at: string; heldMin?: number };

async function load(): Promise<{ rows: Row[]; autopilot: boolean }> {
  const [t, b, o] = await Promise.all([
    supabase.from('threads').select('*, messages(role, body, created_at)').order('last_client_msg_at', { ascending: false }),
    supabase.from('bookings').select('thread_id, status, expires_at').neq('status', 'cancelled'),
    supabase.from('owners').select('autopilot').single(),
  ]);
  const rows = ((t.data ?? []) as Thread[]).filter((x) => x.messages.length).map((x) => {
    const msgs = [...x.messages].sort((p, q) => p.created_at.localeCompare(q.created_at));
    const last = msgs[msgs.length - 1];
    const mine = (b.data ?? []).filter((y) => y.thread_id === x.id);
    const held = mine.find((y) => y.status === 'held' && Date.parse(y.expires_at!) > Date.now());
    const tag = x.status !== 'auto' ? 'needs' : mine.some((y) => y.status === 'confirmed') ? 'booked' : held ? 'held' : 'handled';
    return { ...x, last, at: last.created_at, tag, heldMin: held ? Math.round((Date.parse(held.expires_at!) - Date.now()) / 60000) : undefined } as Row;
  }).sort((p, q) => (p.tag === 'needs' ? -1 : 0) - (q.tag === 'needs' ? -1 : 0) || q.at.localeCompare(p.at));
  return { rows, autopilot: o.data?.autopilot ?? true };
}

const FILTERS = [['all', 'All'], ['needs', 'Needs you'], ['booked', 'Booked'], ['handled', 'Handled']] as const;
const CHIP_OF = { needs: ['Needs you', 'needs'], held: ['Held', 'held'], booked: ['Booked', 'paid'], handled: ['Handled', 'handled'] } as const;

export default function Inbox() {
  const [d] = useLoad(useCallback(load, []), 5000);
  const [f, setF] = useState<(typeof FILTERS)[number][0]>('all');
  const all = d?.rows ?? [];
  const count = (k: string) => (k === 'all' ? all.length : all.filter((r) => r.tag === k).length);
  const shown = f === 'all' ? all : all.filter((r) => r.tag === f);
  const waiting = count('needs');

  return (
    <ScrollView style={{ backgroundColor: C.cream }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 14 }}>
      <Top />
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <H>Inbox</H>
        <Chip label={d?.autopilot === false ? 'Autopilot off' : 'Autopilot on'} kind={d?.autopilot === false ? 'handled' : 'paid'} />
      </View>
      <T size={14} lh={20} color={C.inkSoft}>
        Hush answered {all.length - waiting} of {all.length} DMs. {waiting ? `${waiting === 1 ? 'One is' : `${waiting} are`} waiting for you.` : 'Nothing is waiting for you.'}
      </T>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {FILTERS.map(([k, l]) => (
          <Pressable key={k} onPress={() => setF(k)} accessibilityRole="tab" accessibilityState={{ selected: f === k }}>
            <Chip label={`${l} ${count(k)}`} bg={f === k ? C.tomato : C.paper} fg={f === k ? C.cream : C.ink} />
          </Pressable>
        ))}
      </View>

      <View style={{ gap: 4 }}>
        {shown.map((r) => {
          const hl = r.tag === 'needs';
          const [label, kind] = CHIP_OF[r.tag];
          return (
            <Pressable key={r.id} onPress={() => router.push(`/thread/${r.id}`)}
              style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 12, borderRadius: 18, backgroundColor: hl ? C.marigoldSoft : 'transparent' }}>
              <Avatar init={r.client_name[0]} bg={hl ? C.tomato : accent(r.client_name)} size={42} />
              <View style={{ flex: 1, gap: 4 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                  <T w={600} size={15}>{r.client_name}</T><T size={12} color={C.inkSoft}>{ago(r.at)}</T>
                </View>
                <T size={14} lh={19} color={hl ? C.ink : C.inkSoft} numberOfLines={2}>{r.last.role === 'hush' ? 'Hush: ' : r.last.role === 'owner' ? 'You: ' : ''}{r.last.body}</T>
                <Chip label={r.tag === 'held' ? `Held · ${r.heldMin} min` : label} kind={kind} />
              </View>
            </Pressable>
          );
        })}
      </View>

      <Btn label="Send a test DM as a client" onPress={() => router.push('/simulator')} bg={C.ink} />
    </ScrollView>
  );
}
