// Tokens and primitives from the approved Figma v1 (page 1): warm flat colours on cream, rounded cards, chips.
import { Pressable, Text as RNText, TextProps, View, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export const C = {
  cream: '#FFF4E6', paper: '#FFFBF5', tomato: '#EB4B24', tomatoSoft: '#FFE0D6', marigold: '#FFB627', marigoldSoft: '#FFEDC2',
  leaf: '#2E9E5B', leafDark: '#1F7A43', leafSoft: '#D5F2DF', ink: '#3A1F14', inkSoft: '#86665A', line: '#F0DFCC', terra: '#B8431F', pink: '#FF8FA3',
};
const FONT = { 400: 'HankenGrotesk_400Regular', 500: 'HankenGrotesk_500Medium', 600: 'HankenGrotesk_600SemiBold', 700: 'HankenGrotesk_700Bold' } as const;

type P = TextProps & { w?: keyof typeof FONT; size?: number; color?: string; lh?: number; ls?: number; serif?: boolean; italic?: boolean; align?: 'left' | 'right' | 'center' };
// ls is Figma's percent letter-spacing. serif = Fraunces SemiBold, italic = Fraunces Italic.
export function T({ w = 400, size = 15, color = C.ink, lh, ls, serif, italic, align, style, ...rest }: P) {
  const fontFamily = italic ? 'Fraunces_400Regular_Italic' : serif ? 'Fraunces_600SemiBold' : FONT[w];
  return <RNText {...rest} style={[{ fontFamily, fontSize: size, color, lineHeight: lh, textAlign: align, letterSpacing: ls != null ? (size * ls) / 100 : undefined }, style]} />;
}
export const H = ({ children, size = 32, color }: { children: React.ReactNode; size?: number; color?: string }) => <T serif size={size} ls={-2} color={color}>{children}</T>;

export const Card = ({ bg = C.paper, p = 16, gap = 12, r = 22, style, children }: { bg?: string; p?: number; gap?: number; r?: number; style?: ViewStyle; children: React.ReactNode }) =>
  <View style={[{ backgroundColor: bg, padding: p, gap, borderRadius: r }, style]}>{children}</View>;

export const CHIP = { paid: [C.leafSoft, C.leafDark], held: [C.marigoldSoft, C.ink], needs: [C.marigold, C.ink], handled: [C.tomatoSoft, C.terra] } as const;
export const Chip = ({ label, kind, bg, fg }: { label: string; kind?: keyof typeof CHIP; bg?: string; fg?: string }) => (
  <View style={{ alignSelf: 'flex-start', backgroundColor: bg ?? CHIP[kind!][0], borderRadius: 999, paddingVertical: 5, paddingHorizontal: 10 }}>
    <T w={600} size={12} color={fg ?? CHIP[kind!][1]}>{label}</T>
  </View>
);
export const Btn = ({ label, onPress, bg = C.tomato, fg = C.cream, disabled, style }: { label: string; onPress?: () => void; bg?: string; fg?: string; disabled?: boolean; style?: ViewStyle }) => (
  <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button"
    style={[{ backgroundColor: bg, borderRadius: 999, paddingVertical: 15, paddingHorizontal: 22, alignItems: 'center', opacity: disabled ? 0.5 : 1 }, style]}>
    <T w={700} size={16} color={fg}>{label}</T>
  </Pressable>
);
export const Avatar = ({ init, bg, size = 40 }: { init: string; bg: string; size?: number }) => (
  <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
    <T serif size={Math.round(size * 0.42)} color={C.cream}>{init}</T>
  </View>
);
// Stable accent per client so avatars don't change colour between screens.
const ACC = [C.tomato, C.marigold, C.leaf, C.pink, C.terra];
export const accent = (name: string) => ACC[[...name].reduce((s, ch) => s + ch.charCodeAt(0), 0) % ACC.length];

// Figma frames start under a status bar; keep that breathing room on web where there is no inset.
export const Top = () => <View style={{ height: Math.max(useSafeAreaInsets().top, 44) }} />;

// Amounts are stored in paisa, shown as whole rupees: 450000 -> Rs 4,500.
export const money = (c: number) => `Rs ${Math.round(c / 100).toLocaleString('en-US')}`;
export const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
export const hrs = (m: number) => `${+(m / 60).toFixed(2)}h`;
export const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'now' : m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : m < 2880 ? 'Yesterday' : `${Math.round(m / 1440)}d`;
};

// v1 chat bubble: client on paper (left), Hush on soft tomato (right) with a small label.
export const Bubble = ({ body, mine, label, children }: { body: string; mine: boolean; label?: string; children?: React.ReactNode }) => (
  <View style={{ alignItems: mine ? 'flex-end' : 'flex-start' }}>
    <View style={{ maxWidth: 268, gap: 4, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 20, backgroundColor: mine ? C.tomatoSoft : C.paper,
      borderBottomRightRadius: mine ? 6 : 20, borderBottomLeftRadius: mine ? 20 : 6 }}>
      {!!label && <T w={600} size={11} color={C.terra}>{label}</T>}
      <T size={15} lh={21}>{body}</T>
      {children}
    </View>
  </View>
);
