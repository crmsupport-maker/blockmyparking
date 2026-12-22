import { describe, expect, it } from 'vitest';
import { HELP_ENTRIES, helpPanelWidth, resolveHelp, tourStepForRole } from '../../src/lib/helpContent';
import { stepsForRole } from '../../src/lib/onboardingSteps';
import type { Role } from '../../src/types';

const allPerms = () => true;
const noPerms = () => false;

/** Every authenticated route in src/App.tsx. */
const AUTH_ROUTES: { path: string; roles: Role[] }[] = [
  { path: '/portal', roles: ['viewer'] },
  { path: '/portal/find', roles: ['viewer'] },
  { path: '/portal/bookings', roles: ['viewer'] },
  { path: '/portal/documents', roles: ['viewer'] },
  { path: '/portal/notifications', roles: ['viewer'] },
  { path: '/portal/profile', roles: ['viewer'] },
  { path: '/editor', roles: ['editor'] },
  { path: '/editor/bookings', roles: ['editor'] },
  { path: '/editor/inventory', roles: ['editor'] },
  { path: '/editor/customers', roles: ['editor'] },
  { path: '/editor/reports', roles: ['editor'] },
  { path: '/editor/account', roles: ['editor'] },
  { path: '/admin', roles: ['admin', 'developer'] },
  { path: '/admin/bookings', roles: ['admin', 'developer'] },
  { path: '/admin/inventory', roles: ['admin', 'developer'] },
  { path: '/admin/projects', roles: ['admin', 'developer'] },
  { path: '/admin/eligibility', roles: ['admin', 'developer'] },
  { path: '/admin/customers', roles: ['admin', 'developer'] },
  { path: '/admin/invitations', roles: ['admin', 'developer'] },
  { path: '/admin/team', roles: ['admin', 'developer'] },
  { path: '/admin/reports', roles: ['admin', 'developer'] },
  { path: '/admin/audit-logs', roles: ['admin', 'developer'] },
  { path: '/admin/messages', roles: ['admin', 'developer'] },
  { path: '/admin/settings', roles: ['admin', 'developer'] },
  { path: '/developer', roles: ['developer'] },
  { path: '/developer/users', roles: ['developer'] },
  { path: '/developer/permissions', roles: ['developer'] },
  { path: '/developer/health', roles: ['developer'] },
  { path: '/developer/settings', roles: ['developer'] },
  { path: '/developer/audit-logs', roles: ['developer'] },
];

describe('route → help resolution', () => {
  it('resolves an exact dedicated entry for every authenticated route', () => {
    for (const { path, roles } of AUTH_ROUTES) {
      for (const role of roles) {
        const resolved = resolveHelp(path, role, allPerms);
        expect(resolved.isFallback, `${role} ${path}`).toBe(false);
        expect(resolved.entry.route).toBe(path);
        expect(resolved.entry.title).toBeTruthy();
        expect(resolved.entry.summary.length).toBeGreaterThan(20);
        expect(resolved.entry.actions.length).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('resolves detail/nested routes to the closest parent entry (longest prefix)', () => {
    expect(resolveHelp('/portal/bookings/BMP-2026-000001', 'viewer', allPerms).entry.route).toBe('/portal/bookings');
    expect(resolveHelp('/admin/bookings', 'admin', allPerms).entry.route).toBe('/admin/bookings');
    expect(resolveHelp('/admin', 'admin', allPerms).entry.route).toBe('/admin');
    expect(resolveHelp('/developer/permissions', 'developer', allPerms).entry.route).toBe('/developer/permissions');
  });

  it('falls back to the role workspace overview for unknown routes', () => {
    const viewer = resolveHelp('/portal/some/future/page', 'viewer', allPerms);
    expect(viewer.entry.route).toBe('/portal');

    const unknown = resolveHelp('/totally/unknown', 'editor', allPerms);
    expect(unknown.isFallback).toBe(true);
    expect(unknown.entry.route).toBe('/editor');
  });

  it('never exposes another role’s page help', () => {
    // A viewer must not receive admin/editor/developer content.
    const viewerOnAdmin = resolveHelp('/admin/bookings', 'viewer', allPerms);
    expect(viewerOnAdmin.isFallback).toBe(true);
    expect(viewerOnAdmin.entry.roles).toContain('viewer');

    const editorOnAdmin = resolveHelp('/admin/settings', 'editor', allPerms);
    expect(editorOnAdmin.entry.roles).toContain('editor');

    const adminOnDeveloper = resolveHelp('/developer/permissions', 'admin', allPerms);
    expect(adminOnDeveloper.isFallback).toBe(true);
    expect(adminOnDeveloper.entry.roles).toContain('admin');
  });

  it('developers see admin-console help on /admin routes', () => {
    const resolved = resolveHelp('/admin/bookings', 'developer', allPerms);
    expect(resolved.entry.route).toBe('/admin/bookings');
    expect(resolved.isFallback).toBe(false);
  });
});

describe('permission-aware help content', () => {
  it('hides permission-gated entries and falls back to the overview', () => {
    const restricted = resolveHelp('/editor/reports', 'editor', noPerms);
    expect(restricted.entry.route).toBe('/editor');
    expect(restricted.isFallback).toBe(true);

    const granted = resolveHelp('/editor/reports', 'editor', (p) => p === 'reports.read');
    expect(granted.entry.route).toBe('/editor/reports');
    expect(granted.isFallback).toBe(false);
  });

  it('flags role restrictions where they matter', () => {
    const editorBookings = resolveHelp('/editor/bookings', 'editor', allPerms).entry;
    expect(editorBookings.restrictions).toMatch(/Admin/);
    expect(editorBookings.restrictions).toMatch(/cannot approve/i);

    const developerUsers = resolveHelp('/developer/users', 'developer', allPerms).entry;
    expect(developerUsers.restrictions).toMatch(/protected/i);
  });

  it('never describes restricted actions as available to editors', () => {
    const editorEntries = HELP_ENTRIES.filter((e) => e.roles.includes('editor'));
    for (const entry of editorEntries) {
      expect(entry.actions.join(' ')).not.toMatch(/\bapprove a request\b/i);
    }
  });
});

describe('guided-tour deep-linking', () => {
  it('every tourStepId exists in that role’s onboarding journey', () => {
    for (const entry of HELP_ENTRIES) {
      for (const role of entry.roles) {
        const stepId = tourStepForRole(entry, role);
        if (!stepId) continue;
        const stepIds = stepsForRole(role, allPerms).map((s) => s.id);
        expect(stepIds, `${entry.route} (${role}) -> ${stepId}`).toContain(stepId);
      }
    }
  });

  it('developers deep-link admin pages to the operations-console step', () => {
    const entry = resolveHelp('/admin/bookings', 'developer', allPerms).entry;
    expect(tourStepForRole(entry, 'developer')).toBe('developer-admin-console');
    expect(tourStepForRole(entry, 'admin')).toBe('admin-bookings');
  });

  it('most pages deep-link to a tour section; the rest point at the guide', () => {
    const withTour = HELP_ENTRIES.filter((e) => e.tourStepId);
    expect(withTour.length).toBeGreaterThanOrEqual(HELP_ENTRIES.length - 4);
    // Pages without a dedicated step (e.g. messages, developer audit) have no tourStepId,
    // so the panel offers the Getting Started guide instead — verified by entry shape.
    const withoutTour = HELP_ENTRIES.filter((e) => !tourStepForRole(e, e.roles[0]));
    for (const entry of withoutTour) {
      expect(entry.summary.length).toBeGreaterThan(20);
    }
  });

  it('overview pages deep-link to the first tour step of their journey', () => {
    expect(resolveHelp('/portal', 'viewer', allPerms).entry.tourStepId).toBe('viewer-dashboard');
    expect(resolveHelp('/admin', 'admin', allPerms).entry.tourStepId).toBe('admin-overview');
    expect(resolveHelp('/developer', 'developer', allPerms).entry.tourStepId).toBe('developer-overview');
    expect(resolveHelp('/editor', 'editor', allPerms).entry.tourStepId).toBe('editor-overview');
  });
});

describe('responsive panel sizing', () => {
  it('caps width on desktop and shrinks on mobile', () => {
    expect(helpPanelWidth(1400)).toBe(380);
    expect(helpPanelWidth(768)).toBe(380);
    expect(helpPanelWidth(390)).toBe(366);
    expect(helpPanelWidth(320)).toBe(296);
    expect(helpPanelWidth(320)).toBeLessThan(320);
  });
});
