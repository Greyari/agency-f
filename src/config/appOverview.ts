/**
 * ============================================================================
 * @file appOverview.ts
 * @description Konfigurasi terpusat halaman "Panduan Aplikasi" (`AppGuidePage.tsx`),
 *              berisi pengelompokan modul PT. AST Port Agency, langkah panduan
 *              operasional, diagram alur tahapan, dan tips penggunaan aplikasi.
 *
 * ALUR KERJA (OVERVIEW CONFIG STRUCTURE):
 * 1. Menyediakan helper `pickText(text, isId)` untuk teks dwibahasa EN/ID
 *    tanpa mengubah kamus `src/i18n/*.json`.
 * 2. Memetakan rute aplikasi ke kapabilitas RBAC via `canAccessGuidePath()` agar
 *    kartu panduan otomatis menampilkan status "Dapat Diakses" / "Terkunci".
 * 3. Mendefinisikan `APP_OVERVIEW_GROUPS`, `APP_OVERVIEW_FLOWS`, dan
 *    `APP_OVERVIEW_GENERAL_TIPS` untuk seluruh modul Agency.
 * ============================================================================
 */

import type { LucideIcon } from 'lucide-react'
import {
  Anchor,
  BarChart3,
  BookOpen,
  Building,
  Calculator,
  FileCheck2,
  FileSpreadsheet,
  Globe,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  Moon,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  Ship,
  Tags,
  TrendingUp,
  UserCog,
  UserRound,
} from 'lucide-react'
import { can } from '@/store/auth'
import type { AuthUser, Role } from '@/types'

// ============================================================================
// 1. DEFINISI TIPE DATA & HELPER BAHASA (TYPES & BILINGUAL HELPERS)
// ============================================================================

/** Teks dwibahasa inline untuk modul Panduan & Tur. */
export interface BilingualText {
  en: string
  id: string
}

/** Memilih string bahasa Indonesia atau Inggris berdasarkan bahasa aktif. */
export function pickText(text: BilingualText, isId: boolean): string {
  return isId ? text.id : text.en
}

/** Langkah panduan singkat pada kartu modul. */
export interface OverviewGuide {
  id: string
  icon: LucideIcon
  title: BilingualText
  steps: BilingualText[]
  tip?: BilingualText
}

/** Definisi satu halaman/modul di katalog Panduan Aplikasi. */
export interface OverviewPageItem {
  id: string
  path: string
  icon: LucideIcon
  title: BilingualText
  purpose: BilingualText
  features: BilingualText[]
  roles: Role[]
  requiredCapability?: string
  guides?: OverviewGuide[]
}

/** Kelompok modul pada katalog Panduan Aplikasi. */
export interface OverviewGroupConfig {
  id: string
  title: BilingualText
  description: BilingualText
  badge?: BilingualText
  pages: OverviewPageItem[]
}

/** Node untuk diagram alur tahapan (`FlowDiagram`). */
export interface OverviewFlowNode {
  id: string
  icon: LucideIcon
  title: BilingualText
  description: BilingualText
  path?: string
  requiredCapability?: string
}

/** Definisi satu diagram alur proses utama. */
export interface OverviewFlowConfig {
  id: string
  title: BilingualText
  tourId?: string
  nodes: OverviewFlowNode[]
}

/** Tips umum penggunaan sistem. */
export interface OverviewGeneralTip {
  id: string
  icon: LucideIcon
  title: BilingualText
  description: BilingualText
}

// ============================================================================
// 2. PEMERIKSA HAK AKSES RUTE (CAPABILITY ACCESS CHECKER)
// ============================================================================

const PATH_CAPABILITY_MAP: Record<string, string | undefined> = {
  '/dashboard': undefined,
  '/guide': undefined,
  '/job-orders': undefined,
  '/job-orders/new': 'joborders.manage',
  '/clients': undefined,
  '/invoices': undefined,
  '/invoices/new': 'invoices.manage',
  '/reports/revenue': 'reports.view',
  '/dashboard/executive': 'reports.view',
  '/reference/vessels': undefined,
  '/reference/service-items': undefined,
  '/reference/invoice-line-categories': undefined,
  '/settings/billing': 'settings.billing',
  '/admin/users': 'users.manage',
  '/admin/roles': 'roles.manage',
  '/admin/audit': 'audit.view',
  '/account': undefined,
}

/**
 * Memeriksa apakah pengguna aktif berhak mengakses rute panduan tertentu.
 */
export function canAccessGuidePath(
  path: string,
  user: AuthUser | null,
  explicitCapability?: string,
): boolean {
  if (!user) return false
  const cap = explicitCapability ?? PATH_CAPABILITY_MAP[path]
  if (!cap) return true
  return can(user, cap)
}

// ============================================================================
// 3. KATALOG GRUP MODUL & PANDUAN HALAMAN (MODULE CATALOG)
// ============================================================================

export const APP_OVERVIEW_GROUPS: OverviewGroupConfig[] = [
  {
    id: 'overview',
    title: { en: 'Overview & Orientation', id: 'Ringkasan & Orientasi' },
    description: {
      en: 'Real-time operational snapshots and interactive application guides.',
      id: 'Ringkasan operasional real-time dan panduan interaktif penggunaan aplikasi.',
    },
    pages: [
      {
        id: 'dashboard',
        path: '/dashboard',
        icon: LayoutDashboard,
        title: { en: 'Operational Dashboard', id: 'Dasbor Operasional' },
        purpose: {
          en: 'Monitor active enquiries, attending vessels, monthly departures, uninvoiced calls, and unpaid final invoices.',
          id: 'Memantau enquiry terbuka, kapal yang sedang dilayani, keberangkatan bulan ini, job order belum ditagih, dan invoice belum lunas.',
        },
        features: [
          { en: '4 Bento KPI cards with quick navigation', id: '4 kartu KPI Bento dengan navigasi cepat' },
          { en: '7-day pipeline pill chart & billing readiness gauge', id: 'Grafik pipeline 7 hari & indikator kesiapan tagihan' },
          { en: 'Priority job orders watchlist table', id: 'Tabel pantauan prioritas job order' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
      {
        id: 'guide',
        path: '/guide',
        icon: HelpCircle,
        title: { en: 'App Guide & Interactive Tours', id: 'Panduan Aplikasi & Tur Interaktif' },
        purpose: {
          en: 'Practice Agency workflows in a safe training simulator, explore Mermaid architecture diagrams, and launch guided tours.',
          id: 'Berlatih alur kerja Agency di simulator aman, melihat diagram proses bisnis Mermaid, dan menjalankan tur terpandu.',
        },
        features: [
          { en: 'Interactive 3-tab training simulator', id: 'Simulator latihan interaktif 3 tab' },
          { en: 'Zoomable Mermaid flowcharts with SVG export', id: 'Flowchart Mermaid dengan zoom & unduh SVG' },
          { en: 'Role-filtered step-by-step guided tours', id: 'Tur langkah demi langkah sesuai peran' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
    ],
  },
  {
    id: 'operations',
    title: { en: 'Port Agency Operations', id: 'Operasional Keagenan Pelabuhan' },
    description: {
      en: 'Manage vessel calls (single or tug+barge pairs), follow-ups, job sheets, and client principals.',
      id: 'Mengelola job order kedatangan kapal (tunggal atau tug+barge), tindak lanjut, job sheet, dan data klien/principal.',
    },
    badge: { en: 'Core Ops', id: 'Inti Operasional' },
    pages: [
      {
        id: 'job-orders',
        path: '/job-orders',
        icon: Anchor,
        title: { en: 'Job Orders Board', id: 'Daftar Job Order' },
        purpose: {
          en: 'Track every vessel call from enquiry through ongoing attendance, departure, and billing status.',
          id: 'Melacak setiap panggilan kapal mulai dari enquiry, pelayanan aktif, keberangkatan, hingga status penagihan.',
        },
        features: [
          { en: 'Filter by status (Enquiry, Ongoing, Departed, Lost)', id: 'Filter status (Enquiry, Ongoing, Departed, Lost)' },
          { en: 'Tabbed detail workspace: Overview, Job Sheet, Billing', id: 'Ruang kerja detail 3 tab: Ringkasan, Job Sheet, Penagihan' },
          { en: 'Dedicated full-page Job Order & Job Sheet Item forms', id: 'Halaman form penuh untuk Job Order & Item Job Sheet' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
        guides: [
          {
            id: 'create-jo-guide',
            icon: Anchor,
            title: { en: 'Create a Tug + Barge Job Order', id: 'Membuat Job Order Tug + Barge' },
            steps: [
              { en: 'Open Job Orders and click New Job Order to open the full form page.', id: 'Buka menu Job Order lalu klik Job Order Baru untuk membuka halaman form.' },
              { en: 'Select the Primary Vessel (Tug) and optionally Secondary Vessel (Towed Barge).', id: 'Pilih Kapal Utama (Tug) dan opsional Kapal Sekunder (Tongkang/Barge).' },
              { en: 'Pick Call Type (In, Out, In & Out, Shifting) and review the auto-composed Subject.', id: 'Pilih Tipe Kunjungan (In, Out, In & Out, Shifting) dan periksa Subject otomatis.' },
              { en: 'Assign Client, ETA/ETD schedule, Marketing/Ops PIC, and Currency, then save.', id: 'Tentukan Klien, jadwal ETA/ETD, PIC Marketing/Ops, dan Mata Uang lalu simpan.' },
            ],
            tip: {
              en: 'Currency locks once the first job sheet item or invoice is added to keep calculations consistent.',
              id: 'Mata uang terkunci setelah item job sheet atau invoice pertama dibuat agar perhitungan konsisten.',
            },
          },
          {
            id: 'jobsheet-pricing-guide',
            icon: Calculator,
            title: { en: 'Add Maritime Tariff & FX Job Sheet Items', id: 'Menambah Item Tarif Maritim & Kurs Asing' },
            steps: [
              { en: 'Open a Job Order, switch to the Job Sheet tab, and click Add Item.', id: 'Buka detail Job Order, pilih tab Job Sheet, lalu klik Tambah Item.' },
              { en: 'Pick a catalog service item (e.g. PILOTAGE, PORT-DUES, ESCORT-TUG, or Hotels).', id: 'Pilih item layanan katalog (mis. PILOTAGE, PORT-DUES, ESCORT-TUG, atau Hotel).' },
              { en: 'For formula items, adjust days/trips/hours/dock days excluded and review the live formula preview.', id: 'Untuk item formula, isi hari/trip/jam/pengecualian dok dan periksa pratinjau rumus langsung.' },
              { en: 'For foreign currency costs, enter Cost Currency, Original Cost, Exchange Rate, and Handling Fee Mode (Inline vs Separate Line).', id: 'Untuk biaya mata uang asing, isi Mata Uang Biaya, Biaya Asli, Kurs, dan Mode Handling Fee (Inline / Baris Terpisah).' },
            ],
          },
        ],
      },
      {
        id: 'job-orders-new',
        path: '/job-orders/new',
        icon: Ship,
        title: { en: 'New Job Order Form', id: 'Form Job Order Baru' },
        purpose: {
          en: 'Spacious multi-section page for registering a new vessel call with tug/barge pairing and schedule details.',
          id: 'Halaman form terstruktur untuk mendaftarkan panggilan kapal baru lengkap dengan pasangan tug/barge dan jadwal.',
        },
        features: [
          { en: '5 clean form sections with unsaved-changes protection', id: '5 bagian form rapi dengan pelindung perubahan belum disimpan' },
          { en: 'Auto-composed editable Subject line for PDF invoices', id: 'Baris Subject otomatis & dapat diedit untuk PDF invoice' },
        ],
        roles: ['Admin', 'Ops'],
        requiredCapability: 'joborders.manage',
      },
      {
        id: 'clients',
        path: '/clients',
        icon: Building,
        title: { en: 'Clients & Principals', id: 'Klien & Principal' },
        purpose: {
          en: 'Maintain shipping principals, billing addresses, payment terms, fax/website contacts, and default discount percentages.',
          id: 'Mengelola data principal pelayaran, alamat penagihan, termin pembayaran, kontak fax/website, dan diskon bawaan.',
        },
        features: [
          { en: 'Default currency & payment terms per client', id: 'Mata uang & termin pembayaran bawaan per klien' },
          { en: 'Default discount % applied automatically on quotes', id: 'Persentase diskon bawaan diterapkan otomatis saat kuotasi' },
          { en: 'Slide-over detail drawer for fast inspection', id: 'Laci detail samping untuk inspeksi cepat' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
    ],
  },
  {
    id: 'billing-finance',
    title: { en: 'Billing, Proforma & Reports', id: 'Penagihan, Proforma & Laporan' },
    description: {
      en: 'Issue Proforma and Final AST invoices, deduct advances, and analyze revenue & net profit.',
      id: 'Menerbitkan Proforma dan Invoice Final AST, memotong uang muka, serta menganalisis pendapatan dan laba bersih.',
    },
    badge: { en: 'Finance', id: 'Keuangan' },
    pages: [
      {
        id: 'invoices',
        path: '/invoices',
        icon: ReceiptText,
        title: { en: 'Invoices & Proforma', id: 'Invoice & Proforma' },
        purpose: {
          en: 'Manage Proforma, Pre-Departure, and Additional invoices through Draft, Sent, Paid, Void, and Revised states.',
          id: 'Mengelola Proforma, Pre-Departure, dan Additional invoice melalui status Draf, Terkirim, Lunas, Batal, dan Revisi.',
        },
        features: [
          { en: 'Proforma invoices omit AST.INV numbering & revenue lock', id: 'Proforma tidak memakai nomor AST.INV & tidak mengunci pendapatan' },
          { en: 'Advance / Proforma deduction subtracted on Final invoices', id: 'Pemotongan Uang Muka / Proforma otomatis pada Invoice Final' },
          { en: 'AST PDF export with repeating letterhead & amount in words', id: 'Unduh PDF format AST lengkap dengan kop berulang & terbilang' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
        guides: [
          {
            id: 'proforma-to-final-guide',
            icon: FileCheck2,
            title: { en: 'Proforma to Final Invoice with Advance Deduction', id: 'Alur Proforma ke Invoice Final dengan Potongan Uang Muka' },
            steps: [
              { en: 'Click New Invoice and choose Type = Proforma to estimate upfront fees (e.g. 50% deposit).', id: 'Klik Invoice Baru lalu pilih Tipe = Proforma untuk estimasi tagihan awal (mis. deposit 50%).' },
              { en: 'Issue the Proforma — it prints PROFORMA INVOICE without burning an AST.INV sequence number.', id: 'Terbitkan Proforma — PDF mencetak PROFORMA INVOICE tanpa memakai nomor urut AST.INV.' },
              { en: 'Once the vessel departs, create a Final invoice (Pre-Departure or Additional) and select the Proforma under Less: Advance / Proforma.', id: 'Setelah kapal berangkat, buat Invoice Final dan pilih Proforma tersebut pada bagian Potongan Uang Muka / Proforma.' },
              { en: 'Review Subtotal, Less Advance, and GRAND TOTAL in the sticky summary card, then save and issue.', id: 'Periksa Subtotal, Potongan, dan GRAND TOTAL pada kartu ringkasan, lalu simpan dan terbitkan.' },
            ],
          },
        ],
      },
      {
        id: 'invoices-new',
        path: '/invoices/new',
        icon: FileSpreadsheet,
        title: { en: 'Invoice Builder Page', id: 'Halaman Pembuat Invoice' },
        purpose: {
          en: 'Two-column invoice builder with job sheet item selection, custom discount lines, proforma deduction, and live summary.',
          id: 'Halaman pembuat invoice dua kolom dengan pilihan item job sheet, baris diskon, potongan proforma, dan ringkasan langsung.',
        },
        features: [
          { en: 'Sticky live Subtotal / Less Advance / GRAND TOTAL summary', id: 'Kartu ringkasan sticky Subtotal / Potongan / GRAND TOTAL' },
          { en: 'Auto-splits separate_line handling fee items cleanly', id: 'Memecah item handling fee baris terpisah secara otomatis' },
        ],
        roles: ['Admin', 'Finance'],
        requiredCapability: 'invoices.manage',
      },
      {
        id: 'revenue-report',
        path: '/reports/revenue',
        icon: BarChart3,
        title: { en: 'Revenue & Profit Reports', id: 'Laporan Pendapatan & Laba' },
        purpose: {
          en: 'Analyze billed revenue, paid collections, costs, and profit margins by client and service category (excluding Proforma).',
          id: 'Menganalisis pendapatan tertagih, pembayaran lunas, biaya, dan margin laba per klien serta kategori (tidak termasuk Proforma).',
        },
        features: [
          { en: 'Multi-currency breakdown (USD, SGD, IDR)', id: 'Rincian multi-mata uang (USD, SGD, IDR)' },
          { en: 'Cost & profit columns gated by costs.view capability', id: 'Kolom biaya & laba dilindungi izin costs.view' },
        ],
        roles: ['Admin', 'Finance'],
        requiredCapability: 'reports.view',
      },
      {
        id: 'executive-dashboard',
        path: '/dashboard/executive',
        icon: TrendingUp,
        title: { en: 'Executive Dashboard', id: 'Dasbor Eksekutif' },
        purpose: {
          en: 'High-level management view of active job orders, unpaid final invoices, and monthly profit trends.',
          id: 'Tampilan manajemen tingkat atas untuk job order aktif, invoice belum lunas, dan tren laba bulanan.',
        },
        features: [
          { en: 'Per-currency monthly profit trend charts', id: 'Grafik tren laba bulanan per mata uang' },
          { en: 'Excludes draft & proforma invoices from unpaid totals', id: 'Mengecualikan draf & proforma dari total belum lunas' },
        ],
        roles: ['Admin', 'Finance'],
        requiredCapability: 'reports.view',
      },
    ],
  },
  {
    id: 'reference-data',
    title: { en: 'Reference Data & Quotation Tariff', id: 'Data Referensi & Tarif Kuotasi' },
    description: {
      en: 'Manage registered vessels, maritime service catalog, dated client contracts, and official Quotation PDF.',
      id: 'Mengelola daftar kapal, katalog layanan maritim, kontrak harga bertanggal per klien, dan PDF Kuotasi resmi.',
    },
    pages: [
      {
        id: 'vessels',
        path: '/reference/vessels',
        icon: Ship,
        title: { en: 'Vessels Registry', id: 'Master Kapal' },
        purpose: {
          en: 'Maintain vessel flag, GRT display text, numeric GRT (for maritime tariff formulas), LOA meters, and Foreign/Domestic trade type.',
          id: 'Menyimpan bendera kapal, teks GRT, GRT numerik (untuk rumus tarif maritim), panjang LOA, dan tipe pelayaran Foreign/Domestic.',
        },
        features: [
          { en: 'Auto-parses grt_numeric from numeric GRT inputs', id: 'Membaca grt_numeric otomatis dari input GRT' },
          { en: 'Foreign vs Domestic trade_type drives BP Batam tug tariffs', id: 'Tipe Foreign vs Domestic menentukan tarif tug BP Batam' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
      {
        id: 'service-catalog',
        path: '/reference/service-items',
        icon: Tags,
        title: { en: 'Service Catalog & General Quotation', id: 'Katalog Layanan & Kuotasi Umum' },
        purpose: {
          en: 'Configure all 7 pricing types (including 4 maritime GRT formulas), manage dated client rates, and download the General Quotation PDF.',
          id: 'Mengatur 7 tipe tarif (termasuk 4 rumus maritim berbasis GRT), mengelola harga bertanggal klien, dan mengunduh PDF General Quotation.',
        },
        features: [
          { en: 'Dedicated full-page Pricing Rules view per service item', id: 'Halaman penuh Aturan Harga khusus untuk tiap item layanan' },
          { en: 'One-click Download General Quotation (PDF)', id: 'Tombol unduh langsung PDF General Quotation resmi' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
      {
        id: 'invoice-categories',
        path: '/reference/invoice-line-categories',
        icon: ReceiptText,
        title: { en: 'Invoice Line Categories', id: 'Kategori Baris Invoice' },
        purpose: {
          en: 'Standardize billing and reporting groups (Agency Fees, Port & Navigation Dues, Crew Handling, etc.).',
          id: 'Menyeragamkan kelompok penagihan dan pelaporan (Agency Fees, Port & Navigation Dues, Crew Handling, dll.).',
        },
        features: [
          { en: 'Used across Service Catalog, Job Sheets, and Revenue Reports', id: 'Digunakan di Katalog Layanan, Job Sheet, dan Laporan Pendapatan' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
    ],
  },
  {
    id: 'administration',
    title: { en: 'Administration & Security', id: 'Administrasi & Keamanan' },
    description: {
      en: 'Configure AST company profile & OCBC NISP bank accounts, manage staff accounts, RBAC matrix, and audit logs.',
      id: 'Mengatur profil perusahaan AST & rekening bank OCBC NISP, mengelola pengguna, matriks izin RBAC, dan jejak audit.',
    },
    pages: [
      {
        id: 'billing-settings',
        path: '/settings/billing',
        icon: Landmark,
        title: { en: 'Billing & Company Settings', id: 'Pengaturan Penagihan & Perusahaan' },
        purpose: {
          en: 'Edit AST letterhead details (name, tagline, address, phone, fax, email, website) and remittance bank accounts.',
          id: 'Mengubah informasi kop surat AST (nama, tagline, alamat, telepon, fax, email, website) dan rekening bank penerima.',
        },
        features: [
          { en: 'One active default bank account per currency (USD/SGD/IDR)', id: 'Satu rekening default aktif per mata uang (USD/SGD/IDR)' },
          { en: 'Bank Location field printed directly on AST PDF invoices', id: 'Kolom Lokasi bank dicetak langsung pada PDF invoice AST' },
        ],
        roles: ['Admin'],
        requiredCapability: 'settings.billing',
      },
      {
        id: 'users',
        path: '/admin/users',
        icon: UserCog,
        title: { en: 'Users Management', id: 'Manajemen Pengguna' },
        purpose: {
          en: 'Create staff accounts, run batch actions (activate/deactivate/reset passwords), import CSVs, and inspect active sessions.',
          id: 'Membuat akun staf, aksi massal (aktifkan/nonaktifkan/reset sandi), impor CSV, dan memantau sesi login aktif.',
        },
        features: [
          { en: 'Temporary password enforcement on first sign-in', id: 'Kewajiban ganti kata sandi sementara saat login pertama' },
          { en: 'Per-user session revocation', id: 'Pencabutan sesi aktif per pengguna' },
        ],
        roles: ['Admin'],
        requiredCapability: 'users.manage',
      },
      {
        id: 'roles',
        path: '/admin/roles',
        icon: ShieldCheck,
        title: { en: 'Roles & Permissions', id: 'Peran & Hak Akses' },
        purpose: {
          en: 'Adjust capability grants across Admin, Ops, Finance, and PR roles without deploying code.',
          id: 'Mengatur izin kapabilitas untuk peran Admin, Ops, Finance, dan PR secara dinamis.',
        },
        features: [
          { en: 'Live capability matrix synced on /auth/me', id: 'Matriks kapabilitas langsung tersinkron ke /auth/me' },
        ],
        roles: ['Admin'],
        requiredCapability: 'roles.manage',
      },
      {
        id: 'audit',
        path: '/admin/audit',
        icon: ScrollText,
        title: { en: 'Audit Trail', id: 'Jejak Audit' },
        purpose: {
          en: 'Review immutable activity logs across authentication, data mutations, exports, and admin changes.',
          id: 'Meninjau catatan aktivitas menyeluruh untuk autentikasi, perubahan data, ekspor, dan administrasi.',
        },
        features: [
          { en: 'Before/after field diffs & CSV/PDF audit exports', id: 'Perbandingan nilai lama/baru serta ekspor audit CSV/PDF' },
        ],
        roles: ['Admin'],
        requiredCapability: 'audit.view',
      },
      {
        id: 'account',
        path: '/account',
        icon: UserRound,
        title: { en: 'My Account', id: 'Akun Saya' },
        purpose: {
          en: 'Update personal profile, preferred language, password, and active device sessions.',
          id: 'Memperbarui profil pribadi, bahasa pilihan, kata sandi, dan daftar sesi perangkat aktif.',
        },
        features: [
          { en: 'Revoke other logged-in browser sessions', id: 'Mengeluarkan sesi login di perangkat lain' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
    ],
  },
]

// ============================================================================
// 4. DIAGRAM ALUR TAHAPAN (STEP-BY-STEP FLOW DIAGRAMS)
// ============================================================================

export const APP_OVERVIEW_FLOWS: OverviewFlowConfig[] = [
  {
    id: 'job-order-lifecycle',
    title: {
      en: 'Flow 1: Vessel Call & Job Order Lifecycle (Single or Tug + Barge)',
      id: 'Alur 1: Siklus Panggilan Kapal & Job Order (Tunggal atau Tug + Barge)',
    },
    tourId: 'tour-ops-flow',
    nodes: [
      {
        id: 'vessels',
        icon: Ship,
        title: { en: '1. Register Vessels', id: '1. Daftarkan Kapal' },
        description: {
          en: 'Verify GRT numeric, LOA, & Foreign/Domestic trade type.',
          id: 'Pastikan GRT numerik, LOA, & tipe Foreign/Domestic.',
        },
        path: '/reference/vessels',
      },
      {
        id: 'new-jo',
        icon: Anchor,
        title: { en: '2. Create Job Order', id: '2. Buat Job Order' },
        description: {
          en: 'Pair Primary Tug + Towed Barge, set Call Type & Subject.',
          id: 'Pasangkan Tug + Barge, pilih Call Type & Subject.',
        },
        path: '/job-orders/new',
        requiredCapability: 'joborders.manage',
      },
      {
        id: 'jo-board',
        icon: BookOpen,
        title: { en: '3. Track & Follow-Up', id: '3. Pantau & Follow-Up' },
        description: {
          en: 'Log operational updates and advance Enquiry -> Ongoing -> Departed.',
          id: 'Catat tindak lanjut dan ubah status Enquiry -> Ongoing -> Departed.',
        },
        path: '/job-orders',
      },
      {
        id: 'invoice-prep',
        icon: ReceiptText,
        title: { en: '4. Hand Off to Billing', id: '4. Lanjut ke Penagihan' },
        description: {
          en: 'Job sheet ready items flow directly into Proforma / Final invoices.',
          id: 'Item job sheet siap tagih masuk ke Proforma / Invoice Final.',
        },
        path: '/invoices',
      },
    ],
  },
  {
    id: 'maritime-pricing',
    title: {
      en: 'Flow 2: Maritime Formula Tariffs & Foreign Currency Job Sheet',
      id: 'Alur 2: Tarif Rumus Maritim & Biaya Mata Uang Asing',
    },
    nodes: [
      {
        id: 'catalog',
        icon: Tags,
        title: { en: '1. Catalog & Rates', id: '1. Katalog & Tarif' },
        description: {
          en: 'Configure 7 pricing types, discounts %, & Quotation PDF.',
          id: 'Atur 7 tipe tarif, diskon %, & unduh PDF Kuotasi.',
        },
        path: '/reference/service-items',
      },
      {
        id: 'formula-calc',
        icon: Calculator,
        title: { en: '2. Formula Preview', id: '2. Pratinjau Rumus' },
        description: {
          en: 'Compute Portdues, Pilotage, VTS, & BP Batam 8-tier Tug fees.',
          id: 'Hitung Portdues, Pilotage, VTS, & 8-tier Tug BP Batam.',
        },
        path: '/job-orders',
      },
      {
        id: 'fx-split',
        icon: Globe,
        title: { en: '3. FX Cost & Handling', id: '3. Kurs Asing & Handling' },
        description: {
          en: 'Convert IDR receipts to USD & split separate_line handling fees.',
          id: 'Konversi biaya IDR ke USD & pisahkan baris handling fee.',
        },
        path: '/job-orders',
      },
    ],
  },
  {
    id: 'proforma-to-final',
    title: {
      en: 'Flow 3: Proforma Estimate -> Final Invoice & Advance Deduction',
      id: 'Alur 3: Estimasi Proforma -> Invoice Final & Potongan Uang Muka',
    },
    tourId: 'tour-finance-flow',
    nodes: [
      {
        id: 'proforma',
        icon: FileSpreadsheet,
        title: { en: '1. Issue Proforma', id: '1. Terbitkan Proforma' },
        description: {
          en: 'Prints PROFORMA INVOICE without AST.INV number or revenue lock.',
          id: 'Mencetak PROFORMA INVOICE tanpa nomor AST.INV & kunci pendapatan.',
        },
        path: '/invoices/new',
        requiredCapability: 'invoices.manage',
      },
      {
        id: 'final-deduct',
        icon: FileCheck2,
        title: { en: '2. Final w/ Less Advance', id: '2. Final + Potong Proforma' },
        description: {
          en: 'Link Proforma or enter advance_deduction -> GRAND TOTAL net.',
          id: 'Tautkan Proforma / isi uang muka -> hitung GRAND TOTAL bersih.',
        },
        path: '/invoices/new',
        requiredCapability: 'invoices.manage',
      },
      {
        id: 'revenue',
        icon: BarChart3,
        title: { en: '3. Mark Paid & Report', id: '3. Lunas & Laporan' },
        description: {
          en: 'Final paid invoices feed Executive Dashboard & Revenue Reports.',
          id: 'Invoice Final lunas masuk ke Dasbor Eksekutif & Laporan Pendapatan.',
        },
        path: '/reports/revenue',
        requiredCapability: 'reports.view',
      },
    ],
  },
]

// ============================================================================
// 5. TIPS UMUM PENGGUNAAN (GENERAL TIPS)
// ============================================================================

export const APP_OVERVIEW_GENERAL_TIPS: OverviewGeneralTip[] = [
  {
    id: 'tip-bilingual',
    icon: Globe,
    title: { en: 'Instant EN / ID Language Switch', id: 'Ganti Bahasa EN / ID Seketika' },
    description: {
      en: 'Switch between English and Bahasa Indonesia in the top header bar anytime — labels, simulator, and Mermaid flowcharts follow automatically.',
      id: 'Ganti antara Bahasa Inggris dan Indonesia di header atas kapan saja — label, simulator, dan diagram Mermaid ikut menyesuaikan.',
    },
  },
  {
    id: 'tip-theme',
    icon: Moon,
    title: { en: 'Light & Dark Mode Persistence', id: 'Mode Terang & Gelap Tersimpan' },
    description: {
      en: 'Toggle Light and Dark themes in the header; your choice is saved locally so night-shift port operations stay comfortable.',
      id: 'Ubah mode Terang dan Gelap di header; pilihan Anda tersimpan otomatis agar operasional malam tetap nyaman di mata.',
    },
  },
  {
    id: 'tip-proforma',
    icon: ReceiptText,
    title: { en: 'Proforma Safety Guard', id: 'Keamanan Proforma Invoice' },
    description: {
      en: 'Proforma invoices never consume AST.INV sequence numbers, never lock job sheet items from final billing, and never inflate recognized revenue.',
      id: 'Proforma invoice tidak memakai nomor urut AST.INV, tidak mengunci item job sheet, dan tidak masuk laporan pendapatan resmi.',
    },
  },
  {
    id: 'tip-quotation',
    icon: Tags,
    title: { en: 'Live General Quotation PDF', id: 'PDF General Quotation Langsung' },
    description: {
      en: 'Open Service Catalog to download an up-to-date PT. AST General Quotation PDF reflecting your current catalog rates and BP Batam tug tiers.',
      id: 'Buka Katalog Layanan untuk mengunduh PDF General Quotation PT. AST terbaru sesuai tarif katalog dan tabel tug BP Batam terkini.',
    },
  },
]
