import type { Currency } from '@/lib/currency'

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
  synced_at: string | null
  is_active: boolean
  default_currency: Currency
  payment_terms_days: number | null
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

export interface InvoiceLineAttachment {
  id: string
  invoice_line_id: string
  file_path: string
  file_name: string
  mime_type: string | null
  size: number | null
  created_at?: string
  updated_at?: string
}

export interface InvoiceLine {
  id?: string
  description: string
  category_id?: string | null
  category?: InvoiceLineCategory
  cost?: string | number
  amount: string | number
  attachments?: InvoiceLineAttachment[]
}

export interface Invoice {
  id: string
  job_order_id: string
  client_id: string | null
  invoice_number: string
  type: 'proforma' | 'final'
  currency: Currency
  invoice_date: string | null
  billed_to: string | null
  status: 'draft' | 'sent' | 'paid'
  total: string
  notes?: string | null
  sent_at?: string | null
  paid_at?: string | null
  lines?: InvoiceLine[]
  job_order?: { id: string; jo_number: string; vessel_name: string; owner_name?: string | null }
  client?: { id: string; name: string } | null
}

export interface InvoiceSummary {
  id: string
  invoice_number: string
  type: 'proforma' | 'final'
  currency: Currency
  status: 'draft' | 'sent' | 'paid'
  total: string
  lines_count: number
}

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
  owner_id: string | null
  owner_name: string | null
  status: 'enquiry' | 'ongoing' | 'departed' | 'lost'
  eta: string | null
  etd: string | null
  location: string | null
  superintendent: string | null
  pic_internal: string | null
  notes: string | null
  vessel?: { id: string; name: string; flag: string | null; grt: string | null }
  follow_ups?: FollowUp[]
  invoices?: InvoiceSummary[]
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
