import axios from 'axios'

/**
 * Extracts a user-facing error message from an API error response.
 * Handles RFC 9457 Problem Details (detail > title) and legacy { message } format.
 */
/** Field name → first validation message, keyed the way the SPA forms name their fields (camelCase). */
export type FieldErrors = Record<string, string>

const camelCase = (key: string) => key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase())

/**
 * The per-field messages of a Laravel 422 (`{ message, errors: { field: [..] } }`), so a form can show them under
 * the offending input instead of only in a toast. Server keys are snake_case (`contact_email`); forms use camelCase.
 * Anything that is not a 422 with an `errors` bag yields {}.
 */
export function getFieldErrors(error: unknown): FieldErrors {
  if (!axios.isAxiosError(error) || error.response?.status !== 422) return {}
  const bag = error.response.data?.errors
  if (!bag || typeof bag !== 'object') return {}
  return Object.fromEntries(
    Object.entries(bag as Record<string, string[] | string>).map(([key, value]) => [camelCase(key), Array.isArray(value) ? value[0] : String(value)]),
  )
}

export function getErrorMessage(error: unknown, fallback = 'Terjadi kesalahan'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data
    if (!data) return fallback
    // RFC 9457: prefer `detail`, then `title`; legacy: `message`
    return (data.detail ?? data.title ?? data.message) || fallback
  }
  return fallback
}
