export type Role = 'Admin' | 'Ops' | 'Finance' | 'PR'

export interface AuthUser {
  userId: string
  name: string
  email: string
  role: Role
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
  port_call_id: string
  client_id: string | null
  invoice_number: string
  type: 'proforma' | 'final'
  currency: 'USD' | 'SGD' | 'IDR'
  invoice_date: string | null
  billed_to: string | null
  status: 'draft' | 'sent' | 'paid'
  total: string
  notes?: string | null
  sent_at?: string | null
  paid_at?: string | null
  lines?: InvoiceLine[]
  port_call?: { id: string; vessel_name: string; owner_name?: string | null }
  client?: { id: string; name: string } | null
}

export interface InvoiceSummary {
  id: string
  invoice_number: string
  type: 'proforma' | 'final'
  currency: 'USD' | 'SGD' | 'IDR'
  status: 'draft' | 'sent' | 'paid'
  total: string
  lines_count: number
}

export interface PortCall {
  id: string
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
}

export interface Paginated<T> {
  data: T[]
  current_page: number
  last_page: number
  per_page: number
  total: number
}
