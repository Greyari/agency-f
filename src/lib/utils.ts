/**
 * ============================================================================
 * @file utils.ts
 * @description Utilitas penggabungan kelas CSS Tailwind (`cn`) menggunakan
 *              `clsx` dan `tailwind-merge` untuk mencegah konflik kelas utilitas.
 * ============================================================================
 */

import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

// ============================================================================
// 1. HELPER KELAS CSS (CLASS MERGE UTILITY)
// ============================================================================

/**
 * Menggabungkan nama kelas CSS secara kondisional dan menyelesaikan konflik Tailwind.
 */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
