/**
 * ============================================================================
 * @file money.ts
 * @description Kalkulator pratinjau uang berbasis `bigint` (satuan sen & mili)
 *              agar perhitungan UI bebas galat presisi floating-point.
 *
 * ALUR KERJA (PRECISION PREVIEW FLOW):
 * 1. `toCents` & `fromCents` mengonversi string desimal menjadi integer sen.
 * 2. `percentOfCents` menghitung persentase dengan pembulatan half-up sama
 *    seperti backend Laravel.
 * 3. `multipliesToAmount` memverifikasi apakah `qty × unit_price` tepat sama
 *    dengan `amount` hingga ke sen terdekat.
 * ============================================================================
 */

// ============================================================================
// 1. KONVERSI SEN & ARITMETIKA PRESISI (INTEGER CENTS HELPERS)
// ============================================================================

/**
 * Money the browser only previews. The API owns every stored amount: the SPA sends what was typed, as a string, and
 * shows what came back. These helpers exist so a preview never goes through a float (`Number` loses digits past 15).
 */

/** Decimal strings as integer cents, so a preview never goes through a float. */
export function toCents(value: string | null | undefined): bigint {
  const text = (value ?? '').trim()
  if (!/^-?\d*(\.\d*)?$/.test(text) || text === '' || text === '-' || text === '.') return 0n
  const negative = text.startsWith('-')
  const [whole, fraction = ''] = text.replace('-', '').split('.')
  const cents = BigInt(whole || '0') * 100n + BigInt((fraction + '00').slice(0, 2))
  return negative ? -cents : cents
}

/** Mengubah integer sen kembali menjadi string desimal 2 angka di belakang koma. */
export function fromCents(cents: bigint): string {
  const negative = cents < 0n
  const abs = negative ? -cents : cents
  return `${negative ? '-' : ''}${abs / 100n}.${(abs % 100n).toString().padStart(2, '0')}`
}

/** billing × pct / 100, half up, the same rounding the API uses. Preview only: the API's answer is what is stored. */
export function percentOfCents(billingCents: bigint, percent: string): bigint {
  const basisPoints = toCents(percent)
  return (billingCents * basisPoints + 5000n) / 10000n
}

// ============================================================================
// 2. VALIDASI PERKALIAN KUANTITAS & HARGA SATUAN (QTY × UNIT PRICE)
// ============================================================================

/** A non-negative decimal string as an integer count of 1/1000 (a quantity has up to three places). */
function toMilli(value: string | null | undefined): bigint {
  const text = (value ?? '').trim()
  if (!/^\d+(\.\d*)?$/.test(text)) return 0n
  const [whole, fraction = ''] = text.split('.')
  return BigInt(whole) * 1000n + BigInt((fraction + '000').slice(0, 3))
}

/**
 * Does qty × unit price give this amount to the cent? The PDF prints a line's quantity and unit price only when it does
 * (a 50% term or a cost-plus line would otherwise show two numbers that do not give the third), and so does the invoice
 * page. Same rounding as the API: half up, at two places.
 */
export function multipliesToAmount(
  qty: string | null | undefined,
  unitPrice: string | null | undefined,
  amount: string | null | undefined,
): boolean {
  if (qty == null || unitPrice == null || amount == null) return false
  // milli-units × cents = 1/100000 of a currency unit; cents are 1/100 of it.
  const product = toMilli(qty) * toCents(unitPrice)
  return (product + 500n) / 1000n === toCents(amount)
}
