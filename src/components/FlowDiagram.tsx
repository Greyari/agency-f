/**
 * ============================================================================
 * @file FlowDiagram.tsx
 * @description Komponen visualisasi diagram alur kerja langkah demi langkah
 *              (Step-by-Step Animated Flow Cards) dengan pengecekan kapabilitas.
 *
 * ALUR KERJA (FLOW DIAGRAM RENDERING):
 * 1. Menerima daftar `nodes` berisi ikon, judul & deskripsi dwibahasa, rute tujuan,
 *    serta syarat kapabilitas opsional.
 * 2. Mengevaluasi akses pengguna via `canAccessGuidePath()` — langkah yang dapat
 *    diakses dirender sebagai `<Link>` interaktif bernuansa emas, sedangkan yang
 *    terkunci tampil dengan border putus-putus.
 * 3. Menyediakan tombol Putar Ulang (mengulang animasi `.vms-flow-node`) dan tombol
 *    Mulai Tur Alur Ini (`onStartTour(tourId)`).
 * ============================================================================
 */

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  ArrowDown,
  ArrowRight,
  Compass,
  RotateCcw,
  type LucideIcon,
} from 'lucide-react'
import { canAccessGuidePath, pickText, type BilingualText } from '@/config/appOverview'
import { useAuthStore } from '@/store/auth'
import { Button } from '@/components/ui/button'

// ============================================================================
// 1. DEFINISI TIPE DATA (TYPES & INTERFACES)
// ============================================================================

export interface FlowDiagramNode {
  id: string
  icon: LucideIcon
  title: BilingualText
  description: BilingualText
  path?: string
  requiredCapability?: string
}

export interface FlowDiagramProps {
  id?: string
  title?: BilingualText
  nodes: FlowDiagramNode[]
  tourId?: string
  onStartTour?: (tourId: string) => void
}

// ============================================================================
// 2. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Merender kartu alur tahapan berurutan dengan animasi bertingkat dan tautan aktif.
 */
export default function FlowDiagram({
  id,
  title,
  nodes,
  tourId,
  onStartTour,
}: FlowDiagramProps) {
  // --- A. State & Konteks ---
  const { user } = useAuthStore()
  const { i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id') ?? false
  const [replayCount, setReplayCount] = useState(0)

  // --- B. Render Diagram ---
  return (
    <div
      data-tour={id ? `flow-diagram-${id}` : undefined}
      className="rounded-2xl border border-border bg-card/80 p-4 shadow-2xs sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        {title && (
          <h4 className="text-sm font-semibold text-foreground">
            {pickText(title, isId)}
          </h4>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setReplayCount((prev) => prev + 1)}
            className="h-7 gap-1.5 rounded-full px-3 text-xs"
          >
            <RotateCcw className="h-3 w-3" />
            {isId ? 'Putar Ulang' : 'Replay'}
          </Button>

          {tourId && onStartTour && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => onStartTour(tourId)}
              className="h-7 gap-1.5 rounded-full px-3 text-xs"
            >
              <Compass className="h-3 w-3 text-foreground" />
              {isId ? 'Mulai Tur Alur Ini' : 'Start This Tour'}
            </Button>
          )}
        </div>
      </div>

      <ol
        key={replayCount}
        className="flex flex-col items-stretch gap-2 md:flex-row md:items-center"
      >
        {nodes.map((node, idx) => {
          const Icon = node.icon
          const hasPath = Boolean(node.path)
          const allowed = node.path
            ? canAccessGuidePath(node.path, user, node.requiredCapability)
            : false
          const isLink = hasPath && allowed
          const nodeDelayMs = idx * 140
          const lineDelayMs = idx * 140 + 70

          const cardInner = (
            <>
              <div className="flex items-center gap-2">
                <span
                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                    isLink
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground'
                  }`}
                >
                  {idx + 1}
                </span>
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isLink ? 'text-foreground' : 'text-muted-foreground'
                  }`}
                />
                <p
                  className={`text-xs font-semibold ${
                    isLink ? 'text-foreground' : 'text-muted-foreground'
                  }`}
                >
                  {pickText(node.title, isId)}
                </p>
              </div>
              <p
                className={`mt-1.5 text-[11px] leading-relaxed ${
                  isLink ? 'text-muted-foreground' : 'text-muted-foreground/75'
                }`}
              >
                {pickText(node.description, isId)}
              </p>
            </>
          )

          return (
            <li
              key={node.id}
              data-tour={id ? `flow-node-${id}-${node.id}` : `flow-node-${node.id}`}
              className="flex flex-1 flex-col items-stretch gap-2 md:flex-row md:items-center"
            >
              {isLink && node.path ? (
                <Link
                  to={node.path}
                  style={{ animationDelay: `${nodeDelayMs}ms` }}
                  className="vms-flow-node group flex-1 rounded-xl border border-border bg-background p-3 shadow-2xs transition-colors hover:border-primary/60 hover:bg-accent/40"
                >
                  {cardInner}
                </Link>
              ) : (
                <div
                  data-disabled="true"
                  style={{ animationDelay: `${nodeDelayMs}ms` }}
                  className="vms-flow-node flex-1 rounded-xl border border-dashed border-border bg-muted/40 p-3 opacity-80"
                >
                  {cardInner}
                </div>
              )}

              {idx < nodes.length - 1 && (
                <div
                  aria-hidden="true"
                  style={{ animationDelay: `${lineDelayMs}ms` }}
                  className="vms-flow-connector flex shrink-0 items-center justify-center py-0.5 text-muted-foreground md:px-1 md:py-0"
                >
                  <div className="hidden items-center md:flex">
                    <span className="h-0.5 w-4 bg-border" />
                    <ArrowRight className="-ml-1 h-3.5 w-3.5" />
                  </div>
                  <div className="flex flex-col items-center md:hidden">
                    <span className="h-3 w-0.5 bg-border" />
                    <ArrowDown className="-mt-1 h-3.5 w-3.5" />
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </div>
  )
}
