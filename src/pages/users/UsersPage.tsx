import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import type { AgencyUser, Paginated } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Plus, Pencil, KeyRound, Users } from 'lucide-react'

const ROLES = ['Admin', 'Ops', 'Finance', 'PR']
const roleLabelKey: Record<string, string> = {
  Admin: 'users.roleAdmin', Ops: 'users.roleOps', Finance: 'users.roleFinance', PR: 'users.rolePR',
}

type Form = { name: string; email: string; role: string; password: string; isActive: boolean }
const emptyForm: Form = { name: '', email: '', role: 'Ops', password: '', isActive: true }

export default function UsersPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<AgencyUser | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [generatedPassword, setGeneratedPassword] = useState<string | null>(null)
  // Once the one-time generated password is on screen the form is already saved.
  const dirty = useDirty(dialogOpen && !generatedPassword, form)

  const { data, isLoading } = useQuery({
    queryKey: ['users', { search }],
    queryFn: async () => (await api.get<Paginated<AgencyUser>>('/users', {
      params: { search: search || undefined },
    })).data,
  })

  const save = useMutation({
    mutationFn: async () => {
      if (editing) {
        return (await api.put(`/users/${editing.id}`, {
          name: form.name, email: form.email, role: form.role,
          isActive: form.isActive,
          ...(form.password ? { password: form.password } : {}),
        })).data
      }
      return (await api.post('/users', {
        name: form.name, email: form.email, role: form.role,
        ...(form.password ? { password: form.password } : {}),
      })).data
    },
    onSuccess: (data: { generatedPassword?: string | null }) => {
      toast.success(t('common.saved'))
      void qc.invalidateQueries({ queryKey: ['users'] })
      if (data?.generatedPassword) {
        setGeneratedPassword(data.generatedPassword)
      } else {
        setDialogOpen(false)
      }
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => { setEditing(null); setForm(emptyForm); setGeneratedPassword(null); setDialogOpen(true) }
  const openEdit = (u: AgencyUser) => {
    setEditing(u)
    setForm({ name: u.name, email: u.email, role: u.role, password: '', isActive: u.is_active })
    setGeneratedPassword(null)
    setDialogOpen(true)
  }

  const rows = data?.data ?? []

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{t('users.title')}</h1>
        <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('users.addUser')}</Button>
      </div>

      <Input className="max-w-xs" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('auth.email')}</TableHead>
              <TableHead>{t('users.role')}</TableHead>
              <TableHead>{t('users.lastLogin')}</TableHead>
              <TableHead>{t('common.status')}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell colSpan={6} className="py-4"><Skeleton className="h-6 w-full" /></TableCell>
                </TableRow>
              ))
            )}
            {!isLoading && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="h-48">
                  <EmptyState icon={<Users />} title={t('common.noData')} description={t('users.noUsers')} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">{u.name}</TableCell>
                <TableCell>{u.email}</TableCell>
                <TableCell><Badge variant="outline">{t(roleLabelKey[u.role] ?? u.role)}</Badge></TableCell>
                <TableCell>{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : '—'}</TableCell>
                <TableCell>
                  <Badge variant={u.is_active ? 'secondary' : 'outline'}>
                    {u.is_active ? t('common.active') : t('common.inactive')}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Button variant="ghost" size="icon" className="size-8" onClick={() => openEdit(u)}>
                    <Pencil className="size-4" />
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={dialogOpen} dirty={dirty} onOpenChange={(o) => { setDialogOpen(o); if (!o) setGeneratedPassword(null) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? t('users.editUser') : t('users.addUser')}</DialogTitle>
          </DialogHeader>
          {generatedPassword ? (
            <div className="space-y-4">
              <Alert>
                <KeyRound className="size-4" />
                <AlertTitle>{t('users.generatedPassword')}</AlertTitle>
                <AlertDescription>
                  <code className="mt-1 block rounded bg-muted px-2 py-1 font-mono text-sm">{generatedPassword}</code>
                </AlertDescription>
              </Alert>
              <DialogFooter>
                <Button onClick={() => { setDialogOpen(false); setGeneratedPassword(null) }}>{t('common.save')}</Button>
              </DialogFooter>
            </div>
          ) : (
            <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
              <div className="grid gap-2">
                <Label>{t('common.name')} *</Label>
                <Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
              </div>
              <div className="grid gap-2">
                <Label>{t('auth.email')} *</Label>
                <Input type="email" required value={form.email} onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))} />
              </div>
              <div className="grid gap-2">
                <Label>{t('users.role')} *</Label>
                <Select value={form.role} onValueChange={(v) => setForm((f) => ({ ...f, role: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {ROLES.map((r) => <SelectItem key={r} value={r}>{t(roleLabelKey[r])}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid gap-2">
                <Label>{t('users.password')}</Label>
                <Input type="password" placeholder={t('users.passwordHint')} value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))} />
              </div>
              {editing && (
                <label className="flex items-center gap-2 text-sm">
                  <Switch checked={form.isActive} onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
                  {t('common.active')}
                </label>
              )}
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
                <Button type="submit" disabled={save.isPending}>{save.isPending ? t('common.saving') : t('common.save')}</Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
