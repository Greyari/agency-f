import { useEffect, useState } from 'react'
import { Outlet, NavLink, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { can, useAuthStore } from '@/store/auth'
import { api } from '@/api/client'
import type { AuthUser } from '@/types'
import {
  Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent,
  SidebarGroupLabel, SidebarHeader, SidebarMenu, SidebarMenuButton,
  SidebarMenuItem, SidebarProvider, SidebarTrigger, SidebarRail,
} from '@/components/ui/sidebar'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Separator } from '@/components/ui/separator'
import ChangePasswordDialog from '@/components/ChangePasswordDialog'
import {
  LayoutDashboard, Globe, LogOut, ChevronDown, Anchor, Ship,
  ReceiptText, Building, UserCog, TrendingUp, KeyRound, UserRound, ShieldCheck, ScrollText, Tags, Landmark,
} from 'lucide-react'

const operationsNav = [
  { to: '/job-orders', icon: Anchor, label: 'nav.board' },
  { to: '/invoices', icon: ReceiptText, label: 'nav.invoices' },
  { to: '/clients', icon: Building, label: 'nav.clients' },
]

const referenceNav = [
  { to: '/reference/vessels', icon: Ship, label: 'nav.vessels' },
  { to: '/reference/invoice-line-categories', icon: ReceiptText, label: 'reference.invoiceLineCategories' },
  { to: '/reference/service-items', icon: Tags, label: 'reference.serviceItems' },
]

function AppSidebar() {
  const { t, i18n } = useTranslation()
  const { user, logout } = useAuthStore()
  const navigate = useNavigate()
  const canReports = can(user, 'reports.view')
  const adminNav = [
    { to: '/admin/users', icon: UserCog, label: 'nav.users', capability: 'users.manage' },
    { to: '/admin/roles', icon: ShieldCheck, label: 'nav.roles', capability: 'roles.manage' },
    { to: '/admin/audit', icon: ScrollText, label: 'nav.audit', capability: 'audit.view' },
    { to: '/settings/billing', icon: Landmark, label: 'nav.billing', capability: 'settings.billing' },
  ].filter((item) => can(user, item.capability))
  const [passwordOpen, setPasswordOpen] = useState(false)

  const handleLogout = async () => {
    try { await api.post('/auth/logout') } catch { /* token may already be dead */ }
    logout()
    navigate('/login')
  }

  const toggleLanguage = () => {
    void i18n.changeLanguage(i18n.language === 'id' ? 'en' : 'id')
  }

  const initials = (user?.name ?? '?')
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-1.5">
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Anchor className="size-4" />
          </div>
          <div className="grid flex-1 text-left leading-tight group-data-[collapsible=icon]:hidden">
            <span className="truncate font-semibold">{t('auth.title')}</span>
            <span className="truncate text-xs text-muted-foreground">PT. AST</span>
          </div>
        </div>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.main')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <NavLink to="/dashboard">
                  {({ isActive }) => (
                    <SidebarMenuButton isActive={isActive} tooltip={t('nav.dashboard')}>
                      <LayoutDashboard />
                      <span>{t('nav.dashboard')}</span>
                    </SidebarMenuButton>
                  )}
                </NavLink>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.operations')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {operationsNav.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <NavLink to={item.to}>
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t(item.label)}>
                        <item.icon />
                        <span>{t(item.label)}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {canReports && (
          <SidebarGroup>
            <SidebarGroupLabel>{t('nav.reports')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                <SidebarMenuItem>
                  <NavLink to="/dashboard/executive">
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t('nav.executive')}>
                        <TrendingUp />
                        <span>{t('nav.executive')}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <NavLink to="/reports/revenue">
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t('nav.revenue')}>
                        <TrendingUp />
                        <span>{t('nav.revenue')}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        )}

        <SidebarGroup>
          <SidebarGroupLabel>{t('nav.masters')}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {referenceNav.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <NavLink to={item.to}>
                    {({ isActive }) => (
                      <SidebarMenuButton isActive={isActive} tooltip={t(item.label)}>
                        <item.icon />
                        <span>{t(item.label)}</span>
                      </SidebarMenuButton>
                    )}
                  </NavLink>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {adminNav.length > 0 && (
          <SidebarGroup>
            <SidebarGroupLabel>{t('nav.administration')}</SidebarGroupLabel>
            <SidebarGroupContent>
              <SidebarMenu>
                {adminNav.map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <NavLink to={item.to}>
                      {({ isActive }) => (
                        <SidebarMenuButton isActive={isActive} tooltip={t(item.label)}>
                          <item.icon />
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

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton size="lg" className="data-[state=open]:bg-sidebar-accent">
                  <Avatar className="size-8 rounded-lg">
                    <AvatarFallback className="rounded-lg">{initials}</AvatarFallback>
                  </Avatar>
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-semibold">{user?.name}</span>
                    <span className="truncate text-xs text-muted-foreground">{user?.role}</span>
                  </div>
                  <ChevronDown className="ml-auto size-4" />
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              <DropdownMenuContent side="top" align="start" className="w-56">
                <DropdownMenuLabel className="truncate">{user?.email}</DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => navigate('/account')}>
                  <UserRound className="mr-2 size-4" />
                  {t('nav.account')}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={toggleLanguage}>
                  <Globe className="mr-2 size-4" />
                  {i18n.language === 'id' ? 'English' : 'Bahasa Indonesia'}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
                  <KeyRound className="mr-2 size-4" />
                  {t('auth.changePassword')}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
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

export default function AppLayout() {
  const { user, passwordChangeRequired } = useAuthStore()

  // The cached profile can be stale (role or capabilities changed on the Roles screen, language changed on another
  // device): re-read it on every app load and when the tab regains focus.
  const { data: me } = useQuery({
    queryKey: ['me'],
    queryFn: async () => (await api.get<AuthUser>('/auth/me')).data,
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
  useEffect(() => { if (me) useAuthStore.getState().setUser(me) }, [me])

  return (
    <SidebarProvider>
      <AppSidebar />
      {/* min-w-0: without it a wide table stretches this flex child past the viewport instead of scrolling inside its own wrapper. */}
      <main className="flex min-h-svh min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center gap-3 border-b px-4">
          <SidebarTrigger />
          <Separator orientation="vertical" className="h-5" />
          <div className="flex-1" />
          {user?.role && <Badge variant={user.role === 'Admin' ? 'default' : 'secondary'}>{user.role.toUpperCase()}</Badge>}
        </header>
        <div className="flex-1 p-4 md:p-6">
          <Outlet />
        </div>
      </main>
      {/* A temporary password (admin reset, import) may only be used to choose a real one. */}
      <ChangePasswordDialog open={passwordChangeRequired} forced onOpenChange={() => {}} />
    </SidebarProvider>
  )
}
