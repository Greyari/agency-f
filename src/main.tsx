/**
 * ============================================================================
 * @file main.tsx
 * @description Titik masuk utama (entry point) aplikasi React SPA yang memasang
 *              ThemeProvider, TooltipProvider, dan komponen akar `<App />`.
 *
 * ALUR KERJA (BOOTSTRAP FLOW):
 * 1. Memuat stylesheet global (`./index.css`) termasuk Tailwind v4 & token OKLCH.
 * 2. Membungkus `<App />` dengan `ThemeProvider` dan `TooltipProvider`.
 * 3. Melakukan mounting React root pada elemen `#root`.
 * ============================================================================
 */

import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { ThemeProvider } from '@/context/ThemeContext'
import { TooltipProvider } from '@/components/ui/tooltip'
import './index.css'
import App from './App.tsx'

// ============================================================================
// 1. BOOTSTRAP APLIKASI (APPLICATION MOUNT)
// ============================================================================

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <App />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
)
