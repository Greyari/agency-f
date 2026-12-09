/**
 * ============================================================================
 * @file AdminBusinessFlowchart.tsx
 * @description Komponen Flowchart Proses Bisnis PT. AST Port Agency berbasis
 *              Mermaid SVG yang mengikuti bahasa navbar (`EN` / `ID`) serta
 *              tema aktif (`Light` / `Dark`), lengkap dengan Zoom 40%–250%,
 *              Mode Layar Penuh (Fullscreen), dan Unduh SVG.
 *
 * ALUR KERJA (MERMAID RENDERING & SCALING FLOW):
 * 1. Mendefinisikan 4 diagram alur bisnis utama Agency (`DIAGRAMS`):
 *    - Alur End-to-End Agency (Enquiry -> Job Sheet -> Proforma -> Final -> Revenue)
 *    - Mesin Tarif Maritim Tug+Barge (`GtBlockRate`, `FixedPlusGtMin`, `TieredGtFlat`,
 *      `TieredGtHourly`, Kurs FX, `separate_line` Handling Fee)
 *    - Penagihan Proforma vs Invoice Final & Potongan Uang Muka
 *    - Matriks Kapabilitas Peran (Admin, Ops, Finance, PR)
 * 2. Memanggil `mermaid.render()` secara lokal (tanpa CDN) dengan `useMaxWidth: false`
 *    agar dimensi `viewBox` asli terbaca utuh tanpa terpotong.
 * 3. Mengontrol ukuran tampil (`scaledWidth`, `scaledHeight`) berdasarkan `zoom`
 *    (40%–250%) baik di kanvas biasa maupun dialog Layar Penuh.
 * ============================================================================
 */

import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Calculator,
  Download,
  GitBranch,
  Layers,
  Maximize2,
  Network,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import { useTheme } from '@/context/ThemeContext'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

// ============================================================================
// 1. DEFINISI TIPE & DIAGRAM MERMAID (TYPES & DIAGRAMS)
// ============================================================================

type FlowTabId = 'end-to-end' | 'maritime-pricing' | 'proforma-billing' | 'rbac-matrix' | 'all'
type Lang = 'id' | 'en'

interface DiagramDefinition {
  id: Exclude<FlowTabId, 'all'>
  title: Record<Lang, string>
  tabLabel: Record<Lang, string>
  icon: typeof GitBranch
  summary: Record<Lang, string>
  mermaidCode: Record<Lang, string>
}

const DIAGRAMS: DiagramDefinition[] = [
  {
    id: 'end-to-end',
    title: {
      en: '1. End-to-End PT. AST Agency Workflow (Call to Cash)',
      id: '1. Alur Kerja Menyeluruh PT. AST Agency (Enquiry hingga Lunas)',
    },
    tabLabel: {
      en: '1. End-to-End Flow',
      id: '1. Alur End-to-End',
    },
    icon: Network,
    summary: {
      en: 'Complete vessel attendance lifecycle from Client & Vessel setup, Tug+Barge Job Order creation, Job Sheet pricing, Proforma deposit, Final Invoice, to Revenue reporting.',
      id: 'Siklus lengkap keagenan kapal mulai dari Master Klien & Kapal, Job Order Tug+Barge, pengisian Job Sheet, Proforma, Invoice Final, hingga Laporan Pendapatan.',
    },
    mermaidCode: {
      en: `flowchart LR
    A["1. Vessels & Clients Setup"] --> B["2. New Job Order<br/>Primary Vessel + Towed Barge<br/>Call Type + Auto Subject"]
    B --> C["3. Status Lifecycle<br/>Enquiry -> Ongoing -> Departed"]
    C --> D["4. Job Sheet Items<br/>Maritime Tariffs, Crew, FX Costs"]
    D --> E{"5. Billing Path"}
    E -->|"Upfront Deposit"| F["PROFORMA INVOICE<br/>No AST.INV No. / No Revenue Lock"]
    E -->|"After Service / Departure"| G["FINAL INVOICE<br/>Pre-Departure / Additional"]
    F -->|"Link Less: Proforma"| G
    G --> H["6. Issue AST.INV PDF<br/>4-Col Lines + Amount in Words"]
    H --> I["7. Mark Paid & Revenue Report"]`,
      id: `flowchart LR
    A["1. Master Kapal & Klien"] --> B["2. Job Order Baru<br/>Kapal Utama + Barge<br/>Call Type + Subject Otomatis"]
    B --> C["3. Siklus Status<br/>Enquiry -> Ongoing -> Departed"]
    C --> D["4. Item Job Sheet<br/>Tarif Maritim, Kru, Biaya Kurs Asing"]
    D --> E{"5. Jalur Penagihan"}
    E -->|"Uang Muka / Deposit"| F["PROFORMA INVOICE<br/>Tanpa No. AST.INV / Tanpa Kunci Laba"]
    E -->|"Tagihan Akhir"| G["INVOICE FINAL<br/>Pre-Departure / Additional"]
    F -->|"Potong via Less: Proforma"| G
    G --> H["6. Terbitkan PDF AST.INV<br/>Tabel 4 Kolom + Terbilang"]
    H --> I["7. Tandai Lunas & Laporan Laba"]`,
    },
  },
  {
    id: 'maritime-pricing',
    title: {
      en: '2. Tug + Barge Maritime Pricing & Foreign Currency FX Engine',
      id: '2. Mesin Tarif Maritim Tug + Barge & Konversi Kurs Asing',
    },
    tabLabel: {
      en: '2. Maritime Pricing',
      id: '2. Tarif Maritim',
    },
    icon: Calculator,
    summary: {
      en: 'How the 4 maritime formula engines combine Primary Tug + Barge GRT, dock day exclusions, BP Batam 8-tier Escort Tug brackets, FX conversion, discounts, and separate handling lines.',
      id: 'Cara 4 rumus tarif maritim menggabungkan GRT Tug + Barge, pengecualian hari dok, tabel 8-tier Escort Tug BP Batam, kurs asing, diskon, dan baris handling fee terpisah.',
    },
    mermaidCode: {
      en: `flowchart TD
    V["Job Order Vessels<br/>Primary Tug GRT + Secondary Barge GRT + Trade Type"] --> Engine{"ServicePricingType"}
    Engine -->|"gt_block_rate"| P1["Portdues (10d - dock_days_excluded)<br/>Lightdues (30d block per vessel)"]
    Engine -->|"fixed_plus_gt_min"| P2["Pilotage: Fixed + Var x (Tug+Barge GRT)<br/>Enforces Minimum Floor per Trip"]
    Engine -->|"tiered_gt_flat"| P3["VTS Fee: 3 GRT Tier Bands"]
    Engine -->|"tiered_gt_hourly"| P4["BP Batam Escort Tug (8 Tiers)<br/>Foreign / Domestic x max(hours, 2.17/way)"]
    Engine -->|"cost_plus_percent / ad_hoc"| FX["FX Input: cost_original x exchange_rate -> cost"]
    P1 --> Disc["Apply Client / Item discount_pct<br/>Generate formula_text"]
    P2 --> Disc
    P3 --> Disc
    P4 --> Disc
    FX --> Mode{"handling_fee_mode"}
    Mode -->|"inline"| Inline["Single Job Sheet Amount<br/>Cost + Handling %"]
    Mode -->|"separate_line"| Split["Draft Emits Child Lines:<br/>1) Cost Item<br/>2) X% agent handling charges"]`,
      id: `flowchart TD
    V["Kapal Job Order<br/>GRT Tug Utama + GRT Tongkang + Trade Type"] --> Engine{"ServicePricingType"}
    Engine -->|"gt_block_rate"| P1["Portdues (10hr - dock_days_excluded)<br/>Lightdues (Blok 30hr per kapal)"]
    Engine -->|"fixed_plus_gt_min"| P2["Pilotage: Tetap + Var x (GRT Tug+Barge)<br/>Mengikuti Batas Minimum per Trip"]
    Engine -->|"tiered_gt_flat"| P3["Biaya VTS: 3 Lapisan Batas GRT"]
    Engine -->|"tiered_gt_hourly"| P4["Escort Tug BP Batam (8 Tier)<br/>Foreign / Domestic x max(jam, 2.17/way)"]
    Engine -->|"cost_plus_percent / ad_hoc"| FX["Input Kurs: cost_original x exchange_rate -> cost"]
    P1 --> Disc["Terapkan discount_pct Klien/Item<br/>Buat formula_text Otomatis"]
    P2 --> Disc
    P3 --> Disc
    P4 --> Disc
    FX --> Mode{"handling_fee_mode"}
    Mode -->|"inline"| Inline["Satu Baris Job Sheet<br/>Biaya + Handling %"]
    Mode -->|"separate_line"| Split["Draf Memecah 2 Baris:<br/>1) Baris Biaya Utama<br/>2) X% agent handling charges"]`,
    },
  },
  {
    id: 'proforma-billing',
    title: {
      en: '3. Proforma vs Final Invoice Lifecycle & Advance Deduction',
      id: '3. Siklus Proforma vs Invoice Final & Pemotongan Uang Muka',
    },
    tabLabel: {
      en: '3. Proforma & Billing',
      id: '3. Proforma & Penagihan',
    },
    icon: ReceiptText,
    summary: {
      en: 'Proforma invoices stay isolated from AST.INV counters, item overbilling locks, and revenue reports; Final invoices subtract prior Proforma advances cleanly.',
      id: 'Proforma terpisah dari nomor urut AST.INV, penguncian item, dan laporan pendapatan; Invoice Final memotong uang muka Proforma secara otomatis.',
    },
    mermaidCode: {
      en: `sequenceDiagram
    autonumber
    participant Ops as Ops / Finance
    participant Inv as Invoice Engine
    participant Cnt as AST.INV Counter
    participant Rep as Revenue & Executive Reports

    Ops->>Inv: Create Draft (type = proforma)
    Ops->>Inv: Issue Proforma
    Note over Inv,Cnt: Skips AST.INV sequence (invoice_number = null)
    Note over Inv,Rep: Excluded from Overbilling Lock & Revenue Totals
    Inv-->>Ops: PDF Header: PROFORMA INVOICE

    Ops->>Inv: Create Final Draft (pre_departure / additional)
    Ops->>Inv: Select less_proforma_id / advance_deduction
    Inv->>Inv: Compute GRAND TOTAL = Subtotal - Advance
    Ops->>Inv: Issue Final Invoice
    Inv->>Cnt: Acquire Next Sequence (NNNN/AST.INV/Roman/YYYY)
    Inv-->>Ops: PDF: INVOICE + Subtotal / Less Advance / GRAND TOTAL
    Ops->>Inv: Mark Paid
    Inv->>Rep: Include Net Final Revenue & Profit`,
      id: `sequenceDiagram
    autonumber
    participant Ops as Ops / Finance
    participant Inv as Mesin Invoice
    participant Cnt as Counter AST.INV
    participant Rep as Laporan Pendapatan & Eksekutif

    Ops->>Inv: Buat Draf (type = proforma)
    Ops->>Inv: Terbitkan Proforma
    Note over Inv,Cnt: Lewati nomor urut AST.INV (invoice_number = null)
    Note over Inv,Rep: Tidak mengunci item tagihan & tidak masuk Laba
    Inv-->>Ops: Header PDF: PROFORMA INVOICE

    Ops->>Inv: Buat Draf Final (pre_departure / additional)
    Ops->>Inv: Pilih less_proforma_id / isi advance_deduction
    Inv->>Inv: Hitung GRAND TOTAL = Subtotal - Uang Muka
    Ops->>Inv: Terbitkan Invoice Final
    Inv->>Cnt: Ambil Nomor Urut (NNNN/AST.INV/Romawi/YYYY)
    Inv-->>Ops: PDF: INVOICE + Subtotal / Potongan / GRAND TOTAL
    Ops->>Inv: Tandai Lunas
    Inv->>Rep: Akui Pendapatan & Laba Bersih Final`,
    },
  },
  {
    id: 'rbac-matrix',
    title: {
      en: '4. Role-Based Capabilities & Access Boundaries (RBAC)',
      id: '4. Matriks Peran & Batasan Hak Akses (RBAC)',
    },
    tabLabel: {
      en: '4. Role Capabilities',
      id: '4. Hak Akses Peran',
    },
    icon: ShieldCheck,
    summary: {
      en: 'How Admin, Ops, Finance, and PR share operational visibility while safeguarding costs, invoicing, billing settings, and role permissions.',
      id: 'Pembagian kewenangan Admin, Ops, Finance, dan PR untuk menjaga keamanan data biaya, penerbitan invoice, pengaturan bank, dan manajemen peran.',
    },
    mermaidCode: {
      en: `flowchart TB
    subgraph Roles["Agency Roles"]
        R_PR["PR (Port Runner)"]
        R_OPS["Ops"]
        R_FIN["Finance"]
        R_ADM["Admin"]
    end

    subgraph Capabilities["Protected Modules & Capabilities"]
        C_WORK["Job Sheet Work Fields & Attachments<br/>(jobitems.create, attachments.manage)"]
        C_JO["Job Orders, Clients & Vessels<br/>(joborders.manage, clients.manage, vessels.create)"]
        C_COST["Costs, FX Rates, Invoices & Reports<br/>(costs.view, jobitems.price, invoices.*, reports.view)"]
        C_ADMIN["Billing Settings, Users, Roles & Audit<br/>(settings.billing, users.manage, roles.manage, audit.view)"]
    end

    R_PR --> C_WORK
    R_OPS --> C_WORK
    R_OPS --> C_JO
    R_FIN --> C_COST
    R_ADM --> C_WORK
    R_ADM --> C_JO
    R_ADM --> C_COST
    R_ADM --> C_ADMIN`,
      id: `flowchart TB
    subgraph Roles["Peran Pengguna Agency"]
        R_PR["PR (Port Runner)"]
        R_OPS["Ops"]
        R_FIN["Finance"]
        R_ADM["Admin"]
    end

    subgraph Capabilities["Modul & Kapabilitas Terproteksi"]
        C_WORK["Input Kerja Job Sheet & Lampiran<br/>(jobitems.create, attachments.manage)"]
        C_JO["Job Order, Klien & Kapal<br/>(joborders.manage, clients.manage, vessels.create)"]
        C_COST["Biaya, Kurs, Invoice & Laporan<br/>(costs.view, jobitems.price, invoices.*, reports.view)"]
        C_ADMIN["Pengaturan Tagihan, User, Peran & Audit<br/>(settings.billing, users.manage, roles.manage, audit.view)"]
    end

    R_PR --> C_WORK
    R_OPS --> C_WORK
    R_OPS --> C_JO
    R_FIN --> C_COST
    R_ADM --> C_WORK
    R_ADM --> C_JO
    R_ADM --> C_COST
    R_ADM --> C_ADMIN`,
    },
  },
]

// ============================================================================
// 2. PARSER SVG & KARTU DIAGRAM MERMAID (SVG PARSER & DIAGRAM CARD)
// ============================================================================

interface RenderedSvg {
  html: string
  width: number
  height: number
}

/**
 * Mengurai SVG hasil `mermaid.render()` dan membaca `viewBox` asli agar skala
 * zoom 40%–250% selalu akurat tanpa memotong tepi diagram.
 * Memperbarui tag pembuka `<svg>` langsung tanpa parser `image/svg+xml` agar
 * `<br>` HTML di dalam `<foreignObject>` milik Mermaid v11 tidak terpotong.
 */
function parseMermaidSvg(rawSvg: string): RenderedSvg {
  const trimmed = rawSvg.trimStart()
  const openTagMatch = trimmed.match(/^<svg\b([^>]*)>/i)
  if (!openTagMatch) {
    return { html: rawSvg, width: 760, height: 480 }
  }

  // [Tahap 1] Ekstrak ukuran viewBox asli (atau fallback dari width/height root)
  let attrs = openTagMatch[1]
  let width = 760
  let height = 480

  const viewBoxMatch = attrs.match(/\bviewBox\s*=\s*["']([^"']+)["']/i)
  if (viewBoxMatch) {
    const parts = viewBoxMatch[1].trim().split(/[\s,]+/).map(Number)
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      width = parts[2]
      height = parts[3]
    }
  } else {
    const wMatch = attrs.match(/\bwidth\s*=\s*["']([^"']+)["']/i)
    const hMatch = attrs.match(/\bheight\s*=\s*["']([^"']+)["']/i)
    const wAttr = wMatch ? Number.parseFloat(wMatch[1]) : NaN
    const hAttr = hMatch ? Number.parseFloat(hMatch[1]) : NaN
    if (wAttr > 0 && hAttr > 0) {
      width = wAttr
      height = hAttr
      attrs += ` viewBox="0 0 ${width} ${height}"`
    }
  }

  // [Tahap 2] Atur ulang atribut ukuran pada root <svg> agar skalabel penuh tanpa terpotong
  const cleanedAttrs = attrs
    .replace(/\s*\b(?:width|height|style|preserveAspectRatio)\s*=\s*(?:"[^"]*"|'[^']*')/gi, '')
    .trim()

  const updatedOpenTag = `<svg ${cleanedAttrs} style="width: 100%; height: 100%; max-width: none; display: block;" preserveAspectRatio="xMidYMid meet">`
  const html = updatedOpenTag + trimmed.slice(openTagMatch[0].length)

  return {
    html,
    width: Math.ceil(width),
    height: Math.ceil(height),
  }
}

interface MermaidDiagramCardProps {
  diagram: DiagramDefinition
  lang: Lang
  isDark: boolean
}

function MermaidDiagramCard({ diagram, lang, isDark }: MermaidDiagramCardProps) {
  const uniqueId = useId().replace(/:/g, '')
  const [rendered, setRendered] = useState<RenderedSvg | null>(null)
  const [zoom, setZoom] = useState<number>(100)
  const [fullscreenZoom, setFullscreenZoom] = useState<number>(100)
  const [fullscreenOpen, setFullscreenOpen] = useState<boolean>(false)

  const currentTitle = diagram.title[lang]
  const currentSummary = diagram.summary[lang]
  const currentMermaidCode = diagram.mermaidCode[lang]

  // [Tahap 1] Kompilasi definisi Mermaid menjadi SVG lokal sesuai tema & bahasa
  useEffect(() => {
    let cancelled = false
    async function renderDiagram() {
      try {
        const mermaidModule = await import('mermaid')
        const mermaid = mermaidModule.default
        mermaid.initialize({
          startOnLoad: false,
          theme: isDark ? 'dark' : 'default',
          securityLevel: 'strict',
          fontFamily: 'Roboto Variable, ui-sans-serif, system-ui, sans-serif',
          flowchart: {
            useMaxWidth: false,
            htmlLabels: true,
            curve: 'basis',
          },
          sequence: {
            useMaxWidth: false,
          },
        })
        const renderId = `mermaid-${diagram.id}-${lang}-${uniqueId}-${Date.now()}`
        const { svg } = await mermaid.render(renderId, currentMermaidCode)
        if (!cancelled) {
          setRendered(parseMermaidSvg(svg))
        }
      } catch (err) {
        console.error('Failed to render Mermaid diagram:', err)
      }
    }

    void renderDiagram()
    return () => {
      cancelled = true
    }
  }, [diagram.id, currentMermaidCode, lang, isDark, uniqueId])

  // [Tahap 2] Ekspor berkas SVG langsung dari browser (normalisasi <br> agar valid XML)
  const handleDownloadSvg = () => {
    if (!rendered?.html) return
    const xmlSafeSvg = rendered.html.replace(/<br\s*>/gi, '<br/>')
    const blob = new Blob([xmlSafeSvg], { type: 'image/svg+xml;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `flowchart-ast-${diagram.id}-${lang}.svg`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const scaledWidth = rendered ? Math.round(rendered.width * (zoom / 100)) : 0
  const scaledHeight = rendered ? Math.round(rendered.height * (zoom / 100)) : 0
  const fsScaledWidth = rendered ? Math.round(rendered.width * (fullscreenZoom / 100)) : 0
  const fsScaledHeight = rendered ? Math.round(rendered.height * (fullscreenZoom / 100)) : 0

  return (
    <div className="rounded-xl border border-border bg-background shadow-2xs">
      {/* Header & Kontrol Zoom */}
      <div className="flex flex-col gap-2 border-b border-border bg-muted/40 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-sm font-bold text-foreground">{currentTitle}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{currentSummary}</p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2 text-xs"
            onClick={() => setZoom((z) => Math.max(40, z - 15))}
            title={lang === 'en' ? 'Zoom Out' : 'Perkecil'}
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </Button>
          <span className="min-w-[44px] text-center font-mono text-xs text-muted-foreground">
            {zoom}%
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2 text-xs"
            onClick={() => setZoom((z) => Math.min(250, z + 15))}
            title={lang === 'en' ? 'Zoom In' : 'Perbesar'}
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 rounded-full px-2 text-xs"
            onClick={() => setZoom(100)}
            title={lang === 'en' ? 'Reset Zoom' : 'Reset Ukuran'}
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </Button>
          {rendered && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 gap-1 rounded-full px-2.5 text-xs"
              onClick={handleDownloadSvg}
            >
              <Download className="h-3.5 w-3.5" />
              <span>SVG</span>
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 gap-1 rounded-full px-2.5 text-xs"
            onClick={() => {
              setFullscreenZoom(100)
              setFullscreenOpen(true)
            }}
          >
            <Maximize2 className="h-3.5 w-3.5" />
            <span>{lang === 'en' ? 'Fullscreen' : 'Layar Penuh'}</span>
          </Button>
        </div>
      </div>

      {/* Kanvas SVG Mermaid Tanpa Terpotong */}
      <div className="overflow-auto bg-card p-4 sm:p-6">
        {rendered ? (
          <div
            className="mx-auto transition-[width,height] duration-150 ease-out"
            style={{ width: `${scaledWidth}px`, height: `${scaledHeight}px` }}
            dangerouslySetInnerHTML={{ __html: rendered.html }}
          />
        ) : (
          <div className="rounded-lg border border-dashed border-border bg-muted/30 p-6 text-center text-xs text-muted-foreground">
            <p className="font-medium text-foreground">{currentTitle}</p>
            <p className="mt-1">{lang === 'en' ? 'Rendering diagram...' : 'Memuat diagram...'}</p>
          </div>
        )}
      </div>

      {/* Dialog Layar Penuh */}
      <Dialog open={fullscreenOpen} onOpenChange={setFullscreenOpen}>
        <DialogContent className="flex h-[92vh] max-h-[92vh] w-[95vw] max-w-[95vw] flex-col p-4">
          <DialogHeader className="border-b border-border pb-3 pr-8">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <DialogTitle className="text-base font-bold">{currentTitle}</DialogTitle>
                <DialogDescription className="text-xs">{currentSummary}</DialogDescription>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-full px-2 text-xs"
                  onClick={() => setFullscreenZoom((z) => Math.max(40, z - 15))}
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </Button>
                <span className="min-w-[44px] text-center font-mono text-xs text-muted-foreground">
                  {fullscreenZoom}%
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-full px-2 text-xs"
                  onClick={() => setFullscreenZoom((z) => Math.min(250, z + 15))}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-7 rounded-full px-2 text-xs"
                  onClick={() => setFullscreenZoom(100)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </DialogHeader>
          <div className="flex-1 overflow-auto rounded-lg border border-border bg-card p-6">
            {rendered && (
              <div
                className="mx-auto transition-[width,height] duration-150 ease-out"
                style={{ width: `${fsScaledWidth}px`, height: `${fsScaledHeight}px` }}
                dangerouslySetInnerHTML={{ __html: rendered.html }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Menampilkan panel Flowchart Bisnis Mermaid dwibahasa dengan kontrol tab & zoom.
 */
export default function AdminBusinessFlowchart() {
  const { i18n } = useTranslation()
  const { isDark } = useTheme()
  const lang: Lang = i18n.language?.startsWith('id') ? 'id' : 'en'
  const [activeTab, setActiveTab] = useState<FlowTabId>('end-to-end')

  const visibleDiagrams =
    activeTab === 'all' ? DIAGRAMS : DIAGRAMS.filter((d) => d.id === activeTab)

  return (
    <section
      id="business-flowcharts"
      data-testid="admin-business-flowchart"
      className="scroll-mt-20 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
    >
      {/* Banner Header */}
      <div className="flex flex-col gap-3 border-b border-border bg-secondary/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <GitBranch className="h-4 w-4" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base font-bold tracking-tight text-foreground">
                {lang === 'en'
                  ? 'PT. AST Business Process Flowcharts'
                  : 'Flowchart Proses Bisnis PT. AST'}
              </h2>
              <Badge variant="outline" className="rounded-full text-[11px] font-medium">
                Mermaid SVG
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {lang === 'en'
                ? 'Interactive process architecture diagrams synchronized with your navbar language and theme.'
                : 'Diagram visual alur kerja aplikasi yang otomatis mengikuti bahasa dan tema navbar.'}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant={activeTab === 'all' ? 'default' : 'outline'}
          size="sm"
          onClick={() => setActiveTab((prev) => (prev === 'all' ? 'end-to-end' : 'all'))}
          className="h-8 shrink-0 gap-1.5 rounded-full text-xs"
        >
          <Layers className="h-3.5 w-3.5" />
          {activeTab === 'all'
            ? lang === 'en'
              ? 'Show Single Tab'
              : 'Tampilkan Per Tab'
            : lang === 'en'
              ? 'Show All Diagrams (4)'
              : 'Tampilkan Semua (4 Diagram)'}
        </Button>
      </div>

      {/* Tab Pemilih Diagram */}
      <div className="flex overflow-x-auto border-b border-border bg-muted/30 px-3 pt-2">
        {DIAGRAMS.map((d) => {
          const Icon = d.icon
          const isActive = activeTab === d.id
          return (
            <button
              key={d.id}
              type="button"
              onClick={() => setActiveTab(d.id)}
              className={`flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-xs font-semibold transition-colors ${
                isActive
                  ? 'border-primary text-gold-text'
                  : 'border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{d.tabLabel[lang]}</span>
            </button>
          )
        })}
      </div>

      {/* Area Kanvas Diagram */}
      <div className="space-y-6 p-4 sm:p-6">
        {visibleDiagrams.map((diagram) => (
          <MermaidDiagramCard
            key={`${diagram.id}-${lang}`}
            diagram={diagram}
            lang={lang}
            isDark={isDark}
          />
        ))}
      </div>
    </section>
  )
}
