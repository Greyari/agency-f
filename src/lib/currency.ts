/**
 * ============================================================================
 * @file currency.ts
 * @description Konstanta dan tipe mata uang yang didukung sistem secara terpadu
 *              untuk job order, klien, katalog layanan, dan invoice.
 * ============================================================================
 */

// ============================================================================
// 1. KONSTANTA & TIPE MATA UANG (CURRENCY DEFINITIONS)
// ============================================================================

/** The API's Invoice::CURRENCIES: one list for job orders, clients and invoices. */
export const CURRENCIES = ['USD', 'SGD', 'IDR'] as const

/** Kode mata uang valid pada aplikasi. */
export type Currency = (typeof CURRENCIES)[number]
