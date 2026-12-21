/**
 * BMP central permission registry.
 *
 * Single source of truth for every page/module and action the Developer
 * Permission Management Centre can configure. This file is intentionally
 * dependency-free and is mirrored verbatim in `functions/src/permissionRegistry.ts`
 * (a unit test asserts the two copies stay identical).
 *
 * Permission IDs use the `module.action` format, e.g. `projects.approve`.
 */

export type RegistryRole = 'viewer' | 'editor' | 'admin' | 'developer';

export const PERMISSION_ACTIONS = [
  'read',
  'create',
  'write',
  'update',
  'delete',
  'approve',
  'reject',
  'review',
  'assign',
  'reassign',
  'revoke',
  'upload',
  'download',
  'export',
  'import',
  'publish',
  'manage',
  'configure',
  'invite',
  'restore',
  'generate',
  'run',
  'cancel',
  'view_audit',
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export interface PermissionModuleDef {
  id: string;
  label: string;
  group: 'customer' | 'operations' | 'people' | 'system';
  description: string;
  actions: PermissionAction[];
}

/** Human labels for the matrix column headers. */
export const ACTION_LABELS: Record<PermissionAction, string> = {
  read: 'Read',
  create: 'Create',
  write: 'Write',
  update: 'Update',
  delete: 'Delete',
  approve: 'Approve',
  reject: 'Reject',
  review: 'Review',
  assign: 'Assign',
  reassign: 'Reassign',
  revoke: 'Revoke',
  upload: 'Upload',
  download: 'Download',
  export: 'Export',
  import: 'Import',
  publish: 'Publish',
  manage: 'Manage',
  configure: 'Configure',
  invite: 'Invite',
  restore: 'Restore',
  generate: 'Generate',
  run: 'Run',
  cancel: 'Cancel',
  view_audit: 'View audit',
};

export const GROUP_LABELS: Record<PermissionModuleDef['group'], string> = {
  customer: 'Customer portal',
  operations: 'Operations',
  people: 'People & accounts',
  system: 'System & security',
};

const M = (
  id: string,
  label: string,
  group: PermissionModuleDef['group'],
  description: string,
  actions: PermissionAction[],
): PermissionModuleDef => ({ id, label, group, description, actions });

export const PERMISSION_MODULES: PermissionModuleDef[] = [
  // ── Customer portal ───────────────────────────────────────────────────────
  M('customer_dashboard', 'My dashboard', 'customer', 'Personal overview, entitlement summary and notifications.', ['read']),
  M('parking_selection', 'Select parking', 'customer', 'Browse eligible bays, hold a bay and submit a request.', ['read', 'create']),
  M('my_bookings', 'My bookings', 'customer', 'Own booking requests, status and details.', ['read', 'cancel']),
  M('my_documents', 'My documents', 'customer', 'Own allotment letters and shared documents.', ['read', 'download']),
  M('notifications', 'Notifications', 'customer', 'Own notification feed and read state.', ['read', 'update']),
  M('profile', 'My profile', 'customer', 'Own contact details and communication email.', ['read', 'update']),
  M('help_support', 'Help & support', 'customer', 'Contact the society office.', ['read', 'create']),

  // ── Operations ───────────────────────────────────────────────────────────
  M('dashboard', 'Staff dashboard', 'operations', 'Operational overview and key metrics.', ['read']),
  M('projects', 'Projects', 'operations', 'Residential projects and their parking policies.', ['read', 'create', 'update', 'delete', 'export', 'manage']),
  M('blocks', 'Blocks', 'operations', 'Blocks/towers within a project.', ['read', 'create', 'update', 'delete', 'manage']),
  M('basements', 'Basements', 'operations', 'Basement levels, layout references and capacity.', ['read', 'create', 'update', 'delete', 'manage']),
  M('parking_inventory', 'Parking inventory', 'operations', 'Parking bays, bulk import/export and manual overrides.', ['read', 'create', 'update', 'delete', 'import', 'export', 'manage']),
  M('parking_layouts', '3D layout manager', 'operations', 'Layout references and 3D parking visualisation.', ['read', 'upload', 'download', 'manage']),
  M('customer_invitations', 'Customer invitations', 'operations', 'Invite customers, resend/revoke and track activation.', ['read', 'create', 'invite', 'revoke', 'export', 'manage']),
  M('customers', 'Customers', 'operations', 'Customer profiles, BHK details and documents.', ['read', 'create', 'update', 'delete', 'export', 'manage']),
  M('booking_requests', 'Booking requests', 'operations', 'Review, approve, reject and reassign requests.', ['read', 'review', 'approve', 'reject', 'reassign', 'revoke', 'export', 'manage']),
  M('allocations', 'Allocations', 'operations', 'Active parking allocations and handovers.', ['read', 'approve', 'reassign', 'revoke', 'download', 'export', 'manage']),
  M('documents', 'Documents', 'operations', 'Allotment letters and customer document vault.', ['read', 'generate', 'upload', 'download', 'revoke', 'manage']),
  M('email_management', 'Email management', 'operations', 'Email templates, delivery logs and provider settings.', ['read', 'update', 'manage', 'configure']),
  M('eligibility_rules', 'Parking eligibility rules', 'operations', 'BHK-based parking entitlement policies per project.', ['read', 'update', 'configure']),
  M('reports', 'Reports & analytics', 'operations', 'Occupancy, request and customer reports.', ['read', 'export']),
  M('audit_logs', 'Audit logs', 'operations', 'Tamper-resistant record of sensitive actions.', ['read', 'export', 'view_audit']),
  M('contact_messages', 'Messages', 'operations', 'Enquiries submitted from the public landing page.', ['read', 'update']),
  M('maintenance', 'Maintenance', 'operations', 'Expiry sweeps and lock maintenance.', ['run']),

  // ── People & accounts ────────────────────────────────────────────────────
  M('team', 'Team management', 'people', 'Create and manage Editor/Admin accounts.', ['read', 'create', 'update', 'delete', 'manage']),
  M('users', 'Users & roles', 'people', 'All accounts, role assignment, suspension and deletion.', ['read', 'create', 'update', 'delete', 'assign', 'manage']),

  // ── System & security ────────────────────────────────────────────────────
  M('settings', 'Settings', 'system', 'General, notification, booking and Editor settings.', ['read', 'update', 'manage', 'configure']),
  M('permissions', 'Permission management', 'system', 'Role, user and preset permissions.', ['read', 'manage', 'configure']),
  M('system_config', 'System configuration', 'system', 'Global application configuration and policies.', ['read', 'update', 'configure']),
  M('security', 'Security settings', 'system', 'Security posture, sessions and sensitive toggles.', ['read', 'configure', 'manage']),
];

export const PERMISSION_IDS: string[] = PERMISSION_MODULES.flatMap((module) =>
  module.actions.map((action) => `${module.id}.${action}`),
);

const PERMISSION_ID_SET = new Set(PERMISSION_IDS);

export function isPermissionId(value: unknown): value is string {
  return typeof value === 'string' && PERMISSION_ID_SET.has(value);
}

export function moduleOf(permissionId: string): PermissionModuleDef | undefined {
  return PERMISSION_MODULES.find((module) => permissionId.startsWith(`${module.id}.`));
}

export function permissionLabel(permissionId: string): string {
  const [moduleId, action] = permissionId.split('.');
  const module = PERMISSION_MODULES.find((entry) => entry.id === moduleId);
  const label = module?.label ?? moduleId;
  const actionLabel = ACTION_LABELS[action as PermissionAction] ?? action;
  return `${label} · ${actionLabel}`;
}

/** Modules a Viewer may ever hold, regardless of bulk permission changes. */
export const CUSTOMER_MODULE_IDS: string[] = PERMISSION_MODULES.filter((m) => m.group === 'customer').map((m) => m.id);
const CUSTOMER_MODULE_SET = new Set(CUSTOMER_MODULE_IDS);

export function isCustomerModule(permissionId: string): boolean {
  return CUSTOMER_MODULE_SET.has(permissionId.split('.')[0]);
}

type Grants = Record<string, PermissionAction[]>;

function expand(grants: Grants): string[] {
  const out: string[] = [];
  for (const [moduleId, actions] of Object.entries(grants)) {
    const module = PERMISSION_MODULES.find((entry) => entry.id === moduleId);
    if (!module) continue;
    for (const action of actions) {
      if (module.actions.includes(action)) out.push(`${moduleId}.${action}`);
    }
  }
  return out;
}

const VIEWER_GRANTS: Grants = {
  customer_dashboard: ['read'],
  parking_selection: ['read', 'create'],
  my_bookings: ['read', 'cancel'],
  my_documents: ['read', 'download'],
  notifications: ['read', 'update'],
  profile: ['read', 'update'],
  help_support: ['read', 'create'],
};

const EDITOR_GRANTS: Grants = {
  dashboard: ['read'],
  parking_inventory: ['read', 'create', 'update', 'manage'],
  parking_layouts: ['read', 'upload', 'download'],
  booking_requests: ['read', 'review'],
  customers: ['read', 'update', 'manage'],
  documents: ['read', 'upload', 'download'],
  reports: ['read'],
  team: ['read'],
  profile: ['read', 'update'],
  notifications: ['read', 'update'],
};

const ADMIN_GRANTS: Grants = {
  ...EDITOR_GRANTS,
  projects: ['read', 'create', 'update', 'export', 'manage'],
  blocks: ['read', 'create', 'update', 'delete', 'manage'],
  basements: ['read', 'create', 'update', 'delete', 'manage'],
  parking_inventory: ['read', 'create', 'update', 'delete', 'import', 'export', 'manage'],
  parking_layouts: ['read', 'upload', 'download', 'manage'],
  customer_invitations: ['read', 'create', 'invite', 'revoke', 'export', 'manage'],
  customers: ['read', 'create', 'update', 'delete', 'export', 'manage'],
  booking_requests: ['read', 'review', 'approve', 'reject', 'reassign', 'revoke', 'export', 'manage'],
  allocations: ['read', 'approve', 'reassign', 'revoke', 'download', 'export', 'manage'],
  documents: ['read', 'generate', 'upload', 'download', 'revoke', 'manage'],
  email_management: ['read', 'update', 'manage'],
  eligibility_rules: ['read', 'update'],
  reports: ['read', 'export'],
  audit_logs: ['read', 'export', 'view_audit'],
  contact_messages: ['read', 'update'],
  maintenance: ['run'],
  settings: ['read', 'update', 'manage'],
  team: ['read', 'create', 'update', 'delete', 'manage'],
  users: ['read'],
  system_config: ['read'],
};

/** Developer holds every registered permission; the role is never editable. */
const DEVELOPER_GRANTS: Grants = Object.fromEntries(
  PERMISSION_MODULES.map((module) => [module.id, module.actions]),
);

function toSet(ids: string[]): ReadonlySet<string> {
  return new Set(ids);
}

export const DEFAULT_ROLE_PERMISSIONS: Record<RegistryRole, ReadonlySet<string>> = {
  viewer: toSet(expand(VIEWER_GRANTS)),
  editor: toSet(expand(EDITOR_GRANTS)),
  admin: toSet(expand(ADMIN_GRANTS)),
  developer: toSet(expand(DEVELOPER_GRANTS)),
};

export const REGISTRY_VERSION = 1;

// ── Effective permission resolution (shared by frontend tests and backend) ──

export interface PermissionOverrides {
  granted: string[];
  denied: string[];
}

export type RolePermissionMatrix = Record<string, Record<string, boolean>>;

export function sanitizePermissionOverrides(raw: unknown): PermissionOverrides {
  const record = (raw ?? {}) as Record<string, unknown>;
  const clean = (value: unknown): string[] => {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter((entry): entry is string => isPermissionId(entry)))].sort();
  };
  const granted = clean(record.granted);
  const denied = clean(record.denied);
  // A deny always wins; never store the same id in both lists.
  return { granted: granted.filter((id) => !denied.includes(id)), denied };
}

/**
 * Effective permission set for a user.
 *
 * Precedence: explicit deny → mandatory restriction (Viewer ceiling) →
 * individual grant → configured role matrix → built-in role default.
 * The Developer role always holds every permission.
 */
export function resolveEffectivePermissionSet(
  role: RegistryRole,
  matrix: RolePermissionMatrix,
  overrides: PermissionOverrides,
): Set<string> {
  if (role === 'developer') return new Set(PERMISSION_IDS);
  const denied = new Set(overrides.denied);
  const granted = new Set(overrides.granted);
  const configured = matrix[role] ?? {};
  const defaults = DEFAULT_ROLE_PERMISSIONS[role];
  const out = new Set<string>();

  for (const id of PERMISSION_IDS) {
    if (denied.has(id)) continue;
    if (role === 'viewer' && !isCustomerModule(id)) continue;
    const value = configured[id];
    const base = typeof value === 'boolean' ? value : defaults.has(id);
    if (base || granted.has(id)) out.add(id);
  }
  return out;
}

