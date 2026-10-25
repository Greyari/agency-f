import { mkdirSync, writeFileSync } from 'node:fs'
import { ACCOUNTS, apiLogin, newApi, storageStateFor, authFile, type SeedRole } from './support/session'

/**
 * Signs each seeded role in once and saves a storageState per role, so specs do not hit the login
 * throttle (20/min) and start already authenticated. Specs that revoke sessions log in on their own.
 */
export default async function globalSetup() {
  mkdirSync('e2e/.auth', { recursive: true })
  const api = await newApi()
  for (const role of Object.keys(ACCOUNTS) as SeedRole[]) {
    const body = await apiLogin(api, ACCOUNTS[role])
    writeFileSync(authFile(role), JSON.stringify(storageStateFor(body)))
  }
  await api.dispose()
}
