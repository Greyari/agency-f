/**
 * ============================================================================
 * @file appTours.ts
 * @description Konfigurasi deklaratif seluruh skenario Guided Tour (`driver.js`)
 *              untuk aplikasi PT. AST Port Agency Phase 5 (Option B) beserta
 *              selector target (`data-tour`), rute halaman, dan kapabilitas.
 * ============================================================================
 */

import type { BilingualText } from '@/config/appOverview'
import type { Role } from '@/types'

// ============================================================================
// 1. DEFINISI TIPE DATA TUR (TOUR TYPES)
// ============================================================================

export type TourSide = 'top' | 'right' | 'bottom' | 'left'

/** Satu langkah sorotan dalam tur interaktif `driver.js`. */
export interface TourStep {
  id: string
  targetSelector: string
  title: BilingualText
  description: BilingualText
  side?: TourSide
  path?: string
  requiredCapability?: string
}

/** Definisi satu paket tur yang muncul di pemilih Panduan Aplikasi. */
export interface TourConfig {
  id: string
  title: BilingualText
  steps: TourStep[]
  roles: Role[]
}

// ============================================================================
// 2. DAFTAR TUR PANDUAN APLIKASI (APP TOURS)
// ============================================================================

export const APP_TOURS: TourConfig[] = [
  {
    id: 'tour-welcome',
    title: {
      en: 'Welcome Tour — Navigation & Monochrome UI',
      id: 'Tur Pengenalan — Navigasi & Tampilan Monokrom',
    },
    roles: ['Admin', 'Ops', 'Finance', 'PR'],
    steps: [
      {
        id: 'welcome-sidebar',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Vessel-Centered Navigation', id: 'Navigasi Berpusat pada Kapal' },
        description: {
          en: 'Modules are organized cleanly into Overview, Operations (Vessel Calls), Fleet & Companies, Billing & Tariffs, and Administration.',
          id: 'Menu dikelompokkan dalam Ringkasan, Operasional (Kunjungan Kapal), Armada & Perusahaan, Penagihan & Tarif, serta Administrasi.',
        },
        side: 'right',
      },
      {
        id: 'welcome-guide-search',
        targetSelector: '[data-tour="guide-search"]',
        title: { en: 'Searchable Module Catalog', id: 'Pencarian Katalog Modul' },
        description: {
          en: 'Search any Vessel Call, Live Billing Sheet, Crew Roster, Installment, or Tariff Menu guide right here.',
          id: 'Cari panduan Kunjungan Kapal, Live Billing Sheet, Daftar Kru, Cicilan, atau Daftar Tarif langsung di sini.',
        },
        side: 'bottom',
        path: '/guide',
      },
      {
        id: 'welcome-guide-jump',
        targetSelector: '[data-tour="guide-jump-nav"]',
        title: { en: 'Quick Section Jump', id: 'Navigasi Cepat Bagian Panduan' },
        description: {
          en: 'Jump straight to the Interactive Simulator, Mermaid Business Flowcharts, Step Flows, or Module Catalog.',
          id: 'Lompat langsung ke Simulator Interaktif, Flowchart Mermaid, Alur Tahapan, atau Katalog Modul.',
        },
        side: 'bottom',
        path: '/guide',
      },
      {
        id: 'welcome-header-guide',
        targetSelector: '[data-tour="layout-guide"]',
        title: { en: 'Always-Available Guide Shortcut', id: 'Pintasan Panduan di Header' },
        description: {
          en: 'Return to the simulator or business flowcharts from any page using this Guide button.',
          id: 'Kembali ke simulator atau diagram alur bisnis dari halaman mana pun lewat tombol Panduan ini.',
        },
        side: 'bottom',
      },
      {
        id: 'welcome-language',
        targetSelector: '[data-tour="layout-language"]',
        title: { en: 'Bilingual Switcher (EN / ID)', id: 'Sakelar Bahasa (EN / ID)' },
        description: {
          en: 'Switch seamlessly between English and Bahasa Indonesia across menus, tables, simulator, and flowcharts.',
          id: 'Beralih antara Bahasa Inggris dan Indonesia secara instan di seluruh menu, tabel, simulator, dan flowchart.',
        },
        side: 'bottom',
      },
      {
        id: 'welcome-theme',
        targetSelector: '[data-tour="layout-theme"]',
        title: { en: 'Light & Dark Mode Toggle', id: 'Tombol Mode Terang & Gelap' },
        description: {
          en: 'Toggle between crisp monochrome Light Mode and deep zinc Dark Mode.',
          id: 'Ubah antara mode Terang monokrom bersih dan mode Gelap zinc.',
        },
        side: 'bottom',
      },
      {
        id: 'welcome-profile',
        targetSelector: '[data-tour="layout-profile"]',
        title: { en: 'Account & Security Menu', id: 'Menu Akun & Keamanan' },
        description: {
          en: 'Open My Account, change your password, inspect active device sessions, or sign out safely here.',
          id: 'Buka Akun Saya, ganti kata sandi, cek sesi perangkat aktif, atau keluar dengan aman dari sini.',
        },
        side: 'right',
      },
    ],
  },
  {
    id: 'tour-ops-flow',
    title: {
      en: 'Ops Tour — Vessel Calls, Crew Roster & Live Billing Sheet',
      id: 'Tur Ops — Kunjungan Kapal, Daftar Kru & Live Billing Sheet',
    },
    roles: ['Admin', 'Ops', 'PR'],
    steps: [
      {
        id: 'ops-guide-card',
        targetSelector: '[data-tour="guide-card-job-orders"]',
        title: { en: 'Vessel Calls & Live Billing Overview', id: 'Ringkasan Kunjungan & Billing Sheet' },
        description: {
          en: 'Learn how 1-Vessel / 2-Vessel Tug+Barge calls, Crew Roster batch lines, yellow revision highlights, and 1-click sync work together.',
          id: 'Pelajari cara panggilan 1 Kapal / 2 Kapal Tug+Barge, baris kru massal, sorotan kuning revisi, dan sinkron 1-klik bekerja.',
        },
        side: 'top',
        path: '/guide',
      },
      {
        id: 'ops-vessels-page',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Vessels & Default Company Link', id: 'Kapal & Perusahaan Default' },
        description: {
          en: 'Link each Vessel to its default Bill To company and click any Vessel to view full Visit & Invoice History.',
          id: 'Hubungkan tiap Kapal ke perusahaan Bill To default dan klik Kapal untuk melihat Riwayat Kunjungan & Invoice.',
        },
        side: 'right',
        path: '/reference/vessels',
      },
      {
        id: 'ops-board-page',
        targetSelector: '[data-tour="layout-guide"]',
        title: { en: 'Vessel Calls Board', id: 'Daftar Kunjungan Kapal' },
        description: {
          en: 'Filter across Enquiry, Appointed, Ongoing, Departed, and Lost calls, then open any call for the 1-Screen Live Billing Sheet.',
          id: 'Saring panggilan Enquiry, Appointed, Ongoing, Departed, dan Lost, lalu buka untuk mengelola Live Billing Sheet 1-Layar.',
        },
        side: 'bottom',
        path: '/job-orders',
      },
      {
        id: 'ops-new-form',
        targetSelector: '[data-tour="layout-theme"]',
        title: { en: '1-Vessel vs 2-Vessel (Tug + Barge) Form', id: 'Form 1 Kapal vs 2 Kapal (Tug + Barge)' },
        description: {
          en: 'Switch cleanly between 1 Vessel and 2 Vessels (Tug + Barge) with combined GR (Gross Ton) and auto-filled Bill To company.',
          id: 'Pilih antara 1 Kapal dan 2 Kapal (Tug + Barge) dengan total GR (Gross Ton) dan pengisian Bill To otomatis.',
        },
        side: 'bottom',
        path: '/job-orders/new',
        requiredCapability: 'joborders.manage',
      },
    ],
  },
  {
    id: 'tour-finance-flow',
    title: {
      en: 'Finance Tour — Invoices, Installments & 3-Section Tariff Menu',
      id: 'Tur Finance — Invoice, Cicilan & Daftar Tarif 3 Bagian',
    },
    roles: ['Admin', 'Finance'],
    steps: [
      {
        id: 'fin-guide-card',
        targetSelector: '[data-tour="guide-card-invoices"]',
        title: { en: 'Invoices & Installment Payments', id: 'Invoice & Pembayaran Bertahap' },
        description: {
          en: 'Review how Proforma estimates, Final invoices, and multi-installment partial payments (50%/50% DP or 3+ parts) stay tracked.',
          id: 'Pahami cara Proforma, Invoice Final, dan pembayaran bertahap (DP 50%/50% atau 3+ termin) tercatat rapi.',
        },
        side: 'top',
        path: '/guide',
      },
      {
        id: 'fin-invoices-list',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Invoices & Proforma Register', id: 'Daftar Invoice & Proforma' },
        description: {
          en: 'Inspect Draft, Sent, Paid, and Void invoices, open Installment Payments Ledger, and download AST PDFs.',
          id: 'Periksa invoice Draf, Terkirim, Lunas, dan Batal, buka Buku Besar Cicilan, serta unduh PDF AST.',
        },
        side: 'right',
        path: '/invoices',
      },
      {
        id: 'fin-tariff-menu',
        targetSelector: '[data-tour="layout-theme"]',
        title: { en: '3-Section Quotation Tariff Menu', id: 'Daftar Tarif 3 Bagian Kuotasi' },
        description: {
          en: 'Browse tariffs organized into Sections I, II, and III with GR (Gross Ton) formulas and download the General Quotation PDF.',
          id: 'Kelola tarif dalam Bagian I, II, dan III dengan rumus GR (Gross Ton) serta unduh PDF General Quotation.',
        },
        side: 'bottom',
        path: '/reference/service-items',
      },
    ],
  },
  {
    id: 'tour-admin-setup',
    title: {
      en: 'Admin Tour — Settings, Users, Roles & Audit',
      id: 'Tur Admin — Pengaturan, Pengguna, Peran & Audit',
    },
    roles: ['Admin'],
    steps: [
      {
        id: 'admin-billing',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Company Profile & Bank Accounts', id: 'Profil Perusahaan & Rekening Bank' },
        description: {
          en: 'Keep PT. AST letterhead fields and OCBC NISP USD/IDR bank accounts up to date.',
          id: 'Perbarui kop surat PT. AST serta rekening bank OCBC NISP USD/IDR.',
        },
        side: 'right',
        path: '/settings/billing',
        requiredCapability: 'settings.billing',
      },
      {
        id: 'admin-users',
        targetSelector: '[data-tour="layout-guide"]',
        title: { en: 'Users & Active Sessions', id: 'Pengguna & Sesi Aktif' },
        description: {
          en: 'Manage staff accounts, CSV imports, batch password resets, and active session revocations.',
          id: 'Kelola akun staf, impor CSV, reset kata sandi massal, dan pencabutan sesi aktif.',
        },
        side: 'bottom',
        path: '/admin/users',
        requiredCapability: 'users.manage',
      },
      {
        id: 'admin-roles',
        targetSelector: '[data-tour="layout-language"]',
        title: { en: 'Dynamic Roles & Capabilities Matrix', id: 'Matriks Peran & Kapabilitas Dinamis' },
        description: {
          en: 'Grant or revoke granular capabilities per role — changes take effect immediately.',
          id: 'Atur hak akses tiap peran secara granular — perubahan langsung berlaku.',
        },
        side: 'bottom',
        path: '/admin/roles',
        requiredCapability: 'roles.manage',
      },
      {
        id: 'admin-audit',
        targetSelector: '[data-tour="layout-theme"]',
        title: { en: 'Audit Trail & Retention', id: 'Jejak Audit & Retensi' },
        description: {
          en: 'Inspect every authentication, data mutation, and admin action with before/after diffs.',
          id: 'Periksa setiap aktivitas login, perubahan data, dan aksi admin lengkap dengan perbandingan perubahan.',
        },
        side: 'bottom',
        path: '/admin/audit',
        requiredCapability: 'audit.view',
      },
    ],
  },
]
