import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { CustomerIO } from 'customerio-reactnative';
import { useEffect } from 'react';
import 'react-native-reanimated';

import { useColorScheme } from '@/hooks/use-color-scheme';

export const unstable_settings = {
  anchor: 'index',
};

export default function RootLayout() {
  const colorScheme = useColorScheme();

  // The SDK initializes natively, so Customer.io deep links wait until the app says its router can
  // take them (Expo Router listens to Linking once mounted). Without this they wait 10 seconds and
  // then open through the system.
  useEffect(() => {
    CustomerIO.setDeepLinkRoutingReady();
  }, []);

  return (
    <ThemeProvider value={colorScheme === 'dark' ? DarkTheme : DefaultTheme}>
      <Stack>
        <Stack.Screen name="index" options={{ title: "Home", headerShown: false }} />
        <Stack.Screen name="nav-test" options={{ title: "Navigation Test" }} />
        <Stack.Screen name="inline-examples" options={{ title: "Inline Examples" }} />
        <Stack.Screen name="location" options={{ title: "Location" }} />
        <Stack.Screen name="live-activities" options={{ title: "Live Activities" }} />
      </Stack>
      <StatusBar style="auto" />
    </ThemeProvider>
  );
}
