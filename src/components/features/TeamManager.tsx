import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MoreHorizontal,
  Pencil,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserCog,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react';
import { RolePill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import {
  Alert,
  Avatar,
  EmptyState,
  Field,
  ListSkeleton,
  PageHeader,
  StatCard,
} from '@/components/ui/primitives';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/controls';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/LanguageContext';
import { useToast } from '@/context/ToastContext';
import { useUsersByRoles } from '@/hooks/useUsers';
import { api } from '@/lib/api';
import { ROLE_META, ROLE_ORDER } from '@/lib/constants';
import { assignableRoles } from '@/lib/permissions';
import { cn, formatDateTime, getErrorMessage } from '@/lib/utils';
import { isEmail, isMobile, passwordIssues, validateRequired, type FieldErrors } from '@/lib/validation';
import type { Role, UserDoc } from '@/types';

export function AccountStatusPill({ status }: { status: UserDoc['status'] }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
        status === 'active' ? 'border-leaf-200 bg-leaf-50 text-leaf-800' : 'border-red-200 bg-red-50 text-red-700',
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-sm', status === 'active' ? 'bg-leaf-500' : 'bg-red-500')} aria-hidden />
      {status === 'active' ? 'Active' : 'Disabled'}
    </span>
  );
}

// ── Create staff account modal (Admin → Editor, Developer → any staff) ──────

export interface CreateStaffModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  actorRole: Role;
  onCreated: (message: string) => void;
}

export function CreateStaffModal({ open, onOpenChange, actorRole, onCreated }: CreateStaffModalProps) {
  const toast = useToast();
  const { locale } = useI18n();
  const allowedRoles = useMemo(() => assignableRoles(actorRole), [actorRole]);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [role, setRole] = useState<Role>(allowedRoles[0] ?? 'editor');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFullName('');
    setEmail('');
    setMobile('');
    setRole(allowedRoles[0] ?? 'editor');
    setPassword('');
    setShowPassword(false);
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, allowedRoles]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: FieldErrors = {};
    const nameErr = validateRequired(fullName, 'Full name', 2, 80);
    if (nameErr) next.fullName = nameErr;
    if (!isEmail(email)) next.email = 'Enter a valid email address for sign-in.';
    if (!isMobile(mobile)) next.mobile = 'Enter a valid mobile number.';
    if (!allowedRoles.includes(role)) next.role = 'You cannot assign this role.';
    if (password.length > 72) next.password = 'Password must be 72 characters or fewer.';
    else {
      const issues = passwordIssues(password, locale);
      if (issues.length > 0) next.password = `Password needs ${issues.join(', ')}.`;
    }
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const res = await api.createStaffUser({
        fullName: fullName.trim(),
        email: email.trim(),
        mobile: mobile.trim(),
        role,
        password,
      });
      onCreated(res.message);
      onOpenChange(false);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not create the staff account.');
      setFormError(message);
      toast.error('Staff account not created', message);
    } finally {
      setSaving(false);
    }
  };

  const pwChecks = [
    { label: '8+ characters', ok: password.length >= 8 },
    { label: 'A letter', ok: /[A-Za-z]/.test(password) },
    { label: 'A number', ok: /[0-9]/.test(password) },
  ];

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      title="Add a staff account"
      description={
        actorRole === 'admin'
          ? 'Admins can create Editor accounts. The new teammate sets their own password later via “Forgot password”.'
          : 'Create an Editor, Admin or Developer account. The teammate can sign in immediately with this email and password.'
      }
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="create-staff-form" variant="primary" loading={saving} leftIcon={<UserPlus className="h-4 w-4" />}>
            Create account
          </Button>
        </>
      }
    >
      <form id="create-staff-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        {formError ? (
          <Alert tone="error" title="Account not created">
            {formError}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="staff-name" error={errors.fullName} required>
            <input
              id="staff-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="field-input"
              placeholder="e.g. Rohan Iyer"
              maxLength={80}
              autoComplete="off"
              disabled={saving}
            />
          </Field>
          <Field label="Mobile number" htmlFor="staff-mobile" error={errors.mobile} required>
            <input
              id="staff-mobile"
              type="tel"
              value={mobile}
              onChange={(e) => setMobile(e.target.value)}
              className="field-input"
              placeholder="+91 98765 43210"
              autoComplete="off"
              disabled={saving}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Work email address" htmlFor="staff-email" error={errors.email} hint="Used to sign in — must be unique." required>
            <input
              id="staff-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="field-input"
              placeholder="name@ratnacorp.com"
              autoComplete="off"
              disabled={saving}
            />
          </Field>
          <Field label="Role" htmlFor="staff-role" error={errors.role} hint={ROLE_META[role].blurb} required>
            <select
              id="staff-role"
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              className="field-select"
              disabled={saving || allowedRoles.length <= 1}
            >
              {ROLE_ORDER.filter((r) => allowedRoles.includes(r)).map((r) => (
                <option key={r} value={r}>
                  {ROLE_META[r].label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <Field
          label="Temporary password"
          htmlFor="staff-password"
          error={errors.password}
          hint="At least 8 characters with a letter and a number (maximum 72 characters)."
          required
        >
          <div className="relative">
            <input
              id="staff-password"
              type={showPassword ? 'text' : 'password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="field-input pr-11 font-mono"
              placeholder="Set a strong temporary password"
              autoComplete="new-password"
              disabled={saving}
            />
            <button
              type="button"
              tabIndex={-1}
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-2 text-ink-400 transition hover:bg-paper hover:text-ink"
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </Field>

        <div className="flex flex-wrap gap-x-3 gap-y-1 rounded-md bg-paper px-3.5 py-2.5">
          {pwChecks.map((item) => (
            <span
              key={item.label}
              className={cn(
                'inline-flex items-center gap-1.5 text-[11.5px] font-semibold',
                item.ok ? 'text-leaf-700' : password.length > 0 ? 'text-sun-700' : 'text-ink-400',
              )}
            >
              {item.ok ? <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> : <span className="h-1.5 w-1.5 rounded-sm bg-current" aria-hidden />}
              {item.label}
            </span>
          ))}
        </div>

        <p className="flex items-start gap-2 rounded-md border border-ink/8 bg-paper/50 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
          <KeyRound className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
          Share the temporary password securely. The account is created with a verified staff custom claim and can sign in right away.
        </p>
      </form>
    </Modal>
  );
}

// ── Edit staff account modal (shared Admin / Developer) ─────────────────────

export interface StaffEditModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  target: UserDoc | null;
  actorId: string;
  actorRole: Role;
  onSaved: (message: string) => void;
}

export function StaffEditModal({ open, onOpenChange, target, actorId, actorRole, onSaved }: StaffEditModalProps) {
  const toast = useToast();
  const [fullName, setFullName] = useState('');
  const [mobile, setMobile] = useState('');
  const [role, setRole] = useState<Role>('viewer');
  const [status, setStatus] = useState<'active' | 'disabled'>('active');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !target) return;
    setFullName(target.fullName);
    setMobile(target.mobile);
    setRole(target.role);
    setStatus(target.status);
    setReason('');
    setErrors({});
    setFormError(null);
    setSaving(false);
  }, [open, target]);

  const roleOptions = useMemo(() => {
    if (!target) return [];
    const list = new Set<Role>([target.role, ...assignableRoles(actorRole)]);
    return ROLE_ORDER.filter((r) => list.has(r));
  }, [target, actorRole]);

  const isSelf = Boolean(target && target.uid === actorId);
  const canEditRole = !isSelf && roleOptions.length > 1;
  const canEditStatus = actorRole !== 'editor' && !isSelf;
  const dirty = Boolean(
    target &&
      (fullName.trim() !== target.fullName ||
        mobile.trim() !== target.mobile ||
        role !== target.role ||
        status !== target.status),
  );

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || !dirty) return;
    const next: FieldErrors = {};
    const nameErr = validateRequired(fullName, 'Full name', 2, 80);
    if (nameErr) next.fullName = nameErr;
    if (!isMobile(mobile)) next.mobile = 'Enter a valid mobile number.';
    if (status === 'disabled' && target.status !== 'disabled' && reason.trim().length > 200) {
      next.reason = 'Reason must be 200 characters or fewer.';
    }
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    const payload: Record<string, unknown> = { userId: target.uid };
    if (fullName.trim() !== target.fullName) payload.fullName = fullName.trim();
    if (mobile.trim() !== target.mobile) payload.mobile = mobile.trim();
    if (role !== target.role) payload.role = role;
    if (status !== target.status) {
      payload.status = status;
      if (status === 'disabled' && reason.trim()) payload.reason = reason.trim();
    }

    setSaving(true);
    try {
      const res = await api.updateUser(payload);
      onSaved(res.message);
      onOpenChange(false);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not update this account.');
      setFormError(message);
      toast.error('Account not updated', message);
    } finally {
      setSaving(false);
    }
  };

  const roleChanged = target ? role !== target.role : false;
  const statusChanged = target ? status !== target.status : false;

  return (
    <Modal
      open={open && Boolean(target)}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      title={target ? `Manage ${target.fullName}` : 'Manage account'}
      description={target ? `${target.email} · joined ${formatDateTime(target.createdAt, false)}` : undefined}
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="edit-staff-form" variant="primary" loading={saving} disabled={!dirty} leftIcon={<ShieldCheck className="h-4 w-4" />}>
            Save changes
          </Button>
        </>
      }
    >
      {target ? (
        <form id="edit-staff-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
          {formError ? (
            <Alert tone="error" title="Account not updated">
              {formError}
            </Alert>
          ) : null}

          {isSelf ? (
            <Alert tone="info" title="This is your own account">
              You cannot change your own role or status. Ask another Developer to make changes to your account.
            </Alert>
          ) : null}

          <div className="flex items-center gap-3 rounded-lg border border-ink/8 bg-paper/45 p-3.5">
            <Avatar name={target.fullName} tone={target.role === 'viewer' ? 'brand' : 'ink'} className="h-11 w-11 rounded-lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="truncate text-[14px] font-bold text-ink">{target.fullName}</p>
                <RolePill role={target.role} />
                <AccountStatusPill status={target.status} />
              </div>
              <p className="mt-0.5 truncate text-[12px] text-ink-400">
                {target.email}
                {target.role === 'viewer' && target.projectName ? ` · ${target.projectName}` : ''}
              </p>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" htmlFor="edit-staff-name" error={errors.fullName} required>
              <input
                id="edit-staff-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="field-input"
                maxLength={80}
                disabled={saving}
                autoComplete="off"
              />
            </Field>
            <Field label="Mobile number" htmlFor="edit-staff-mobile" error={errors.mobile} required>
              <input
                id="edit-staff-mobile"
                type="tel"
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                className="field-input"
                disabled={saving}
                autoComplete="off"
              />
            </Field>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Role"
              htmlFor="edit-staff-role"
              error={errors.role}
              hint={
                canEditRole
                  ? roleChanged
                    ? `Will change from ${ROLE_META[target.role].title} to ${ROLE_META[role].title}. The user is notified and their claims update immediately.`
                    : 'Only roles you are allowed to assign are listed.'
                  : isSelf
                    ? 'You cannot change your own role.'
                    : 'You do not have permission to assign other roles.'
              }
            >
              <select
                id="edit-staff-role"
                value={role}
                onChange={(e) => setRole(e.target.value as Role)}
                className="field-select"
                disabled={saving || !canEditRole}
              >
                {roleOptions.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_META[r].label}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Account status"
              htmlFor="edit-staff-status"
              error={errors.status}
              hint={
                canEditStatus
                  ? 'Disabled accounts are signed out and blocked from signing in until re-enabled.'
                  : isSelf
                    ? 'You cannot change the status of your own account.'
                    : 'Only Admins and Developers can change account status.'
              }
            >
              <select
                id="edit-staff-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'active' | 'disabled')}
                className="field-select"
                disabled={saving || !canEditStatus}
              >
                <option value="active">Active</option>
                <option value="disabled">Disabled</option>
              </select>
            </Field>
          </div>

          {statusChanged && status === 'disabled' ? (
            <Field
              label="Reason for disabling"
              htmlFor="edit-staff-reason"
              error={errors.reason}
              hint="Optional, up to 200 characters. Stored on the profile and written to the audit log."
            >
              <textarea
                id="edit-staff-reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="field-textarea min-h-[72px]"
                placeholder="e.g. Left the society management committee"
                maxLength={200}
                disabled={saving}
              />
            </Field>
          ) : null}

          {roleChanged || statusChanged ? (
            <p className="rounded-md bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
              The server updates Firebase Auth custom claims and the Firestore profile together. If you demote or disable an account, its
              access is revoked on the next request.
            </p>
          ) : (
            <p className="rounded-md bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-400">
              {dirty ? 'You have unsaved changes.' : 'Change the name, mobile, role or status above, then save.'}
            </p>
          )}
        </form>
      ) : null}
    </Modal>
  );
}

// ── Admin Team page (Editors only) ───────────────────────────────────────────

type PendingTeamAction = { type: 'disable' | 'enable' | 'delete'; user: UserDoc };

export function TeamManager() {
  const { profile } = useAuth();
  const toast = useToast();
  const { users, loading, error } = useUsersByRoles(['editor'], true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<UserDoc | null>(null);
  const [pending, setPending] = useState<PendingTeamAction | null>(null);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const stats = useMemo(() => {
    const active = users.filter((u) => u.status === 'active').length;
    return { total: users.length, active, disabled: users.length - active };
  }, [users]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return users.filter((u) => {
      if (statusFilter !== 'all' && u.status !== statusFilter) return false;
      if (needle && !`${u.fullName} ${u.email} ${u.mobile}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [users, search, statusFilter]);

  const requestAction = (type: PendingTeamAction['type'], user: UserDoc) => {
    setReason('');
    setPending({ type, user });
  };

  const handleConfirm = async () => {
    if (!pending) return;
    const { type, user } = pending;
    setBusy(true);
    try {
      if (type === 'delete') {
        const res = await api.deleteUser({ userId: user.uid });
        toast.success('Editor account deleted', res.message);
      } else if (type === 'disable') {
        const trimmed = reason.trim();
        const res = await api.updateUser({ userId: user.uid, status: 'disabled', ...(trimmed ? { reason: trimmed } : {}) });
        toast.success('Editor account disabled', res.message);
      } else {
        const res = await api.updateUser({ userId: user.uid, status: 'active' });
        toast.success('Editor account re-enabled', res.message);
      }
      setPending(null);
    } catch (err) {
      toast.error('Action could not be completed', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const copy: Record<PendingTeamAction['type'], { title: string; confirm: string; tone: 'danger' | 'success' }> = {
    disable: {
      title: pending ? `Disable ${pending.user.fullName}’s account?` : 'Disable account',
      confirm: 'Disable account',
      tone: 'danger',
    },
    enable: {
      title: pending ? `Re-enable ${pending.user.fullName}’s account?` : 'Re-enable account',
      confirm: 'Re-enable account',
      tone: 'success',
    },
    delete: {
      title: pending ? `Delete ${pending.user.fullName}’s account?` : 'Delete account',
      confirm: 'Delete permanently',
      tone: 'danger',
    },
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin console"
        title="Team"
        description="Create and manage Editor accounts for front-desk and operations staff. Editor capabilities are switched on or off under Settings → Editor permissions."
        actions={
          <Button variant="primary" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
            Add editor
          </Button>
        }
      />

      {error ? (
        <Alert tone="error" title="Could not load staff accounts">
          {error}
        </Alert>
      ) : null}

      <Alert tone="info" title="Who can be managed here">
        Admins can add and manage <span className="font-semibold">Editor</span> accounts. Admin and Developer accounts can only be created or
        changed from the Developer console. You cannot modify your own Admin account.
      </Alert>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Editor accounts" value={stats.total} hint="Front-desk and operations teammates" icon={<Users />} tone="sky" loading={loading} />
        <StatCard label="Active editors" value={stats.active} hint="Can sign in to the Editor workspace" icon={<UserCheck />} tone="leaf" loading={loading} />
        <StatCard label="Disabled editors" value={stats.disabled} hint="Blocked from signing in" icon={<UserX />} tone="rose" loading={loading} />
      </div>

      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search editors by name, email or mobile…"
              aria-label="Search editors"
              className="h-10 w-full rounded-md border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'disabled')}
              aria-label="Filter by status"
              className="field-select h-10 w-auto min-w-[140px] text-[13px]"
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
            {(search.trim() !== '' || statusFilter !== 'all') ? (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('all');
                }}
              >
                Clear filters
              </Button>
            ) : null}
          </div>
        </div>

        {loading && users.length === 0 ? (
          <div className="p-5">
            <ListSkeleton rows={4} />
          </div>
        ) : users.length === 0 ? (
          <div className="p-5">
            <EmptyState
              icon={<UserCog className="h-5.5 w-5.5" />}
              title="No Editor accounts yet"
              description="Editors help with booking review, inventory upkeep and customer records while staying within the permissions you allow."
              action={
                <Button variant="primary" leftIcon={<UserPlus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>
                  Add the first editor
                </Button>
              }
            />
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <p className="text-sm font-semibold text-ink">No editors match these filters</p>
            <p className="mt-1 text-sm text-ink-400">Try a different search term or status.</p>
          </div>
        ) : (
          <>
            <div className="scroll-thin overflow-x-auto">
              <table className="w-full min-w-[820px] text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Editor</th>
                    <th className="px-4 py-3">Contact</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Added</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((user) => {
                    const isSelf = user.uid === profile?.uid;
                    return (
                      <tr key={user.uid} className="bg-white/60 transition-colors hover:bg-slate-50/70">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            <Avatar name={user.fullName} tone={user.status === 'active' ? 'ink' : 'soft'} className="h-9 w-9" />
                            <div className="min-w-0">
                              <p className="truncate text-[13.5px] font-bold text-ink">
                                {user.fullName}
                                {isSelf ? <span className="ml-2 rounded-md bg-paper px-2 py-0.5 text-[10.5px] font-semibold text-ink-400">You</span> : null}
                              </p>
                              <p className="max-w-[220px] truncate text-[12px] text-ink-400">{user.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[12px] text-ink-600">{user.mobile}</td>
                        <td className="px-4 py-3">
                          <RolePill role={user.role} />
                        </td>
                        <td className="px-4 py-3">
                          <AccountStatusPill status={user.status} />
                          {user.status === 'disabled' && user.disabledReason ? (
                            <p className="mt-1 max-w-[200px] truncate text-[11px] text-ink-400" title={user.disabledReason}>
                              {user.disabledReason}
                            </p>
                          ) : null}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-[12px] text-ink-400">{formatDateTime(user.createdAt, false)}</td>
                        <td className="px-4 py-3 text-right">
                          {isSelf ? (
                            <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-300">
                              <Lock className="h-3.5 w-3.5" aria-hidden /> Manage from Developer console
                            </span>
                          ) : (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${user.fullName}`}>
                                  <MoreHorizontal className="h-4 w-4" />
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent className="w-52">
                                <DropdownMenuLabel>{user.fullName}</DropdownMenuLabel>
                                <DropdownMenuItem onSelect={() => setEditTarget(user)}>
                                  <Pencil /> Edit name, mobile &amp; status
                                </DropdownMenuItem>
                                <DropdownMenuSeparator />
                                {user.status === 'active' ? (
                                  <DropdownMenuItem onSelect={() => requestAction('disable', user)}>
                                    <UserX /> Disable account
                                  </DropdownMenuItem>
                                ) : (
                                  <DropdownMenuItem onSelect={() => requestAction('enable', user)}>
                                    <UserCheck /> Re-enable account
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem
                                  onSelect={() => requestAction('delete', user)}
                                  className="text-red-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700 [&>svg]:text-red-500"
                                >
                                  <Trash2 /> Delete account
                                </DropdownMenuItem>
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 bg-paper/30 px-5 py-3 text-[12px] text-ink-400">
              <span>
                Showing <span className="font-semibold text-ink-600">{filtered.length}</span> of {users.length} editor{users.length === 1 ? '' : 's'}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Roles are enforced by server-side custom claims
              </span>
            </div>
          </>
        )}
      </section>

      <CreateStaffModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        actorRole="admin"
        onCreated={(message) => toast.success('Editor account created', message)}
      />

      <StaffEditModal
        open={Boolean(editTarget)}
        onOpenChange={(next) => {
          if (!next) setEditTarget(null);
        }}
        target={editTarget}
        actorId={profile?.uid ?? ''}
        actorRole="admin"
        onSaved={(message) => toast.success('Account updated', message)}
      />

      <ConfirmDialog
        open={Boolean(pending)}
        onOpenChange={(next) => {
          if (!busy && !next) setPending(null);
        }}
        title={pending ? copy[pending.type].title : ''}
        description={
          pending?.type === 'disable'
            ? 'The Editor will be signed out and blocked from the Editor workspace until re-enabled. Their records and audit history are kept.'
            : pending?.type === 'enable'
              ? 'The Editor will be able to sign in again with their existing credentials and permissions.'
              : 'This permanently removes the Editor’s sign-in and profile. Accounts with active bookings or allocations cannot be deleted.'
        }
        confirmLabel={pending ? copy[pending.type].confirm : 'Confirm'}
        tone={pending ? copy[pending.type].tone : 'danger'}
        loading={busy}
        onConfirm={() => void handleConfirm()}
      >
        {pending ? (
          <div className="space-y-3">
            <dl className="space-y-2 rounded-md border border-ink/8 bg-paper/50 p-3.5 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Editor</dt>
                <dd className="text-right font-semibold text-ink">
                  {pending.user.fullName}
                  <span className="block text-[11.5px] font-normal text-ink-400">{pending.user.email}</span>
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Role</dt>
                <dd>
                  <RolePill role={pending.user.role} />
                </dd>
              </div>
            </dl>
            {pending.type === 'disable' ? (
              <Field label="Reason for disabling" htmlFor="team-disable-reason" hint="Optional — shown on the account and stored in the audit log.">
                <textarea
                  id="team-disable-reason"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="field-textarea min-h-[72px]"
                  placeholder="e.g. No longer with the front desk"
                  maxLength={200}
                  disabled={busy}
                />
              </Field>
            ) : null}
            {pending.type === 'delete' ? (
              <p className="flex items-start gap-2 rounded-md bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
                <Mail className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden />
                The sign-in for {pending.user.email} is removed permanently. This cannot be undone.
              </p>
            ) : null}
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
