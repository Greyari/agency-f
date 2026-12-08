/**
 * ============================================================================
 * @file client.ts
 * @description Konfigurasi instance Axios terpusat untuk komunikasi dengan
 *              Laravel API (`/api/v1`), lengkap dengan penyisipan Bearer token
 *              dan single-flight refresh token saat menerima HTTP 401.
 *
 * ALUR KERJA (REQUEST & TOKEN REFRESH FLOW):
 * 1. Request interceptor menyisipkan header `Authorization: Bearer <token>`
 *    dari `useAuthStore` jika tersedia.
 * 2. Response interceptor mendeteksi kode 403 `password_change_required`
 *    untuk memicu dialog ganti kata sandi wajib.
 * 3. Saat menerima 401, interceptor memakai `refreshPromise` tunggal (single-flight)
 *    agar request paralel tidak memutar refresh token berkali-kali secara bersamaan.
 * ============================================================================
 */

import axios from 'axios'
import { useAuthStore } from '@/store/auth'

// ============================================================================
// 1. INISIALISASI INSTANCE AXIOS (API CLIENT SETUP)
// ============================================================================

const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

/** Instance Axios utama untuk seluruh panggilan API aplikasi. */
export const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-Client-Platform': 'web',
  },
})

// ============================================================================
// 2. SINGLE-FLIGHT REFRESH TOKEN HANDLER
// ============================================================================

// Single-flight refresh: Passport rotates refresh tokens, so two parallel 401s
// must NOT both call /auth/refresh — the second would present an already-used
// token and force a logout. All concurrent 401s await the same promise.
let refreshPromise: Promise<{ accessToken: string; refreshToken: string }> | null = null

/**
 * Memperbarui pasangan access/refresh token dengan mekanisme single-flight.
 */
async function refreshTokens(): Promise<{ accessToken: string; refreshToken: string } | null> {
  // [Tahap 1] Pastikan refresh token tersedia di store
  const refreshToken = useAuthStore.getState().refreshToken
  if (!refreshToken) return null

  // [Tahap 2] Gunakan ulang promise refresh yang sedang berjalan jika ada
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${BASE_URL}/auth/refresh`, { refreshToken })
      .then(({ data }) => {
        useAuthStore.getState().setTokens(data.accessToken, data.refreshToken)
        return data as { accessToken: string; refreshToken: string }
      })
      .finally(() => {
        refreshPromise = null
      })
  }

  // [Tahap 3] Kembalikan token baru atau null jika refresh gagal
  try {
    return await refreshPromise
  } catch {
    return null
  }
}

// ============================================================================
// 3. INTERCEPTORS (REQUEST & RESPONSE)
// ============================================================================

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config

    // [Tahap 1] A temporary password only opens the change-password flow; the API says so with this code.
    if (error.response?.status === 403 && error.response.data?.code === 'password_change_required') {
      useAuthStore.getState().requirePasswordChange()
    }

    // [Tahap 2] Coba refresh token sekali pada respons 401 sebelum logout paksa
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true
      const tokens = await refreshTokens()
      if (tokens) {
        original.headers.Authorization = `Bearer ${tokens.accessToken}`
        return api(original)
      }
      useAuthStore.getState().logout()
    }
    return Promise.reject(error)
  },
)
