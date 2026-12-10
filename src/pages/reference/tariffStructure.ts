/**
 * ============================================================================
 * @file tariffStructure.ts
 * @description Pemetaan struktur resmi General Quotation PT. Awak Samudera
 *              Transportasi (Bagian I, II, III) lengkap dengan hierarki sub-item,
 *              rumus perhitungan inline, catatan regulasi, serta tabel 8-tier
 *              Escort Tug BP Batam agar tampilan Canvas dan List mengikuti
 *              dokumen PDF secara presisi.
 * ============================================================================
 */

import type { FormulaConfig, QuotationSection, ServiceItem, ServiceItemPrice } from '@/types'

// ============================================================================
// 1. KONSTANTA JADWAL RESMI BP BATAM & TIPE STRUKTUR (CONSTANTS & TYPES)
// ============================================================================

export const QUOTATION_SECTIONS: QuotationSection[] = ['I', 'II', 'III']

export const SECTION_TITLES: Record<QuotationSection, string> = {
  I: 'I. AGENCY SERVICES & GOVERNMENT DUES INCURRED',
  II: 'II. CREWING FORMALITIES',
  III: "III. OPTIONAL AS PER OWNER'S REQUEST",
}

export interface EscortTierRow {
  min_gt: number
  max_gt: number | null
  label: string
  foreign_fixed: number
  foreign_var: number
  domestic_fixed: number
  domestic_var: number
}

export interface VtsTierRow {
  min_gt: number
  max_gt: number | null
  label: string
  foreign_rate: string
  domestic_rate: string
}

export const DEFAULT_VTS_TIERS: VtsTierRow[] = [
  { min_gt: 1, max_gt: 5000, label: '1 - 5.000 Grt', foreign_rate: '20.00', domestic_rate: '295840.00' },
  { min_gt: 5001, max_gt: 10000, label: '5.001 - 10.000 Grt', foreign_rate: '25.00', domestic_rate: '295840.00' },
  { min_gt: 10001, max_gt: null, label: 'Above 10.000 Grt', foreign_rate: '30.00', domestic_rate: '295840.00' },
]

export const BP_BATAM_ESCORT_TIERS: EscortTierRow[] = [
  { min_gt: 0, max_gt: 3500, label: '0 s/d 3.500', foreign_fixed: 3062400, foreign_var: 120, domestic_fixed: 481500, domestic_var: 10 },
  { min_gt: 3501, max_gt: 8000, label: '3.501 s/d 8.000', foreign_fixed: 7431600, foreign_var: 120, domestic_fixed: 750000, domestic_var: 10 },
  { min_gt: 8001, max_gt: 14000, label: '8.001 s/d 14.000', foreign_fixed: 11233200, foreign_var: 120, domestic_fixed: 1166000, domestic_var: 10 },
  { min_gt: 14001, max_gt: 18000, label: '14.001 s/d 18.000', foreign_fixed: 14902800, foreign_var: 120, domestic_fixed: 1577500, domestic_var: 10 },
  { min_gt: 18001, max_gt: 26000, label: '18.001 s/d 26.000', foreign_fixed: 23047200, foreign_var: 120, domestic_fixed: 2333000, domestic_var: 10 },
  { min_gt: 26001, max_gt: 40000, label: '26.001 s/d 40.000', foreign_fixed: 24486000, foreign_var: 120, domestic_fixed: 2660500, domestic_var: 10 },
  { min_gt: 40001, max_gt: 75000, label: '40.001 s/d 75.000', foreign_fixed: 25786400, foreign_var: 120, domestic_fixed: 3031000, domestic_var: 10 },
  { min_gt: 75001, max_gt: null, label: '75.000 dst', foreign_fixed: 30927600, foreign_var: 120, domestic_fixed: 3616500, domestic_var: 10 },
]

export const CUSTOM_FORMULA_VARIABLES = [
  { token: 'GT', desc: 'Gross Tonnage kapal' },
  { token: 'hari', desc: 'Jumlah hari' },
  { token: 'trip', desc: 'Jumlah trip' },
  { token: 'jam', desc: 'Jumlah jam' },
  { token: 'qty', desc: 'Kuantitas' },
] as const

export function getEffectiveVtsTiers(item?: ServiceItem | null): VtsTierRow[] {
  const raw = item?.formula_config?.tiers
  if (Array.isArray(raw) && raw.length > 0 && raw[0].foreign_rate != null) {
    return raw.map((t, i) => ({
      min_gt: Number(t.min_gt ?? DEFAULT_VTS_TIERS[i]?.min_gt ?? 0),
      max_gt: t.max_gt === null || t.max_gt === undefined ? null : Number(t.max_gt),
      label: String(t.label ?? DEFAULT_VTS_TIERS[i]?.label ?? `Schedule ${i + 1}`),
      foreign_rate: String(t.foreign_rate ?? DEFAULT_VTS_TIERS[i]?.foreign_rate ?? '20.00'),
      domestic_rate: String(t.domestic_rate ?? DEFAULT_VTS_TIERS[i]?.domestic_rate ?? '295840.00'),
    }))
  }
  return DEFAULT_VTS_TIERS.map((t) => ({ ...t }))
}

export function getEffectiveEscortTiers(item?: ServiceItem | null): EscortTierRow[] {
  const raw = item?.formula_config?.tiers
  if (Array.isArray(raw) && raw.length > 0 && raw[0].foreign_fixed != null) {
    return raw.map((t, i) => ({
      min_gt: Number(t.min_gt ?? BP_BATAM_ESCORT_TIERS[i]?.min_gt ?? 0),
      max_gt: t.max_gt === null || t.max_gt === undefined ? null : Number(t.max_gt),
      label: String(t.label ?? BP_BATAM_ESCORT_TIERS[i]?.label ?? `Tier ${i + 1}`),
      foreign_fixed: Number(t.foreign_fixed ?? BP_BATAM_ESCORT_TIERS[i]?.foreign_fixed ?? 0),
      foreign_var: Number(t.foreign_var ?? BP_BATAM_ESCORT_TIERS[i]?.foreign_var ?? 120),
      domestic_fixed: Number(t.domestic_fixed ?? BP_BATAM_ESCORT_TIERS[i]?.domestic_fixed ?? 0),
      domestic_var: Number(t.domestic_var ?? BP_BATAM_ESCORT_TIERS[i]?.domestic_var ?? 10),
    }))
  }
  return BP_BATAM_ESCORT_TIERS.map((t) => ({ ...t }))
}

/**
 * Parser aritmetika aman di sisi klien (tanpa `eval`) yang selaras dengan `MaritimeTariff::evaluateSafeExpression`.
 */
export function evaluateSafeFormulaExpression(
  expr: string,
  vars: Record<string, number>,
): number | null {
  const normalized = expr.replace(/×/g, '*').replace(/÷/g, '/')
  const tokens = normalized.match(/\d+(?:\.\d+)?|[a-zA-Z_][a-zA-Z0-9_]*|[+\-*/(),]|\S/g)
  if (!tokens || tokens.length === 0) return null

  let pos = 0

  const parseFactor = (): number | null => {
    if (pos >= tokens.length) return null
    const tok = tokens[pos]
    if (tok === '+') {
      pos++
      return parseFactor()
    }
    if (tok === '-') {
      pos++
      const v = parseFactor()
      return v === null ? null : -v
    }
    if (tok === '(') {
      pos++
      const v = parseExpr()
      if (v === null || tokens[pos] !== ')') return null
      pos++
      return v
    }
    if (/^\d+(?:\.\d+)?$/.test(tok)) {
      pos++
      return Number(tok)
    }
    if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tok)) {
      const name = tok.toLowerCase()
      pos++
      if (tokens[pos] === '(') {
        pos++
        const args: number[] = []
        if (tokens[pos] !== ')') {
          while (true) {
            const arg = parseExpr()
            if (arg === null) return null
            args.push(arg)
            if (tokens[pos] === ',') {
              pos++
              continue
            }
            break
          }
        }
        if (tokens[pos] !== ')') return null
        pos++
        if (name === 'ceil' && args.length === 1) return Math.ceil(args[0])
        if (name === 'floor' && args.length === 1) return Math.floor(args[0])
        if (name === 'round' && args.length === 1) return Math.round(args[0])
        if (name === 'max' && args.length >= 2) return Math.max(...args)
        if (name === 'min' && args.length >= 2) return Math.min(...args)
        return null
      }
      return name in vars ? vars[name] : null
    }
    return null
  }

  const parseTerm = (): number | null => {
    let left = parseFactor()
    if (left === null) return null
    while (tokens[pos] === '*' || tokens[pos] === '/') {
      const op = tokens[pos++]
      const right = parseFactor()
      if (right === null) return null
      if (op === '*') left *= right
      else {
        if (right === 0) return null
        left /= right
      }
    }
    return left
  }

  const parseExpr = (): number | null => {
    let left = parseTerm()
    if (left === null) return null
    while (tokens[pos] === '+' || tokens[pos] === '-') {
      const op = tokens[pos++]
      const right = parseTerm()
      if (right === null) return null
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  const res = parseExpr()
  if (pos !== tokens.length || res === null || !Number.isFinite(res)) return null
  return res
}

export interface TariffSubEntry {
  key: string
  prefix?: string
  label: string
  item?: ServiceItem
  /** Sub-sub items (e.g., PCR Test -> From Hospital / From Clinic) */
  children?: TariffSubEntry[]
  /** Static rate text override when matching PDF appendix/total bills */
  rateLabelOverride?: string
  /** Optional note shown right underneath this sub-entry */
  note?: string
}

export interface TariffGroupRow {
  key: string
  number: string
  title: string
  subtitle?: string
  /** Direct ServiceItem when this row is a single item rather than a parent group */
  item?: ServiceItem
  /** Nested sub-items displayed directly underneath this row */
  subEntries?: TariffSubEntry[]
  /** Static sub-bullets (e.g., hotel lists in Section II.9 / II.10) */
  staticSubs?: Array<{ prefix: string; label: string; rateText: string }>
  /** Static rate label override (e.g., "total bills", "By case / By Request") */
  rateLabelOverride?: string
  /** Optional regulatory note right below the row/formula */
  note?: string
  /** Show inline 8-tier BP Batam Escort Tug table right underneath */
  showEscortTable?: boolean
}

// ============================================================================
// 2. HELPER FORMAT HARGA & RUMUS (PRICE & FORMULA FORMATTERS)
// ============================================================================

export function isFormulaItem(item: ServiceItem): boolean {
  return (
    item.pricing_type === 'gt_block_rate' ||
    item.pricing_type === 'fixed_plus_gt_min' ||
    item.pricing_type === 'tiered_gt_flat' ||
    item.pricing_type === 'tiered_gt_hourly' ||
    item.pricing_type === 'custom_formula'
  )
}

/**
 * Menentukan apakah item memiliki pengali tarif (%) sesuai patokan PDF.
 * Di PDF hanya Pilotage (I.4) dan Port Dues Anchoring (I.6a) yang memiliki pengali %.
 * Escort Tug (I.7), Lightdues (I.8), dan VTS (I.9) tidak memiliki pengali %.
 */
export function hasMultiplier(item: ServiceItem): boolean {
  if (item.pricing_type === 'fixed_plus_gt_min') return true
  if (item.pricing_type === 'gt_block_rate') {
    const days = Number(item.formula_config?.period_days ?? 10)
    return item.code !== 'LIGHT-DUES' && days !== 30
  }
  return false
}

export function readMultiplierPct(cfg?: FormulaConfig | null): string {
  if (!cfg || cfg.multiplier_pct === undefined || cfg.multiplier_pct === null || cfg.multiplier_pct === '') {
    return '100'
  }
  return String(cfg.multiplier_pct)
}

export function formatMoneyDisplay(currency: string, raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined || raw === '') return `${currency} -`
  const num = Number(raw)
  if (Number.isNaN(num)) return `${currency} ${String(raw)}`
  return `${currency} ${num.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

/**
 * Harga utama untuk ditampilkan di kolom kanan (mengutamakan harga umum USD,
 * lalu fallback ke mata uang pertama yang tersedia).
 */
export function getPrimaryRateLabel(item: ServiceItem, override?: string): string {
  if (override) return override
  if (item.pricing_type === 'ad_hoc') {
    return item.quotation_section === 'III' ? 'By case / By Request' : 'USD -'
  }
  if (item.pricing_type === 'cost_plus_percent') {
    return item.default_fee_pct ? `${Number(item.default_fee_pct)}% · total bills` : 'total bills'
  }
  if (isFormulaItem(item)) {
    return 'USD -'
  }

  const usdPrices = (item.prices ?? []).filter((p) => p.currency === 'USD')
  const generalUsd = usdPrices.find((p) => !p.client_id && p.unit_price != null)
  if (generalUsd) return formatMoneyDisplay('USD', generalUsd.unit_price)

  const firstUsd = usdPrices.find((p) => p.unit_price != null)
  if (firstUsd) return formatMoneyDisplay('USD', firstUsd.unit_price)

  return 'USD -'
}

/**
 * Label cara hitung dalam bahasa yang mudah dipahami (tanpa istilah teknis).
 */
export function getPricingMethodLabel(pricingType: ServiceItem['pricing_type']): string {
  switch (pricingType) {
    case 'fixed_unit':
      return 'Harga Tetap (USD)'
    case 'fixed_plus_gt_min':
      return 'Rumus Tetap + Variabel per GT (Min/trip)'
    case 'gt_block_rate':
      return 'Rumus Blok Hari × GT × Tarif'
    case 'tiered_gt_hourly':
      return 'Rumus Tunda Bertingkat GT (per Jam)'
    case 'tiered_gt_flat':
      return 'Tarif Bertingkat Berdasarkan GT (Schedule I–III)'
    case 'custom_formula':
      return 'Rumus Bebas (Custom)'
    case 'cost_plus_percent':
      return 'Handling Fee (% dari Total Tagihan)'
    case 'ad_hoc':
      return 'Sesuai Permintaan (By Case / By Request)'
    default:
      return pricingType
  }
}

/**
 * Mengambil baris harga patokan umum USD (tanpa klien khusus).
 */
export function getGeneralUsdPrice(item: ServiceItem): ServiceItemPrice | null {
  const prices = item.prices ?? []
  return (
    prices.find((p) => !p.client_id && p.currency === 'USD') ??
    prices.find((p) => p.currency === 'USD') ??
    null
  )
}

/**
 * Mengembalikan langkah perhitungan rinci ("berapa × berapa = hasil") untuk simulasi.
 */
export function buildStepByStepCalculation(
  item: ServiceItem,
  params: {
    gt: number
    days: number
    trips: number
    hours: number
    multiplierPct: number
    ratePerGt?: string
    periodDays?: string
    fixedFee?: string
    varRate?: string
    minPerTrip?: string
    minHours?: string
    expression?: string
  },
): { steps: string[]; totalLabel: string } | null {
  const gt = Number.isFinite(params.gt) && params.gt > 0 ? params.gt : 2000
  const multPct = Number.isFinite(params.multiplierPct) ? params.multiplierPct : 100
  const mult = multPct / 100

  if (item.pricing_type === 'fixed_plus_gt_min') {
    const fixed = Number(params.fixedFee || item.formula_config?.fixed_fee || 106)
    const varR = Number(params.varRate || item.formula_config?.var_rate || 0.037)
    const minTrip = Number(params.minPerTrip || item.formula_config?.min_per_trip || 185)
    const trips = Math.max(1, Math.round(params.trips || 2))

    const fixedPart = fixed * mult
    const varPart = gt * varR * mult
    const rawPerTrip = fixedPart + varPart
    const appliedPerTrip = Math.max(minTrip, rawPerTrip)
    const total = appliedPerTrip * trips

    const steps = [
      `Fixed / trip = US$${fixed.toFixed(2)} × ${multPct}% = US$${fixedPart.toFixed(2)}`,
      `Variable / trip = ${gt.toLocaleString('de-DE')} GT × US$${varR} × ${multPct}% = US$${varPart.toFixed(2)}`,
      `Subtotal / trip = US$${rawPerTrip.toFixed(2)}${rawPerTrip < minTrip ? ` → kena min. US$${minTrip.toFixed(2)}/trip` : ''}`,
      `${trips} trip × US$${appliedPerTrip.toFixed(2)} = US$${total.toFixed(2)}`,
    ]
    return { steps, totalLabel: `USD ${total.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }
  }

  if (item.pricing_type === 'gt_block_rate') {
    const period = Math.max(1, Number(params.periodDays || item.formula_config?.period_days || 10))
    const rate = Number(params.ratePerGt || item.formula_config?.rate_per_gt || 0.11)
    const days = Math.max(1, Math.round(params.days || period))
    const blocks = Math.max(1, Math.ceil(days / period))
    const useMult = hasMultiplier(item)
    const total = blocks * gt * rate * (useMult ? mult : 1)

    const steps = [
      `Jumlah blok = ⌈${days} hari ÷ ${period} hari⌉ = ${blocks} blok`,
      useMult
        ? `Hitungan = ${blocks} blok × ${gt.toLocaleString('de-DE')} GT × US$${rate} × ${multPct}%`
        : `Hitungan = ${blocks} blok × ${gt.toLocaleString('de-DE')} GT × US$${rate}`,
    ]
    return { steps, totalLabel: `USD ${total.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }
  }

  if (item.pricing_type === 'tiered_gt_hourly') {
    const minH = Number(params.minHours || item.formula_config?.min_hours_per_way || 2.17)
    const hours = Math.max(minH, Number(params.hours || minH))
    const tiers = getEffectiveEscortTiers(item)
    const tier =
      tiers.find((t) => gt >= t.min_gt && (t.max_gt === null || gt <= t.max_gt)) ??
      tiers[tiers.length - 1]
    const fixedPart = hours * tier.foreign_fixed
    const varPart = hours * tier.foreign_var * gt
    const totalIdr = fixedPart + varPart

    const steps = [
      `Tier GT (${tier.label}): Tetap Rp ${tier.foreign_fixed.toLocaleString('de-DE')} · Var Rp ${tier.foreign_var}/GT`,
      `Tetap = ${hours} jam × Rp ${tier.foreign_fixed.toLocaleString('de-DE')} = Rp ${Math.round(fixedPart).toLocaleString('de-DE')}`,
      `Variabel = ${hours} jam × Rp ${tier.foreign_var} × ${gt.toLocaleString('de-DE')} GT = Rp ${Math.round(varPart).toLocaleString('de-DE')}`,
    ]
    return { steps, totalLabel: `Rp ${Math.round(totalIdr).toLocaleString('de-DE')} (konversi ke USD saat invoice)` }
  }

  if (item.pricing_type === 'tiered_gt_flat') {
    const tiers = getEffectiveVtsTiers(item)
    const idx = tiers.findIndex((t) => gt >= t.min_gt && (t.max_gt === null || gt <= t.max_gt))
    const tier = idx >= 0 ? tiers[idx] : tiers[tiers.length - 1]
    const schedName = `Schedule ${['I', 'II', 'III'][idx >= 0 ? idx : tiers.length - 1] ?? (idx + 1)} (${tier.label})`
    const baseUsd = Number(tier.foreign_rate)
    const steps = [
      `${gt.toLocaleString('de-DE')} GT masuk ${schedName}`,
      `Tarif = US$${baseUsd.toFixed(2)}`,
    ]
    return { steps, totalLabel: `USD ${baseUsd.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` }
  }

  if (item.pricing_type === 'custom_formula') {
    const expr = (params.expression ?? item.formula_config?.expression ?? '').trim()
    if (!expr) return null
    const days = Math.max(1, Number(params.days || 1))
    const trips = Math.max(1, Number(params.trips || 1))
    const hours = Math.max(0, Number(params.hours || 1))
    const result = evaluateSafeFormulaExpression(expr, {
      gt,
      gr: gt,
      hari: days,
      days,
      trip: trips,
      trips,
      jam: hours,
      hours,
      qty: trips,
      loa: 70,
    })
    if (result === null) {
      return { steps: ['Rumus belum valid — cek operator/variabel (GT, hari, trip, jam, qty).'], totalLabel: '—' }
    }
    return {
      steps: [
        `Rumus: ${expr}`,
        `Dengan GT=${gt.toLocaleString('de-DE')}, hari=${days}, trip=${trips}, jam=${hours}`,
      ],
      totalLabel: `USD ${result.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    }
  }

  return null
}

/**
 * Mengembalikan daftar harga tambahan (kosong untuk master patokan USD agar tidak memunculkan diskon/klien demo).
 */
export function getSubPriceLines(_item: ServiceItem): Array<{ id: string; label: string; value: string }> {
  return []
}

/**
 * Baris-baris rumus perhitungan sesuai PDF untuk ditampilkan langsung di bawah item.
 */
export function getFormulaLines(item: ServiceItem): string[] {
  const cfg = item.formula_config ?? {}
  const mult = readMultiplierPct(cfg)

  switch (item.pricing_type) {
    case 'fixed_plus_gt_min': {
      const fixed = cfg.fixed_fee != null ? Number(cfg.fixed_fee).toFixed(2) : '106.00'
      const varRate = cfg.var_rate != null ? String(cfg.var_rate) : '0.037'
      const minTrip = cfg.min_per_trip != null ? Number(cfg.min_per_trip).toFixed(2) : '185.00'
      return [
        `Fixed Rate = 2 × US$${fixed} × ${mult}%`,
        `Variable Rate = 2 × GT × US$${varRate} × ${mult}%`,
        `Minimum charge US$${minTrip}/trip`,
      ]
    }
    case 'gt_block_rate': {
      const days = cfg.period_days ?? 10
      const rate = cfg.rate_per_gt != null ? String(cfg.rate_per_gt) : '0.11'
      if (!hasMultiplier(item)) {
        return [`Per ${days} days : 1 × GT × US$${rate}`]
      }
      return [`(block ${days} days) × GT × US$${rate} × ${mult}%`]
    }
    case 'tiered_gt_hourly': {
      const minHours = cfg.min_hours_per_way != null ? String(cfg.min_hours_per_way) : '2.17'
      return [
        `(${minHours} × Fixed Rate Vessel IDR) + (${minHours} × Variable Rate Vessel IDR × GT)`,
        `Minimum charge ${minHours} hours/way`,
      ]
    }
    case 'tiered_gt_flat': {
      const tiers = getEffectiveVtsTiers(item)
      return tiers.map(
        (t, i) =>
          `Schedule ${['I', 'II', 'III'][i] ?? i + 1} (${t.label}) : USD ${Number(t.foreign_rate).toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
      )
    }
    case 'custom_formula': {
      const expr = typeof cfg.expression === 'string' ? cfg.expression.trim() : ''
      return expr ? [`Rumus: ${expr}`] : ['Rumus bebas (belum diisi)']
    }
    default: {
      if (item.code === 'MOOR-DUES') {
        return ['(day) × GT × US$0.10 × 50%']
      }
      return []
    }
  }
}

// ============================================================================
// 3. PEMETAAN HIERARKI SESUAI PDF (PDF HIERARCHY BUILDER)
// ============================================================================

export function buildPdfSectionGroups(
  section: QuotationSection,
  sectionItems: ServiceItem[],
): TariffGroupRow[] {
  const byCode = new Map<string, ServiceItem>()
  for (const item of sectionItems) {
    byCode.set(item.code.toUpperCase(), item)
  }
  const used = new Set<string>()
  const take = (code: string): ServiceItem | undefined => {
    const found = byCode.get(code.toUpperCase())
    if (found) used.add(found.id)
    return found
  }

  const groups: TariffGroupRow[] = []

  if (section === 'I') {
    const agency = take('AGENCY-FEE')
    if (agency) {
      groups.push({ key: 'I-1', number: '1.', title: 'Agency Fees', item: agency })
    }
    const pkka = take('PKKA-PROC')
    if (pkka) {
      groups.push({
        key: 'I-2',
        number: '2.',
        title: 'Apply PKKA (Sailing Routine Permit) for Foreign flag vessel',
        item: pkka,
      })
    }
    const ciqp = take('CIQP-CLR')
    if (ciqp) {
      groups.push({
        key: 'I-3',
        number: '3.',
        title: 'Inward/Outward clearance for Customs Immigration Quarantine and Port (CIQP)',
        subtitle: 'incl. CIQP inspection on board vessel at Anchorage',
        item: ciqp,
      })
    }
    const pilotage = take('PILOTAGE')
    if (pilotage) {
      groups.push({
        key: 'I-4',
        number: '4.',
        title: 'Pilotage for vessel on Arrival & Departure',
        item: pilotage,
      })
    }
    const pob = take('POB-PREM')
    if (pob) {
      groups.push({
        key: 'I-5',
        number: '5.',
        title: 'Pilot On Board Premium for Arrival & Departure',
        item: pob,
      })
    }

    const portDues = take('PORT-DUES')
    const moorDues = take('MOOR-DUES')
    if (portDues || moorDues) {
      const subs: TariffSubEntry[] = []
      if (portDues) {
        subs.push({
          key: 'I-6a',
          prefix: 'a.',
          label: 'Anchoring dues for a block of 10 days',
          item: portDues,
        })
      }
      if (moorDues) {
        subs.push({
          key: 'I-6b',
          prefix: 'b.',
          label: 'Mooring/Berthage dues per day',
          item: moorDues,
          note: 'Note: Start from November 2021, Mooring will not be charged by Authority. If later the regulation changes, we will charge accordingly.',
        })
      }
      groups.push({
        key: 'I-6',
        number: '6.',
        title: 'Port Dues',
        subEntries: subs,
      })
    }

    const escort = take('ESCORT-TUG')
    if (escort) {
      groups.push({
        key: 'I-7',
        number: '7.',
        title:
          'Escort Tug for vessel on Arrival & Departure (escort tug from pilotage area to shipyard/shipyard to pilotage area)',
        item: escort,
        showEscortTable: true,
        note: 'For vessel by about 70m of length, it is mandatory to engage Assist Tug for vessel arrival and departure.',
      })
    }

    const lightdues = take('LIGHT-DUES')
    if (lightdues) {
      groups.push({
        key: 'I-8',
        number: '8.',
        title: 'Lightdues / Navigation (per 30 days)',
        item: lightdues,
      })
    }

    const vts = take('VTS-FEE')
    if (vts) {
      groups.push({
        key: 'I-9',
        number: '9.',
        title: 'Vessel Traffic Service',
        item: vts,
      })
    }

    const cargo = take('CARGO-CLR')
    const load = take('LOAD-PERMIT')
    if (cargo || load) {
      const subs: TariffSubEntry[] = []
      if (cargo) {
        subs.push({
          key: 'I-10a',
          prefix: '–',
          label: 'Cargo clearance (incoming/outgoing)',
          item: cargo,
        })
      }
      if (load) {
        subs.push({
          key: 'I-10b',
          prefix: '–',
          label: 'Loading/unloading permit',
          item: load,
        })
      }
      groups.push({
        key: 'I-10',
        number: '10.',
        title: 'Other relevant permit if applicable',
        subEntries: subs,
      })
    }
  } else if (section === 'II') {
    // 1. Covid test
    const antigen = take('COVID-ANTIGEN')
    const pcrHosp = take('COVID-PCR-HOSP')
    const pcrClinic = take('COVID-PCR-CLINIC')
    const officer = take('COVID-OFFICER')
    if (antigen || pcrHosp || pcrClinic || officer) {
      const subs: TariffSubEntry[] = []
      if (antigen) {
        subs.push({
          key: 'II-1a',
          prefix: 'a.',
          label: 'Arrange Rapid Test Antigen on board the vessel',
          item: antigen,
        })
      }
      if (pcrHosp || pcrClinic) {
        const pcrChildren: TariffSubEntry[] = []
        if (pcrHosp) pcrChildren.push({ key: 'II-1b-h', prefix: '-', label: 'From Hospital', item: pcrHosp })
        if (pcrClinic) pcrChildren.push({ key: 'II-1b-c', prefix: '-', label: 'From Clinic', item: pcrClinic })
        subs.push({
          key: 'II-1b',
          prefix: 'b.',
          label: 'Arrange PCR Test on board the vessel',
          children: pcrChildren,
        })
      }
      if (officer) {
        subs.push({
          key: 'II-1c',
          prefix: 'c.',
          label: 'Arrange officer on board the vessel for test',
          item: officer,
        })
      }
      groups.push({ key: 'II-1', number: '1.', title: 'Covid test', subEntries: subs })
    }

    // 2. Quarantine Hotel
    const quarJkt = take('HOTEL-QUAR-JKT')
    const quarBtm = take('HOTEL-QUAR-BTM')
    if (quarJkt || quarBtm) {
      const subs: TariffSubEntry[] = []
      if (quarJkt) {
        subs.push({
          key: 'II-2a',
          prefix: 'a.',
          label: '15% agent handling fee for hotel at Jakarta',
          item: quarJkt,
          rateLabelOverride: 'see appendix 1',
        })
      }
      if (quarBtm) {
        subs.push({
          key: 'II-2b',
          prefix: 'b.',
          label: '15% agent handling fee for hotel at Batam',
          item: quarBtm,
          rateLabelOverride: 'see appendix 1',
        })
      }
      groups.push({ key: 'II-2', number: '2.', title: 'Quarantine Hotel', subEntries: subs })
    }

    // 3. On-Signer arrival and VISA
    const onSignerDefs: Array<[string, string, string]> = [
      ['VISA-C13', 'a.', 'C13 VISA Processing'],
      ['VISA-C13-EXP', 'b.', 'C13 VISA Processing (EXPRESS)'],
      ['VISA-C18', 'c.', 'C18 VISA Processing'],
      ['VISA-D17', 'd.', 'D17 Multiple VISA Processing'],
      ['SIGN-ON', 'e.', 'Sign-on Immigration'],
      ['JKT-ESCORT', 'f.', 'Arrival via Jakarta Airport (Escort)'],
      ['JKT-MEET', 'g.', 'Arrival via Jakarta Airport (Meet & Greet only)'],
    ]
    const onSignerSubs: TariffSubEntry[] = []
    for (const [code, prefix, label] of onSignerDefs) {
      const item = take(code)
      if (item) onSignerSubs.push({ key: `II-3-${code}`, prefix, label, item })
    }
    if (onSignerSubs.length > 0) {
      groups.push({
        key: 'II-3',
        number: '3.',
        title: 'On-Signer arrival and VISA',
        subEntries: onSignerSubs,
      })
    }

    // 4. Off-Signer, Departure and EPO/ERP
    const offSignerDefs: Array<[string, string, string]> = [
      ['EPO-BTM', 'a.', 'Exit Permit Only (EPO) for Off-Signer'],
      ['EPO-JKT', 'b.', 'Exit Permit Only (EPO) for Off-Signer + Immigration Escort for Offsigner via Jakarta'],
      ['ERP-RETR', 'c.', 'Exit Re-entry permit (ERP) for DAHSUSKIM retraction (crew depart with vessel)'],
      ['SIGN-OFF', 'd.', 'Sign-off Immigration'],
    ]
    const offSignerSubs: TariffSubEntry[] = []
    for (const [code, prefix, label] of offSignerDefs) {
      const item = take(code)
      if (item) offSignerSubs.push({ key: `II-4-${code}`, prefix, label, item })
    }
    if (offSignerSubs.length > 0) {
      groups.push({
        key: 'II-4',
        number: '4.',
        title: 'Off-Signer, Departure and Exit permit Only (EPO) / Exit Re-entry permit (ERP)',
        subEntries: offSignerSubs,
      })
    }

    // 5. Crew Work/Stay Permit
    const stayDefs: Array<[string, string, string]> = [
      ['DAHSUSKIM-CONV', 'a.', 'SK Dahsuskim + Implementation + MERP with Conversion'],
      ['DAHSUSKIM', 'b.', 'SK Dahsuskim + Implementation + MERP'],
      ['IMMIG-LOP', 'c.', 'Immigration Report/Letter of Protection (LOP)'],
      ['SHOREPASS', 'd.', 'Shorepass /person /7 days'],
      ['OVERSTAY', 'e.', 'Over stay /day/pax'],
    ]
    const staySubs: TariffSubEntry[] = []
    for (const [code, prefix, label] of stayDefs) {
      const item = take(code)
      if (item) staySubs.push({ key: `II-5-${code}`, prefix, label, item })
    }
    if (staySubs.length > 0) {
      groups.push({
        key: 'II-5',
        number: '5.',
        title: 'Crew Work/Stay Permit (If crew stay long in Indonesia)',
        subEntries: staySubs,
      })
    }

    // 6. IMTA & DPKK
    const imta = take('IMTA-DPKK')
    if (imta) {
      groups.push({
        key: 'II-6',
        number: '6.',
        title: 'IMTA & DPKK (only applicable for Foreign crew working in the vessel with Indonesian flag)',
        item: imta,
      })
    }

    // 7. Transportation
    const transDefs: Array<[string, string, string]> = [
      ['TRANS-AIR-YARD-4', 'a.', 'From Batam Airport to Shipyard / Hotel (max. 4 person)'],
      ['TRANS-YARD-AIR-4', 'b.', 'From Shipyard/Hotel to Batam Airport (max. 4 person)'],
      ['TRANS-AIR-YARD-4P', 'c.', 'From Batam Airport to Shipyard / Hotel (more than 4 person)'],
      ['TRANS-YARD-AIR-4P', 'd.', 'From Shipyard/Hotel to Batam Airport (more than 4 person)'],
      ['LAUNCH-SEKUPANG', 'e.', 'Boat charges to anchorage area (Sekupang Anchorage Area)'],
    ]
    const transSubs: TariffSubEntry[] = []
    for (const [code, prefix, label] of transDefs) {
      const item = take(code)
      if (item) transSubs.push({ key: `II-7-${code}`, prefix, label, item })
    }
    if (transSubs.length > 0) {
      groups.push({
        key: 'II-7',
        number: '7.',
        title: 'Transportation',
        subEntries: transSubs,
      })
    }

    // 8. Hospitalization
    const hosp = take('HOSP-MED')
    if (hosp) {
      groups.push({
        key: 'II-8',
        number: '8.',
        title: '18% agent handling fee for crew (in the event of hospitalization, etc)',
        item: hosp,
        rateLabelOverride: 'total bills',
      })
    }

    // 9. Hotel Batam incl. transport
    const hotelIncl = take('HOTEL-BTM-INCL')
    if (hotelIncl) {
      groups.push({
        key: 'II-9',
        number: '9.',
        title: '15% agent handling fee for hotel at Batam (not quarantine hotel)',
        subtitle: 'incl. transportation Hotel-Shipyard-Hotel',
        item: hotelIncl,
        rateLabelOverride: 'see appendix 2',
        staticSubs: [
          { prefix: 'a.', label: 'Holiday Inn', rateText: 'see appendix 2' },
          { prefix: 'b.', label: 'Harris Resort Waterfront', rateText: 'see appendix 2' },
          { prefix: 'c.', label: 'Batam City Hotel', rateText: 'see appendix 2' },
          { prefix: 'd.', label: 'OS Hotel Tanjung Uncang', rateText: 'see appendix 2' },
        ],
      })
    }

    // 10. Hotel Batam excl. transport
    const hotelExcl = take('HOTEL-BTM-EXCL')
    if (hotelExcl) {
      groups.push({
        key: 'II-10',
        number: '10.',
        title: '15% agent handling fee for hotel at Batam (not quarantine hotel)',
        subtitle: 'exclude transportation Hotel-Shipyard-Hotel',
        item: hotelExcl,
        rateLabelOverride: 'see appendix 2',
        staticSubs: [
          { prefix: 'a.', label: 'Marriot Hotel', rateText: 'see appendix 2' },
          { prefix: 'b.', label: 'Swiss-belhotel Harbourbay', rateText: 'see appendix 2' },
          { prefix: 'c.', label: 'Asialink', rateText: 'see appendix 2' },
        ],
      })
    }

    // 11. Air ticket
    const airTkt = take('AIR-TKT')
    if (airTkt) {
      groups.push({
        key: 'II-11',
        number: '11.',
        title: '15% agent handling fee for air ticket (Jakarta-Batam)',
        item: airTkt,
        rateLabelOverride: 'total bills',
      })
    }
  } else if (section === 'III') {
    const optDefs: Array<[string, string, string]> = [
      ['HOT-WORK', '1.', 'Hot work permit'],
      ['PSC-INSP', '2.', 'PSC (Port State Control) Inspection'],
      ['PSC-OFFICER', '3.', 'PSC Officer inspection'],
      ['SEA-TRIAL', '4.', 'Apply Sea Trial Permit'],
      ['BOLLARD-PULL', '5.', 'Apply Bollard Pull test permit'],
      ['SHIFT-PERMIT', '6.', 'Apply Shifting Permit'],
      ['SSCEC-STD', '7.', 'Renew SSCEC'],
      ['SSCEC-LG', '8.', 'Renew SSCEC (Above GRT 10,000)'],
      ['DRONE-VID', '9.', 'Video by Drone /15 minutes'],
      ['BUNKER-PERMIT', '10.', 'Apply Bunker Permit'],
    ]
    for (const [code, number, title] of optDefs) {
      const item = take(code)
      if (item) {
        groups.push({
          key: `III-${code}`,
          number,
          title,
          item,
          rateLabelOverride: 'By case / By Request',
        })
      }
    }
  }

  // Append any custom items added by user outside the standard PDF list
  let nextNum = groups.length + 1
  for (const item of sectionItems) {
    if (!used.has(item.id)) {
      groups.push({
        key: `custom-${item.id}`,
        number: `${nextNum}.`,
        title: item.name,
        item,
      })
      nextNum += 1
    }
  }

  return groups
}
