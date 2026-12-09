/**
 * ============================================================================
 * @file AppGuidePage.tsx
 * @description Halaman pusat "Panduan Aplikasi" (`/guide`) untuk PT. AST Port Agency
 *              yang menyatukan Peluncur Guided Tour (`driver.js`), Simulator
 *              Latihan Interaktif (`OverviewSimulator`), Flowchart Bisnis Mermaid
 *              (`AdminBusinessFlowchart`), Diagram Alur Tahapan (`FlowDiagram`),
 *              serta Katalog Modul & Panduan Pencarian Cepat.
 *
 * ALUR KERJA (APP GUIDE FLOW):
 * 1. Menampilkan `<PageHeader />` dengan breadcrumb `Dashboard > Panduan Aplikasi`
 *    serta kontrol pemilihan & peluncuran Guided Tour di sisi kanan.
 * 2. Menyediakan pil navigasi cepat menuju Simulator, Flowchart Mermaid, Alur
 *    Tahapan, Katalog Modul, dan Tips Umum.
 * 3. Menyaring seluruh kartu modul, fitur, dan langkah panduan secara real-time
 *    berdasarkan input pencarian (`searchQuery`), serta menandai status hak akses
 *    pengguna aktif (`Dapat Diakses` / `Terkunci`) via `canAccessGuidePath()`.
 * ============================================================================
 */

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowUpRight,
  BookOpenCheck,
  CheckCircle2,
  ChevronDown,
  Compass,
  Lightbulb,
  Lock,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from 'lucide-react'
import {
  APP_OVERVIEW_FLOWS,
  APP_OVERVIEW_GENERAL_TIPS,
  APP_OVERVIEW_GROUPS,
  canAccessGuidePath,
  pickText,
} from '@/config/appOverview'
import { useAppTour } from '@/hooks/useAppTour'
import { useAuthStore } from '@/store/auth'
import AdminBusinessFlowchart from '@/components/AdminBusinessFlowchart'
import FlowDiagram from '@/components/FlowDiagram'
import OverviewSimulator from '@/components/OverviewSimulator'
import PageHeader from '@/components/PageHeader'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

// ============================================================================
// 1. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Halaman Panduan Aplikasi interaktif & dokumentasi operasional PT. AST.
 */
export default function AppGuidePage() {
  // --- A. State & Konteks ---
  const { user } = useAuthStore()
  const { i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id') ?? false

  const { availableTours, startTour, isTourDone } = useAppTour({
    autoStartWelcome: false,
  })
  const [selectedTourId, setSelectedTourId] = useState<string>('tour-welcome')
  const [openGuidePages, setOpenGuidePages] = useState<Record<string, boolean>>({})
  const [searchQuery, setSearchQuery] = useState('')

  const activeTourId = useMemo(() => {
    if (availableTours.some((tour) => tour.id === selectedTourId)) {
      return selectedTourId
    }
    return availableTours[0]?.id ?? 'tour-welcome'
  }, [availableTours, selectedTourId])

  const togglePageGuides = (pageId: string, currentExpanded: boolean) => {
    setOpenGuidePages((prev) => ({ ...prev, [pageId]: !currentExpanded }))
  }

  // --- B. Penyaringan Katalog Modul Berdasarkan Kata Kunci ---
  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    if (!q) return APP_OVERVIEW_GROUPS

    return APP_OVERVIEW_GROUPS.map((group) => {
      const filteredPages = group.pages.filter((page) => {
        const title = pickText(page.title, isId).toLowerCase()
        const purpose = pickText(page.purpose, isId).toLowerCase()
        const path = page.path.toLowerCase()

        if (title.includes(q) || purpose.includes(q) || path.includes(q)) return true
        if (page.features.some((f) => pickText(f, isId).toLowerCase().includes(q))) return true
        if (
          page.guides?.some(
            (g) =>
              pickText(g.title, isId).toLowerCase().includes(q) ||
              (g.tip && pickText(g.tip, isId).toLowerCase().includes(q)) ||
              g.steps.some((s) => pickText(s, isId).toLowerCase().includes(q)),
          )
        ) {
          return true
        }
        return false
      })
      return { ...group, pages: filteredPages }
    }).filter((group) => group.pages.length > 0)
  }, [isId, searchQuery])

  // --- C. Render Antarmuka ---
  return (
    <div className="space-y-8">
      {/* 1. Page Header dengan Breadcrumb & Peluncur Guided Tour */}
      <PageHeader
        breadcrumbs={[
          { label: isId ? 'Dasbor' : 'Dashboard', to: '/dashboard' },
          { label: isId ? 'Panduan Aplikasi' : 'App Guide' },
        ]}
        title={isId ? 'Panduan Aplikasi & Simulator Agency' : 'Agency App Guide & Interactive Tours'}
        subtitle={
          isId
            ? 'Pelajari alur kerja operasional, tarif maritim, Proforma vs Invoice Final, dan arsitektur peran PT. AST dalam satu halaman.'
            : 'Master PT. AST port agency workflows, maritime GRT tariffs, Proforma vs Final invoicing, and role permissions in one workspace.'
        }
        badge={
          <Badge variant="secondary" className="rounded-full text-[11px] font-semibold">
            {user?.role ?? 'User'}
          </Badge>
        }
        actions={
          availableTours.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label={isId ? 'Pilih skenario tur' : 'Select guided tour'}
                value={activeTourId}
                onChange={(e) => setSelectedTourId(e.target.value)}
                className="h-8 rounded-full border border-border bg-card px-3 text-xs font-medium text-foreground shadow-2xs focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {availableTours.map((tour) => (
                  <option key={tour.id} value={tour.id}>
                    {pickText(tour.title, isId)}
                  </option>
                ))}
              </select>

              <Button
                type="button"
                size="sm"
                className="h-8 gap-1.5 rounded-full px-3.5 text-xs"
                onClick={() => startTour(activeTourId)}
              >
                <Compass className="h-3.5 w-3.5" />
                {isId ? 'Mulai Tur' : 'Start Tour'}
              </Button>

              {isTourDone(activeTourId) && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 rounded-full px-3 text-xs"
                  onClick={() => startTour(activeTourId)}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {isId ? 'Ulangi' : 'Replay'}
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      {/* 2. Quick-Jump Navigation Pills */}
      <nav
        data-tour="guide-jump-nav"
        aria-label={isId ? 'Navigasi cepat bagian panduan' : 'Guide quick navigation'}
        className="flex flex-wrap items-center gap-2"
      >
        {[
          { href: '#interactive-simulator', label: isId ? 'Simulator Latihan' : 'Training Simulator' },
          { href: '#business-flowcharts', label: isId ? 'Flowchart Mermaid' : 'Mermaid Flowcharts' },
          { href: '#step-flows', label: isId ? 'Diagram Alur Tahapan' : 'Step-by-Step Flows' },
          { href: '#module-catalog', label: isId ? 'Katalog Modul' : 'Module Catalog' },
          { href: '#general-tips', label: isId ? 'Tips Cepat' : 'Quick Tips' },
        ].map((item) => (
          <a
            key={item.href}
            href={item.href}
            className="inline-flex items-center rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:border-primary/60 hover:text-gold-text"
          >
            {item.label}
          </a>
        ))}
      </nav>

      {/* 3. Simulator Visual Interaktif */}
      <section
        id="interactive-simulator"
        className="scroll-mt-20 overflow-hidden rounded-2xl border border-border bg-card shadow-sm"
      >
        <div className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-2.5">
          <div className="flex items-center gap-1.5" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-red-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
          </div>
          <h2 className="min-w-0 flex-1 truncate text-center text-xs font-semibold text-foreground">
            {isId ? 'Simulator Visual Alur Kerja Agency' : 'Interactive Agency Workflow Simulator'}
          </h2>
          <Badge variant="outline" className="rounded-full text-[11px] font-medium">
            {isId ? 'Mode Latihan' : 'Training Mode'}
          </Badge>
        </div>

        <div className="p-4 sm:p-6">
          <OverviewSimulator onStartTour={(tourId) => startTour(tourId)} />
        </div>
      </section>

      {/* 4. Flowchart Bisnis Mermaid (Zoom 40%-250%, Fullscreen, SVG) */}
      <AdminBusinessFlowchart />

      {/* 5. Diagram Alur Tahapan */}
      <section id="step-flows" className="scroll-mt-20 space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-gold-text" />
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {isId ? 'Peta Tahapan Operasional & Penagihan' : 'Operational & Billing Step Maps'}
          </h2>
        </div>
        {APP_OVERVIEW_FLOWS.map((flow) => (
          <FlowDiagram
            key={flow.id}
            id={flow.id}
            title={flow.title}
            nodes={flow.nodes}
            tourId={flow.tourId}
            onStartTour={(tourId) => startTour(tourId)}
          />
        ))}
      </section>

      {/* 6. Pencarian & Katalog Modul Lengkap */}
      <section id="module-catalog" className="scroll-mt-20 space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold tracking-tight text-foreground">
              {isId ? 'Katalog Halaman & Panduan Fitur' : 'Page Directory & Step-by-Step Guides'}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isId
                ? 'Setiap modul ditandai otomatis sesuai hak akses akun Anda saat ini.'
                : 'Every screen automatically reflects your current role and capability permissions.'}
            </p>
          </div>

          <div className="relative w-full sm:max-w-xs" data-tour="guide-search">
            <Label htmlFor="guide-search-input" className="sr-only">
              {isId ? 'Cari modul atau panduan' : 'Search modules or guides'}
            </Label>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="guide-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={isId ? 'Cari modul, tarif, proforma...' : 'Search pages, tariffs, proforma...'}
              className="h-9 rounded-full pl-9 pr-9 text-xs"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-muted-foreground hover:text-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {filteredGroups.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-card p-8 text-center text-sm text-muted-foreground">
            {isId
              ? 'Tidak ada modul atau panduan yang cocok dengan pencarian Anda.'
              : 'No modules or guides matched your search.'}
          </div>
        ) : (
          <div className="space-y-6">
            {filteredGroups.map((group) => (
              <div key={group.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-sm font-bold text-foreground">
                        {pickText(group.title, isId)}
                      </h3>
                      {group.badge && (
                        <Badge variant="secondary" className="rounded-full text-[10px]">
                          {pickText(group.badge, isId)}
                        </Badge>
                      )}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {pickText(group.description, isId)}
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {group.pages.map((page) => {
                    const Icon = page.icon
                    const accessible = canAccessGuidePath(page.path, user, page.requiredCapability)
                    const hasGuides = Boolean(page.guides && page.guides.length > 0)
                    const isExpanded = Boolean(openGuidePages[page.id] || searchQuery.trim())

                    return (
                      <div
                        key={page.id}
                        data-tour={`guide-card-${page.id}`}
                        className="flex flex-col justify-between rounded-2xl border border-border bg-card p-4 shadow-2xs transition-colors hover:border-primary/50"
                      >
                        <div className="space-y-3">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-secondary text-gold-text">
                                <Icon className="h-4 w-4" />
                              </div>
                              <div>
                                <h4 className="text-sm font-bold text-foreground">
                                  {pickText(page.title, isId)}
                                </h4>
                                <p className="font-mono text-[11px] text-muted-foreground">
                                  {page.path}
                                </p>
                              </div>
                            </div>

                            <Badge
                              variant={accessible ? 'secondary' : 'outline'}
                              className={cn(
                                'shrink-0 gap-1 rounded-full text-[10px] font-semibold',
                                accessible
                                  ? 'bg-success/15 text-success'
                                  : 'text-muted-foreground',
                              )}
                            >
                              {accessible ? (
                                <CheckCircle2 className="h-3 w-3" />
                              ) : (
                                <Lock className="h-3 w-3" />
                              )}
                              {accessible
                                ? isId
                                  ? 'Dapat Diakses'
                                  : 'Accessible'
                                : isId
                                  ? 'Terkunci'
                                  : 'Restricted'}
                            </Badge>
                          </div>

                          <p className="text-xs leading-relaxed text-muted-foreground">
                            {pickText(page.purpose, isId)}
                          </p>

                          <ul className="space-y-1 text-xs text-foreground/90">
                            {page.features.map((feat, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                                <span>{pickText(feat, isId)}</span>
                              </li>
                            ))}
                          </ul>

                          {hasGuides && (
                            <div className="border-t border-border/70 pt-2.5">
                              <button
                                type="button"
                                onClick={() => togglePageGuides(page.id, isExpanded)}
                                className="flex w-full items-center justify-between text-xs font-semibold text-gold-text"
                              >
                                <span className="inline-flex items-center gap-1.5">
                                  <BookOpenCheck className="h-3.5 w-3.5" />
                                  {isId
                                    ? `Panduan Langkah (${page.guides!.length})`
                                    : `Step Guides (${page.guides!.length})`}
                                </span>
                                <ChevronDown
                                  className={cn(
                                    'h-3.5 w-3.5 transition-transform',
                                    isExpanded && 'rotate-180',
                                  )}
                                />
                              </button>

                              {isExpanded && (
                                <div className="mt-2.5 space-y-3">
                                  {page.guides!.map((guide) => (
                                    <div
                                      key={guide.id}
                                      className="rounded-xl bg-muted/40 p-2.5 text-xs"
                                    >
                                      <p className="font-semibold text-foreground">
                                        {pickText(guide.title, isId)}
                                      </p>
                                      <ol className="mt-1.5 list-decimal space-y-1 pl-4 text-[11px] text-muted-foreground">
                                        {guide.steps.map((step, idx) => (
                                          <li key={idx}>{pickText(step, isId)}</li>
                                        ))}
                                      </ol>
                                      {guide.tip && (
                                        <p className="mt-1.5 rounded-md bg-secondary/80 px-2 py-1 text-[11px] text-secondary-foreground">
                                          {pickText(guide.tip, isId)}
                                        </p>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="mt-4 flex items-center justify-between gap-2 border-t border-border/60 pt-3">
                          <div className="flex flex-wrap gap-1">
                            {page.roles.map((r) => (
                              <span
                                key={r}
                                className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                              >
                                {r}
                              </span>
                            ))}
                          </div>

                          {accessible && (
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-7 gap-1 rounded-full px-2.5 text-xs"
                            >
                              <Link to={page.path}>
                                <span>{isId ? 'Buka' : 'Open'}</span>
                                <ArrowUpRight className="h-3 w-3" />
                              </Link>
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 7. Tips Umum */}
      <section id="general-tips" className="scroll-mt-20 space-y-3">
        <div className="flex items-center gap-2">
          <Lightbulb className="h-4 w-4 text-gold-text" />
          <h2 className="text-base font-bold tracking-tight text-foreground">
            {isId ? 'Tips Penggunaan Sistem' : 'System Best-Practice Tips'}
          </h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {APP_OVERVIEW_GENERAL_TIPS.map((tip) => {
            const TipIcon = tip.icon
            return (
              <div
                key={tip.id}
                className="rounded-2xl border border-border bg-card p-4 shadow-2xs"
              >
                <div className="flex items-center gap-2">
                  <TipIcon className="h-4 w-4 text-gold-text" />
                  <h3 className="text-xs font-bold text-foreground">
                    {pickText(tip.title, isId)}
                  </h3>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
                  {pickText(tip.description, isId)}
                </p>
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}
