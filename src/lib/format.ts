/**
 * ============================================================================
 * @file format.ts
 * @description Utilitas pemformatan tanggal, waktu Jakarta, nominal uang presisi
 *              tinggi berbasis `Intl.NumberFormat`, kuantitas, dan ukuran berkas.
 *
 * ALUR KERJA (FORMATTING FLOW):
 * 1. Pemformatan tanggal menggunakan konvensi `dd-MM-yyyy` dan zona bisnis
 *    `Asia/Jakarta` untuk tanggal hari ini (`todayInJakarta`).
 * 2. Pemformatan nominal desimal (`formatAmount`, `formatQty`) meneruskan string
 *    desimal langsung ke `Intl.NumberFormat` agar tidak kehilangan presisi float.
 * ============================================================================
 */

import { format, parseISO, isValid } from 'date-fns'
import { id as idLocale, enUS as enLocale } from 'date-fns/locale'

// ============================================================================
// 1. PEMFORMATAN TANGGAL & WAKTU (DATE & TIME FORMATTERS)
// ============================================================================

function toDate(value?: string | Date | null): Date | null {
  if (!value) return null
  const d = typeof value === 'string' ? parseISO(value) : value
  return isValid(d) ? d : null
}

/** dd-MM-yyyy (e.g. 07-06-2026). Returns the placeholder for empty/invalid. */
export function formatDate(value?: string | Date | null, placeholder = '—'): string {
  const d = toDate(value)
  return d ? format(d, 'dd-MM-yyyy') : placeholder
}

/** dd-MM-yyyy HH:mm. */
export function formatDateTime(value?: string | Date | null, placeholder = '—'): string {
  const d = toDate(value)
  return d ? format(d, 'dd-MM-yyyy HH:mm') : placeholder
}

/** Today's calendar day in the server's business time zone (Asia/Jakarta) as `yyyy-MM-dd`: what the API checks a date against. */
export function todayInJakarta(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)
}

/** An ISO instant from the API as the value of an <input type="datetime-local">, in the browser's time zone. */
export function toDateTimeLocal(value?: string | null): string {
  const d = toDate(value)
  return d ? format(d, "yyyy-MM-dd'T'HH:mm") : ''
}

/** Localized long form, e.g. "07 Juni 2026" / "07 June 2026". */
export function formatDateLong(value?: string | Date | null, lang = 'id', placeholder = '—'): string {
  const d = toDate(value)
  if (!d) return placeholder
  return format(d, 'dd MMMM yyyy', { locale: lang === 'id' ? idLocale : enLocale })
}

// ============================================================================
// 2. PEMFORMATAN MATA UANG & DESIMAL PRESISI (MONEY & DECIMAL FORMATTERS)
// ============================================================================

/**
 * Currency-aware money formatting. IDR is conventionally shown with no
 * decimals; USD/SGD with two. Returns "USD 1,234.50" / "IDR 14,000,000".
 */
export function formatMoney(currency: string, amount: string | number): string {
  const value = typeof amount === 'string' ? Number(amount) : amount
  const fractionDigits = currency === 'IDR' ? 0 : 2
  const formatted = Number.isFinite(value)
    ? value.toLocaleString(undefined, {
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
      })
    : '0'
  return `${currency} ${formatted}`
}

/**
 * One decimal string, formatted the way the browser's locale writes numbers: both the group and the decimal separator
 * come from Intl ("1,234.50" in en-US, "1.234,50" in id-ID), so the money of one screen never mixes two conventions.
 * Intl reads a decimal STRING exactly (no float in between), so a 15-digit amount shows what is stored. Anything that is
 * not a plain decimal comes back unchanged. Every amount, quantity and percentage of the invoice and job sheet screens
 * goes through here.
 */
function formatDecimal(value: string, minFraction: number, maxFraction: number): string {
  const text = value.trim()
  if (!/^-?\d+(?:\.\d+)?$/.test(text)) return value
  return decimalFormatter(minFraction, maxFraction).format(text as `${number}`)
}

/** One formatter per precision: a table of a few hundred cells would otherwise build a few hundred of them. */
const decimalFormatters = new Map<string, Intl.NumberFormat>()
function decimalFormatter(minFraction: number, maxFraction: number): Intl.NumberFormat {
  const key = `${minFraction}:${maxFraction}`
  let formatter = decimalFormatters.get(key)
  if (!formatter) {
    formatter = new Intl.NumberFormat(undefined, {
      minimumFractionDigits: minFraction,
      maximumFractionDigits: maxFraction,
    })
    decimalFormatters.set(key, formatter)
  }
  return formatter
}

/**
 * A stored money amount with its two places, in every currency. `formatMoney` rounds IDR to whole units, which would
 * hide the cents the database keeps; the job sheet and the invoices show what is stored.
 */
export function formatAmount(value?: string | number | null, placeholder = '—'): string {
  if (value === null || value === undefined || value === '') return placeholder
  return formatDecimal(String(value), 2, 2)
}

/** `formatAmount` with the currency in front: "USD 1,234.50", "IDR 14,000,000.00". */
export function formatCurrencyAmount(currency: string, value?: string | number | null, placeholder = '—'): string {
  const text = formatAmount(value, placeholder)
  return text === placeholder ? placeholder : `${currency} ${text}`
}

/** A quantity or percentage without trailing zeros: "1.000" -> "1", "2.500" -> "2.5". */
export function formatQty(value?: string | number | null, placeholder = '—'): string {
  if (value === null || value === undefined || value === '') return placeholder
  return formatDecimal(String(value), 0, 3)
}

// ============================================================================
// 3. PEMFORMATAN UKURAN BERKAS (FILE SIZE FORMATTER)
// ============================================================================

/** File size as people read it: "812 B", "14.2 KB", "3.1 MB". */
export function formatFileSize(bytes?: number | null, placeholder = '—'): string {
  if (bytes === null || bytes === undefined) return placeholder
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
