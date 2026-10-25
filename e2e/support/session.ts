import { request, expect, type APIRequestContext } from '@playwright/test'

export type SeedRole = 'Admin' | 'Ops' | 'Finance' | 'PR'

export const BASE_URL = process.env.E2E_BASE_URL ?? 'http://127.0.0.1:5177'

/** Seeded accounts (AgencySeeder, non-production). The password comes from the environment only. */
export const ACCOUNTS: Record<SeedRole, string> = {
  Admin: 'admin@agency.local',
  Ops: 'ops@agency.local',
  Finance: 'finance@agency.local',
  PR: 'pr@agency.local',
}

export function password(): string {
  const value = process.env.E2E_PASSWORD
  if (!value) throw new Error('E2E_PASSWORD is not set (the SEED_USER_PASSWORD of the isolated test database).')
  return value
}

export const authFile = (role: SeedRole) => `e2e/.auth/${role}.json`

export interface LoginBody {
  accessToken: string
  refreshToken: string
  userId: string
  name: string
  email: string
  role: SeedRole
}

export async function apiLogin(api: APIRequestContext, email: string, pwd = password()): Promise<LoginBody> {
  const res = await api.post('/api/v1/auth/login', { data: { email, password: pwd } })
  expect(res.status(), `login ${email}`).toBe(200)
  return (await res.json()) as LoginBody
}

/** Playwright storageState that makes the SPA think `body` is already signed in (zustand persist key). */
export function storageStateFor(body: LoginBody) {
  const value = JSON.stringify({
    state: {
      user: { userId: body.userId, name: body.name, email: body.email, role: body.role },
      accessToken: body.accessToken,
      refreshToken: body.refreshToken,
    },
    version: 0,
  })
  return { cookies: [], origins: [{ origin: BASE_URL, localStorage: [{ name: 'agency-auth', value }] }] }
}

export async function newApi(): Promise<APIRequestContext> {
  return request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: 'application/json' } })
}
