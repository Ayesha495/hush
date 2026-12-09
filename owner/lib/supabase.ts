import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';

// Only the public URL and anon key live in the app. RLS limits every row to the signed-in owner.
export const supabase = createClient(process.env.EXPO_PUBLIC_SUPABASE_URL!, process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY!, {
  auth: { storage: Platform.OS === 'web' ? undefined : AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
});
export const SITE = process.env.EXPO_PUBLIC_SITE_URL ?? 'http://localhost:3000';

// Demo: each visitor signs in anonymously and gets a private copy of the sample studio.
export async function ensureDemo() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) throw error;
  }
  const { error } = await supabase.rpc('setup_demo', { p_tz: Intl.DateTimeFormat().resolvedOptions().timeZone });
  if (error) throw error;
}

// Loads on focus and every `pollMs` while focused.
export function useLoad<T>(fn: () => Promise<T>, pollMs = 0) {
  const [data, setData] = useState<T | null>(null);
  const reload = useCallback(() => { fn().then(setData).catch(console.error); }, [fn]);
  useFocusEffect(useCallback(() => {
    reload();
    if (!pollMs) return;
    const t = setInterval(reload, pollMs);
    return () => clearInterval(t);
  }, [reload, pollMs]));
  return [data, reload] as const;
}

export type Booking = { id: string; starts_at: string; status: 'held' | 'checking' | 'confirmed' | 'cancelled'; expires_at: string | null; client_name: string; thread_id: string | null; created_at: string; services: { name: string; deposit_cents: number } };
export type Thread = { id: string; client_name: string; client_handle: string | null; ig_sender: string | null; status: 'auto' | 'needs_owner' | 'human_only'; last_client_msg_at: string; messages: { role: string; body: string; created_at: string }[] };

// Real Instagram threads: the server sends the owner's reply from her connected account. Throws with a readable reason.
export async function deliver(thread: { id: string; ig_sender: string | null }, text: string) {
  if (!thread.ig_sender) return;
  const { error } = await supabase.functions.invoke('instagram', { body: { action: 'send', thread_id: thread.id, text } });
  if (error) throw new Error(await error.context?.json?.().then((j: { error?: string }) => j.error).catch(() => null) ?? 'Not sent to Instagram. Try again.');
}
