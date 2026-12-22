import { describe, expect, it } from 'vitest';
import {
  CHECKLISTS,
  computeTooltipPosition,
  deriveOnboardingLaunch,
  emptyRoleState,
  estimateMinutes,
  evaluateChecklist,
  normaliseOnboarding,
  sectionsForRole,
  stepsForRole,
  type ChecklistSignals,
} from '../../src/lib/onboardingSteps';
import type { Role } from '../../src/types';

const noPerms = () => false;
const allPerms = () => true;

const emptySignals: ChecklistSignals = { visitedRoutes: [], anyBooking: false, anyAvailable: false, hasAllocation: false };

describe('first-login launch derivation', () => {
  it('shows a fresh welcome when the role has no onboarding state', () => {
    const doc = normaliseOnboarding(null);
    expect(deriveOnboardingLaunch(doc, 'viewer')).toBe('fresh');
    expect(deriveOnboardingLaunch(doc, 'admin')).toBe('fresh');
  });

  it('does not show onboarding again after completion or skip (existing users)', () => {
    const doc = normaliseOnboarding({
      byRole: {
        viewer: { startedAt: 1, completed: true },
        editor: { startedAt: 1, skipped: true },
      },
    });
    expect(deriveOnboardingLaunch(doc, 'viewer')).toBeNull();
    expect(deriveOnboardingLaunch(doc, 'editor')).toBeNull();
  });

  it('offers resume after an interrupted tour', () => {
    const doc = normaliseOnboarding({
      byRole: { admin: { startedAt: 1, welcomeSeen: true, currentStep: 4, completedSteps: ['admin-overview'] } },
    });
    expect(deriveOnboardingLaunch(doc, 'admin')).toBe('resume');
  });

  it('role change triggers the new role journey while preserving the old one', () => {
    const doc = normaliseOnboarding({
      byRole: { viewer: { startedAt: 1, completed: true } },
    });
    // Viewer finished, but as an Admin (new role) the journey starts fresh.
    expect(deriveOnboardingLaunch(doc, 'admin')).toBe('fresh');
    expect(doc.byRole.viewer?.completed).toBe(true);
  });

  it('normalises timestamps in stored state', () => {
    const doc = normaliseOnboarding({
      byRole: {
        viewer: {
          startedAt: { seconds: 1700000000, toMillis: () => 1700000000000, toDate: () => new Date(1700000000000) },
        },
      },
      updatedAt: 1700000100000,
    });
    expect(doc.byRole.viewer?.startedAt).toBe(1700000000000);
    expect(doc.updatedAt).toBe(1700000100000);
  });
});

describe('role-specific steps', () => {
  it('gives every role a real journey on real routes', () => {
    const allowedPrefixes: Record<Role, string[]> = {
      viewer: ['/portal'],
      editor: ['/editor'],
      admin: ['/admin'],
      developer: ['/developer', '/admin'],
    };
    for (const role of ['viewer', 'editor', 'admin', 'developer'] as Role[]) {
      const steps = stepsForRole(role, allPerms);
      expect(steps.length).toBeGreaterThanOrEqual(7);
      for (const step of steps) {
        expect(step.title).toBeTruthy();
        expect(step.body.length).toBeGreaterThan(20);
        expect(step.selector).toBeTruthy();
        expect(allowedPrefixes[role].some((p) => step.route === p || step.route.startsWith(`${p}/`))).toBe(true);
      }
      const ids = steps.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('covers the required viewer topics', () => {
    const ids = stepsForRole('viewer', allPerms).map((s) => s.id);
    for (const id of ['viewer-dashboard', 'viewer-board', 'viewer-select', 'viewer-my-requests', 'viewer-allocation', 'viewer-documents', 'viewer-notifications', 'viewer-profile']) {
      expect(ids).toContain(id);
    }
  });

  it('covers admin decisions and warns about consequences', () => {
    const admin = stepsForRole('admin', allPerms);
    const bookings = admin.find((s) => s.id === 'admin-bookings');
    expect(bookings?.body).toMatch(/Approving/);
    expect(bookings?.body).toMatch(/Rejecting/);
    expect(admin.map((s) => s.id)).toEqual(
      expect.arrayContaining(['admin-projects', 'admin-inventory', 'admin-eligibility', 'admin-invitations', 'admin-bookings', 'admin-settings']),
    );
  });

  it('explains developer protected permissions', () => {
    const step = stepsForRole('developer', allPerms).find((s) => s.id === 'developer-protected');
    expect(step?.body).toMatch(/cannot be modified/i);
    expect(step?.body).toMatch(/server rejects/i);
  });

  it('hides permission-gated steps the user cannot access (editor restrictions)', () => {
    const restricted = stepsForRole('editor', noPerms).map((s) => s.id);
    expect(restricted).not.toContain('editor-reports');
    expect(restricted).not.toContain('editor-inventory');
    expect(restricted).toContain('editor-overview');

    const withReports = stepsForRole('editor', (p) => p === 'reports.read').map((s) => s.id);
    expect(withReports).toContain('editor-reports');
    expect(withReports).not.toContain('editor-inventory');
  });

  it('groups steps into short sections that sum to the full journey', () => {
    const sections = sectionsForRole('admin', allPerms);
    expect(sections.length).toBeGreaterThanOrEqual(3);
    expect(sections.reduce((sum, s) => sum + s.steps.length, 0)).toBe(stepsForRole('admin', allPerms).length);
  });

  it('estimates duration conservatively', () => {
    expect(estimateMinutes(1)).toBe(1);
    expect(estimateMinutes(10)).toBe(3);
  });
});

describe('checklist verification from real state', () => {
  it('marks items only when their signal is satisfied', () => {
    const visited = evaluateChecklist('viewer', { ...emptySignals, visitedRoutes: ['/portal/find'] });
    expect(visited['viewer-viewed-board']).toBe(true);
    expect(visited['viewer-submitted-request']).toBeUndefined();
    expect(visited['viewer-saw-available']).toBeUndefined();

    const active = evaluateChecklist('viewer', {
      visitedRoutes: ['/portal/find', '/portal/bookings'],
      anyBooking: true,
      anyAvailable: true,
      hasAllocation: true,
    });
    expect(active['viewer-submitted-request']).toBe(true);
    expect(active['viewer-saw-available']).toBe(true);
    expect(active['viewer-has-allocation']).toBe(true);
    expect(active['viewer-checked-status']).toBe(true);
  });

  it('never revokes a previously verified completion', () => {
    const previous = { 'viewer-submitted-request': true };
    const next = evaluateChecklist('viewer', emptySignals, previous);
    expect(next['viewer-submitted-request']).toBe(true);
  });

  it('staff checklists verify by actual page visits', () => {
    const admin = evaluateChecklist('admin', { ...emptySignals, visitedRoutes: ['/admin/inventory', '/admin/bookings'] });
    expect(admin['admin-checked-inventory']).toBe(true);
    expect(admin['admin-reviewed-queue']).toBe(true);
    expect(admin['admin-reviewed-projects']).toBeUndefined();
    expect(Object.keys(admin)).toEqual(expect.arrayContaining(CHECKLISTS.admin.map((i) => i.id).filter((id) => admin[id])));
  });
});

describe('tour tooltip positioning', () => {
  const viewport = { width: 1280, height: 800 };

  it('places the panel below the target when there is room', () => {
    const pos = computeTooltipPosition({ top: 100, left: 200, width: 180, height: 44 }, 220, viewport);
    expect(pos.placement).toBe('below');
    expect(pos.top).toBe(100 + 44 + 14);
    expect(pos.left + pos.width).toBeLessThanOrEqual(viewport.width - 12);
  });

  it('flips above when below does not fit', () => {
    const pos = computeTooltipPosition({ top: 700, left: 200, width: 180, height: 44 }, 220, viewport);
    expect(pos.placement).toBe('above');
    expect(pos.top).toBeGreaterThanOrEqual(12);
  });

  it('clamps inside the viewport near the right edge', () => {
    const pos = computeTooltipPosition({ top: 100, left: 1200, width: 60, height: 40 }, 200, viewport);
    expect(pos.left).toBeLessThanOrEqual(viewport.width - pos.width - 12);
    expect(pos.left).toBeGreaterThanOrEqual(12);
  });

  it('uses a bottom sheet on mobile widths', () => {
    const pos = computeTooltipPosition({ top: 100, left: 20, width: 100, height: 40 }, 240, { width: 390, height: 844 });
    expect(pos.placement).toBe('bottom-sheet');
    expect(pos.left).toBe(12);
    expect(pos.width).toBe(390 - 24);
    expect(pos.top + 240).toBeLessThanOrEqual(844 - 12);
  });

  it('centres the panel when there is no target (missing element)', () => {
    const pos = computeTooltipPosition(null, 240, viewport);
    expect(pos.placement).toBe('center');
    expect(pos.left).toBeGreaterThan(0);
    expect(pos.top).toBeGreaterThan(0);
  });
});

describe('state normalisation robustness', () => {
  it('handles missing and malformed onboarding values', () => {
    expect(normaliseOnboarding(undefined).byRole).toEqual({});
    expect(normaliseOnboarding('junk').byRole).toEqual({});
    expect(normaliseOnboarding({ byRole: { viewer: 'junk' } }).byRole.viewer).toBeUndefined();
    const state = normaliseOnboarding({ byRole: { viewer: { currentStep: 'x', completedSteps: [1, 'ok'] } } });
    expect(state.byRole.viewer?.currentStep).toBe(0);
    expect(state.byRole.viewer?.completedSteps).toEqual(['ok']);
    expect(emptyRoleState().completed).toBe(false);
  });
});
