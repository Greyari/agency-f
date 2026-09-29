import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import type { AuthUser } from '@/types'

interface AuthState {
  user: AuthUser | null
  accessToken: string | null
  refreshToken: string | null
  setAuth: (user: AuthUser, accessToken: string, refreshToken: string) => void
  setTokens: (accessToken: string, refreshToken: string) => void
  logout: () => void
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      setAuth: (user, accessToken, refreshToken) => {
        set({ user, accessToken, refreshToken })
      },
      setTokens: (accessToken, refreshToken) => set({ accessToken, refreshToken }),
      logout: () => set({ user: null, accessToken: null, refreshToken: null }),
    }),
    { name: 'agency-auth', partialize: (s) => ({ user: s.user, accessToken: s.accessToken, refreshToken: s.refreshToken }) }
  )
)

export function useIsAdmin(): boolean {
  return useAuthStore((s) => s.user?.role === 'Admin')
}

/** Ops team (or Admin) may write the board, follow-ups, clients, vessels. */
export function useCanWriteOps(): boolean {
  return useAuthStore((s) => s.user?.role === 'Admin' || s.user?.role === 'Ops')
}

/** Finance team (or Admin) may write invoices. */
export function useCanWriteFinance(): boolean {
  return useAuthStore((s) => s.user?.role === 'Admin' || s.user?.role === 'Finance')
}

/** PR team (or Admin/Ops) may write requests on board. */
export function useCanWritePR(): boolean {
  return useAuthStore((s) => s.user?.role === 'Admin' || s.user?.role === 'PR' || s.user?.role === 'Ops')
}
