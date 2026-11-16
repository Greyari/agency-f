import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { CURRENCIES, type Currency } from '@/lib/currency'
import { getErrorMessage, getFieldErrors, type FieldErrors } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import type { BankAccount, CompanyProfile } from '@/types'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { FieldError } from '@/components/ui/field-error'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Ban, Landmark, MoreHorizontal, Pencil, Plus, Star, Trash2, TriangleAlert } from 'lucide-react'

/** An input value as the API wants it: empty means null. */
const orNull = (value: string) => (value.trim() === '' ? null : value.trim())

type ProfileForm = Record<keyof CompanyProfile, string>
const PROFILE_FIELDS: (keyof CompanyProfile)[] = ['name', 'address', 'npwp', 'phone', 'email']

const toForm = (profile: CompanyProfile): ProfileForm => ({
  name: profile.name ?? '', address: profile.address ?? '', npwp: profile.npwp ?? '', phone: profile.phone ?? '', email: profile.email ?? '',
})

/** The company printed at the top of every invoice. Mounted again whenever a save changes the profile, so the baseline is the saved one. */
function CompanyProfileForm({ profile }: { profile: CompanyProfile }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const [form, setForm] = useState<ProfileForm>(() => toForm(profile))
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, form)

  const save = useMutation({
    mutationFn: async () => (await api.put<{ data: CompanyProfile }>('/settings/company-profile', Object.fromEntries(PROFILE_FIELDS.map((f) => [f, orNull(form[f])])))).data.data,
    onSuccess: (saved) => {
      toast.success(t('common.saved'))
      qc.setQueryData(['company-profile'], saved)
    },
    onError: (e) => {
      setErrors(getFieldErrors(e))
      toast.error(getErrorMessage(e, t('common.error')))
    },
  })

  const set = (field: keyof CompanyProfile, value: string) => setForm((f) => ({ ...f, [field]: value }))

  return (
    <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate() }}>
      <div className="grid gap-2">
        <Label htmlFor="cp-name">{t('settings.billing.companyName')}</Label>
        <Input id="cp-name" maxLength={255} aria-invalid={!!errors.name} value={form.name} onChange={(e) => set('name', e.target.value)} />
        <FieldError message={errors.name} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-npwp">{t('settings.billing.npwp')}</Label>
        <Input id="cp-npwp" maxLength={32} aria-invalid={!!errors.npwp} value={form.npwp} onChange={(e) => set('npwp', e.target.value)} />
        <FieldError message={errors.npwp} />
      </div>
      <div className="grid gap-2 sm:col-span-2">
        <Label htmlFor="cp-address">{t('settings.billing.address')}</Label>
        <Textarea id="cp-address" rows={3} maxLength={1000} aria-invalid={!!errors.address} value={form.address} onChange={(e) => set('address', e.target.value)} />
        <FieldError message={errors.address} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-phone">{t('settings.billing.phone')}</Label>
        <Input id="cp-phone" maxLength={64} aria-invalid={!!errors.phone} value={form.phone} onChange={(e) => set('phone', e.target.value)} />
        <FieldError message={errors.phone} />
      </div>
      <div className="grid gap-2">
        <Label htmlFor="cp-email">{t('settings.billing.email')}</Label>
        <Input id="cp-email" type="email" maxLength={255} aria-invalid={!!errors.email} value={form.email} onChange={(e) => set('email', e.target.value)} />
        <FieldError message={errors.email} />
      </div>
      <p className="text-xs text-muted-foreground sm:col-span-2">{t('settings.billing.companyHelp')}</p>
      <div className="sm:col-span-2">
        <Button type="submit" disabled={!dirty || save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
      </div>
    </form>
  )
}

type AccountForm = {
  currency: Currency
  bankName: string
  accountName: string
  accountNumber: string
  swiftCode: string
  branch: string
  isDefault: boolean
  isActive: boolean
}

const emptyAccount: AccountForm = { currency: 'USD', bankName: '', accountName: '', accountNumber: '', swiftCode: '', branch: '', isDefault: false, isActive: true }

/** Add an account, or edit one (`account`). The currency is fixed for good once the account exists. Mounted only while open. */
function AccountDialog({ account, onClose }: { account: BankAccount | null; onClose: () => void }) {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const editing = !!account
  const [form, setForm] = useState<AccountForm>(() => account
    ? {
        currency: account.currency, bankName: account.bank_name, accountName: account.account_name, accountNumber: account.account_number,
        swiftCode: account.swift_code ?? '', branch: account.branch ?? '', isDefault: account.is_default, isActive: account.is_active,
      }
    : emptyAccount)
  const [errors, setErrors] = useState<FieldErrors>({})
  const dirty = useDirty(true, form)

  const set = <K extends keyof AccountForm>(key: K, value: AccountForm[K]) => setForm((f) => ({ ...f, [key]: value }))

  const save = useMutation({
    mutationFn: () => {
      const body = {
        bankName: form.bankName.trim(), accountName: form.accountName.trim(), accountNumber: form.accountNumber.trim(),
        swiftCode: orNull(form.swiftCode), branch: orNull(form.branch),
        // An inactive account cannot be the default: the API refuses the pair, so never send it.
        isDefault: form.isActive && form.isDefault, isActive: form.isActive,
      }
      return account ? api.put(`/bank-accounts/${account.id}`, body) : api.post('/bank-accounts', { currency: form.currency, ...body })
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

  // Turning the default off (or deactivating the default) leaves the currency with none, and an issue in it is refused.
  const losesDefault = editing && account.is_default && (!form.isDefault || !form.isActive)

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} dirty={dirty}>
      <DialogContent className="max-h-[92svh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{editing ? t('settings.billing.editAccount') : t('settings.billing.addAccount')}</DialogTitle>
          <DialogDescription>{t('settings.billing.accountHint')}</DialogDescription>
        </DialogHeader>
        <form className="grid gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setErrors({}); save.mutate() }}>
          <div className="grid gap-2">
            <Label htmlFor="ba-currency">{t('settings.billing.currency')}</Label>
            <Select value={form.currency} disabled={editing} onValueChange={(v) => set('currency', v as Currency)}>
              <SelectTrigger id="ba-currency" aria-invalid={!!errors.currency}><SelectValue /></SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
              </SelectContent>
            </Select>
            {editing && <p className="text-xs text-muted-foreground">{t('settings.billing.currencyLocked')}</p>}
            <FieldError message={errors.currency} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-bank">{t('settings.billing.bankName')} *</Label>
            <Input id="ba-bank" required maxLength={255} aria-invalid={!!errors.bankName} value={form.bankName} onChange={(e) => set('bankName', e.target.value)} />
            <FieldError message={errors.bankName} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-name">{t('settings.billing.accountName')} *</Label>
            <Input id="ba-name" required maxLength={255} aria-invalid={!!errors.accountName} value={form.accountName} onChange={(e) => set('accountName', e.target.value)} />
            <FieldError message={errors.accountName} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-number">{t('settings.billing.accountNumber')} *</Label>
            <Input id="ba-number" required maxLength={64} aria-invalid={!!errors.accountNumber} value={form.accountNumber} onChange={(e) => set('accountNumber', e.target.value)} />
            <FieldError message={errors.accountNumber} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-swift">{t('settings.billing.swiftCode')}</Label>
            <Input id="ba-swift" maxLength={34} aria-invalid={!!errors.swiftCode} value={form.swiftCode} onChange={(e) => set('swiftCode', e.target.value)} />
            <FieldError message={errors.swiftCode} />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ba-branch">{t('settings.billing.branch')}</Label>
            <Input id="ba-branch" maxLength={255} aria-invalid={!!errors.branch} value={form.branch} onChange={(e) => set('branch', e.target.value)} />
            <FieldError message={errors.branch} />
          </div>
          <div className="grid gap-3 sm:col-span-2">
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={form.isDefault && form.isActive} disabled={!form.isActive} onCheckedChange={(v) => set('isDefault', v)} aria-label={t('settings.billing.defaultSwitch')} />
              {t('settings.billing.defaultSwitch')}
            </label>
            <FieldError message={errors.isDefault} />
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={form.isActive} onCheckedChange={(v) => set('isActive', v)} aria-label={t('settings.billing.activeSwitch')} />
              {t('settings.billing.activeSwitch')}
            </label>
            <FieldError message={errors.isActive} />
            {losesDefault && (
              <Alert data-testid="loses-default">
                <TriangleAlert aria-hidden />
                <AlertDescription>{t('settings.billing.losesDefault', { currency: form.currency })}</AlertDescription>
              </Alert>
            )}
          </div>
          <DialogFooter className="sm:col-span-2">
            <Button type="button" variant="outline" onClick={onClose}>{t('common.cancel')}</Button>
            <Button type="submit" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

type AccountDialogState = { account: BankAccount | null } | null

/** The accounts an invoice is paid into. An issue freezes a copy of the default one for the invoice's currency. */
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
    mutationFn: ({ account, body }: { account: BankAccount; body: Record<string, unknown> }) => api.put(`/bank-accounts/${account.id}`, body),
    onSuccess: () => { toast.success(t('common.saved')); refresh() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const remove = useMutation({
    mutationFn: (account: BankAccount) => api.delete(`/bank-accounts/${account.id}`),
    onSuccess: () => { toast.success(t('common.deleted')); setDeleteTarget(null); refresh() },
    onError: (e) => { toast.error(getErrorMessage(e, t('common.error'))); setDeleteTarget(null) },
  })

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="text-lg">{t('settings.billing.accountsTitle')}</CardTitle>
          <p className="text-sm text-muted-foreground">{t('settings.billing.accountsHelp')}</p>
        </div>
        <Button onClick={() => setDialog({ account: null })}><Plus className="mr-1 size-4" /> {t('settings.billing.addAccount')}</Button>
      </CardHeader>
      <CardContent>
        <div className="rounded-md border">
          <Table data-testid="bank-accounts">
            <TableHeader>
              <TableRow>
                <TableHead>{t('settings.billing.currency')}</TableHead>
                <TableHead>{t('settings.billing.bankName')}</TableHead>
                <TableHead>{t('settings.billing.accountName')}</TableHead>
                <TableHead>{t('settings.billing.accountNumber')}</TableHead>
                <TableHead>{t('settings.billing.swiftCode')}</TableHead>
                <TableHead>{t('settings.billing.branch')}</TableHead>
                <TableHead>{t('settings.billing.default')}</TableHead>
                <TableHead>{t('common.status')}</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                Array.from({ length: 2 }).map((_, i) => (
                  <TableRow key={i}><TableCell colSpan={9} className="py-4"><Skeleton className="h-6 w-full" /></TableCell></TableRow>
                ))
              )}
              {isError && !isLoading && (
                <TableRow><TableCell colSpan={9}><QueryError onRetry={() => void refetch()} /></TableCell></TableRow>
              )}
              {!isLoading && !isError && accounts.length === 0 && (
                <TableRow>
                  <TableCell colSpan={9} className="h-48">
                    <EmptyState icon={<Landmark />} title={t('common.noData')} description={t('settings.billing.noAccounts')} />
                  </TableCell>
                </TableRow>
              )}
              {accounts.map((account) => (
                <TableRow key={account.id} data-testid="bank-account-row" className={account.is_active ? undefined : 'text-muted-foreground'}>
                  <TableCell className="font-medium">{account.currency}</TableCell>
                  <TableCell>{account.bank_name}</TableCell>
                  <TableCell>{account.account_name}</TableCell>
                  <TableCell className="font-mono text-xs">{account.account_number}</TableCell>
                  <TableCell>{account.swift_code ?? '—'}</TableCell>
                  <TableCell>{account.branch ?? '—'}</TableCell>
                  <TableCell>{account.is_default && <Badge data-testid="default-badge">{t('settings.billing.default')}</Badge>}</TableCell>
                  <TableCell><Badge variant={account.is_active ? 'secondary' : 'outline'}>{account.is_active ? t('common.active') : t('common.inactive')}</Badge></TableCell>
                  <TableCell>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8" aria-label={t('settings.billing.actionsOf', { bank: account.bank_name, number: account.account_number })}>
                          <MoreHorizontal className="size-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => setDialog({ account })}>
                          <Pencil className="mr-2 size-4" /> {t('common.edit')}
                        </DropdownMenuItem>
                        {account.is_active && !account.is_default && (
                          <DropdownMenuItem onClick={() => update.mutate({ account, body: { isDefault: true } })}>
                            <Star className="mr-2 size-4" /> {t('settings.billing.makeDefault')}
                          </DropdownMenuItem>
                        )}
                        {account.invoices_count > 0 ? (
                          account.is_active && (
                            <DropdownMenuItem onClick={() => update.mutate({ account, body: { isDefault: false, isActive: false } })}>
                              <Ban className="mr-2 size-4" /> {t('settings.billing.deactivate')}
                            </DropdownMenuItem>
                          )
                        ) : (
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget(account)}>
                            <Trash2 className="mr-2 size-4" /> {t('common.delete')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>

      {dialog && <AccountDialog account={dialog.account} onClose={() => setDialog(null)} />}

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('settings.billing.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.bank_name} · {deleteTarget?.account_number}</span> — {t('settings.billing.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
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

/** Administrator only (`settings.billing`): the company and the bank accounts every invoice prints. */
export default function BillingSettingsPage() {
  const { t } = useTranslation()

  const { data: profile, isLoading, isError, refetch } = useQuery({
    queryKey: ['company-profile'],
    queryFn: async () => (await api.get<{ data: CompanyProfile }>('/settings/company-profile')).data.data,
  })

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">{t('settings.billing.title')}</h1>
        <p className="text-sm text-muted-foreground">{t('settings.billing.subtitle')}</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('settings.billing.companyTitle')}</CardTitle>
        </CardHeader>
        <CardContent>
          {isLoading && <Skeleton className="h-40 w-full" />}
          {isError && !isLoading && <QueryError onRetry={() => void refetch()} />}
          {/* Keyed by the saved values: after a save the form starts again from them, so "unchanged" means unchanged from the server. */}
          {profile && <CompanyProfileForm key={JSON.stringify(profile)} profile={profile} />}
        </CardContent>
      </Card>

      <BankAccounts />
    </div>
  )
}
