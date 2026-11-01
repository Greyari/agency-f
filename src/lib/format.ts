import { format, parseISO, isValid } from 'date-fns'
import { id as idLocale, enUS as enLocale } from 'date-fns/locale'

/**
 * P2 #18 — Centralised, consistent date formatting. The app standardises on
 * the Indonesian numeric convention `dd-MM-yyyy` for tables/forms, with a
 * localized long variant for headings.
 */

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
