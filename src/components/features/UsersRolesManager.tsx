import { useMemo, useState } from 'react';
import {
  MoreHorizontal,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserRound,
  UserX,
  Users,
} from 'lucide-react';
import { RolePill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/controls';
import {
  Alert,
  Avatar,
  EmptyState,
  ListSkeleton,
  PageHeader,
  StatCard,
} from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useAllUsers } from '@/hooks/useUsers';
import { api } from '@/lib/api';
import { ROLE_META, ROLE_ORDER } from '@/lib/constants';
import { cn, formatDateTime, getErrorMessage } from '@/lib/utils';
import type { Role, UserDoc } from '@/types';
import { AccountStatusPill, CreateStaffModal, StaffEditModal } from './TeamManager';

type RoleFilter = 'all' | Role;
type StatusFilter = 'all' | 'active' | 'disabled';

export function UsersRolesManager() {
  const { profile } = useAuth();
  const toast = useToast();
  const { users, loading, error } = useAllUsers(true);

  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<UserDoc | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UserDoc | null>(null);
  const [deleting, setDeleting] = useState(false);

  const stats = useMemo(() => {
    const count = (role: Role) => users.filter((u) => u.role === role).length;
    const active = users.filter((u) => u.status === 'active').length;
    return {
      total: users.length,
      customers: count('viewer'),
      editors: count('editor'),
      admins: count('admin'),
      developers: count('developer'),
      active,
      disabled: users.length - active,
    };
  }, [users]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== 'all' && u.role !== roleFilter) return false;
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (needle) {
        const hay = `${u.fullName} ${u.email} ${u.mobile} ${u.customerCode ?? ''} ${u.projectName ?? ''} ${u.blockName ?? ''} ${u.flatNumber ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [users, search, roleFilter, statusFilter]);

  const filtersActive = search.trim() !== '' || roleFilter !== 'all' || statusFilter !== 'all';
  const resetFilters = () => {
    setSearch('');
    setRoleFilter('all');
    setStatusFilter('all');
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.deleteUser({ userId: deleteTarget.uid });
      toast.success('Account deleted', res.message);
      setDeleteTarget(null);
    } catch (err) {
      toast.error('Account could not be deleted', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Developer console"
        title="Users & roles"
        description="Every account in BMP with its role and status. Create staff accounts, reassign roles between Editor, Admin and Developer, disable access or delete accounts that are no longer needed."
        actions={
          <Button variant="primary" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
            Add staff account
          </Button>
        }
      />

      {error ? (
        <Alert tone="error" title="Could not load user accounts">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="All accounts" value={stats.total} hint={`${stats.active} active · ${stats.disabled} disabled`} icon={<Users />} tone="sky" loading={loading} />
        <StatCard label="Customers" value={stats.customers} hint="Resident accounts with the Viewer role" icon={<UserRound />} tone="brand" loading={loading} />
        <StatCard label="Staff accounts" value={stats.editors + stats.admins + stats.developers} hint={`${stats.editors} editor · ${stats.admins} admin · ${stats.developers} developer`} icon={<ShieldCheck />} tone="sun" loading={loading} />
        <StatCard label="Disabled accounts" value={stats.disabled} hint="Cannot sign in until re-enabled" icon={<UserX />} tone="rose" loading={loading} />
      </div>

      <Alert tone="info" title="Role safety rules enforced by the server">
        Role changes update Firebase Auth custom claims immediately, you cannot change your own role or status, and the last active Developer
        account can never be demoted, disabled or deleted. Every change is written to the audit log.
      </Alert>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-4 lg:flex-row lg:items-center lg:justify-between lg:px-5">
          <div className="relative w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, email, mobile, customer ID or project…"
              aria-label="Search users"
              className="h-10 w-full rounded-xl border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
              aria-label="Filter by role"
              className="field-select h-10 w-auto min-w-[150px] text-[13px]"
            >
              <option value="all">All roles</option>
              {ROLE_ORDER.map((r) => (
                <option key={r} value={r}>
                  {ROLE_META[r].label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by status"
              className="field-select h-10 w-auto min-w-[136px] text-[13px]"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
            {filtersActive ? (
              <Button variant="ghost" size="sm" onClick={resetFilters}>
                Clear filters
              </Button>
            ) : null}
          </div>
        </div>

        {loading && users.length === 0 ? (
          <div className="p-5">
            <ListSkeleton rows={5} />
          </div>
        ) : users.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<Users className="h-5.5 w-5.5" />}
              title="No accounts yet"
              description="Create the first staff account or invite residents to register from the sign-up page."
              action={
                <Button variant="primary" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
                  Add staff account
                </Button>
              }
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">No accounts match these filters</p>
            <p className="mt-1 text-sm text-ink-400">Try a different search term, role or status.</p>
            <button type="button" className="mt-4 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline" onClick={resetFilters}>
              Reset filters
            </button>
          </div>
        ) : (
          <>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[1040px] text-left text-[13px]">
                <thead className="border-b border-ink/8 bg-paper/30 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-400">
                  <tr>
                    <th className="px-5 py-3">Account</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Residence / CRM</th>
                    <th className="px-4 py-3">Requests</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Joined</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/6">
                  {filtered.map((user) => {
                    const isSelf = user.uid === profile?.uid;
                    const activeCount = user.activeBookingCount ?? 0;
                    return (
                      <tr key={user.uid} className={cn('bg-white/60 transition-colors hover:bg-paper/45', user.status !== 'active' && 'bg-paper/25')}>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <Avatar name={user.fullName} tone={user.role === 'viewer' ? 'brand' : user.status === 'active' ? 'ink' : 'soft'} className="h-9 w-9" />
                            <div className="min-w-0">
                              <p className="flex items-center gap-2 truncate text-[13.5px] font-bold text-ink">
                                {user.fullName}
                                {isSelf ? (
                                  <span className="rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">You</span>
                                ) : null}
                              </p>
                              <p className="max-w-[220px] truncate text-[12px] text-ink-400">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <RolePill role={user.role} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 font-mono text-[12px] text-ink-600">{user.mobile}</td>
                        <td className="max-w-[210px] px-4 py-3.5">
                          {user.role === 'viewer' ? (
                            <>
                              <p className="truncate text-[12.5px] font-semibold text-ink">{user.projectName ?? 'Not assigned'}</p>
                              <p className="truncate text-[11.5px] text-ink-400">
                                {[user.blockName, user.flatNumber ? `Flat ${user.flatNumber}` : null, user.customerCode].filter(Boolean).join(' · ') || '—'}
                              </p>
                            </>
                          ) : (
                            <span className="text-[12px] text-ink-300">Staff account</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          {activeCount > 0 ? (
                            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-ink-200 bg-sky-ink-50 px-2.5 py-1 text-[11.5px] font-semibold text-sky-ink-800">
                              {activeCount} active
                            </span>
                          ) : (
                            <span className="text-[12px] text-ink-300">—</span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <AccountStatusPill status={user.status} />
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-[12px] text-ink-400">{formatDateTime(user.createdAt, false)}</td>
                        <td className="px-5 py-3.5 text-right">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${user.fullName}`}>
                                <MoreHorizontal className="h-4 w-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent className="w-56">
                              <DropdownMenuLabel>{user.fullName}</DropdownMenuLabel>
                              <DropdownMenuItem onSelect={() => setEditTarget(user)}>
                                <Pencil /> Manage account
                              </DropdownMenuItem>
                              {isSelf ? (
                                <p className="px-2.5 py-1.5 text-[11px] leading-snug text-ink-400">
                                  You cannot change your own role, status or delete your own account.
                                </p>
                              ) : (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    onSelect={() => setDeleteTarget(user)}
                                    className="text-red-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700 [&>svg]:text-red-500"
                                  >
                                    <Trash2 /> Delete account
                                  </DropdownMenuItem>
                                  {activeCount > 0 ? (
                                    <p className="px-2.5 pb-1 pt-1 text-[11px] leading-snug text-ink-400">
                                      Has {activeCount} active request{activeCount === 1 ? '' : 's'} — resolve before deleting.
                                    </p>
                                  ) : null}
                                </>
                              )}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 bg-paper/30 px-5 py-3 text-[12px] text-ink-400">
              <span>
                Showing <span className="font-semibold text-ink-600">{filtered.length}</span> of {users.length} account{users.length === 1 ? '' : 's'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <UserCheck className="h-3.5 w-3.5" aria-hidden /> {stats.active} active account{stats.active === 1 ? '' : 's'}
              </span>
            </div>
          </>
        )}
      </section>

      <CreateStaffModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        actorRole="developer"
        onCreated={(message) => toast.success('Staff account created', message)}
      />

      <StaffEditModal
        open={Boolean(editTarget)}
        onOpenChange={(next) => {
          if (!next) setEditTarget(null);
        }}
        target={editTarget}
        actorId={profile?.uid ?? ''}
        actorRole="developer"
        onSaved={(message) => toast.success('Account updated', message)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!deleting && !next) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete ${deleteTarget.fullName}’s account?` : 'Delete account'}
        description="This permanently removes the Firebase Auth sign-in and the user profile. Accounts with active booking or allocation records, and the last active Developer, cannot be deleted."
        confirmLabel="Delete permanently"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
      >
        {deleteTarget ? (
          <div className="space-y-3">
            <dl className="space-y-2 rounded-xl border border-ink/8 bg-paper/50 p-3.5 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Account</dt>
                <dd className="text-right font-semibold text-ink">
                  {deleteTarget.fullName}
                  <span className="block text-[11.5px] font-normal text-ink-400">{deleteTarget.email}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Role</dt>
                <dd>
                  <RolePill role={deleteTarget.role} />
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Active requests</dt>
                <dd className="font-semibold text-ink">{deleteTarget.activeBookingCount ?? 0}</dd>
              </div>
            </dl>
            {(deleteTarget.activeBookingCount ?? 0) > 0 ? (
              <Alert tone="warning" title="Active requests found">
                The server will refuse deletion until this account’s active booking or allocation records are cancelled or revoked.
              </Alert>
            ) : null}
            {deleteTarget.role === 'developer' ? (
              <Alert tone="warning" title="Developer account">
                At least one active Developer account must always remain. Deletion is refused if this is the last one.
              </Alert>
            ) : null}
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
