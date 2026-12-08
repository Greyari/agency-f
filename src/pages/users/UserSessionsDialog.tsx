/**
 * ============================================================================
 * @file UserSessionsDialog.tsx
 * @description Modal inspeksi & penghentian sesi login aktif milik satu
 *              pengguna (khusus Administrator), membungkus komponen `SessionsList`.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Membuka `<Dialog>` saat prop `user` bernilai non-null.
 * 2. Merender `<SessionsList userId={user.id} />` dan tombol tutup `rounded-full`.
 * ============================================================================
 */

import { useTranslation } from 'react-i18next'
import SessionsList from '@/components/SessionsList'
import type { AgencyUser } from '@/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

// ============================================================================
// 1. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Tampilan administrator untuk memantau dan memutus sesi login aktif milik pengguna tertentu.
 */
export default function UserSessionsDialog({
  user,
  onClose,
}: {
  user: AgencyUser | null
  onClose: () => void
}) {
  const { t } = useTranslation()

  return (
    <Dialog open={!!user} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        className="max-h-[90svh] overflow-y-auto sm:max-w-2xl"
        data-testid="user-sessions-dialog"
      >
        <DialogHeader>
          <DialogTitle>{t('sessions.userTitle', { name: user?.name ?? '' })}</DialogTitle>
          <DialogDescription>{user?.email}</DialogDescription>
        </DialogHeader>
        {user && <SessionsList userId={user.id} />}
        <DialogFooter>
          <Button variant="outline" className="rounded-full" onClick={onClose}>
            {t('common.close')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
