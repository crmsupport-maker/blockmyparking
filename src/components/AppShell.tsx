import { useMemo, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import {
  BarChart3,
  Bell,
  Building2,
  CarFront,
  ClipboardList,
  FileText,
  History,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  MessageSquare,
  Search,
  Settings,
  ShieldCheck,
  UserCog,
  UserRound,
  Users,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/hooks/useAdminData';
import { ROLE_META } from '@/lib/constants';
import { cn } from '@/lib/utils';
import type { AllSettings, Role } from '@/types';
import { Brand } from './Brand';
import { NotificationBell } from './NotificationBell';
import { Avatar } from './ui/primitives';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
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

const WORKSPACE_LABEL: Record<Role, string> = {
  viewer: 'Resident portal',
  editor: 'Editor workspace',
  admin: 'Admin console',
  developer: 'Developer console',
};

function buildNav(role: Role, settings: AllSettings): NavSection[] {
  if (role === 'viewer') {
    return [
      {
        title: 'My parking',
        items: [
          { to: '/portal', label: 'Overview', icon: LayoutDashboard, end: true },
          { to: '/portal/find', label: 'Find parking', icon: Search },
          { to: '/portal/bookings', label: 'My requests', icon: ClipboardList },
          { to: '/portal/documents', label: 'Documents', icon: FileText },
        ],
      },
      {
        title: 'Account',
        items: [
          { to: '/portal/notifications', label: 'Notifications', icon: Bell },
          { to: '/portal/profile', label: 'My profile', icon: UserRound },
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
      ],
    },
    {
      title: 'Operations console',
      items: [
        { to: '/admin', label: 'Admin overview', icon: LayoutDashboard, end: true },
        { to: '/admin/bookings', label: 'Booking requests', icon: ClipboardList },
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

function SidebarBody({ nav, onNavigate }: { nav: NavSection[]; onNavigate?: () => void }) {
  const { profile, role, signOut, homePath } = useAuth();
  const navigate = useNavigate();
  if (!role || !profile) return null;
  const meta = ROLE_META[role];

  const handleSignOut = async () => {
    onNavigate?.();
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="flex h-full flex-col bg-cream">
      <div className="flex items-center justify-between px-5 pb-4 pt-5">
        <Brand to={homePath} />
      </div>
      <div className="mx-5 mb-4 rounded-xl border border-ink/8 bg-white px-3.5 py-2.5">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-300">Workspace</p>
        <div className="mt-1 flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink">{WORKSPACE_LABEL[role]}</p>
          <span className={cn('rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', meta.chip)}>{meta.title}</span>
        </div>
      </div>

      <nav className="scroll-thin min-h-0 flex-1 overflow-y-auto px-3.5 pb-4" aria-label="Main navigation">
        <div className="space-y-5">
          {nav.map((section) => (
            <div key={section.title}>
              <p className="mb-1.5 px-2.5 text-[10.5px] font-bold uppercase tracking-[0.15em] text-ink-300">{section.title}</p>
              <div className="space-y-0.5">
                {section.items.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.end}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      cn(
                        'group flex items-center gap-2.5 rounded-xl px-2.5 py-2.5 text-[13.5px] font-semibold transition-all',
                        isActive
                          ? 'bg-ink text-white shadow-[0_6px_16px_-8px_rgba(11,18,32,0.6)]'
                          : 'text-ink-500 hover:bg-ink/[0.05] hover:text-ink',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <item.icon
                          className={cn(
                            'h-4.5 w-4.5 shrink-0 transition-colors',
                            isActive ? 'text-white' : 'text-ink-400 group-hover:text-ink',
                          )}
                          aria-hidden
                        />
                        <span className="truncate">{item.label}</span>
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </div>
      </nav>

      <div className="border-t border-ink/8 p-3.5">
        <div className="flex items-center gap-2.5 rounded-xl bg-white p-2.5 shadow-sm ring-1 ring-ink/8">
          <Avatar name={profile.fullName} tone={role === 'viewer' ? 'brand' : 'ink'} className="h-9 w-9" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold text-ink">{profile.fullName}</p>
            <p className="truncate text-[11px] text-ink-400">{profile.email}</p>
          </div>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="rounded-lg p-2 text-ink-400 transition hover:bg-red-50 hover:text-red-600"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppShell() {
  const { profile, role, signOut, homePath, hasPerm } = useAuth();
  const { settings } = useSettings(role !== 'viewer');
  const [mobileOpen, setMobileOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  const nav = useMemo(() => (role ? buildNav(role, settings) : []), [role, settings]);

  if (!role || !profile) return null;

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  return (
    <div className="min-h-screen bg-paper">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-[266px] border-r border-ink/8 lg:block">
        <SidebarBody nav={nav} />
      </aside>

      {/* Mobile drawer */}
      <DialogPrimitive.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Overlay className="fixed inset-0 z-[90] bg-ink/55 backdrop-blur-[2px] data-[state=open]:animate-fade-in lg:hidden" />
          <DialogPrimitive.Content
            className="fixed inset-y-0 left-0 z-[100] w-[286px] max-w-[86vw] border-r border-ink/10 bg-cream shadow-pop focus:outline-none data-[state=open]:animate-fade-in lg:hidden"
            aria-describedby={undefined}
          >
            <DialogPrimitive.Title className="sr-only">Navigation menu</DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <button
                type="button"
                className="absolute right-3 top-4 z-10 rounded-lg p-1.5 text-ink-400 hover:bg-paper hover:text-ink"
                aria-label="Close navigation menu"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </DialogPrimitive.Close>
            <SidebarBody nav={nav} onNavigate={() => setMobileOpen(false)} />
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>

      <div className="flex min-h-screen flex-col lg:pl-[266px]">
        <header className="nav-blur sticky top-0 z-30 flex h-16 items-center justify-between gap-3 border-b border-ink/8 px-4 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-ink/10 bg-white text-ink-600 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="hidden text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-300 sm:block">
                BMP · {WORKSPACE_LABEL[role]}
              </p>
              <p className="truncate text-sm font-semibold text-ink">
                {role === 'viewer' && profile.projectName
                  ? `${profile.projectName} · ${profile.blockName ?? ''}`
                  : `Welcome back, ${profile.fullName.split(' ')[0]}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {role === 'viewer' ? (
              <button
                type="button"
                onClick={() => navigate('/portal/find')}
                className="hidden h-10 items-center gap-2 rounded-xl bg-ink px-4 text-[13px] font-semibold text-white transition hover:bg-ink-700 sm:inline-flex"
              >
                <CarFront className="h-4 w-4" aria-hidden />
                Find parking
              </button>
            ) : null}
            <NotificationBell />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-10 items-center gap-2 rounded-xl border border-ink/10 bg-white pl-1.5 pr-2.5 text-ink-600 transition hover:border-ink/20"
                  aria-label="Account menu"
                >
                  <Avatar name={profile.fullName} tone={role === 'viewer' ? 'brand' : 'ink'} className="h-7 w-7 rounded-lg text-[10px]" />
                  <span className="hidden max-w-[120px] truncate text-[13px] font-semibold text-ink md:block">
                    {profile.fullName.split(' ')[0]}
                  </span>
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="w-60">
                <DropdownMenuLabel>Signed in as</DropdownMenuLabel>
                <div className="px-2.5 pb-2">
                  <p className="truncate text-sm font-semibold text-ink">{profile.fullName}</p>
                  <p className="truncate text-xs text-ink-400">{profile.email}</p>
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-ink-300">
                    {ROLE_META[role].label}
                  </p>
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
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void handleSignOut()} className="text-red-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700">
                  <LogOut /> Sign out
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="flex-1">
          <div key={location.pathname} className="mx-auto w-full max-w-[1340px] animate-fade-up px-4 pb-16 pt-6 sm:px-6 lg:px-8 lg:pt-8">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
