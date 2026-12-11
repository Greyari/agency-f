/**
 * ============================================================================
 * @file BillingCanvasWorkspace.tsx
 * @description Workspace kanvas tak terbatas interaktif (`@xyflow/react`) untuk
 *              perhitungan billing PT. AST secara menyeluruh dalam satu layar:
 *              - Node Akar Kapal & Kurs Global (`MasterVesselNode`)
 *              - 5 Blok Tagihan Terurut dengan tabel sebaris & chip formula
 *                interaktif (`BillingBlockNode`), termasuk highlight kuning revisi
 *              - Rantai Revisi Invoice terhubung (`RevisionChainNode`)
 *              - Menu klik kanan kanvas (`+ Blok ...`), Right-Side Contextual
 *                Inspector Drawer (`RowInspectorDrawer`), Sinkronisasi 1-klik,
 *                serta Modal Pratinjau & Cetak Resmi (`AstDocumentPreviewModal`)
 *
 * ALUR KERJA (BILLING CANVAS FLOW):
 * 1. Memilih panggilan kapal aktif (dari prop `embeddedJobOrderId`, query URL
 *    `?jobOrderId=`, atau daftar panggilan aktif `GET /job-orders`).
 * 2. Memuat detail call, item job sheet, diff revisi, kru, ringkasan invoice,
 *    profil perusahaan, serta rekening bank untuk kebutuhan kanvas & cetak AST.
 * 3. Menyinkronkan perubahan sel inline, parameter `multiplier_pct` / FX /
 *    `deduction_amount`, tambah baris, dan hapus baris secara langsung ke API.
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Edge,
  type Node,
} from '@xyflow/react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import {
  FileText,
  Layers,
  Plus,
  Printer,
  RefreshCw,
  Ship,
} from 'lucide-react'
import { api } from '@/api/client'
import { saveBlob } from '@/lib/download'
import { getErrorMessage } from '@/lib/errors'
import { formatAmount, formatDate } from '@/lib/format'
import { useCan } from '@/store/auth'
import type {
  BankAccount,
  BillingDiff,
  BillingSummary,
  Client,
  CompanyProfile,
  Invoice,
  InvoiceLineCategory,
  JobOrder,
  JobOrderCrew,
  JobOrderItem,
  JobOrderItemAttachment,
  JobSheetMeta,
  Paginated,
} from '@/types'
import AstDocumentPreviewModal, {
  type AstPreviewLine,
} from '@/components/AstDocumentPreviewModal'
import AttachmentPreviewDialog from '@/components/AttachmentPreviewDialog'
import PageHeader from '@/components/PageHeader'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { QueryError } from '@/components/ui/query-error'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import JobSheetAttachmentsDialog from './JobSheetAttachmentsDialog'
import SyncBillingSheetDialog from './SyncBillingSheetDialog'
import BillingBlockNode, {
  type InlineFormulaPatch,
  type QuickAddRowDraft,
} from './canvas/BillingBlockNode'
import MasterVesselNode from './canvas/MasterVesselNode'
import RevisionChainNode from './canvas/RevisionChainNode'
import RowInspectorDrawer from './canvas/RowInspectorDrawer'
import {
  BLOCK_DEFS,
  BLOCK_DEF_MAP,
  buildCanvasAstLines,
  classifyItemBlock,
  type BlockKind,
} from './canvas/canvasHelpers'

// ============================================================================
// 1. KONSTANTA & TIPE NODE KANVAS (NODE TYPES & CONSTANTS)
// ============================================================================

const EMPTY_CALLS: JobOrder[] = []
const EMPTY_ITEMS: JobOrderItem[] = []
const EMPTY_CREW: JobOrderCrew[] = []
const EMPTY_CATEGORIES: InvoiceLineCategory[] = []
const EMPTY_BANKS: BankAccount[] = []

const NODE_TYPES = {
  masterVessel: MasterVesselNode,
  billingBlock: BillingBlockNode,
  revisionChain: RevisionChainNode,
}

type ContextMenuState = {
  clientX: number
  clientY: number
  flowX: number
  flowY: number
} | null

type AstModalPayload = {
  mode: 'proforma' | 'final'
  invoiceNumber?: string | null
  date?: string
  subject: string
  currency: 'USD' | 'IDR' | 'SGD'
  lines: AstPreviewLine[]
  advanceDeduction?: number
  paidAmount?: number
  bankAccount?: BankAccount | null
  invoiceIdForPdf?: string
}

/** Mencari kategori invoice line paling sesuai untuk blok kanvas tertentu. */
function pickCategoryForBlock(
  kind: BlockKind,
  categories: InvoiceLineCategory[],
): string {
  if (categories.length === 0) return ''
  const def = BLOCK_DEF_MAP[kind]
  const match = categories.find((cat) =>
    def.categoryKeywords.some((kw) => cat.name.toLowerCase().includes(kw)),
  )
  return (match ?? categories[0]).id
}

// ============================================================================
// 2. KOMPONEN PEMBUNGKUS KANVAS (OUTER PROVIDER & STANDALONE HEADER)
// ============================================================================

/**
 * Halaman `/billing-canvas` maupun tampilan `[ Canvas View ]` tersemat di
 * `JobOrderDetailPage`.
 */
export default function BillingCanvasWorkspace({
  embeddedJobOrderId,
}: {
  embeddedJobOrderId?: string
}) {
  return (
    <ReactFlowProvider>
      <BillingCanvasInner embeddedJobOrderId={embeddedJobOrderId} />
    </ReactFlowProvider>
  )
}

function BillingCanvasInner({
  embeddedJobOrderId,
}: {
  embeddedJobOrderId?: string
}) {
  // --- A. State Seleksi Call, Kanvas & Modal ---
  const { t, i18n } = useTranslation()
  const isId = i18n.language?.startsWith('id')
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const { screenToFlowPosition } = useReactFlow()
  const canvasWrapRef = useRef<HTMLDivElement | null>(null)

  const canAdd = useCan('jobitems.create')
  const canPrice = useCan('jobitems.price')
  const canSeeCost = useCan('costs.view')
  const canAttach = useCan('attachments.manage')
  const canInvoice = useCan('invoices.manage')

  const isStandalone = !embeddedJobOrderId
  const paramCallId = params.get('jobOrderId') ?? ''

  const [docMode, setDocMode] = useState<'proforma' | 'final'>('proforma')
  const [globalFxRate, setGlobalFxRate] = useState('14000')
  const [applyingFx, setApplyingFx] = useState(false)
  const [openBlocks, setOpenBlocks] = useState<BlockKind[]>([
    'agency_port',
    'pilotage_tug',
  ])
  const [customPositions, setCustomPositions] = useState<
    Record<string, { x: number; y: number }>
  >({})
  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null)
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null)
  const [attachmentsFor, setAttachmentsFor] = useState<string | null>(null)
  const [previewAttachment, setPreviewAttachment] = useState<{
    file: JobOrderItemAttachment
    description: string
  } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<JobOrderItem | null>(null)
  const [syncOpen, setSyncOpen] = useState(false)
  const [astModal, setAstModal] = useState<AstModalPayload | null>(null)
  const [previewInvoiceLoading, setPreviewInvoiceLoading] = useState<string | null>(null)

  // [Tahap 1] Muat daftar panggilan kapal untuk switcher standalone
  const { data: callsPage } = useQuery({
    queryKey: ['job-orders', 'canvas-picker'],
    enabled: isStandalone,
    queryFn: async () =>
      (await api.get<Paginated<JobOrder>>('/job-orders', { params: { perPage: 50 } })).data,
  })
  const availableCalls = callsPage?.data ?? EMPTY_CALLS

  const activeCallId =
    embeddedJobOrderId || paramCallId || availableCalls[0]?.id || ''

  // [Tahap 2] Muat seluruh data operasional, billing, dan referensi dokumen AST
  const {
    data: jobOrder,
    isLoading: callLoading,
    isError: callError,
    refetch: refetchCall,
  } = useQuery({
    queryKey: ['job-orders', 'detail', activeCallId],
    enabled: Boolean(activeCallId),
    queryFn: async () =>
      (await api.get<{ data: JobOrder }>(`/job-orders/${activeCallId}`)).data.data,
  })

  const { data: sheetData } = useQuery({
    queryKey: ['job-order-items', activeCallId],
    enabled: Boolean(activeCallId),
    queryFn: async () =>
      (
        await api.get<{ data: JobOrderItem[]; meta: JobSheetMeta }>(
          `/job-orders/${activeCallId}/items`,
        )
      ).data,
  })
  const items = sheetData?.data ?? EMPTY_ITEMS
  const sheetMeta = sheetData?.meta

  const { data: diffData } = useQuery({
    queryKey: ['billing-diff', activeCallId],
    enabled: Boolean(activeCallId),
    queryFn: async () =>
      (await api.get<{ data: BillingDiff }>(`/job-orders/${activeCallId}/billing-diff`))
        .data.data,
  })

  const { data: billingData } = useQuery({
    queryKey: ['billing-summary', activeCallId],
    enabled: Boolean(activeCallId),
    queryFn: async () =>
      (
        await api.get<{ data: BillingSummary }>(
          `/job-orders/${activeCallId}/billing-summary`,
        )
      ).data.data,
  })

  const { data: crewRoster = EMPTY_CREW } = useQuery({
    queryKey: ['job-order-crew', activeCallId],
    enabled: Boolean(activeCallId),
    queryFn: async () =>
      (await api.get<{ data: JobOrderCrew[] }>(`/job-orders/${activeCallId}/crew`)).data
        .data,
  })

  const { data: categories = EMPTY_CATEGORIES } = useQuery({
    queryKey: ['invoice-line-categories'],
    queryFn: async () =>
      (await api.get<{ data: InvoiceLineCategory[] }>('/invoice-line-categories')).data
        .data,
  })

  const { data: companyProfile = null } = useQuery({
    queryKey: ['settings', 'company-profile'],
    queryFn: async () =>
      (await api.get<{ data: CompanyProfile }>('/settings/company-profile')).data.data,
  })

  const { data: bankAccounts = EMPTY_BANKS } = useQuery({
    queryKey: ['bank-accounts'],
    queryFn: async () =>
      (await api.get<{ data: BankAccount[] }>('/bank-accounts')).data.data,
  })

  const { data: clientDetail = null } = useQuery({
    queryKey: ['clients', 'canvas-billto', jobOrder?.owner_id],
    enabled: Boolean(jobOrder?.owner_id),
    queryFn: async () => {
      const { data } = await api.get<Paginated<Client>>('/clients', {
        params: { ids: [jobOrder!.owner_id!], perPage: 1 },
      })
      return data.data[0] ?? null
    },
  })

  const refreshAll = useCallback(() => {
    if (!activeCallId) return
    void qc.invalidateQueries({ queryKey: ['job-order-items', activeCallId] })
    void qc.invalidateQueries({ queryKey: ['billing-diff', activeCallId] })
    void qc.invalidateQueries({ queryKey: ['billing-summary', activeCallId] })
    void qc.invalidateQueries({ queryKey: ['job-orders'] })
  }, [activeCallId, qc])

  // --- B. Mutasi Baris Kanvas (Inline Edit, Formula Update, Quick Add, Hapus) ---
  const handleUpdateRow = useCallback(
    async (item: JobOrderItem, payload: Record<string, unknown>) => {
      try {
        await api.put(`/job-order-items/${item.id}`, payload)
        toast.success(t('common.saved'))
        refreshAll()
      } catch (e) {
        toast.error(getErrorMessage(e, t('common.error')))
      }
    },
    [refreshAll, t],
  )

  const handleUpdateFormula = useCallback(
    async (item: JobOrderItem, patch: InlineFormulaPatch) => {
      try {
        const merged = {
          ...(item.formula_params ?? {}),
          ...patch,
        }
        await api.put(`/job-order-items/${item.id}`, {
          formulaParams: merged,
        })
        toast.success(t('common.saved'))
        refreshAll()
      } catch (e) {
        toast.error(getErrorMessage(e, t('common.error')))
      }
    },
    [refreshAll, t],
  )

  const handleAddRow = useCallback(
    async (blockKind: BlockKind, draft: QuickAddRowDraft) => {
      if (!activeCallId) return
      const categoryId = draft.categoryId || pickCategoryForBlock(blockKind, categories)
      if (!categoryId && !draft.serviceItemId) {
        toast.error(
          isId
            ? 'Kategori baris belum tersedia.'
            : 'No invoice line category available yet.',
        )
        return
      }
      try {
        const def = BLOCK_DEF_MAP[blockKind]
        const pricingType = draft.pricingType ?? 'ad_hoc'
        const needsFxParam =
          pricingType === 'tiered_gt_hourly' || pricingType === 'tiered_gt_flat'
        const parsedFx = Number(globalFxRate)

        const payload: Record<string, unknown> = {
          ...(draft.serviceItemId ? { serviceItemId: draft.serviceItemId } : {}),
          description: draft.description,
          ...(categoryId ? { categoryId } : {}),
          source:
            blockKind === 'optional' || blockKind === 'reimbursement'
              ? 'by_request'
              : 'contract',
          serviceDate: draft.serviceDate,
          qty: 1,
          ...(def.defaultHandlingMode ? { handlingFeeMode: def.defaultHandlingMode } : {}),
          ...(needsFxParam && parsedFx > 0
            ? { formulaParams: { exchange_rate: parsedFx } }
            : {}),
        }

        if (canPrice && draft.amount) {
          if (pricingType === 'cost_plus_percent' || (!draft.serviceItemId && blockKind === 'reimbursement')) {
            payload.cost = draft.amount
          } else if (pricingType === 'ad_hoc') {
            payload.billingAmount = draft.amount
          }
        }

        await api.post(`/job-orders/${activeCallId}/items`, payload)
        toast.success(t('common.saved'))
        refreshAll()
      } catch (e) {
        toast.error(getErrorMessage(e, t('common.error')))
      }
    },
    [activeCallId, canPrice, categories, globalFxRate, isId, refreshAll, t],
  )

  const deleteRow = useMutation({
    mutationFn: (item: JobOrderItem) => api.delete(`/job-order-items/${item.id}`),
    onSuccess: () => {
      toast.success(t('common.deleted'))
      setDeleteTarget(null)
      if (selectedItemId === deleteTarget?.id) setSelectedItemId(null)
      refreshAll()
    },
    onError: (e) => {
      toast.error(getErrorMessage(e, t('common.error')))
      setDeleteTarget(null)
    },
  })

  // [Tahap 3] Terapkan kurs global ke seluruh item FX pada panggilan aktif
  const fxItems = useMemo(
    () =>
      items.filter(
        (it) =>
          Boolean(it.exchange_rate) ||
          it.service_item?.pricing_type === 'tiered_gt_flat' ||
          it.service_item?.pricing_type === 'tiered_gt_hourly',
      ),
    [items],
  )

  const handleApplyFxToItems = useCallback(async () => {
    const rate = Number(globalFxRate)
    if (!Number.isFinite(rate) || rate <= 0 || fxItems.length === 0) return
    setApplyingFx(true)
    try {
      await Promise.all(
        fxItems.map((it) => {
          const payload: Record<string, unknown> = {
            formulaParams: {
              ...(it.formula_params ?? {}),
              exchange_rate: rate,
            },
          }
          if (it.cost_original != null && it.cost_currency) {
            payload.exchangeRate = String(rate)
          }
          return api.put(`/job-order-items/${it.id}`, payload)
        }),
      )
      toast.success(
        isId
          ? `Kurs ${rate.toLocaleString()} diterapkan ke ${fxItems.length} item.`
          : `Applied FX rate ${rate.toLocaleString()} to ${fxItems.length} item(s).`,
      )
      refreshAll()
    } catch (e) {
      toast.error(getErrorMessage(e, t('common.error')))
    } finally {
      setApplyingFx(false)
    }
  }, [fxItems, globalFxRate, isId, refreshAll, t])

  // --- C. Bangun Node & Edge React Flow ---
  const addedIds = useMemo(
    () => new Set(diffData?.added_item_ids ?? []),
    [diffData?.added_item_ids],
  )
  const changedIds = useMemo(
    () => new Set(diffData?.changed_item_ids ?? []),
    [diffData?.changed_item_ids],
  )

  const groupedItems = useMemo(() => {
    const map: Record<BlockKind, JobOrderItem[]> = {
      agency_port: [],
      pilotage_tug: [],
      crewing: [],
      reimbursement: [],
      optional: [],
    }
    for (const row of items) {
      map[classifyItemBlock(row)].push(row)
    }
    return map
  }, [items])

  const visibleBlocks = useMemo(() => {
    const active = new Set<BlockKind>(openBlocks)
    for (const def of BLOCK_DEFS) {
      if (groupedItems[def.kind].length > 0) active.add(def.kind)
    }
    return BLOCK_DEFS.filter((d) => active.has(d.kind))
  }, [groupedItems, openBlocks])

  const handleOpenRevisionPreview = useCallback(
    async (invoiceId: string) => {
      setPreviewInvoiceLoading(invoiceId)
      try {
        const inv = (await api.get<{ data: Invoice }>(`/invoices/${invoiceId}`)).data.data
        const invLines: AstPreviewLine[] = (inv.lines ?? []).map((ln, idx) => ({
          no: ln.line_kind === 'sub_item' || ln.line_kind === 'handling_fee' ? '' : String(idx + 1),
          date: ln.service_date ? formatDate(ln.service_date) : '',
          description: ln.crew_name ? `${ln.description} (${ln.crew_name})` : ln.description,
          formula: ln.formula_text ?? undefined,
          amount: Number(ln.amount),
          isSubRow: ln.line_kind === 'sub_item' || ln.line_kind === 'handling_fee',
          isHandlingFee: ln.line_kind === 'handling_fee',
        }))
        setAstModal({
          mode: inv.type === 'proforma' ? 'proforma' : 'final',
          invoiceNumber: inv.display_number,
          date: inv.invoice_date ?? undefined,
          subject: jobOrder?.subject || jobOrder?.vessel_name || '',
          currency: inv.currency,
          lines: invLines,
          advanceDeduction: inv.advance_deduction ? Number(inv.advance_deduction) : 0,
          paidAmount: inv.paid_amount ? Number(inv.paid_amount) : 0,
          bankAccount: bankAccounts.find((b) => b.id === inv.bank_account_id) ?? null,
          invoiceIdForPdf: inv.id,
        })
      } catch (e) {
        toast.error(getErrorMessage(e, t('common.error')))
      } finally {
        setPreviewInvoiceLoading(null)
      }
    },
    [bankAccounts, jobOrder, t],
  )

  const openLiveAstPreview = useCallback(() => {
    if (!jobOrder) return
    const defaultBank =
      bankAccounts.find((b) => b.currency === jobOrder.currency && b.is_default && b.is_active) ??
      bankAccounts.find((b) => b.currency === jobOrder.currency && b.is_active) ??
      null
    const latestInv = (billingData?.invoices ?? []).find((inv) => inv.status !== 'void') ?? null
    setAstModal({
      mode: docMode,
      invoiceNumber: docMode === 'final' ? latestInv?.display_number : null,
      date: latestInv?.invoice_date ?? new Date().toISOString().slice(0, 10),
      subject: jobOrder.subject || jobOrder.vessel_name,
      currency: jobOrder.currency,
      lines: buildCanvasAstLines(items),
      bankAccount: defaultBank,
      invoiceIdForPdf: latestInv?.id,
    })
  }, [bankAccounts, billingData?.invoices, docMode, items, jobOrder])

  const computedNodes = useMemo<Node[]>(() => {
    if (!jobOrder) return []
    const list: Node[] = []

    // 1. Node Akar Kapal & FX
    list.push({
      id: 'master',
      type: 'masterVessel',
      position: customPositions.master ?? { x: 40, y: 24 },
      data: {
        jobOrder,
        globalFxRate,
        onChangeGlobalFxRate: setGlobalFxRate,
        onApplyFxToItems: () => void handleApplyFxToItems(),
        applyingFx,
        fxItemCount: fxItems.length,
      },
    })

    // 2. Node Rantai Revisi Invoice di sisi kanan atas
    const revisions = billingData?.invoices ?? []
    revisions.forEach((inv, idx) => {
      const nodeId = `rev-${inv.id}`
      list.push({
        id: nodeId,
        type: 'revisionChain',
        position: customPositions[nodeId] ?? { x: 460 + idx * 290, y: 24 },
        data: {
          invoice: inv,
          currency: billingData?.currency ?? jobOrder.currency,
          index: idx,
          onPreviewInvoice: (id: string) => void handleOpenRevisionPreview(id),
          previewLoadingId: previewInvoiceLoading,
        },
      })
    })

    // 3. Node Blok Tagihan Terurut di bawah Node Akar
    let runningY = 360
    visibleBlocks.forEach((block, idx) => {
      const blockItems = groupedItems[block.kind]
      const nodeId = `block-${block.kind}`
      const colX = idx % 2 === 0 ? 40 : 770
      if (idx > 0 && idx % 2 === 0) {
        runningY += 360
      }
      list.push({
        id: nodeId,
        type: 'billingBlock',
        position: customPositions[nodeId] ?? { x: colX, y: runningY },
        data: {
          jobOrderId: activeCallId,
          block,
          items: blockItems,
          currency: jobOrder.currency,
          addedIds,
          changedIds,
          selectedItemId,
          canAdd: canAdd && jobOrder.status !== 'lost',
          canPrice: canPrice && jobOrder.status !== 'lost',
          canSeeCost,
          globalFxRate,
          onSelectItem: (it: JobOrderItem) => setSelectedItemId(it.id),
          onUpdateRow: handleUpdateRow,
          onUpdateFormula: handleUpdateFormula,
          onAddRow: handleAddRow,
          onDeleteRow: (it: JobOrderItem) => setDeleteTarget(it),
          onOpenAttachments: (it: JobOrderItem) => setAttachmentsFor(it.id),
          onPreviewAttachment: (file: JobOrderItemAttachment, description: string) =>
            setPreviewAttachment({ file, description }),
        },
      })
    })

    return list
  }, [
    activeCallId,
    addedIds,
    applyingFx,
    billingData?.currency,
    billingData?.invoices,
    canAdd,
    canPrice,
    canSeeCost,
    changedIds,
    customPositions,
    fxItems.length,
    globalFxRate,
    groupedItems,
    handleAddRow,
    handleApplyFxToItems,
    handleOpenRevisionPreview,
    handleUpdateFormula,
    handleUpdateRow,
    jobOrder,
    previewInvoiceLoading,
    selectedItemId,
    visibleBlocks,
  ])

  const computedEdges = useMemo<Edge[]>(() => {
    if (!jobOrder) return []
    const edges: Edge[] = []

    visibleBlocks.forEach((block) => {
      edges.push({
        id: `e-master-${block.kind}`,
        source: 'master',
        sourceHandle: 'blocks',
        target: `block-${block.kind}`,
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed },
      })
    })

    const revisions = billingData?.invoices ?? []
    revisions.forEach((inv, idx) => {
      const targetId = `rev-${inv.id}`
      const sourceId = idx === 0 ? 'master' : `rev-${revisions[idx - 1].id}`
      edges.push({
        id: `e-rev-${sourceId}-${targetId}`,
        source: sourceId,
        ...(idx === 0 ? { sourceHandle: 'revisions' } : {}),
        target: targetId,
        type: 'smoothstep',
        label: `R${inv.revision || idx + 1}`,
        markerEnd: { type: MarkerType.ArrowClosed },
      })
    })

    return edges
  }, [billingData?.invoices, jobOrder, visibleBlocks])

  const [nodes, setNodes, onNodesChange] = useNodesState<Node>(computedNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(computedEdges)

  useEffect(() => {
    setNodes((prev) => {
      const prevMap = new Map(prev.map((n) => [n.id, n]))
      return computedNodes.map((nextNode) => {
        const existing = prevMap.get(nextNode.id)
        if (!existing) return nextNode
        return {
          ...nextNode,
          position: customPositions[nextNode.id] ?? existing.position ?? nextNode.position,
          measured: existing.measured,
          selected: existing.selected,
          dragging: existing.dragging,
        }
      })
    })
  }, [computedNodes, customPositions, setNodes])

  useEffect(() => {
    setEdges(computedEdges)
  }, [computedEdges, setEdges])

  const handleAddBlockAt = (kind: BlockKind, flowX?: number, flowY?: number) => {
    setOpenBlocks((prev) => (prev.includes(kind) ? prev : [...prev, kind]))
    if (flowX !== undefined && flowY !== undefined) {
      setCustomPositions((prev) => ({
        ...prev,
        [`block-${kind}`]: { x: flowX, y: flowY },
      }))
    }
    setContextMenu(null)
  }

  const handleDownloadPdf = async (invoiceId: string, displayNumber?: string | null) => {
    try {
      const res = await api.get<Blob>(`/invoices/${invoiceId}/pdf`, {
        responseType: 'blob',
      })
      const name = `${displayNumber || jobOrder?.jo_number || 'invoice'}.pdf`.replace(
        /[/\\]/g,
        '-',
      )
      saveBlob(res.data, name)
    } catch (e) {
      toast.error(getErrorMessage(e, t('invoices.downloadFailed')))
    }
  }

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedItemId) ?? null,
    [items, selectedItemId],
  )
  const attachmentsItem = useMemo(
    () => items.find((i) => i.id === attachmentsFor) ?? null,
    [items, attachmentsFor],
  )

  const liveGrandTotal = sheetMeta?.billing_total ?? '0.00'

  // --- D. Render Workspace Kanvas ---
  return (
    <div className="space-y-4">
      {isStandalone && (
        <PageHeader
          breadcrumbs={[
            { label: t('nav.dashboard'), to: '/dashboard' },
            { label: t('board.title'), to: '/job-orders' },
            { label: t('nav.billingCanvas') },
          ]}
          title={t('nav.billingCanvas')}
          subtitle={
            isId
              ? 'Kanvas billing interaktif — edit sel inline, atur multiplier 100%, pantau revisi kuning & pratinjau cetak resmi AST.'
              : 'Infinite interactive billing canvas — inline table edits, live formula multipliers, revision diff & AST document print preview.'
          }
        />
      )}

      {/* Global Top Control Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2.5">
          {isStandalone && (
            <div className="flex items-center gap-2">
              <Ship className="size-4 shrink-0 text-muted-foreground" />
              <Select
                value={activeCallId}
                onValueChange={(nextId) => {
                  setCustomPositions({})
                  setSelectedItemId(null)
                  setParams({ jobOrderId: nextId }, { replace: true })
                }}
              >
                <SelectTrigger className="h-9 w-64 max-w-full rounded-full text-xs font-medium">
                  <SelectValue
                    placeholder={isId ? 'Pilih panggilan kapal…' : 'Select vessel call…'}
                  />
                </SelectTrigger>
                <SelectContent>
                  {availableCalls.map((call) => (
                    <SelectItem key={call.id} value={call.id}>
                      {call.jo_number} · {call.vessel_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Toggle PROFORMA INVOICE vs INVOICE */}
          <div className="inline-flex rounded-full border border-border bg-muted/60 p-0.5">
            <button
              type="button"
              onClick={() => setDocMode('proforma')}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                docMode === 'proforma'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              PROFORMA INVOICE
            </button>
            <button
              type="button"
              onClick={() => setDocMode('final')}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                docMode === 'final'
                  ? 'bg-primary text-primary-foreground shadow-2xs'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              INVOICE
            </button>
          </div>

          {jobOrder && (
            <Badge variant="outline" className="rounded-full font-mono text-xs">
              {jobOrder.currency}
            </Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {jobOrder && (
            <div className="rounded-full border border-border bg-muted/40 px-3.5 py-1.5 text-xs">
              <span className="text-muted-foreground">GRAND TOTAL: </span>
              <span className="font-mono font-bold text-foreground tabular-nums">
                {jobOrder.currency} {formatAmount(liveGrandTotal)}
              </span>
            </div>
          )}

          {canInvoice && jobOrder && jobOrder.status !== 'lost' && items.length > 0 && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9 rounded-full px-3.5 text-xs font-semibold"
              onClick={() => setSyncOpen(true)}
            >
              <RefreshCw className="mr-1.5 size-3.5" />
              {t('board.syncSaveRevision')}
            </Button>
          )}

          {jobOrder && (
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-full bg-primary px-4 text-xs font-semibold text-primary-foreground shadow-xs hover:bg-gold-600"
              onClick={openLiveAstPreview}
            >
              <Printer className="mr-1.5 size-3.5" />
              {isId ? 'Pratinjau & Cetak Dokumen AST' : 'Preview & Print AST Document'}
            </Button>
          )}
        </div>
      </div>

      {/* Bar Cepat Tambah Blok (ramah layar sentuh / mobile serta pintasan desktop) */}
      {jobOrder && canAdd && jobOrder.status !== 'lost' && (
        <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-muted/30 px-3 py-2 text-xs">
          <span className="mr-1 flex items-center gap-1 font-medium text-muted-foreground">
            <Layers className="size-3.5" />
            {isId
              ? 'Klik kanan kanvas atau tambah blok:'
              : 'Right-click canvas or add block:'}
          </span>
          {BLOCK_DEFS.map((def) => {
            const active = visibleBlocks.some((b) => b.kind === def.kind)
            return (
              <Button
                key={def.kind}
                type="button"
                variant={active ? 'secondary' : 'outline'}
                size="sm"
                className="h-7 rounded-full px-2.5 text-[11px]"
                onClick={() => handleAddBlockAt(def.kind)}
              >
                <Plus className="mr-1 size-3" />
                {isId ? def.title : def.title}
              </Button>
            )
          })}
        </div>
      )}

      {/* Keadaan Memuat / Error / Kanvas Interaktif */}
      {callLoading && <Skeleton className="h-[540px] w-full rounded-2xl" />}

      {callError && !callLoading && (
        <div className="rounded-2xl border border-destructive/30 bg-card p-5">
          <QueryError onRetry={() => void refetchCall()} />
        </div>
      )}

      {!callLoading && !callError && !jobOrder && (
        <div className="flex h-72 flex-col items-center justify-center rounded-2xl border border-dashed border-border bg-card p-6 text-center">
          <FileText className="size-8 text-muted-foreground" />
          <p className="mt-2 text-sm font-medium text-foreground">
            {t('board.noCalls')}
          </p>
        </div>
      )}

      {jobOrder && (
        <div
          ref={canvasWrapRef}
          data-testid="billing-canvas-container"
          className="ast-flow-canvas relative h-[640px] w-full overflow-hidden rounded-2xl border border-border bg-background shadow-2xs sm:h-[720px]"
          onClick={() => contextMenu && setContextMenu(null)}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={NODE_TYPES}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onNodeDragStop={(_, node) =>
              setCustomPositions((prev) => ({
                ...prev,
                [node.id]: node.position,
              }))
            }
            onPaneContextMenu={(e) => {
              e.preventDefault()
              const flowPos = screenToFlowPosition({ x: e.clientX, y: e.clientY })
              setContextMenu({
                clientX: e.clientX,
                clientY: e.clientY,
                flowX: flowPos.x,
                flowY: flowPos.y,
              })
            }}
            fitView
            fitViewOptions={{ padding: 0.16, maxZoom: 1 }}
            minZoom={0.35}
            maxZoom={1.6}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1.2} />
            <Controls />
            <MiniMap className="hidden sm:block" pannable zoomable />
          </ReactFlow>

          {/* Menu Klik Kanan Kanvas (+ 5 Blok PT. AST) */}
          {contextMenu && (
            <div
              role="menu"
              data-testid="canvas-context-menu"
              style={{
                position: 'fixed',
                left: Math.min(contextMenu.clientX, window.innerWidth - 280),
                top: Math.min(contextMenu.clientY, window.innerHeight - 240),
                zIndex: 50,
              }}
              className="w-64 rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <p className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                {isId ? 'Tambah Blok Tagihan' : 'Add Billing Block'}
              </p>
              {BLOCK_DEFS.map((def) => (
                <button
                  key={def.kind}
                  type="button"
                  role="menuitem"
                  onClick={() =>
                    handleAddBlockAt(def.kind, contextMenu.flowX, contextMenu.flowY)
                  }
                  className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium hover:bg-accent"
                >
                  <Plus className="size-3.5 shrink-0" />
                  <span className="truncate">{isId ? def.addLabelId : def.addLabel}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Right-Side Contextual Inspector Drawer */}
      {jobOrder && (
        <RowInspectorDrawer
          item={selectedItem}
          jobOrder={jobOrder}
          crewRoster={crewRoster}
          globalFxRate={globalFxRate}
          canAdd={canAdd && jobOrder.status !== 'lost'}
          canPrice={canPrice && jobOrder.status !== 'lost'}
          canSeeCost={canSeeCost}
          onClose={() => setSelectedItemId(null)}
          onSaved={() => {
            setSelectedItemId(null)
            refreshAll()
          }}
          onOpenAttachments={(it) => setAttachmentsFor(it.id)}
          onPreviewAttachment={(file, description) =>
            setPreviewAttachment({ file, description })
          }
        />
      )}

      {/* Modal Lampiran & Pratinjau Bukti */}
      <JobSheetAttachmentsDialog
        item={attachmentsItem}
        canAttach={canAttach}
        onClose={() => setAttachmentsFor(null)}
        onChanged={refreshAll}
      />

      <AttachmentPreviewDialog
        attachment={previewAttachment?.file ?? null}
        itemDescription={previewAttachment?.description}
        onClose={() => setPreviewAttachment(null)}
      />

      {/* Dialog Sinkronisasi 1-Klik ke Invoice */}
      {jobOrder && (
        <SyncBillingSheetDialog
          open={syncOpen}
          onOpenChange={setSyncOpen}
          jobOrder={jobOrder}
          invoices={billingData?.invoices ?? []}
          onSynced={refreshAll}
        />
      )}

      {/* Modal Pratinjau & Cetak Resmi PT. AST */}
      {jobOrder && astModal && (
        <AstDocumentPreviewModal
          open={!!astModal}
          onClose={() => setAstModal(null)}
          mode={astModal.mode}
          invoiceNumber={astModal.invoiceNumber}
          date={astModal.date}
          subject={astModal.subject}
          currency={astModal.currency}
          company={companyProfile}
          billTo={{
            name: clientDetail?.legal_name || clientDetail?.name || jobOrder.owner_name,
            address: clientDetail?.billing_address,
            phone: clientDetail?.contact_phone,
            fax: clientDetail?.fax,
            email: clientDetail?.contact_email,
            attn: clientDetail?.contact_name,
          }}
          lines={astModal.lines}
          advanceDeduction={astModal.advanceDeduction}
          paidAmount={astModal.paidAmount}
          bankAccount={astModal.bankAccount}
          onDownloadPdf={
            astModal.invoiceIdForPdf
              ? () =>
                  void handleDownloadPdf(
                    astModal.invoiceIdForPdf!,
                    astModal.invoiceNumber,
                  )
              : undefined
          }
        />
      )}

      {/* Dialog Konfirmasi Hapus Baris */}
      <AlertDialog
        open={!!deleteTarget}
        onOpenChange={(o) => !o && setDeleteTarget(null)}
      >
        <AlertDialogContent className="rounded-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{t('jobSheet.confirmDeleteTitle')}</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium">{deleteTarget?.description}</span> —{' '}
              {t('jobSheet.confirmDeleteBody')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {t('common.cancel')}
            </AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
              disabled={deleteRow.isPending}
              onClick={() => deleteTarget && deleteRow.mutate(deleteTarget)}
            >
              {t('common.delete')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
