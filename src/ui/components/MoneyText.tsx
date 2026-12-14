import {
  convertFromTndMillimes,
  formatMinorUnits,
  getRateMicrosForCurrency,
} from '@domain/money';
import type { AppLanguage, CurrencyCode } from '@domain/types';
import React from 'react';
import { type TextStyle } from 'react-native';
import { useOptionalLedger } from '../state/LedgerContext';
import { useTheme } from '../theme/ThemeProvider';
import { LtrToken } from './LtrToken';
import { VaultAmountMask } from './PrivacyMask';

interface MoneyTextProps {
  /**
   * Amount in minor units.
   * - When `currency` is omitted, `minor` is treated as canonical TND millimes and
   *   automatically converted into the user's `defaultCurrency` for display.
   * - When `currency` is provided explicitly, `minor` is already in that currency's minor units.
   */
  minor: bigint;
  currency?: CurrencyCode;
  locale: AppLanguage;
  signed?: boolean;
  provisional?: boolean;
  tone?: 'primary' | 'positive' | 'negative' | 'warning' | 'muted';
  /** Set true only if a surface explicitly intends to stay visible during Privacy Mode. */
  allowReveal?: boolean;
  /** Larger vault capsule styling for hero balances. */
  hero?: boolean;
  style?: TextStyle;
  testID?: string;
}

export function MoneyText({
  minor,
  currency,
  locale,
  signed = false,
  provisional = false,
  tone = 'primary',
  allowReveal = false,
  hero = false,
  style,
  testID,
}: MoneyTextProps) {
  const theme = useTheme();
  const ledger = useOptionalLedger();

  const privacyHidden = Boolean(ledger?.privacyHidden) && !allowReveal;
  if (privacyHidden) {
    const resolvedSize = typeof style?.fontSize === 'number' ? style.fontSize : 16;
    return (
      <VaultAmountMask
        testID={testID}
        fontSize={resolvedSize}
        tone={tone}
        hero={hero}
      />
    );
  }

  const displayCurrency: CurrencyCode =
    currency ?? ledger?.defaultCurrency ?? 'TND';
  const displayMinor =
    currency !== undefined
      ? minor
      : convertFromTndMillimes(
          minor,
          displayCurrency,
          getRateMicrosForCurrency(displayCurrency, ledger?.fxRates)
        );

  const color =
    tone === 'positive'
      ? theme.colors.accent.primary
      : tone === 'negative'
        ? theme.colors.status.danger
        : tone === 'warning'
          ? theme.colors.status.warning
          : tone === 'muted'
            ? theme.colors.text.muted
            : theme.colors.text.primary;

  const formatted = formatMinorUnits(displayMinor, displayCurrency, locale, {
    signed,
    provisional,
  });

  return (
    <LtrToken
      testID={testID}
      style={[
        {
          color,
          fontFamily: theme.fontSemiBold,
          fontVariant: ['tabular-nums'],
        },
        style,
      ]}
    >
      {formatted}
    </LtrToken>
  );
}
