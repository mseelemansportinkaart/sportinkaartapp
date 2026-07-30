import appJson from '../../../app.json';

/**
 * Guards the iOS splash-screen config.
 *
 * The bug this locks down: `expo-splash-screen` only renders the splash image
 * full-screen (imageView pinned to all four edges, full-resolution asset) when
 * `enableFullScreenImage_legacy: true` is passed to the *plugin*. Without it,
 * the plugin path defaults the flag to `undefined`, so the image is drawn as a
 * ~100pt logo centred on the background colour — the "not screenfilling, ugly"
 * splash. `resizeMode: 'cover'` alone does NOT fix this: it only sets
 * `scaleAspectFill` on that tiny centred box. See @expo/prebuild-config
 * getIosSplashConfig.js / InterfaceBuilder.js.
 */
type PluginEntry = string | [string, Record<string, unknown>];

describe('expo-splash-screen plugin config', () => {
  // app.json is imported as a strict literal type; treat plugins as the general
  // Expo plugin shape (name, or [name, options]) so we can look one up by name.
  const plugins = appJson.expo.plugins as unknown as PluginEntry[];
  const splashPlugin = plugins.find(
    (p): p is [string, Record<string, unknown>] =>
      Array.isArray(p) && p[0] === 'expo-splash-screen',
  );

  it('is configured as an array with an options object', () => {
    expect(splashPlugin).toBeDefined();
  });

  it('fills the screen via enableFullScreenImage_legacy', () => {
    expect(splashPlugin?.[1].enableFullScreenImage_legacy).toBe(true);
  });

  it('uses cover so the full-bleed image crops-to-fill instead of stretching', () => {
    expect(splashPlugin?.[1].resizeMode).toBe('cover');
  });

  it('points at the full-bleed splash asset', () => {
    expect(splashPlugin?.[1].image).toBe(
      './assets/images/splash-icon-sportinkaart.png',
    );
  });
});
