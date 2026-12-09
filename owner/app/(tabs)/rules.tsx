import * as WebBrowser from 'expo-web-browser';
import { useCallback, useState } from 'react';
import { useLocalSearchParams } from 'expo-router';
import { Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { SITE, supabase, useLoad } from '../../lib/supabase';
import { Btn, C, Card, H, T, Top, hrs, money } from '../../lib/theme';

type Owner = { id: string; slug: string; autopilot: boolean; pay_method: string; pay_account: string; pay_name: string; open_hour: number; close_hour: number; open_days: number[]; hold_minutes: number; voice: string; ig_username: string | null };
type Service = { id: string; name: string; minutes: number; price_cents: number; deposit_cents: number };
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const days = (d: number[]) => { const s = [...d].sort(); const run = s.every((x, i) => !i || x === s[i - 1] + 1); return run && s.length > 2 ? `${DAYS[s[0]]} to ${DAYS[s[s.length - 1]]}` : s.map((x) => DAYS[x]).join(' '); };
const pad = (h: number) => `${String(h).padStart(2, '0')}:00`;

const input = { fontFamily: 'HankenGrotesk_500Medium', fontSize: 15, color: C.ink, backgroundColor: C.cream, borderRadius: 12, paddingVertical: 9, paddingHorizontal: 12, outlineStyle: 'none' } as object;

export default function Rules() {
  const [d, reload] = useLoad(useCallback(async () => {
    const [o, s] = await Promise.all([supabase.from('owners').select('*').single(), supabase.from('services').select('*').order('price_cents')]);
    return { owner: o.data as Owner, services: (s.data ?? []) as Service[] };
  }, []));
  const [add, setAdd] = useState<null | { name: string; mins: string; price: string; dep: string }>(null);
  const [edit, setEdit] = useState<null | 'hours' | 'voice' | 'pay'>(null);
  const [form, setForm] = useState({ open: '', close: '', hold: '', voice: '', method: '', account: '', name: '' });
  const [err, setErr] = useState('');
  const { ig } = useLocalSearchParams<{ ig?: string }>();
  const [igNote, setIgNote] = useState(ig ?? '');
  if (!d) return <View style={{ flex: 1, backgroundColor: C.cream }} />;
  const { owner, services } = d;

  const save = async (patch: Partial<Owner>) => { const { error } = await supabase.from('owners').update(patch).eq('id', owner.id); setErr(error ? 'That did not save. Check the values.' : ''); setEdit(null); reload(); };
  const addService = async () => {
    const n = (v: string) => Math.round(parseFloat(v) * 100);
    const row = { owner_id: owner.id, name: add!.name.trim(), minutes: Math.round(parseFloat(add!.mins) * 60), price_cents: n(add!.price), deposit_cents: n(add!.dep) };
    if (!row.name || [row.minutes, row.price_cents, row.deposit_cents].some((x) => !Number.isFinite(x))) return setErr('Fill in all four, numbers in hours and rupees.');
    const { error } = await supabase.from('services').insert(row);
    if (error) return setErr('Advance must be under the price, length 15 min to 8 h.');
    setErr(''); setAdd(null); reload();
  };
  const link = `${SITE}/b/${owner.slug}`;
  const openHours = () => { setForm({ ...form, open: String(owner.open_hour), close: String(owner.close_hour), hold: String(owner.hold_minutes) }); setEdit('hours'); setErr(''); };
  const saveHours = () => {
    const [o, c, h] = [form.open, form.close, form.hold].map((v) => parseInt(v, 10));
    if (!(o >= 0 && c <= 23 && o < c)) return setErr('Opening hour must be before closing hour, both between 0 and 23.');
    if (!(h >= 5 && h <= 240)) return setErr('Holds can last 5 to 240 minutes.');
    save({ open_hour: o, close_hour: c, hold_minutes: h });
  };
  const why = async (e: { context?: { json?: () => Promise<{ error?: string }> } } | null) => (await e?.context?.json?.().then((j) => j.error).catch(() => null)) ?? '';
  const connectIg = async () => {
    setErr('');
    const { data, error } = await supabase.functions.invoke('instagram', { body: { action: 'connect', ret: Platform.OS === 'web' ? 'web' : 'app' } });
    if (error || !data?.url) return setErr((await why(error)) || 'Could not start the Instagram login.');
    if (Platform.OS === 'web') { (globalThis as unknown as { location: { href: string } }).location.href = data.url; return; }
    const r = await WebBrowser.openAuthSessionAsync(data.url, 'hush://rules');
    if (r.type === 'success') setIgNote(new URL(r.url).searchParams.get('ig') ?? '');
    reload();
  };
  const disconnectIg = async () => { await supabase.functions.invoke('instagram', { body: { action: 'disconnect' } }); setIgNote(''); reload(); };
  const IG_NOTES: Record<string, string> = { connected: 'Connected. New DMs now come to Hush.', cancelled: 'Instagram login cancelled.', failed: 'Instagram did not connect. Try again.' };

  return (
    <ScrollView style={{ backgroundColor: C.cream }} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 16, gap: 14 }} keyboardShouldPersistTaps="handled">
      <Top />
      <H>Your rules</H>
      <T size={14} lh={20} color={C.inkSoft}>Hush only books inside these. Anything else comes to you first.</T>

      <Pressable onPress={() => save({ autopilot: !owner.autopilot })} accessibilityRole="switch" accessibilityState={{ checked: owner.autopilot }}>
        <Card bg={owner.autopilot ? C.leaf : C.inkSoft} p={16} gap={0} r={24} style={{ flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1, gap: 2 }}>
            <T serif size={22} color={C.cream}>Autopilot</T>
            <T w={500} size={13} color={C.leafSoft}>{owner.autopilot ? 'Replying to DMs in your voice' : 'Off · every DM comes to you'}</T>
          </View>
          <View style={{ width: 52, height: 32, borderRadius: 16, backgroundColor: C.cream, padding: 3, alignItems: owner.autopilot ? 'flex-end' : 'flex-start' }}>
            <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: owner.autopilot ? C.leaf : C.inkSoft }} />
          </View>
        </Card>
      </Pressable>

      <Card p={16} gap={8}>
        <T w={700} size={15}>Instagram DMs</T>
        {owner.ig_username ? (
          <T size={14} lh={20}>Hush answers DMs to <T w={700} size={14}>@{owner.ig_username}</T> in your voice.{'  '}
            <T w={600} size={14} color={C.tomato} onPress={disconnectIg} accessibilityRole="button">Disconnect</T></T>
        ) : (
          <>
            <T size={13} lh={19} color={C.inkSoft}>Needs an Instagram professional account (Business or Creator). Until then, try Hush in the simulator.</T>
            <Btn label="Connect Instagram" onPress={connectIg} style={{ alignSelf: 'flex-start', paddingVertical: 11 }} />
          </>
        )}
        {IG_NOTES[igNote] && (igNote !== 'connected' || owner.ig_username) ? <T size={13} color={igNote === 'connected' ? C.leafDark : C.terra}>{IG_NOTES[igNote]}</T> : null}
      </Card>

      <Card p={0} gap={0} style={{ paddingBottom: 8 }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}>
          <T w={700} size={15}>Services</T>
          <Pressable onPress={() => setAdd(add ? null : { name: '', mins: '', price: '', dep: '' })} accessibilityRole="button">
            <T w={600} size={14} color={C.tomato}>{add ? 'Cancel' : '+ Add'}</T>
          </Pressable>
        </View>
        {services.map((s) => (
          <View key={s.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 10, paddingHorizontal: 16 }}>
            <View><T w={600} size={15}>{s.name}</T><T size={12} color={C.inkSoft}>{hrs(s.minutes)}</T></View>
            <View style={{ alignItems: 'flex-end' }}><T serif size={18}>{money(s.price_cents)}</T><T size={12} color={C.inkSoft}>{money(s.deposit_cents)} advance</T></View>
          </View>
        ))}
        {add && (
          <View style={{ paddingHorizontal: 16, paddingTop: 6, gap: 8 }}>
            <TextInput placeholder="Service name" placeholderTextColor={C.inkSoft} value={add.name} onChangeText={(v) => setAdd({ ...add, name: v })} style={input} accessibilityLabel="Service name" />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {([['mins', 'Hours'], ['price', 'Price Rs'], ['dep', 'Advance Rs']] as const).map(([k, p]) => (
                <TextInput key={k} placeholder={p} placeholderTextColor={C.inkSoft} keyboardType="decimal-pad" value={add[k]} onChangeText={(v) => setAdd({ ...add, [k]: v })} style={[input, { flex: 1 }]} accessibilityLabel={p} />
              ))}
            </View>
            <Btn label="Save service" onPress={addService} />
          </View>
        )}
      </Card>
      {!!err && <T w={600} size={13} color={C.terra}>{err}</T>}

      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Pressable style={{ flex: 1 }} onPress={openHours} accessibilityRole="button" accessibilityLabel="Edit hours">
          <Card bg={C.marigoldSoft} p={14} gap={4} r={20} style={{ flex: 1 }}>
            <T w={700} size={13}>Hours</T>
            <T serif size={17} lh={22}>{days(owner.open_days)}{'\n'}{pad(owner.open_hour)} to {pad(owner.close_hour)}</T>
          </Card>
        </Pressable>
        <Pressable style={{ flex: 1 }} onPress={openHours} accessibilityRole="button" accessibilityLabel="Edit unpaid hold time">
          <Card bg={C.tomatoSoft} p={14} gap={4} r={20} style={{ flex: 1 }}>
            <T w={700} size={13}>Unpaid holds</T>
            <T serif size={17} lh={22}>Released after{'\n'}{owner.hold_minutes} minutes</T>
          </Card>
        </Pressable>
      </View>
      {edit === 'hours' ? (
        <Card p={16} gap={10}>
          <T w={700} size={15}>Hours and holds</T>
          {([['open', 'Opens at (hour, 0 to 23)'], ['close', 'Closes at (hour, 1 to 23)'], ['hold', 'Release unpaid holds after (minutes)']] as const).map(([k, l]) => (
            <View key={k} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ flex: 1 }}><T size={14} lh={19}>{l}</T></View>
              <TextInput value={form[k]} onChangeText={(v) => setForm({ ...form, [k]: v.replace(/\D/g, '') })} keyboardType="number-pad" maxLength={3}
                style={[input, { width: 64, textAlign: 'center' }]} accessibilityLabel={l} />
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <Btn label="Save" onPress={saveHours} style={{ flex: 1, paddingVertical: 11 }} />
            <Btn label="Cancel" bg={C.line} fg={C.ink} onPress={() => { setEdit(null); setErr(''); }} style={{ flex: 1, paddingVertical: 11 }} />
          </View>
        </Card>
      ) : null}

      <Card bg={C.leafSoft} p={16} gap={6}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <T w={700} size={15}>Advance goes to</T>
          <Pressable accessibilityRole="button" onPress={() => edit === 'pay'
            ? save({ pay_method: form.method.trim() || owner.pay_method, pay_account: form.account.trim() || owner.pay_account, pay_name: form.name.trim() || owner.pay_name })
            : (setForm({ ...form, method: owner.pay_method, account: owner.pay_account, name: owner.pay_name }), setEdit('pay'))}>
            <T w={600} size={14} color={C.tomato}>{edit === 'pay' ? 'Save' : 'Edit'}</T>
          </Pressable>
        </View>
        {edit === 'pay' ? (
          <View style={{ gap: 8 }}>
            {([['method', 'JazzCash, Easypaisa or bank'], ['account', 'Number or IBAN'], ['name', 'Account name']] as const).map(([k, p]) => (
              <TextInput key={k} placeholder={p} placeholderTextColor={C.inkSoft} value={form[k]} onChangeText={(v) => setForm({ ...form, [k]: v })} maxLength={60} style={input} accessibilityLabel={p} />
            ))}
          </View>
        ) : <T serif size={18} lh={24}>{owner.pay_method} {owner.pay_account}{'\n'}<T size={14} color={C.inkSoft}>{owner.pay_name}</T></T>}
        <T size={12} color={C.inkSoft}>Clients send the advance here and share a screenshot. You confirm once it arrives.</T>
      </Card>

      <Card p={16} gap={6}>
        <T w={700} size={15}>Sounds like you</T>
        {edit === 'voice' ? (
          <TextInput value={form.voice} onChangeText={(v) => setForm({ ...form, voice: v })} multiline autoFocus style={[input, { fontSize: 16, lineHeight: 22 }]} accessibilityLabel="Your voice sample" />
        ) : <T italic size={16} lh={22}>“{owner.voice}”</T>}
        <Pressable onPress={() => (edit === 'voice' ? save({ voice: form.voice.trim().slice(0, 500) || owner.voice }) : (setForm({ ...form, voice: owner.voice }), setEdit('voice')))}>
          <T size={12} color={C.inkSoft}>Learned from 3 of your real replies · <T w={600} size={12} color={edit === 'voice' ? C.tomato : C.inkSoft}>{edit === 'voice' ? 'Save' : 'Edit'}</T></T>
        </Pressable>
      </Card>

      <Pressable onPress={() => WebBrowser.openBrowserAsync(link)} accessibilityRole="link">
        <Card p={16} gap={2}>
          <T w={700} size={15}>Booking link for your bio</T>
          <T w={500} size={14} color={C.tomato}>{link.replace(/^https?:\/\//, '')}</T>
        </Card>
      </Pressable>
    </ScrollView>
  );
}
