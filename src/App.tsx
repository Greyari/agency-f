/**
 * ============================================================================
 * @file App.tsx
 * @description Konfigurasi router utama aplikasi, proteksi rute berbasis token
 *              dan kapabilitas (`ProtectedRoute`), serta QueryClientProvider.
 *
 * ALUR KERJA (ROUTING & ACCESS CONTROL FLOW):
 * 1. Menginisialisasi `QueryClient` TanStack Query dan mesin lokalisasi `@/i18n`.
 * 2. Memvalidasi status login dan kapabilitas pengguna di `ProtectedRoute`
 *    sebelum merender `<AppLayout />` atau halaman spesifik.
 * 3. Mendaftarkan rute penuh untuk Panduan Aplikasi (`/guide`), form Job Order
 *    & Item Job Sheet (`/job-orders/new`, `/job-orders/:id/edit`,
 *    `/job-orders/:id/items/new`, `/job-orders/:id/items/:itemId/edit`),
 *    form Invoice (`/invoices/new`, `/invoices/:id/edit`), serta halaman Harga
 *    Katalog (`/reference/catalog/:itemId/prices`).
 * ============================================================================
 */

import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from '@/components/ui/sonner'
import { can, useAuthStore } from '@/store/auth'
import '@/i18n'

import AppLayout from '@/layouts/AppLayout'
import LoginPage from '@/pages/auth/LoginPage'
import DashboardPage from '@/pages/dashboard/DashboardPage'
import ExecutiveDashboardPage from '@/pages/dashboard/ExecutiveDashboardPage'
import AppGuidePage from '@/pages/guide/AppGuidePage'
import JobOrdersPage from '@/pages/job-orders/JobOrdersPage'
import JobOrderDetailPage from '@/pages/job-orders/JobOrderDetailPage'
import JobOrderFormPage from '@/pages/job-orders/JobOrderFormPage'
import JobSheetItemFormPage from '@/pages/job-orders/JobSheetItemFormPage'
import InvoicesPage from '@/pages/invoices/InvoicesPage'
import InvoiceDetailPage from '@/pages/invoices/InvoiceDetailPage'
import InvoiceFormPage from '@/pages/invoices/InvoiceFormPage'
import ClientsPage from '@/pages/clients/ClientsPage'
import ReferencePage from '@/pages/reference/ReferencePage'
import CatalogPage from '@/pages/reference/CatalogPage'
import CatalogPricesPage from '@/pages/reference/CatalogPricesPage'
import RevenuePage from '@/pages/reports/RevenuePage'
import UsersPage from '@/pages/users/UsersPage'
import AccountPage from '@/pages/account/AccountPage'
import RolesPage from '@/pages/roles/RolesPage'
import AuditPage from '@/pages/audit/AuditPage'
import BillingSettingsPage from '@/pages/settings/BillingSettingsPage'
import ForbiddenPage from '@/pages/errors/ForbiddenPage'
import NotFoundPage from '@/pages/errors/NotFoundPage'

// ============================================================================
// 1. KONFIGURASI QUERY CLIENT & GUARD RUTE (QUERY CLIENT & ROUTE GUARDS)
// ============================================================================

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 1000 * 60, retry: 1 } },
})

/**
 * Signed-in only. With `permission`, the account must also hold that capability (it comes from the API, so a regrant
 * on the Roles screen applies here too); otherwise the page says 403 instead of silently redirecting.
 */
function ProtectedRoute({ children, permission }: { children: ReactNode; permission?: string }) {
  const { user, accessToken } = useAuthStore()
  if (!accessToken || !user) return <Navigate to="/login" replace />
  if (permission && !can(user, permission)) return <ForbiddenPage />
  return <>{children}</>
}

/** /board was the job order board before B3: bookmarks and old links keep working, ?status= included. */
function LegacyBoardRedirect() {
  const { search } = useLocation()
  return <Navigate to={`/job-orders${search}`} replace />
}

// ============================================================================
// 2. KOMPONEN AKAR APLIKASI (MAIN APPLICATION ROUTER)
// ============================================================================

export default function App() {
  const { accessToken } = useAuthStore()

  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={accessToken ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
          <Route path="/" element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="dashboard/executive" element={<ProtectedRoute permission="reports.view"><ExecutiveDashboardPage /></ProtectedRoute>} />
            <Route path="guide" element={<AppGuidePage />} />

            {/* Job Orders & Job Sheet */}
            <Route path="job-orders" element={<JobOrdersPage />} />
            <Route path="job-orders/new" element={<ProtectedRoute permission="joborders.manage"><JobOrderFormPage /></ProtectedRoute>} />
            <Route path="job-orders/:id" element={<JobOrderDetailPage />} />
            <Route path="job-orders/:id/edit" element={<ProtectedRoute permission="joborders.manage"><JobOrderFormPage /></ProtectedRoute>} />
            <Route path="job-orders/:id/items/new" element={<ProtectedRoute permission="jobitems.create"><JobSheetItemFormPage /></ProtectedRoute>} />
            <Route path="job-orders/:id/items/:itemId/edit" element={<JobSheetItemFormPage />} />
            <Route path="board" element={<LegacyBoardRedirect />} />

            {/* Invoices */}
            <Route path="invoices" element={<InvoicesPage />} />
            <Route path="invoices/new" element={<ProtectedRoute permission="invoices.manage"><InvoiceFormPage /></ProtectedRoute>} />
            <Route path="invoices/:id" element={<InvoiceDetailPage />} />
            <Route path="invoices/:id/edit" element={<ProtectedRoute permission="invoices.manage"><InvoiceFormPage /></ProtectedRoute>} />

            {/* Clients & Reference Data */}
            <Route path="clients" element={<ClientsPage />} />
            <Route path="reference/service-items" element={<CatalogPage />} />
            <Route path="reference/catalog/:itemId/prices" element={<CatalogPricesPage />} />
            <Route path="reference/:table" element={<ReferencePage />} />

            {/* Reports, Account & Administration */}
            <Route path="reports/revenue" element={<ProtectedRoute permission="reports.view"><RevenuePage /></ProtectedRoute>} />
            <Route path="account" element={<AccountPage />} />
            <Route path="admin/users" element={<ProtectedRoute permission="users.manage"><UsersPage /></ProtectedRoute>} />
            <Route path="admin/roles" element={<ProtectedRoute permission="roles.manage"><RolesPage /></ProtectedRoute>} />
            <Route path="admin/audit" element={<ProtectedRoute permission="audit.view"><AuditPage /></ProtectedRoute>} />
            <Route path="settings/billing" element={<ProtectedRoute permission="settings.billing"><BillingSettingsPage /></ProtectedRoute>} />
            <Route path="403" element={<ForbiddenPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </BrowserRouter>
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  )
}
