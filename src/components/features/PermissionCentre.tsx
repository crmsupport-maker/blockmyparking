import { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, RotateCcw, Save, Search, ShieldCheck, Trash2, UserCog, Users } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls';
import { Alert, Badge, EmptyState, Field, PageHeader } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { useAllUsers } from '@/hooks/useUsers';
import { api } from '@/lib/api';
import {
  ACTION_LABELS,
  GROUP_LABELS,
  PERMISSION_MODULES,
  permissionLabel,
  type PermissionAction,
  type PermissionModuleDef,
} from '@/lib/permissionRegistry';
import { cn, getErrorMessage } from '@/lib/utils';
import type { PermissionCentreData, PermissionPreset, Role, UserDoc } from '@/types';

type EditableRole = 'admin' | 'editor' | 'viewer';
type Values = Record<string, boolean>;

const ROLE_TABS: { value: EditableRole; label: string; blurb: string }[] = [
  { value: 'admin', label: 'All Admins', blurb: 'Applies to every Admin account unless an individual override says otherwise.' },
  { value: 'editor', label: 'All Editors', blurb: 'Applies to every Editor account. Developer-controlled Editor toggles still apply on top.' },
  { value: 'viewer', label: 'All Viewers', blurb: 'Customers. Only customer-portal permissions can ever be granted.' },
];

const ROLE_LABEL: Record<Role, string> = {
  viewer: 'Viewer',
  editor: 'Editor',
  admin: 'Admin',
  developer: 'Developer',
};

function baselineFor(role: EditableRole, data: PermissionCentreData): Values {
  const out: Values = {};
  const configured = data.roleMatrix[role] ?? {};
  const defaults = new Set(data.roleDefaults[role] ?? []);
  for (const module of PERMISSION_MODULES) {
    for (const action of module.actions) {
      const id = `${module.id}.${action}`;
      out[id] = typeof configured[id] === 'boolean' ? configured[id] : defaults.has(id);
    }
  }
  return out;
}

function countChanges(baseline: Values, draft: Values): { granted: string[]; revoked: string[] } {
  const granted: string[] = [];
  const revoked: string[] = [];
  for (const id of Object.keys(draft)) {
    if (draft[id] && !baseline[id]) granted.push(id);
    if (!draft[id] && baseline[id]) revoked.push(id);
  }
  return { granted, revoked };
}

function ModuleMatrix({
  values,
  onChange,
  search,
  locked,
}: {
  values: Values;
  onChange: (id: string, next: boolean) => void;
  search: string;
  locked?: (id: string) => boolean;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const query = search.trim().toLowerCase();

  const modules = useMemo(() => {
    if (!query) return PERMISSION_MODULES;
    return PERMISSION_MODULES.filter(
      (module) =>
        module.label.toLowerCase().includes(query) ||
        module.id.includes(query) ||
        module.actions.some((action) => `${module.id}.${action}`.includes(query) || ACTION_LABELS[action].toLowerCase().includes(query)),
    );
  }, [query]);

  if (modules.length === 0) {
    return <EmptyState icon={<Search className="h-5 w-5" />} title="No matching permissions" description="Try another module or action name." />;
  }

  const groups = ['customer', 'operations', 'people', 'system'] as const;

  return (
    <div className="space-y-6">
      {groups.map((group) => {
        const groupModules = modules.filter((module) => module.group === group);
        if (groupModules.length === 0) return null;
        return (
          <section key={group}>
            <h3 className="eyebrow mb-2">{GROUP_LABELS[group]}</h3>
            <div className="overflow-hidden rounded-2xl border border-ink/8 bg-white">
              {groupModules.map((module, index) => {
                const isCollapsed = collapsed[module.id] ?? false;
                const enabled = module.actions.filter((action) => values[`${module.id}.${action}`]).length;
                return (
                  <div key={module.id} className={cn(index > 0 && 'border-t border-ink/8')}>
                    <div className="flex items-start gap-3 px-4 py-3">
                      <button
                        type="button"
                        className="mt-0.5 rounded-md p-1 text-ink-400 hover:bg-paper hover:text-ink"
                        onClick={() => setCollapsed((prev) => ({ ...prev, [module.id]: !isCollapsed }))}
                        aria-label={`${isCollapsed ? 'Expand' : 'Collapse'} ${module.label}`}
                      >
                        {isCollapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <p className="text-[13.5px] font-bold text-ink">{module.label}</p>
                            <p className="mt-0.5 text-[12px] text-ink-400">{module.description}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono text-[10.5px] text-ink-300">{module.id}</span>
                            <Badge className="border-brand-200 bg-brand-50 text-brand-800">
                              {enabled}/{module.actions.length}
                            </Badge>
                          </div>
                        </div>
                        {isCollapsed ? null : (
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            {module.actions.map((action) => {
                              const id = `${module.id}.${action}`;
                              const checked = Boolean(values[id]);
                              const isLocked = locked?.(id) ?? false;
                              return (
                                <label
                                  key={action}
                                  title={`${permissionLabel(id)}${isLocked ? ' (mandatory restriction)' : ''}`}
                                  className={cn(
                                    'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-1 text-[11.5px] font-semibold transition',
                                    checked
                                      ? 'border-brand-300 bg-brand-50 text-brand-900'
                                      : 'border-ink/10 bg-white text-ink-400 hover:border-ink/20',
                                    isLocked && 'cursor-not-allowed opacity-60',
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    className="h-3.5 w-3.5 rounded border-ink/25 accent-[#0e9fa1]"
                                    checked={checked}
                                    disabled={isLocked}
                                    onChange={(event) => onChange(id, event.target.checked)}
                                  />
                                  {ACTION_LABELS[action]}
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

function ChangeSummary({ role, changes }: { role: EditableRole; changes: { granted: string[]; revoked: string[] } }) {
  const total = changes.granted.length + changes.revoked.length;
  return (
    <div className="rounded-2xl border border-ink/8 bg-white p-4">
      <p className="text-[13px] font-bold text-ink">
        You are about to change {total} permission{total === 1 ? '' : 's'} for all {ROLE_LABEL[role]} accounts.
      </p>
      <div className="mt-2 grid gap-3 sm:grid-cols-2">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-leaf-700">Grant ({changes.granted.length})</p>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[12px] text-ink-500">
            {changes.granted.length === 0 ? <li className="text-ink-300">None</li> : null}
            {changes.granted.map((id) => (
              <li key={id}>{permissionLabel(id)}</li>
            ))}
          </ul>
        </div>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-wider text-red-700">Revoke ({changes.revoked.length})</p>
          <ul className="mt-1 max-h-32 space-y-0.5 overflow-y-auto text-[12px] text-ink-500">
            {changes.revoked.length === 0 ? <li className="text-ink-300">None</li> : null}
            {changes.revoked.map((id) => (
              <li key={id}>{permissionLabel(id)}</li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

function RoleTab({
  role,
  meta,
  data,
  onSaved,
}: {
  role: EditableRole;
  meta: { label: string; blurb: string };
  data: PermissionCentreData;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [baseline] = useState<Values>(() => baselineFor(role, data));
  const [values, setValues] = useState<Values>(() => baselineFor(role, data));
  const [search, setSearch] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const changes = useMemo(() => countChanges(baseline, values), [baseline, values]);
  const dirty = changes.granted.length + changes.revoked.length > 0;

  const apply = (predicate: (module: PermissionModuleDef, action: PermissionAction, id: string) => boolean, next: boolean) => {
    setValues((prev) => {
      const copy = { ...prev };
      for (const module of PERMISSION_MODULES) {
        for (const action of module.actions) {
          const id = `${module.id}.${action}`;
          if (predicate(module, action, id)) copy[id] = next;
        }
      }
      return copy;
    });
  };

  const save = async () => {
    setSaving(true);
    try {
      const payload: Record<string, boolean> = {};
      for (const id of [...changes.granted, ...changes.revoked]) payload[id] = values[id];
      const res = await api.saveRolePermissions({ role, permissions: payload });
      toast.success('Permissions saved', res.message);
      setConfirmOpen(false);
      onSaved();
    } catch (error) {
      toast.error('Could not save permissions', getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-navy-200 bg-navy-50 px-4 py-3 text-[12.5px] leading-relaxed text-navy-800">
        <span className="font-bold">{meta.label}:</span> {meta.blurb} The Developer role always holds every permission and cannot be edited.
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search pages, modules or actions…"
            aria-label="Search permissions"
            className="field-input pl-9"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => apply(() => true, true)}>
            Select all
          </Button>
          <Button size="sm" variant="outline" onClick={() => apply(() => true, false)}>
            Clear all
          </Button>
          <Button size="sm" variant="ghost" onClick={() => apply((_m, action) => action === 'read', true)}>
            All read
          </Button>
          <Button size="sm" variant="ghost" onClick={() => apply((_m, action) => ['create', 'update', 'write'].includes(action), true)}>
            All write
          </Button>
          <Button size="sm" variant="ghost" onClick={() => apply((_m, action) => action === 'delete', true)}>
            All delete
          </Button>
        </div>
      </div>

      <ModuleMatrix
        values={values}
        onChange={(id, next) => setValues((prev) => ({ ...prev, [id]: next }))}
        search={search}
        locked={(id) => role === 'viewer' && !PERMISSION_MODULES.find((m) => id.startsWith(`${m.id}.`))?.group.includes('customer')}
      />

      <div className="sticky bottom-3 z-10 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-ink/10 bg-white/95 px-4 py-3 shadow-pop backdrop-blur">
        <p className="text-[12.5px] font-semibold text-ink-500">
          {dirty ? `${changes.granted.length} grant(s) · ${changes.revoked.length} revoke(s) pending` : 'No changes yet'}
        </p>
        <div className="flex gap-2">
          <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} disabled={!dirty} onClick={() => setValues(baseline)}>
            Reset
          </Button>
          <Button size="sm" leftIcon={<Save className="h-3.5 w-3.5" />} disabled={!dirty} onClick={() => setConfirmOpen(true)}>
            Save changes
          </Button>
        </div>
      </div>

      <Modal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Apply to all ${ROLE_LABEL[role]} accounts?`}
        description="This updates the role permission matrix immediately. Individual grants that conflict with a revocation are removed from every account in the role."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={() => void save()}>
              Confirm & save
            </Button>
          </>
        }
      >
        <ChangeSummary role={role} changes={changes} />
      </Modal>
    </div>
  );
}

type OverrideMode = 'default' | 'grant' | 'deny';

function UserTab({ data, users }: { data: PermissionCentreData; users: UserDoc[] }) {
  const toast = useToast();
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<UserDoc | null>(null);
  const [modes, setModes] = useState<Record<string, OverrideMode>>({});
  const [matrixSearch, setMatrixSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const openUser = (user: UserDoc) => {
    const overrides = user.permissionOverrides ?? { granted: [], denied: [] };
    const next: Record<string, OverrideMode> = {};
    for (const id of overrides.granted) next[id] = 'grant';
    for (const id of overrides.denied) next[id] = 'deny';
    setModes(next);
    setSelected(user);
    setMatrixSearch('');
  };

  const query = search.trim().toLowerCase();
  const filtered = useMemo(() => {
    return users.filter((user) => {
      if (!query) return true;
      return [user.fullName, user.email, user.uid, user.role, user.customerCode ?? '', user.status]
        .join(' ')
        .toLowerCase()
        .includes(query);
    });
  }, [users, query]);

  const roleDefaults = selected ? new Set(data.roleDefaults[selected.role] ?? []) : new Set<string>();
  const summary = useMemo(() => {
    let granted = 0;
    let denied = 0;
    for (const mode of Object.values(modes)) {
      if (mode === 'grant') granted += 1;
      if (mode === 'deny') denied += 1;
    }
    return { granted, denied };
  }, [modes]);

  const cycle = (id: string) => {
    setModes((prev) => {
      const current = prev[id] ?? 'default';
      const next: OverrideMode = current === 'default' ? 'grant' : current === 'grant' ? 'deny' : 'default';
      const copy = { ...prev };
      if (next === 'default') delete copy[id];
      else copy[id] = next;
      return copy;
    });
  };

  const save = async () => {
    if (!selected) return;
    setSaving(true);
    try {
      const granted = Object.entries(modes).filter(([, mode]) => mode === 'grant').map(([id]) => id);
      const denied = Object.entries(modes).filter(([, mode]) => mode === 'deny').map(([id]) => id);
      const res = await api.saveUserPermissions({ userId: selected.uid, granted, denied, reason: 'Permission Management Centre' });
      toast.success('User permissions saved', res.message);
      setConfirmOpen(false);
      setSelected(null);
    } catch (error) {
      toast.error('Could not save user permissions', getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const values: Values = {};
  for (const module of PERMISSION_MODULES) {
    for (const action of module.actions) {
      const id = `${module.id}.${action}`;
      const mode = modes[id] ?? 'default';
      values[id] = mode === 'grant' ? true : mode === 'deny' ? false : roleDefaults.has(id);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name, email, user ID, role, customer ID or status…"
            aria-label="Search users"
            className="field-input pl-9"
          />
        </div>
        <p className="text-[12px] font-semibold text-ink-400">
          {filtered.length} of {users.length} account(s)
        </p>
      </div>

      <div className="max-h-[420px] overflow-y-auto rounded-2xl border border-ink/8 bg-white">
        {filtered.length === 0 ? (
          <p className="px-4 py-8 text-center text-[13px] text-ink-400">No accounts match your search.</p>
        ) : (
          filtered.slice(0, 60).map((user, index) => {
            const overrides = user.permissionOverrides;
            const overrideCount = (overrides?.granted.length ?? 0) + (overrides?.denied.length ?? 0);
            return (
              <div
                key={user.uid}
                className={cn('flex flex-wrap items-center justify-between gap-2 px-4 py-2.5', index > 0 && 'border-t border-ink/8')}
              >
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-bold text-ink">
                    {user.fullName} <span className="font-normal text-ink-300">· {user.email}</span>
                  </p>
                  <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-400">
                    <Badge className="border-ink/10 bg-paper text-ink-600">{ROLE_LABEL[user.role]}</Badge>
                    {user.customerCode ? <span className="font-mono">{user.customerCode}</span> : null}
                    {user.status !== 'active' ? <Badge className="border-red-200 bg-red-50 text-red-700">Disabled</Badge> : null}
                    {overrideCount > 0 ? (
                      <Badge className="border-brand-200 bg-brand-50 text-brand-800">{overrideCount} override(s)</Badge>
                    ) : null}
                  </p>
                </div>
                <Button size="sm" variant="outline" disabled={user.role === 'developer'} onClick={() => openUser(user)}>
                  {user.role === 'developer' ? 'Locked' : 'Manage'}
                </Button>
              </div>
            );
          })
        )}
      </div>

      <Modal
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        title={selected ? `Permissions · ${selected.fullName}` : 'Permissions'}
        description={selected ? `${ROLE_LABEL[selected.role]} account · ${selected.email}` : undefined}
        size="xl"
        footer={
          <>
            <Button variant="ghost" onClick={() => setSelected(null)}>
              Close
            </Button>
            <Button variant="outline" onClick={() => selected && openUser(selected)}>
              Restore saved
            </Button>
            <Button onClick={() => setConfirmOpen(true)} disabled={summary.granted + summary.denied === 0}>
              Review & save
            </Button>
          </>
        }
      >
        {selected ? (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
              <Badge className="border-leaf-200 bg-leaf-50 text-leaf-800">Inherited from role</Badge>
              <Badge className="border-brand-200 bg-brand-50 text-brand-800">Individually granted</Badge>
              <Badge className="border-red-200 bg-red-50 text-red-700">Individually denied</Badge>
              <span className="text-ink-400">
                {summary.granted} granted · {summary.denied} denied
              </span>
            </div>
            <p className="text-[12px] leading-relaxed text-ink-400">
              Click a permission to cycle <span className="font-semibold text-ink-600">Inherited → Grant → Deny → Inherited</span>.
              Explicit deny always wins; mandatory role restrictions cannot be bypassed.
            </p>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" />
              <input
                value={matrixSearch}
                onChange={(event) => setMatrixSearch(event.target.value)}
                placeholder="Filter permissions…"
                aria-label="Filter permissions"
                className="field-input pl-9"
              />
            </div>
            <div className="space-y-4">
              {PERMISSION_MODULES.filter((module) => {
                const q = matrixSearch.trim().toLowerCase();
                return !q || module.label.toLowerCase().includes(q) || module.id.includes(q);
              }).map((module) => (
                <div key={module.id} className="rounded-xl border border-ink/8 bg-white p-3">
                  <p className="text-[12.5px] font-bold text-ink">{module.label}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {module.actions.map((action) => {
                      const id = `${module.id}.${action}`;
                      const mode = modes[id] ?? 'default';
                      const base = roleDefaults.has(id);
                      const blocked = selected.role === 'viewer' && module.group !== 'customer';
                      return (
                        <button
                          key={action}
                          type="button"
                          disabled={blocked}
                          onClick={() => cycle(id)}
                          title={`${permissionLabel(id)} · role default: ${base ? 'allowed' : 'denied'}`}
                          className={cn(
                            'rounded-lg border px-2 py-1 text-[11.5px] font-semibold transition',
                            mode === 'grant' && 'border-brand-400 bg-brand-50 text-brand-900',
                            mode === 'deny' && 'border-red-300 bg-red-50 text-red-800',
                            mode === 'default' && base && 'border-leaf-200 bg-leaf-50 text-leaf-800',
                            mode === 'default' && !base && 'border-ink/10 bg-white text-ink-400',
                            blocked && 'cursor-not-allowed opacity-40',
                          )}
                        >
                          {ACTION_LABELS[action]}
                          <span className="ml-1 text-[9px] uppercase opacity-70">
                            {mode === 'grant' ? 'grant' : mode === 'deny' ? 'deny' : base ? 'inherited' : 'role denied'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Save individual permission overrides?"
        description={
          selected
            ? `${summary.granted} grant(s) and ${summary.denied} deny(ies) will be stored for ${selected.fullName}. Role permissions still apply underneath.`
            : ''
        }
        confirmLabel="Save overrides"
        loading={saving}
        onConfirm={() => void save()}
      />
    </div>
  );
}

function PresetTab({ data, onChanged }: { data: PermissionCentreData; onChanged: () => void }) {
  const toast = useToast();
  const [presets, setPresets] = useState<PermissionPreset[]>(data.presets);
  const [createOpen, setCreateOpen] = useState(false);
  const [applyTarget, setApplyTarget] = useState<{ preset: PermissionPreset; mode: 'role' | 'user' } | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sourceRole, setSourceRole] = useState<EditableRole>('admin');
  const [applyRole, setApplyRole] = useState<Role>('admin');
  const [applyUserId, setApplyUserId] = useState('');
  const [saving, setSaving] = useState(false);
  const { users } = useAllUsers(true);

  useEffect(() => setPresets(data.presets), [data.presets]);

  const sourceValues = useMemo(() => baselineFor(sourceRole, data), [sourceRole, data]);
  const sourcePermissions = useMemo(
    () => Object.entries(sourceValues).filter(([, value]) => value).map(([id]) => id),
    [sourceValues],
  );

  const create = async () => {
    setSaving(true);
    try {
      const res = await api.savePermissionPreset({ name, description, permissions: sourcePermissions });
      toast.success('Preset saved', res.message);
      setCreateOpen(false);
      setName('');
      setDescription('');
      onChanged();
    } catch (error) {
      toast.error('Could not save preset', getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (preset: PermissionPreset) => {
    try {
      const res = await api.deletePermissionPreset({ presetId: preset.id });
      toast.success('Preset deleted', res.message);
      onChanged();
    } catch (error) {
      toast.error('Could not delete preset', getErrorMessage(error));
    }
  };

  const apply = async () => {
    if (!applyTarget) return;
    setSaving(true);
    try {
      const res = await api.applyPermissionPreset({
        presetId: applyTarget.preset.id,
        target: applyTarget.mode,
        ...(applyTarget.mode === 'role' ? { role: applyRole } : { userId: applyUserId }),
      });
      toast.success('Preset applied', res.message);
      setApplyTarget(null);
      onChanged();
    } catch (error) {
      toast.error('Could not apply preset', getErrorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12.5px] text-ink-400">
          Presets are reusable permission bundles. They never override mandatory restrictions.
        </p>
        <Button size="sm" onClick={() => setCreateOpen(true)}>
          New preset
        </Button>
      </div>

      {presets.length === 0 ? (
        <EmptyState icon={<ShieldCheck className="h-5 w-5" />} title="No presets yet" description="Create a preset from a role's current permission set." />
      ) : (
        <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
          {presets.map((preset) => (
            <div key={preset.id} className="flex flex-col justify-between rounded-2xl border border-ink/8 bg-white p-4">
              <div>
                <p className="text-[13.5px] font-bold text-ink">{preset.name}</p>
                {preset.description ? <p className="mt-0.5 text-[12px] text-ink-400">{preset.description}</p> : null}
                <p className="mt-2 text-[11.5px] font-semibold text-brand-700">{preset.permissions.length} permissions</p>
                <p className="mt-0.5 text-[11px] text-ink-300">by {preset.updatedByName}</p>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" onClick={() => setApplyTarget({ preset, mode: 'role' })}>
                  Apply to role
                </Button>
                <Button size="sm" variant="outline" onClick={() => setApplyTarget({ preset, mode: 'user' })}>
                  Apply to user
                </Button>
                <Button size="sm" variant="ghost" className="text-red-600" onClick={() => void remove(preset)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onOpenChange={setCreateOpen}
        title="Create permission preset"
        description="Pick a base role, name the preset, then save its current permission set."
        footer={
          <>
            <Button variant="ghost" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button loading={saving} disabled={name.trim().length < 2} onClick={() => void create()}>
              Save preset
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Preset name" htmlFor="preset-name" required>
            <input id="preset-name" className="field-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Booking manager" />
          </Field>
          <Field label="Description" htmlFor="preset-description">
            <input id="preset-description" className="field-input" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="What this preset is for" />
          </Field>
          <Field label="Base on role" htmlFor="preset-role">
            <select id="preset-role" className="field-select" value={sourceRole} onChange={(event) => setSourceRole(event.target.value as EditableRole)}>
              {ROLE_TABS.map((tab) => (
                <option key={tab.value} value={tab.value}>
                  {ROLE_LABEL[tab.value]} ({sourcePermissions.length} permissions)
                </option>
              ))}
            </select>
          </Field>
        </div>
      </Modal>

      <Modal
        open={Boolean(applyTarget)}
        onOpenChange={(open) => {
          if (!open) setApplyTarget(null);
        }}
        title={applyTarget ? `Apply "${applyTarget.preset.name}"` : 'Apply preset'}
        footer={
          <>
            <Button variant="ghost" onClick={() => setApplyTarget(null)}>
              Cancel
            </Button>
            <Button loading={saving} onClick={() => void apply()}>
              Apply preset
            </Button>
          </>
        }
      >
        {applyTarget?.mode === 'role' ? (
          <Field label="Role" htmlFor="apply-role">
            <select id="apply-role" className="field-select" value={applyRole} onChange={(event) => setApplyRole(event.target.value as Role)}>
              {(['admin', 'editor', 'viewer'] as const).map((role) => (
                <option key={role} value={role}>
                  All {ROLE_LABEL[role]} accounts
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label="User" htmlFor="apply-user">
            <select id="apply-user" className="field-select" value={applyUserId} onChange={(event) => setApplyUserId(event.target.value)}>
              <option value="">Select an account…</option>
              {users
                .filter((user) => user.role !== 'developer')
                .map((user) => (
                  <option key={user.uid} value={user.uid}>
                    {user.fullName} · {ROLE_LABEL[user.role]} · {user.email}
                  </option>
                ))}
            </select>
          </Field>
        )}
      </Modal>
    </div>
  );
}

export function PermissionCentre() {
  const toast = useToast();
  const [data, setData] = useState<PermissionCentreData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState('admin');
  const { users } = useAllUsers(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .getPermissionCentre()
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError(null);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(getErrorMessage(err));
          toast.error('Could not load permissions', getErrorMessage(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey]);

  return (
    <div>
      <PageHeader
        title="Permission management"
        description="Control exactly which pages, modules and actions each role or individual account can use. Every change is enforced by the backend and written to the audit log."
        actions={
          <Badge className="border-brand-200 bg-brand-50 text-brand-800">
            {PERMISSION_MODULES.length} modules · {PERMISSION_MODULES.reduce((sum, m) => sum + m.actions.length, 0)} permissions
          </Badge>
        }
      />

      {error ? (
        <div className="mb-4">
          <Alert
            tone="error"
            title="Permissions unavailable"
            action={
              <Button size="sm" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="flex items-center justify-center rounded-2xl border border-ink/8 bg-white py-24 text-ink-400">
          <Loader2 className="mr-2 h-5 w-5 animate-spin" /> Loading permission centre…
        </div>
      ) : data ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-4 flex w-full flex-wrap gap-1 rounded-xl border border-ink/8 bg-white p-1">
            {[
              { value: 'admin', label: 'All Admins' },
              { value: 'editor', label: 'All Editors' },
              { value: 'viewer', label: 'All Viewers' },
              { value: 'users', label: 'Individual Users' },
              { value: 'presets', label: 'Presets' },
            ].map((entry) => (
              <TabsTrigger
                key={entry.value}
                value={entry.value}
                className="rounded-lg px-3 py-1.5 text-[12.5px] font-semibold text-ink-400 data-[state=active]:bg-brand-50 data-[state=active]:text-brand-900"
              >
                {entry.label}
              </TabsTrigger>
            ))}
          </TabsList>

          {ROLE_TABS.map((roleTab) => (
            <TabsContent key={roleTab.value} value={roleTab.value}>
              <RoleTab
                key={`${roleTab.value}-${reloadKey}`}
                role={roleTab.value}
                meta={roleTab}
                data={data}
                onSaved={() => setReloadKey((key) => key + 1)}
              />
            </TabsContent>
          ))}

          <TabsContent value="users">
            <UserTab key={`users-${reloadKey}`} data={data} users={users} />
          </TabsContent>

          <TabsContent value="presets">
            <PresetTab data={data} onChanged={() => setReloadKey((key) => key + 1)} />
          </TabsContent>
        </Tabs>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center gap-3 rounded-2xl border border-ink/8 bg-white p-4 text-[12px] text-ink-400">
        <UserCog className="h-4 w-4 text-brand-600" />
        Precedence: <span className="font-semibold text-ink-600">Explicit deny → mandatory restriction → individual grant → role matrix → role default</span>
        <Users className="ml-2 h-4 w-4 text-navy-600" />
        Grant changes take effect on the user's next request.
      </div>
    </div>
  );
}
