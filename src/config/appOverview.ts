/**
 * ============================================================================
 * @file appOverview.ts
 * @description Konfigurasi terpusat halaman "Panduan Aplikasi" (`AppGuidePage.tsx`),
 *              berisi pengelompokan modul PT. AST Port Agency (Option B: berpusat
 *              pada Kapal & Penagihan Langsung), langkah panduan operasional,
 *              diagram alur tahapan, dan tips penggunaan aplikasi.
 *
 * ALUR KERJA (OVERVIEW CONFIG STRUCTURE):
 * 1. Menyediakan helper `pickText(text, isId)` untuk teks dwibahasa EN/ID.
 * 2. Memetakan rute aplikasi ke kapabilitas RBAC via `canAccessGuidePath()`.
 * 3. Mendefinisikan `APP_OVERVIEW_GROUPS`, `APP_OVERVIEW_FLOWS`, dan
 *    `APP_OVERVIEW_GENERAL_TIPS` sesuai alur kerja Phase 5.
 * ============================================================================
 */

import type { LucideIcon } from 'lucide-react'
import {
  Anchor,
  BookOpen,
  Building,
  Calculator,
  FileCheck2,
  FileSpreadsheet,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  Moon,
  Network,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  Ship,
  Tags,
  UserCog,
  UserRound,
  Users,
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
  '/billing-canvas': undefined,
  '/job-orders/new': 'joborders.manage',
  '/reference/vessels': undefined,
  '/clients': undefined,
  '/invoices': undefined,
  '/invoices/new': 'invoices.manage',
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
      en: 'Lean operational snapshots and interactive application guides.',
      id: 'Ringkasan operasional harian dan panduan interaktif penggunaan aplikasi.',
    },
    pages: [
      {
        id: 'dashboard',
        path: '/dashboard',
        icon: LayoutDashboard,
        title: { en: 'Operational Dashboard', id: 'Dasbor Operasional' },
        purpose: {
          en: 'Monitor open enquiries, appointed calls, vessels attending, monthly departures, uninvoiced calls, and unpaid bills.',
          id: 'Memantau enquiry terbuka, panggilan appointed, kapal sedang dilayani, keberangkatan bulan ini, dan tagihan belum lunas.',
        },
        features: [
          { en: 'Operational KPI cards covering enquiry -> appointed -> ongoing -> departed', id: 'Kartu KPI operasional enquiry -> appointed -> ongoing -> departed' },
          { en: '7-day vessel call pipeline & billing readiness gauge', id: 'Pipeline panggilan 7 hari & indikator kesiapan tagihan' },
          { en: 'Priority vessel calls watchlist table', id: 'Tabel pantauan prioritas panggilan kapal' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
      {
        id: 'guide',
        path: '/guide',
        icon: HelpCircle,
        title: { en: 'App Guide & Interactive Tours', id: 'Panduan Aplikasi & Tur Interaktif' },
        purpose: {
          en: 'Practice Vessel Call, 1-Screen Live Billing Sheet, Crew Roster, and Installment workflows in a safe training simulator.',
          id: 'Berlatih alur Panggilan Kapal, Live Billing Sheet 1-Layar, Daftar Kru, dan Pembayaran Bertahap di simulator aman.',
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
    title: { en: 'Operations & Live Billing Sheet', id: 'Operasional & Live Billing Sheet' },
    description: {
      en: 'Manage vessel calls (1 Vessel or 2-Vessel Tug+Barge), crew rosters, reorderable billing rows with yellow revision diff, and attachments.',
      id: 'Mengelola panggilan kapal (1 Kapal atau 2 Kapal Tug+Barge), daftar kru, baris tagihan urut ulang dengan sorotan revisi kuning, dan lampiran.',
    },
    badge: { en: 'Core Ops', id: 'Inti Operasional' },
    pages: [
      {
        id: 'job-orders',
        path: '/job-orders',
        icon: Anchor,
        title: { en: 'Vessel Calls (Job Orders)', id: 'Kunjungan Kapal (Job Order)' },
        purpose: {
          en: 'Track vessel calls across Enquiry -> Appointed -> Ongoing -> Departed and manage the 1-Screen Live Billing Sheet.',
          id: 'Melacak kunjungan kapal melalui Enquiry -> Appointed -> Ongoing -> Departed dan mengelola Live Billing Sheet 1-Layar.',
        },
        features: [
          { en: '1-click Mark Appointed + Ongoing / Departed transitions', id: 'Tombol 1-klik Mark Appointed + transisi Ongoing / Departed' },
          { en: '1-Screen Live Billing Sheet: reorder rows, GR (Gross Ton) formulas, yellow revision diff, & Sync Revision', id: 'Live Billing Sheet 1-Layar: urutkan baris, rumus GR (Gross Ton), sorotan kuning revisi, & Sinkron Revisi' },
          { en: 'Call Crew Roster + multi-select crew batch line generator & attachment previewer', id: 'Daftar Kru Panggilan + tambah baris massal per kru & pratinjau lampiran' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
        guides: [
          {
            id: 'create-jo-guide',
            icon: Anchor,
            title: { en: 'Create a 1-Vessel or Tug + Barge Call', id: 'Membuat Panggilan 1 Kapal atau Tug + Barge' },
            steps: [
              { en: 'Open Vessel Calls and click New Call to open the dedicated form.', id: 'Buka Kunjungan Kapal lalu klik Panggilan Baru.' },
              { en: 'Choose [ 1 Vessel ] or [ 2 Vessels (Tug + Barge) ] — combined GR (Gross Ton) computes automatically.', id: 'Pilih mode [ 1 Kapal ] atau [ 2 Kapal (Tug + Barge) ] — total GR (Gross Ton) dihitung otomatis.' },
              { en: 'Picking a Vessel auto-fills Companies (Bill To) To & Attn from its default company (still editable per call).', id: 'Memilih Kapal otomatis mengisi Companies (Bill To) To & Attn dari perusahaan default kapal.' },
              { en: 'Advance the call to Appointed with 1 click once AST is nominated, then build the Live Billing Sheet.', id: 'Ubah status ke Appointed dengan 1 klik setelah AST ditunjuk, lalu susun Live Billing Sheet.' },
            ],
          },
          {
            id: 'live-sheet-guide',
            icon: Calculator,
            title: { en: '1-Screen Live Billing Sheet, Crew Batch & Yellow Diff', id: 'Live Billing Sheet 1-Layar, Batch Kru & Sorotan Kuning' },
            steps: [
              { en: 'Record crew once in the Crew Roster tab, then use Crew Quick-Add in Live Billing Sheet to generate rows for multiple crew at once.', id: 'Catat kru sekali di tab Daftar Kru, lalu gunakan Tambah Cepat Kru di Live Billing Sheet untuk membuat banyak baris sekaligus.' },
              { en: 'Use Move Up/Down arrows to set exact PDF row order (sort_order).', id: 'Gunakan tombol panah Naik/Turun untuk mengatur urutan baris PDF (sort_order).' },
              { en: 'Rows added or edited since the last issued revision appear highlighted in yellow on web UI only.', id: 'Baris baru atau yang diubah sejak revisi terbit terakhir otomatis disorot kuning di web saja.' },
              { en: 'Click Sync & Save Revision to create or update the draft invoice and download the AST PDF.', id: 'Klik Sinkron & Simpan Revisi untuk membuat/memperbarui draf invoice dan mengunduh PDF AST.' },
            ],
          },
        ],
      },
      {
        id: 'billing-canvas',
        path: '/billing-canvas',
        icon: Network,
        title: { en: 'Billing Canvas Workspace', id: 'Ruang Kerja Kanvas Tagihan' },
        purpose: {
          en: 'Infinite React Flow canvas connecting Master Vessel & FX Rate, ordered Excel-like billing blocks, interactive formula chips (multiplier %, deductions), and linked invoice revisions.',
          id: 'Kanvas tak terbatas React Flow yang menghubungkan Node Kapal & Kurs, blok tagihan interaktif bergaya Excel, chip rumus (pengali %, potongan), serta rantai revisi invoice.',
        },
        features: [
          { en: 'Right-click canvas to add any of the 5 AST billing block nodes', id: 'Klik kanan kanvas untuk menambah 5 jenis blok tagihan AST' },
          { en: 'Inline cell editing, multiplier_pct (100%), & AST Print/PDF preview modal', id: 'Edit sel langsung, pengali multiplier_pct (100%), & modal pratinjau cetak AST' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
      {
        id: 'job-orders-new',
        path: '/job-orders/new',
        icon: Ship,
        title: { en: 'New Vessel Call Form', id: 'Form Panggilan Kapal Baru' },
        purpose: {
          en: 'Dedicated page with 1-Vessel vs 2-Vessel (Tug + Barge) switcher, GR (Gross Ton) preview, and auto-filled Bill To company.',
          id: 'Halaman form khusus dengan pemilih 1 Kapal vs 2 Kapal (Tug + Barge), pratinjau GR (Gross Ton), dan pengisian otomatis Bill To.',
        },
        features: [
          { en: 'Auto-populates To & Attn from Vessel default_client_id', id: 'Mengisi To & Attn otomatis dari default_client_id Kapal' },
          { en: 'Auto-composed editable PDF Subject line', id: 'Baris Subject PDF otomatis & dapat disesuaikan' },
        ],
        roles: ['Admin', 'Ops'],
        requiredCapability: 'joborders.manage',
      },
    ],
  },
  {
    id: 'fleet-companies',
    title: { en: 'Fleet & Companies (Bill To)', id: 'Armada & Perusahaan (Bill To)' },
    description: {
      en: 'Manage Vessels linked to default Bill To companies and inspect complete Visit & Invoice History per vessel.',
      id: 'Mengelola Kapal yang terhubung ke perusahaan Bill To default serta meninjau Riwayat Kunjungan & Invoice per kapal.',
    },
    pages: [
      {
        id: 'vessels',
        path: '/reference/vessels',
        icon: Ship,
        title: { en: 'Vessels & Visit History', id: 'Kapal & Riwayat Kunjungan' },
        purpose: {
          en: 'Store vessel GR (Gross Ton), LOA, Foreign/Domestic trade type, default Bill To company, and open full call/invoice history.',
          id: 'Menyimpan GR (Gross Ton), LOA, tipe Foreign/Domestic, perusahaan Bill To default, serta membuka riwayat kunjungan & invoice kapal.',
        },
        features: [
          { en: 'Links each Vessel to default_client_id (Companies Bill To)', id: 'Menghubungkan tiap Kapal ke default_client_id (Pemilik / Bill To)' },
          { en: 'Click any Vessel to open VesselDetailPage (/reference/vessels/:id)', id: 'Klik nama Kapal untuk membuka riwayat lengkap (/reference/vessels/:id)' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
      {
        id: 'clients',
        path: '/clients',
        icon: Building,
        title: { en: 'Companies (Bill To)', id: 'Pemilik / Bill To (Perusahaan)' },
        purpose: {
          en: 'Maintain shipping owners/principals used to auto-fill To & Attn on Vessels and Vessel Calls.',
          id: 'Mengelola data pemilik kapal/principal yang otomatis mengisi To & Attn pada Kapal dan Panggilan Kapal.',
        },
        features: [
          { en: 'Default currency, payment terms, & default discount %', id: 'Mata uang bawaan, termin pembayaran, & diskon bawaan %' },
          { en: 'Existing issued invoices remain protected by issue_snapshot', id: 'Invoice terbit sebelumnya tetap aman terlindungi oleh issue_snapshot' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
    ],
  },
  {
    id: 'billing-tariffs',
    title: { en: 'Billing, Installments & Tariff Menu', id: 'Penagihan, Cicilan & Daftar Tarif' },
    description: {
      en: 'Issue Proforma/Final invoices, record flexible installment payments, and maintain the 3-section Quotation Tariff Menu.',
      id: 'Menerbitkan Proforma/Invoice Final, mencatat pembayaran bertahap fleksibel, dan mengelola Daftar Tarif 3 Bagian Kuotasi.',
    },
    badge: { en: 'Finance', id: 'Keuangan' },
    pages: [
      {
        id: 'invoices',
        path: '/invoices',
        icon: ReceiptText,
        title: { en: 'Invoices & Proforma', id: 'Invoice & Proforma' },
        purpose: {
          en: 'Manage Proforma, Pre-Departure, and Additional invoices, and record flexible installment payments.',
          id: 'Mengelola Proforma, Pre-Departure, dan Additional invoice serta mencatat pembayaran bertahap.',
        },
        features: [
          { en: 'Installment Payments Ledger (50%/50% DP or 3+ custom installments)', id: 'Buku Besar Pembayaran Bertahap (DP 50%/50% atau 3+ termin)' },
          { en: 'Auto-computed Paid Amount, Balance Due, & auto Paid status', id: 'Hitung otomatis Terbayar, Sisa Tagihan, & status Lunas' },
          { en: 'AST PDF prints Paid / Balance Due only when partial payments exist', id: 'PDF AST mencetak Terbayar / Sisa Tagihan saat ada pembayaran parsial' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
        guides: [
          {
            id: 'installment-guide',
            icon: FileCheck2,
            title: { en: 'Record Flexible Installment Payments', id: 'Mencatat Pembayaran Bertahap Fleksibel' },
            steps: [
              { en: 'Open any issued invoice (Sent) and locate the Installment Payments Ledger card.', id: 'Buka invoice berstatus Terkirim lalu lihat kartu Pembayaran Bertahap.' },
              { en: 'Click + Record Payment (50% DP helper or custom amount), pick bank account & reference.', id: 'Klik + Catat Pembayaran (bantuan DP 50% atau nominal bebas), pilih rekening & referensi.' },
              { en: 'Repeat for 2nd or 3rd+ installments — Paid Amount and Balance Due update automatically.', id: 'Ulangi untuk termin ke-2 atau ke-3+ — Terbayar dan Sisa Tagihan terbarui otomatis.' },
              { en: 'When Balance Due reaches 0, the invoice automatically transitions to Paid.', id: 'Ketika Sisa Tagihan mencapai 0, invoice otomatis berstatus Lunas (Paid).' },
            ],
          },
        ],
      },
      {
        id: 'service-catalog',
        path: '/reference/service-items',
        icon: Tags,
        title: { en: 'Tariff Menu (3 Quotation Sections)', id: 'Daftar Tarif (3 Bagian Kuotasi)' },
        purpose: {
          en: 'Organize service tariffs into Quotation Sections I, II, and III, manage client rates, and download the General Quotation PDF.',
          id: 'Mengelompokkan tarif ke Bagian I, II, dan III Kuotasi, mengatur tarif klien, dan mengunduh PDF General Quotation.',
        },
        features: [
          { en: 'Tariff Canvas View & List View organized into Quotation Sections I, II, & III', id: 'Tampilan Kanvas Tarif & Daftar dalam Bagian Kuotasi I, II, & III' },
          { en: 'Integrated Categories manager tab, multiplier %, & GR (Gross Ton) formula badges', id: 'Tab pengelola Kategori terintegrasi, pengali %, & lencana rumus GR (Gross Ton)' },
        ],
        roles: ['Admin', 'Ops', 'Finance', 'PR'],
      },
    ],
  },
  {
    id: 'administration',
    title: { en: 'Administration & Security', id: 'Administrasi & Keamanan' },
    description: {
      en: 'Configure AST company profile & bank accounts, manage staff accounts, RBAC matrix, and audit logs.',
      id: 'Mengatur profil perusahaan AST & rekening bank, mengelola pengguna, matriks izin RBAC, dan jejak audit.',
    },
    pages: [
      {
        id: 'billing-settings',
        path: '/settings/billing',
        icon: Landmark,
        title: { en: 'Billing & Company Settings', id: 'Pengaturan Penagihan & Perusahaan' },
        purpose: {
          en: 'Edit AST letterhead fields (name, tagline, address, phone, fax, email, website) and remittance bank accounts.',
          id: 'Mengubah kop surat AST (nama, tagline, alamat, telepon, fax, email, website) dan rekening bank penerima.',
        },
        features: [
          { en: 'One active default bank account per currency (USD/SGD/IDR)', id: 'Satu rekening default aktif per mata uang (USD/SGD/IDR)' },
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
          en: 'Create staff accounts, run batch actions, import CSVs, and inspect active sessions.',
          id: 'Membuat akun staf, aksi massal, impor CSV, dan memantau sesi login aktif.',
        },
        features: [
          { en: 'Temporary password enforcement on first sign-in', id: 'Kewajiban ganti kata sandi sementara saat login pertama' },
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
          en: 'Review immutable activity logs across authentication, data mutations, and admin changes.',
          id: 'Meninjau catatan aktivitas menyeluruh untuk autentikasi, perubahan data, dan administrasi.',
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
    id: 'vessel-to-call',
    title: {
      en: 'Flow 1: Vessel-Centered Setup -> Appointed Call & Crew Roster',
      id: 'Alur 1: Master Kapal -> Panggilan Appointed & Daftar Kru',
    },
    tourId: 'tour-ops-flow',
    nodes: [
      {
        id: 'vessels',
        icon: Ship,
        title: { en: '1. Vessel & Default Company', id: '1. Kapal & Perusahaan Default' },
        description: {
          en: 'Set GR (Gross Ton), trade type, & default_client_id on Vessel.',
          id: 'Atur GR (Gross Ton), tipe pelayaran, & default_client_id.',
        },
        path: '/reference/vessels',
      },
      {
        id: 'new-call',
        icon: Anchor,
        title: { en: '2. Create & Mark Appointed', id: '2. Buat & Tandai Appointed' },
        description: {
          en: 'Pick 1 Vessel or 2-Vessel Tug+Barge; To & Attn auto-fill.',
          id: 'Pilih 1 Kapal atau 2 Kapal Tug+Barge; To & Attn terisi otomatis.',
        },
        path: '/job-orders/new',
        requiredCapability: 'joborders.manage',
      },
      {
        id: 'crew-roster',
        icon: Users,
        title: { en: '3. Record Crew Roster', id: '3. Catat Daftar Kru' },
        description: {
          en: 'Register crew once per call and batch-add crew billing rows.',
          id: 'Catat kru sekali per kunjungan lalu buat baris tagihan massal.',
        },
        path: '/job-orders',
      },
    ],
  },
  {
    id: 'live-billing-sync',
    title: {
      en: 'Flow 2: 1-Screen Live Billing Sheet -> Yellow Diff -> Sync Revision',
      id: 'Alur 2: Live Billing Sheet 1-Layar -> Sorotan Kuning -> Sinkron Revisi',
    },
    nodes: [
      {
        id: 'tariff-menu',
        icon: Tags,
        title: { en: '1. 3-Section Tariff Menu', id: '1. Daftar Tarif 3 Bagian' },
        description: {
          en: 'Pick rates from Sections I, II, or III with GR (Gross Ton) preview.',
          id: 'Pilih tarif dari Bagian I, II, atau III dengan rumus GR (Gross Ton).',
        },
        path: '/reference/service-items',
      },
      {
        id: 'reorder-diff',
        icon: Calculator,
        title: { en: '2. Reorder & Yellow Diff', id: '2. Urutkan & Sorotan Kuning' },
        description: {
          en: 'Move rows up/down; added/changed items highlight yellow on web.',
          id: 'Atur urutan baris; item baru/berubah disorot kuning di web.',
        },
        path: '/job-orders',
      },
      {
        id: 'sync-rev',
        icon: FileSpreadsheet,
        title: { en: '3. 1-Click Sync & PDF', id: '3. Sinkron 1-Klik & PDF' },
        description: {
          en: 'Sync draft invoice (Rev 1 -> Rev 2 -> Final) & download PDF.',
          id: 'Sinkron draf invoice (Rev 1 -> Rev 2 -> Final) & unduh PDF.',
        },
        path: '/invoices',
      },
    ],
  },
  {
    id: 'installments',
    title: {
      en: 'Flow 3: Proforma, Final Invoice & Flexible Installment Payments',
      id: 'Alur 3: Proforma, Invoice Final & Pembayaran Bertahap Fleksibel',
    },
    tourId: 'tour-finance-flow',
    nodes: [
      {
        id: 'proforma',
        icon: FileSpreadsheet,
        title: { en: '1. Issue Proforma / Final', id: '1. Terbitkan Proforma / Final' },
        description: {
          en: 'Issue Proforma without AST.INV or Final Invoice with advance cut.',
          id: 'Terbitkan Proforma tanpa AST.INV atau Final dengan potongan DP.',
        },
        path: '/invoices/new',
        requiredCapability: 'invoices.manage',
      },
      {
        id: 'partial-pay',
        icon: FileCheck2,
        title: { en: '2. Record Installments', id: '2. Catat Cicilan / DP' },
        description: {
          en: 'Log 50%/50% DP or 3+ partial payments; PDF shows Balance Due.',
          id: 'Catat DP 50%/50% atau 3+ cicilan; PDF menampilkan Sisa Tagihan.',
        },
        path: '/invoices',
      },
      {
        id: 'auto-paid',
        icon: BookOpen,
        title: { en: '3. Auto-Paid & Vessel History', id: '3. Lunas Otomatis & Riwayat' },
        description: {
          en: 'Invoice turns Paid at zero balance & appears in Vessel History.',
          id: 'Invoice otomatis Lunas saat saldo 0 & tercatat di Riwayat Kapal.',
        },
        path: '/reference/vessels',
      },
    ],
  },
]

// ============================================================================
// 5. TIPS UMUM PENGGUNAAN (GENERAL TIPS)
// ============================================================================

export const APP_OVERVIEW_GENERAL_TIPS: OverviewGeneralTip[] = [
  {
    id: 'tip-vessel-autofill',
    icon: Ship,
    title: { en: 'Vessel-to-Company Auto-Fill', id: 'Isi Otomatis dari Kapal' },
    description: {
      en: 'Assign a default company on each Vessel once so every new call auto-fills To & Attn while keeping past issued invoices frozen via snapshot.',
      id: 'Tetapkan perusahaan default pada Kapal sekali saja agar setiap panggilan baru mengisi To & Attn otomatis tanpa mengubah invoice lama.',
    },
  },
  {
    id: 'tip-yellow-diff',
    icon: Calculator,
    title: { en: 'Web-Only Yellow Revision Highlight', id: 'Sorotan Kuning Khusus Web' },
    description: {
      en: 'Rows added or edited since the last issued revision highlight yellow in the Live Billing Sheet for quick review, while PDF exports remain clean B&W.',
      id: 'Baris baru/berubah sejak revisi terbit terakhir disorot kuning di web untuk pengecekan cepat, sedangkan PDF tetap bersih hitam-putih.',
    },
  },
  {
    id: 'tip-installments',
    icon: ReceiptText,
    title: { en: 'Flexible Installment Tracking', id: 'Pelacakan Cicilan Fleksibel' },
    description: {
      en: 'Record 50% DP, 2nd payment, or 3+ custom installments on any Sent invoice — Paid Amount, Balance Due, and Paid status update automatically.',
      id: 'Catat DP 50%, pembayaran ke-2, atau 3+ termin bebas pada invoice Terkirim — Terbayar, Sisa Tagihan, dan status Lunas otomatis.',
    },
  },
  {
    id: 'tip-monochrome-theme',
    icon: Moon,
    title: { en: 'Monochrome Light & Dark Mode', id: 'Mode Monokrom Terang & Gelap' },
    description: {
      en: 'Switch between crisp Light and Dark themes plus EN/ID languages anytime from the top header bar.',
      id: 'Ubah tema monokrom Terang dan Gelap serta bahasa EN/ID kapan saja melalui header atas.',
    },
  },
]
