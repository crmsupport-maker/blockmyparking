import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { computeTooltipPosition, type RectLike, type TourStep } from '@/lib/onboardingSteps';
import { cn } from '@/lib/utils';

/**
 * Spotlight tour overlay: highlights the real UI element for the active step,
 * locks background interaction, and floats a clamped contextual panel.
 * Handles route navigation, missing targets, mobile bottom-sheet layout,
 * keyboard navigation and reduced-motion preferences.
 */

interface TourOverlayProps {
  step: TourStep;
  stepIndex: number;
  totalSteps: number;
  isFirst: boolean;
  isLast: boolean;
  onNext: () => void;
  onBack: () => void;
  onExit: () => void;
  onSkip: () => void;
}

function isVisible(el: Element): boolean {
  const rect = el.getBoundingClientRect();
  const style = window.getComputedStyle(el);
  return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
}

function findTarget(step: TourStep): HTMLElement | null {
  const primary = document.querySelector<HTMLElement>(step.selector);
  if (primary && isVisible(primary)) return primary;
  if (step.fallbackSelector) {
    const fallback = document.querySelector<HTMLElement>(step.fallbackSelector);
    if (fallback && isVisible(fallback)) return fallback;
  }
  return primary && isVisible(primary) ? primary : null;
}

export function TourOverlay({ step, stepIndex, totalSteps, isFirst, isLast, onNext, onBack, onExit, onSkip }: TourOverlayProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const panelRef = useRef<HTMLDivElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const [rect, setRect] = useState<RectLike | null>(null);
  const [missing, setMissing] = useState(false);
  const [panelHeight, setPanelHeight] = useState(260);
  const reducedMotion = useRef(
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  // Navigate to the step's route, then resolve its target (polling briefly
  // for route renders / async page data). Missing targets degrade to a
  // centred panel rather than a broken tour.
  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;
    setMissing(false);
    setRect(null);
    if (location.pathname !== step.route) {
      navigate(step.route, { replace: false });
    }
    const deadline = Date.now() + 3000;
    const poll = () => {
      if (cancelled) return;
      const el = findTarget(step);
      if (el) {
        const r = el.getBoundingClientRect();
        const offScreen = r.bottom < 0 || r.top > window.innerHeight;
        if (offScreen) {
          el.scrollIntoView({ block: 'nearest', behavior: reducedMotion.current ? 'auto' : 'smooth' });
        }
        const next = el.getBoundingClientRect();
        setRect({ top: next.top, left: next.left, width: next.width, height: next.height });
        setMissing(false);
        return;
      }
      if (Date.now() > deadline) {
        setMissing(true);
        setRect(null);
        return;
      }
      timer = window.setTimeout(poll, 120);
    };
    timer = window.setTimeout(poll, 60);
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
    };
    // location.pathname intentionally excluded: navigation triggers via step change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step.id]);

  // Keep the highlight glued to the target on resize/scroll.
  useEffect(() => {
    const recompute = () => {
      const el = findTarget(step);
      if (!el) return;
      const r = el.getBoundingClientRect();
      setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
    };
    window.addEventListener('resize', recompute);
    window.addEventListener('scroll', recompute, true);
    return () => {
      window.removeEventListener('resize', recompute);
      window.removeEventListener('scroll', recompute, true);
    };
  }, [step]);

  useEffect(() => {
    if (panelRef.current) setPanelHeight(panelRef.current.offsetHeight);
  });

  useEffect(() => {
    nextRef.current?.focus({ preventScroll: true });
  }, [step.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onExit();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        onNext();
      } else if (event.key === 'ArrowLeft' && !isFirst) {
        event.preventDefault();
        onBack();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onExit, onNext, onBack, isFirst]);

  const viewport = {
    width: typeof window !== 'undefined' ? window.innerWidth : 1024,
    height: typeof window !== 'undefined' ? window.innerHeight : 768,
  };
  const position = computeTooltipPosition(rect, panelHeight, viewport);
  const transition = reducedMotion.current ? '' : 'transition-all duration-200 ease-out';

  return createPortal(
    <div className="fixed inset-0 z-[120]" role="presentation">
      {/* Interaction-locking scrim (the spotlight shadow dims everything else) */}
      <div className="absolute inset-0" aria-hidden />
      {rect ? (
        <div
          aria-hidden
          className={cn('pointer-events-none fixed rounded-xl border-2 border-brand-400', transition)}
          style={{
            top: rect.top - 6,
            left: rect.left - 6,
            width: rect.width + 12,
            height: rect.height + 12,
            boxShadow: '0 0 0 9999px rgba(13, 32, 52, 0.52), 0 0 24px rgba(20, 184, 166, 0.45)',
          }}
        />
      ) : (
        <div className="fixed inset-0 bg-ink/55" aria-hidden />
      )}

      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Tour step ${stepIndex + 1} of ${totalSteps}: ${step.title}`}
        className={cn(
          'fixed z-[122] rounded-2xl border border-ink/10 bg-white p-4 shadow-pop sm:p-5',
          position.placement === 'bottom-sheet' ? 'max-h-[46dvh] overflow-y-auto' : '',
          transition,
        )}
        style={{ top: position.top, left: position.left, width: position.width }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-brand-700">
              {step.section} · Step {stepIndex + 1} of {totalSteps}
            </p>
            <h3 className="mt-1 font-display text-[16px] font-bold leading-snug text-ink">{step.title}</h3>
          </div>
          <button
            type="button"
            onClick={onExit}
            aria-label="Exit tour (progress is saved)"
            title="Exit tour — your progress is saved"
            className="shrink-0 rounded-lg p-1.5 text-ink-400 transition hover:bg-paper hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-ink/8" aria-hidden>
          <div
            className={cn('h-full rounded-full bg-brand-500', reducedMotion.current ? '' : 'transition-all duration-300')}
            style={{ width: `${((stepIndex + 1) / totalSteps) * 100}%` }}
          />
        </div>

        <p aria-live="polite" className="mt-3 text-[13px] leading-relaxed text-ink-500">
          {step.body}
        </p>
        {missing ? (
          <p className="mt-2 rounded-lg bg-paper px-2.5 py-1.5 text-[11.5px] text-ink-400">
            This part of the app isn’t available in your current view — continue to the next step.
          </p>
        ) : null}

        <div className="mt-4 flex flex-wrap items-center gap-1.5">
          <Button size="sm" variant="ghost" disabled={isFirst} onClick={onBack} leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
            Back
          </Button>
          <Button
            ref={nextRef}
            size="sm"
            className="ml-auto"
            onClick={onNext}
            rightIcon={isLast ? <Check className="h-3.5 w-3.5" /> : <ArrowRight className="h-3.5 w-3.5" />}
          >
            {isLast ? 'Finish tour' : 'Next'}
          </Button>
        </div>
        <button
          type="button"
          onClick={onSkip}
          className="mt-2 text-[11.5px] font-semibold text-ink-400 underline-offset-4 transition hover:text-ink hover:underline"
        >
          Skip this tour
        </button>
      </div>
    </div>,
    document.body,
  );
}
