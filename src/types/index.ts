/**
 * ============================================================================
 * @file index.ts
 * @description Definisi tipe TypeScript terpusat untuk seluruh entitas API,
 *              autentikasi, RBAC, job order, katalog layanan, dan penagihan.
 *
 * ALUR KERJA (TYPE ORGANIZATION):
 * 1. Autentikasi, Sesi, Audit Trail, & Manajemen Pengguna/Peran.
 * 2. Entitas Operasional (Client, FollowUp, JobOrder, ServiceItem, JobOrderItem).
 * 3. Entitas Penagihan & Keuangan (Invoice, BankAccount, CompanyProfile, BillingSummary).
 * ============================================================================
 */

import type { Currency } from '@/lib/currency'

// ============================================================================
// 1. AUTENTIKASI, SESI, AUDIT & RBAC (AUTH, SESSIONS & ADMIN TYPES)
// ============================================================================

export type Role = 'Admin' | 'Ops' | 'Finance' | 'PR'

export interface AuthUser {
  userId: string
  name: string
  email: string
  role: Role
  phone?: string | null
  locale?: 'en' | 'id' | null
  /** Capability keys the API says this account holds (config/permissions.php + the saved matrix). */
  permissions?: string[]
  mustChangePassword?: boolean
}

/** One sign-in of the signed-in user (or, for an administrator, of someone else). */
export interface SessionItem {
  id: string
  browser: string | null
  platform: string | null
  ip_address: string | null
  /** 'internal' for private addresses, a place name when the server has a GeoIP database, null = unknown. */
  location: string | null
  created_at: string
  last_active_at: string | null
  current: boolean
}

export interface AuditChange {
  field: string
  old: unknown
  new: unknown
}

export interface AuditItem {
  id: number
  module: 'auth' | 'data' | 'export' | 'admin'
  event: string | null
  description: string
  causer: { id: number; name: string; email: string } | null
  subject_type: string | null
  subject_id: string | number | null
  ip_address: string | null
  browser: string | null
  changes: AuditChange[]
  properties: Record<string, unknown>
  created_at: string
}

export interface AuditExportStatus {
  id: string
  format: 'csv' | 'pdf'
  scope: 'activity' | 'admin'
  status: 'queued' | 'ready' | 'failed'
  rows: number
  error: string | null
  created_at: string
}

export type BatchAction = 'activate' | 'deactivate' | 'set_role' | 'reset_password'

export interface BatchResultRow {
  id: number
  email: string | null
  name: string | null
  status: 'ok' | 'skipped' | 'failed'
  reason?: string
  temporaryPassword?: string
}

export interface BatchResult {
  summary: { requested: number; ok: number; skipped: number; failed: number }
  results: BatchResultRow[]
}

export interface ImportRow {
  row: number
  name: string
  email: string
  role: string
  phone: string
  status: 'valid' | 'created' | 'failed'
  errors: Record<string, string[]>
  temporaryPassword?: string
}

export interface ImportResult {
  summary: { total: number; created: number; valid: number; failed: number }
  rows: ImportRow[]
}

export interface PermissionMatrix {
  roles: Role[]
  capabilities: { key: string; group: string; label: string; locked: boolean; roles: Role[] }[]
}

/** Local client/principal — the app's own system of record (snake_case, like every other local resource). */
export interface Client {
  id: string
  name: string
  legal_name: string | null
  billing_address: string | null
  contact_name: string | null
  contact_email: string | null
  contact_phone: string | null
  fax?: string | null
  website?: string | null
  default_discount_pct?: string | null
  synced_at: string | null
  is_active: boolean
  default_currency: Currency
  payment_terms_days: number | null
}

export type VesselTradeType = 'foreign' | 'domestic'

export interface AgencyVessel {
  id: string
  name: string
  flag: string | null
  grt: string | null
  grt_numeric?: string | null
  loa_meters?: string | null
  trade_type?: VesselTradeType
  ex_vessel_name?: string | null
  default_client_id?: string | null
  default_client?: {
    id: string
    name: string
    contact_name?: string | null
    contact_email?: string | null
    contact_phone?: string | null
    billing_address?: string | null
    fax?: string | null
    website?: string | null
    default_currency?: Currency
    default_discount_pct?: string | null
  } | null
  is_active: boolean
}

export interface VesselHistory {
  vessel: AgencyVessel
  job_orders: JobOrder[]
  invoices: Invoice[]
  summary: {
    total_calls: number
    total_invoices: number
  }
}

export interface FollowUp {
  id: string
  follow_up_date: string
  note: string
  created_by: string | null
}

export interface InvoiceLineCategory {
  id: string
  name: string
}

export type InvoiceType = 'pre_departure' | 'additional' | 'proforma'
export type InvoiceStatus = 'draft' | 'sent' | 'paid' | 'void'
export type InvoiceLineKind = 'group_header' | 'item' | 'sub_item' | 'handling_fee' | 'note' | 'discount'

/** What an invoice line bills: a portion of a job sheet item, hierarchical child/handling fee, or (no item, negative amount) a discount. */
export interface InvoiceLine {
  id: string
  invoice_id: string
  job_order_item_id: string | null
  parent_line_id?: string | null
  line_kind?: InvoiceLineKind
  crew_name?: string | null
  formula_text?: string | null
  discount_pct?: string | null
  is_discount: boolean
  description: string
  qty: string | null
  unit_price: string | null
  /** Negative on a discount line. */
  amount: string
  category_id: string | null
  category: { id: string; name: string } | null
  service_date?: string | null
  sort_order: number
}

/** The bank account as it was printed when the invoice was issued (the issue snapshot, not the live account). */
export interface BankAccountSnapshot {
  currency: Currency
  bank_name: string
  account_name: string
  account_number: string
  swift_code: string | null
  branch: string | null
  location?: string | null
}

export interface InvoicePayment {
  id: string
  invoice_id: string
  payment_date: string
  amount: string
  bank_account_id: string | null
  bank_account?: {
    id: string
    currency: Currency
    bank_name: string
    account_number: string
  } | null
  reference: string | null
  notes: string | null
  recorded_by: number | null
  recorder?: { id: number; name: string } | null
  created_at: string
}

export interface InvoiceRevision {
  id: string
  display_number: string | null
  revision: number
  status: InvoiceStatus
  void_reason: string | null
  voided_at: string | null
  issued_at: string | null
}

export interface Invoice {
  id: string
  job_order_id: string
  type: InvoiceType
  status: InvoiceStatus
  /** Null until the first issue (and always null for proforma). */
  invoice_number: string | null
  revision: number
  /** "0001/AST.INV/XI/2026-R1"; null on an unnumbered draft or proforma. */
  display_number: string | null
  revises_invoice_id: string | null
  currency: Currency
  invoice_date: string | null
  due_date: string | null
  bank_account_id: string | null
  less_proforma_id?: string | null
  less_proforma?: {
    id: string
    invoice_number: string | null
    revision: number
    display_number?: string | null
    type: InvoiceType
    status: InvoiceStatus
  } | null
  advance_deduction?: string | null
  issued_at: string | null
  issued_by: number | null
  issuer?: { id: number; name: string } | null
  paid_at: string | null
  voided_at: string | null
  void_reason: string | null
  notes: string | null
  /** Sum of lines before advance_deduction. */
  subtotal?: string
  /** Two decimals, computed by the API from the lines minus advance_deduction. */
  total: string
  /** Sum of recorded InvoicePayment amounts. */
  paid_amount?: string
  /** Remaining unpaid balance (`max(0, total - paid_amount)`). */
  balance_due?: string
  billed_to: string | null
  job_order?: {
    id: string
    jo_number: string
    vessel_name: string
    secondary_vessel_name?: string | null
    call_type?: CallType | null
    subject?: string | null
    owner_id: string | null
    owner_name: string | null
    currency: Currency
    status: JobOrder['status']
    eta?: string | null
    etd?: string | null
    vessel?: {
      id: string
      name: string
      flag: string | null
      grt: string | null
      grt_numeric?: string | null
      loa_meters?: string | null
      trade_type?: VesselTradeType
    } | null
    client?: {
      id: string
      name: string
      billing_address: string | null
      contact_name: string | null
      contact_email: string | null
      contact_phone: string | null
    } | null
  }
  /** On show, store and update; not on list rows. */
  lines?: InvoiceLine[]
  /** On show and sync-billing-sheet. */
  payments?: InvoicePayment[]
  /** Show only: what was printed at issue. */
  bank_account?: BankAccountSnapshot | null
  /** Show only: every version of this number, in order. */
  revisions?: InvoiceRevision[]
  created_by: string | null
  created_at: string
}

/** One row of GET /invoices/{id}/activities. */
export interface InvoiceActivity {
  id: number
  event: string | null
  description: string
  created_at: string
  causer: { name: string } | null
  changes: AuditChange[]
}

export interface BankAccount {
  id: string
  currency: Currency
  bank_name: string
  account_name: string
  account_number: string
  swift_code: string | null
  branch: string | null
  location?: string | null
  is_default: boolean
  is_active: boolean
  /** Invoices that name this account; one that is used can only be deactivated. */
  invoices_count: number
}

/** The company printed on every invoice. Nulls when unset. */
export interface CompanyProfile {
  name: string | null
  tagline?: string | null
  address: string | null
  npwp: string | null
  phone: string | null
  fax?: string | null
  email: string | null
  website?: string | null
}

export type BillingStatus = 'not_billed' | 'partial' | 'full' | 'paid'

/** GET /job-orders/{id}/billing-summary. Money is always a two-decimal string; cost and profit need `costs.view`. */
export interface BillingSummary {
  job_order_id: string
  currency: Currency
  billing_status: BillingStatus
  awaiting_count: number
  totals: { billing: string; billed: string; unbilled: string; discounts: string; revenue: string; paid: string; cost?: string; profit?: string }
  categories: { category_id: string | null; name: string; is_discount: boolean; billing: string; revenue: string; unbilled: string; cost?: string; profit?: string }[]
  items: {
    id: string
    description: string
    category: { id: string; name: string } | null
    qty: string
    unit_price: string | null
    billing_amount: string | null
    /** Includes drafts. */
    billed: string
    unbilled: string
    pricing_status: PricingStatus
  }[]
  invoices: { id: string; display_number: string | null; type: InvoiceType; status: InvoiceStatus; revision: number; invoice_date: string | null; total: string }[]
}

export type CallType = 'in' | 'out' | 'in_out' | 'shifting'

export interface JobOrder {
  id: string
  jo_number: string
  currency: Currency
  ata: string | null
  atd: string | null
  marketing_pic_id: number | null
  ops_pic_id: number | null
  marketing_pic?: { id: number; name: string } | null
  ops_pic?: { id: number; name: string } | null
  vessel_name: string
  secondary_vessel_id?: string | null
  secondary_vessel_name?: string | null
  call_type?: CallType | null
  subject?: string | null
  owner_id: string | null
  owner_name: string | null
  status: 'enquiry' | 'appointed' | 'ongoing' | 'departed' | 'lost'
  appointed_at?: string | null
  eta: string | null
  etd: string | null
  location: string | null
  superintendent: string | null
  pic_internal: string | null
  notes: string | null
  vessel?: {
    id: string
    name: string
    flag: string | null
    grt: string | null
    grt_numeric?: string | null
    loa_meters?: string | null
    trade_type?: VesselTradeType
    ex_vessel_name?: string | null
    default_client_id?: string | null
  }
  secondary_vessel?: {
    id: string
    name: string
    flag: string | null
    grt: string | null
    grt_numeric?: string | null
    loa_meters?: string | null
    trade_type?: VesselTradeType
    ex_vessel_name?: string | null
  } | null
  follow_ups?: FollowUp[]
  /** Job sheet items on it. Any item fixes the currency. */
  items_count?: number
  /** Invoices of every status on it, void versions included. An invoice also fixes the currency. */
  invoices_count?: number
  /** Not on `compact=1` rows. */
  billing_status?: BillingStatus
}

export type QuotationSection = 'I' | 'II' | 'III'

export type ServicePricingType =
  | 'fixed_unit'
  | 'cost_plus_percent'
  | 'ad_hoc'
  | 'gt_block_rate'
  | 'fixed_plus_gt_min'
  | 'tiered_gt_flat'
  | 'tiered_gt_hourly'
  | 'custom_formula'

export interface FormulaConfig {
  multiplier_pct?: number | string | null
  period_days?: number
  rate_per_gt?: number | string
  fixed_fee?: number | string
  var_rate?: number | string
  min_per_trip?: number | string
  min_hours_per_way?: number | string
  tariff_currency?: string
  default_ways?: number
  expression?: string
  tiers?: Array<{
    min_gt: number
    max_gt: number | null
    label: string
    foreign_rate?: string
    domestic_rate?: string
    foreign_fixed?: string | number
    foreign_var?: string | number
    domestic_fixed?: string | number
    domestic_var?: string | number
  }>
  [key: string]: unknown
}

export interface FormulaParams {
  multiplier_pct?: number | string | null
  deduction_amount?: number | string | null
  deduction_note?: string | null
  days?: number | string
  periods?: number | string
  trips?: number | string
  hours?: number | string
  ways?: number | string
  tug_count?: number | string
  gt?: number | string
  rate_per_gt?: number | string
  dock_days_excluded?: number | string
  [key: string]: unknown
}

/** One entry of the service catalog. Decimals arrive as strings. */
export interface ServiceItem {
  id: string
  category_id: string
  category: { id: string; name: string } | null
  quotation_section?: QuotationSection
  code: string
  name: string
  pricing_type: ServicePricingType
  unit: string | null
  /** Absent (not null) when the caller lacks `costs.view`. */
  default_fee_pct?: string | null
  formula_config?: FormulaConfig | null
  is_active: boolean
  prices_count: number
  /** Included when requested via `includePrices=1`. */
  prices?: ServiceItemPrice[]
}

/** A dated price of a catalog item: one client's, or the general price when `client` is null. */
export interface ServiceItemPrice {
  id: string
  service_item_id: string
  client_id: string | null
  client: { id: string; name: string } | null
  currency: Currency
  /** fixed_unit and formula items. */
  unit_price: string | null
  /** cost_plus_percent items only, and absent without `costs.view`. null = the item's default fee applies. */
  fee_pct?: string | null
  discount_pct?: string | null
  valid_from: string
  valid_to: string | null
  notes: string | null
}

export type JobOrderItemSource = 'contract' | 'by_request'

/** Where an item's price came from when it was added: the client's own price, the general price, or typed by a person. */
export type PriceSource = 'client_price' | 'general_price' | 'manual'

/** How far an item is from being billable: waiting for Finance's cost, waiting for any price, or ready. */
export type PricingStatus = 'awaiting_cost' | 'awaiting_price' | 'ready'

export interface JobOrderItemAttachment {
  id: string
  file_name: string
  size: number | null
  created_at: string
  /** On the items list and the item save answers; false = the API would refuse to open it for this caller. */
  can_download?: boolean
}

export type HandlingFeeMode = 'inline' | 'separate_line'

/**
 * One line of a job order's job sheet. Decimals arrive as strings. `cost` and `fee_pct` are absent (not null) for a
 * caller without `costs.view`; `unit_price` and `billing_amount` stay null until someone can say what they are.
 */
export interface JobOrderItem {
  id: string
  job_order_id: string
  service_item_id: string | null
  category_id: string
  category: { id: string; name: string } | null
  service_item: { id: string; code: string; name: string; pricing_type: ServicePricingType; unit: string | null } | null
  description: string
  source: JobOrderItemSource
  service_date: string
  qty: string
  unit_price: string | null
  cost?: string | null
  cost_currency?: string | null
  cost_original?: string | null
  exchange_rate?: string | null
  fee_pct?: string | null
  discount_pct?: string | null
  handling_fee_mode?: HandlingFeeMode
  crew_name?: string | null
  dock_days_excluded?: number
  formula_params?: FormulaParams | null
  formula_text?: string | null
  billing_amount: string | null
  /** True while `billing_amount` is a typed amount that no other change recomputes. */
  billing_overridden: boolean
  price_source: PriceSource
  price_override_reason: string | null
  pricing_status: PricingStatus
  requested_by_name: string | null
  sort_order?: number
  attachments: JobOrderItemAttachment[]
}

export type JobOrderCrewRoleType = 'on_signer' | 'off_signer' | 'visitor' | 'other'

export interface JobOrderCrew {
  id: string
  job_order_id: string
  name: string
  role_type: JobOrderCrewRoleType
  nationality: string | null
  passport_no: string | null
  notes: string | null
  sort_order: number
  created_at?: string
  updated_at?: string
}

export interface BillingDiff {
  base_invoice_id: string | null
  base_display_number: string | null
  added_item_ids: string[]
  changed_item_ids: string[]
}

export interface DashboardCounts {
  enquiries: number
  appointed: number
  ongoing: number
  departedThisMonth: number
  uninvoiced: number
  unpaidInvoices: number
  draftInvoices: number
}

export interface JobSheetMeta {
  billing_total: string
  awaiting_count: number
  /** Only with `costs.view`. */
  cost_total?: string
}

/** What the catalog would charge for an item on a date, for the job order's client and currency. */
export interface PriceQuote {
  pricing_type: ServicePricingType
  unit: string | null
  currency: Currency
  service_date: string
  source: PriceSource
  unit_price: string | null
  /** Absent without `costs.view`. */
  fee_pct?: string | null
  discount_pct?: string | null
  resolved_gt?: string | null
  trade_type?: VesselTradeType
  billing_amount?: string | null
  formula_text?: string | null
}

export interface ReferenceRow {
  id: string
  name?: string
  is_active: boolean
  [key: string]: unknown
}

export interface AgencyUser {
  id: number
  name: string
  email: string
  role: Role
  is_active: boolean
  last_login_at: string | null
  phone?: string | null
  must_change_password?: boolean
  created_at?: string
}

export interface Paginated<T> {
  data: T[]
  current_page: number
  last_page: number
  per_page: number
  total: number
}
