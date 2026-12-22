import type { Role } from './config';
import { badRequest } from './errors';
import { asRecord } from './validate';

/**
 * Pure validation/merging for persisted onboarding progress.
 *
 * State is stored on the user's own document under `onboarding.byRole`, keyed
 * by role, so a role change starts the new role's journey without erasing the
 * previous one. The callable only ever writes the caller's own document and
 * only for the caller's current role (from their verified profile).
 */

export interface OnboardingRoleState {
  startedAt: Date | null;
  welcomeSeen: boolean;
  currentStep: number;
  currentStepId: string | null;
  completedSteps: string[];
  skipped: boolean;
  completed: boolean;
  checklist: Record<string, boolean>;
  checklistDismissed: boolean;
  updatedAt: Date | null;
}

export interface OnboardingPatch {
  reset?: boolean;
  started?: boolean;
  welcomeSeen?: boolean;
  currentStep?: number;
  currentStepId?: string | null;
  completedSteps?: string[];
  skipped?: boolean;
  completed?: boolean;
  checklist?: Record<string, boolean>;
  checklistDismissed?: boolean;
}

const ROLES: Role[] = ['viewer', 'editor', 'admin', 'developer'];
const STEP_ID = /^[a-z0-9][a-z0-9_-]{0,59}$/;
const MAX_COMPLETED_STEPS = 120;
const MAX_CHECKLIST_ITEMS = 60;
const MAX_CURRENT_STEP = 500;

export function emptyOnboardingRoleState(): OnboardingRoleState {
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

function optionalBool(record: Record<string, unknown>, key: string): boolean | undefined {
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw badRequest(`Onboarding ${key} must be true or false.`);
  return value;
}

function stepIdList(value: unknown): string[] {
  if (!Array.isArray(value)) throw badRequest('Completed steps must be a list.');
  if (value.length > MAX_COMPLETED_STEPS) throw badRequest(`At most ${MAX_COMPLETED_STEPS} completed steps can be stored.`);
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || !STEP_ID.test(entry)) throw badRequest('Completed step ids must be short kebab-case strings.');
    if (!out.includes(entry)) out.push(entry);
  }
  return out;
}

function checklistMap(value: unknown): Record<string, boolean> {
  const record = asRecord(value, 'Checklist');
  const entries = Object.entries(record);
  if (entries.length > MAX_CHECKLIST_ITEMS) throw badRequest(`At most ${MAX_CHECKLIST_ITEMS} checklist items can be stored.`);
  const out: Record<string, boolean> = {};
  for (const [key, entry] of entries) {
    if (!STEP_ID.test(key)) throw badRequest('Checklist keys must be short kebab-case strings.');
    if (typeof entry !== 'boolean') throw badRequest('Checklist values must be true or false.');
    out[key] = entry;
  }
  return out;
}

/**
 * Validates a client patch. `role` in the payload must be a real role; the
 * caller additionally checks it equals the actor's current profile role.
 */
export function validateOnboardingPatch(raw: unknown, actorRole: Role): { role: Role; patch: OnboardingPatch } {
  const record = asRecord(raw, 'Onboarding progress');
  const role = record.role;
  if (typeof role !== 'string' || !(ROLES as string[]).includes(role)) {
    throw badRequest('Onboarding role is invalid.');
  }
  if (role !== actorRole) {
    throw badRequest('Onboarding progress can only be saved for your current role.');
  }
  const patch: OnboardingPatch = {};
  const reset = optionalBool(record, 'reset');
  if (reset !== undefined) patch.reset = reset;
  for (const key of ['started', 'welcomeSeen', 'skipped', 'completed', 'checklistDismissed'] as const) {
    const value = optionalBool(record, key);
    if (value !== undefined) patch[key] = value;
  }
  if (record.currentStep !== undefined) {
    const step = Number(record.currentStep);
    if (!Number.isInteger(step) || step < 0 || step > MAX_CURRENT_STEP) {
      throw badRequest('Onboarding current step is out of range.');
    }
    patch.currentStep = step;
  }
  if (record.currentStepId !== undefined) {
    if (record.currentStepId !== null && (typeof record.currentStepId !== 'string' || !STEP_ID.test(record.currentStepId))) {
      throw badRequest('Onboarding current step id is invalid.');
    }
    patch.currentStepId = record.currentStepId as string | null;
  }
  if (record.completedSteps !== undefined) patch.completedSteps = stepIdList(record.completedSteps);
  if (record.checklist !== undefined) patch.checklist = checklistMap(record.checklist);
  return { role: role as Role, patch };
}

function toDate(value: unknown): Date | null {
  if (!value) return null;
  const maybe = value as { toDate?: () => Date };
  if (typeof maybe.toDate === 'function') {
    try {
      return maybe.toDate();
    } catch {
      return null;
    }
  }
  if (value instanceof Date) return value;
  return null;
}

/** Normalises whatever is stored (older/partial shapes) into a full state. */
export function normaliseOnboardingRoleState(raw: unknown): OnboardingRoleState {
  const base = emptyOnboardingRoleState();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base;
  const record = raw as Record<string, unknown>;
  base.startedAt = toDate(record.startedAt);
  base.updatedAt = toDate(record.updatedAt);
  base.welcomeSeen = record.welcomeSeen === true;
  base.skipped = record.skipped === true;
  base.completed = record.completed === true;
  base.checklistDismissed = record.checklistDismissed === true;
  base.currentStep = Number.isInteger(Number(record.currentStep)) ? Math.max(0, Number(record.currentStep)) : 0;
  base.currentStepId = typeof record.currentStepId === 'string' ? record.currentStepId : null;
  if (Array.isArray(record.completedSteps)) {
    base.completedSteps = [...new Set(record.completedSteps.filter((v): v is string => typeof v === 'string' && STEP_ID.test(v)))];
  }
  if (record.checklist && typeof record.checklist === 'object' && !Array.isArray(record.checklist)) {
    for (const [key, value] of Object.entries(record.checklist as Record<string, unknown>)) {
      if (STEP_ID.test(key) && typeof value === 'boolean') base.checklist[key] = value;
    }
  }
  return base;
}

/**
 * Merges a validated patch into a role's state. Completion/skip are sticky
 * (a later patch cannot silently un-complete them) except via an explicit
 * `reset` (the user's own "Restart Guided Tour"), which only resets
 * onboarding — never profile, settings, or operational data.
 */
export function mergeOnboardingRoleState(existing: OnboardingRoleState, patch: OnboardingPatch, now: Date): OnboardingRoleState {
  if (patch.reset) {
    return {
      startedAt: now,
      welcomeSeen: patch.welcomeSeen ?? false,
      currentStep: patch.currentStep ?? 0,
      currentStepId: patch.currentStepId ?? null,
      completedSteps: [],
      skipped: false,
      completed: false,
      // Verified checklist completions are operational progress, not tour
      // progress — restarting the tour must not erase them.
      checklist: { ...existing.checklist },
      checklistDismissed: existing.checklistDismissed,
      updatedAt: now,
    };
  }
  const next: OnboardingRoleState = { ...existing, checklist: { ...existing.checklist } };
  if (patch.started && !next.startedAt) next.startedAt = now;
  if (patch.welcomeSeen !== undefined) next.welcomeSeen = existing.welcomeSeen || patch.welcomeSeen;
  if (patch.currentStep !== undefined) next.currentStep = patch.currentStep;
  if (patch.currentStepId !== undefined) next.currentStepId = patch.currentStepId;
  if (patch.completedSteps) {
    next.completedSteps = [...new Set([...existing.completedSteps, ...patch.completedSteps])].slice(0, MAX_COMPLETED_STEPS);
  }
  if (patch.skipped) next.skipped = true;
  if (patch.completed) next.completed = true;
  if (patch.checklist) {
    // Checklist flags are sticky-true: verified completion is never revoked
    // by a later partial patch.
    for (const [key, value] of Object.entries(patch.checklist)) {
      next.checklist[key] = value || existing.checklist[key] === true ? true : value;
    }
  }
  if (patch.checklistDismissed !== undefined) next.checklistDismissed = patch.checklistDismissed;
  next.updatedAt = now;
  return next;
}
