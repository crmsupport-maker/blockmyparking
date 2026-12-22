import { describe, expect, it } from 'vitest';
import {
  emptyOnboardingRoleState,
  mergeOnboardingRoleState,
  normaliseOnboardingRoleState,
  validateOnboardingPatch,
} from '../../functions/src/onboardingProgress';

const NOW = new Date('2026-01-01T00:00:00Z');

describe('onboarding patch validation', () => {
  it('accepts a well-formed patch for the actor role', () => {
    const { role, patch } = validateOnboardingPatch(
      { role: 'viewer', started: true, currentStep: 3, currentStepId: 'viewer-board', completedSteps: ['viewer-dashboard'], checklist: { 'viewer-viewed-board': true } },
      'viewer',
    );
    expect(role).toBe('viewer');
    expect(patch).toMatchObject({ started: true, currentStep: 3, currentStepId: 'viewer-board' });
    expect(patch.completedSteps).toEqual(['viewer-dashboard']);
  });

  it('rejects saving for a different role than the actor', () => {
    expect(() => validateOnboardingPatch({ role: 'admin' }, 'viewer')).toThrow(/current role/);
    expect(() => validateOnboardingPatch({ role: 'superuser' }, 'viewer')).toThrow(/invalid/);
    expect(() => validateOnboardingPatch({}, 'viewer')).toThrow(/invalid/);
  });

  it('rejects malformed steps and checklist values', () => {
    expect(() => validateOnboardingPatch({ role: 'viewer', currentStep: -1 }, 'viewer')).toThrow(/range/);
    expect(() => validateOnboardingPatch({ role: 'viewer', currentStep: 1.5 }, 'viewer')).toThrow(/range/);
    expect(() => validateOnboardingPatch({ role: 'viewer', completedSteps: ['Bad Step!'] }, 'viewer')).toThrow(/kebab/);
    expect(() => validateOnboardingPatch({ role: 'viewer', completedSteps: 'nope' }, 'viewer')).toThrow(/list/);
    expect(() => validateOnboardingPatch({ role: 'viewer', checklist: { ok: 'yes' } }, 'viewer')).toThrow(/true or false/);
    expect(() => validateOnboardingPatch({ role: 'viewer', skipped: 'yes' }, 'viewer')).toThrow(/true or false/);
  });

  it('de-duplicates completed steps', () => {
    const { patch } = validateOnboardingPatch({ role: 'admin', completedSteps: ['a-step', 'a-step', 'b-step'] }, 'admin');
    expect(patch.completedSteps).toEqual(['a-step', 'b-step']);
  });
});

describe('onboarding merge semantics', () => {
  it('records start once and unions completed steps', () => {
    const first = mergeOnboardingRoleState(emptyOnboardingRoleState(), { started: true, completedSteps: ['s1'] }, NOW);
    expect(first.startedAt).toEqual(NOW);
    const later = new Date('2026-01-02T00:00:00Z');
    const second = mergeOnboardingRoleState(first, { started: true, completedSteps: ['s1', 's2'] }, later);
    expect(second.startedAt).toEqual(NOW);
    expect(second.completedSteps).toEqual(['s1', 's2']);
    expect(second.updatedAt).toEqual(later);
  });

  it('keeps completion and skip sticky against later patches', () => {
    const base = mergeOnboardingRoleState(emptyOnboardingRoleState(), { completed: true, skipped: true }, NOW);
    const next = mergeOnboardingRoleState(base, { completed: false, skipped: false, currentStep: 0 }, NOW);
    expect(next.completed).toBe(true);
    expect(next.skipped).toBe(true);
  });

  it('reset clears tour progress but preserves verified checklist completion', () => {
    const base = mergeOnboardingRoleState(
      emptyOnboardingRoleState(),
      { started: true, completed: true, completedSteps: ['s1'], checklist: { 'viewer-submitted-request': true } },
      NOW,
    );
    const reset = mergeOnboardingRoleState(base, { reset: true, welcomeSeen: true }, NOW);
    expect(reset.completed).toBe(false);
    expect(reset.skipped).toBe(false);
    expect(reset.completedSteps).toEqual([]);
    expect(reset.welcomeSeen).toBe(true);
    expect(reset.checklist).toEqual({ 'viewer-submitted-request': true });
  });

  it('never un-verifies a checklist item in a later partial patch', () => {
    const base = mergeOnboardingRoleState(emptyOnboardingRoleState(), { checklist: { done: true } }, NOW);
    const next = mergeOnboardingRoleState(base, { checklist: { done: false, other: true } }, NOW);
    expect(next.checklist).toEqual({ done: true, other: true });
  });

  it('normalises partial/garbage stored state safely', () => {
    expect(normaliseOnboardingRoleState(null)).toEqual(emptyOnboardingRoleState());
    expect(normaliseOnboardingRoleState('junk')).toEqual(emptyOnboardingRoleState());
    const state = normaliseOnboardingRoleState({
      startedAt: { toDate: () => NOW },
      currentStep: 'nope',
      completedSteps: ['ok-step', 42, 'Bad Step'],
      checklist: { good: true, bad: 'yes' },
    });
    expect(state.startedAt).toEqual(NOW);
    expect(state.currentStep).toBe(0);
    expect(state.completedSteps).toEqual(['ok-step']);
    expect(state.checklist).toEqual({ good: true });
  });
});
