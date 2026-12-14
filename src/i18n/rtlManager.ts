import type { AppLanguage } from '@domain/types';
import { reloadApp } from '@modules/bd-platform/src';
import { DevSettings, I18nManager } from 'react-native';
import i18n from './index';

export function requiresDirectionReload(targetLang: AppLanguage): boolean {
  const targetIsRtl = targetLang === 'ar';
  return I18nManager.isRTL !== targetIsRtl;
}

export async function applyLanguageAndReloadIfNeeded(
  targetLang: AppLanguage
): Promise<{ reloaded: boolean }> {
  await i18n.changeLanguage(targetLang);
  const targetIsRtl = targetLang === 'ar';
  if (I18nManager.isRTL !== targetIsRtl) {
    I18nManager.allowRTL(true);
    I18nManager.forceRTL(targetIsRtl);
    if (__DEV__) {
      DevSettings.reload();
    } else {
      await reloadApp();
    }
    return { reloaded: true };
  }
  return { reloaded: false };
}
