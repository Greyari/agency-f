import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Download, TriangleAlert } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import { saveCredentialsCsv } from '@/lib/download'
import { ROLES, roleLabelKey } from '@/lib/roles'
import type { BatchAction, BatchResult } from '@/types'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

/** What the API takes to name its targets: the checked ids, or "everything matching these list filters". */
export type BatchSelection = { ids: number[] } | { selection: { all: true; filters: Record<string, string> } }

/**
 * One batch action in two steps. Opening the dialog asks the API for a PREVIEW (same code, nothing written) so the
 * confirmation states the real impact — how many accounts change, how many are skipped and why — then Confirm runs it.
 */
export default function BatchDialog({ action, selection, count, onClose, onDone }: {
  action: BatchAction | null
  selection: BatchSelection
  count: number
  onClose: () => void
  onDone: () => void
}) {
  const { t } = useTranslation()
  const [role, setRole] = useState<string>('Ops')
  const [result, setResult] = useState<BatchResult | null>(null)

  const body = (dryRun: boolean) => ({ action, ...selection, ...(action === 'set_role' ? { role } : {}), dry_run: dryRun })

  const preview = useQuery({
    queryKey: ['batch-preview', action, role, JSON.stringify(selection)],
    enabled: !!action && !result,
    staleTime: 0,
    gcTime: 0,
    queryFn: async () => (await api.post<BatchResult>('/users/batch', body(true))).data,
  })

  const run = useMutation({
    mutationFn: async () => (await api.post<BatchResult>('/users/batch', body(false))).data,
    onSuccess: (res) => { setResult(res); onDone() },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const close = () => { setResult(null); setRole('Ops'); onClose() }
  const shown = result ?? preview.data
  const reasons = Object.entries((shown?.results ?? []).filter((r) => r.status !== 'ok').reduce<Record<string, number>>((acc, r) => {
    const key = r.reason ?? 'unknown'
    acc[key] = (acc[key] ?? 0) + 1
    return acc
  }, {}))
  const passwords = (result?.results ?? []).filter((r) => r.temporaryPassword)

  return (
    <Dialog open={!!action} onOpenChange={(o) => !o && close()}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-xl" data-testid="batch-dialog">
        <DialogHeader>
          <DialogTitle>{action ? t(`users.batch.${action}.title`) : ''}</DialogTitle>
          <DialogDescription>
            {result ? t('users.batch.done') : t('users.batch.confirmIntro', { count })}
          </DialogDescription>
        </DialogHeader>

        {action === 'set_role' && !result && (
          <div className="grid gap-2">
            <Label htmlFor="batch-role">{t('users.batch.newRole')}</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger id="batch-role"><SelectValue /></SelectTrigger>
              <SelectContent>{ROLES.map((r) => <SelectItem key={r} value={r}>{t(roleLabelKey[r])}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        )}

        {!result && preview.isLoading && <Skeleton className="h-16 w-full" />}
        {!result && preview.isError && <p role="alert" className="text-sm text-destructive">{getErrorMessage(preview.error, t('common.error'))}</p>}

        {shown && (
          <div className="space-y-3 text-sm" data-testid="batch-summary">
            <div className="flex flex-wrap gap-2">
              <Badge>{t(result ? 'users.batch.changed' : 'users.batch.willChange', { count: shown.summary.ok })}</Badge>
              {shown.summary.skipped > 0 && <Badge variant="secondary">{t('users.batch.skipped', { count: shown.summary.skipped })}</Badge>}
              {shown.summary.failed > 0 && <Badge variant="destructive">{t('users.batch.failed', { count: shown.summary.failed })}</Badge>}
            </div>
            {reasons.length > 0 && (
              <ul className="list-disc space-y-0.5 pl-5 text-muted-foreground">
                {reasons.map(([reason, n]) => <li key={reason}>{t(`users.batch.reasons.${reason}`, { defaultValue: reason })}: {n}</li>)}
              </ul>
            )}
            {action === 'reset_password' && !result && shown.summary.ok > 0 && (
              <p className="flex items-start gap-2 text-muted-foreground"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {t('users.batch.resetWarning')}</p>
            )}
          </div>
        )}

        {result && passwords.length > 0 && (
          <div className="space-y-2">
            <Alert>
              <AlertTitle>{t('users.batch.passwordsTitle')}</AlertTitle>
              <AlertDescription>{t('users.batch.passwordsHelp')}</AlertDescription>
            </Alert>
            <Table>
              <TableHeader><TableRow><TableHead>{t('common.name')}</TableHead><TableHead>{t('auth.email')}</TableHead><TableHead>{t('users.batch.temporaryPassword')}</TableHead></TableRow></TableHeader>
              <TableBody>
                {passwords.map((p) => (
                  <TableRow key={p.id} data-testid="temp-password-row">
                    <TableCell>{p.name}</TableCell><TableCell>{p.email}</TableCell>
                    <TableCell><code className="font-mono text-xs">{p.temporaryPassword}</code></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <Button variant="outline" size="sm" onClick={() => saveCredentialsCsv(passwords.map((p) => ({ name: p.name, email: p.email, temporaryPassword: p.temporaryPassword! })), 'temporary-passwords.csv')}>
              <Download className="mr-1 size-4" /> {t('users.batch.downloadPasswords')}
            </Button>
          </div>
        )}

        {result && passwords.length === 0 && result.results.some((r) => r.status !== 'ok') && (
          <Table>
            <TableHeader><TableRow><TableHead>{t('auth.email')}</TableHead><TableHead>{t('common.status')}</TableHead></TableRow></TableHeader>
            <TableBody>
              {result.results.filter((r) => r.status !== 'ok').map((r) => (
                <TableRow key={r.id}><TableCell>{r.email ?? r.id}</TableCell><TableCell>{t(`users.batch.reasons.${r.reason}`, { defaultValue: r.reason })}</TableCell></TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        <DialogFooter>
          {result ? (
            <Button onClick={close}>{t('common.close')}</Button>
          ) : (
            <>
              <Button variant="outline" onClick={close}>{t('common.cancel')}</Button>
              <Button
                variant={action === 'deactivate' || action === 'reset_password' ? 'destructive' : 'default'}
                disabled={run.isPending || preview.isLoading || preview.isError || !shown || shown.summary.ok === 0}
                onClick={() => run.mutate()}
              >
                {run.isPending ? t('common.saving') : t('users.batch.confirm')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
