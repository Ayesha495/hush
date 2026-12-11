// "Bloom" splash (approved direction B): picks up from the native splash (cream, H tile centred), the tile grows until
// tomato fills the screen, the dot pulses, and the wordmark lands bottom-left. One 1.4s timeline, then it fades into the app.
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { C, T } from './theme';

const TOMATO = '#F2542D', CREAM = '#FFF8EC', MARIGOLD = '#F7B32B';
const S = 106; // tile size: matches the native splash (imageWidth 200, tile 540/1024 of the image)
const END = 1400;
const native = Platform.OS !== 'web';
const OUT = Easing.bezier(0.2, 0.9, 0.25, 1), IN_OUT = Easing.bezier(0.7, 0, 0.2, 1), SPRING = Easing.bezier(0.34, 1.56, 0.64, 1);

export default function Splash({ ready, error, onDone }: { ready: boolean; error: string; onDone: () => void }) {
  const { width: w, height: h } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const t = useRef(new Animated.Value(0)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const [played, setPlayed] = useState(false);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().catch(() => false).then((reduce) =>
      Animated.timing(t, { toValue: END, duration: reduce ? 0 : END, easing: Easing.linear, useNativeDriver: native }).start(() => setPlayed(true)));
  }, [t]);
  useEffect(() => {
    if (played && ready) Animated.timing(fade, { toValue: 0, duration: 220, delay: 80, useNativeDriver: native }).start(onDone);
  }, [played, ready, fade, onDone]);

  const seg = (a: number, b: number, from: number, to: number, easing = OUT) =>
    t.interpolate({ inputRange: [a, b], outputRange: [from, to], easing, extrapolate: 'clamp' });
  const cover = (2 * Math.hypot(w / 2, h / 2)) / S + 0.5;
  const size = Math.min(Math.round(w * 0.29), 140);
  const line = Math.round(size * 1.1);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: C.cream, opacity: fade, zIndex: 10 }]} accessibilityLabel="Hush is opening">
      <Animated.View style={[styles.tile, { backgroundColor: TOMATO, transform: [{ scale: seg(80, 700, 1, cover, IN_OUT) }] }]} />
      <Animated.View style={[styles.tile, { transform: [{ translateY: seg(650, 1150, 0, -40) }, { scale: seg(650, 1150, 1, 0.8) }] }]}>
        <Svg width={S} height={S} viewBox="0 0 512 512">
          <Path d="M120 124h66v104h110V124h66v264h-66V284H186v104h-66z" fill={CREAM} />
        </Svg>
        <Animated.View style={{ position: 'absolute', left: (382 / 512) * S, top: (326 / 512) * S, width: (64 / 512) * S, height: (64 / 512) * S, borderRadius: S, backgroundColor: MARIGOLD,
          transform: [{ scale: t.interpolate({ inputRange: [650, 830, 1000], outputRange: [1, 1.45, 1], easing: SPRING, extrapolate: 'clamp' }) }] }} />
      </Animated.View>
      <View style={{ position: 'absolute', left: 26, right: 26, bottom: 40 + bottom }}>
        <View style={{ flexDirection: 'row' }} accessible accessibilityRole="header" accessibilityLabel="Hush">
          {[...'Hush'].map((ch, i) => (
            <View key={i} style={{ overflow: 'hidden', height: line }}>
              <Animated.View style={{ transform: [{ translateY: seg(700 + i * 60, 1150 + i * 60, line, 0) }] }}>
                <T serif size={size} lh={line} ls={-4} color={CREAM}>{ch}</T>
              </Animated.View>
            </View>
          ))}
        </View>
        <Animated.View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6, opacity: seg(1000, 1400, 0, 1), transform: [{ translateY: seg(1000, 1400, 6, 0) }] }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: MARIGOLD }} />
          <T w={500} size={15} color={CREAM}>{error ? `Hush could not start: ${error}` : 'AI front desk for beauty pros'}</T>
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: { position: 'absolute', width: S, height: S, left: '50%', top: '50%', marginLeft: -S / 2, marginTop: -S / 2, borderRadius: (116 / 512) * S },
});
