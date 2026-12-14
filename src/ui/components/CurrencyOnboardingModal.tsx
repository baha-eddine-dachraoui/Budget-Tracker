import type { CurrencyCode } from '@domain/types';
import { feedback } from '@infra/feedback/feedbackEngine';
import { Check, Coins } from 'lucide-react-native';
import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/ThemeProvider';
import { PALETTE, SHADOWS } from '../theme/tokens';
import { ScalePressable } from './MotionPrimitives';

interface CurrencyOnboardingModalProps {
  visible: boolean;
  initialCurrency?: CurrencyCode;
  onConfirm: (currency: CurrencyCode) => Promise<void> | void;
}

const CURRENCY_OPTIONS: Array<{
  code: CurrencyCode;
  symbol: string;
  nameKey: string;
  exampleKey: string;
}> = [
  {
    code: 'TND',
    symbol: 'DT',
    nameKey: 'currencyOnboarding.tndName',
    exampleKey: 'currencyOnboarding.tndExample',
  },
  {
    code: 'USD',
    symbol: '$',
    nameKey: 'currencyOnboarding.usdName',
    exampleKey: 'currencyOnboarding.usdExample',
  },
  {
    code: 'EUR',
    symbol: '€',
    nameKey: 'currencyOnboarding.eurName',
    exampleKey: 'currencyOnboarding.eurExample',
  },
];

export function CurrencyOnboardingModal({
  visible,
  initialCurrency = 'TND',
  onConfirm,
}: CurrencyOnboardingModalProps) {
  const { t } = useTranslation();
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const [selected, setSelected] = useState<CurrencyCode>(initialCurrency);
  const [saving, setSaving] = useState(false);

  const handleConfirm = async () => {
    if (saving) return;
    setSaving(true);
    try {
      feedback.confirm();
      await onConfirm(selected);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="fade"
      presentationStyle="fullScreen"
      onRequestClose={() => {
        // Explicit first-time currency selection required
      }}
    >
      <View
        testID="currency-onboarding-modal"
        style={[
          styles.root,
          {
            backgroundColor: theme.colors.surface.canvas,
            paddingTop: Math.max(insets.top + 28, 52),
            paddingBottom: Math.max(insets.bottom + 24, 34),
          },
        ]}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg
            width="100%"
            height="100%"
            viewBox="0 0 400 840"
            preserveAspectRatio="xMidYMid slice"
          >
            <Defs>
              <RadialGradient id="currencyAura" cx="50%" cy="18%" rx="68%" ry="36%">
                <Stop offset="0%" stopColor={PALETTE.neonGreen} stopOpacity="0.18" />
                <Stop offset="55%" stopColor={PALETTE.forestGreen} stopOpacity="0.06" />
                <Stop offset="100%" stopColor={PALETTE.obsidian} stopOpacity="0" />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="400" height="840" fill="url(#currencyAura)" />
          </Svg>
        </View>

        <View style={styles.headerBlock}>
          <View
            style={[
              styles.emblem,
              SHADOWS.accentGlow,
              {
                backgroundColor: theme.colors.glow.greenSoft,
                borderColor: theme.colors.border.glowGreen,
              },
            ]}
          >
            <Coins size={30} color={theme.colors.accent.primary} strokeWidth={2.2} />
          </View>

          <Text
            style={{
              color: theme.colors.accent.primary,
              fontFamily: theme.fontBold,
              fontSize: 12,
              letterSpacing: 1.6,
              textAlign: 'center',
            }}
          >
            {t('currencyOnboarding.eyebrow')}
          </Text>

          <Text
            style={{
              color: theme.colors.text.primary,
              fontFamily: theme.fontBold,
              fontSize: 27,
              letterSpacing: -0.5,
              textAlign: 'center',
            }}
          >
            {t('currencyOnboarding.title')}
          </Text>

          <Text
            style={{
              color: theme.colors.text.muted,
              fontFamily: theme.fontRegular,
              fontSize: 14,
              lineHeight: 21,
              textAlign: 'center',
              maxWidth: 320,
            }}
          >
            {t('currencyOnboarding.subtitle')}
          </Text>
        </View>

        <View style={styles.optionsList}>
          {CURRENCY_OPTIONS.map((opt) => {
            const active = selected === opt.code;
            return (
              <ScalePressable
                key={opt.code}
                testID={`onboarding-currency-${opt.code}`}
                haptic="select"
                scaleTo={0.98}
                onPress={() => setSelected(opt.code)}
                style={[
                  styles.optionCard,
                  active && SHADOWS.cardGlowGreen,
                  {
                    backgroundColor: active
                      ? 'rgba(93, 214, 44, 0.10)'
                      : theme.colors.surface.elevated,
                    borderColor: active
                      ? theme.colors.accent.primary
                      : theme.colors.border.hairline,
                  },
                ]}
              >
                <View
                  style={[
                    styles.symbolTile,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.surface.inset,
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.hairline,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active
                        ? theme.colors.text.onAccent
                        : theme.colors.text.primary,
                      fontFamily: theme.fontBold,
                      fontSize: 18,
                    }}
                  >
                    {opt.symbol}
                  </Text>
                </View>

                <View style={styles.optionBody}>
                  <View style={styles.optionTitleRow}>
                    <Text
                      style={{
                        color: theme.colors.text.primary,
                        fontFamily: theme.fontBold,
                        fontSize: 18,
                      }}
                    >
                      {opt.code}
                    </Text>
                    <Text
                      style={{
                        color: theme.colors.text.muted,
                        fontFamily: theme.fontMedium,
                        fontSize: 14,
                      }}
                    >
                      · {t(opt.nameKey)}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: active
                        ? theme.colors.accent.bright
                        : theme.colors.text.muted,
                      fontFamily: theme.fontMedium,
                      fontSize: 13,
                    }}
                  >
                    {t(opt.exampleKey)}
                  </Text>
                </View>

                <View
                  style={[
                    styles.radioCircle,
                    {
                      backgroundColor: active
                        ? theme.colors.accent.primary
                        : 'transparent',
                      borderColor: active
                        ? theme.colors.accent.primary
                        : theme.colors.border.interactive,
                    },
                  ]}
                >
                  {active ? (
                    <Check
                      size={15}
                      color={theme.colors.text.onAccent}
                      strokeWidth={3}
                    />
                  ) : null}
                </View>
              </ScalePressable>
            );
          })}
        </View>

        <ScalePressable
          testID="onboarding-currency-confirm-btn"
          haptic="none"
          disabled={saving}
          onPress={() => void handleConfirm()}
          style={[
            styles.confirmBtn,
            SHADOWS.accentGlow,
            {
              backgroundColor: theme.colors.accent.primary,
              opacity: saving ? 0.65 : 1,
            },
          ]}
        >
          <Text
            style={{
              color: theme.colors.text.onAccent,
              fontFamily: theme.fontBold,
              fontSize: 16,
            }}
          >
            {t('currencyOnboarding.continueBtn', { currency: selected })}
          </Text>
        </ScalePressable>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    paddingHorizontal: 22,
    justifyContent: 'space-between',
  },
  headerBlock: {
    alignItems: 'center',
    gap: 10,
  },
  emblem: {
    width: 68,
    height: 68,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },
  optionsList: {
    gap: 12,
  },
  optionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    padding: 16,
    borderRadius: 20,
    borderWidth: 1.5,
  },
  symbolTile: {
    width: 50,
    height: 50,
    borderRadius: 15,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionBody: {
    flex: 1,
    gap: 3,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  radioCircle: {
    width: 26,
    height: 26,
    borderRadius: 999,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtn: {
    borderRadius: 16,
    minHeight: 56,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
