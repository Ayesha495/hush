import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { deliver, supabase, useLoad, type Thread } from '../../lib/supabase';
import { Avatar, Bubble, Btn, C, Card, H, T, Top, ago, money } from '../../lib/theme';

type Approval = { id: string; reason: string; draft: string; kind: 'reply' | 'payment'; booking_id: string | null; bookings: { services: { deposit_cents: number } } | null };

export default function ThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { bottom } = useSafeAreaInsets();
  const [d, reload] = useLoad(useCallback(async () => {
    const [t, o, a] = await Promise.all([
      supabase.from('threads').select('*, messages(role, body, created_at)').eq('id', id).single(),
      supabase.from('owners').select('pay_method, name').single(),
      supabase.from('approvals').select('id, reason, draft, kind, booking_id, bookings(services(deposit_cents))').eq('thread_id', id).eq('status', 'open').order('created_at', { ascending: false }).limit(1),
    ]);
    const thread = t.data as Thread;
    thread.messages.sort((p, q) => p.created_at.localeCompare(q.created_at));
    return { thread, owner: o.data as { pay_method: string; name: string }, approval: (a.data?.[0] ?? null) as unknown as Approval | null };
  }, [id]), 5000);
  const [editing, setEditing] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  if (!d) return <View style={{ flex: 1, backgroundColor: C.cream }} />;
  const { thread, approval, owner } = d;
  const last = thread.messages[thread.messages.length - 1];

  // Owner actions go straight to the tables; RLS keeps them to her own rows.
  const act = async (fn: () => PromiseLike<unknown>) => { setBusy(true); setErr(''); try { await fn(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); setEditing(null); reload(); } };
  const send = (body: string, role: 'hush' | 'owner') => act(async () => {
    await deliver(thread, body); // Instagram first: if it refuses, nothing is marked as sent
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from('messages').insert({ owner_id: user!.id, thread_id: thread.id, role, body });
    if (approval) await supabase.from('approvals').update({ status: 'sent' }).eq('id', approval.id);
    if (role === 'hush') await supabase.from('threads').update({ status: 'auto' }).eq('id', thread.id);
    setReply('');
  });
  const handle = () => act(async () => {
    if (approval) await supabase.from('approvals').update({ status: 'dismissed' }).eq('id', approval.id);
    await supabase.from('threads').update({ status: 'human_only' }).eq('id', thread.id);
  });
  // Payment check: she looked at her JazzCash/Easypaisa. Confirm books it; Not received frees the slot.
  const settle = (paid: boolean) => act(async () => {
    const body = paid ? approval!.draft : "We couldn't find your advance yet, so the slot has been released. If you did send it, message us and we'll check again.";
    const { data: { user } } = await supabase.auth.getUser();
    await supabase.from('bookings').update({ status: paid ? 'confirmed' : 'cancelled' }).eq('id', approval!.booking_id!);
    await supabase.from('approvals').update({ status: paid ? 'sent' : 'dismissed' }).eq('id', approval!.id);
    await deliver(thread, body); // her decision stands even if Instagram refuses the message
    await supabase.from('messages').insert({ owner_id: user!.id, thread_id: thread.id, role: 'hush', body });
    await supabase.from('threads').update({ status: 'auto' }).eq('id', thread.id);
  });
  const handBack = () => act(() => supabase.from('threads').update({ status: 'auto' }).eq('id', thread.id));
  const draft = approval?.draft.startsWith('(no draft') ? '' : approval?.draft ?? '';
  const text = editing ?? draft;

  return (
    <View style={{ flex: 1, backgroundColor: C.cream }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 14 }}>
        <Top />
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/inbox'))} accessibilityRole="button">
          <T w={600} size={15} color={C.tomato}>‹  Inbox</T>
        </Pressable>
        {err ? <T size={14} color={C.terra} accessibilityRole="alert">{err}</T> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar init={thread.client_name[0]} bg={C.tomato} size={44} />
          <View>
            <H size={22}>{thread.client_name}</H>
            <T size={13} color={C.inkSoft}>{thread.client_handle ?? ''} · {thread.client_handle === '@simulator' ? 'Simulator' : thread.client_handle === 'Booking page' ? 'Booking link' : 'Instagram DM'}{last ? ` · ${ago(last.created_at)}` : ''}</T>
          </View>
        </View>
        <View style={{ gap: 10 }}>
          {thread.messages.map((m, i) => <Bubble key={i} body={m.body} mine={m.role !== 'client'} label={m.role === 'client' ? undefined : m.role === 'owner' ? 'You' : 'Hush · sent for you'} />)}
        </View>
      </ScrollView>

      {approval?.kind === 'payment' ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 34 + bottom }}>
          <Card bg={C.marigold} p={18} r={28}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <T w={700} size={14}>Needs your OK</T>
              <T w={500} size={12}>Advance to check</T>
            </View>
            <T serif size={22} ls={-1}>{money(approval.bookings?.services.deposit_cents ?? 0)} on {owner.pay_method}?</T>
            <T size={15} lh={21}>{thread.client_name.split(' ')[0]} says she sent it. Check it arrived before you confirm. The slot stays blocked until you decide.</T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn label="Confirm booking" disabled={busy} onPress={() => settle(true)} style={{ flex: 1 }} />
              <Btn label="Not received" bg={C.cream} fg={C.ink} disabled={busy} onPress={() => settle(false)} />
            </View>
          </Card>
        </View>
      ) : approval ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 34 + bottom }}>
          <Card bg={C.marigold} p={18} r={28}>
            <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <T w={700} size={14}>Needs your OK</T>
              <T w={500} size={12} style={{ flexShrink: 1 }} align="right">{approval.reason}</T>
            </View>
            <T italic size={16}>{draft ? 'Hush suggests' : 'Hush has no draft for this one'}</T>
            <Card bg={C.cream} p={14} gap={0} r={18}>
              {editing != null ? (
                <TextInput value={editing} onChangeText={setEditing} multiline autoFocus accessibilityLabel="Edit reply"
                  style={{ fontFamily: 'HankenGrotesk_400Regular', fontSize: 15, lineHeight: 21, color: C.ink, minHeight: 63, outlineStyle: 'none' } as object} />
              ) : <T size={15} lh={21} color={draft ? C.ink : C.inkSoft}>{draft || 'Write your own reply with Edit, or reply yourself.'}</T>}
            </Card>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <Btn label="Send" disabled={busy || !text.trim()} onPress={() => send(text.trim(), 'hush')} style={{ flex: 1 }} />
              <Btn label={editing == null ? 'Edit' : 'Cancel'} bg={C.cream} fg={C.ink} onPress={() => setEditing(editing == null ? draft : null)} />
              <Btn label="I'll reply" bg={C.cream} fg={C.ink} onPress={handle} disabled={busy} />
            </View>
          </Card>
        </View>
      ) : thread.status === 'human_only' ? (
        <View style={{ paddingHorizontal: 20, paddingBottom: 20 + bottom, gap: 10 }}>
          <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
            <TextInput value={reply} onChangeText={setReply} placeholder={`Reply as yourself`} placeholderTextColor={C.inkSoft} accessibilityLabel="Your reply"
              style={{ flex: 1, backgroundColor: C.paper, borderRadius: 999, paddingHorizontal: 18, height: 50, fontFamily: 'HankenGrotesk_400Regular', fontSize: 15, color: C.ink, outlineStyle: 'none' } as object} />
            <Btn label="Send" disabled={!reply.trim() || busy} onPress={() => send(reply.trim(), 'owner')} />
          </View>
          <Pressable onPress={handBack}><T w={600} size={13} color={C.inkSoft} align="center">You're handling this one · Hand back to Hush</T></Pressable>
        </View>
      ) : null}
    </View>
  );
}
