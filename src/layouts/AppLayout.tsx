/**
 * ============================================================================
 * @file AppLayout.tsx
 * @description Kerangka tata letak utama aplikasi (Sidebar Navigasi, Sticky Top
 *              Header Bar dengan pill versi, Theme Switcher, Language Switcher,
 *              User Dropdown, dan Viewport Halaman `<Outlet />` full-width fluid).
 *
 * ALUR KERJA (LAYOUT & NAVIGATION FLOW):
 * 1. Memperbarui profil & kapabilitas pengguna (`/auth/me`) saat aplikasi dimuat
 *    atau tab kembali fokus agar menu sidebar selalu sinkron dengan matrix izin.
 * 2. Menyaring grup menu Administrasi & Laporan menggunakan helper `can(user, cap)`.
 * 3. Merender Sidebar responsif (ikon-collapsible di desktop & Sheet drawer di mobile)
 *    beserta header bar sticky berisi tombol tema (Sun/Moon), sakelar bahasa (EN/ID),
 *    lencana peran, dan pill versi aplikasi (`v1.0.0`).
 * 4. Memastikan dialog ganti kata sandi wajib (`passwordChangeRequired`) mengunci
 *    akses jika pengguna masih memakai kata sandi sementara.
 * ============================================================================
 */

import { useEffect, useState } from 'react'
import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import {
  Anchor,
  Building,
  ChevronDown,
  Globe,
  KeyRound,
  Landmark,
  LayoutDashboard,
  LogOut,
  Moon,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  Ship,
  Sun,
  Tags,
  TrendingUp,
  UserCog,
  UserRound,
} from 'lucide-react'
import { api } from '@/api/client'
import { useTheme } from '@/context/ThemeContext'
import { can, useAuthStore } from '@/store/auth'
import type { AuthUser } from '@/types'
import ChangePasswordDialog from '@/components/ChangePasswordDialog'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Separator } from '@/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'

// ============================================================================
// 1. KONSTANTA & DEFINISI NAVIGASI (NAVIGATION CONFIG)
// ============================================================================

/** Versi rilis aplikasi yang ditampilkan sebagai pill di top header bar. */
export const APP_VERSION = 'v1.0.0'

const OPERATIONS_NAV = [
  { to: '/job-orders', icon: Anchor, label: 'nav.board' },
  { to: '/invoices', icon: ReceiptText, label: 'nav.invoices' },
  { to: '/clients', icon: Building, label: 'nav.clients' },
] as const

const REFERENCE_NAV = [
  { to: '/reference/vessels', icon: Ship, label: 'nav.vessels' },
  { to: '/reference/invoice-line-categories', icon: ReceiptText, label: 'reference.invoiceLineCategories' },
  { to: '/reference/service-items', icon: Tags, label: 'reference.serviceItems' },
] as const

const ADMIN_NAV = [
  { to: '/admin/users', icon: UserCog, label: 'nav.users', capability: 'users.manage' },
  { to: '/admin/roles', icon: ShieldCheck, label: 'nav.roles', capability: 'roles.manage' },
  { to: '/admin/audit', icon: ScrollText, label: 'nav.audit', capability: 'audit.view' },
  { to: '/settings/billing', icon: Landmark, label: 'nav.billing', capability: 'settings.billing' },
] as const

// ============================================================================
// 2. KOMPONEN SIDEBAR NAVIGASI (APP SIDEBAR)
// ============================================================================

/**
 * Sidebar navigasi utama dengan pengelompokan berbasis kapabilitas dan menu akun.
 */
function AppSidebar() {
  // --- A. State & Hooks ---
  const { t, i18n } = useTranslation()
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const [passwordOpen, setPasswordOpen] = useState(false)

  const canReports = can(user, 'reports.view')
  const visibleAdminNav = ADMIN_NAV.filter((item) => can(user, item.capability))
  const currentLang = i18n.language?.startsWith('id') ? 'id' : 'en'

  // --- B. Handlers ---
  /** Mengakhiri sesi API dan membersihkan state autentikasi lokal. */
  const handleLogout = async () => {
    try {
      await api.post('/auth/logout')
    } catch {
      /* token may already be expired */
    }
    logout()
    navigate('/login')
  }

  /** Beralih bahasa aktif antara Bahasa Indonesia dan English. */
  const handleToggleLanguage = () => {
    void i18n.changeLanguage(currentLang === 'id' ? 'en' : 'id')
  }

  const initials = (user?.name ?? '?')
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  // --- C. Render Sidebar ---
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="border-b border-sidebar-border/70">
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
            <Anchor className="size-4" />
          </div>
          <div className="grid flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate font-semibold tracking-tight text-sidebar-foreground">
              {t('auth.title')}
            </span>
            <span className="truncate text-[11px] font-medium text-muted-foreground">
              PT. AST Port Agency
            </span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent className="no-scrollbar">
        {/* Grup Utama */}
        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.main')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <NavLink to="/dashboard">
                  {({ isActive }) => (
                    <SidebarMenuButton isActive={isActive} tooltip={t('nav.dashboard')}>
                      <LayoutDashboard className={isActive ? 'text-gold-text' : undefined} />
                      <span>{t('nav.dashboard')}</span>
                    </SidebarMenuButton>
                  )}
                </NavLink>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Grup Operasional */}
        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.operations')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {OPERATIONS_NAV.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <NavLink to={item.to}>
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t(item.label)}>
                        <item.icon className={isActive ? 'text-gold-text' : undefined} />
                        <span>{t(item.label)}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Grup Laporan (berbasis izin reports.view) */}
        {canReports && (
          <SidebarGroup>
            <SidebarGroupLabel>{t('nav.reports')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <NavLink to="/dashboard/executive">
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t('nav.executive')}>
                        <TrendingUp className={isActive ? 'text-gold-text' : undefined} />
                        <span>{t('nav.executive')}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <NavLink to="/reports/revenue">
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t('nav.revenue')}>
                        <TrendingUp className={isActive ? 'text-gold-text' : undefined} />
                        <span>{t('nav.revenue')}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        {/* Grup Data Referensi */}
        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.masters')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {REFERENCE_NAV.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <NavLink to={item.to}>
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t(item.label)}>
                        <item.icon className={isActive ? 'text-gold-text' : undefined} />
                        <span>{t(item.label)}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* Grup Administrasi */}
        {visibleAdminNav.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>{t('nav.administration')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {visibleAdminNav.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <NavLink to={item.to}>
                      {({ isActive }) => (
                        <SidebarMenuButton isActive={isActive} tooltip={t(item.label)}>
                          <item.icon className={isActive ? 'text-gold-text' : undefined} />
                          <span>{t(item.label)}</span>
                        </SidebarMenuButton>
                      )}
                    </NavLink>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}
      </SidebarContent>

      {/* Footer Akun Pengguna */}
      <SidebarFooter className="border-t border-sidebar-border/70">
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <Avatar className="size-8 rounded-lg border border-border">
                    <AvatarFallback className="rounded-lg bg-primary/20 text-xs font-semibold text-gold-text">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">{user?.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{user?.role}</span>
                  </div>
                  <ChevronDown className="ml-auto size-4 text-muted-foreground" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-56">
                <DropdownMenuLabel className="truncate">{user?.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/account')}>
                  <UserRound className="mr-2 size-4" />
                  {t('nav.account')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={handleToggleLanguage}>
                  <Globe className="mr-2 size-4" />
                  {currentLang === 'id' ? 'English' : 'Bahasa Indonesia'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
                  <KeyRound className="mr-2 size-4" />
                  {t('auth.changePassword')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 size-4" />
                  {t('auth.logout')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <SidebarRail />
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
    </Sidebar>
  )
}

// ============================================================================
// 3. KERANGKA UTAMA APLIKASI (MAIN APP LAYOUT)
// ============================================================================

/**
 * Shell aplikasi utama dengan sidebar responsif, header bar sticky, dan viewport fluid.
 */
export default function AppLayout() {
  // --- A. State & Sinkronisasi Profil ---
  const { t, i18n } = useTranslation()
  const { isDark, toggleTheme } = useTheme()
  const { user, passwordChangeRequired, logout } = useAuthStore()
  const navigate = useNavigate()
  const [passwordOpen, setPasswordOpen] = useState(false)

  const currentLang = i18n.language?.startsWith('id') ? 'id' : 'en'

  // [Tahap 1] Baca ulang profil aktif agar peran & kapabilitas selalu mutakhir
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: async () => (await api.get<AuthUser>('/auth/me')).data,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })

  useEffect(() => {
    if (me) useAuthStore.getState().setUser(me)
  }, [me])

  // --- B. Handlers Header ---
  const handleLogout = async () => {
    try {
      await api.post('/auth/logout')
    } catch {
      /* token may already be expired */
    }
    logout()
    navigate('/login')
  }

  const initials = (user?.name ?? '?')
    .split(' ')
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  // --- C. Render Layout ---
  return (
    <SidebarProvider>
      <AppSidebar />
      {/* min-w-0 mencegah tabel lebar mendorong kontainer flex melebihi viewport */}
      <main className="flex min-h-svh min-w-0 flex-1 flex-col bg-background">
        {/* Sticky Top Header Bar */}
        <header className="sticky top-0 z-30 flex h-14 sm:h-16 items-center justify-between gap-3 border-b border-border bg-background/95 px-4 sm:px-6 backdrop-blur supports-[backdrop-filter]:bg-background/80">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <SidebarTrigger />
            <Separator orientation="vertical" className="h-5" />
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold tracking-tight text-foreground">
                {t('auth.title')}
              </span>
              <span className="inline-flex shrink-0 items-center rounded-full border border-border bg-secondary px-2 py-0.5 font-mono text-[11px] font-medium text-secondary-foreground">
                {APP_VERSION}
              </span>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2 sm:gap-2.5">
            {/* Role Pill */}
            {user?.role && (
              <Badge
                variant={user.role === 'Admin' ? 'default' : 'secondary'}
                className="hidden sm:inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
              >
                {user.role.toUpperCase()}
              </Badge>
            )}

            {/* Language Switcher (EN / ID) */}
            <div
              role="group"
              aria-label="Language switcher"
              className="flex items-center rounded-full border border-border bg-card p-0.5 text-xs font-semibold shadow-2xs"
            >
              <Globe className="mx-1.5 hidden h-3.5 w-3.5 text-muted-foreground sm:block" />
              <button
                type="button"
                onClick={() => void i18n.changeLanguage('en')}
                className={`rounded-full px-2 py-1 text-[11px] transition-colors ${
                  currentLang === 'en'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                title="English"
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => void i18n.changeLanguage('id')}
                className={`rounded-full px-2 py-1 text-[11px] transition-colors ${
                  currentLang === 'id'
                    ? 'bg-primary text-primary-foreground shadow-2xs'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
                title="Bahasa Indonesia"
              >
                ID
              </button>
            </div>

            {/* Theme Toggle (Sun / Moon) */}
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              className="h-8 w-8 rounded-full border-border bg-card"
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Light Mode' : 'Dark Mode'}
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-gold-400" />
              ) : (
                <Moon className="h-4 w-4 text-gold-800" />
              )}
            </Button>

            {/* Quick User Menu in Header */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 gap-2 rounded-full border-border bg-card pl-1 pr-2.5"
                >
                  <Avatar className="size-6 rounded-full">
                    <AvatarFallback className="bg-primary text-[10px] font-bold text-primary-foreground">
                      {initials}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden max-w-[110px] truncate text-xs font-medium md:inline">
                    {user?.name}
                  </span>
                  <ChevronDown className="size-3.5 text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel className="space-y-0.5">
                  <p className="truncate text-sm font-semibold">{user?.name}</p>
                  <p className="truncate text-xs font-normal text-muted-foreground">{user?.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/account')}>
                  <UserRound className="mr-2 size-4" />
                  {t('nav.account')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
                  <KeyRound className="mr-2 size-4" />
                  {t('auth.changePassword')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  onClick={handleLogout}
                  className="text-destructive focus:text-destructive"
                >
                  <LogOut className="mr-2 size-4" />
                  {t('auth.logout')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {/* Full-Width Fluid Viewport (<Outlet />) */}
        <div className="flex-1 p-4 sm:p-6">
          <div className="w-full min-w-0">
            <Outlet />
          </div>
        </div>
      </main>

      {/* Dialog ganti kata sandi manual dari header & wajib jika menggunakan temporary password */}
      <ChangePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} />
      <ChangePasswordDialog open={passwordChangeRequired} forced onOpenChange={() => {}} />
    </SidebarProvider>
  )
}
