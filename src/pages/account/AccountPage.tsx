/**
 * ============================================================================
 * @file AccountPage.tsx
 * @description Halaman akun pengguna yang sedang masuk:
 *              - Tab Profil: Ubah nama, telepon, dan preferensi bahasa.
 *              - Tab Keamanan: Aturan kata sandi & dialog ganti kata sandi.
 *              - Tab Sesi: Daftar perangkat/sesi aktif beserta tombol akhiri sesi.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. State & Auth Store: Membaca profil `user` aktif dari `useAuthStore` dan
 *    menginisialisasi state form profil (`name`, `phone`, `locale`).
 * 2. Mutasi Simpan Profil: Mengirim `PUT /auth/profile`, memperbarui store,
 *    serta menyinkronkan bahasa `i18n` jika `locale` dikembalikan server.
 * 3. Render Tab: Menyusun tab pill dengan kartu `rounded-2xl` yang responsif.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { KeyRound } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useAuthStore } from '@/store/auth'
import type { AuthUser } from '@/types'
import PageHeader from '@/components/PageHeader'
import ChangePasswordDialog from '@/components/ChangePasswordDialog'
import SessionsList from '@/components/SessionsList'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

// ============================================================================
// 1. KONSTANTA (CONSTANTS)
// ============================================================================

const NO_PREFERENCE = 'default'

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman pengaturan akun pribadi pengguna: profil, kata sandi, dan sesi aktif.
 */
export default function AccountPage() {
  // --- A. State & Auth Store ---
  const { t, i18n } = useTranslation()
  const user = useAuthStore((s) => s.user)
  const setUser = useAuthStore((s) => s.setUser)

  const [name, setName] = useState(user?.name ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [pwErrors, setPwErrors] = useState<FieldErrors>({})
  const [pwMismatch, setPwMismatch] = useState<string | null>(null)

  // --- B. Mutasi Simpan Profil & Ganti Kata Sandi ---
  const save = useMutation({
    mutationFn: async () =>
      (
        await api.put<AuthUser>('/auth/profile', {
          name,
          phone,
        })
      ).data,
    onSuccess: (me) => {
      setErrors({})
      setUser(me)
      toast.success(t('account.saved'))
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const changePassword = useMutation({
    mutationFn: () =>
      api.post('/auth/change-password', {
        currentPassword,
        newPassword,
        newPassword_confirmation: confirmPassword,
      }),
    onSuccess: () => {
      toast.success(t('auth.passwordChanged'))
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setPwErrors({})
      setPwMismatch(null)
    },
    onError: (e) => {
      setPwErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  if (!user) return null

  // --- C. Render Antarmuka (JSX) ---
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader
        breadcrumbs={[{ label: t('account.title') }]}
        title={t('account.title')}
        subtitle={t('account.subtitle')}
      />

      <Tabs defaultValue="profile">
        <TabsList className="rounded-full">
          <TabsTrigger value="profile" className="rounded-full">
            {t('account.profile')}
          </TabsTrigger>
          <TabsTrigger value="security" className="rounded-full">
            {t('account.security')}
          </TabsTrigger>
          <TabsTrigger value="sessions" className="rounded-full">
            {t('account.sessions')}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile" className="pt-4">
          <Card className="rounded-2xl shadow-2xs">
            <CardContent className="p-5 sm:p-6">
              <form
                className="grid max-w-lg gap-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  save.mutate()
                }}
              >
                <div className="grid gap-2">
                  <Label htmlFor="account-name">{t('common.name')} *</Label>
                  <Input
                    id="account-name"
                    required
                    aria-invalid={!!errors.name}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <FieldError message={errors.name} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="account-email">{t('auth.email')}</Label>
                  <Input id="account-email" value={user.email} readOnly disabled />
                  <p className="text-xs text-muted-foreground">{t('account.emailHint')}</p>
                </div>
                <div className="grid gap-2">
                  <Label>{t('users.role')}</Label>
                  <div>
                    <Badge variant="outline">{user.role}</Badge>
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="account-phone">{t('account.phone')}</Label>
                  <Input
                    id="account-phone"
                    inputMode="tel"
                    aria-invalid={!!errors.phone}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                  />
                  <FieldError message={errors.phone} />
                </div>
                <div>
                  <Button
                    type="submit"
                    className="rounded-full"
                    disabled={save.isPending || !name.trim()}
                  >
                    {save.isPending ? t('common.saving') : t('common.save')}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="security" className="pt-4">
          <Card className="rounded-2xl shadow-2xs">
            <CardContent className="p-5 sm:p-6">
              <form
                className="grid max-w-lg gap-4"
                onSubmit={(e) => {
                  e.preventDefault()
                  setPwMismatch(null)
                  if (newPassword !== confirmPassword) {
                    setPwMismatch(t('auth.passwordMismatch'))
                    return
                  }
                  changePassword.mutate()
                }}
              >
                <p className="text-sm text-muted-foreground">{t('auth.passwordRules')}</p>
                <div className="grid gap-2">
                  <Label htmlFor="pw-current">{t('auth.currentPassword')} *</Label>
                  <Input
                    id="pw-current"
                    type="password"
                    required
                    aria-invalid={!!pwErrors.currentPassword}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                  />
                  <FieldError message={pwErrors.currentPassword} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="pw-new">{t('auth.newPassword')} *</Label>
                  <Input
                    id="pw-new"
                    type="password"
                    required
                    aria-invalid={!!pwErrors.newPassword}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                  />
                  <FieldError message={pwErrors.newPassword} />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="pw-confirm">{t('auth.confirmPassword')} *</Label>
                  <Input
                    id="pw-confirm"
                    type="password"
                    required
                    aria-invalid={!!pwMismatch}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                  <FieldError message={pwMismatch ?? undefined} />
                </div>
                <div>
                  <Button
                    type="submit"
                    className="rounded-full"
                    disabled={changePassword.isPending || !currentPassword || !newPassword || !confirmPassword}
                  >
                    {changePassword.isPending ? t('common.saving') : t('auth.changePassword')}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="sessions" className="pt-4">
          <Card className="rounded-2xl shadow-2xs">
            <CardContent className="p-5 sm:p-6">
              <SessionsList />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
