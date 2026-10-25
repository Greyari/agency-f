import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { useDirty } from '@/hooks/use-dirty'
import { useCanWriteOps, useIsAdmin } from '@/store/auth'
import type { Client } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { EmptyState } from '@/components/ui/empty-state'
import { Plus, MoreHorizontal, Pencil, Trash2, FolderOpen } from 'lucide-react'

type Form = {
  name: string; legalName: string; contactName: string; contactEmail: string
  contactPhone: string; billingAddress: string; isActive: boolean
}
const emptyForm: Form = {
  name: '', legalName: '', contactName: '', contactEmail: '',
  contactPhone: '', billingAddress: '', isActive: true,
}

export default function ClientsPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()
  const canWrite = useCanWriteOps()
  const isAdmin = useIsAdmin()

  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<Client | null>(null)
  const [form, setForm] = useState<Form>(emptyForm)
  const [deleteTarget, setDeleteTarget] = useState<Client | null>(null)
  const dirty = useDirty(dialogOpen, form)

  const { data: rows = [], isLoading, isError, refetch } = useQuery({
    queryKey: ['clients', { search }],
    queryFn: async () => (await api.get<{ data: Client[] }>('/clients', {
      params: { search: search || undefined },
    })).data.data,
  })

  const save = useMutation({
    mutationFn: () => {
      const body = {
        name: form.name, legalName: form.legalName, contactName: form.contactName,
        contactEmail: form.contactEmail, contactPhone: form.contactPhone,
        billingAddress: form.billingAddress, isActive: form.isActive,
      }
      return editing ? api.put(`/clients/${editing.id}`, body) : api.post('/clients', body)
    },
    onSuccess: () => {
      toast.success(t('common.saved'))
      setDialogOpen(false)
      void qc.invalidateQueries({ queryKey: ['clients'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const remove = useMutation({
    mutationFn: (client: Client) => api.delete(`/clients/${client.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      void qc.invalidateQueries({ queryKey: ['clients'] })
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const openCreate = () => { setEditing(null); setForm(emptyForm); setDialogOpen(true) }
  const openEdit = (c: Client) => {
    setEditing(c)
    setForm({
      name: c.name, legalName: c.legal_name ?? '', contactName: c.contact_name ?? '',
      contactEmail: c.contact_email ?? '', contactPhone: c.contact_phone ?? '',
      billingAddress: c.billing_address ?? '', isActive: c.is_active,
    })
    setDialogOpen(true)
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('clients.title')}</h1>
          <p className="text-sm text-muted-foreground">{t('clients.subtitle')}</p>
        </div>
        {canWrite && (
          <Button onClick={openCreate}><Plus className="mr-1 size-4" /> {t('clients.addClient')}</Button>
        )}
      </div>

      <Input className="max-w-xs" placeholder={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />

      <div className="rounded-md border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t('common.name')}</TableHead>
              <TableHead>{t('clients.legalName')}</TableHead>
              <TableHead>{t('clients.contactName')}</TableHead>
              <TableHead>{t('clients.contactEmail')}</TableHead>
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
            {isError && !isLoading && (
              <TableRow><TableCell colSpan={6} className="py-8 text-center">
                <p className="text-destructive">{t('common.loadError')}</p>
                <Button variant="outline" size="sm" className="mt-2" onClick={() => void refetch()}>{t('common.retry')}</Button>
              </TableCell></TableRow>
            )}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={6} className="h-48">
                  <EmptyState icon={<FolderOpen />} title={t('common.noData')} description={t('clients.noClients')} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="font-medium">{c.name}</TableCell>
                <TableCell>{c.legal_name ?? '—'}</TableCell>
                <TableCell>{c.contact_name ?? '—'}</TableCell>
                <TableCell>{c.contact_email ?? '—'}</TableCell>
                <TableCell>
                  <Badge variant={c.is_active ? 'secondary' : 'outline'}>
                    {c.is_active ? t('common.active') : t('common.inactive')}
                  </Badge>
                </TableCell>
                <TableCell>
                  {canWrite && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="size-8"><MoreHorizontal className="size-4" /></Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={() => openEdit(c)}>
                          <Pencil className="mr-2 size-4" /> {t('common.edit')}
                        </DropdownMenuItem>
                        {isAdmin && (
                          <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={() => setDeleteTarget(c)}>
                            <Trash2 className="mr-2 size-4" /> {t('common.delete')}
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen} dirty={dirty}>
        <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? t('clients.editClient') : t('clients.addClient')}</DialogTitle>
          </DialogHeader>
          <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); save.mutate() }}>
            <div className="grid gap-2">
              <Label>{t('common.name')} *</Label>
              <Input required value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('clients.legalName')}</Label>
              <Input value={form.legalName} onChange={(e) => setForm((f) => ({ ...f, legalName: e.target.value }))} />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label>{t('clients.contactName')}</Label>
                <Input value={form.contactName} onChange={(e) => setForm((f) => ({ ...f, contactName: e.target.value }))} />
              </div>
              <div className="grid gap-2">
                <Label>{t('clients.contactPhone')}</Label>
                <Input value={form.contactPhone} onChange={(e) => setForm((f) => ({ ...f, contactPhone: e.target.value }))} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label>{t('clients.contactEmail')}</Label>
              <Input type="email" value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} />
            </div>
            <div className="grid gap-2">
              <Label>{t('clients.billingAddress')}</Label>
              <Textarea rows={2} value={form.billingAddress} onChange={(e) => setForm((f) => ({ ...f, billingAddress: e.target.value }))} />
            </div>
            {editing && (
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={form.isActive} onCheckedChange={(v) => setForm((f) => ({ ...f, isActive: v }))} />
                {t('common.active')}
              </label>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>{t('common.cancel')}</Button>
              <Button type="submit" disabled={save.isPending || !form.name}>
                {save.isPending ? t('common.saving') : t('common.save')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => !o && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('common.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>{t('common.confirmDeleteBody')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t('common.cancel')}</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && remove.mutate(deleteTarget)}>
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
