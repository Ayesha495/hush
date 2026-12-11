import { Stack } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFonts } from 'expo-font';
import { Fraunces_600SemiBold, Fraunces_400Regular_Italic } from '@expo-google-fonts/fraunces';
import { HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold } from '@expo-google-fonts/hanken-grotesk';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { ensureDemo } from '../lib/supabase';
import Splash from '../lib/Splash';
import { C } from '../lib/theme';

// Keep the native splash up until the brand fonts are in, so nothing ever paints in a fallback font.
SplashScreen.preventAutoHideAsync();

export default function Root() {
  const [fonts, fontErr] = useFonts({ Fraunces_600SemiBold, Fraunces_400Regular_Italic, HankenGrotesk_400Regular, HankenGrotesk_500Medium, HankenGrotesk_600SemiBold, HankenGrotesk_700Bold });
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { ensureDemo().then(() => setReady(true)).catch((e) => setErr(String(e.message ?? e))); }, []);
  // Fonts are also embedded at build time (app.json), so a runtime load error still renders the brand fonts.
  const fontsDone = fonts || !!fontErr;
  const [splashDone, setSplashDone] = useState(false);
  // The animated splash needs the fonts; it takes over from the native one on its first frame, which looks identical.
  useEffect(() => { if (fontsDone) SplashScreen.hide(); }, [fontsDone]);
  const done = useCallback(() => setSplashDone(true), []);

  if (!fontsDone) return null;
  return (
    <View style={{ flex: 1, backgroundColor: C.cream }}>
      <StatusBar style={splashDone ? 'dark' : 'light'} />
      {ready && <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.cream } }} />}
      {!splashDone && <Splash ready={ready} error={err} onDone={done} />}
    </View>
  );
}
