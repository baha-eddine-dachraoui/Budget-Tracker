import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
  IBMPlexSans_700Bold,
  useFonts as useLatinFonts,
} from '@expo-google-fonts/ibm-plex-sans';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
  useFonts as useArabicFonts,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { initI18n } from '@i18n/index';
import { CurrencyOnboardingModal } from '@ui/components/CurrencyOnboardingModal';
import { PinLockGate, PinPadModal } from '@ui/components/PinLockGate';
import { VaultIntroSplash } from '@ui/components/VaultIntroSplash';
import { LedgerProvider, useLedger } from '@ui/state/LedgerContext';
import { ThemeProvider } from '@ui/theme/ThemeProvider';
import { PALETTE } from '@ui/theme/tokens';
import * as Notifications from 'expo-notifications';
import { Stack, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';

initI18n('en');

function AppShell({ fontsReady }: { fontsReady: boolean }) {
  const { t } = useTranslation();
  const router = useRouter();
  const {
    ready,
    recoveryMode,
    settings,
    defaultCurrency,
    privacyPinPrompt,
    confirmPrivacyPinVerified,
    dismissPrivacyPinPrompt,
    saveSettings,
    setMcpLockPaused,
  } = useLedger();
  const [introDone, setIntroDone] = useState(false);

  const appReady = fontsReady && ready;
  const needsCurrencyOnboarding =
    appReady && introDone && !recoveryMode && !settings.currencyOnboarded;

  useEffect(() => {
    if (ready && recoveryMode) {
      router.replace('/recovery');
    }
  }, [ready, recoveryMode, router]);

  useEffect(() => {
    const sub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as
        | { kind?: string; billId?: string }
        | undefined;
      if (data?.kind === 'recurring_bill' && data.billId) {
        router.push({ pathname: '/(tabs)/alerts', params: { payBillId: data.billId } });
      }
    });
    return () => sub.remove();
  }, [router]);

  return (
    <View style={styles.root}>
      <StatusBar style="light" />
      {appReady ? (
        <ThemeProvider language={settings.language}>
          <PinLockGate onLockStateChange={setMcpLockPaused}>
            <Stack
              screenOptions={{
                headerStyle: { backgroundColor: PALETTE.obsidian },
                headerTintColor: PALETTE.offWhite,
                contentStyle: { backgroundColor: PALETTE.obsidian },
                headerShadowVisible: false,
                animation: 'slide_from_right',
                animationDuration: 260,
              }}
            >
              <Stack.Screen
                name="(tabs)"
                options={{ headerShown: false, title: t('common.back') }}
              />
              <Stack.Screen
                name="project/[id]"
                options={{ title: '', headerBackTitle: t('common.back') }}
              />
              <Stack.Screen
                name="transaction/[id]"
                options={{ title: '', headerBackTitle: t('common.back') }}
              />
              <Stack.Screen name="recovery" options={{ headerShown: false }} />
            </Stack>

            <CurrencyOnboardingModal
              visible={needsCurrencyOnboarding}
              initialCurrency={defaultCurrency}
              onConfirm={async (chosen) => {
                await saveSettings({
                  defaultCurrency: chosen,
                  currencyOnboarded: true,
                });
              }}
            />

            <PinPadModal
              visible={privacyPinPrompt.visible}
              mode="verify"
              titleOverride={
                privacyPinPrompt.targetHidden
                  ? t('privacy.pinHideTitle')
                  : t('privacy.pinRevealTitle')
              }
              subtitleOverride={
                privacyPinPrompt.targetHidden
                  ? t('privacy.pinHideSubtitle')
                  : t('privacy.pinRevealSubtitle')
              }
              onClose={dismissPrivacyPinPrompt}
              onSuccess={() => {
                void confirmPrivacyPinVerified();
              }}
            />
          </PinLockGate>
        </ThemeProvider>
      ) : null}

      {!introDone ? (
        <VaultIntroSplash
          appReady={appReady}
          onFinished={() => setIntroDone(true)}
        />
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const [latinLoaded] = useLatinFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
    IBMPlexSans_700Bold,
  });
  const [arabicLoaded] = useArabicFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });

  const fontsReady = latinLoaded && arabicLoaded;

  return (
    <GestureHandlerRootView style={styles.root}>
      <SafeAreaProvider>
        <LedgerProvider>
          <AppShell fontsReady={fontsReady} />
        </LedgerProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: PALETTE.obsidian },
});
