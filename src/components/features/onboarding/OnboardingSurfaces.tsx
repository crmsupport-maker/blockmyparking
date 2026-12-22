import { CarFront, CheckCircle2, Circle, Clock3, GraduationCap, ListChecks, Play, RotateCcw, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Badge } from '@/components/ui/primitives';
import { estimateMinutes, ROLE_BLURBS, ROLE_LABELS, type ChecklistItem, type TourSection } from '@/lib/onboardingSteps';
import { cn } from '@/lib/utils';
import type { Role } from '@/types';

/** First-login welcome screen shown before the guided tour starts. */
export function WelcomeModal({
  open,
  mode,
  role,
  userName,
  stepCount,
  onStart,
  onRestart,
  onSkip,
}: {
  open: boolean;
  mode: 'fresh' | 'resume';
  role: Role;
  userName: string;
  stepCount: number;
  onStart: () => void;
  onRestart?: () => void;
  onSkip: () => void;
}) {
  const firstName = userName.trim().split(/\s+/)[0] || 'there';
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onSkip();
      }}
      title="Welcome to Block My Parking"
      description="Let's take a quick tour to help you understand your workspace and get started."
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onSkip}>
            Skip for now
          </Button>
          {mode === 'resume' && onRestart ? (
            <Button variant="outline" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={onRestart}>
              Restart tour
            </Button>
          ) : null}
          <Button className="ml-auto" leftIcon={<Play className="h-3.5 w-3.5" />} onClick={onStart}>
            {mode === 'resume' ? 'Resume tour' : 'Start tour'}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-50 text-brand-700 ring-1 ring-brand-100">
            <CarFront className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-bold text-ink">
              {mode === 'resume' ? `Welcome back, ${firstName}` : `Namaste, ${firstName}`}
            </p>
            <Badge className="mt-0.5 border-brand-200 bg-brand-50 text-brand-800">{ROLE_LABELS[role]} workspace</Badge>
          </div>
        </div>
        <p className="text-[13.5px] leading-relaxed text-ink-500">{ROLE_BLURBS[role]}</p>
        <div className="flex flex-wrap gap-2 text-[11.5px] font-medium text-ink-400">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-paper px-2.5 py-1 ring-1 ring-ink/8">
            <Clock3 className="h-3.5 w-3.5" aria-hidden /> About {estimateMinutes(stepCount)} minute{estimateMinutes(stepCount) === 1 ? '' : 's'} · {stepCount} steps
          </span>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-paper px-2.5 py-1 ring-1 ring-ink/8">
            <ListChecks className="h-3.5 w-3.5" aria-hidden /> Plus a getting-started checklist
          </span>
        </div>
        <p className="text-[12px] leading-relaxed text-ink-400">
          {mode === 'resume'
            ? 'You left the tour part-way through. Resume exactly where you stopped, or restart from the beginning — your progress is saved either way.'
            : 'The tour highlights the real controls on your screen and takes about a minute per few steps. You can pause, skip, or restart it any time from your account menu.'}
        </p>
      </div>
    </Modal>
  );
}

/** "Getting Started Guide": section index for revisiting parts of the tour. */
export function GuideModal({
  open,
  onClose,
  role,
  sections,
  completedStepIds,
  checklist,
  onStartAt,
  onRestartTour,
}: {
  open: boolean;
  onClose: () => void;
  role: Role;
  sections: TourSection[];
  completedStepIds: string[];
  checklist: { item: ChecklistItem; done: boolean }[];
  onStartAt: (stepId: string) => void;
  onRestartTour: () => void;
}) {
  const completed = new Set(completedStepIds);
  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
      title="Getting started guide"
      description={`Your ${ROLE_LABELS[role]} workspace, section by section. Jump back into any part of the tour whenever you like.`}
      size="lg"
      footer={
        <Button variant="outline" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={onRestartTour}>
          Restart full tour
        </Button>
      }
    >
      <div className="space-y-5">
        {sections.map((section) => (
          <section key={section.name} aria-label={section.name}>
            <h3 className="text-[11px] font-bold uppercase tracking-[0.14em] text-ink-300">{section.name}</h3>
            <ul className="mt-2 divide-y divide-ink/5 rounded-xl border border-ink/8 bg-white">
              {section.steps.map((step) => (
                <li key={step.id} className="flex items-center gap-2.5 px-3 py-2">
                  {completed.has(step.id) ? (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-leaf-600" aria-hidden />
                  ) : (
                    <Circle className="h-4 w-4 shrink-0 text-ink-300" aria-hidden />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-ink">{step.title}</span>
                    <span className="block truncate text-[11.5px] text-ink-400">{step.body}</span>
                  </span>
                  <Button size="sm" variant="ghost" onClick={() => onStartAt(step.id)}>
                    Tour
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ))}

        <section aria-label="Getting started checklist">
          <h3 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-300">
            <ListChecks className="h-3.5 w-3.5" aria-hidden /> Getting-started checklist
          </h3>
          <p className="mt-1 text-[11.5px] text-ink-400">
            Items complete themselves when you actually do them in BMP — just viewing this guide does not tick them off.
          </p>
          <ul className="mt-2 space-y-1.5">
            {checklist.map(({ item, done }) => (
              <li
                key={item.id}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-3 py-2 text-[12.5px]',
                  done ? 'border-leaf-200 bg-leaf-50 text-leaf-800' : 'border-ink/8 bg-white text-ink-500',
                )}
              >
                {done ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <Circle className="h-4 w-4 shrink-0 text-ink-300" aria-hidden />}
                <span className={done ? 'font-semibold' : ''}>{item.label}</span>
                {done ? <span className="ml-auto text-[10.5px] font-bold uppercase tracking-wide">Done</span> : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </Modal>
  );
}

/** Persistent checklist card shown on the role dashboard until complete/dismissed. */
export function ChecklistCard({
  role,
  items,
  onStartOrResumeTour,
  tourPending,
  onOpenGuide,
  onDismiss,
}: {
  role: Role;
  items: { item: ChecklistItem; done: boolean }[];
  onStartOrResumeTour: () => void;
  /** True when the tour has not been completed/skipped yet. */
  tourPending: boolean;
  onOpenGuide: () => void;
  onDismiss: () => void;
}) {
  const doneCount = items.filter((entry) => entry.done).length;
  if (items.length === 0) return null;
  return (
    <section
      aria-label="Getting started checklist"
      className="mb-6 rounded-2xl border border-brand-200 bg-brand-50/60 p-4 sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 font-display text-[16px] font-bold text-ink">
            <GraduationCap className="h-4.5 w-4.5 text-brand-700" aria-hidden />
            Getting started — {ROLE_LABELS[role]}
          </h2>
          <p className="mt-0.5 text-[12px] text-ink-500">
            {doneCount} of {items.length} done. Items tick off automatically when you do them in BMP.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {tourPending ? (
            <Button size="sm" leftIcon={<Play className="h-3.5 w-3.5" />} onClick={onStartOrResumeTour}>
              {doneCount > 0 ? 'Continue tour' : 'Start tour'}
            </Button>
          ) : null}
          <Button size="sm" variant="outline" onClick={onOpenGuide}>
            Guide
          </Button>
          <button
            type="button"
            onClick={onDismiss}
            aria-label="Dismiss getting-started checklist"
            title="Dismiss checklist"
            className="rounded-lg p-1.5 text-ink-400 transition hover:bg-white hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white ring-1 ring-brand-100" aria-hidden>
        <div className="h-full rounded-full bg-brand-500 transition-all duration-300" style={{ width: `${(doneCount / items.length) * 100}%` }} />
      </div>
      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2">
        {items.map(({ item, done }) => (
          <li key={item.id} className={cn('flex items-center gap-2 text-[12.5px]', done ? 'font-semibold text-leaf-800' : 'text-ink-600')}>
            {done ? <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden /> : <Circle className="h-4 w-4 shrink-0 text-ink-300" aria-hidden />}
            {item.label}
          </li>
        ))}
      </ul>
    </section>
  );
}
