/**
 * ============================================================================
 * @file lookups.ts
 * @description Sumber opsi server-backed untuk `<SearchableSelect>` (Client,
 *              PIC, Job Order tertagih, dan Item Katalog Layanan) lengkap dengan
 *              pagination pencarian dan pemuatan label terpilih by-ID.
 *
 * ALUR KERJA (LOOKUP & CACHING FLOW):
 * 1. Mengubah entitas API (`Client`, `JobOrder`, `ServiceItem`, dll.) menjadi
 *    `SelectOption` standar.
 * 2. Menyediakan pasangan `loadOptions` (pencarian berhalaman) dan `loadSelected`
 *    (pemulihan label untuk nilai tersimpan di halaman lain).
 * 3. Mengingat baris `ServiceItem` yang pernah dimuat pada map `serviceItemsSeen`
 *    agar form item job sheet dapat membaca metadata tipe harga & unitnya.
 * ============================================================================
 */

import { api } from '@/api/client'
import { formatDate } from '@/lib/format'
import type { Client, InvoiceLineCategory, Paginated, JobOrder, ServiceItem } from '@/types'
import type { OptionsPage, SelectOption } from '@/components/ui/searchable-select'

// ============================================================================
// 1. KONSTANTA & MAPPER OPSI (CONSTANTS & OPTION MAPPERS)
// ============================================================================

/**
 * Option sources for <SearchableSelect>. Each pairs a cache key with the server call that searches/pages
 * the table, plus a by-id call so an edited record's saved value can be labelled when it is not on page 1.
 */
const PAGE_SIZE = 20

const hasMore = (page: Paginated<unknown>) => page.current_page < page.last_page

export const clientToOption = (c: Client): SelectOption => ({
  value: c.id,
  label: c.name,
  description: c.legal_name && c.legal_name !== c.name ? c.legal_name : undefined,
})

export const jobOrderToOption = (c: JobOrder): SelectOption => ({
  value: c.id,
  label: `${c.jo_number} · ${c.vessel_name} · ${formatDate(c.eta)}`,
  description: c.owner_name ?? undefined,
})

export const categoryToOption = (c: InvoiceLineCategory): SelectOption => ({
  value: c.id,
  label: c.name,
})

export const serviceItemToOption = (s: ServiceItem): SelectOption => ({
  value: s.id,
  label: `${s.code} · ${s.name}`,
  description: s.category?.name,
})

// ============================================================================
// 2. SUMBER LOOKUP ENTITAS (LOOKUP SOURCES)
// ============================================================================

/** Lookup klien/principal untuk selector form & filter. */
export function clientLookup(activeOnly = true) {
  return {
    queryKey: ['lookup', 'clients', { activeOnly }] as const,
    loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
      const { data } = await api.get<Paginated<Client>>('/clients', {
        params: { perPage: PAGE_SIZE, page, search: search || undefined, activeOnly: activeOnly || undefined },
      })
      return { options: data.data.map(clientToOption), hasMore: hasMore(data) }
    },
    loadSelected: async (id: string): Promise<SelectOption | null> => {
      const { data } = await api.get<Paginated<Client>>('/clients', { params: { ids: [id], perPage: 1 } })
      return data.data[0] ? clientToOption(data.data[0]) : null
    },
  }
}

interface PicOption {
  id: number
  name: string
}

const picToOption = (u: PicOption): SelectOption => ({ value: String(u.id), label: u.name })

/** Users a job order can name as marketing or ops PIC. The API gates this on joborders.manage, like the form. */
export const picLookup = {
  queryKey: ['lookup', 'job-order-pics'] as const,
  loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
    const { data } = await api.get<Paginated<PicOption>>('/job-orders/pic-options', {
      params: { perPage: PAGE_SIZE, page, search: search || undefined },
    })
    return { options: data.data.map(picToOption), hasMore: hasMore(data) }
  },
  loadSelected: async (id: string): Promise<SelectOption | null> => {
    const { data } = await api.get<Paginated<PicOption>>('/job-orders/pic-options', { params: { ids: [id], perPage: 1 } })
    return data.data[0] ? picToOption(data.data[0]) : null
  },
}

/** Job orders an invoice can be raised against: any but a lost one (the API refuses to invoice a lost job order). */
export function invoicableJobOrderLookup() {
  return {
    queryKey: ['lookup', 'job-orders', 'invoicable'] as const,
    loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
      const { data } = await api.get<Paginated<JobOrder>>('/job-orders', {
        params: { status: 'enquiry,ongoing,departed', compact: 1, perPage: PAGE_SIZE, page, search: search || undefined },
      })
      return { options: data.data.map(jobOrderToOption), hasMore: hasMore(data) }
    },
    loadSelected: async (id: string): Promise<SelectOption | null> => {
      const { data } = await api.get<Paginated<JobOrder>>('/job-orders', {
        params: { ids: [id], compact: 1, perPage: 1 },
      })
      return data.data[0] ? jobOrderToOption(data.data[0]) : null
    },
  }
}

/** Catalog items the lookup has handed out, by id: a picked option only carries its label, and the form needs the rest. */
const serviceItemsSeen = new Map<string, ServiceItem>()

/** The full catalog row of an option the lookup has loaded (undefined before it has). */
export const seenServiceItem = (id: string | null | undefined) => (id ? serviceItemsSeen.get(id) : undefined)

const remember = (items: ServiceItem[]) => items.forEach((item) => serviceItemsSeen.set(item.id, item))

/** Active catalog items for the job sheet's add dialog. */
export function serviceItemLookup() {
  return {
    queryKey: ['lookup', 'service-items', 'active'] as const,
    loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
      const { data } = await api.get<Paginated<ServiceItem>>('/service-items', {
        params: { activeOnly: 1, perPage: PAGE_SIZE, page, search: search || undefined },
      })
      remember(data.data)
      return { options: data.data.map(serviceItemToOption), hasMore: hasMore(data) }
    },
    loadSelected: async (id: string): Promise<SelectOption | null> => {
      const { data } = await api.get<Paginated<ServiceItem>>('/service-items', { params: { ids: [id], perPage: 1 } })
      remember(data.data)
      return data.data[0] ? serviceItemToOption(data.data[0]) : null
    },
  }
}
