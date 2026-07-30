import { DarkTheme, DefaultTheme, ThemeProvider } from '@react-navigation/native';
import { QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SplashScreenOverlay } from '@/components/SplashScreenOverlay';
import { FavoritesProvider } from '@/contexts/FavoritesContext';
import { LanguageProvider } from '@/contexts/LanguageContext';
import { useColorScheme } from '@/hooks/useColorScheme';
import { queryClient } from '@/lib/queryClient';

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const [appIsReady, setAppIsReady] = useState(false);
  // Kept mounted until the overlay's own fade-out finishes.
  const [splashMounted, setSplashMounted] = useState(true);
  const [loaded] = useFonts({
    SpaceMono: require('../assets/fonts/SpaceMono-Regular.ttf'),
  });

  useEffect(() => {
    SplashScreen.preventAutoHideAsync().catch(() => undefined);
  }, []);

  useEffect(() => {
    async function prepare() {
      // Wait for fonts to load
      if (!loaded) return;

      // Keep the splash visible for at least 1 second while the app warms up.
      await new Promise(resolve => setTimeout(resolve, 1000));

      setAppIsReady(true);
    }

    prepare();
  }, [loaded]);

  // Hand the native splash off to our JS overlay as soon as the tree is laid
  // out. The overlay is already mounted and opaque, so this is seamless: on
  // iOS the native full-bleed image dissolves into the same image; on Android
  // the native centred logo hands off to the full-bleed overlay.
  const onLayoutRootView = useCallback(() => {
    if (loaded) {
      SplashScreen.hideAsync().catch(() => undefined);
    }
  }, [loaded]);

  // Don't render the tree (and keep the native splash up) until fonts are ready.
  if (!loaded) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
        <QueryClientProvider client={queryClient}>
          <LanguageProvider>
            <FavoritesProvider>
              <View style={{ flex: 1 }} onLayout={onLayoutRootView}>
                <Stack
                  screenOptions={{
                    headerShown: false,
                    gestureEnabled: true,
                    gestureDirection: 'horizontal',
                  }}
                >
                  <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                  <Stack.Screen name="region" options={{ headerShown: false }} />
                  <Stack.Screen name="+not-found" />
                </Stack>
                <StatusBar style="auto" />
                {splashMounted && (
                  <SplashScreenOverlay
                    active={!appIsReady}
                    onHidden={() => setSplashMounted(false)}
                  />
                )}
              </View>
            </FavoritesProvider>
          </LanguageProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
