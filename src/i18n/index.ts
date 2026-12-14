import type { AppLanguage } from '@domain/types';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ar from './locales/ar.json';
import en from './locales/en.json';
import fr from './locales/fr.json';

let initialized = false;

export function initI18n(initialLanguage: AppLanguage = 'en'): typeof i18n {
  if (!initialized) {
    i18n.use(initReactI18next).init({
      resources: {
        en: { translation: en },
        fr: { translation: fr },
        ar: { translation: ar },
      },
      lng: initialLanguage,
      fallbackLng: 'en',
      interpolation: { escapeValue: false },
    });
    initialized = true;
  } else if (i18n.language !== initialLanguage) {
    void i18n.changeLanguage(initialLanguage);
  }
  return i18n;
}

export default i18n;
