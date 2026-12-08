/**
 * ============================================================================
 * @file download.ts
 * @description Utilitas pengunduhan berkas terautentikasi (PDF, CSV) dan
 *              pembuatan CSV kredensial sementara yang aman terhadap formula injection.
 *
 * ALUR KERJA (DOWNLOAD & CSV EXPORT FLOW):
 * 1. `downloadFile` mengambil Blob via instance `api` (membawa Bearer token)
 *    lalu meneruskannya ke `saveBlob` untuk memicu unduhan browser.
 * 2. `saveCredentialsCsv` menyanitasi sel agar awalan `= + - @` tidak dieksekusi
 *    sebagai formula spreadsheet dan menyertakan UTF-8 BOM untuk Excel.
 * ============================================================================
 */

import { api } from '@/api/client'

// ============================================================================
// 1. PENGUNDUHAN BLOB & BERKAS API (BLOB & API FILE DOWNLOADS)
// ============================================================================

/** Hands a Blob to the browser as a file download. */
export function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

/** GETs an authenticated file (the API needs the bearer token, so a plain link cannot be used) and saves it. */
export async function downloadFile(path: string, filename: string, params?: Record<string, unknown>): Promise<void> {
  const res = await api.get<Blob>(path, { params, responseType: 'blob' })
  saveBlob(res.data, filename)
}

// ============================================================================
// 2. EKSPOR CSV KREDENSIAL (SAFE CSV EXPORT)
// ============================================================================

/** One CSV cell, quoted, with the spreadsheet-formula guard (a leading = + - @ becomes text). */
function cell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

/** The temporary passwords of a batch reset or an import, for the administrator to hand out. Shown once; never stored. */
export function saveCredentialsCsv(
  rows: { name: string | null; email: string | null; temporaryPassword: string }[],
  filename: string,
): void {
  const lines = [['Name', 'Email', 'Temporary password'], ...rows.map((r) => [r.name, r.email, r.temporaryPassword])]
  saveBlob(new Blob(['\uFEFF' + lines.map((l) => l.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), filename)
}
