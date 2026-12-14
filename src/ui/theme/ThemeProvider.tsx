import type { AppLanguage } from '@domain/types';
import React, { createContext, useContext } from 'react';
import { RADII, SEMANTIC_TOKENS, SPACING } from './tokens';

export interface ThemeValue {
  colors: typeof SEMANTIC_TOKENS;
  spacing: typeof SPACING;
  radii: typeof RADII;
  fontRegular: string;
  fontMedium: string;
  fontSemiBold: string;
  fontBold: string;
}

const ThemeContext = createContext<ThemeValue | null>(null);

export function ThemeProvider({
  language,
  children,
}: {
  language: AppLanguage;
  children: React.ReactNode;
}) {
  const isArabic = language === 'ar';
  const value: ThemeValue = {
    colors: SEMANTIC_TOKENS,
    spacing: SPACING,
    radii: RADII,
    fontRegular: isArabic ? 'IBMPlexSansArabic_400Regular' : 'IBMPlexSans_400Regular',
    fontMedium: isArabic ? 'IBMPlexSansArabic_500Medium' : 'IBMPlexSans_500Medium',
    fontSemiBold: isArabic ? 'IBMPlexSansArabic_600SemiBold' : 'IBMPlexSans_600SemiBold',
    fontBold: isArabic ? 'IBMPlexSansArabic_700Bold' : 'IBMPlexSans_700Bold',
  };

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    return {
      colors: SEMANTIC_TOKENS,
      spacing: SPACING,
      radii: RADII,
      fontRegular: 'IBMPlexSans_400Regular',
      fontMedium: 'IBMPlexSans_500Medium',
      fontSemiBold: 'IBMPlexSans_600SemiBold',
      fontBold: 'IBMPlexSans_700Bold',
    };
  }
  return ctx;
}
