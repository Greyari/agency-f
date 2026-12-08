/**
 * ============================================================================
 * @file auth.ts
 * @description State autentikasi global berbasis Zustand (`useAuthStore`) dan
 *              helper pengecekan kapabilitas (`can`, `useCan`, `useIsAdmin`).
 *
 * ALUR KERJA (AUTH & CAPABILITY FLOW):
 * 1. Menyimpan profil pengguna (`user`), `accessToken`, dan `refreshToken` secara
 *    persisten ke `localStorage` dengan kunci `agency-auth`.
 * 2. Menjaga flag `passwordChangeRequired` hanya di memori agar selalu diturunkan
 *    ulang dari `/auth/me` atau respons API 403.
 * 3. Mengevaluasi kapabilitas berdasarkan daftar `user.permissions` dari API,
 *    dengan fallback aman ke `DEFAULTS` berbasis peran sebelum `/auth/me` selesai.
 * ============================================================================
 */

import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { AuthUser } from '@/types'

// ============================================================================
// 1. DEFINISI TIPE STATE & STORE AUTENTIKASI (AUTH STORE)
// ============================================================================

interface AuthState {
  user: AuthUser | null
  accessToken: string | null
  refreshToken: string | null
  /**
   * The API answered 403 `password_change_required`: this account is on a temporary password and may only
   * choose a new one. Kept out of persistence on purpose — the next /auth/me or API call re-derives it.
   */
  passwordChangeRequired: boolean
  setAuth: (user: AuthUser, accessToken: string, refreshToken: string) => void
  setTokens: (accessToken: string, refreshToken: string) => void
  /** Replace the cached profile (name, phone, language, role, capabilities) with what /auth/me says. */
  setUser: (user: AuthUser) => void
  requirePasswordChange: (required?: boolean) => void
  logout: () => void
}

/** Store Zustand untuk sesi login dan token autentikasi pengguna. */
export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      passwordChangeRequired: false,
      setAuth: (user, accessToken, refreshToken) => {
        set({ user, accessToken, refreshToken, passwordChangeRequired: !!user.mustChangePassword })
      },
      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      setUser: (user) => set({ user, passwordChangeRequired: !!user.mustChangePassword }),
      requirePasswordChange: (required = true) => set({ passwordChangeRequired: required }),
      logout: () => set({ user: null, accessToken: null, refreshToken: null, passwordChangeRequired: false }),
    }),
    { name: 'agency-auth', partialize: (s) => ({ user: s.user, accessToken: s.accessToken, refreshToken: s.refreshToken }) },
  ),
)

// ============================================================================
// 2. EVALUASI KAPABILITAS & HOOK HAK AKSES (RBAC HELPERS)
// ============================================================================

/**
 * Does the signed-in account hold this capability? The list comes from the API (/auth/me, refreshed on every app
 * load), so a regrant on the Roles screen reaches the menus without a deploy. Until /auth/me has answered, fall back to
 * the role defaults so a cached session does not flash an empty menu.
 */
const DEFAULTS: Record<string, string[]> = {
  'clients.manage': ['Admin', 'Ops'],
  'clients.delete': ['Admin'],
  'joborders.manage': ['Admin', 'Ops'],
  'joborders.delete': ['Admin'],
  'jobitems.create': ['Admin', 'Ops', 'PR'],
  'jobitems.price': ['Admin', 'Finance'],
  'vessels.create': ['Admin', 'Ops'],
  'vessels.manage': ['Admin'],
  'invoices.manage': ['Admin', 'Finance'],
  'invoices.delete': ['Admin'],
  'attachments.manage': ['Admin', 'Ops', 'Finance', 'PR'],
  'invoices.issue': ['Admin', 'Finance'],
  'invoices.revise': ['Admin', 'Finance'],
  'settings.billing': ['Admin'],
  'reports.view': ['Admin', 'Finance'],
  'categories.manage': ['Admin'],
  'catalog.manage': ['Admin', 'Finance'],
  'costs.view': ['Admin', 'Finance'],
  'users.manage': ['Admin'],
  'audit.view': ['Admin'],
  'roles.manage': ['Admin'],
}

/** Memeriksa apakah akun aktif memiliki kapabilitas tertentu. */
export function can(user: AuthUser | null, capability: string): boolean {
  if (!user) return false
  if (user.permissions) return user.permissions.includes(capability)
  return (DEFAULTS[capability] ?? []).includes(user.role)
}

/** Hook reaktif untuk memeriksa kapabilitas pada komponen React. */
export function useCan(capability: string): boolean {
  return useAuthStore((s) => can(s.user, capability))
}

/** Bernilai true jika pengguna aktif berperan sebagai Admin. */
export function useIsAdmin(): boolean {
  return useAuthStore((s) => s.user?.role === 'Admin')
}

/** Ops team (or Admin) may write the board, follow-ups, clients, vessels. */
export function useCanWriteOps(): boolean {
  return useCan('joborders.manage')
}

/** Finance team (or Admin) may write invoices. */
export function useCanWriteFinance(): boolean {
  return useCan('invoices.manage')
}
