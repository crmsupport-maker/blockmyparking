/**
 * Contextual help registry, keyed by application route.
 *
 * Pure and dependency-free so route resolution, role/permission filtering and
 * tour deep-links are unit-testable. To add help for a new page, append one
 * entry here — the header Help button picks it up automatically.
 *
 * `tourStepId` deep-links into the existing role onboarding tour (see
 * onboardingSteps.ts); entries without one fall back to the Getting Started
 * guide. Entries with a `permission` are only shown to users who hold it.
 */
import type { Role } from '@/types';

export interface HelpEntry {
  /** Route prefix this entry describes (longest match wins). */
  route: string;
  roles: Role[];
  title: string;
  /** What this page is used for (1–2 sentences). */
  summary: string;
  /** Key things the user can do here, task-first. */
  actions: string[];
  /** Role/permission restrictions, shown only when relevant. */
  restrictions?: string;
  /** Onboarding step to deep-link to from “Take the guided tour”. */
  tourStepId?: string;
  /** Developer-role override (admin-console pages live in the developer journey as one step). */
  developerTourStepId?: string;
  /** Registry permission required for this content to be shown at all. */
  permission?: string;
}

export interface ResolvedHelp {
  entry: HelpEntry;
  /** True when no page-specific entry matched and the workspace overview is shown instead. */
  isFallback: boolean;
}

const VIEWER: Role[] = ['viewer'];
const EDITOR: Role[] = ['editor'];
const ADMIN: Role[] = ['admin', 'developer'];
const DEVELOPER: Role[] = ['developer'];

export const HELP_ENTRIES: HelpEntry[] = [
  // ── Resident portal ────────────────────────────────────────────────────────
  {
    route: '/portal',
    roles: VIEWER,
    title: 'Your dashboard',
    summary: 'Your home base: your flat and block, your parking entitlement, active requests, available bays and recent updates at a glance.',
    actions: [
      'Check entitlement: maximum bays for your flat, allocated, pending and remaining.',
      'Tap “Find parking” to open the live board, or jump straight to My requests.',
      'Open Recent updates to catch up on decisions about your requests.',
    ],
    tourStepId: 'viewer-dashboard',
  },
  {
    route: '/portal/find',
    roles: VIEWER,
    title: 'Find parking',
    summary: 'The live parking board for your block. Green bays are available to request; the legend explains every other colour.',
    actions: [
      'Filter by bay type or status, or search by parking number.',
      'Select an available (green) bay to review its details.',
      'Confirm the hold, accept the terms, and submit your request — allocation happens only after approval.',
    ],
    restrictions: 'You can only request bays your entitlement still allows. Held, pending, allocated and unavailable bays cannot be requested.',
    tourStepId: 'viewer-board',
  },
  {
    route: '/portal/bookings',
    roles: VIEWER,
    title: 'My requests',
    summary: 'Every parking request you have submitted, with its current status. Opening one shows its full details and timeline.',
    actions: [
      'Check whether a request is submitted, under review, approved, allocated or declined.',
      'Cancel a request you no longer need, where the status allows it.',
      'Use the booking reference when contacting the society office about a request.',
    ],
    tourStepId: 'viewer-my-requests',
  },
  {
    route: '/portal/documents',
    roles: VIEWER,
    title: 'Documents',
    summary: 'Your allotment letters and any documents shared with you by the society office.',
    actions: [
      'Download your active allotment letter once your request is approved.',
      'Check document status — superseded letters are kept for record but should not be used.',
    ],
    tourStepId: 'viewer-documents',
  },
  {
    route: '/portal/notifications',
    roles: VIEWER,
    title: 'Notifications',
    summary: 'Updates about your requests and documents — decisions, letters ready to download, and other account activity.',
    actions: [
      'Unread items are highlighted; open an item to see its details.',
      'The bell in the header shows your unread count from anywhere in BMP.',
    ],
    tourStepId: 'viewer-notifications',
  },
  {
    route: '/portal/profile',
    roles: VIEWER,
    title: 'My profile',
    summary: 'Your contact details, flat and communication email — the details BMP uses to reach you about parking.',
    actions: [
      'Update your mobile number and flat/unit number.',
      'Verify a preferred communication email for allotment letters and updates.',
      'Restart the guided tour or open the Getting Started guide from the account menu (top right).',
    ],
    tourStepId: 'viewer-profile',
  },

  // ── Editor workspace ───────────────────────────────────────────────────────
  {
    route: '/editor',
    roles: EDITOR,
    title: 'Editor overview',
    summary: 'Operational snapshot for front-desk work: availability, pending requests and recent activity across your assigned scope.',
    actions: [
      'Start from the booking queue to work through resident requests.',
      'Check inventory before answering availability questions.',
    ],
    tourStepId: 'editor-overview',
  },
  {
    route: '/editor/bookings',
    roles: EDITOR,
    title: 'Booking requests',
    summary: 'Resident parking requests waiting for review. Open a request to verify the resident, flat and bay, and record your review notes.',
    actions: [
      'Review each request and add a note explaining your recommendation.',
      'Check the bay’s current status before advising the resident.',
    ],
    restrictions: 'Editors review and recommend only — they cannot approve, reject or reassign requests. Those decisions are reserved for Admins and are not available to your role.',
    tourStepId: 'editor-bookings',
    permission: 'booking_requests.read',
  },
  {
    route: '/editor/inventory',
    roles: EDITOR,
    title: 'Parking inventory',
    summary: 'Every parking bay in your scope. Use it to answer availability questions and keep bay details accurate.',
    actions: [
      'Search and filter bays by basement, status and parking number.',
      'Correct bay details you are authorised to edit, and mark bays unavailable for maintenance.',
    ],
    restrictions: 'Which edits you can make depends on your permissions. Deletions and structural changes may require an Admin.',
    tourStepId: 'editor-inventory',
    permission: 'parking_inventory.read',
  },
  {
    route: '/editor/customers',
    roles: EDITOR,
    title: 'Customers',
    summary: 'Resident records: contact details, flat, BHK type and current parking allocations.',
    actions: [
      'Look up a resident before responding to a question or request.',
      'Check what parking a resident already holds against their entitlement.',
    ],
    tourStepId: 'editor-customers',
    permission: 'customers.read',
  },
  {
    route: '/editor/reports',
    roles: EDITOR,
    title: 'Reports',
    summary: 'Operational reports on occupancy and parking demand for your projects.',
    actions: ['Review occupancy and request trends.', 'Use reports to answer common availability questions accurately.'],
    restrictions: 'This section only appears when your access includes reports. Exports may require additional permission.',
    tourStepId: 'editor-reports',
    permission: 'reports.read',
  },
  {
    route: '/editor/account',
    roles: EDITOR,
    title: 'My profile',
    summary: 'Your editor account details and contact information.',
    actions: [
      'Keep your contact details current.',
      'Restart the guided tour or open the Getting Started guide from the account menu (top right).',
    ],
    tourStepId: 'editor-profile',
  },

  // ── Admin console (also used by Developers) ────────────────────────────────
  {
    route: '/admin',
    roles: ADMIN,
    title: 'Admin overview',
    summary: 'The whole facility at a glance: projects, blocks and basements (Project → Block → Basement → Bay), live availability, the review queue and recent activity.',
    actions: [
      'Start here to see what needs attention today.',
      'Use the sidebar to move between projects, inventory, people and reporting.',
    ],
    tourStepId: 'admin-overview', developerTourStepId: 'developer-admin-console',
  },
  {
    route: '/admin/projects',
    roles: ADMIN,
    title: 'Projects, blocks and basements',
    summary: 'The structural backbone of BMP: residential projects, their blocks/towers and basement levels. Bays, residents and bookings all hang off this hierarchy.',
    actions: [
      'Create or edit a project, then its blocks, then basement levels.',
      'Set capacity and status per basement.',
    ],
    restrictions: 'Deleting or restructuring projects, blocks or basements affects everyone in them — double-check before confirming.',
    tourStepId: 'admin-projects', developerTourStepId: 'developer-admin-console',
    permission: 'projects.read',
  },
  {
    route: '/admin/inventory',
    roles: ADMIN,
    title: 'Parking inventory',
    summary: 'All parking bays per basement, plus the tools that maintain them: bulk import/export, manual overrides, layout references, the architectural layout importer and the 3D viewer.',
    actions: [
      'Add or edit bays individually, or bulk-import a basement’s bays.',
      'Upload an architectural drawing in the layout importer, review the reconstructed 3D bays against the original, map them to BMP records, then publish.',
      'Apply overrides (reserve, mark unavailable/available/occupied) with a note.',
    ],
    restrictions: 'Published mappings update the live board immediately. Unpublished imports and 3D reconstructions never change inventory until you publish them.',
    tourStepId: 'admin-inventory', developerTourStepId: 'developer-admin-console',
    permission: 'parking_inventory.read',
  },
  {
    route: '/admin/eligibility',
    roles: ADMIN,
    title: 'Parking eligibility',
    summary: 'Per-project entitlement rules: how many bays each home size (BHK) may hold, which residents can request parking, and whether requests are open.',
    actions: [
      'Set or adjust the BHK → bay-count policy for a project.',
      'Open or pause new requests for a project.',
    ],
    restrictions: 'Incorrect limits block eligible residents or allow more requests than intended — changes apply immediately and are audited.',
    tourStepId: 'admin-eligibility', developerTourStepId: 'developer-admin-console',
    permission: 'eligibility_rules.read',
  },
  {
    route: '/admin/bookings',
    roles: ADMIN,
    title: 'Booking requests',
    summary: 'The decision queue. Approving allots the bay and generates the allotment letter; rejecting frees the bay; reassigning moves an allocation to another bay.',
    actions: [
      'Review the resident, flat, bay and entitlement before deciding.',
      'Approve to allot and generate the letter, reject with a reason, or reassign to a suitable bay.',
      'Add review notes so the resident and team understand the decision.',
    ],
    restrictions: 'Decisions notify the resident and are recorded in the audit log. Confirm the bay and flat before approving or reassigning.',
    tourStepId: 'admin-bookings', developerTourStepId: 'developer-admin-console',
    permission: 'booking_requests.read',
  },
  {
    route: '/admin/customers',
    roles: ADMIN,
    title: 'Customers',
    summary: 'Resident accounts: contact details, flat and BHK, entitlement usage, allocations and documents.',
    actions: [
      'Look up a resident’s current parking and request history.',
      'Update BHK or contact details when they change.',
    ],
    tourStepId: 'admin-customers', developerTourStepId: 'developer-admin-console',
    permission: 'customers.read',
  },
  {
    route: '/admin/invitations',
    roles: ADMIN,
    title: 'Customer invitations',
    summary: 'Email invitations that register residents against the correct project, block and flat.',
    actions: [
      'Invite a resident, resend an invitation, or revoke one that should no longer be used.',
      'Track whether an invitation has been accepted.',
    ],
    tourStepId: 'admin-invitations', developerTourStepId: 'developer-admin-console',
    permission: 'customer_invitations.read',
  },
  {
    route: '/admin/team',
    roles: ADMIN,
    title: 'Team',
    summary: 'Staff accounts you manage here: Editor accounts and their status.',
    actions: [
      'Create Editor accounts and manage their activation.',
      'Review who has operational access.',
    ],
    restrictions: 'Admins can only create Editor accounts. Admin and Developer accounts must be created by a Developer.',
    tourStepId: 'admin-customers', developerTourStepId: 'developer-admin-console',
    permission: 'team.read',
  },
  {
    route: '/admin/reports',
    roles: ADMIN,
    title: 'Reports',
    summary: 'Occupancy, request and customer reporting across your projects — the evidence base for capacity and policy decisions.',
    actions: ['Review occupancy and demand trends.', 'Export reports where your permissions allow.'],
    tourStepId: 'admin-reports-audit', developerTourStepId: 'developer-admin-console',
    permission: 'reports.read',
  },
  {
    route: '/admin/audit-logs',
    roles: ADMIN,
    title: 'Audit logs',
    summary: 'The tamper-resistant record of sensitive actions: approvals, permission and settings changes, imports and exports.',
    actions: ['Search by action, user or period to investigate a change.', 'Use entries to confirm what happened before reporting an issue.'],
    tourStepId: 'admin-audit', developerTourStepId: 'developer-admin-console',
    permission: 'audit_logs.read',
  },
  {
    route: '/admin/messages',
    roles: ADMIN,
    title: 'Messages',
    summary: 'Enquiries submitted through the public landing page contact form.',
    actions: ['Read new enquiries and follow up outside BMP where needed.'],
    restrictions: 'Messages are enquiries only — they do not create resident accounts or parking requests.',
    permission: 'contact_messages.read',
  },
  {
    route: '/admin/settings',
    roles: ADMIN,
    title: 'Settings',
    summary: 'Operational controls: booking windows and holds, editor capabilities, notifications and email delivery.',
    actions: [
      'Adjust booking/hold rules and notification behaviour.',
      'Configure the email provider used for letters and updates.',
    ],
    restrictions: 'Changes apply to everyone immediately and are audited. Prefer small, deliberate adjustments.',
    tourStepId: 'admin-settings', developerTourStepId: 'developer-admin-console',
    permission: 'settings.read',
  },

  // ── Developer console ──────────────────────────────────────────────────────
  {
    route: '/developer',
    roles: DEVELOPER,
    title: 'Developer overview',
    summary: 'Platform control above the Admin console: all accounts, permissions, system configuration and health diagnostics.',
    actions: [
      'Start here for system status and recent sensitive activity.',
      'Use Users & roles and Permission management for access control.',
    ],
    tourStepId: 'developer-overview',
  },
  {
    route: '/developer/users',
    roles: DEVELOPER,
    title: 'Users and roles',
    summary: 'Every BMP account: role assignment, project/block scope, suspension and activation.',
    actions: [
      'Assign roles deliberately — the server enforces the new role immediately.',
      'Suspend accounts to block sign-in without deleting history.',
    ],
    restrictions: 'The Developer role is protected from ordinary role-management operations, and Developer permissions cannot be modified through the Permission Centre (the server rejects such changes).',
    tourStepId: 'developer-users',
    permission: 'users.read',
  },
  {
    route: '/developer/permissions',
    roles: DEVELOPER,
    title: 'Permission Management Centre',
    summary: 'Module × action permissions (read, create, update, delete, approve, export, configure…) for each role, plus presets and per-user overrides.',
    actions: [
      'Bulk-edit a role’s matrix or apply a preset.',
      'Set individual overrides only for genuine exceptions, and review them regularly.',
    ],
    restrictions: 'Widening a role affects every user with that role. Developer permissions are protected and cannot be changed here.',
    tourStepId: 'developer-permissions',
    permission: 'permissions.read',
  },
  {
    route: '/developer/health',
    roles: DEVELOPER,
    title: 'System health',
    summary: 'Diagnostics for email delivery, imports, storage mode, maintenance sweeps and configuration problems.',
    actions: [
      'Check failures here before users report them.',
      'Fix missing configuration (for example API keys) reported in diagnostics.',
    ],
    tourStepId: 'developer-health',
    permission: 'system_config.read',
  },
  {
    route: '/developer/settings',
    roles: DEVELOPER,
    title: 'System settings',
    summary: 'Global platform configuration: mailing, booking-policy defaults and system-wide toggles.',
    actions: ['Change global defaults deliberately — saves are audited and apply platform-wide.'],
    restrictions: 'Treat saves like production changes: they affect every project and user immediately.',
    tourStepId: 'developer-settings',
    permission: 'system_config.read',
  },
  {
    route: '/developer/audit-logs',
    roles: DEVELOPER,
    title: 'Audit logs',
    summary: 'The full, tamper-resistant record of sensitive actions across the platform, written server-side.',
    actions: ['Investigate permission, role and settings changes by user or period.'],
    permission: 'audit_logs.read',
  },
];

/** Workspace overview entry used when no page-specific entry matches. */
export function fallbackHelpForRole(role: Role): HelpEntry {
  const homeRoute = role === 'viewer' ? '/portal' : role === 'editor' ? '/editor' : role === 'developer' ? '/developer' : '/admin';
  const entry = HELP_ENTRIES.find((e) => e.route === homeRoute && e.roles.includes(role));
  // The overview entries above always exist for every role.
  return entry ?? HELP_ENTRIES[0];
}

function matchesRole(entry: HelpEntry, role: Role): boolean {
  return entry.roles.includes(role);
}

/**
 * Resolves the help entry for a pathname: longest route-prefix match among
 * entries the role may see (and whose permission the user holds). Booking
 * detail URLs therefore resolve to the bookings entry. Falls back to the
 * role’s workspace overview with `isFallback: true`.
 */
export function resolveHelp(
  pathname: string,
  role: Role,
  hasPermission: (permission: string) => boolean = () => true,
): ResolvedHelp {
  const visible = HELP_ENTRIES.filter(
    (entry) => matchesRole(entry, role) && (!entry.permission || hasPermission(entry.permission)),
  );
  let best: HelpEntry | null = null;
  for (const entry of visible) {
    if (pathname === entry.route || pathname.startsWith(`${entry.route}/`)) {
      if (!best || entry.route.length > best.route.length) best = entry;
    }
  }
  if (best) {
    const home = fallbackHelpForRole(role);
    // Resolving a longer path to the workspace overview (unknown sub-route,
    // or the page-specific entry was permission-filtered out) is a fallback.
    const isFallback = best.route === home.route && pathname !== home.route;
    return { entry: best, isFallback };
  }
  return { entry: fallbackHelpForRole(role), isFallback: true };
}

/** Tour step for an entry as seen by a role (developer override on admin pages). */
export function tourStepForRole(entry: HelpEntry, role: Role): string | undefined {
  if (role === 'developer' && entry.developerTourStepId) return entry.developerTourStepId;
  return entry.tourStepId;
}

/** Panel width for the help popover: never wider than the viewport allows. */
export function helpPanelWidth(viewportWidth: number): number {
  return Math.min(380, Math.max(0, viewportWidth - 24));
}
