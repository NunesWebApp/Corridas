/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import ptBR from './locales/pt-BR/translation.json';
import en from './locales/en/translation.json';
import es from './locales/es/translation.json';
import { extraPtBR, extraEn, extraEs } from './locales/extraTranslations';

export type SupportedLanguage = 'pt-BR' | 'en' | 'es';

export const LANGUAGE_STORAGE_KEY = 'corridas_de_rua_lang_v1';

export const LANGUAGE_OPTIONS: Array<{
  code: SupportedLanguage;
  short: string;
  label: string;
  flag: string;
}> = [
  { code: 'pt-BR', short: 'PT', label: 'Português', flag: '🇧🇷' },
  { code: 'en', short: 'EN', label: 'English', flag: '🇺🇸' },
  { code: 'es', short: 'ES', label: 'Español', flag: '🇪🇸' },
];

export function normalizeAppLanguage(lng?: string | null): SupportedLanguage {
  const lower = (lng || '').trim().toLowerCase();
  if (lower.startsWith('en')) return 'en';
  if (lower.startsWith('es')) return 'es';
  return 'pt-BR';
}

export function getAppLanguage(): SupportedLanguage {
  return normalizeAppLanguage(i18n.resolvedLanguage || i18n.language);
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      'pt-BR': { translation: { ...ptBR, ...extraPtBR } },
      en: { translation: { ...en, ...extraEn } },
      es: { translation: { ...es, ...extraEs } },
    },
    fallbackLng: 'pt-BR',
    supportedLngs: ['pt-BR', 'en', 'es'],
    load: 'currentOnly',
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: LANGUAGE_STORAGE_KEY,
      caches: ['localStorage'],
      convertDetectedLanguage: (lng: string) => normalizeAppLanguage(lng),
    },
    interpolation: {
      escapeValue: false,
    },
  });

const syncDocumentLanguage = (lng: string) => {
  const normalized = normalizeAppLanguage(lng);
  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalized;
    const translatedTitle = i18n.t('app.title', { lng: normalized });
    if (translatedTitle && translatedTitle !== 'app.title') {
      document.title = translatedTitle;
    }
  }
};

syncDocumentLanguage(i18n.resolvedLanguage || i18n.language || 'pt-BR');
i18n.on('languageChanged', syncDocumentLanguage);

export default i18n;
