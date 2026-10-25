import axios from 'axios'
import { useAuthStore } from '@/store/auth'

const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

export const api = axios.create({
  baseURL: BASE_URL,
  headers: {
    'Content-Type': 'application/json',
    'X-Client-Platform': 'web',
  },
})

api.interceptors.request.use((config) => {
  const token = useAuthStore.getState().accessToken
  if (token) config.headers.Authorization = `Bearer ${token}`
  return config
})

// Single-flight refresh: Passport rotates refresh tokens, so two parallel 401s
// must NOT both call /auth/refresh — the second would present an already-used
// token and force a logout. All concurrent 401s await the same promise.
let refreshPromise: Promise<{ accessToken: string; refreshToken: string }> | null = null

async function refreshTokens(): Promise<{ accessToken: string; refreshToken: string } | null> {
  const refreshToken = useAuthStore.getState().refreshToken
  if (!refreshToken) return null
  if (!refreshPromise) {
    refreshPromise = axios
      .post(`${BASE_URL}/auth/refresh`, { refreshToken })
      .then(({ data }) => {
        useAuthStore.getState().setTokens(data.accessToken, data.refreshToken)
        return data as { accessToken: string; refreshToken: string }
      })
      .finally(() => { refreshPromise = null })
  }
  try {
    return await refreshPromise
  } catch {
    return null
  }
}

api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config

    // A temporary password only opens the change-password flow; the API says so with this code.
    if (error.response?.status === 403 && error.response.data?.code === 'password_change_required') {
      useAuthStore.getState().requirePasswordChange()
    }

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
  }
)
