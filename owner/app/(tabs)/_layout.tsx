import { Tabs, router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, T } from '../../lib/theme';

const ITEMS = [['index', 'Today'], ['inbox', 'Inbox'], ['rules', 'Rules']] as const;

// v1 tab bar: three text tabs on paper, a tomato dot over the active one.
function TabBar({ index }: { index: number }) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', backgroundColor: C.paper, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12, paddingBottom: 30 + bottom, paddingHorizontal: 56 }}>
      {ITEMS.map(([route, label], i) => {
        const on = index === i;
        return (
          <Pressable key={route} accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={() => router.navigate(route === 'index' ? '/' : `/${route}`)}
            style={{ alignItems: 'center', gap: 6, minWidth: 48 }}>
            <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: on ? C.tomato : 'transparent' }} />
            <T w={on ? 700 : 500} size={13} color={on ? C.ink : C.inkSoft}>{label}</T>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return <Tabs screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.cream } }} tabBar={(p) => <TabBar index={p.state.index} />}>
    {ITEMS.map(([name]) => <Tabs.Screen key={name} name={name} />)}
  </Tabs>;
}
