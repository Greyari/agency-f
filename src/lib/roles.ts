/**
 * ============================================================================
 * @file roles.ts
 * @description Daftar peran (roles) standar aplikasi dan pemetaan kunci
 *              terjemahan i18n untuk label tampilan tiap peran.
 * ============================================================================
 */

import type { Role } from '@/types'

// ============================================================================
// 1. KONSTANTA PERAN & KUNCI TERJEMAHAN (ROLES & LABELS)
// ============================================================================

/** Daftar peran resmi pengguna pada aplikasi. */
export const ROLES: Role[] = ['Admin', 'Ops', 'Finance', 'PR']

/** Pemetaan kode peran ke kunci kamus i18n. */
export const roleLabelKey: Record<string, string> = {
  Admin: 'users.roleAdmin',
  Ops: 'users.roleOps',
  Finance: 'users.roleFinance',
  PR: 'users.rolePR',
}
