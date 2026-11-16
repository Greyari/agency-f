import type { JobOrder } from '@/types'

/** Who is on it: the two PIC accounts, else the free-text PIC of a job order created before B3. */
export const picNames = (c: JobOrder) => [c.marketing_pic?.name, c.ops_pic?.name].filter(Boolean).join(' · ') || c.pic_internal || '—'
