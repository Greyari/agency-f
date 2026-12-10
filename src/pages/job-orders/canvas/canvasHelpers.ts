/**
 * ============================================================================
 * @file canvasHelpers.ts
 * @description Utilitas pengelompokan blok tagihan (5 blok resmi PT. AST),
 *              pembacaan/pembentukan parameter formula maritim (`multiplier_pct`,
 *              `deduction_amount`, `deduction_note`, `exchange_rate`), serta
 *              konversi item Live Billing Sheet menjadi baris dokumen
 *              `AstPreviewLine[]` untuk `<AstDocumentPreviewModal />`.
 *
 * ALUR KERJA (CANVAS HELPERS):
 * 1. Mengklasifikasikan setiap `JobOrderItem` ke salah satu dari 5 blok terurut:
 *    Agency & Port Dues, Pilotage & Escort Tug, Crewing Formalities,
 *    Reimbursement & Handling Fee 15%, atau Optional / Shifting / Sea Trial / Towing.
 * 2. Mengekstrak nilai numerik & string dari `formula_params` secara aman.
 * 3. Mengonversi baris tagihan aktif (termasuk pemisahan handling fee bila
 *    `handling_fee_mode === 'separate_line'`) menjadi baris pratinjau AST.
 * ============================================================================
 */

import type { AstPreviewLine } from '@/components/AstDocumentPreviewModal'
import { formatDate } from '@/lib/format'
import type { JobOrderItem } from '@/types'

// ============================================================================
// 1. DEFINISI BLOK TAGIHAN CANONICAL PT. AST (CANVAS BLOCK DEFINITIONS)
// ============================================================================

export type BlockKind =
  | 'agency_port'
  | 'pilotage_tug'
  | 'crewing'
  | 'reimbursement'
  | 'optional'

export interface BlockDefinition {
  kind: BlockKind
  order: number
  title: string
  titleId: string
  addLabel: string
  addLabelId: string
  subtitle: string
  categoryKeywords: string[]
  defaultHandlingMode?: 'inline' | 'separate_line'
}

export const BLOCK_DEFS: BlockDefinition[] = [
  {
    kind: 'agency_port',
    order: 1,
    title: 'Agency & Port Dues',
    titleId: 'Keagenan & Jasa Pelabuhan (Agency & Port Dues)',
    addLabel: '+ Block Agency & Port Dues',
    addLabelId: '+ Blok Agency & Port Dues',
    subtitle: 'Agency fee, light dues, harbour/anchorage, VTS, port/quarantine/customs clearance',
    categoryKeywords: ['agency', 'port', 'clearance', 'government', 'harbour', 'dues'],
  },
  {
    kind: 'pilotage_tug',
    order: 2,
    title: 'Pilotage & Escort Tug',
    titleId: 'Pemanduan & Kapal Tunda (Pilotage & Escort Tug)',
    addLabel: '+ Block Pilotage & Escort Tug',
    addLabelId: '+ Blok Pilotage & Escort Tug',
    subtitle: 'Pilot in/out, escort tug assist, mooring/unmooring boat',
    categoryKeywords: ['pilot', 'tug', 'assist', 'escort', 'mooring', 'pandu', 'tunda'],
  },
  {
    kind: 'crewing',
    order: 3,
    title: 'Crewing Formalities',
    titleId: 'Formalitas Kru (Crewing Formalities)',
    addLabel: '+ Block Crewing Formalities',
    addLabelId: '+ Blok Crewing Formalities',
    subtitle: 'Sign on/off, immigration clearance, OKTB, launch boat, hotel & transport',
    categoryKeywords: ['crew', 'formalit', 'sign', 'immigration', 'launch'],
  },
  {
    kind: 'reimbursement',
    order: 4,
    title: 'Reimbursement & Handling Fee 15%',
    titleId: 'Reimbursement & Handling Fee 15%',
    addLabel: '+ Block Reimbursement & Handling Fee 15%',
    addLabelId: '+ Blok Reimbursement & Handling Fee 15%',
    subtitle: 'Vendor disbursements at cost plus 15%/18% agent handling fee',
    categoryKeywords: ['reimburse', 'disbursement', 'vendor', 'supply', 'medical', 'handling'],
    defaultHandlingMode: 'separate_line',
  },
  {
    kind: 'optional',
    order: 5,
    title: 'Optional / Shifting / Sea Trial / Towing',
    titleId: 'Opsional / Shifting / Sea Trial / Towing',
    addLabel: '+ Block Optional / Shifting / Sea Trial / Towing',
    addLabelId: '+ Blok Optional / Shifting / Sea Trial / Towing',
    subtitle: 'Towing job, sea trial, shifting, ad-hoc by-request charges',
    categoryKeywords: ['optional', 'shift', 'towing', 'other', 'by request'],
  },
]

export const BLOCK_DEF_MAP: Record<BlockKind, BlockDefinition> = BLOCK_DEFS.reduce(
  (acc, def) => {
    acc[def.kind] = def
    return acc
  },
  {} as Record<BlockKind, BlockDefinition>,
)

// ============================================================================
// 2. KLASIFIKASI ITEM & EKSTRAKSI PARAMETER FORMULA (CLASSIFICATION & PARAMS)
// ============================================================================

/** Mengelompokkan item Job Sheet ke salah satu dari 5 blok kanvas PT. AST. */
export function classifyItemBlock(item: JobOrderItem): BlockKind {
  const cat = (item.category?.name ?? '').toLowerCase()
  const desc = item.description.toLowerCase()
  const code = (item.service_item?.code ?? '').toLowerCase()
  const pType = item.service_item?.pricing_type ?? 'ad_hoc'
  const haystack = `${cat} ${desc} ${code}`

  if (
    item.handling_fee_mode === 'separate_line' ||
    pType === 'cost_plus_percent' ||
    /reimburse|disbursement|handling fee|spare\s?part|cash advance/.test(haystack)
  ) {
    return 'reimbursement'
  }

  if (
    pType === 'tiered_gt_flat' ||
    pType === 'tiered_gt_hourly' ||
    pType === 'fixed_plus_gt_min' ||
    /pilot|tug|assist|escort|mooring|unmooring|pandu|tunda/.test(haystack)
  ) {
    return 'pilotage_tug'
  }

  if (
    Boolean(item.crew_name) ||
    /crew|sign[\s-]?on|sign[\s-]?off|oktb|seaman|passport|launch\s?boat|hotel|transport/.test(
      haystack,
    )
  ) {
    return 'crewing'
  }

  if (
    item.source === 'by_request' &&
    /towing|sea[\s-]?trial|shifting|bunker|fresh[\s-]?water|optional|garbage|sludge/.test(
      haystack,
    )
  ) {
    return 'optional'
  }

  if (
    pType === 'gt_block_rate' ||
    /agency|port[\s-]?due|light[\s-]?due|labuh|rambu|vts|pup|clearance|harbour|quarantine|isps|customs|immigration|section i/.test(
      haystack,
    )
  ) {
    return 'agency_port'
  }

  return item.source === 'contract' ? 'agency_port' : 'optional'
}

/** Mengambil nilai string dari `formula_params` secara aman. */
export function paramText(
  params: Record<string, unknown> | null | undefined,
  key: string,
): string {
  if (!params) return ''
  const v = params[key]
  if (v === undefined || v === null) return ''
  return String(v)
}

/** Mengambil nilai angka dari `formula_params` atau fallback. */
export function paramNum(
  params: Record<string, unknown> | null | undefined,
  key: string,
  fallback = 0,
): number {
  const raw = paramText(params, key)
  if (!raw) return fallback
  const n = Number(raw)
  return Number.isFinite(n) ? n : fallback
}

/** Mengonversi teks GR menjadi angka bersih. */
export function parseGr(raw?: string | null): number {
  if (!raw) return 0
  const n = Number(String(raw).replace(/[^0-9.]/g, ''))
  return Number.isFinite(n) ? n : 0
}

// ============================================================================
// 3. PEMBANGUN BARIS PRATINJAU DOKUMEN AST (AST PREVIEW LINE BUILDER)
// ============================================================================

/**
 * Mengonversi item aktif pada kanvas (beserta handling fee terpisah bila diset)
 * menjadi daftar baris rapi untuk `<AstDocumentPreviewModal />`.
 */
export function buildCanvasAstLines(items: JobOrderItem[]): AstPreviewLine[] {
  const lines: AstPreviewLine[] = []
  let rowNo = 1

  for (const item of items) {
    const amountNum = item.billing_amount != null ? Number(item.billing_amount) : null
    const costNum = item.cost != null ? Number(item.cost) : null
    const feePctNum = item.fee_pct != null ? Number(item.fee_pct) : null
    const splitFee =
      item.handling_fee_mode === 'separate_line' &&
      costNum !== null &&
      feePctNum !== null &&
      feePctNum > 0 &&
      amountNum !== null

    const descPrefix = item.crew_name ? `${item.description} (${item.crew_name})` : item.description
    const deductionAmt = paramNum(item.formula_params, 'deduction_amount', 0)
    const deductionNote = paramText(item.formula_params, 'deduction_note')
    const formulaParts = [
      item.formula_text || '',
      deductionAmt > 0
        ? `Less deduction: ${deductionAmt.toLocaleString()}${deductionNote ? ` (${deductionNote})` : ''}`
        : '',
    ].filter(Boolean)

    if (splitFee) {
      const feeAmount = Math.max(0, Number((amountNum - costNum).toFixed(2)))
      lines.push({
        no: String(rowNo++),
        date: formatDate(item.service_date),
        description: descPrefix,
        formula: formulaParts.join(' · ') || undefined,
        amount: costNum,
      })
      lines.push({
        no: '',
        date: '',
        description: `Agent Handling Fee ${feePctNum}% — ${item.description}`,
        amount: feeAmount,
        isSubRow: true,
        isHandlingFee: true,
      })
    } else {
      lines.push({
        no: String(rowNo++),
        date: formatDate(item.service_date),
        description: descPrefix,
        formula: formulaParts.join(' · ') || undefined,
        amount: amountNum,
      })
    }
  }

  return lines
}
