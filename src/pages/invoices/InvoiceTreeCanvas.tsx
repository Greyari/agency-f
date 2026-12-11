/**
 * ============================================================================
 * @file InvoiceTreeCanvas.tsx
 * @description Kanvas Tree interaktif (`@xyflow/react`) berbasis Kapal untuk
 *              menampilkan hierarki lengkap:
 *              Pemilik Kapal -> Kapal -> Kunjungan / Kedatangan Kapal -> Invoice.
 *              - Menggunakan class `.ast-flow-canvas` agar tema Terang/Gelap
 *                konsisten dengan sistem (tidak gelap saat mode terang).
 *              - Setiap node Invoice menampilkan rincian lengkap item di dalamnya.
 *              - Mendukung mode Layar Penuh (Fullscreen).
 *              - Saat "Edit" diklik, kanvas otomatis zoom ke node invoice tersebut,
 *                memburamkan latar belakang, dan menampilkan panel fokus detail.
 * ============================================================================
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQueries, useQuery } from '@tanstack/react-query'
import {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
  type NodeProps,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react'
import {
  Anchor,
  Building2,
  FileText,
  Maximize2,
  Minimize2,
  Pencil,
  Plus,
  Ship,
  X,
} from 'lucide-react'
import { api } from '@/api/client'
import { formatCurrencyAmount, formatDate } from '@/lib/format'
import { invoiceStatusVariant } from '@/lib/invoices'
import type { AgencyVessel, Invoice, JobOrder, Paginated, VesselHistory } from '@/types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'

export interface InvoiceTreeCanvasProps {
  initialVesselId?: string
  activeInvoiceId?: string
  onFocusEdit: (invoiceId: string) => void
  onCreateInvoice: (jobOrderId: string) => void
}

type OwnerNodeData = {
  ownerName: string
  currency: string
}

type VesselNodeData = {
  vessel: AgencyVessel
  totalCalls: number
  totalInvoices: number
}

type ArrivalNodeData = {
  jo: JobOrder
  invoiceCount: number
  onCreateInvoice: (jobOrderId: string) => void
}

type InvoiceNodeData = {
  invoice: Invoice
  isActive: boolean
  onZoomFocus: (invoiceId: string) => void
}

function OwnerTreeNode({ data }: NodeProps<Node<OwnerNodeData>>) {
  return (
    <div className="min-w-[250px] rounded-2xl border-2 border-border bg-card px-4 py-3 shadow-md">
      <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
        <Building2 className="size-3.5 text-primary" />
        Pemilik Kapal
      </div>
      <div className="mt-1 text-sm font-bold text-foreground">{data.ownerName}</div>
      <div className="mt-1 flex items-center justify-between text-[11px] text-muted-foreground">
        <span>Mata uang: {data.currency}</span>
        <Link to="/clients" className="font-medium text-primary hover:underline">
          Lihat Klien
        </Link>
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-2.5 !w-2.5 !bg-primary" />
    </div>
  )
}

function VesselTreeNode({ data }: NodeProps<Node<VesselNodeData>>) {
  const { vessel, totalCalls, totalInvoices } = data
  return (
    <div className="min-w-[280px] rounded-2xl border-2 border-primary/50 bg-card px-4 py-3 shadow-md">
      <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !bg-primary" />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
          <Ship className="size-3.5" />
          Kapal
        </span>
        <Link
          to={`/reference/vessels/${vessel.id}`}
          className="text-[11px] font-medium text-primary hover:underline"
        >
          Detail Kapal
        </Link>
      </div>
      <div className="mt-1 text-sm font-bold text-foreground">{vessel.name}</div>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
        <span>{vessel.flag || '—'}</span>
        <span>·</span>
        <span>GRT {vessel.grt ?? '—'}</span>
        <span>·</span>
        <span>{totalCalls} kunjungan</span>
        <span>·</span>
        <span>{totalInvoices} invoice</span>
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-2.5 !w-2.5 !bg-primary" />
    </div>
  )
}

function ArrivalTreeNode({ data }: NodeProps<Node<ArrivalNodeData>>) {
  const { jo, invoiceCount, onCreateInvoice } = data
  return (
    <div className="w-[300px] rounded-2xl border border-primary/40 bg-card px-4 py-3 shadow-sm">
      <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !bg-primary" />
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
          <Anchor className="size-3.5" />
          Kedatangan Kapal
        </span>
        <Badge variant="outline" className="text-[10px] uppercase">
          {jo.call_type}
        </Badge>
      </div>
      <Link
        to={`/job-orders/${jo.id}`}
        className="mt-1 block font-mono text-xs font-bold text-foreground hover:underline"
      >
        {jo.jo_number}
      </Link>
      <div className="mt-0.5 text-[11px] text-muted-foreground">
        {jo.eta ? `ETA: ${formatDate(jo.eta)}` : 'Tanggal belum diisi'} · {invoiceCount} invoice
      </div>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <Link
          to={`/job-orders/${jo.id}`}
          className="text-[11px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          Buka Kunjungan
        </Link>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-6 rounded-full px-2.5 text-[11px]"
          onClick={() => onCreateInvoice(jo.id)}
        >
          <Plus className="mr-1 size-3" />
          Invoice
        </Button>
      </div>
      <Handle type="source" position={Position.Bottom} className="!h-2.5 !w-2.5 !bg-primary" />
    </div>
  )
}

function InvoiceTreeNode({ data }: NodeProps<Node<InvoiceNodeData>>) {
  const { invoice, isActive, onZoomFocus } = data
  const versionNo =
    (invoice as unknown as { version_no?: number; revision_no?: number }).version_no ??
    (invoice as unknown as { revision_no?: number }).revision_no ??
    1
  const lines = invoice.lines ?? []

  return (
    <div
      className={`w-[390px] rounded-2xl border bg-card shadow-md overflow-hidden transition-all ${
        isActive ? 'border-primary ring-2 ring-primary/25' : 'border-border hover:border-primary/60'
      }`}
    >
      <Handle type="target" position={Position.Top} className="!h-2.5 !w-2.5 !bg-primary" />

      {/* Header Invoice */}
      <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-3.5 py-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <FileText className="size-3.5 text-primary shrink-0" />
            <span className="font-mono text-xs font-bold text-foreground truncate">
              {invoice.display_number ?? invoice.invoice_number}
            </span>
            <Badge variant="outline" className="font-mono text-[10px] px-1.5 py-0">
              v{versionNo}
            </Badge>
            <Badge variant={invoiceStatusVariant[invoice.status]} className="text-[10px] px-1.5 py-0">
              {invoice.status}
            </Badge>
          </div>
          <p className="mt-0.5 text-[10px] text-muted-foreground truncate">
            {invoice.issued_at ? formatDate(invoice.issued_at) : 'Draft'}
            {invoice.notes ? ` · ${invoice.notes}` : ''}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          className="h-7 rounded-full px-3 text-[11px] gap-1 shrink-0"
          onClick={(e) => {
            e.stopPropagation()
            onZoomFocus(invoice.id)
          }}
        >
          <Pencil className="size-3" />
          Edit
        </Button>
      </div>

      {/* Rincian Lengkap Baris Invoice di dalam Node */}
      <div className="px-3 py-2 text-[11px]">
        {lines.length === 0 ? (
          <div className="py-2 text-center text-muted-foreground italic">
            Belum ada rincian baris item
          </div>
        ) : (
          <div className="divide-y divide-border/50 rounded-lg border border-border/60">
            <div className="grid grid-cols-12 bg-muted/40 px-2 py-1 font-semibold text-[10px] text-muted-foreground">
              <div className="col-span-2">Tgl</div>
              <div className="col-span-7">Deskripsi</div>
              <div className="col-span-3 text-right">USD</div>
            </div>
            {lines.slice(0, 8).map((ln, idx) => {
              const isSub = Boolean(ln.crew_name)
              return (
                <div
                  key={ln.id ?? idx}
                  className={`grid grid-cols-12 items-start px-2 py-1 ${
                    isSub ? 'bg-muted/20 text-[10px] text-muted-foreground' : 'text-foreground'
                  }`}
                >
                  <div className="col-span-2 font-mono text-[10px] truncate">
                    {ln.service_date ? ln.service_date.slice(5) : '—'}
                  </div>
                  <div className={`col-span-7 truncate ${isSub ? 'pl-2' : 'font-medium'}`}>
                    {ln.crew_name ? ln.crew_name : ln.description}
                  </div>
                  <div className="col-span-3 text-right font-mono tabular-nums">
                    {formatCurrencyAmount(ln.amount, invoice.currency)}
                  </div>
                </div>
              )
            })}
            {lines.length > 8 && (
              <div className="px-2 py-1 text-center text-[10px] text-muted-foreground">
                +{lines.length - 8} baris lainnya…
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Total */}
      <div className="flex items-center justify-between border-t border-border bg-muted/30 px-3.5 py-2 text-xs">
        <span className="font-medium text-muted-foreground">Total</span>
        <span className="font-mono font-bold text-foreground tabular-nums">
          {formatCurrencyAmount(invoice.total, invoice.currency)}
        </span>
      </div>
    </div>
  )
}

const nodeTypes: NodeTypes = {
  ownerNode: OwnerTreeNode,
  vesselNode: VesselTreeNode,
  arrivalNode: ArrivalTreeNode,
  invoiceNode: InvoiceTreeNode,
}

export default function InvoiceTreeCanvas({
  initialVesselId,
  activeInvoiceId,
  onFocusEdit,
  onCreateInvoice,
}: InvoiceTreeCanvasProps) {
  const [selectedVesselId, setSelectedVesselId] = useState<string>(initialVesselId ?? '')
  const [isFullscreen, setIsFullscreen] = useState(false)
  const [rfInstance, setRfInstance] = useState<ReactFlowInstance | null>(null)
  const [focusedInvoiceId, setFocusedInvoiceId] = useState<string | null>(null)

  const { data: vessels = [], isLoading: vesselsLoading } = useQuery({
    queryKey: ['vessels', 'tree-selector'],
    queryFn: async () => {
      const res = await api.get<Paginated<AgencyVessel>>('/vessels', { params: { limit: 200 } })
      return res.data.data
    },
  })

  useEffect(() => {
    if (initialVesselId) {
      setSelectedVesselId(initialVesselId)
    } else if (!selectedVesselId && vessels.length > 0) {
      setSelectedVesselId(vessels[0].id)
    }
  }, [initialVesselId, vessels, selectedVesselId])

  const { data: history, isLoading: historyLoading } = useQuery({
    queryKey: ['vessel-history', selectedVesselId],
    enabled: Boolean(selectedVesselId),
    queryFn: async () =>
      (await api.get<{ data: VesselHistory }>(`/vessels/${selectedVesselId}/history`)).data.data,
  })

  // Muat detail lengkap (termasuk baris item) untuk semua invoice kapal terpilih
  const detailQueries = useQueries({
    queries: (history?.invoices ?? []).map((inv) => ({
      queryKey: ['invoices', 'detail', inv.id],
      queryFn: async () => (await api.get<{ data: Invoice }>(`/invoices/${inv.id}`)).data.data,
    })),
  })

  const detailFingerprint = detailQueries
    .map((q) => `${q.data?.id ?? ''}:${q.dataUpdatedAt}`)
    .join('|')

  const detailedInvoicesMap = useMemo(() => {
    const map = new Map<string, Invoice>()
    detailQueries.forEach((q) => {
      if (q.data) map.set(q.data.id, q.data)
    })
    return map
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailFingerprint])

  const rfInstanceRef = useRef<ReactFlowInstance | null>(null)
  rfInstanceRef.current = rfInstance

  const handleZoomFocusRef = useRef<(invoiceId: string) => void>(() => {})
  handleZoomFocusRef.current = (invoiceId: string) => {
    setFocusedInvoiceId(invoiceId)
    if (rfInstanceRef.current) {
      void rfInstanceRef.current.fitView({
        nodes: [{ id: `inv-${invoiceId}` }],
        duration: 450,
        padding: 0.35,
      })
    }
  }

  const onCreateInvoiceRef = useRef(onCreateInvoice)
  onCreateInvoiceRef.current = onCreateInvoice

  const handleCloseFocus = () => {
    setFocusedInvoiceId(null)
    if (rfInstance) {
      void rfInstance.fitView({ duration: 400, padding: 0.2 })
    }
  }

  const { computedNodes, computedEdges } = useMemo(() => {
    if (!history?.vessel) {
      return { computedNodes: [] as Node[], computedEdges: [] as Edge[] }
    }

    const { vessel, job_orders: calls, invoices } = history
    const invoicesByCall = new Map<string, Invoice[]>()
    for (const inv of invoices) {
      const full = detailedInvoicesMap.get(inv.id) ?? inv
      const list = invoicesByCall.get(full.job_order_id) ?? []
      list.push(full)
      invoicesByCall.set(full.job_order_id, list)
    }

    const totalCols = Math.max(1, calls.length)
    const colWidth = 430
    const centerX = ((totalCols - 1) * colWidth) / 2

    const nodes: Node[] = []
    const edges: Edge[] = []

    const ownerName =
      vessel.default_client?.name ??
      (calls[0] as unknown as { client?: { name?: string } })?.client?.name ??
      'Pemilik Belum Terdaftar'

    nodes.push({
      id: 'owner',
      type: 'ownerNode',
      position: { x: centerX + 55, y: 20 },
      data: {
        ownerName,
        currency: vessel.default_client?.default_currency ?? 'USD',
      } satisfies OwnerNodeData,
    })

    nodes.push({
      id: `vessel-${vessel.id}`,
      type: 'vesselNode',
      position: { x: centerX + 40, y: 170 },
      data: {
        vessel,
        totalCalls: calls.length,
        totalInvoices: invoices.length,
      } satisfies VesselNodeData,
    })

    edges.push({
      id: `e-owner-vessel-${vessel.id}`,
      source: 'owner',
      target: `vessel-${vessel.id}`,
      type: 'smoothstep',
      markerEnd: { type: MarkerType.ArrowClosed },
      style: { strokeWidth: 2 },
    })

    calls.forEach((jo, colIdx) => {
      const x = colIdx * colWidth
      const callInvoices = invoicesByCall.get(jo.id) ?? []
      const callNodeId = `call-${jo.id}`

      nodes.push({
        id: callNodeId,
        type: 'arrivalNode',
        position: { x: x + 45, y: 340 },
        data: {
          jo,
          invoiceCount: callInvoices.length,
          onCreateInvoice: (joId: string) => onCreateInvoiceRef.current(joId),
        } satisfies ArrivalNodeData,
      })

      edges.push({
        id: `e-vessel-call-${jo.id}`,
        source: `vessel-${vessel.id}`,
        target: callNodeId,
        type: 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed },
        style: { strokeWidth: 2 },
      })

      let currentY = 530
      callInvoices.forEach((inv) => {
        const invNodeId = `inv-${inv.id}`
        const rowCount = Math.min(8, inv.lines?.length ?? 0)
        const estimatedHeight = 165 + rowCount * 28

        nodes.push({
          id: invNodeId,
          type: 'invoiceNode',
          position: { x, y: currentY },
          data: {
            invoice: inv,
            isActive: inv.id === activeInvoiceId || inv.id === focusedInvoiceId,
            onZoomFocus: (invId: string) => handleZoomFocusRef.current(invId),
          } satisfies InvoiceNodeData,
        })

        edges.push({
          id: `e-call-inv-${inv.id}`,
          source: callNodeId,
          target: invNodeId,
          type: 'smoothstep',
          markerEnd: { type: MarkerType.ArrowClosed },
          style: { strokeWidth: 1.75 },
        })

        currentY += estimatedHeight + 36
      })
    })

    return { computedNodes: nodes, computedEdges: edges }
  }, [history, detailedInvoicesMap, activeInvoiceId, focusedInvoiceId])

  const [nodes, setNodes, onNodesChange] = useNodesState(computedNodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(computedEdges)

  useEffect(() => {
    setNodes(computedNodes)
    setEdges(computedEdges)
  }, [computedNodes, computedEdges, setNodes, setEdges])

  const focusedInvoice = focusedInvoiceId
    ? detailedInvoicesMap.get(focusedInvoiceId) ??
      history?.invoices.find((i) => i.id === focusedInvoiceId)
    : null

  return (
    <div
      className={
        isFullscreen
          ? 'fixed inset-0 z-50 flex flex-col gap-3 bg-background p-4'
          : 'space-y-3'
      }
    >
      {/* Bar Pemilihan Kapal + Tombol Layar Penuh */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-2xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
            <Ship className="size-4 text-primary" />
            <span>Pilih Kapal:</span>
          </div>
          {vesselsLoading ? (
            <Skeleton className="h-9 w-64 rounded-xl" />
          ) : (
            <Select value={selectedVesselId} onValueChange={setSelectedVesselId}>
              <SelectTrigger className="h-9 w-72 rounded-xl text-xs">
                <SelectValue placeholder="Pilih kapal untuk melihat tree..." />
              </SelectTrigger>
              <SelectContent>
                {vessels
                  .filter((v) => Boolean(v.id))
                  .map((v) => (
                    <SelectItem key={v.id} value={v.id} className="text-xs">
                      {v.name} {v.flag ? `(${v.flag})` : ''}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          {history && (
            <>
              <Badge variant="outline" className="rounded-full">
                {history.summary.total_calls} Kedatangan
              </Badge>
              <Badge variant="outline" className="rounded-full">
                {history.summary.total_invoices} Invoice
              </Badge>
            </>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 rounded-full px-3 text-xs gap-1.5"
            onClick={() => setIsFullscreen((v) => !v)}
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="size-3.5" />
                Keluar Layar Penuh
              </>
            ) : (
              <>
                <Maximize2 className="size-3.5" />
                Layar Penuh
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Kanvas Tree @xyflow/react (memakai .ast-flow-canvas agar light/dark mode sesuai tema) */}
      <div
        className={`ast-flow-canvas relative w-full overflow-hidden rounded-3xl border border-border bg-background shadow-sm ${
          isFullscreen ? 'flex-1' : 'h-[72vh] min-h-[620px]'
        }`}
      >
        {historyLoading ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Memuat peta pohon kapal, kedatangan, dan invoice...
          </div>
        ) : !selectedVesselId || nodes.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            Pilih kapal untuk menampilkan tree kedatangan &amp; invoice.
          </div>
        ) : (
          <ReactFlow
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onInit={setRfInstance}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            nodesDraggable
            minZoom={0.3}
            maxZoom={1.6}
          >
            <Background variant={BackgroundVariant.Dots} gap={18} size={1} />
            <Controls />
            <MiniMap zoomable pannable />
          </ReactFlow>
        )}

        {/* Efek Buram Latar Belakang & Panel Fokus Saat Edit Diklik */}
        {focusedInvoice && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/55 backdrop-blur-md p-4">
            <div className="w-full max-w-2xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
              <div className="flex items-center justify-between gap-3 border-b border-border bg-muted/40 px-5 py-3.5">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <FileText className="size-4 text-primary" />
                    <span className="font-mono text-sm font-bold text-foreground">
                      {focusedInvoice.display_number ?? focusedInvoice.invoice_number}
                    </span>
                    <Badge variant={invoiceStatusVariant[focusedInvoice.status]} className="text-[10px]">
                      {focusedInvoice.status}
                    </Badge>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {focusedInvoice.issued_at ? `Tanggal: ${formatDate(focusedInvoice.issued_at)}` : 'Draft'}
                    {focusedInvoice.notes ? ` · ${focusedInvoice.notes}` : ''}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="size-8 rounded-full"
                  onClick={handleCloseFocus}
                >
                  <X className="size-4" />
                </Button>
              </div>

              <div className="max-h-[52vh] overflow-y-auto p-5 space-y-3">
                {(focusedInvoice.lines ?? []).length === 0 ? (
                  <p className="py-6 text-center text-xs text-muted-foreground">
                    Belum ada baris item pada invoice ini.
                  </p>
                ) : (
                  <div className="divide-y divide-border/60 rounded-xl border border-border">
                    <div className="grid grid-cols-12 bg-muted/50 px-3 py-2 text-[11px] font-semibold text-muted-foreground">
                      <div className="col-span-2">Tanggal</div>
                      <div className="col-span-7">Deskripsi</div>
                      <div className="col-span-3 text-right">Amount (USD)</div>
                    </div>
                    {(focusedInvoice.lines ?? []).map((ln, idx) => {
                      const isSub = Boolean(ln.crew_name)
                      return (
                        <div
                          key={ln.id ?? idx}
                          className={`grid grid-cols-12 items-start px-3 py-2 text-xs ${
                            isSub ? 'bg-muted/20 text-muted-foreground' : 'font-medium text-foreground'
                          }`}
                        >
                          <div className="col-span-2 font-mono text-[11px]">
                            {ln.service_date ?? '—'}
                          </div>
                          <div className={`col-span-7 ${isSub ? 'pl-3' : ''}`}>
                            {ln.crew_name ? ln.crew_name : ln.description}
                          </div>
                          <div className="col-span-3 text-right font-mono tabular-nums">
                            {formatCurrencyAmount(ln.amount, focusedInvoice.currency)}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/30 px-5 py-3.5">
                <div className="text-xs">
                  <span className="text-muted-foreground">Total Invoice: </span>
                  <span className="font-mono text-sm font-bold text-foreground">
                    {formatCurrencyAmount(focusedInvoice.total, focusedInvoice.currency)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-full text-xs"
                    onClick={handleCloseFocus}
                  >
                    Kembali ke Tree
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-full text-xs gap-1.5"
                    onClick={() => {
                      const id = focusedInvoice.id
                      setFocusedInvoiceId(null)
                      setIsFullscreen(false)
                      onFocusEdit(id)
                    }}
                  >
                    <Pencil className="size-3.5" />
                    Buka Editor Lengkap
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
