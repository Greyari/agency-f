/**
 * ============================================================================
 * @file useAppTour.ts
 * @description Custom React Hook untuk menjalankan orkestrasi Guided Tour
 *              interaktif berbasis `driver.js` dengan dukungan lintas rute,
 *              filter kapabilitas, dan persistensi `localStorage`.
 *
 * ALUR KERJA (GUIDED TOUR ORCHESTRATION):
 * 1. Menyaring daftar tur (`APP_TOURS`) dan langkah-langkahnya sesuai peran
 *    dan kapabilitas pengguna aktif (`can(user, cap)`).
 * 2. Berpindah rute secara otomatis (`navigate(step.path)`) ketika langkah
 *    berikutnya berada di halaman lain, lalu menunggu elemen DOM target siap.
 * 3. Menyimpan status selesai di `localStorage` (`vms_tour_done:{userId}:{tourId}`)
 *    dan mendukung tombol Lewati (Skip) serta preferensi `prefers-reduced-motion`.
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { driver, type DriveStep, type Driver, type HookOpts, type PopoverDOM } from 'driver.js'
import 'driver.js/dist/driver.css'
import { canAccessGuidePath, pickText } from '@/config/appOverview'
import { APP_TOURS, type TourConfig, type TourStep } from '@/config/appTours'
import { can, useAuthStore } from '@/store/auth'
import type { AuthUser } from '@/types'

// ============================================================================
// 1. HELPER DOM & PENYIMPANAN STATUS TUR (DOM & STORAGE HELPERS)
// ============================================================================

let activeDriverInstance: Driver | null = null

function waitForElement(selector: string, timeoutMs = 1800): Promise<Element | null> {
  if (typeof document === 'undefined') return Promise.resolve(null)
  const existing = document.querySelector(selector)
  if (existing) return Promise.resolve(existing)

  return new Promise((resolve) => {
    const start = Date.now()
    const timer = setInterval(() => {
      const el = document.querySelector(selector)
      if (el) {
        clearInterval(timer)
        resolve(el)
      } else if (Date.now() - start >= timeoutMs) {
        clearInterval(timer)
        resolve(null)
      }
    }, 60)
  })
}

/** Menghasilkan kunci localStorage standar untuk status selesai tur. */
export function getTourStorageKey(userId: string | number | undefined, tourId: string): string {
  return `vms_tour_done:${userId ?? 'anonymous'}:${tourId}`
}

/** Mengecek apakah pengguna sudah menyelesaikan tur tertentu. */
export function isTourCompleted(userId: string | number | undefined, tourId: string): boolean {
  if (typeof window === 'undefined') return false
  try {
    const val = localStorage.getItem(getTourStorageKey(userId, tourId))
    return val === 'true' || val === '1'
  } catch {
    return false
  }
}

/** Menandai tur telah dijalankan/selesai di localStorage. */
export function markTourCompleted(userId: string | number | undefined, tourId: string): void {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(getTourStorageKey(userId, tourId), 'true')
  } catch {
    /* ignore storage quota or privacy restrictions */
  }
}

/** Menyaring langkah tur berdasarkan kapabilitas pengguna aktif. */
export function filterTourStepsByCapability(steps: TourStep[], user: AuthUser | null): TourStep[] {
  return steps.filter((step) => {
    if (step.requiredCapability && !can(user, step.requiredCapability)) {
      return false
    }
    if (step.path && !canAccessGuidePath(step.path, user, step.requiredCapability)) {
      return false
    }
    return true
  })
}

// ============================================================================
// 2. DEFINISI TIPE & CUSTOM HOOK (HOOK INTERFACE & IMPLEMENTATION)
// ============================================================================

export interface UseAppTourOptions {
  /** Jika true, tur sambutan diluncurkan otomatis satu kali bagi pengguna baru. */
  autoStartWelcome?: boolean
}

export interface UseAppTourReturn {
  /** Daftar tur yang tersedia bagi peran/kapabilitas pengguna saat ini. */
  availableTours: TourConfig[]
  /** Memulai tur berdasarkan ID dan mengembalikan daftar langkah yang dijalankan. */
  startTour: (tourId: string) => TourStep[]
  /** Memeriksa apakah tur sudah pernah dijalankan. */
  isTourDone: (tourId: string) => boolean
  /** Peta status penyelesaian seluruh tur. */
  completedTours: Record<string, boolean>
}

/**
 * Hook pengontrol Guided Tour (`driver.js`) yang sadar peran & rute aplikasi.
 */
export function useAppTour(options?: UseAppTourOptions): UseAppTourReturn {
  // --- A. State & Konteks ---
  const { user } = useAuthStore()
  const { i18n } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const autoStartedRef = useRef<string | null>(null)

  const isId = i18n.language?.startsWith('id') ?? false
  const userId = user?.userId
  const [completionVersion, setCompletionVersion] = useState(0)

  const completedTours = useMemo(() => {
    void completionVersion
    const map: Record<string, boolean> = {}
    for (const tour of APP_TOURS) {
      map[tour.id] = isTourCompleted(userId, tour.id)
    }
    return map
  }, [userId, completionVersion])

  const availableTours = useMemo(() => {
    return APP_TOURS.filter((tour) => {
      const allowedSteps = filterTourStepsByCapability(tour.steps, user)
      if (allowedSteps.length === 0) return false
      const matchesRole = user ? tour.roles.includes(user.role) : false
      return matchesRole || allowedSteps.length > 0
    })
  }, [user])

  const isTourDone = useCallback(
    (tourId: string): boolean => Boolean(completedTours[tourId] || isTourCompleted(userId, tourId)),
    [completedTours, userId],
  )

  // --- B. Peluncur Driver.js ---
  const launchTourDriver = useCallback(
    (tourId: string): TourStep[] => {
      // [Tahap 1] Cari definisi tur & saring langkah sesuai kapabilitas pengguna
      const tour = APP_TOURS.find((item) => item.id === tourId)
      if (!tour) return []

      const permittedSteps = filterTourStepsByCapability(tour.steps, user)
      if (permittedSteps.length === 0) return []

      const executableSteps = permittedSteps.filter((step) => {
        if (typeof document === 'undefined') return true
        if (document.querySelector(step.targetSelector)) return true
        if (step.path && step.path !== location.pathname) return true
        return false
      })

      markTourCompleted(userId, tourId)
      if (executableSteps.length === 0) return []

      if (activeDriverInstance) {
        try {
          activeDriverInstance.destroy()
        } catch {
          /* ignore destroy error */
        }
        activeDriverInstance = null
      }

      const prefersReducedMotion =
        typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches

      // [Tahap 2] Siapkan fungsi navigasi lintas halaman sebelum menyorot elemen
      const moveToIndex = async (targetIdx: number, activeDriver: Driver): Promise<void> => {
        if (targetIdx < 0 || targetIdx >= executableSteps.length) {
          activeDriver.destroy()
          return
        }
        const targetStep = executableSteps[targetIdx]
        if (targetStep.path && window.location.pathname !== targetStep.path) {
          navigate(targetStep.path)
        }
        await waitForElement(targetStep.targetSelector, 1800)
        activeDriver.moveTo(targetIdx)
      }

      const driveSteps: DriveStep[] = executableSteps.map((step) => ({
        element: step.targetSelector,
        popover: {
          title: pickText(step.title, isId),
          description: pickText(step.description, isId),
          side: step.side ?? 'bottom',
          align: 'start',
        },
        onHighlightStarted: () => {
          if (step.path && window.location.pathname !== step.path) {
            navigate(step.path)
          }
        },
      }))

      // [Tahap 3] Inisialisasi instance driver.js dengan kontrol Next/Prev/Skip
      const instance = driver({
        showProgress: true,
        progressText: isId ? 'Langkah {{current}} dari {{total}}' : 'Step {{current}} of {{total}}',
        nextBtnText: isId ? 'Lanjut' : 'Next',
        prevBtnText: isId ? 'Kembali' : 'Back',
        doneBtnText: isId ? 'Selesai' : 'Done',
        allowClose: true,
        animate: !prefersReducedMotion,
        popoverClass: 'vms-tour-popover',
        steps: driveSteps,
        onNextClick: (_el, _step, { state, driver: activeDriver }) => {
          const currentIdx = state.activeIndex ?? 0
          if (currentIdx >= executableSteps.length - 1) {
            activeDriver.destroy()
            return
          }
          void moveToIndex(currentIdx + 1, activeDriver)
        },
        onPrevClick: (_el, _step, { state, driver: activeDriver }) => {
          const currentIdx = state.activeIndex ?? 0
          if (currentIdx <= 0) return
          void moveToIndex(currentIdx - 1, activeDriver)
        },
        onPopoverRender: (popover: PopoverDOM, { state, driver: activeDriver }: HookOpts) => {
          const isLastStep =
            state.activeIndex !== undefined && state.activeIndex >= driveSteps.length - 1

          if (
            !isLastStep &&
            popover.footerButtons &&
            !popover.footerButtons.querySelector('[data-tour-skip="true"]')
          ) {
            const skipBtn = document.createElement('button')
            skipBtn.type = 'button'
            skipBtn.setAttribute('data-tour-skip', 'true')
            skipBtn.className = 'vms-tour-skip-btn'
            skipBtn.textContent = isId ? 'Lewati' : 'Skip'
            skipBtn.addEventListener('click', () => {
              activeDriver.destroy()
            })
            popover.footerButtons.prepend(skipBtn)
          }

          if (popover.nextButton) {
            popover.nextButton.focus()
          } else if (popover.closeButton) {
            popover.closeButton.focus()
          }
        },
        onDestroyed: () => {
          activeDriverInstance = null
          markTourCompleted(userId, tourId)
          setCompletionVersion((v) => v + 1)
        },
      })

      activeDriverInstance = instance
      const firstStep = executableSteps[0]
      if (
        firstStep.path &&
        firstStep.path !== location.pathname &&
        typeof document !== 'undefined' &&
        !document.querySelector(firstStep.targetSelector)
      ) {
        navigate(firstStep.path)
        instance.drive(0)
        void waitForElement(firstStep.targetSelector, 1800).then((found) => {
          if (found && activeDriverInstance === instance) {
            instance.moveTo(0)
          }
        })
      } else {
        instance.drive(0)
      }

      return executableSteps
    },
    [isId, location.pathname, navigate, user, userId],
  )

  const startTour = useCallback(
    (tourId: string): TourStep[] => {
      const steps = launchTourDriver(tourId)
      setCompletionVersion((v) => v + 1)
      return steps
    },
    [launchTourDriver],
  )

  // --- C. Auto-Start Welcome Tour untuk Pengguna Baru ---
  useEffect(() => {
    if (!options?.autoStartWelcome) return
    if (!userId) return

    const welcomeKey = getTourStorageKey(userId, 'tour-welcome')
    if (autoStartedRef.current === welcomeKey) return

    if (!isTourCompleted(userId, 'tour-welcome')) {
      autoStartedRef.current = welcomeKey
      launchTourDriver('tour-welcome')
    }
  }, [options?.autoStartWelcome, launchTourDriver, userId])

  return {
    availableTours,
    startTour,
    isTourDone,
    completedTours,
  }
}
