import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Lock } from 'lucide-react'
import { api } from '@/api/client'
import { getErrorMessage } from '@/lib/errors'
import type { PermissionMatrix, Role } from '@/types'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { QueryError } from '@/components/ui/query-error'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

type Grants = Record<string, Role[]>

/**
 * Who may do what. Roles are fixed (the owner's two-team model); what an administrator can edit here is which
 * capabilities each role holds. Admin always holds everything and the administration rows are locked to Admin,
 * both enforced by the API, so nothing on this screen can lock the last administrator out.
 */
export default function RolesPage() {
  const { t } = useTranslation()
  const qc = useQueryClient()

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['permission-matrix'],
    queryFn: async () => (await api.get<PermissionMatrix>('/admin/permissions')).data,
  })

  // `draft` holds only the cells the person has touched; everything else reads through to the server's matrix.
  const [draft, setDraft] = useState<Grants>({})
  const grants = useMemo<Grants>(() => {
    const merged: Grants = {}
    for (const c of data?.capabilities ?? []) merged[c.key] = draft[c.key] ?? c.roles
    return merged
  }, [data, draft])

  const dirty = useMemo(() => Object.keys(draft).some((key) => {
    const saved = data?.capabilities.find((c) => c.key === key)?.roles ?? []
    return draft[key].length !== saved.length || draft[key].some((r) => !saved.includes(r))
  }), [draft, data])

  const toggle = (key: string, role: Role, on: boolean) => setDraft((d) => {
    const current = d[key] ?? data?.capabilities.find((c) => c.key === key)?.roles ?? []
    const next = on ? [...new Set([...current, role])] : current.filter((r) => r !== role)
    return { ...d, [key]: next }
  })

  const save = useMutation({
    mutationFn: async () => (await api.put<PermissionMatrix>('/admin/permissions', { permissions: grants })).data,
    onSuccess: (saved) => {
      qc.setQueryData(['permission-matrix'], saved)
      setDraft({})
      void qc.invalidateQueries({ queryKey: ['me'] })
      toast.success(t('roles.saved'))
    },
    onError: (e) => toast.error(getErrorMessage(e, t('common.error'))),
  })

  const groups = useMemo(() => {
    const byGroup = new Map<string, NonNullable<typeof data>['capabilities']>()
    for (const c of data?.capabilities ?? []) byGroup.set(c.group, [...(byGroup.get(c.group) ?? []), c])
    return [...byGroup.entries()]
  }, [data])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{t('roles.title')}</h1>
          <p className="max-w-2xl text-sm text-muted-foreground">{t('roles.subtitle')}</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!dirty || save.isPending} onClick={() => setDraft({})}>{t('roles.discard')}</Button>
          <Button disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </div>

      {isLoading && <Skeleton className="h-64 w-full" />}
      {isError && <QueryError onRetry={() => void refetch()} />}

      {data && (
        <div className="rounded-md border" data-testid="permission-matrix">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-full">{t('roles.capability')}</TableHead>
                {data.roles.map((r) => <TableHead key={r} className="text-center">{r}</TableHead>)}
              </TableRow>
            </TableHeader>
            <TableBody>
              {groups.map(([group, capabilities]) => (
                <GroupRows key={group} group={group} capabilities={capabilities} roles={data.roles} grants={grants} onToggle={toggle} />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function GroupRows({ group, capabilities, roles, grants, onToggle }: {
  group: string
  capabilities: PermissionMatrix['capabilities']
  roles: Role[]
  grants: Grants
  onToggle: (key: string, role: Role, on: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <>
      <TableRow className="bg-muted/40 hover:bg-muted/40">
        <TableCell colSpan={roles.length + 1} className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {t(`roles.group.${group}`, { defaultValue: group })}
        </TableCell>
      </TableRow>
      {capabilities.map((c) => (
        <TableRow key={c.key} data-testid={`cap-${c.key}`}>
          <TableCell>
            <div className="flex items-center gap-2">
              {t(`roles.cap.${c.key}`, { defaultValue: c.label })}
              {c.locked && (
                <span title={t('roles.lockedHelp')} className="inline-flex items-center text-muted-foreground">
                  <Lock className="size-3.5" aria-label={t('roles.lockedHelp')} />
                </span>
              )}
            </div>
            <div className="font-mono text-[11px] text-muted-foreground">{c.key}</div>
          </TableCell>
          {roles.map((role) => {
            const checked = role === 'Admin' || (grants[c.key] ?? []).includes(role)
            const disabled = role === 'Admin' || c.locked
            return (
              <TableCell key={role} className="text-center">
                <Checkbox
                  aria-label={`${c.key} — ${role}`}
                  checked={checked}
                  disabled={disabled}
                  onCheckedChange={(v) => onToggle(c.key, role, v === true)}
                />
              </TableCell>
            )
          })}
        </TableRow>
      ))}
    </>
  )
}
