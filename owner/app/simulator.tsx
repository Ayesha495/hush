// Stands in for Instagram: you type as a client, the same agent function answers.
import { router } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { supabase, useLoad, type Thread } from '../lib/supabase';
import { Avatar, Bubble, Btn, C, Card, H, T, Top } from '../lib/theme';

const TRY = ['Classic set kitne ka hai?', 'Kal koi slot free hai classic set ke liye?', 'Any time this week for a lash lift?', 'Discount mil sakta hai?', 'Mujhe Maya se baat karni hai'];
const SENT = 'Advance bhej diya! Screenshot attached ✅';

export default function Simulator() {
  const { bottom } = useSafeAreaInsets();
  const [threadId, setThreadId] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [msgs, reload] = useLoad(useCallback(async () => {
    if (!threadId) return [] as Thread['messages'];
    const { data } = await supabase.from('messages').select('role, body, created_at').eq('thread_id', threadId).order('created_at');
    return (data ?? []) as Thread['messages'];
  }, [threadId]), 3000);

  async function send(body: string) {
    if (!body.trim() || busy) return;
    setBusy(true); setText(''); setNote('');
    const { data, error } = await supabase.functions.invoke('agent', { body: { thread_id: threadId, client_name: 'Test client', text: body } });
    setBusy(false);
    if (error) { setNote('Hush could not answer. Try again in a moment.'); return; }
    setThreadId(data.thread_id);
    if (!data.reply) setNote(data.status === 'needs_owner' ? 'Sent to Needs your OK. Open the Inbox as Maya to check it.' : data.status === 'human_only' ? 'Maya takes it from here.' : '');
    reload();
    setTimeout(() => scroll.current?.scrollToEnd(), 300);
  }

  return (
    <View style={{ flex: 1, backgroundColor: C.cream }}>
      <ScrollView ref={scroll} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 14 }}>
        <Top />
        <Pressable onPress={() => (router.canGoBack() ? router.back() : router.replace('/inbox'))} accessibilityRole="button">
          <T w={600} size={15} color={C.tomato}>‹  Inbox</T>
        </Pressable>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Avatar init="M" bg={C.terra} size={44} />
          <View><H size={22}>Maya Lash Studio</H><T size={13} color={C.inkSoft}>You are the client · stands in for an Instagram DM</T></View>
        </View>
        <View style={{ gap: 10 }}>
          {(msgs ?? []).map((m, i) => {
            const mine = m.role !== 'client';
            // In the simulator the client is "you", so their messages sit on the right.
            return <Bubble key={i} body={m.body} mine={!mine} label={mine ? (m.role === 'owner' ? 'Maya' : 'Hush') : undefined} />;
          })}
        </View>
        {!busy && /share the screenshot/.test(msgs?.[msgs.length - 1]?.body ?? '') && (
          <Btn label="Send: advance bhej diya ✅" bg={C.leaf} onPress={() => send(SENT)} style={{ alignSelf: 'flex-end' }} />
        )}
        {busy && <T w={500} size={13} color={C.inkSoft}>Hush is typing…</T>}
        {!!note && <Card bg={C.marigoldSoft} p={12} r={16}><T w={600} size={13}>{note}</T></Card>}
        {!threadId && (
          <Card p={0} gap={0}>
            <T w={700} size={13} color={C.inkSoft} style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4 }}>Try one</T>
            {TRY.map((t, i) => (
              <Pressable key={t} onPress={() => send(t)} style={{ paddingHorizontal: 16, paddingVertical: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <T w={500} size={15}>{t}</T>
              </Pressable>
            ))}
          </Card>
        )}
      </ScrollView>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 20 + bottom, backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line }}>
        <TextInput value={text} onChangeText={setText} onSubmitEditing={() => send(text)} placeholder="Message Maya Lash Studio" placeholderTextColor={C.inkSoft} accessibilityLabel="Message"
          style={{ flex: 1, backgroundColor: C.cream, borderRadius: 999, paddingHorizontal: 18, height: 48, fontFamily: 'HankenGrotesk_400Regular', fontSize: 15, color: C.ink, outlineStyle: 'none' } as object} />
        <Btn label="Send" disabled={busy || !text.trim()} onPress={() => send(text)} style={{ paddingVertical: 13 }} />
      </View>
    </View>
  );
}
