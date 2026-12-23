import { useEffect, useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  Activity,
  BarChart3,
  Bell,
  Building2,
  CarFront,
  ChevronRight,
  ClipboardList,
  FileText,
  GraduationCap,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Shuffle,
  Timer,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/LanguageContext';
import { OnboardingChecklistCard, OnboardingProvider, useOnboarding } from '@/components/features/onboarding/OnboardingContext';
import { ContextualHelp } from '@/components/features/onboarding/ContextualHelp';
import { useSettings } from '@/hooks/useAdminData';
import { cn } from '@/lib/utils';
import type { AllSettings, Role } from '@/types';
import { NotificationBell } from './NotificationBell';
import { OfflineIndicator } from './OfflineIndicator';
import { Avatar } from './ui/primitives';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Tip,
} from './ui/controls';

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}
interface NavSection {
  title: string;
  items: NavItem[];
}

const SIDEBAR_STORAGE_KEY = 'bmp.sidebar.collapsed';

const WORKSPACE_LABEL: Record<Role, string> = {
  viewer: 'Resident portal',
  editor: 'Editor workspace',
  admin: 'Admin console',
  developer: 'Developer console',
};

function Breadcrumbs({ nav, role, homePath }: { nav: NavSection[]; role: Role; homePath: string }) {
  const { pathname } = useLocation();
  const match = [...nav.flatMap((section) => section.items)]
    .sort((a, b) => b.to.length - a.to.length)
    .find((item) => pathname === item.to || pathname.startsWith(`${item.to}/`));

  const workspace = { label: WORKSPACE_LABEL[role], to: homePath };
  const page = match ? [{ label: match.label, to: match.to }] : [];
  const crumbs = [{ label: 'Ratna Corp.', to: '/' }, workspace, ...page].filter(
    (crumb, index, all) => all.findIndex((entry) => entry.to === crumb.to && entry.label === crumb.label) === index,
  );

  return (
    <nav aria-label="Breadcrumb" className="hidden min-w-0 items-center text-xs font-medium text-slate-500 sm:flex">
      {crumbs.map((crumb, index) => {
        const last = index === crumbs.length - 1;
        return (
          <span key={`${crumb.to}-${index}`} className="flex min-w-0 items-center">
            {index > 0 ? <ChevronRight className="mx-1 h-3 w-3 shrink-0 text-slate-300" aria-hidden /> : null}
            {last ? (
              <span aria-current="page" className="truncate font-display font-semibold text-slate-900">
                {crumb.label}
              </span>
            ) : (
              <NavLink to={crumb.to} className="truncate transition hover:text-slate-900">
                {crumb.label}
              </NavLink>
            )}
          </span>
        );
      })}
    </nav>
  );
}

function buildNav(role: Role, settings: AllSettings, t: (key: string) => string): NavSection[] {
  if (role === 'viewer') {
    return [
      {
        title: 'My parking',
        items: [
          { to: '/portal', label: t('nav.overview'), icon: LayoutDashboard, end: true },
          { to: '/portal/find', label: t('nav.findParking'), icon: Search },
          { to: '/portal/bookings', label: t('nav.myRequests'), icon: ClipboardList },
          { to: '/portal/documents', label: t('nav.documents'), icon: FileText },
        ],
      },
      {
        title: 'Account',
        items: [
          { to: '/portal/notifications', label: t('nav.notifications'), icon: Bell },
          { to: '/portal/profile', label: t('nav.profile'), icon: UserRound },
        ],
      },
    ];
  }
  if (role === 'editor') {
    const items: NavItem[] = [
      { to: '/editor', label: 'Overview', icon: LayoutDashboard, end: true },
      { to: '/editor/bookings', label: 'Booking requests', icon: ClipboardList },
      { to: '/editor/inventory', label: 'Parking inventory', icon: CarFront },
      { to: '/editor/customers', label: 'Customers', icon: Users },
    ];
    if (settings.permissions.editorCanViewReports) {
      items.push({ to: '/editor/reports', label: 'Reports', icon: BarChart3 });
    }
    return [
      { title: 'Workspace', items },
      {
        title: 'Account',
        items: [{ to: '/editor/account', label: 'My profile', icon: UserRound }],
      },
    ];
  }
  if (role === 'admin') {
    return [
      {
        title: 'Operations',
        items: [
          { to: '/admin', label: 'Overview', icon: LayoutDashboard, end: true },
          { to: '/admin/bookings', label: 'Booking requests', icon: ClipboardList },
          { to: '/admin/reassignments', label: 'Reassignment & swap', icon: Shuffle },
          { to: '/admin/sla', label: 'SLA dashboard', icon: Timer },
          { to: '/admin/inventory', label: 'Parking inventory', icon: CarFront },
          { to: '/admin/projects', label: 'Projects & blocks', icon: Building2 },
          { to: '/admin/eligibility', label: 'Parking eligibility', icon: CarFront },
        ],
      },
      {
        title: 'Residents & team',
        items: [
          { to: '/admin/customers', label: 'Customers', icon: Users },
          { to: '/admin/invitations', label: 'Customer invitations', icon: Mail },
          { to: '/admin/team', label: 'Team', icon: UserCog },
        ],
      },
      {
        title: 'Insights & admin',
        items: [
          { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
          { to: '/admin/messages', label: 'Messages', icon: MessageSquare },
          { to: '/admin/audit-logs', label: 'Audit logs', icon: History },
          { to: '/admin/settings', label: 'Settings', icon: Settings },
        ],
      },
    ];
  }
  return [
    {
      title: 'Developer',
      items: [
        { to: '/developer', label: 'Overview', icon: LayoutDashboard, end: true },
        { to: '/developer/users', label: 'Users & roles', icon: ShieldCheck },
        { to: '/developer/permissions', label: 'Permission management', icon: ShieldCheck },
        { to: '/developer/settings', label: 'System settings', icon: Settings },
        { to: '/developer/audit-logs', label: 'Audit logs', icon: History },
        { to: '/developer/health', label: 'System health', icon: Activity },
      ],
    },
    {
      title: 'Operations console',
      items: [
        { to: '/admin', label: 'Admin overview', icon: LayoutDashboard, end: true },
        { to: '/admin/bookings', label: 'Booking requests', icon: ClipboardList },
        { to: '/admin/reassignments', label: 'Reassignment & swap', icon: Shuffle },
        { to: '/admin/sla', label: 'SLA dashboard', icon: Timer },
        { to: '/admin/inventory', label: 'Parking inventory', icon: CarFront },
        { to: '/admin/projects', label: 'Projects & blocks', icon: Building2 },
        { to: '/admin/eligibility', label: 'Parking eligibility', icon: CarFront },
        { to: '/admin/customers', label: 'Customers', icon: Users },
        { to: '/admin/invitations', label: 'Customer invitations', icon: Mail },
        { to: '/admin/team', label: 'Team', icon: UserCog },
        { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
        { to: '/admin/messages', label: 'Messages', icon: MessageSquare },
      ],
    },
  ];
}

function SidebarBody({ nav, onNavigate, collapsed = false }: { nav: NavSection[]; onNavigate?: () => void; collapsed?: boolean }) {
  const { profile, role, signOut, homePath } = useAuth();
  const navigate = useNavigate();
  if (!role || !profile) return null;

  const handleSignOut = async () => {
    onNavigate?.();
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-full flex-col bg-[#0F1B2D] text-slate-100">
      <div className={cn('flex items-center border-b border-white/10 py-4', collapsed ? 'justify-center px-2' : 'px-5')}>
        <NavLink
          to={homePath}
          onClick={onNavigate}
          className="group inline-flex min-w-0 items-center gap-2.5"
          aria-label={collapsed ? 'BMP — Block My Parking' : undefined}
        >
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-white/20">
            <img src="/ratna-logo.png" alt="" className="h-full w-full scale-125 object-contain" />
          </span>
          {collapsed ? null : (
            <span className="flex min-w-0 flex-wrap items-baseline">
              <span className="font-display text-lg font-bold leading-tight tracking-tight text-white whitespace-nowrap">Ratna Corp.</span>
              <span className="ml-2 truncate text-xs text-slate-400">{WORKSPACE_LABEL[role]}</span>
            </span>
          )}
        </NavLink>
      </div>

      <nav
        data-tour="sidebar-nav"
        className={cn('scroll-thin min-h-0 flex-1 overflow-y-auto py-3', collapsed ? 'px-2' : 'px-3')}
        aria-label="Main navigation"
      >
        <div>
          {nav.map((section) => (
            <div key={section.title} className="mb-3.5 last:mb-0">
              {collapsed ? null : (
                <p className="mb-1 px-2.5 text-[11px] font-medium text-slate-400">{section.title}</p>
              )}
              <div className="space-y-0.5">
                {section.items.map((item) => {
                  const link = (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      data-tour-nav={item.to}
                      onClick={onNavigate}
                      className={({ isActive }) =>
                        cn(
                          'group flex w-full items-center gap-2.5 whitespace-nowrap rounded-md px-2.5 py-1.5 text-left text-[13px] transition-colors',
                          collapsed && 'justify-center px-0',
                          isActive
                            ? 'bg-[#1E40AF] font-medium text-white'
                            : 'text-slate-300 hover:bg-white/10 hover:text-white',
                        )
                      }
                    >
                      <item.icon className="h-4 w-4 shrink-0 opacity-90" aria-hidden />
                      {collapsed ? null : <span className="truncate">{item.label}</span>}
                    </NavLink>
                  );
                  return collapsed ? (
                    <Tip key={item.to} label={item.label} side="right">
                      {link}
                    </Tip>
                  ) : (
                    link
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </nav>

      <div className="border-t border-white/10 p-4">
        {collapsed ? (
          <div className="flex flex-col items-center gap-2">
            <Tip label={`${profile.fullName} · ${profile.email}`} side="right">
              <Avatar name={profile.fullName} tone="soft" className="h-9 w-9 bg-white/10 text-white ring-1 ring-white/15" />
            </Tip>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="flex w-full items-center justify-center rounded-md border border-white/15 px-2 py-2 text-slate-200 transition hover:bg-white/10"
              aria-label="Sign out"
              title="Sign out"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2.5">
              <Avatar name={profile.fullName} tone="soft" className="h-9 w-9 bg-white/10 text-white ring-1 ring-white/15" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-white">{profile.fullName}</p>
                <p className="truncate text-xs capitalize text-slate-400">{role}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-md border border-white/15 px-3 py-2 text-xs font-medium text-slate-200 transition hover:bg-white/10"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function AppShellInner() {
  const { profile, role, signOut, homePath, hasPerm } = useAuth();
  const { t } = useI18n();
  const onboarding = useOnboarding();
  const { settings } = useSettings(role !== 'viewer');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_STORAGE_KEY, collapsed ? '1' : '0');
    } catch {
      /* storage can be unavailable in private mode - the layout still works */
    }
  }, [collapsed]);

  const nav = useMemo(() => (role ? buildNav(role, settings, t) : []), [role, settings, t]);

  if (!role || !profile) return null;

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex min-h-screen bg-[#F7F8FA]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[200] focus:rounded-md focus:bg-[#0F1B2D] focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
      >
        Skip to content
      </a>

      {/* Desktop sidebar */}
      <aside
        className={cn(
          'hidden border-r border-white/10 lg:sticky lg:top-0 lg:block lg:h-screen motion-safe:transition-[width] motion-safe:duration-150',
          collapsed ? 'w-16' : 'w-60',
        )}
        aria-label="Sidebar"
      >
        <SidebarBody nav={nav} collapsed={collapsed} />
      </aside>

      {/* Mobile drawer */}
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-slate-950/50 data-[state=open]:animate-fade-in lg:hidden" />
          <DialogPrimitive.Content
            className="fixed inset-y-0 left-0 z-[100] w-64 max-w-[82vw] border-r border-white/10 bg-[#0F1B2D] shadow-xl focus:outline-none data-[state=open]:animate-fade-in lg:hidden"
            aria-describedby={undefined}
          >
            <DialogPrimitive.Title className="sr-only">Navigation menu</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="absolute right-3 top-4 z-10 rounded-md p-1.5 text-slate-300 hover:bg-white/10 hover:text-white"
                aria-label="Close navigation menu"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </DialogPrimitive.Close>
            <SidebarBody nav={nav} onNavigate={() => setMobileOpen(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-h-screen min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              data-tour="mobile-menu"
              onClick={() => setMobileOpen(true)}
              className="flex items-center justify-center rounded-md border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 lg:hidden"
              aria-label="Open navigation menu"
              aria-expanded={mobileOpen}
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setCollapsed((value) => !value)}
              className="hidden items-center justify-center rounded-md border border-slate-200 p-1.5 text-slate-600 transition hover:bg-slate-50 hover:text-slate-900 lg:flex"
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-pressed={collapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>
            <div className="min-w-0">
              <Breadcrumbs nav={nav} role={role} homePath={homePath} />
              <p className="truncate font-display text-sm font-semibold text-slate-900 sm:hidden">
                {role === 'viewer' && profile.projectName
                  ? `${profile.projectName} · ${profile.blockName ?? ''}`
                  : `Welcome back, ${profile.fullName.split(' ')[0]}`}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2.5">
            {role === 'viewer' ? (
              <button
                type="button"
                onClick={() => navigate('/portal/find')}
                className="hidden h-8 items-center gap-1.5 rounded-md bg-[#1E40AF] px-3 text-xs font-medium text-white transition hover:bg-[#1E3A8A] sm:inline-flex"
              >
                <CarFront className="h-3.5 w-3.5" aria-hidden />
                Find parking
              </button>
            ) : null}
            <ContextualHelp />
            <span data-tour="notification-bell" className="inline-flex">
              <NotificationBell />
            </span>
            <span className="hidden text-xs text-slate-500 sm:inline">{profile.email}</span>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  data-tour="account-menu"
                  className="flex items-center gap-2 rounded-md border border-slate-200 bg-white pl-1 pr-2 py-1 text-slate-600 transition hover:bg-slate-50"
                >
                  <Avatar name={profile.fullName} tone={role === 'viewer' ? 'brand' : 'ink'} className="h-7 w-7 rounded text-[10px]" />
                  <span className="hidden max-w-[120px] truncate text-xs font-medium text-slate-900 md:block">
                    {profile.fullName.split(' ')[0]}
                  </span>
                  <span className="sr-only">Account menu</span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60">
                <DropdownMenuLabel>Signed in as</DropdownMenuLabel>
                <div className="px-2.5 pb-2">
                  <p className="truncate text-sm font-semibold text-slate-900">{profile.fullName}</p>
                  <p className="truncate text-xs text-slate-500">{profile.email}</p>
                </div>
                <DropdownMenuSeparator />
                {role === 'viewer' ? (
                  <DropdownMenuItem onSelect={() => navigate('/portal/profile')}>
                    <UserRound /> My profile
                  </DropdownMenuItem>
                ) : (
                  <DropdownMenuItem onSelect={() => navigate(homePath)}>
                    <LayoutDashboard /> Dashboard
                  </DropdownMenuItem>
                )}
                {role === 'developer' ? (
                  <DropdownMenuItem onSelect={() => navigate('/developer/settings')}>
                    <Settings /> System settings
                  </DropdownMenuItem>
                ) : hasPerm('settings.general') ? (
                  <DropdownMenuItem onSelect={() => navigate('/admin/settings')}>
                    <Settings /> Settings
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onSelect={() => onboarding.restartTour()}>
                  <RotateCcw /> Restart Guided Tour
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onboarding.openGuide()}>
                  <GraduationCap /> View Getting Started Guide
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void handleSignOut()} className="text-red-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700">
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <OfflineIndicator />
        <main id="main-content" tabIndex={-1} className="flex-1 focus:outline-none">
          <div key={location.pathname} className="mx-auto w-full max-w-[1280px] animate-fade-up p-4 sm:p-6 lg:p-8">
            <OnboardingChecklistCard />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

export function AppShell() {
  return (
    <OnboardingProvider>
      <AppShellInner />
    </OnboardingProvider>
  );
}
