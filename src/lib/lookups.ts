import { api } from '@/api/client'
import { formatDate } from '@/lib/format'
import type { Client, InvoiceLineCategory, Paginated, PortCall } from '@/types'
import type { OptionsPage, SelectOption } from '@/components/ui/searchable-select'

/**
 * Option sources for <SearchableSelect>. Each pairs a cache key with the server call that searches/pages
 * the table, plus a by-id call so an edited record's saved value can be labelled when it is not on page 1.
 */

const PAGE_SIZE = 20

export const clientToOption = (c: Client): SelectOption => ({
  value: c.id,
  label: c.name,
  description: c.legal_name && c.legal_name !== c.name ? c.legal_name : undefined,
})

export const portCallToOption = (c: PortCall): SelectOption => ({
  value: c.id,
  label: `${c.vessel_name} · ${formatDate(c.eta)}`,
  description: c.owner_name ?? undefined,
})

const hasMore = (page: Paginated<unknown>) => page.current_page < page.last_page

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

/** Port calls an invoice can be raised against: on the water (ongoing) or already gone (departed). */
export function invoicablePortCallLookup() {
  return {
    queryKey: ['lookup', 'port-calls', 'invoicable'] as const,
    loadOptions: async ({ search, page }: { search: string; page: number }): Promise<OptionsPage> => {
      const { data } = await api.get<Paginated<PortCall>>('/port-calls', {
        params: { status: 'ongoing,departed', compact: 1, perPage: PAGE_SIZE, page, search: search || undefined },
      })
      return { options: data.data.map(portCallToOption), hasMore: hasMore(data) }
    },
    loadSelected: async (id: string): Promise<SelectOption | null> => {
      const { data } = await api.get<Paginated<PortCall>>('/port-calls', { params: { ids: [id], compact: 1, perPage: 1 } })
      return data.data[0] ? portCallToOption(data.data[0]) : null
    },
  }
}

export const categoryToOption = (c: InvoiceLineCategory): SelectOption => ({ value: c.id, label: c.name })
