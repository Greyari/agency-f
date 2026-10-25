import type { Role } from '@/types'

export const ROLES: Role[] = ['Admin', 'Ops', 'Finance', 'PR']

export const roleLabelKey: Record<string, string> = {
  Admin: 'users.roleAdmin', Ops: 'users.roleOps', Finance: 'users.roleFinance', PR: 'users.rolePR',
}
