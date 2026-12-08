/**
 * ============================================================================
 * @file SessionsList.tsx
 * @description Daftar sesi login aktif untuk akun sendiri (`/auth/sessions`)
 *              maupun milik pengguna lain yang dikelola admin (`/users/{id}/sessions`).
 *
 * ALUR KERJA (SESSION MANAGEMENT FLOW):
 * 1. Mengambil daftar sesi dari endpoint sesuai prop `userId` (sendiri vs admin).
 * 2. Menyediakan mutasi pencabutan satu sesi (`revoke`) atau seluruh sesi lain/semua
 *    sesi (`revokeAll`), lalu menginvalidasi query terkait.
 * 3. Merender metadata perangkat, IP, lokasi, dan waktu aktivitas terakhir.
 * ============================================================================
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Laptop, LogOut, MapPin, Smartphone } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'
import type { SessionItem } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'

// ============================================================================
// 1. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Where an account is signed in. `userId` undefined = the signed-in user's own sessions (/auth/sessions); a number =
 * an administrator looking at that user's (/users/{id}/sessions). Ending a session makes its next request fail.
 */
export default function SessionsList({ userId }: { userId?: number }) {
  // --- A. Konfigurasi Query & Mutasi ---
  const { t } = useTranslation()
  const qc = useQueryClient()
  const own = userId === undefined
  const base = own ? '/auth/sessions' : `/users/${userId}/sessions`
  const queryKey = ['sessions', own ? 'own' : userId]

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey,
    queryFn: async () => (await api.get<{ data: SessionItem[] }>(base)).data.data,
  })

  const revoke = useMutation({
    mutationFn: (id: string) => api.delete(`${base}/${id}`),
    onSuccess: () => {
      toast.success(t('sessions.ended'))
      void qc.invalidateQueries({ queryKey })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const revokeAll = useMutation({
    mutationFn: () =>
      own
        ? api.post<{ revoked: number }>('/auth/sessions/revoke-others')
        : api.delete<{ revoked: number }>(base),
    onSuccess: (res) => {
      toast.success(t('sessions.endedMany', { count: res.data.revoked }))
      void qc.invalidateQueries({ queryKey })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  // --- B. Derivasi Data Tampilan ---
  const rows = data ?? []
  const others = rows.filter((s) => !s.current)

  const place = (s: SessionItem) =>
    s.location === 'internal' ? t('sessions.internal') : s.location ?? t('sessions.unknown')

  // --- C. Render Antarmuka ---
  return (
    <div className="space-y-4" data-testid="sessions-list">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{own ? t('sessions.ownHelp') : t('sessions.adminHelp')}</p>
        {others.length > 0 && (
          <Button variant="outline" size="sm" disabled={revokeAll.isPending} onClick={() => revokeAll.mutate()}>
            <LogOut className="mr-1 size-4" /> {own ? t('sessions.endOthers') : t('sessions.endAll')}
          </Button>
        )}
      </div>

      {isLoading && <Skeleton className="h-16 w-full" />}
      {isError && <QueryError onRetry={() => void refetch()} />}
      {!isLoading && !isError && rows.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('sessions.none')}</p>
      )}

      <ul className="divide-y rounded-md border">
        {rows.map((s) => {
          const Icon = s.platform === 'iOS' || s.platform === 'Android' ? Smartphone : Laptop
          return (
            <li key={s.id} data-testid="session-row" className="flex flex-wrap items-center gap-3 p-3">
              <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {[s.browser, s.platform].filter(Boolean).join(' · ') || t('sessions.unknownDevice')}
                  {s.current && <Badge variant="secondary">{t('sessions.thisDevice')}</Badge>}
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  <span>{s.ip_address ?? '—'}</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="size-3" aria-hidden /> {place(s)}
                  </span>
                  <span>
                    {t('sessions.signedIn')} {formatDateTime(s.created_at)}
                  </span>
                  <span>
                    {t('sessions.lastActive')} {formatDateTime(s.last_active_at)}
                  </span>
                </div>
              </div>
              {(!s.current || !own) && (
                <Button variant="outline" size="sm" disabled={revoke.isPending} onClick={() => revoke.mutate(s.id)}>
                  {t('sessions.end')}
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
