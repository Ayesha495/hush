import { Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFonts } from 'expo-font';
import { Fraunces_600SemiBold, Fraunces_400Regular_Italic } from '@expo-google-fonts/fraunces';
import { HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold } from '@expo-google-fonts/hanken-grotesk';
import { StatusBar } from 'expo-status-bar';
import { ensureDemo } from '../lib/supabase';
import { C, T } from '../lib/theme';

export default function Root() {
  const [fonts] = useFonts({ Fraunces_600SemiBold, Fraunces_400Regular_Italic, HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold });
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { ensureDemo().then(() => setReady(true)).catch((e) => setErr(String(e.message ?? e))); }, []);

  if (!fonts || !ready) {
    return (
      <View style={{ flex: 1, backgroundColor: C.tomato, padding: 20, justifyContent: 'flex-end' }}>
        {fonts && <T serif size={96} ls={-3} color={C.cream}>Hush</T>}
        {!!err && <T w={500} size={13} color={C.cream}>{err}</T>}
      </View>
    );
  }
  return (
    <>
      <StatusBar style="dark" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.cream } }} />
    </>
  );
}
