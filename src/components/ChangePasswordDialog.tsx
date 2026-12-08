/**
 * ============================================================================
 * @file ChangePasswordDialog.tsx
 * @description Dialog ganti kata sandi untuk pengguna aktif, mendukung mode
 *              sukarela maupun mode wajib (`forced`) bagi akun bersandi sementara.
 *
 * ALUR KERJA (PASSWORD CHANGE FLOW):
 * 1. Mengelola state form (`currentPassword`, `newPassword`, `confirmPassword`)
 *    dan melacak perubahan belum tersimpan via `useDirty`.
 * 2. Mengirim payload ke `POST /auth/change-password`; API menjaga sesi aktif
 *    dan mencabut sesi lain secara otomatis.
 * 3. Memuat ulang `/auth/me` agar flag `mustChangePassword` terangkat dan
 *    menampilkan pesan error per-field (422) bila validasi gagal.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import { useAuthStore } from '@/store/auth'
import type { AuthUser } from '@/types'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

// ============================================================================
// 1. KONSTANTA & DEFINISI TIPE DATA (CONSTANTS & TYPES)
// ============================================================================

const INITIAL_FORM = { currentPassword: '', newPassword: '', confirmPassword: '' }

export interface ChangePasswordDialogProps {
  /** Status terbuka/tertutupnya dialog. */
  open: boolean
  /** Callback perubahan visibilitas dialog. */
  onOpenChange: (open: boolean) => void
  /** Jika true, dialog tidak bisa ditutup sampai sandi baru tersimpan. */
  forced?: boolean
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * POST /auth/change-password for the signed-in user. The API keeps this session and
 * revokes every other one, so nothing here needs to log out.
 *
 * `forced`: the account is on a temporary password (admin reset, import, new account). The dialog cannot be
 * dismissed, has no Cancel, and the app stays behind it until a new password is chosen.
 */
export default function ChangePasswordDialog({
  open,
  onOpenChange,
  forced = false,
}: ChangePasswordDialogProps) {
  // --- A. State & Dirty Guard ---
  const { t } = useTranslation()
  const [form, setForm] = useState(INITIAL_FORM)
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(open && !forced, form)

  /** Menutup dialog sekaligus mereset form dan error validasi. */
  const close = (next: boolean) => {
    if (!next) {
      setForm(INITIAL_FORM)
      setErrors({})
    }
    onOpenChange(next)
  }

  // --- B. Mutasi Penyimpanan Kata Sandi ---
  const save = useMutation({
    mutationFn: () =>
      api.post('/auth/change-password', {
        currentPassword: form.currentPassword,
        newPassword: form.newPassword,
      }),
    onSuccess: async () => {
      // [Tahap 1] Beri notifikasi sukses dan sinkronkan ulang profil /auth/me
      toast.success(t('auth.passwordChanged'))
      // The "must change" flag lives on the account: re-read it so the forced dialog (and the 403 gate) lift.
      try {
        const { data } = await api.get<AuthUser>('/auth/me')
        useAuthStore.getState().setUser(data)
      } catch {
        useAuthStore.getState().requirePasswordChange(false)
      }
      // [Tahap 2] Tutup dan bersihkan form
      close(false)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const mismatch = form.confirmPassword !== '' && form.newPassword !== form.confirmPassword

  // --- C. Render Dialog ---
  return (
    <Dialog open={open} onOpenChange={forced ? () => {} : close} dirty={dirty}>
      <DialogContent
        className="sm:max-w-md"
        showCloseButton={!forced}
        onEscapeKeyDown={forced ? (e) => e.preventDefault() : undefined}
        onPointerDownOutside={forced ? (e) => e.preventDefault() : undefined}
        onInteractOutside={forced ? (e) => e.preventDefault() : undefined}
      >
        <DialogHeader>
          <DialogTitle>{forced ? t('auth.mustChangeTitle') : t('auth.changePassword')}</DialogTitle>
          <DialogDescription>{forced ? t('auth.mustChangeBody') : t('auth.passwordRules')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate()
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="current-password">{t('auth.currentPassword')}</Label>
            <Input
              id="current-password"
              type="password"
              autoComplete="current-password"
              required
              aria-invalid={!!errors.currentPassword}
              value={form.currentPassword}
              onChange={(e) => setForm((f) => ({ ...f, currentPassword: e.target.value }))}
            />
            <FieldError message={errors.currentPassword} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="new-password">{t('auth.newPassword')}</Label>
            <Input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              aria-invalid={!!errors.newPassword}
              value={form.newPassword}
              onChange={(e) => setForm((f) => ({ ...f, newPassword: e.target.value }))}
            />
            <FieldError message={errors.newPassword} />
            {forced && <p className="text-xs text-muted-foreground">{t('auth.passwordRules')}</p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="confirm-password">{t('auth.confirmPassword')}</Label>
            <Input
              id="confirm-password"
              type="password"
              autoComplete="new-password"
              required
              aria-invalid={mismatch}
              value={form.confirmPassword}
              onChange={(e) => setForm((f) => ({ ...f, confirmPassword: e.target.value }))}
            />
            {mismatch && <p className="text-sm text-destructive">{t('auth.passwordMismatch')}</p>}
          </div>
          <DialogFooter>
            {!forced && (
              <Button type="button" variant="outline" onClick={() => close(false)}>
                {t('common.cancel')}
              </Button>
            )}
            <Button
              type="submit"
              disabled={save.isPending || mismatch || !form.currentPassword || !form.newPassword}
            >
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
