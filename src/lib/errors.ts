import axios from 'axios'

/**
 * Extracts a user-facing error message from an API error response.
 * Handles RFC 9457 Problem Details (detail > title) and legacy { message } format.
 */
export function getErrorMessage(error: unknown, fallback = 'Terjadi kesalahan'): string {
  if (axios.isAxiosError(error)) {
    const data = error.response?.data
    if (!data) return fallback
    // RFC 9457: prefer `detail`, then `title`; legacy: `message`
    return (data.detail ?? data.title ?? data.message) || fallback
  }
  return fallback
}
