/**
 * ============================================================================
 * @file BillingSettingsPage.tsx
 * @description Halaman pengaturan penagihan (khusus Administrator):
 *              1. Profil Perusahaan (`CompanyProfileForm`) yang dicetak pada
 *                 header setiap PDF invoice.
 *              2. Daftar Rekening Bank (`BankAccounts`) per mata uang dengan
 *                 penanda rekening default, aktivasi, nonaktifkan, dan hapus.
 *
 * ALUR KERJA (CODE FLOW):
 * 1. Memuat profil perusahaan via `GET /settings/company-profile` dan
 *    menyimpan perubahan lewat `PUT /settings/company-profile`.
 * 2. Memuat rekening bank via `GET /bank-accounts` dan menampilkannya dalam
 *    `<ResponsiveTable>` (tabel desktop + kartu mobile).
 * 3. Mengelola tambah/ubah rekening via `AccountDialog`, ubah default/nonaktif,
 *    serta konfirmasi hapus rekening yang belum pernah dipakai invoice.
 * ============================================================================
 */

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Ban, Pencil, Plus, Star, Trash2, TriangleAlert } from 'lucide-react'
import { api } from '@/api/client'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import type { BankAccount, CompanyProfile } from '@/types'
import PageHeader from '@/components/PageHeader'
import ResponsiveTable, { type RowAction, type TableColumn } from '@/components/ResponsiveTable'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldError } from '@/components/ui/field-error'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { QueryError } from '@/components/ui/query-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA (TYPES, CONSTANTS & HELPERS)
// ============================================================================

/** Mengubah input string kosong menjadi `null` sesuai kontrak API. */
const orNull = (value: string) => (value.trim() === '' ? null : value.trim())

type ProfileForm = Record<keyof CompanyProfile, string>
const PROFILE_FIELDS: (keyof CompanyProfile)[] = [
  'name',
  'tagline',
  'address',
  'npwp',
  'phone',
  'fax',
  'email',
  'website',
]

const toForm = (profile: CompanyProfile): ProfileForm => ({
  name: profile.name ?? '',
  tagline: profile.tagline ?? '',
  address: profile.address ?? '',
  npwp: profile.npwp ?? '',
  phone: profile.phone ?? '',
  fax: profile.fax ?? '',
  email: profile.email ?? '',
  website: profile.website ?? '',
})

type AccountForm = {
  currency: Currency
  bankName: string
  accountName: string
  accountNumber: string
  swiftCode: string
  branch: string
  location: string
  isDefault: boolean
  isActive: boolean
}

const emptyAccount: AccountForm = {
  currency: 'USD',
  bankName: '',
  accountName: '',
  accountNumber: '',
  swiftCode: '',
  branch: '',
  location: 'Indonesia',
  isDefault: false,
  isActive: true,
}

type AccountDialogState = { account: BankAccount | null } | null

// ============================================================================
// 2. KOMPONEN PENDUKUNG (SUB-COMPONENTS)
// ============================================================================

/**
 * Form profil perusahaan yang dicetak di bagian atas setiap invoice.
 * Di-mount ulang tiap profil tersimpan agar baseline `dirty` mengikuti nilai server terbaru.
 */
function CompanyProfileForm({ profile }: { profile: CompanyProfile }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState<ProfileForm>(() => toForm(profile))
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, form)

  const save = useMutation({
    mutationFn: async () =>
      (
        await api.put<{ data: CompanyProfile }>(
          '/settings/company-profile',
          Object.fromEntries(PROFILE_FIELDS.map((f) => [f, orNull(form[f])])),
        )
      ).data.data,
    onSuccess: (saved) => {
      toast.success(t('common.saved'))
      qc.setQueryData(['company-profile'], saved)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const set = (field: keyof CompanyProfile, value: string) =>
    setForm((f) => ({ ...f, [field]: value }))

  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(e) => {
        e.preventDefault()
        setErrors({})
        save.mutate()
      }}
    >
      <div className="grid gap-2">
        <Label htmlFor="cp-name">{t('settings.billing.companyName')}</Label>
        <Input
          id="cp-name"
          maxLength={255}
          aria-invalid={!!errors.name}
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
        />
        <FieldError message={errors.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-tagline">{t('settings.billing.tagline')}</Label>
        <Input
          id="cp-tagline"
          maxLength={255}
          placeholder={t('settings.billing.taglinePlaceholder')}
          aria-invalid={!!errors.tagline}
          value={form.tagline}
          onChange={(e) => set('tagline', e.target.value)}
        />
        <FieldError message={errors.tagline} />
      </div>
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="cp-address">{t('settings.billing.address')}</Label>
        <Textarea
          id="cp-address"
          rows={3}
          maxLength={1000}
          aria-invalid={!!errors.address}
          value={form.address}
          onChange={(e) => set('address', e.target.value)}
        />
        <FieldError message={errors.address} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-phone">{t('settings.billing.phone')}</Label>
        <Input
          id="cp-phone"
          maxLength={64}
          aria-invalid={!!errors.phone}
          value={form.phone}
          onChange={(e) => set('phone', e.target.value)}
        />
        <FieldError message={errors.phone} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-fax">{t('settings.billing.fax')}</Label>
        <Input
          id="cp-fax"
          maxLength={64}
          aria-invalid={!!errors.fax}
          value={form.fax}
          onChange={(e) => set('fax', e.target.value)}
        />
        <FieldError message={errors.fax} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-email">{t('settings.billing.email')}</Label>
        <Input
          id="cp-email"
          type="email"
          maxLength={255}
          aria-invalid={!!errors.email}
          value={form.email}
          onChange={(e) => set('email', e.target.value)}
        />
        <FieldError message={errors.email} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-website">{t('settings.billing.website')}</Label>
        <Input
          id="cp-website"
          maxLength={255}
          placeholder={t('settings.billing.websitePlaceholder')}
          aria-invalid={!!errors.website}
          value={form.website}
          onChange={(e) => set('website', e.target.value)}
        />
        <FieldError message={errors.website} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-npwp">{t('settings.billing.npwp')}</Label>
        <Input
          id="cp-npwp"
          maxLength={32}
          aria-invalid={!!errors.npwp}
          value={form.npwp}
          onChange={(e) => set('npwp', e.target.value)}
        />
        <FieldError message={errors.npwp} />
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">
        {t('settings.billing.companyHelp')}
      </p>
      <div className="sm:col-span-2">
        <Button type="submit" className="rounded-full" disabled={!dirty || save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </Button>
      </div>
    </form>
  )
}

/**
 * Dialog tambah atau ubah rekening bank; mata uang terkunci setelah rekening dibuat.
 */
function AccountDialog({ account, onClose }: { account: BankAccount | null; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const editing = !!account
  const [form, setForm] = useState<AccountForm>(() =>
    account
      ? {
          currency: account.currency,
          bankName: account.bank_name,
          accountName: account.account_name,
          accountNumber: account.account_number,
          swiftCode: account.swift_code ?? '',
          branch: account.branch ?? '',
          location: account.location ?? 'Indonesia',
          isDefault: account.is_default,
          isActive: account.is_active,
        }
      : emptyAccount,
  )
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, form)

  const set = <K extends keyof AccountForm>(key: K, value: AccountForm[K]) =>
    setForm((f) => ({ ...f, [key]: value }))

  // [Tahap 1] Kirim pembuatan atau pembaruan rekening ke API (gunakan async agar tipe Promise konsisten)
  const save = useMutation({
    mutationFn: async () => {
      const body = {
        bankName: form.bankName.trim(),
        accountName: form.accountName.trim(),
        accountNumber: form.accountNumber.trim(),
        swiftCode: orNull(form.swiftCode),
        branch: orNull(form.branch),
        location: form.location.trim() || 'Indonesia',
        // Rekening nonaktif tidak boleh menjadi default: API menolak pasangan tersebut.
        isDefault: form.isActive && form.isDefault,
        isActive: form.isActive,
      }
      if (account) {
        await api.put(`/bank-accounts/${account.id}`, body)
      } else {
        await api.post('/bank-accounts', { currency: form.currency, ...body })
      }
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['bank-accounts'] })
      onClose()
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  // Menonaktifkan default akan membuat mata uang kehilangan rekening default saat penerbitan invoice.
  const losesDefault = editing && account.is_default && (!form.isDefault || !form.isActive)

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} dirty={dirty}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editing ? t('settings.billing.editAccount') : t('settings.billing.addAccount')}
          </DialogTitle>
          <DialogDescription>{t('settings.billing.accountHint')}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault()
            setErrors({})
            save.mutate()
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor="ba-currency">{t('settings.billing.currency')}</Label>
            <Select
              value={form.currency}
              disabled={editing}
              onValueChange={(v) => set('currency', v as Currency)}
            >
              <SelectTrigger id="ba-currency" aria-invalid={!!errors.currency}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {editing && (
              <p className="text-xs text-muted-foreground">
                {t('settings.billing.currencyLocked')}
              </p>
            )}
            <FieldError message={errors.currency} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-bank">{t('settings.billing.bankName')} *</Label>
            <Input
              id="ba-bank"
              required
              maxLength={255}
              aria-invalid={!!errors.bankName}
              value={form.bankName}
              onChange={(e) => set('bankName', e.target.value)}
            />
            <FieldError message={errors.bankName} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-name">{t('settings.billing.accountName')} *</Label>
            <Input
              id="ba-name"
              required
              maxLength={255}
              aria-invalid={!!errors.accountName}
              value={form.accountName}
              onChange={(e) => set('accountName', e.target.value)}
            />
            <FieldError message={errors.accountName} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-number">{t('settings.billing.accountNumber')} *</Label>
            <Input
              id="ba-number"
              required
              maxLength={64}
              aria-invalid={!!errors.accountNumber}
              value={form.accountNumber}
              onChange={(e) => set('accountNumber', e.target.value)}
            />
            <FieldError message={errors.accountNumber} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-swift">{t('settings.billing.swiftCode')}</Label>
            <Input
              id="ba-swift"
              maxLength={34}
              aria-invalid={!!errors.swiftCode}
              value={form.swiftCode}
              onChange={(e) => set('swiftCode', e.target.value)}
            />
            <FieldError message={errors.swiftCode} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-branch">{t('settings.billing.branch')}</Label>
            <Input
              id="ba-branch"
              maxLength={255}
              aria-invalid={!!errors.branch}
              value={form.branch}
              onChange={(e) => set('branch', e.target.value)}
            />
            <FieldError message={errors.branch} />
          </div>
          <div className="grid gap-2 sm:col-span-2">
            <Label htmlFor="ba-location">{t('settings.billing.location')}</Label>
            <Input
              id="ba-location"
              maxLength={120}
              placeholder="Indonesia"
              aria-invalid={!!errors.location}
              value={form.location}
              onChange={(e) => set('location', e.target.value)}
            />
            <FieldError message={errors.location} />
          </div>
          <div className="grid gap-3 sm:col-span-2">
            <label className="flex items-center gap-3 text-sm">
              <Switch
                checked={form.isDefault && form.isActive}
                disabled={!form.isActive}
                onCheckedChange={(v) => set('isDefault', v)}
                aria-label={t('settings.billing.defaultSwitch')}
              />
              {t('settings.billing.defaultSwitch')}
            </label>
            <FieldError message={errors.isDefault} />
            <label className="flex items-center gap-3 text-sm">
              <Switch
                checked={form.isActive}
                onCheckedChange={(v) => set('isActive', v)}
                aria-label={t('settings.billing.activeSwitch')}
              />
              {t('settings.billing.activeSwitch')}
            </label>
            <FieldError message={errors.isActive} />
            {losesDefault && (
              <Alert className="rounded-xl" data-testid="loses-default">
                <TriangleAlert aria-hidden />
                <AlertDescription>
                  {t('settings.billing.losesDefault', { currency: form.currency })}
                </AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" className="rounded-full" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" className="rounded-full" disabled={save.isPending}>
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Daftar rekening bank tujuan pembayaran invoice beserta aksi default, edit, nonaktif, dan hapus.
 */
function BankAccounts() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [dialog, setDialog] = useState<AccountDialogState>(null)
  const [deleteTarget, setDeleteTarget] = useState<BankAccount | null>(null)

  const { data: accounts = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['bank-accounts', 'all'],
    queryFn: async () => (await api.get<{ data: BankAccount[] }>('/bank-accounts')).data.data,
  })

  const refresh = () => void qc.invalidateQueries({ queryKey: ['bank-accounts'] })

  const update = useMutation({
    mutationFn: ({ account, body }: { account: BankAccount; body: Record<string, unknown> }) =>
      api.put(`/bank-accounts/${account.id}`, body),
    onSuccess: () => {
      toast.success(t('common.saved'))
      refresh()
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const remove = useMutation({
    mutationFn: (account: BankAccount) => api.delete(`/bank-accounts/${account.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      refresh()
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setDeleteTarget(null)
    },
  })

  const columns: TableColumn<BankAccount>[] = [
    {
      key: 'currency',
      header: t('settings.billing.currency'),
      render: (account) => <span className="font-mono font-semibold">{account.currency}</span>,
    },
    {
      key: 'bankName',
      header: t('settings.billing.bankName'),
      render: (account) => <span className="font-medium">{account.bank_name}</span>,
    },
    {
      key: 'accountName',
      header: t('settings.billing.accountName'),
      render: (account) => account.account_name,
    },
    {
      key: 'accountNumber',
      header: t('settings.billing.accountNumber'),
      render: (account) => <span className="font-mono text-xs">{account.account_number}</span>,
    },
    {
      key: 'swiftCode',
      header: t('settings.billing.swiftCode'),
      render: (account) =>
        account.swift_code ? <span className="font-mono text-xs">{account.swift_code}</span> : '—',
    },
    {
      key: 'location',
      header: t('settings.billing.location'),
      render: (account) => account.location ?? account.branch ?? 'Indonesia',
    },
    {
      key: 'branch',
      header: t('settings.billing.branch'),
      render: (account) => account.branch ?? '—',
    },
    {
      key: 'default',
      header: t('settings.billing.default'),
      render: (account) =>
        account.is_default ? (
          <Badge data-testid="default-badge">{t('settings.billing.default')}</Badge>
        ) : (
          '—'
        ),
    },
    {
      key: 'status',
      header: t('common.status'),
      render: (account) => (
        <Badge variant={account.is_active ? 'secondary' : 'outline'}>
          {account.is_active ? t('common.active') : t('common.inactive')}
        </Badge>
      ),
    },
  ]

  const actions: RowAction<BankAccount>[] = [
    {
      key: 'edit',
      label: t('common.edit'),
      icon: Pencil,
      onClick: (account) => setDialog({ account }),
    },
    {
      key: 'makeDefault',
      label: t('settings.billing.makeDefault'),
      icon: Star,
      hidden: (account) => !(account.is_active && !account.is_default),
      onClick: (account) => update.mutate({ account, body: { isDefault: true } }),
    },
    {
      key: 'deactivate',
      label: t('settings.billing.deactivate'),
      icon: Ban,
      hidden: (account) => !(account.invoices_count > 0 && account.is_active),
      onClick: (account) =>
        update.mutate({ account, body: { isDefault: false, isActive: false } }),
    },
    {
      key: 'delete',
      label: t('common.delete'),
      icon: Trash2,
      destructive: true,
      hidden: (account) => account.invoices_count > 0,
      onClick: setDeleteTarget,
    },
  ]

  return (
    <Card className="rounded-2xl shadow-2xs">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div className="space-y-1">
          <CardTitle className="text-lg font-semibold">
            {t('settings.billing.accountsTitle')}
          </CardTitle>
          <p className="text-sm text-muted-foreground">{t('settings.billing.accountsHelp')}</p>
        </div>
        <Button
          size="sm"
          className="h-9 rounded-full px-4 gap-1.5 shadow-2xs"
          onClick={() => setDialog({ account: null })}
        >
          <Plus className="size-4" />
          {t('settings.billing.addAccount')}
        </Button>
      </CardHeader>
      <CardContent>
        <ResponsiveTable<BankAccount>
          rows={accounts}
          rowKey={(account) => account.id}
          columns={columns}
          actions={actions}
          testId="bank-accounts"
          rowTestId={() => 'bank-account-row'}
          rowClassName={(account) => (account.is_active ? undefined : 'text-muted-foreground')}
          isLoading={isLoading}
          isError={isError}
          onRetry={() => void refetch()}
          emptyText={t('settings.billing.noAccounts')}
        />
      </CardContent>

      {dialog && <AccountDialog account={dialog.account} onClose={() => setDialog(null)} />}

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('settings.billing.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">
                {deleteTarget?.bank_name} · {deleteTarget?.account_number}
              </span>{' '}
              — {t('settings.billing.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={remove.isPending}
              onClick={() => deleteTarget && remove.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman pengaturan penagihan khusus Administrator (`settings.billing`).
 */
export default function BillingSettingsPage() {
  const { t } = useTranslation()

  const { data: profile, isLoading, isError, refetch } = useQuery({
    queryKey: ['company-profile'],
    queryFn: async () =>
      (await api.get<{ data: CompanyProfile }>('/settings/company-profile')).data.data,
  })

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: t('settings.billing.title') }]}
        title={t('settings.billing.title')}
        subtitle={t('settings.billing.subtitle')}
      />

      <Card className="rounded-2xl shadow-2xs">
        <CardHeader>
          <CardTitle className="text-lg font-semibold">
            {t('settings.billing.companyTitle')}
          </CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading && <Skeleton className="h-40 w-full rounded-xl" />}
          {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}
          {/* Keyed dari nilai tersimpan agar setelah save baseline dirty dimulai ulang dari server. */}
          {profile && <CompanyProfileForm key={JSON.stringify(profile)} profile={profile} />}
        </CardContent>
      </Card>

      <BankAccounts />
    </div>
  )
}
