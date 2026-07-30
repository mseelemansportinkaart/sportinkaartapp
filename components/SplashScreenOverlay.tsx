import { useEffect, useRef } from 'react';
import { Animated, Image, StyleSheet } from 'react-native';

const SPLASH_BACKGROUND = '#1a1a1a';
const FADE_OUT_DURATION_MS = 300;

interface SplashScreenOverlayProps {
  /** While true the overlay is fully opaque. Flip to false to fade it out. */
  active: boolean;
  /** Called once the fade-out has finished so the parent can unmount it. */
  onHidden: () => void;
}

/**
 * Full-screen branded splash rendered *inside* the app.
 *
 * The native splash can only be full-bleed on iOS (enableFullScreenImage_legacy)
 * and is a centred icon on Android 12+ by OS design. This overlay covers the
 * whole screen with the same full-bleed image during the load window on both
 * platforms, so the launch experience matches. It fades out — rather than
 * cutting — once the app is ready, then unmounts via `onHidden`.
 *
 * The image fills a flex container rather than being absolutely positioned:
 * on Android an absolutely-positioned `Image` with `resizeMode="cover"` and
 * only inset (top/left/right/bottom) sizing mis-scales and anchors to the top,
 * so the same code that centres correctly on iOS renders over-zoomed there.
 * A `flex: 1` child sized by its container avoids that.
 */
export function SplashScreenOverlay({ active, onHidden }: SplashScreenOverlayProps) {
  const opacity = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (active) return;
    const animation = Animated.timing(opacity, {
      toValue: 0,
      duration: FADE_OUT_DURATION_MS,
      useNativeDriver: true,
    });
    animation.start(({ finished }) => {
      if (finished) onHidden();
    });
    return () => animation.stop();
  }, [active, opacity, onHidden]);

  return (
    <Animated.View
      testID="splash-overlay"
      // Once fading out, let touches through to the app underneath.
      pointerEvents={active ? 'auto' : 'none'}
      style={[StyleSheet.absoluteFill, styles.container, { opacity }]}
    >
      <Image
        testID="splash-overlay-image"
        source={require('../assets/images/splash-icon-sportinkaart.png')}
        resizeMode="cover"
        style={styles.image}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: { backgroundColor: SPLASH_BACKGROUND },
  image: { flex: 1, width: '100%', height: '100%' },
});
