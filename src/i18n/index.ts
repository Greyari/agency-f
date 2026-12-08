/**
 * ============================================================================
 * @file index.ts
 * @description Inisialisasi mesin lokalisasi bilingual (`en` & `id`) menggunakan
 *              i18next, react-i18next, dan deteksi bahasa dari localStorage/browser.
 *
 * ALUR KERJA (I18N INITIALIZATION FLOW):
 * 1. Memuat kamus JSON statis `en.json` dan `id.json` secara lokal (offline-first).
 * 2. Mendeteksi preferensi bahasa dari `localStorage` atau pengaturan browser.
 * 3. Menggunakan bahasa Inggris (`en`) sebagai fallback utama bila kunci tidak ditemukan.
 * ============================================================================
 */

import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import en from './en.json'
import id from './id.json'

// ============================================================================
// 1. KONFIGURASI I18NEXT (TRANSLATION ENGINE SETUP)
// ============================================================================

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: { en: { translation: en }, id: { translation: id } },
    fallbackLng: 'en',
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator'],
      caches: ['localStorage'],
    },
  })

export default i18n
