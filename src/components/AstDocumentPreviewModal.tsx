/**
 * ============================================================================
 * @file AstDocumentPreviewModal.tsx
 * @description Modal pratinjau dokumen cetak resmi PT. AWAK SAMUDERA TRANSPORTASI
 *              (PROFORMA INVOICE / FINAL INVOICE) dengan tombol Print A4, Unduh
 *              PDF resmi, dan Ekspor CSV baris tagihan.
 *
 * ALUR KERJA (PRINT-READY DOCUMENT PREVIEW):
 * 1. Menghitung `subtotal`, `grandTotal` (dikurangi `advanceDeduction`),
 *    `balanceDue` (dikurangi `paidAmount`), dan kalimat terbilang otomatis
 *    (`amountToWords`) untuk USD, SGD, dan IDR.
 * 2. Merender kertas dokumen putih bersih (`ast-print-sheet`) sesuai tata letak
 *    resmi AST: logo `/images/ast-logo.png`, kop perusahaan, blok `To :` & `Attn :`,
 *    judul `PROFORMA INVOICE` / `INVOICE`, tanggal ordinal, `Subject`, tabel 4 kolom
 *    (`No | Date | Description | Amount`), blok bank OCBC NISP, 5 poin informasi
 *    tambahan, serta tanda tangan `PT. Awak Samudera Transportasi`.
 * 3. Tombol Print menandai `document.body` dengan `printing-ast-document` lalu
 *    memanggil `window.print()`, sementara Ekspor CSV menghasilkan file CSV aman
 *    terproteksi formula injection.
 * ============================================================================
 */

import { useMemo } from 'react'
import { Download, FileSpreadsheet, Printer } from 'lucide-react'
import { saveBlob } from '@/lib/download'
import type { BankAccount, CompanyProfile } from '@/types'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

// ============================================================================
// 1. DEFINISI TIPE DATA & KONSTANTA DOKUMEN AST (TYPES & CONSTANTS)
// ============================================================================

export interface AstPreviewLine {
  no?: string
  date?: string
  description: string
  formula?: string
  amount?: number | null
  isSubRow?: boolean
  isHandlingFee?: boolean
}

export interface AstDocumentPreviewModalProps {
  open: boolean
  onClose: () => void
  mode: 'proforma' | 'final'
  invoiceNumber?: string | null
  date?: string
  subject: string
  currency: 'USD' | 'IDR' | 'SGD'
  company: CompanyProfile | null
  billTo: {
    name?: string | null
    address?: string | null
    phone?: string | null
    fax?: string | null
    email?: string | null
    attn?: string | null
  }
  lines: AstPreviewLine[]
  advanceDeduction?: number
  paidAmount?: number
  bankAccount?: BankAccount | null
  onDownloadPdf?: () => void
}

const CURRENCY_LABELS: Record<'USD' | 'IDR' | 'SGD', string> = {
  USD: 'USD ( United States Dollar )',
  SGD: 'SGD ( Singapore Dollar )',
  IDR: 'IDR ( Indonesia Rupiah )',
}

const CURRENCY_WORDS: Record<
  'USD' | 'IDR' | 'SGD',
  { major: string; minorSingular: string; minorPlural: string; alwaysOnly: boolean }
> = {
  USD: { major: 'dollar', minorSingular: 'cent', minorPlural: 'cents', alwaysOnly: true },
  SGD: { major: 'Singapore dollar', minorSingular: 'cent', minorPlural: 'cents', alwaysOnly: true },
  IDR: { major: 'rupiah', minorSingular: 'sen', minorPlural: 'sen', alwaysOnly: false },
}

const ADDITIONAL_INFO = [
  'If vessel delay to depart from the date of port dues that we charges on above proforma invoice/invoice, there will be additional cost for port dues which will be counted until vessel departure',
  'Assist tug cost on above invoice is estimation only. The price may changes and amount would be charges to the Owner based on paid receipt we get from BP Batam.',
  'Other cost (if any) will be send on the final/separate invoice',
  'Port clearance valid for 24 hours only since the date of issued',
  'For re-apply port clearance (if vessel cancel to depart and previous port clearance has been expired) will rise the cost of outward clearance',
]

// ============================================================================
// 2. HELPER FORMAT TANGGAL ORDINAL, NOMINAL & TERBILANG (FORMATTERS)
// ============================================================================

const ONES = [
  'zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen',
]
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']
const SCALES = ['', 'thousand', 'million', 'billion', 'trillion']

function belowThousandToWords(n: number): string {
  if (n < 20) return ONES[n]
  if (n < 100) {
    const ten = TENS[Math.floor(n / 10)]
    const rem = n % 10
    return rem === 0 ? ten : `${ten} ${ONES[rem]}`
  }
  const hundred = `${ONES[Math.floor(n / 100)]} hundred`
  const rem = n % 100
  return rem === 0 ? hundred : `${hundred} ${belowThousandToWords(rem)}`
}

function integerToWords(digits: string): string {
  const trimmed = digits.replace(/^0+/, '')
  if (!trimmed) return 'zero'
  const groups: string[] = []
  for (let i = trimmed.length; i > 0; i -= 3) {
    groups.push(trimmed.slice(Math.max(0, i - 3), i))
  }
  const words: string[] = []
  groups.forEach((group, idx) => {
    const val = Number.parseInt(group, 10)
    if (val === 0) return
    const word = belowThousandToWords(val)
    const scale = SCALES[idx] ?? ''
    words.push(scale ? `${word} ${scale}` : word)
  })
  return words.reverse().join(' ')
}

/** Mengubah nominal menjadi kalimat terbilang resmi AST (`USD : ... only`). */
function amountToWords(amount: number, currency: 'USD' | 'IDR' | 'SGD'): string {
  const negative = amount < 0
  const fixed = Math.abs(amount).toFixed(2)
  const [wholeStr, centsStr] = fixed.split('.')
  const cents = Number.parseInt(centsStr, 10)
  const wholeWords = integerToWords(wholeStr)
  const unit = CURRENCY_WORDS[currency]

  const parts: string[] = []
  if (negative && (wholeStr !== '0' || cents > 0)) parts.push('minus')
  parts.push(wholeWords, unit.major)
  if (cents > 0) {
    parts.push('and', belowThousandToWords(cents), cents === 1 ? unit.minorSingular : unit.minorPlural, 'only')
  } else if (unit.alwaysOnly) {
    parts.push('only')
  }

  const sentence = parts.join(' ')
  return `${currency} : ${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}`
}

/** Memformat tanggal ISO/umum menjadi format ordinal AST (mis. `14th Aug 2026`). */
function formatOrdinalDate(raw?: string): string {
  const parsed = raw ? new Date(raw) : new Date()
  if (Number.isNaN(parsed.getTime())) return raw || ''
  const day = parsed.getDate()
  const mod100 = day % 100
  const suffix =
    mod100 >= 11 && mod100 <= 13
      ? 'th'
      : day % 10 === 1
        ? 'st'
        : day % 10 === 2
          ? 'nd'
          : day % 10 === 3
            ? 'rd'
            : 'th'
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  return `${day}${suffix} ${months[parsed.getMonth()]} ${parsed.getFullYear()}`
}

function formatLineAmount(amount: number): string {
  return amount.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text
  return `"${safe.replace(/"/g, '""')}"`
}

// ============================================================================
// 3. KOMPONEN UTAMA (MAIN COMPONENT)
// ============================================================================

/**
 * Modal pratinjau dokumen cetak resmi PT. Awak Samudera Transportasi.
 */
export default function AstDocumentPreviewModal({
  open,
  onClose,
  mode,
  invoiceNumber,
  date,
  subject,
  currency,
  company,
  billTo,
  lines,
  advanceDeduction = 0,
  paidAmount = 0,
  bankAccount,
  onDownloadPdf,
}: AstDocumentPreviewModalProps) {
  // --- A. Kalkulasi Subtotal, Potongan, Grand Total & Bank Fallback ---
  const subtotal = useMemo(
    () => lines.reduce((sum, line) => sum + (typeof line.amount === 'number' ? line.amount : 0), 0),
    [lines],
  )
  const safeAdvance = Math.max(0, advanceDeduction)
  const grandTotal = Math.max(0, subtotal - safeAdvance)
  const safePaid = Math.max(0, paidAmount)
  const balanceDue = Math.max(0, grandTotal - safePaid)
  const showPartialPaid = safePaid > 0 && balanceDue > 0

  const resolvedCompany = {
    name: company?.name || 'PT. AWAK SAMUDERA TRANSPORTASI',
    tagline: company?.tagline || 'Marine Transport, Vessel Charter, Dredging, Crew Agency',
    address:
      company?.address ||
      'Komplek Ruko Union Industrial Park Blok A No. 3\nBatu Ampar — Batam, Kepulauan Riau, Indonesia',
    phone: company?.phone || '+62 (778) 6007249/50',
    fax: company?.fax || '+62 (778) 6007226',
    email: company?.email || 'platforms@awak.co.id',
    website: company?.website || 'www.awak.co.id',
  }

  const resolvedBank = {
    beneficiary: bankAccount?.account_name || 'PT. AWAK SAMUDERA TRANSPORTASI',
    bankName: bankAccount?.bank_name || 'PT. Bank OCBC NISP Tbk',
    location: bankAccount?.location || bankAccount?.branch || 'Indonesia',
    accountNo:
      bankAccount?.account_number || (currency === 'IDR' ? '090.800.01915.1' : '090.800.01917.7'),
    swift: bankAccount?.swift_code || 'NISPIDJAXXX',
  }

  const isProforma = mode === 'proforma'
  const docTitle = isProforma ? 'PROFORMA INVOICE' : 'INVOICE'
  const formattedDate = formatOrdinalDate(date)

  // --- B. Handlers Print & Ekspor CSV ---
  const handlePrint = () => {
    document.body.classList.add('printing-ast-document')
    window.print()
    window.setTimeout(() => {
      document.body.classList.remove('printing-ast-document')
    }, 300)
  }

  const handleExportCsv = () => {
    const header = ['No', 'Date', 'Description', 'Formula', `Amount (${currency})`]
    const rows = lines.map((line, index) => [
      line.no ?? String(index + 1),
      line.date ?? '',
      line.description,
      line.formula ?? '',
      typeof line.amount === 'number' ? line.amount.toFixed(2) : '',
    ])
    if (safeAdvance > 0) {
      rows.push(['', '', 'SUBTOTAL', '', subtotal.toFixed(2)])
      rows.push(['', '', 'Less: Advance / Proforma', '', (-safeAdvance).toFixed(2)])
    }
    rows.push(['', '', 'GRAND TOTAL', '', grandTotal.toFixed(2)])
    const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n')
    const baseName = (invoiceNumber || subject || 'ast-document')
      .replace(/[^a-z0-9-_]+/gi, '-')
      .replace(/^-|-$/g, '')
    saveBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), `${baseName}.csv`)
  }

  // --- C. Render Modal Pratinjau ---
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="ast-preview-dialog flex max-h-[94svh] flex-col overflow-hidden rounded-2xl p-0 sm:max-w-4xl">
        <DialogHeader className="no-print border-b border-border bg-muted/30 px-6 py-4 pr-12">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <DialogTitle className="text-base font-bold">
                {docTitle} {invoiceNumber && !isProforma ? `— ${invoiceNumber}` : ''}
              </DialogTitle>
              <DialogDescription className="text-xs">
                Official PT. Awak Samudera Transportasi print-ready preview
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 gap-1.5 rounded-full text-xs"
                onClick={handleExportCsv}
              >
                <FileSpreadsheet className="size-3.5" />
                Export CSV
              </Button>
              {onDownloadPdf && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 rounded-full text-xs"
                  onClick={onDownloadPdf}
                >
                  <Download className="size-3.5" />
                  Download Official PDF
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                className="h-8 gap-1.5 rounded-full text-xs"
                onClick={handlePrint}
              >
                <Printer className="size-3.5" />
                Print
              </Button>
            </div>
          </div>
        </DialogHeader>

        {/* Kertas Dokumen Resmi PT. AST (selalu putih agar akurat dengan hasil cetak A4) */}
        <div className="flex-1 overflow-y-auto bg-muted/40 p-4 sm:p-6">
          <div className="ast-print-sheet mx-auto max-w-[794px] rounded-xl border border-border bg-white p-6 text-[12px] leading-snug text-zinc-900 shadow-sm sm:p-8">
            {/* Kop Surat AST */}
            <div className="flex flex-col gap-3 border-b-4 border-double border-zinc-700 pb-3 sm:flex-row sm:items-center">
              <div className="shrink-0 sm:w-44">
                <img
                  src="/images/ast-logo.png"
                  alt="PT. AST Logo"
                  className="h-auto w-40 object-contain"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <h2 className="text-base font-bold tracking-wide text-[#c02026]">
                  {resolvedCompany.name}
                </h2>
                {resolvedCompany.tagline && (
                  <p className="text-xs font-bold text-zinc-900">{resolvedCompany.tagline}</p>
                )}
                {resolvedCompany.address && (
                  <p className="whitespace-pre-line text-[11px] text-zinc-700">
                    {resolvedCompany.address}
                  </p>
                )}
                <p className="text-[11px] text-zinc-700">
                  {resolvedCompany.phone ? `T. ${resolvedCompany.phone}` : ''}
                  {resolvedCompany.phone && resolvedCompany.fax ? '   ' : ''}
                  {resolvedCompany.fax ? `F. ${resolvedCompany.fax}` : ''}
                </p>
                <p className="text-[11px] text-zinc-700">
                  {resolvedCompany.email ? `Email : ${resolvedCompany.email}` : ''}
                  {resolvedCompany.email && resolvedCompany.website ? '   ' : ''}
                  {resolvedCompany.website ? `Website : ${resolvedCompany.website}` : ''}
                </p>
              </div>
            </div>

            {/* Blok Penerima (To & Attn) */}
            <div className="mt-4 space-y-1 text-xs">
              <div className="flex gap-2">
                <span className="w-12 shrink-0 font-bold">To :</span>
                <div className="min-w-0">
                  <p className="font-bold">{billTo.name || '—'}</p>
                  {billTo.address && (
                    <p className="whitespace-pre-line italic text-zinc-700">{billTo.address}</p>
                  )}
                  {(billTo.phone || billTo.fax || billTo.email) && (
                    <p className="italic text-zinc-700">
                      {[
                        billTo.phone ? `T. ${billTo.phone}` : null,
                        billTo.fax ? `F. ${billTo.fax}` : null,
                        billTo.email ? `E. ${billTo.email}` : null,
                      ]
                        .filter(Boolean)
                        .join(' | ')}
                    </p>
                  )}
                </div>
              </div>
              {billTo.attn && (
                <div className="flex gap-2">
                  <span className="w-12 shrink-0 font-bold">Attn :</span>
                  <span className="font-bold">{billTo.attn}</span>
                </div>
              )}
            </div>

            {/* Judul Dokumen */}
            <div className="my-4 text-center">
              <h3 className="text-base font-bold tracking-wider underline">{docTitle}</h3>
            </div>

            {/* Metadata Kanan (Invoice No / Date / Subject) */}
            <div className="mb-4 flex justify-end">
              <table className="w-full max-w-sm text-xs">
                <tbody>
                  {!isProforma && (
                    <tr>
                      <td className="w-24 py-0.5">Invoice No.</td>
                      <td className="py-0.5 font-bold">
                        : {invoiceNumber || 'DRAFT (Unnumbered)'}
                      </td>
                    </tr>
                  )}
                  <tr>
                    <td className="w-24 py-0.5">Date</td>
                    <td className="py-0.5">: {formattedDate}</td>
                  </tr>
                  <tr>
                    <td className="w-24 py-0.5 align-top">Subject</td>
                    <td className="py-0.5 font-bold">: {subject || '—'}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {/* Tabel 4 Kolom (No | Date | Description | Amount) */}
            <table className="w-full border-collapse border border-zinc-900 text-xs">
              <thead>
                <tr className="border-b border-zinc-900 bg-zinc-50">
                  <th rowSpan={2} className="w-10 border-r border-zinc-900 px-2 py-1.5 text-center font-bold">
                    No
                  </th>
                  <th rowSpan={2} className="w-24 border-r border-zinc-900 px-2 py-1.5 text-center font-bold">
                    Date
                  </th>
                  <th rowSpan={2} className="border-r border-zinc-900 px-2 py-1.5 text-center font-bold">
                    Description
                  </th>
                  <th className="w-36 border-b border-zinc-900 px-2 py-1 text-center font-bold">
                    Amount
                  </th>
                </tr>
                <tr className="border-b border-zinc-900 bg-zinc-50">
                  <th className="px-2 py-0.5 text-center font-bold">( {currency} )</th>
                </tr>
              </thead>
              <tbody>
                {lines.map((line, index) => (
                  <tr key={`${line.description}-${index}`} className="align-top">
                    <td className="border-r border-zinc-900 px-2 py-1.5 text-center">
                      {line.no ?? (line.isSubRow || line.isHandlingFee ? '' : index + 1)}
                    </td>
                    <td className="border-r border-zinc-900 px-2 py-1.5 text-center whitespace-nowrap">
                      {line.date ?? ''}
                    </td>
                    <td className="border-r border-zinc-900 px-2 py-1.5">
                      <div
                        className={
                          line.isSubRow || line.isHandlingFee ? 'pl-5 whitespace-pre-line' : 'whitespace-pre-line'
                        }
                      >
                        {line.description}
                      </div>
                      {line.formula && (
                        <div
                          className={`mt-0.5 text-[10.5px] italic text-zinc-600 ${
                            line.isSubRow || line.isHandlingFee ? 'pl-5' : ''
                          }`}
                        >
                          {line.formula}
                        </div>
                      )}
                    </td>
                    <td className="px-2 py-1.5">
                      {typeof line.amount === 'number' && (
                        <div className="flex justify-between gap-2 font-mono">
                          <span>{currency}</span>
                          <span>{formatLineAmount(line.amount)}</span>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}

                {safeAdvance > 0 && (
                  <>
                    <tr className="border-t border-zinc-900 font-bold">
                      <td colSpan={3} className="border-r border-zinc-900 px-2 py-1.5 text-center">
                        SUBTOTAL
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex justify-between gap-2 font-mono">
                          <span>{currency}</span>
                          <span>{formatLineAmount(subtotal)}</span>
                        </div>
                      </td>
                    </tr>
                    <tr className="italic">
                      <td colSpan={3} className="border-r border-zinc-900 px-2 py-1 text-center">
                        Less: Advance / Proforma
                      </td>
                      <td className="px-2 py-1">
                        <div className="flex justify-between gap-2 font-mono">
                          <span>{currency}</span>
                          <span>-{formatLineAmount(safeAdvance)}</span>
                        </div>
                      </td>
                    </tr>
                  </>
                )}

                <tr className="border-t border-b border-zinc-900 font-bold">
                  <td colSpan={3} className="border-r border-zinc-900 px-2 py-1.5 text-center">
                    GRAND TOTAL
                  </td>
                  <td className="px-2 py-1.5">
                    <div className="flex justify-between gap-2 font-mono">
                      <span>{currency}</span>
                      <span>{formatLineAmount(grandTotal)}</span>
                    </div>
                  </td>
                </tr>

                {showPartialPaid && (
                  <>
                    <tr className="italic">
                      <td colSpan={3} className="border-r border-zinc-900 px-2 py-1 text-center">
                        Paid
                      </td>
                      <td className="px-2 py-1">
                        <div className="flex justify-between gap-2 font-mono">
                          <span>{currency}</span>
                          <span>-{formatLineAmount(safePaid)}</span>
                        </div>
                      </td>
                    </tr>
                    <tr className="border-t border-b border-zinc-900 font-bold">
                      <td colSpan={3} className="border-r border-zinc-900 px-2 py-1.5 text-center">
                        BALANCE DUE
                      </td>
                      <td className="px-2 py-1.5">
                        <div className="flex justify-between gap-2 font-mono">
                          <span>{currency}</span>
                          <span>{formatLineAmount(balanceDue)}</span>
                        </div>
                      </td>
                    </tr>
                  </>
                )}
              </tbody>
            </table>

            {/* Terbilang */}
            <p className="my-3 text-xs italic">{amountToWords(grandTotal, currency)}</p>

            {/* Blok Bank OCBC NISP */}
            <div className="mt-4 space-y-1.5 text-xs">
              <p className="font-bold">Note :</p>
              <p className="pl-6 font-bold italic underline">
                Please kindly to remit the above payment to the following bank accounts :
              </p>
              <table className="w-full text-xs">
                <tbody>
                  {[
                    ['Beneficiary', resolvedBank.beneficiary],
                    ['Bank', resolvedBank.bankName],
                    ['Location', resolvedBank.location],
                    ['Account No.', resolvedBank.accountNo],
                    ['Currency', CURRENCY_LABELS[currency]],
                    ['Bank Swift Code', resolvedBank.swift],
                  ].map(([label, val]) => (
                    <tr key={label}>
                      <td className="w-36 py-0.5">{label}</td>
                      <td className="py-0.5">: {val}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* 5 Poin Additional Information */}
            <div className="mt-4 space-y-1 text-[11px]">
              <p className="font-bold">Additional Information :</p>
              <ol className="space-y-0.5 italic text-zinc-800">
                {ADDITIONAL_INFO.map((item, idx) => (
                  <li key={idx} className="flex gap-2">
                    <span className="w-4 shrink-0">{idx + 1}</span>
                    <span>{item}</span>
                  </li>
                ))}
              </ol>
            </div>

            {/* Tanda Tangan */}
            <div className="mt-5 text-xs">
              <p>Best Regards,</p>
              <p className="mt-1 font-bold">PT. Awak Samudera Transportasi</p>
            </div>
          </div>
        </div>

        <DialogFooter className="no-print border-t border-border bg-muted/20 px-6 py-3">
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
