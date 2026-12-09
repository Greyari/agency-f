/**
 * ============================================================================
 * @file appTours.ts
 * @description Konfigurasi deklaratif seluruh skenario Guided Tour (`driver.js`)
 *              untuk aplikasi PT. AST Port Agency beserta selector target (`data-tour`),
 *              rute halaman, filter peran, dan syarat kapabilitas.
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
      en: 'Welcome Tour — Navigation & Theme',
      id: 'Tur Pengenalan — Navigasi & Tema',
    },
    roles: ['Admin', 'Ops', 'Finance', 'PR'],
    steps: [
      {
        id: 'welcome-sidebar',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Structured Navigation Sidebar', id: 'Sidebar Navigasi Terstruktur' },
        description: {
          en: 'Modules are grouped by Overview, Operations, Billing & Finance, Reference Data, and Administration — filtered automatically by your role.',
          id: 'Menu dikelompokkan dalam Ringkasan, Operasional, Penagihan & Keuangan, Data Referensi, dan Administrasi sesuai hak akses Anda.',
        },
        side: 'right',
      },
      {
        id: 'welcome-guide-search',
        targetSelector: '[data-tour="guide-search"]',
        title: { en: 'Searchable Module Catalog', id: 'Pencarian Katalog Modul' },
        description: {
          en: 'Filter any Agency screen, maritime pricing guide, or billing workflow instantly from this search bar.',
          id: 'Cari halaman Agency, panduan tarif maritim, atau alur penagihan secara instan dari kolom pencarian ini.',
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
        title: { en: 'Always-Available Help Shortcut', id: 'Pintasan Bantuan di Header' },
        description: {
          en: 'Click this Guide button from any page whenever you want to practice in the simulator or revisit a flowchart.',
          id: 'Klik tombol Panduan ini dari halaman mana saja untuk membuka simulator latihan atau diagram alur.',
        },
        side: 'bottom',
      },
      {
        id: 'welcome-language',
        targetSelector: '[data-tour="layout-language"]',
        title: { en: 'Bilingual Switcher (EN / ID)', id: 'Sakelar Bahasa (EN / ID)' },
        description: {
          en: 'Toggle seamlessly between English and Bahasa Indonesia across menus, tables, simulator, and flowcharts.',
          id: 'Beralih antara Bahasa Inggris dan Indonesia secara instan di seluruh menu, tabel, simulator, dan flowchart.',
        },
        side: 'bottom',
      },
      {
        id: 'welcome-theme',
        targetSelector: '[data-tour="layout-theme"]',
        title: { en: 'Light & Dark Mode Toggle', id: 'Tombol Mode Terang & Gelap' },
        description: {
          en: 'Switch between warm ivory Light Mode and obsidian Dark Mode with the #C7A961 antique gold palette.',
          id: 'Ubah antara mode Terang ivory hangat dan mode Gelap obsidian dengan palet emas #C7A961.',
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
      en: 'Ops Tour — Job Orders & Tug/Barge Calls',
      id: 'Tur Ops — Job Order & Panggilan Tug/Barge',
    },
    roles: ['Admin', 'Ops', 'PR'],
    steps: [
      {
        id: 'ops-guide-card',
        targetSelector: '[data-tour="guide-card-job-orders"]',
        title: { en: 'Job Orders Module Overview', id: 'Ringkasan Modul Job Order' },
        description: {
          en: 'This card summarizes the Job Orders workspace and holds expandable guides for Tug+Barge calls and Job Sheet pricing.',
          id: 'Kartu ini merangkum ruang kerja Job Order beserta panduan panggilan Tug+Barge dan pengisian Job Sheet.',
        },
        side: 'top',
        path: '/guide',
      },
      {
        id: 'ops-board-page',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Job Orders Board', id: 'Daftar Job Order' },
        description: {
          en: 'Filter vessel calls by Enquiry, Ongoing, Departed, or Lost and click any row to open the tabbed Job Order workspace.',
          id: 'Saring panggilan kapal menurut status Enquiry, Ongoing, Departed, atau Lost lalu klik baris untuk membuka ruang kerja detail.',
        },
        side: 'right',
        path: '/job-orders',
      },
      {
        id: 'ops-new-form',
        targetSelector: '[data-tour="layout-guide"]',
        title: { en: 'Dedicated Job Order Form Page', id: 'Halaman Form Job Order Penuh' },
        description: {
          en: 'Creating or editing a Job Order now opens a clean 5-section page with Tug+Barge selection, Call Type, and auto-composed Subject.',
          id: 'Membuat atau mengubah Job Order kini membuka halaman 5 bagian yang luas lengkap dengan Tug+Barge, Call Type, dan Subject otomatis.',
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
      en: 'Finance Tour — Proforma, Final Invoices & Quotation',
      id: 'Tur Finance — Proforma, Invoice Final & Kuotasi',
    },
    roles: ['Admin', 'Finance'],
    steps: [
      {
        id: 'fin-guide-card',
        targetSelector: '[data-tour="guide-card-invoices"]',
        title: { en: 'Invoices & Proforma Guide', id: 'Panduan Invoice & Proforma' },
        description: {
          en: 'Start here to review how Proforma estimates link cleanly to Final invoices via Advance Deduction.',
          id: 'Mulai dari sini untuk memahami keterkaitan estimasi Proforma ke Invoice Final melalui potongan uang muka.',
        },
        side: 'top',
        path: '/guide',
      },
      {
        id: 'fin-invoices-list',
        targetSelector: '[data-tour="layout-sidebar"]',
        title: { en: 'Invoices & Proforma Register', id: 'Daftar Invoice & Proforma' },
        description: {
          en: 'Filter across Draft, Sent, Paid, and Void invoices, inspect revisions, and download AST PDF documents.',
          id: 'Saring invoice Draf, Terkirim, Lunas, dan Batal, lihat riwayat revisi, serta unduh PDF format AST.',
        },
        side: 'right',
        path: '/invoices',
      },
      {
        id: 'fin-invoice-builder',
        targetSelector: '[data-tour="layout-guide"]',
        title: { en: 'Full-Page Invoice Builder', id: 'Pembuat Invoice Halaman Penuh' },
        description: {
          en: 'Build Proforma or Final invoices with billable job sheet items, discounts, Less Advance/Proforma deduction, and live GRAND TOTAL summary.',
          id: 'Susun Proforma atau Invoice Final lengkap dengan item job sheet, diskon, potongan uang muka, dan ringkasan GRAND TOTAL langsung.',
        },
        side: 'bottom',
        path: '/invoices/new',
        requiredCapability: 'invoices.manage',
      },
      {
        id: 'fin-catalog-quotation',
        targetSelector: '[data-tour="layout-theme"]',
        title: { en: 'Service Catalog & Quotation PDF', id: 'Katalog Layanan & PDF Kuotasi' },
        description: {
          en: 'Manage the 7 pricing types, dated client rates, and download the official PT. AST General Quotation PDF.',
          id: 'Kelola 7 tipe tarif, harga bertanggal klien, serta unduh PDF General Quotation resmi PT. AST.',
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
          en: 'Keep PT. AST letterhead fields (tagline, phone, fax, website) and OCBC NISP USD/IDR accounts up to date.',
          id: 'Perbarui kop surat PT. AST (tagline, telepon, fax, website) serta rekening bank OCBC NISP USD/IDR.',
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
          en: 'Grant or revoke granular capabilities per role — changes take effect immediately on menu visibility and API guards.',
          id: 'Atur hak akses tiap peran secara granular — perubahan langsung berlaku pada menu dan proteksi API.',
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
          en: 'Inspect every authentication, data mutation, and admin action with before/after diffs and CSV/PDF export.',
          id: 'Periksa setiap aktivitas login, perubahan data, dan aksi admin lengkap dengan perbandingan perubahan dan ekspor CSV/PDF.',
        },
        side: 'bottom',
        path: '/admin/audit',
        requiredCapability: 'audit.view',
      },
    ],
  },
]
