"use client"

import * as React from "react"
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query"
import { Check, ChevronsUpDown, Loader2, X } from "lucide-react"
import { useTranslation } from "react-i18next"

import { cn } from "@/lib/utils"
import { useDebouncedValue } from "@/hooks/use-debounced-value"
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"

/**
 * The project's one dropdown with a search box. Use it instead of <Select> whenever a list can pass ~10
 * entries or comes from a table that grows (clients, job orders, categories).
 *
 *   <SearchableSelect options={categories.map(...)} value=… onChange=… />          // list already in memory
 *   <SearchableSelect queryKey={…} loadOptions={…} loadSelected={…} value=… … />    // searched + paged on the server
 *
 * Built on Popover + cmdk (role=combobox / listbox / option, arrow keys, Home/End, Enter, Esc). It works inside
 * a modal Dialog: the list is portalled, and the Dialog's nested-layer guard keeps a click here from also
 * dismissing the modal. Single selection only — nothing in the app needs multi-select yet.
 */

export interface SelectOption {
  value: string
  label: string
  /** Second line under the label; also searched in the in-memory mode. */
  description?: string
  /** Extra text matched by the in-memory search but never shown. */
  keywords?: string
  disabled?: boolean
}

export interface OptionsPage {
  options: SelectOption[]
  hasMore: boolean
}

interface CommonProps {
  value: string | null | undefined
  onChange: (value: string | null, option: SelectOption | null) => void
  placeholder?: string
  searchPlaceholder?: string
  disabled?: boolean
  /** Shows an × that resets the value to null. */
  clearable?: boolean
  className?: string
  id?: string
  "aria-label"?: string
  "aria-invalid"?: boolean
}

interface InMemoryProps extends CommonProps {
  options: SelectOption[]
  /** The options are still being fetched by the caller. */
  isLoading?: boolean
  isError?: boolean
  onRetry?: () => void
  /** Rows rendered at once; past this the user is asked to narrow the search. */
  maxVisible?: number
}

interface ServerProps extends CommonProps {
  /** Cache key prefix; include everything `loadOptions` closes over (filters), never the search text. */
  queryKey: readonly unknown[]
  loadOptions: (params: { search: string; page: number }) => Promise<OptionsPage>
  /** Resolves the label of `value` when it is not on a loaded page (an edited record's saved choice). */
  loadSelected?: (value: string) => Promise<SelectOption | null>
}

export type SearchableSelectProps = InMemoryProps | ServerProps

interface Source {
  options: SelectOption[]
  /** First load, nothing to show yet. */
  isLoading: boolean
  isError: boolean
  retry: () => void
  hasMore: boolean
  isFetchingMore: boolean
  loadMore: () => void
  /** In-memory mode, list capped: how many rows are shown. */
  truncatedAt: number | null
  /** undefined = still resolving, null = unknown value. */
  selected: SelectOption | null | undefined
  remember: (option: SelectOption) => void
}

const noop = () => {}

function useOpenState() {
  const [open, setOpen] = React.useState(false)
  const [search, setSearch] = React.useState("")
  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (!next) setSearch("")
  }
  return { open, onOpenChange, search, setSearch }
}

function matches(option: SelectOption, needle: string): boolean {
  return `${option.label} ${option.description ?? ""} ${option.keywords ?? ""}`.toLowerCase().includes(needle)
}

function useInMemorySource(props: InMemoryProps, search: string): Source {
  const { options, isLoading = false, isError = false, onRetry, maxVisible = 100, value } = props
  const needle = search.trim().toLowerCase()

  const filtered = React.useMemo(
    () => (needle ? options.filter((o) => matches(o, needle)) : options),
    [options, needle]
  )

  let selected: SelectOption | null | undefined = null
  if (value) selected = isLoading ? undefined : (options.find((o) => o.value === value) ?? null)

  return {
    options: filtered.slice(0, maxVisible),
    isLoading,
    isError,
    retry: onRetry ?? noop,
    hasMore: false,
    isFetchingMore: false,
    loadMore: noop,
    truncatedAt: filtered.length > maxVisible ? maxVisible : null,
    selected,
    remember: noop,
  }
}

function useServerSource(props: ServerProps, search: string, open: boolean): Source {
  const { queryKey, loadOptions, loadSelected, value } = props
  const queryClient = useQueryClient()
  const debounced = useDebouncedValue(search, 250)
  const selectedKey = (v: string) => [...queryKey, "selected", v] as const

  const list = useInfiniteQuery({
    queryKey: [...queryKey, "list", debounced],
    queryFn: async ({ pageParam }) => ({ ...(await loadOptions({ search: debounced, page: pageParam })), page: pageParam }),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.hasMore ? last.page + 1 : undefined),
    enabled: open,
    staleTime: 30_000,
    // Typing swaps the key; keep showing the previous results instead of flashing an empty list.
    placeholderData: keepPreviousData,
  })

  const options = React.useMemo(() => list.data?.pages.flatMap((p) => p.options) ?? [], [list.data])
  const loaded = value ? options.find((o) => o.value === value) : undefined

  const resolved = useQuery({
    queryKey: selectedKey(value ?? ""),
    queryFn: () => loadSelected!(value!),
    enabled: !!value && !loaded && !!loadSelected,
    staleTime: Infinity,
  })

  let selected: SelectOption | null | undefined = null
  if (value) {
    if (loaded) selected = loaded
    else if (resolved.data) selected = resolved.data
    else selected = loadSelected && resolved.isPending ? undefined : null
  }

  return {
    options,
    isLoading: list.isPending && open,
    isError: list.isError,
    retry: () => void list.refetch(),
    hasMore: !!list.hasNextPage,
    isFetchingMore: list.isFetchingNextPage,
    loadMore: () => { if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage() },
    truncatedAt: null,
    selected,
    // So the trigger can show a label the moment it is picked, before any refetch.
    remember: (option) => queryClient.setQueryData(selectedKey(option.value), option),
  }
}

function Status({ children, role = "status" }: { children: React.ReactNode; role?: "status" | "alert" }) {
  return (
    <div role={role} className="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground">
      {children}
    </div>
  )
}

function SelectView({
  common, open, onOpenChange, search, setSearch, source,
}: {
  common: CommonProps
  open: boolean
  onOpenChange: (open: boolean) => void
  search: string
  setSearch: (search: string) => void
  source: Source
}) {
  const { t } = useTranslation()
  const { value, onChange, placeholder, searchPlaceholder, disabled, clearable, className, id } = common

  const label = !value ? null : source.selected === undefined ? t("select.loading") : (source.selected?.label ?? value)
  const showEmpty = !source.isLoading && !source.isError && source.options.length === 0

  const choose = (option: SelectOption) => {
    source.remember(option)
    onChange(option.value, option)
    onOpenChange(false)
  }

  return (
    <div className={cn("relative", className)}>
      <Popover open={open} onOpenChange={onOpenChange}>
        <PopoverTrigger asChild>
          <button
            type="button"
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-haspopup="listbox"
            aria-label={common["aria-label"]}
            aria-invalid={common["aria-invalid"]}
            disabled={disabled}
            className={cn(
              "flex h-10 w-full items-center justify-between gap-2 rounded-md border border-input bg-background px-3 py-2 text-left text-sm ring-offset-background focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive",
              clearable && value && "pr-14"
            )}
          >
            <span className={cn("truncate", !label && "text-muted-foreground")}>
              {label ?? placeholder ?? t("select.placeholder")}
            </span>
            <ChevronsUpDown className="size-4 shrink-0 opacity-50" aria-hidden />
          </button>
        </PopoverTrigger>

        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-60 p-0">
          <Command shouldFilter={false} loop>
            <CommandInput
              value={search}
              onValueChange={setSearch}
              placeholder={searchPlaceholder ?? t("select.searchPlaceholder")}
            />
            <CommandList
              onScroll={(e) => {
                const el = e.currentTarget
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 80) source.loadMore()
              }}
            >
              {source.isLoading && (
                <Status><Loader2 className="size-4 animate-spin" aria-hidden /> {t("select.loading")}</Status>
              )}
              {source.isError && (
                <Status role="alert">
                  {t("select.error")}
                  <button type="button" className="font-medium text-foreground underline" onClick={source.retry}>
                    {t("select.retry")}
                  </button>
                </Status>
              )}
              {showEmpty && <Status>{t("select.noResults")}</Status>}

              {source.options.map((option) => (
                <CommandItem
                  key={option.value}
                  value={option.value}
                  disabled={option.disabled}
                  onSelect={() => choose(option)}
                  className="items-start"
                >
                  <Check className={cn("mt-0.5 size-4", option.value === value ? "opacity-100" : "opacity-0")} aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{option.label}</span>
                    {option.description && (
                      <span className="block truncate text-xs text-muted-foreground">{option.description}</span>
                    )}
                  </span>
                </CommandItem>
              ))}

              {source.isFetchingMore && (
                <Status><Loader2 className="size-4 animate-spin" aria-hidden /> {t("select.loadingMore")}</Status>
              )}
              {source.truncatedAt !== null && (
                <p className="px-3 py-2 text-xs text-muted-foreground">{t("select.narrowDown", { count: source.truncatedAt })}</p>
              )}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      {clearable && value && !disabled && (
        <button
          type="button"
          aria-label={t("select.clear")}
          className="absolute top-1/2 right-8 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:text-foreground focus:ring-2 focus:ring-ring focus:outline-none"
          onClick={() => onChange(null, null)}
        >
          <X className="size-4" aria-hidden />
        </button>
      )}
    </div>
  )
}

function InMemorySelect(props: InMemoryProps) {
  const state = useOpenState()
  const source = useInMemorySource(props, state.search)
  return <SelectView common={props} open={state.open} onOpenChange={state.onOpenChange} search={state.search} setSearch={state.setSearch} source={source} />
}

function ServerSelect(props: ServerProps) {
  const state = useOpenState()
  const source = useServerSource(props, state.search, state.open)
  return <SelectView common={props} open={state.open} onOpenChange={state.onOpenChange} search={state.search} setSearch={state.setSearch} source={source} />
}

export function SearchableSelect(props: SearchableSelectProps) {
  return "loadOptions" in props ? <ServerSelect {...props} /> : <InMemorySelect {...props} />
}
