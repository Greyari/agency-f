import { readFileSync } from 'node:fs'
import { request, expect, type APIRequestContext, type Browser, type BrowserContext } from '@playwright/test'
import { ACCOUNTS, BASE_URL, authFile, password, storageStateFor, type LoginBody, type SeedRole } from './session'

/** An API client carrying the bearer token the saved storageState of `role` holds. */
export async function apiAs(role: SeedRole): Promise<APIRequestContext> {
  const state = JSON.parse(readFileSync(authFile(role), 'utf8')) as { origins: { localStorage: { name: string; value: string }[] }[] }
  const stored = state.origins[0].localStorage.find((i) => i.name === 'agency-auth')!.value
  const { accessToken } = (JSON.parse(stored) as { state: { accessToken: string } }).state
  return request.newContext({
    baseURL: BASE_URL,
    extraHTTPHeaders: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
  })
}

let counter = 0
/** Unique per run, so repeated runs against the same isolated database never collide on e-mail. */
export const uniqueEmail = (prefix = 'e2e') => `${prefix}-${Date.now().toString(36)}-${++counter}@agency.local`

export interface CreatedUser { id: number; email: string; name: string; temporaryPassword: string }

/** Creates an account through the admin API; the password it gets is temporary (must be changed at first sign-in). */
export async function createUser(admin: APIRequestContext, over: Partial<{ name: string; email: string; role: string }> = {}): Promise<CreatedUser> {
  const email = over.email ?? uniqueEmail()
  const name = over.name ?? `E2E ${email.split('@')[0]}`
  const res = await admin.post('/api/v1/users', { data: { name, email, role: over.role ?? 'Ops' } })
  expect(res.status(), `create ${email}`).toBe(201)
  const body = (await res.json()) as { data: { id: number }; generatedPassword: string }
  return { id: body.data.id, email, name, temporaryPassword: body.generatedPassword }
}

/** Gives a created user a password of their own, so a spec can sign in as them without the forced-change gate. */
export async function settle(email: string, temporary: string, chosen = `Chosen${Date.now()}Pw1`): Promise<string> {
  const api = await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: 'application/json' } })
  const login = (await (await api.post('/api/v1/auth/login', { data: { email, password: temporary } })).json()) as LoginBody
  const authed = await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: 'application/json', Authorization: `Bearer ${login.accessToken}` } })
  const res = await authed.post('/api/v1/auth/change-password', { data: { currentPassword: temporary, newPassword: chosen } })
  expect(res.status(), 'change temporary password').toBe(204)
  // Leave no session behind: the specs count the sessions they open themselves.
  await authed.post('/api/v1/auth/logout')
  await api.dispose()
  await authed.dispose()
  return chosen
}

/** Signs `email` in through the API and returns a browser context that is already signed in as them. */
export async function contextAs(browser: Browser, email: string, pwd: string): Promise<{ context: BrowserContext; login: LoginBody }> {
  const api = await request.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Accept: 'application/json' } })
  const res = await api.post('/api/v1/auth/login', { data: { email, password: pwd } })
  expect(res.status(), `login ${email}`).toBe(200)
  const login = (await res.json()) as LoginBody
  await api.dispose()
  const context = await browser.newContext({ baseURL: BASE_URL, locale: 'en-US', viewport: { width: 1280, height: 800 }, storageState: storageStateFor(login) })
  return { context, login }
}

export const adminEmail = ACCOUNTS.Admin
export { password }
