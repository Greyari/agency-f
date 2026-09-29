import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from '@/components/ui/sonner'
import { useAuthStore } from '@/store/auth'
import '@/i18n'

import AppLayout from '@/layouts/AppLayout'
import LoginPage from '@/pages/auth/LoginPage'
import DashboardPage from '@/pages/dashboard/DashboardPage'
import BoardPage from '@/pages/board/BoardPage'
import InvoicesPage from '@/pages/invoices/InvoicesPage'
import ClientsPage from '@/pages/clients/ClientsPage'
import ReferencePage from '@/pages/reference/ReferencePage'
import RevenuePage from '@/pages/reports/RevenuePage'
import UsersPage from '@/pages/users/UsersPage'

import ExecutiveDashboardPage from '@/pages/dashboard/ExecutiveDashboardPage'

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 1000 * 60, retry: 1 } },
})

import type { Role } from '@/types'

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: Role[] }) {
  const { user, accessToken } = useAuthStore()
  if (!accessToken || !user) return <Navigate to="/login" replace />
  if (roles && !roles.includes(user.role)) return <Navigate to="/dashboard" replace />
  return <>{children}</>
}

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
            <Route path="dashboard/executive" element={<ProtectedRoute roles={['Admin', 'Finance']}><ExecutiveDashboardPage /></ProtectedRoute>} />
            <Route path="board" element={<BoardPage />} />
            <Route path="invoices" element={<InvoicesPage />} />
            <Route path="clients" element={<ClientsPage />} />
            <Route path="reference/:table" element={<ReferencePage />} />
            <Route path="reports/revenue" element={<ProtectedRoute roles={['Admin', 'Finance']}><RevenuePage /></ProtectedRoute>} />
            <Route path="admin/users" element={<ProtectedRoute roles={['Admin']}><UsersPage /></ProtectedRoute>} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </BrowserRouter>
      <Toaster richColors position="top-right" />
    </QueryClientProvider>
  )
}
