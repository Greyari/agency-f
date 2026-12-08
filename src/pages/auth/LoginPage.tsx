/**
 * ============================================================================
 * @file LoginPage.tsx
 * @description Halaman autentikasi pengguna untuk masuk ke sistem PT. AST
 *              port agency dengan dukungan Light/Dark Mode, sakelar bahasa
 *              (EN/ID), serta palet Antique Gold (`#C7A961`).
 *
 * ALUR KERJA (LOGIN FLOW):
 * 1. Pengguna memilih bahasa atau tema jika perlu, lalu mengisi email dan kata sandi.
 * 2. Saat formulir dikirim, mengirim `POST /auth/login` ke server API v1.
 * 3. Jika autentikasi berhasil, menyimpan user dan token via `useAuthStore.setAuth`,
 *    menyesuaikan bahasa profil (`user.locale`), dan mengarahkan ke `/dashboard`.
 * 4. Jika gagal, menampilkan pesan galat terlokalisasi di dalam formulir.
 * ============================================================================
 */

import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import axios from 'axios'
import { Anchor, Globe, Lock, Mail, Moon, Sun } from 'lucide-react'
import { useTheme } from '@/context/ThemeContext'
import { useAuthStore } from '@/store/auth'
import type { AuthUser } from '@/types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// ============================================================================
// 1. KONSTANTA KONFIGURASI API (API CONFIG)
// ============================================================================

const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1'

// ============================================================================
// 2. KOMPONEN UTAMA (LOGIN PAGE)
// ============================================================================

/**
 * Merender halaman masuk aplikasi yang responsif di desktop maupun mobile
 * dengan dukungan penuh tema Light & Dark Antique Gold.
 */
export default function LoginPage() {
  // --- A. State, Store & Context ---
  const { t, i18n } = useTranslation()
  const { isDark, toggleTheme } = useTheme()
  const navigate = useNavigate()
  const setAuth = useAuthStore((s) => s.setAuth)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const currentLang = i18n.language?.startsWith('id') ? 'id' : 'en'

  // --- B. Handler Autentikasi ---
  /**
   * Mengirim kredensial pengguna ke endpoint `/auth/login` dan menginisialisasi sesi.
   */
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError(null)

    try {
      // [Tahap 1] Kirim kredensial login ke API v1
      const { data } = await axios.post(`${BASE_URL}/auth/login`, { email, password })

      // [Tahap 2] Bentuk profil AuthUser terstandarisasi dan simpan ke store Zustand
      const user: AuthUser = {
        userId: data.userId,
        name: data.name,
        email: data.email,
        role: data.role,
        phone: data.phone,
        locale: data.locale,
        permissions: data.permissions,
        mustChangePassword: data.mustChangePassword,
      }
      setAuth(user, data.accessToken, data.refreshToken)

      // [Tahap 3] Sinkronkan bahasa profil pengguna sebelum masuk ke dasbor
      if (user.locale) void i18n.changeLanguage(user.locale)
      navigate('/dashboard')
    } catch (err) {
      // [Tahap 4] Tampilkan pesan galat dari server atau fallback i18n
      setError(
        axios.isAxiosError(err) && err.response?.data?.message
          ? err.response.data.message
          : t('auth.invalidLogin'),
      )
    } finally {
      setBusy(false)
    }
  }

  // --- C. Render Antarmuka ---
  return (
    <div className="relative flex min-h-svh w-full items-center justify-center overflow-hidden bg-background px-4 py-10">
      {/* Dekorasi Ambient Gold Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-32 left-1/2 h-80 w-80 -translate-x-1/2 rounded-full bg-gold-400/20 blur-3xl dark:bg-gold-500/10"
      />

      <div className="relative z-10 w-full max-w-sm space-y-6 rounded-2xl border border-border bg-card p-6 shadow-sm sm:p-8">
        {/* Toolbar Kontrol Tema & Bahasa */}
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center rounded-full border border-gold-300/70 bg-gold-100/80 px-2.5 py-0.5 font-mono text-[11px] font-medium text-gold-text dark:border-gold-700/50 dark:bg-gold-900/25">
            PT. AST Agency
          </span>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              className="h-8 w-8 rounded-full border-border"
            >
              {isDark ? (
                <Sun className="h-3.5 w-3.5 text-gold-text" />
              ) : (
                <Moon className="h-3.5 w-3.5 text-muted-foreground" />
              )}
            </Button>

            <div className="flex items-center rounded-full border border-border bg-muted/60 p-0.5 text-xs font-semibold">
              <Globe className="mx-1.5 h-3.5 w-3.5 text-muted-foreground" />
              <button
                type="button"
                onClick={() => void i18n.changeLanguage('id')}
                className={`rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                  currentLang === 'id'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                ID
              </button>
              <button
                type="button"
                onClick={() => void i18n.changeLanguage('en')}
                className={`rounded-full px-2 py-0.5 text-[11px] transition-colors ${
                  currentLang === 'en'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                EN
              </button>
            </div>
          </div>
        </div>

        {/* Header Branding Portal */}
        <div className="text-center">
          <div className="gold-hero-gradient mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl shadow-xs">
            <Anchor className="size-6" aria-hidden="true" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">
            {t('auth.title')}
          </h1>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
            {t('auth.subtitle')}
          </p>
        </div>

        {/* Pesan Galat Autentikasi */}
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-xs font-medium text-destructive"
          >
            {error}
          </div>
        )}

        {/* Formulir Login */}
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">{t('auth.email')}</Label>
            <div className="relative">
              <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
              <Input
                id="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="name@agency.local"
                className="pl-9"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password">{t('auth.password')}</Label>
            <div className="relative">
              <Lock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-muted-foreground" />
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="pl-9"
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={busy}
            className="h-10 w-full rounded-full bg-primary font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
          >
            {busy ? t('auth.signingIn') : t('auth.signIn')}
          </Button>
        </form>
      </div>
    </div>
  )
}
