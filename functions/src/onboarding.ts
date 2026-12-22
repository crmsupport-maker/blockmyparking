import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor } from './guards';
import { consumeRateLimit } from './rateLimit';
import {
  mergeOnboardingRoleState,
  normaliseOnboardingRoleState,
  validateOnboardingPatch,
  type OnboardingRoleState,
} from './onboardingProgress';
import { asRecord } from './validate';
import { notFound } from './errors';
import type { UserDoc } from './types';

/**
 * Persists the signed-in user's own onboarding progress on their profile
 * (`onboarding.byRole.<role>`). Progress is keyed by role so changing roles
 * starts the correct journey while preserving earlier progress. Only the
 * caller's own document and current role can be written; Firestore rules
 * deny all client writes to user profiles, so this callable is the sole path.
 */
export const saveOnboardingProgress = defineCallable<
  { role: string; reset?: boolean; started?: boolean; welcomeSeen?: boolean; currentStep?: number; currentStepId?: string | null; completedSteps?: string[]; skipped?: boolean; completed?: boolean; checklist?: Record<string, boolean>; checklistDismissed?: boolean },
  { onboarding: Record<string, unknown>; message: string }
>({ region: REGION }, async (request) => {
  const actor = await getActor(request);
  await consumeRateLimit(actor.uid, 'saveOnboardingProgress', 300, 3600);
  const { role, patch } = validateOnboardingPatch(asRecord(request.data, 'Onboarding progress'), actor.role);
  const now = Timestamp.now();
  const nowDate = now.toDate();

  const ref = db.collection('users').doc(actor.uid);
  const merged = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists) throw notFound('Your profile could not be found.');
    const current = snap.data() as UserDoc & { onboarding?: Record<string, unknown> };
    const stored = (current.onboarding ?? {}) as { byRole?: Record<string, unknown>; updatedAt?: unknown };
    const byRoleRaw = (stored.byRole ?? {}) as Record<string, unknown>;
    const existing = normaliseOnboardingRoleState(byRoleRaw[role]);
    const next: OnboardingRoleState = mergeOnboardingRoleState(existing, patch, nowDate);

    const serialise = (state: OnboardingRoleState) => ({
      startedAt: state.startedAt ? Timestamp.fromDate(state.startedAt) : null,
      welcomeSeen: state.welcomeSeen,
      currentStep: state.currentStep,
      currentStepId: state.currentStepId,
      completedSteps: state.completedSteps,
      skipped: state.skipped,
      completed: state.completed,
      checklist: state.checklist,
      checklistDismissed: state.checklistDismissed,
      updatedAt: state.updatedAt ? Timestamp.fromDate(state.updatedAt) : null,
    });
    const byRole: Record<string, unknown> = { ...byRoleRaw, [role]: serialise(next) };
    const onboarding = { byRole, updatedAt: now };
    tx.set(ref, { onboarding, updatedAt: now, updatedBy: actor.uid }, { merge: true });
    return onboarding;
  });

  return { onboarding: merged as unknown as Record<string, unknown>, message: 'Onboarding progress saved.' };
});
