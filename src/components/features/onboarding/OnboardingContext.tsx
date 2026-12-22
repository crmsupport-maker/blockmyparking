import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import { useMyBookings } from '@/hooks/useBookings';
import { useBlockSlots } from '@/hooks/useSlots';
import { api } from '@/lib/api';
import { ALLOCATED_BOOKING_STATUSES } from '@/lib/constants';
import {
  CHECKLISTS,
  deriveOnboardingLaunch,
  emptyRoleState,
  evaluateChecklist,
  normaliseOnboarding,
  sectionsForRole,
  stepsForRole,
  type ChecklistSignals,
} from '@/lib/onboardingSteps';
import type { OnboardingDoc, OnboardingRoleState, Role } from '@/types';
import { TourOverlay } from './TourOverlay';
import { ChecklistCard, GuideModal, WelcomeModal } from './OnboardingSurfaces';

/**
 * First-login onboarding: welcome screen, role-specific guided tour and a
 * verified getting-started checklist. Progress lives server-side on the
 * user's profile (`onboarding.byRole.<role>`) via `saveOnboardingProgress`,
 * so it survives logout/refresh and follows the user across devices. A role
 * change loads that role's (empty) state — previous progress is preserved.
 */

interface OnboardingPatch {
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

interface OnboardingContextValue {
  restartTour: () => void;
  openGuide: () => void;
  startTour: () => void;
  /** Deep-link into the tour at a specific step (used by contextual help). */
  startTourAtStep: (stepId: string) => void;
  tourActive: boolean;
  checklistItems: { item: (typeof CHECKLISTS)[Role][number]; done: boolean }[];
  tourPending: boolean;
  checklistDismissed: boolean;
  dismissChecklist: () => void;
}

const OnboardingContext = createContext<OnboardingContextValue | null>(null);

export function useOnboarding(): OnboardingContextValue {
  const ctx = useContext(OnboardingContext);
  if (!ctx) throw new Error('useOnboarding must be used inside <OnboardingProvider>');
  return ctx;
}

function applyLocalPatch(existing: OnboardingRoleState, patch: OnboardingPatch): OnboardingRoleState {
  const now = Date.now();
  if (patch.reset) {
    return {
      ...emptyRoleState(),
      startedAt: now,
      welcomeSeen: patch.welcomeSeen ?? false,
      currentStep: patch.currentStep ?? 0,
      currentStepId: patch.currentStepId ?? null,
      checklist: { ...existing.checklist },
      checklistDismissed: existing.checklistDismissed,
      updatedAt: now,
    };
  }
  const next: OnboardingRoleState = { ...existing, checklist: { ...existing.checklist }, completedSteps: [...existing.completedSteps] };
  if (patch.started && !next.startedAt) next.startedAt = now;
  if (patch.welcomeSeen) next.welcomeSeen = true;
  if (patch.currentStep !== undefined) next.currentStep = patch.currentStep;
  if (patch.currentStepId !== undefined) next.currentStepId = patch.currentStepId;
  if (patch.completedSteps) next.completedSteps = [...new Set([...next.completedSteps, ...patch.completedSteps])];
  if (patch.skipped) next.skipped = true;
  if (patch.completed) next.completed = true;
  if (patch.checklist) {
    for (const [key, value] of Object.entries(patch.checklist)) {
      next.checklist[key] = value || existing.checklist[key] === true ? true : value;
    }
  }
  if (patch.checklistDismissed !== undefined) next.checklistDismissed = patch.checklistDismissed;
  next.updatedAt = now;
  return next;
}

export function OnboardingProvider({ children }: { children: ReactNode }) {
  const { profile, role, hasPerm } = useAuth();
  const location = useLocation();
  const uid = profile?.uid ?? null;

  const [docState, setDocState] = useState<OnboardingDoc>({ byRole: {}, updatedAt: null });
  const [welcomeOpen, setWelcomeOpen] = useState(false);
  const [welcomeMode, setWelcomeMode] = useState<'fresh' | 'resume'>('fresh');
  const [guideOpen, setGuideOpen] = useState(false);
  const [tourIndex, setTourIndex] = useState<number | null>(null);
  const [sessionVisited, setSessionVisited] = useState<string[]>([]);
  const launchedForRef = useRef<string | null>(null);
  const profileRef = useRef(profile);
  profileRef.current = profile;

  const roleState: OnboardingRoleState = (role ? docState.byRole[role] : undefined) ?? emptyRoleState();
  const steps = useMemo(
    () => (role ? stepsForRole(role, (permission) => hasPerm(permission)) : []),
    // hasPerm identity changes each render; recompute when role/user changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [role, uid],
  );
  const tourActive = tourIndex !== null && steps.length > 0;
  const tourStep = tourActive ? steps[Math.min(tourIndex, steps.length - 1)] : null;

  // Real-state signals for checklist verification.
  const { bookings } = useMyBookings(role === 'viewer' ? uid : null, role === 'viewer');
  const { slots } = useBlockSlots(role === 'viewer' ? profile?.projectId : null, role === 'viewer' ? profile?.blockId : null, role === 'viewer');

  const signals: ChecklistSignals = useMemo(() => {
    const persistedRoutes = role
      ? CHECKLISTS[role]
          .filter((item) => item.signal.kind === 'route' && roleState.checklist[item.id])
          .map((item) => (item.signal as { path: string }).path)
      : [];
    return {
      visitedRoutes: [...new Set([...persistedRoutes, ...sessionVisited])],
      anyBooking: bookings.length > 0,
      anyAvailable: slots.some((s) => s.status === 'available'),
      hasAllocation:
        (profile?.allocatedSlotCount ?? 0) > 0 ||
        bookings.some((b) => (ALLOCATED_BOOKING_STATUSES as readonly string[]).includes(b.status)),
    };
  }, [role, roleState.checklist, sessionVisited, bookings, slots, profile?.allocatedSlotCount]);

  const checklist = useMemo(
    () => (role ? evaluateChecklist(role, signals, roleState.checklist) : {}),
    [role, signals, roleState.checklist],
  );
  const checklistItems = useMemo(
    () => (role ? CHECKLISTS[role].map((item) => ({ item, done: checklist[item.id] === true })) : []),
    [role, checklist],
  );

  const persist = useCallback(
    async (patch: OnboardingPatch) => {
      if (!role) return;
      try {
        const res = await api.saveOnboardingProgress({ role, ...patch });
        setDocState(normaliseOnboarding(res.onboarding));
      } catch {
        // Keep the optimistic local state; the next save re-syncs with the server.
      }
    },
    [role],
  );

  const applyPatch = useCallback(
    (patch: OnboardingPatch) => {
      if (!role) return;
      setDocState((prev) => {
        const current = prev.byRole[role] ?? emptyRoleState();
        return { ...prev, byRole: { ...prev.byRole, [role]: applyLocalPatch(current, patch) } };
      });
      void persist(patch);
    },
    [role, persist],
  );

  // First-login detection: once per uid+role, from the persisted state.
  useEffect(() => {
    if (!uid || !role) return;
    const key = `${uid}:${role}`;
    if (launchedForRef.current === key) return;
    launchedForRef.current = key;
    const loaded = normaliseOnboarding(profileRef.current?.onboarding);
    setDocState(loaded);
    const launch = deriveOnboardingLaunch(loaded, role);
    if (launch) {
      setWelcomeMode(launch);
      setWelcomeOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, role]);

  // Track real route visits for checklist verification.
  useEffect(() => {
    setSessionVisited((prev) => (prev.includes(location.pathname) ? prev : [...prev, location.pathname]));
  }, [location.pathname]);

  // Persist newly verified checklist completions (never merely from viewing the tour).
  useEffect(() => {
    if (!role || !uid) return;
    const changed = Object.entries(checklist).some(([key, value]) => value && !roleState.checklist[key]);
    if (!changed) return;
    applyPatch({ checklist });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checklist]);

  const startTourAtIndex = useCallback(
    (index: number, reset: boolean) => {
      if (!role || steps.length === 0) return;
      const clamped = Math.max(0, Math.min(index, steps.length - 1));
      const step = steps[clamped];
      setGuideOpen(false);
      setWelcomeOpen(false);
      setTourIndex(clamped);
      if (reset) {
        applyPatch({ reset: true, started: true, welcomeSeen: true, currentStep: clamped, currentStepId: step.id });
      } else {
        applyPatch({ started: true, welcomeSeen: true, currentStep: clamped, currentStepId: step.id });
      }
    },
    [role, steps, applyPatch],
  );

  const startTour = useCallback(() => {
    const resumeIndex = roleState.currentStepId
      ? steps.findIndex((s) => s.id === roleState.currentStepId)
      : roleState.currentStep;
    startTourAtIndex(resumeIndex >= 0 ? resumeIndex : 0, false);
  }, [roleState.currentStep, roleState.currentStepId, startTourAtIndex, steps]);

  const startTourAtStep = useCallback(
    (stepId: string) => {
      const index = steps.findIndex((s) => s.id === stepId);
      if (index < 0) {
        // Step not available to this user (permission-filtered): guide instead of guessing.
        setGuideOpen(true);
        return;
      }
      startTourAtIndex(index, roleState.skipped || roleState.completed);
    },
    [steps, startTourAtIndex, roleState.skipped, roleState.completed],
  );

  const handleNext = useCallback(() => {
    if (tourIndex === null || !tourStep) return;
    if (tourIndex >= steps.length - 1) {
      applyPatch({
        welcomeSeen: true,
        completed: true,
        completedSteps: steps.map((s) => s.id),
        currentStep: tourIndex,
        currentStepId: tourStep.id,
      });
      setTourIndex(null);
      return;
    }
    const next = steps[tourIndex + 1];
    applyPatch({
      completedSteps: [tourStep.id],
      currentStep: tourIndex + 1,
      currentStepId: next.id,
    });
    setTourIndex(tourIndex + 1);
  }, [tourIndex, tourStep, steps, applyPatch]);

  const handleBack = useCallback(() => {
    if (tourIndex === null || tourIndex === 0) return;
    const prev = steps[tourIndex - 1];
    applyPatch({ currentStep: tourIndex - 1, currentStepId: prev.id });
    setTourIndex(tourIndex - 1);
  }, [tourIndex, steps, applyPatch]);

  const handleExit = useCallback(() => {
    if (tourIndex !== null && tourStep) {
      applyPatch({ currentStep: tourIndex, currentStepId: tourStep.id });
    }
    setTourIndex(null);
  }, [tourIndex, tourStep, applyPatch]);

  const handleSkip = useCallback(() => {
    applyPatch({ skipped: true, welcomeSeen: true });
    setWelcomeOpen(false);
    setTourIndex(null);
  }, [applyPatch]);

  const restartTour = useCallback(() => {
    applyPatch({ reset: true, welcomeSeen: true });
    setTourIndex(null);
    setGuideOpen(false);
    setWelcomeMode('fresh');
    setWelcomeOpen(true);
  }, [applyPatch]);

  const openGuide = useCallback(() => setGuideOpen(true), []);

  const dismissChecklist = useCallback(() => {
    applyPatch({ checklistDismissed: true });
  }, [applyPatch]);

  const value = useMemo<OnboardingContextValue>(
    () => ({
      restartTour,
      openGuide,
      startTour,
      startTourAtStep,
      tourActive,
      checklistItems,
      tourPending: !roleState.completed && !roleState.skipped,
      checklistDismissed: roleState.checklistDismissed,
      dismissChecklist,
    }),
    [restartTour, openGuide, startTour, startTourAtStep, tourActive, checklistItems, roleState.completed, roleState.skipped, roleState.checklistDismissed, dismissChecklist],
  );

  return (
    <OnboardingContext.Provider value={value}>
      {children}
      {role && uid ? (
        <>
          <WelcomeModal
            open={welcomeOpen}
            mode={welcomeMode}
            role={role}
            userName={profile?.fullName ?? 'there'}
            stepCount={steps.length}
            onStart={startTour}
            onRestart={welcomeMode === 'resume' ? restartTour : undefined}
            onSkip={handleSkip}
          />
          <GuideModal
            open={guideOpen}
            onClose={() => setGuideOpen(false)}
            role={role}
            sections={sectionsForRole(role, (permission) => hasPerm(permission))}
            completedStepIds={roleState.completedSteps}
            checklist={checklistItems}
            onStartAt={(stepId) => {
              const index = steps.findIndex((s) => s.id === stepId);
              if (index >= 0) startTourAtIndex(index, roleState.skipped || roleState.completed);
            }}
            onRestartTour={restartTour}
          />
        </>
      ) : null}
      {tourActive && tourStep && tourIndex !== null ? (
        <TourOverlay
          step={tourStep}
          stepIndex={Math.min(tourIndex, steps.length - 1)}
          totalSteps={steps.length}
          isFirst={tourIndex === 0}
          isLast={tourIndex >= steps.length - 1}
          onNext={handleNext}
          onBack={handleBack}
          onExit={handleExit}
          onSkip={handleSkip}
        />
      ) : null}
    </OnboardingContext.Provider>
  );
}

/**
 * Dashboard checklist card. Rendered by AppShell above page content on the
 * role home route while items remain and it has not been dismissed.
 */
export function OnboardingChecklistCard() {
  const { role, homePath } = useAuth();
  const location = useLocation();
  const onboarding = useOnboarding();
  const [sessionDismissed, setSessionDismissed] = useState(false);
  const { checklistItems, tourActive } = onboarding;

  if (!role || sessionDismissed || tourActive || onboarding.checklistDismissed) return null;
  if (location.pathname !== homePath) return null;
  if (checklistItems.length === 0 || checklistItems.every((entry) => entry.done)) return null;

  return (
    <ChecklistCard
      role={role}
      items={checklistItems}
      tourPending={onboarding.tourPending}
      onStartOrResumeTour={onboarding.startTour}
      onOpenGuide={onboarding.openGuide}
      onDismiss={() => {
        setSessionDismissed(true);
        onboarding.dismissChecklist();
      }}
    />
  );
}
