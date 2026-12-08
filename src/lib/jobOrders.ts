/**
 * ============================================================================
 * @file jobOrders.ts
 * @description Helper format tampilan informasi Job Order (seperti daftar PIC).
 * ============================================================================
 */

import type { JobOrder } from '@/types'

// ============================================================================
// 1. HELPER FORMAT JOB ORDER (JOB ORDER HELPERS)
// ============================================================================

/** Who is on it: the two PIC accounts, else the free-text PIC of a job order created before B3. */
export const picNames = (c: JobOrder): string =>
  [c.marketing_pic?.name, c.ops_pic?.name].filter(Boolean).join(' · ') || c.pic_internal || '—'
