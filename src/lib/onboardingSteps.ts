/**
 * Pure onboarding definitions: role journeys, checklist verification and
 * first-login launch derivation. No React/Firebase imports — unit-testable.
 *
 * Tour steps reference REAL UI via `data-tour` / `data-tour-nav` attributes
 * rendered by AppShell and destination pages. A step may declare a CSS
 * `selector` (primary) and `fallbackSelector` (e.g. the mobile menu button
 * when the desktop sidebar is hidden); if neither resolves, the tour shows a
 * centred panel instead of breaking.
 */
import type { OnboardingDoc, OnboardingRoleState, Role } from '@/types';
import { tsToMillis } from '@/lib/utils';

export interface TourStep {
  id: string;
  section: string;
  title: string;
  body: string;
  /** Route to navigate to when this step becomes active. */
  route: string;
  /** Primary CSS selector for the element to spotlight. */
  selector: string;
  /** Selector used when the primary is unavailable (e.g. mobile layout). */
  fallbackSelector?: string;
  /** Registry permission id; step is omitted when the user lacks it. */
  permission?: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  route: string;
  signal: ChecklistSignal;
}

export type ChecklistSignal =
  | { kind: 'route'; path: string }
  | { kind: 'anyBooking' }
  | { kind: 'anyAvailable' }
  | { kind: 'hasAllocation' };

export interface ChecklistSignals {
  /** Route prefixes actually visited this session or in prior sessions (persisted flags). */
  visitedRoutes: string[];
  anyBooking: boolean;
  anyAvailable: boolean;
  hasAllocation: boolean;
}

const MOBILE_MENU = '[data-tour="mobile-menu"]';
const PAGE_HEADER = '[data-tour="page-header"]';
const nav = (route: string) => `[data-tour-nav="${route}"]`;

export const ROLE_LABELS: Record<Role, string> = {
  viewer: 'Resident',
  editor: 'Editor',
  admin: 'Admin',
  developer: 'Developer',
};

export const ROLE_BLURBS: Record<Role, string> = {
  viewer: 'Find and request parking, track your requests, and download your allotment letter — all in one place.',
  editor: 'Help residents day-to-day: maintain parking inventory, review requests and keep customers informed.',
  admin: 'Set up projects and parking, control who can book, decide requests and keep the whole facility running.',
  developer: 'Control accounts and permissions, watch system health, and keep BMP secure and configurable.',
};

// ── Viewer / Resident ────────────────────────────────────────────────────────

const VIEWER_STEPS: TourStep[] = [
  {
    id: 'viewer-dashboard',
    section: 'Getting started',
    title: 'Welcome to your dashboard',
    body: 'This is your home base. It shows your flat and block, how much parking you are entitled to, and anything that needs your attention.',
    route: '/portal',
    selector: PAGE_HEADER,
  },
  {
    id: 'viewer-entitlement',
    section: 'Getting started',
    title: 'Your parking entitlement',
    body: 'BMP limits each flat based on its size (for example, how many bays a 3 BHK home may hold). The numbers here show your maximum, what is allocated, pending, and remaining.',
    route: '/portal',
    selector: '[data-tour="entitlement"]',
    fallbackSelector: PAGE_HEADER,
  },
  {
    id: 'viewer-find-nav',
    section: 'Finding parking',
    title: 'Find parking',
    body: 'Use Find parking in the sidebar (or the button above) to open the live parking board for your block.',
    route: '/portal',
    selector: nav('/portal/find'),
    fallbackSelector: MOBILE_MENU,
  },
  {
    id: 'viewer-board',
    section: 'Finding parking',
    title: 'Reading the parking board',
    body: 'Green means available. Other colours mean temporarily held, awaiting approval, allocated or unavailable — the legend under the board explains every colour. You can only request bays that are green.',
    route: '/portal/find',
    selector: '[data-tour="parking-board"]',
  },
  {
    id: 'viewer-select',
    section: 'Finding parking',
    title: 'Selecting and requesting a bay',
    body: 'Click an available bay to review it. BMP holds it briefly while you confirm the terms and submit your request — nothing is allocated until the society approves it.',
    route: '/portal/find',
    selector: '[data-tour="parking-board"]',
  },
  {
    id: 'viewer-my-requests',
    section: 'Tracking your request',
    title: 'Track your requests',
    body: 'Every request you submit appears here with its status — submitted, under review, approved or allocated. Tap a request to see its details.',
    route: '/portal/bookings',
    selector: nav('/portal/bookings'),
    fallbackSelector: MOBILE_MENU,
  },
  {
    id: 'viewer-allocation',
    section: 'Tracking your request',
    title: 'Your allocation',
    body: 'Once approved, this is where your allotted bay, flat number and dates are confirmed. Keep this page handy if you ever need to quote your booking reference.',
    route: '/portal/bookings',
    selector: PAGE_HEADER,
  },
  {
    id: 'viewer-documents',
    section: 'Documents & account',
    title: 'Allotment documents',
    body: 'Your allotment letter and any shared documents appear here. You can download them any time — keep a copy for your records.',
    route: '/portal/documents',
    selector: nav('/portal/documents'),
    fallbackSelector: MOBILE_MENU,
  },
  {
    id: 'viewer-notifications',
    section: 'Documents & account',
    title: 'Notifications',
    body: 'The bell in the top bar shows updates about your requests and documents. Unread items are marked so you can catch up quickly.',
    route: '/portal',
    selector: '[data-tour="notification-bell"]',
    fallbackSelector: PAGE_HEADER,
  },
  {
    id: 'viewer-profile',
    section: 'Documents & account',
    title: 'Profile and settings',
    body: 'Keep your mobile number and communication email up to date here so allotment letters and updates reach you. You can also restart this guided tour from your account menu.',
    route: '/portal/profile',
    selector: nav('/portal/profile'),
    fallbackSelector: MOBILE_MENU,
  },
];

// ── Editor ───────────────────────────────────────────────────────────────────

const EDITOR_STEPS: TourStep[] = [
  {
    id: 'editor-overview',
    section: 'Your workspace',
    title: 'Editor overview',
    body: 'Your dashboard summarises parking availability, pending requests and recent activity so you can plan your day at the front desk.',
    route: '/editor',
    selector: PAGE_HEADER,
  },
  {
    id: 'editor-inventory',
    section: 'Your workspace',
    title: 'Parking inventory',
    body: 'Here you can view every bay, correct details you are authorised to edit, and apply day-to-day overrides such as marking a bay unavailable for maintenance.',
    route: '/editor/inventory',
    selector: nav('/editor/inventory'),
    fallbackSelector: MOBILE_MENU,
    permission: 'parking_inventory.read',
  },
  {
    id: 'editor-bookings',
    section: 'Resident requests',
    title: 'Booking requests queue',
    body: 'Resident requests land here. You can open a request, verify the resident and flat details, and add review notes for the administrator.',
    route: '/editor/bookings',
    selector: nav('/editor/bookings'),
    fallbackSelector: MOBILE_MENU,
    permission: 'booking_requests.read',
  },
  {
    id: 'editor-approval-boundary',
    section: 'Resident requests',
    title: 'What needs an administrator',
    body: 'Editors review and recommend — they cannot approve, reject or reassign requests, change permissions, or alter system settings. Those decisions are reserved for Admins, and anything outside your permissions simply will not appear here.',
    route: '/editor/bookings',
    selector: PAGE_HEADER,
    permission: 'booking_requests.review',
  },
  {
    id: 'editor-customers',
    section: 'Residents & reports',
    title: 'Customers',
    body: 'Look up residents, their flats and contact details, and check what parking they currently hold.',
    route: '/editor/customers',
    selector: nav('/editor/customers'),
    fallbackSelector: MOBILE_MENU,
    permission: 'customers.read',
  },
  {
    id: 'editor-reports',
    section: 'Residents & reports',
    title: 'Reports',
    body: 'Operational reports on occupancy and requests help you answer common questions and spot issues early. This section only appears when your access includes reports.',
    route: '/editor/reports',
    selector: nav('/editor/reports'),
    fallbackSelector: MOBILE_MENU,
    permission: 'reports.read',
  },
  {
    id: 'editor-profile',
    section: 'Residents & reports',
    title: 'Your profile',
    body: 'Update your own contact details here. Use the account menu (top right) any time to restart this tour or open the getting-started guide.',
    route: '/editor/account',
    selector: nav('/editor/account'),
    fallbackSelector: MOBILE_MENU,
  },
];

// ── Admin ────────────────────────────────────────────────────────────────────

const ADMIN_STEPS: TourStep[] = [
  {
    id: 'admin-overview',
    section: 'Workspace & hierarchy',
    title: 'Admin overview',
    body: 'BMP is organised as Project → Block/Tower → Basement → individual bays, topped by resident bookings and allocations. This dashboard summarises the whole facility.',
    route: '/admin',
    selector: PAGE_HEADER,
  },
  {
    id: 'admin-projects',
    section: 'Workspace & hierarchy',
    title: 'Projects, blocks and basements',
    body: 'Create projects first, then blocks/towers, then basement levels. Parking bays and resident access hang off this structure, so plan names and levels carefully — changes affect everyone in that block.',
    route: '/admin/projects',
    selector: nav('/admin/projects'),
    fallbackSelector: MOBILE_MENU,
    permission: 'projects.read',
  },
  {
    id: 'admin-inventory',
    section: 'Parking data',
    title: 'Parking inventory',
    body: 'Add and manage individual bays per basement. This page also hosts the layout importer and 3D viewer: upload an architectural drawing, review the reconstructed bays against the original, then publish mappings — unpublished imports never change the live board.',
    route: '/admin/inventory',
    selector: nav('/admin/inventory'),
    fallbackSelector: MOBILE_MENU,
    permission: 'parking_inventory.read',
  },
  {
    id: 'admin-eligibility',
    section: 'Parking data',
    title: 'Eligibility and limits',
    body: 'Set how many bays each home size (BHK) may hold, per project. Be careful: tightening limits can make existing residents ineligible for new requests, and loosening them allows more requests than the facility may comfortably support.',
    route: '/admin/eligibility',
    selector: nav('/admin/eligibility'),
    fallbackSelector: MOBILE_MENU,
    permission: 'eligibility_rules.read',
  },
  {
    id: 'admin-invitations',
    section: 'People',
    title: 'Inviting residents',
    body: 'Invite residents by email so they register against the correct project, block and flat. Revoking an invitation prevents that link from being used again.',
    route: '/admin/invitations',
    selector: nav('/admin/invitations'),
    fallbackSelector: MOBILE_MENU,
    permission: 'customer_invitations.read',
  },
  {
    id: 'admin-customers',
    section: 'People',
    title: 'Customers and team',
    body: 'Manage resident records here. In Team you can create Editor accounts; only a Developer can create Admin or Developer accounts, and role changes take effect across the app immediately.',
    route: '/admin/customers',
    selector: nav('/admin/customers'),
    fallbackSelector: MOBILE_MENU,
    permission: 'customers.read',
  },
  {
    id: 'admin-bookings',
    section: 'Decisions',
    title: 'Booking queue decisions',
    body: 'Approving a request allots the bay and generates the allotment letter. Rejecting frees the bay for others. Reassigning moves an allocation to a different bay — all three are recorded and notify the resident, so double-check the bay and flat before confirming.',
    route: '/admin/bookings',
    selector: nav('/admin/bookings'),
    fallbackSelector: MOBILE_MENU,
    permission: 'booking_requests.read',
  },
  {
    id: 'admin-reports-audit',
    section: 'Insights & settings',
    title: 'Reports and audit logs',
    body: 'Reports summarise occupancy and demand. Audit logs are the tamper-resistant record of sensitive actions — use them to investigate who changed what, and when.',
    route: '/admin/reports',
    selector: nav('/admin/reports'),
    fallbackSelector: MOBILE_MENU,
    permission: 'reports.read',
  },
  {
    id: 'admin-audit',
    section: 'Insights & settings',
    title: 'Audit logs',
    body: 'Every significant action — approvals, permission changes, settings edits — is written here by the server. Logs cannot be edited from the app.',
    route: '/admin/audit-logs',
    selector: nav('/admin/audit-logs'),
    fallbackSelector: MOBILE_MENU,
    permission: 'audit_logs.read',
  },
  {
    id: 'admin-settings',
    section: 'Insights & settings',
    title: 'Settings and operational controls',
    body: 'Booking windows, hold durations, email providers and editor capabilities are controlled here. Changes apply to everyone straight away, so prefer small, deliberate adjustments.',
    route: '/admin/settings',
    selector: nav('/admin/settings'),
    fallbackSelector: MOBILE_MENU,
    permission: 'settings.read',
  },
];

// ── Developer ────────────────────────────────────────────────────────────────

const DEVELOPER_STEPS: TourStep[] = [
  {
    id: 'developer-overview',
    section: 'Developer console',
    title: 'Developer overview',
    body: 'This console sits above the Admin console: system configuration, all user accounts, permissions and health diagnostics for the whole platform.',
    route: '/developer',
    selector: PAGE_HEADER,
  },
  {
    id: 'developer-users',
    section: 'Developer console',
    title: 'Users and roles',
    body: 'Assign roles, suspend or restore accounts, and reset access from here. Role changes are powerful: they not only change what someone sees, they change what the server allows — confirm the person and project scope before saving.',
    route: '/developer/users',
    selector: nav('/developer/users'),
    fallbackSelector: MOBILE_MENU,
    permission: 'users.read',
  },
  {
    id: 'developer-permissions',
    section: 'Permissions',
    title: 'Permission Management Centre',
    body: 'Permissions are organised by module (for example parking inventory or booking requests) and action (read, create, update, delete, approve, export, configure and more). Bulk-edit a role’s matrix or set presets, then drill into individual overrides for exceptions.',
    route: '/developer/permissions',
    selector: nav('/developer/permissions'),
    fallbackSelector: MOBILE_MENU,
    permission: 'permissions.read',
  },
  {
    id: 'developer-protected',
    section: 'Permissions',
    title: 'Protected developer access',
    body: 'Developer permissions cannot be modified through role management — the server rejects those changes — and the Developer role itself is protected from ordinary reassignment. This prevents accidental lock-out of the platform’s highest privilege.',
    route: '/developer/permissions',
    selector: PAGE_HEADER,
    permission: 'permissions.read',
  },
  {
    id: 'developer-overrides',
    section: 'Permissions',
    title: 'Individual overrides',
    body: 'When one person genuinely needs more or less than their role, grant or deny single permissions for that user instead of widening the whole role. Review overrides regularly; they bypass the role matrix by design.',
    route: '/developer/permissions',
    selector: PAGE_HEADER,
    permission: 'permissions.configure',
  },
  {
    id: 'developer-health',
    section: 'Operations',
    title: 'System health',
    body: 'Check email delivery, import failures, storage modes and maintenance sweeps here before users report problems. Configuration problems (such as a missing API key) surface here first.',
    route: '/developer/health',
    selector: nav('/developer/health'),
    fallbackSelector: MOBILE_MENU,
    permission: 'system_config.read',
  },
  {
    id: 'developer-settings',
    section: 'Operations',
    title: 'System settings',
    body: 'Global configuration — mailing, booking policy defaults and feature toggles — lives here. Changes are audited and take effect for the whole platform, so treat saves like production changes.',
    route: '/developer/settings',
    selector: nav('/developer/settings'),
    fallbackSelector: MOBILE_MENU,
    permission: 'system_config.read',
  },
  {
    id: 'developer-admin-console',
    section: 'Operations',
    title: 'The operations console',
    body: 'As a Developer you also have the full Admin console (projects, inventory, booking decisions and more) under “Operations console” in the sidebar. Day-to-day operations belong there; this console is for platform control.',
    route: '/admin',
    selector: nav('/admin'),
    fallbackSelector: MOBILE_MENU,
  },
];

const STEPS_BY_ROLE: Record<Role, TourStep[]> = {
  viewer: VIEWER_STEPS,
  editor: EDITOR_STEPS,
  admin: ADMIN_STEPS,
  developer: DEVELOPER_STEPS,
};

/** Steps for a role, filtered by the caller's effective permissions. */
export function stepsForRole(role: Role, hasPermission: (permission: string) => boolean): TourStep[] {
  return STEPS_BY_ROLE[role].filter((step) => !step.permission || hasPermission(step.permission));
}

/** All steps for a role ignoring permissions (guide listing with locks). */
export function allStepsForRole(role: Role): TourStep[] {
  return STEPS_BY_ROLE[role];
}

export interface TourSection {
  name: string;
  steps: TourStep[];
}

export function sectionsForRole(role: Role, hasPermission: (permission: string) => boolean): TourSection[] {
  const sections: TourSection[] = [];
  for (const step of stepsForRole(role, hasPermission)) {
    const existing = sections.find((s) => s.name === step.section);
    if (existing) existing.steps.push(step);
    else sections.push({ name: step.section, steps: [step] });
  }
  return sections;
}

/** Rough reading-time estimate: ~18 seconds per step, at least 1 minute. */
export function estimateMinutes(stepCount: number): number {
  return Math.max(1, Math.round((stepCount * 18) / 60));
}

// ── Checklists (verified from real app state, never from tour viewing) ──────

export const CHECKLISTS: Record<Role, ChecklistItem[]> = {
  viewer: [
    { id: 'viewer-viewed-board', label: 'View the parking board', route: '/portal/find', signal: { kind: 'route', path: '/portal/find' } },
    { id: 'viewer-saw-available', label: 'Review available spaces in your block', route: '/portal/find', signal: { kind: 'anyAvailable' } },
    { id: 'viewer-submitted-request', label: 'Submit a parking request', route: '/portal/find', signal: { kind: 'anyBooking' } },
    { id: 'viewer-checked-status', label: 'Check your request status', route: '/portal/bookings', signal: { kind: 'route', path: '/portal/bookings' } },
    { id: 'viewer-has-allocation', label: 'View your allocation', route: '/portal/bookings', signal: { kind: 'hasAllocation' } },
  ],
  editor: [
    { id: 'editor-opened-inventory', label: 'Open parking inventory', route: '/editor/inventory', signal: { kind: 'route', path: '/editor/inventory' } },
    { id: 'editor-reviewed-queue', label: 'Review the booking queue', route: '/editor/bookings', signal: { kind: 'route', path: '/editor/bookings' } },
    { id: 'editor-checked-customers', label: 'Look up a customer', route: '/editor/customers', signal: { kind: 'route', path: '/editor/customers' } },
    { id: 'editor-viewed-reports', label: 'View operational reports', route: '/editor/reports', signal: { kind: 'route', path: '/editor/reports' } },
  ],
  admin: [
    { id: 'admin-reviewed-projects', label: 'Review project and block configuration', route: '/admin/projects', signal: { kind: 'route', path: '/admin/projects' } },
    { id: 'admin-checked-inventory', label: 'Check parking inventory', route: '/admin/inventory', signal: { kind: 'route', path: '/admin/inventory' } },
    { id: 'admin-opened-eligibility', label: 'Review eligibility limits', route: '/admin/eligibility', signal: { kind: 'route', path: '/admin/eligibility' } },
    { id: 'admin-opened-invitations', label: 'Open resident invitations', route: '/admin/invitations', signal: { kind: 'route', path: '/admin/invitations' } },
    { id: 'admin-reviewed-queue', label: 'Review the booking queue', route: '/admin/bookings', signal: { kind: 'route', path: '/admin/bookings' } },
  ],
  developer: [
    { id: 'developer-reviewed-users', label: 'Inspect users and roles', route: '/developer/users', signal: { kind: 'route', path: '/developer/users' } },
    { id: 'developer-inspected-permissions', label: 'Inspect role permissions', route: '/developer/permissions', signal: { kind: 'route', path: '/developer/permissions' } },
    { id: 'developer-checked-health', label: 'Verify system health', route: '/developer/health', signal: { kind: 'route', path: '/developer/health' } },
    { id: 'developer-reviewed-audit', label: 'Review audit logs', route: '/developer/audit-logs', signal: { kind: 'route', path: '/developer/audit-logs' } },
  ],
};

function signalSatisfied(signal: ChecklistSignal, signals: ChecklistSignals): boolean {
  switch (signal.kind) {
    case 'route':
      return signals.visitedRoutes.some((p) => p === signal.path || p.startsWith(`${signal.path}/`));
    case 'anyBooking':
      return signals.anyBooking;
    case 'anyAvailable':
      return signals.anyAvailable;
    case 'hasAllocation':
      return signals.hasAllocation;
  }
}

/**
 * Evaluates checklist completion from verified signals, merged over any
 * previously persisted completions (completion is never revoked by state
 * changing later, e.g. a bay being taken after you reviewed it).
 */
export function evaluateChecklist(
  role: Role,
  signals: ChecklistSignals,
  previous: Record<string, boolean> = {},
): Record<string, boolean> {
  const out: Record<string, boolean> = { ...previous };
  for (const item of CHECKLISTS[role]) {
    if (signalSatisfied(item.signal, signals)) out[item.id] = true;
  }
  return out;
}

// ── Stored-state normalisation + first-login derivation ─────────────────────

function toMillis(value: unknown): number | null {
  const viaUtil = tsToMillis(value as never);
  if (viaUtil != null) return viaUtil;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (value instanceof Date) return value.getTime();
  return null;
}

export function emptyRoleState(): OnboardingRoleState {
  return {
    startedAt: null,
    welcomeSeen: false,
    currentStep: 0,
    currentStepId: null,
    completedSteps: [],
    skipped: false,
    completed: false,
    checklist: {},
    checklistDismissed: false,
    updatedAt: null,
  };
}

/** Normalises the raw Firestore onboarding value (any partial/legacy shape). */
export function normaliseOnboarding(raw: unknown): OnboardingDoc {
  const doc: OnboardingDoc = { byRole: {}, updatedAt: null };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return doc;
  const record = raw as Record<string, unknown>;
  doc.updatedAt = toMillis(record.updatedAt);
  const byRole = record.byRole;
  if (!byRole || typeof byRole !== 'object' || Array.isArray(byRole)) return doc;
  for (const role of ['viewer', 'editor', 'admin', 'developer'] as Role[]) {
    const entry = (byRole as Record<string, unknown>)[role];
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const state = emptyRoleState();
    state.startedAt = toMillis(e.startedAt);
    state.updatedAt = toMillis(e.updatedAt);
    state.welcomeSeen = e.welcomeSeen === true;
    state.skipped = e.skipped === true;
    state.completed = e.completed === true;
    state.checklistDismissed = e.checklistDismissed === true;
    state.currentStep = Number.isInteger(Number(e.currentStep)) ? Math.max(0, Number(e.currentStep)) : 0;
    state.currentStepId = typeof e.currentStepId === 'string' ? e.currentStepId : null;
    if (Array.isArray(e.completedSteps)) {
      state.completedSteps = [...new Set(e.completedSteps.filter((v): v is string => typeof v === 'string'))];
    }
    if (e.checklist && typeof e.checklist === 'object' && !Array.isArray(e.checklist)) {
      for (const [key, value] of Object.entries(e.checklist as Record<string, unknown>)) {
        if (typeof value === 'boolean') state.checklist[key] = value;
      }
    }
    doc.byRole[role] = state;
  }
  return doc;
}

export type OnboardingLaunch = 'fresh' | 'resume' | null;

/**
 * Decides whether to auto-show the welcome screen for this role:
 * - no state for the role (first login, incl. after a role change) → 'fresh'
 * - started but neither completed nor skipped → 'resume'
 * - completed or skipped → null (never nag again unless restarted manually)
 */
export function deriveOnboardingLaunch(doc: OnboardingDoc, role: Role): OnboardingLaunch {
  const state = doc.byRole[role];
  if (!state) return 'fresh';
  if (state.completed || state.skipped) return null;
  if (state.startedAt != null || state.welcomeSeen || state.currentStep > 0 || state.completedSteps.length > 0) {
    return 'resume';
  }
  return 'fresh';
}

// ── Tooltip positioning (pure; used by the tour overlay) ────────────────────

export interface RectLike {
  top: number;
  left: number;
  width: number;
  height: number;
}

export type TooltipPlacement = 'below' | 'above' | 'right' | 'left' | 'bottom-sheet' | 'center';

export interface TooltipPosition {
  placement: TooltipPlacement;
  top: number;
  left: number;
  width: number;
}

const PANEL_WIDTH = 340;
const PANEL_GAP = 14;
const VIEWPORT_MARGIN = 12;

/**
 * Positions the tour panel relative to a target rect, clamped fully inside
 * the viewport. Small screens get a bottom sheet instead of a floating panel.
 */
export function computeTooltipPosition(
  target: RectLike | null,
  panelHeight: number,
  viewport: { width: number; height: number },
): TooltipPosition {
  const width = Math.min(PANEL_WIDTH, viewport.width - VIEWPORT_MARGIN * 2);
  if (viewport.width < 560 || !target) {
    const effectiveTarget = target;
    if (!effectiveTarget && viewport.width >= 560) {
      return {
        placement: 'center',
        width,
        left: Math.max(VIEWPORT_MARGIN, (viewport.width - width) / 2),
        top: Math.max(VIEWPORT_MARGIN, (viewport.height - panelHeight) / 2),
      };
    }
    return {
      placement: 'bottom-sheet',
      width: viewport.width - VIEWPORT_MARGIN * 2,
      left: VIEWPORT_MARGIN,
      top: Math.max(VIEWPORT_MARGIN, viewport.height - panelHeight - VIEWPORT_MARGIN),
    };
  }
  const clampLeft = (left: number) => Math.min(Math.max(left, VIEWPORT_MARGIN), viewport.width - width - VIEWPORT_MARGIN);
  const clampTop = (top: number) => Math.min(Math.max(top, VIEWPORT_MARGIN), viewport.height - panelHeight - VIEWPORT_MARGIN);

  const belowTop = target.top + target.height + PANEL_GAP;
  if (belowTop + panelHeight <= viewport.height - VIEWPORT_MARGIN) {
    return { placement: 'below', width, left: clampLeft(target.left), top: belowTop };
  }
  const aboveTop = target.top - PANEL_GAP - panelHeight;
  if (aboveTop >= VIEWPORT_MARGIN) {
    return { placement: 'above', width, left: clampLeft(target.left), top: aboveTop };
  }
  const rightLeft = target.left + target.width + PANEL_GAP;
  if (rightLeft + width <= viewport.width - VIEWPORT_MARGIN) {
    return { placement: 'right', width, left: rightLeft, top: clampTop(target.top) };
  }
  const leftLeft = target.left - PANEL_GAP - width;
  if (leftLeft >= VIEWPORT_MARGIN) {
    return { placement: 'left', width, left: leftLeft, top: clampTop(target.top) };
  }
  return { placement: 'bottom-sheet', width: viewport.width - VIEWPORT_MARGIN * 2, left: VIEWPORT_MARGIN, top: Math.max(VIEWPORT_MARGIN, viewport.height - panelHeight - VIEWPORT_MARGIN) };
}
