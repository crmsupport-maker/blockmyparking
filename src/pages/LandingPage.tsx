import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowDown,
  ArrowRight,
  BellRing,
  CarFront,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileText,
  Mail,
  MapPin,
  Menu,
  MousePointerClick,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Timer,
  UserRound,
  X,
} from 'lucide-react';
import { Brand, RatnaCorpLockup } from '@/components/Brand';
import { SocialLinks } from '@/components/SocialLinks';
import { Button } from '@/components/ui/Button';
import { Alert, Field } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { CONTACT_SUBJECTS, SLOT_STATUS_META, SLOT_STATUS_ORDER } from '@/lib/constants';
import { cn, getErrorMessage } from '@/lib/utils';
import { isEmail, validateRequired } from '@/lib/validation';
import type { SlotStatus } from '@/types';

/* ────────────────────────────────────────────────────────────────────────────
   Motion helpers - CSS transforms only, with reduced-motion opt-out.
   ──────────────────────────────────────────────────────────────────────────── */

function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return reduced;
}

function Reveal({
  children,
  delay = 0,
  className,
  as: Tag = 'div',
}: {
  children: ReactNode;
  delay?: number;
  className?: string;
  as?: 'div' | 'section' | 'li';
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();
  const [shown, setShown] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShown(true);
          observer.disconnect();
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -8% 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [reduced]);

  const visible = shown || reduced;
  return (
    <Tag
      ref={ref as never}
      style={{ transitionDelay: visible ? `${delay}ms` : undefined }}
      className={cn(
        'transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform',
        visible ? 'translate-y-0 opacity-100 blur-0' : 'translate-y-8 opacity-0 blur-[2px]',
        className,
      )}
    >
      {children}
    </Tag>
  );
}

/** Writes a scroll-linked offset into a CSS variable - no React re-renders. */
function useParallax(strength = 0.12) {
  const ref = useRef<HTMLDivElement | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    const el = ref.current;
    if (!el || reduced) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = el.getBoundingClientRect();
      const offset = (window.innerHeight / 2 - (rect.top + rect.height / 2)) * strength;
      el.style.setProperty('--parallax', offset.toFixed(1));
    };
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [reduced, strength]);

  return ref;
}

/* ────────────────────────────────────────────────────────────────────────────
   Parking data for the previews (clearly labelled previews, never "live").
   ──────────────────────────────────────────────────────────────────────────── */

interface PreviewBay {
  label: string;
  row: number;
  col: number;
  status: SlotStatus;
}

const HERO_BAYS: PreviewBay[] = [
  { label: 'A-101', row: 1, col: 1, status: 'allocated' },
  { label: 'A-102', row: 1, col: 2, status: 'available' },
  { label: 'A-103', row: 1, col: 3, status: 'available' },
  { label: 'A-104', row: 1, col: 4, status: 'locked' },
  { label: 'A-105', row: 2, col: 1, status: 'pending' },
  { label: 'A-106', row: 2, col: 2, status: 'available' },
  { label: 'A-107', row: 2, col: 3, status: 'occupied' },
  { label: 'A-108', row: 2, col: 4, status: 'reserved' },
  { label: 'A-109', row: 3, col: 1, status: 'unavailable' },
  { label: 'A-110', row: 3, col: 2, status: 'available' },
  { label: 'A-111', row: 3, col: 3, status: 'available' },
  { label: 'A-112', row: 3, col: 4, status: 'allocated' },
];

const SELECTION_BAYS: PreviewBay[] = [
  { label: 'B2-039', row: 1, col: 1, status: 'allocated' },
  { label: 'B2-040', row: 1, col: 2, status: 'available' },
  { label: 'B2-041', row: 1, col: 3, status: 'available' },
  { label: 'B2-042', row: 1, col: 4, status: 'locked' },
  { label: 'B2-043', row: 2, col: 1, status: 'available' },
  { label: 'B2-044', row: 2, col: 2, status: 'pending' },
  { label: 'B2-045', row: 2, col: 3, status: 'available' },
  { label: 'B2-046', row: 2, col: 4, status: 'reserved' },
  { label: 'B2-047', row: 3, col: 1, status: 'available' },
  { label: 'B2-048', row: 3, col: 2, status: 'occupied' },
  { label: 'B2-049', row: 3, col: 3, status: 'available' },
  { label: 'B2-050', row: 3, col: 4, status: 'unavailable' },
];

/* ────────────────────────────────────────────────────────────────────────────
   3D building blocks
   ──────────────────────────────────────────────────────────────────────────── */

function Bay3D({
  bay,
  selected,
  held,
  onSelect,
  compact = false,
}: {
  bay: PreviewBay;
  selected?: boolean;
  held?: boolean;
  onSelect?: (bay: PreviewBay) => void;
  compact?: boolean;
}) {
  const meta = SLOT_STATUS_META[bay.status];
  const interactive = Boolean(onSelect) && bay.status === 'available';
  const width = compact ? 58 : 74;
  const height = compact ? 38 : 46;
  return (
    <button
      type="button"
      disabled={!interactive}
      onClick={() => interactive && onSelect?.(bay)}
      title={`${bay.label} · ${meta.label}`}
      aria-label={`${bay.label} · ${meta.label}`}
      aria-pressed={selected}
      className={cn(
        'absolute flex flex-col items-center justify-center rounded-[7px] border-2 border-white/70 text-white transition-all duration-300',
        interactive ? 'cursor-pointer hover:brightness-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white' : 'cursor-default',
        selected && 'ring-4 ring-white ring-offset-2 ring-offset-brand-500',
        held && 'animate-soft-pulse',
      )}
      style={{
        left: (bay.col - 1) * (width + 10) + 14,
        top: (bay.row - 1) * (height + 12) + 14,
        width,
        height,
        background: meta.hex,
        transform: `translateZ(${selected ? 26 : 14}px)`,
        transformStyle: 'preserve-3d',
        boxShadow: 'inset 0 -5px 0 rgba(0,0,0,0.18), 0 10px 14px -8px rgba(16,42,67,0.55)',
      }}
    >
      <span className="pointer-events-none font-mono text-[10.5px] font-bold leading-none drop-shadow-sm">{bay.label}</span>
      <span className="pointer-events-none mt-0.5 text-[7.5px] font-bold uppercase tracking-wide opacity-80">{meta.short}</span>
      <span
        aria-hidden
        className="pointer-events-none absolute left-0 top-full h-2 w-full rounded-b-[5px]"
        style={{ background: 'rgba(0,0,0,0.24)' }}
      />
    </button>
  );
}

function ParkingDeck({
  bays,
  compact = false,
  selectedLabel,
  heldLabel,
  onSelect,
  className,
}: {
  bays: PreviewBay[];
  compact?: boolean;
  selectedLabel?: string | null;
  heldLabel?: string | null;
  onSelect?: (bay: PreviewBay) => void;
  className?: string;
}) {
  const rows = Math.max(...bays.map((b) => b.row));
  const cols = Math.max(...bays.map((b) => b.col));
  const width = compact ? cols * 68 + 28 : cols * 84 + 28;
  const height = compact ? rows * 50 + 28 : rows * 58 + 28;

  return (
    <div className={cn('[perspective:1500px]', className)}>
      <div
        className="relative [transform-style:preserve-3d] transition-transform duration-700"
        style={{
          width,
          height,
          transform: `translateY(calc(var(--parallax, 0) * -0.6px)) rotateX(56deg) rotateZ(-36deg)`,
        }}
      >
        <div
          className="absolute -inset-5 rounded-3xl border border-navy-200/80 bg-gradient-to-br from-white via-navy-50 to-brand-50"
          style={{ transform: 'translateZ(-8px)', boxShadow: '0 40px 80px -30px rgba(6,75,135,0.45)' }}
        />
        <div
          className="absolute inset-0 rounded-2xl opacity-60"
          style={{
            backgroundImage:
              'linear-gradient(to right, rgba(6,75,135,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(6,75,135,0.08) 1px, transparent 1px)',
            backgroundSize: compact ? '68px 50px' : '84px 58px',
          }}
        />
        {bays.map((bay) => (
          <Bay3D
            key={bay.label}
            bay={bay}
            compact={compact}
            selected={selectedLabel === bay.label}
            held={heldLabel === bay.label}
            onSelect={onSelect}
          />
        ))}
        {/* structural pillars */}
        {[0, 1].map((index) => (
          <span
            key={index}
            aria-hidden
            className="absolute rounded-md bg-navy-700/80"
            style={{
              width: 10,
              height: 10,
              left: index === 0 ? -4 : width - 6,
              top: height / 2 - 5,
              transform: 'translateZ(8px)',
              boxShadow: '0 8px 0 rgba(6,75,135,0.25)',
            }}
          />
        ))}
      </div>
    </div>
  );
}

function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      {SLOT_STATUS_ORDER.map((status) => (
        <span key={status} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-400">
          <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SLOT_STATUS_META[status].hex }} />
          {SLOT_STATUS_META[status].short}
        </span>
      ))}
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Hero
   ──────────────────────────────────────────────────────────────────────────── */

function HeroScene() {
  const parallaxRef = useParallax(0.08);
  return (
    <div ref={parallaxRef} className="relative mx-auto w-full max-w-[560px]">
      <div className="absolute -inset-10 -z-10 rounded-full bg-gradient-to-br from-brand-200/50 via-navy-100/60 to-transparent blur-3xl" aria-hidden />
      <ParkingDeck bays={HERO_BAYS} className="py-10" />

      <div className="absolute -right-1 top-2 hidden w-[210px] animate-float rounded-2xl border border-white/70 bg-white/80 p-3.5 shadow-pop backdrop-blur-xl sm:block motion-reduce:animate-none">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[9.5px] font-bold uppercase tracking-[0.14em] text-navy-600">
            <Timer className="h-3.5 w-3.5" /> Hold active
          </span>
          <span className="font-mono text-[12px] font-bold text-ink">08:42</span>
        </div>
        <p className="mt-1.5 text-[12.5px] font-bold text-ink">Bay A-104 is yours</p>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink/10">
          <div className="h-full w-[58%] rounded-full bg-brand-500" />
        </div>
      </div>

      <div className="absolute -left-2 bottom-0 hidden w-[226px] animate-float rounded-2xl border border-white/70 bg-white/85 p-3.5 shadow-pop backdrop-blur-xl [animation-delay:1.4s] sm:block motion-reduce:animate-none">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
            <FileCheck2 className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-bold text-ink">Allotment letter ready</p>
            <p className="truncate font-mono text-[9.5px] text-ink-400">BMP/AL/AHM/2026/00001/V1</p>
          </div>
        </div>
      </div>

      <div className="absolute -top-3 left-0 hidden items-center gap-2 rounded-full border border-white/70 bg-white/85 px-3 py-1.5 shadow-card backdrop-blur-xl sm:inline-flex">
        <span className="h-2 w-2 rounded-full bg-leaf-500" />
        <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-500">6 bays available</span>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Scene: availability
   ──────────────────────────────────────────────────────────────────────────── */

function AvailabilityScene() {
  const parallaxRef = useParallax(0.06);
  return (
    <div ref={parallaxRef} className="grid items-center gap-10 lg:grid-cols-[0.9fr_1.1fr]">
      <Reveal>
        <p className="eyebrow">Explore available parking</p>
        <h2 className="mt-3 font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-ink sm:text-[46px]">
          See What's Available.
          <br />
          <span className="text-brand-600">In Real Time.</span>
        </h2>
        <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-500">
          The parking board is laid out like your basement, with every bay colour-coded so you can understand it at a
          glance - even if you have never used a digital parking system before.
        </p>
        <div className="mt-6 rounded-2xl border border-ink/8 bg-white/80 p-4 backdrop-blur">
          <p className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-300">What the colours mean</p>
          <Legend />
        </div>
        <p className="mt-3 text-[11.5px] text-ink-400">Interactive preview - your real board appears after you sign in.</p>
      </Reveal>
      <Reveal delay={120}>
        <div className="relative overflow-hidden rounded-[28px] border border-ink/8 bg-white/70 p-4 shadow-card backdrop-blur sm:p-8">
          <ParkingDeck bays={HERO_BAYS} compact />
        </div>
      </Reveal>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Scene: choose + hold
   ──────────────────────────────────────────────────────────────────────────── */

function SelectionScene() {
  const [selected, setSelected] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(15 * 60);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!selected || submitted) return;
    if (secondsLeft <= 0) return;
    const timer = window.setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [selected, submitted, secondsLeft]);

  const expired = selected !== null && secondsLeft === 0 && !submitted;
  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  const choose = (bay: PreviewBay) => {
    if (selected) return; // one temporary hold at a time
    setSelected(bay.label);
    setSecondsLeft(15 * 60);
    setSubmitted(false);
  };

  const release = () => {
    setSelected(null);
    setSubmitted(false);
    setSecondsLeft(15 * 60);
  };

  return (
    <div className="grid items-center gap-10 lg:grid-cols-[1.1fr_0.9fr]">
      <Reveal className="order-2 lg:order-1">
        <div className="relative overflow-hidden rounded-[28px] border border-ink/8 bg-white/70 p-4 shadow-card backdrop-blur sm:p-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-brand-200 bg-brand-50 px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-brand-800">
              <MousePointerClick className="h-3 w-3" /> Interactive preview
            </span>
            <span className="text-[11px] font-semibold text-ink-400">
              {selected ? `Holding ${selected}` : 'Tap a green bay'}
            </span>
          </div>
          <ParkingDeck
            bays={SELECTION_BAYS}
            compact
            selectedLabel={selected}
            heldLabel={selected}
            onSelect={choose}
          />
          <div className="mt-4 min-h-[64px] rounded-xl border border-ink/8 bg-white px-4 py-3">
            {!selected ? (
              <p className="text-[12.5px] text-ink-400">
                Choose any available bay to see how a temporary hold and request feel.
              </p>
            ) : submitted ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-leaf-800">
                  <CheckCircle2 className="h-4 w-4 text-leaf-600" /> Request submitted for {selected} - pending approval.
                </p>
                <Link to="/login" className="text-[12px] font-bold text-brand-700 underline-offset-4 hover:underline">
                  Continue in your portal <ArrowRight className="inline h-3.5 w-3.5" />
                </Link>
              </div>
            ) : expired ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-sun-800">
                  <Timer className="h-4 w-4" /> Your hold on {selected} expired.
                </p>
                <Button size="sm" variant="outline" onClick={release}>
                  Choose another bay
                </Button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-[12.5px] font-semibold text-ink-600">
                  <Timer className="h-4 w-4 text-brand-600" /> Hold expires in
                  <span className="rounded-md bg-ink px-2 py-0.5 font-mono text-[12px] text-white">
                    {mm}:{ss}
                  </span>
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="ghost" onClick={release}>
                    Release
                  </Button>
                  <Button size="sm" onClick={() => setSubmitted(true)} leftIcon={<Check className="h-3.5 w-3.5" />}>
                    Submit request
                  </Button>
                </div>
              </div>
            )}
          </div>
        </div>
      </Reveal>
      <Reveal delay={100} className="order-1 lg:order-2">
        <p className="eyebrow">Choose your parking space</p>
        <h2 className="mt-3 font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-ink sm:text-[46px]">
          Find Your Spot.
          <br />
          <span className="text-brand-600">Make It Yours.</span>
        </h2>
        <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-500">
          Browse the bays that are eligible for your flat, tap the one you prefer and it is held just for you while you
          finish your request. No two residents can hold the same bay.
        </p>
        <ul className="mt-5 space-y-2.5">
          {[
            'Only bays in your registered block are shown.',
            'A short hold gives you time to decide calmly.',
            'Submit when ready - or release the bay for someone else.',
          ].map((item) => (
            <li key={item} className="flex items-start gap-2 text-[13px] leading-snug text-ink-500">
              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" /> {item}
            </li>
          ))}
        </ul>
      </Reveal>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Scene: tracking timeline
   ──────────────────────────────────────────────────────────────────────────── */

const TIMELINE = [
  { label: 'Request submitted', text: 'Your bay is held and your request reference is created.', state: 'done' },
  { label: 'Under review', text: 'The Ratna Corp. parking office checks your request.', state: 'done' },
  { label: 'Approved', text: 'Your allotment is confirmed and your letter is prepared.', state: 'active' },
] as const;

function TrackingScene() {
  return (
    <div className="grid items-center gap-10 lg:grid-cols-[0.95fr_1.05fr]">
      <Reveal>
        <p className="eyebrow">Track your request</p>
        <h2 className="mt-3 font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-ink sm:text-[46px]">
          Always Know
          <br />
          <span className="text-brand-600">What's Happening.</span>
        </h2>
        <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-500">
          No need to call the office to ask about your request. Your portal shows the current status and every step
          already completed, and you are notified when something changes.
        </p>
        <div className="mt-5 flex flex-wrap gap-2">
          {[
            { label: 'Rejected', text: 'The bay is released with a reason.', tone: 'border-red-200 bg-red-50 text-red-700' },
            { label: 'Expired', text: 'The hold ran out; choose another bay.', tone: 'border-sun-200 bg-sun-50 text-sun-800' },
            { label: 'Cancelled', text: 'You or the office cancelled it.', tone: 'border-ink/15 bg-paper text-ink-500' },
          ].map((state) => (
            <span key={state.label} className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold ${state.tone}`} title={state.text}>
              {state.label}
            </span>
          ))}
        </div>
      </Reveal>

      <Reveal delay={120}>
        <div className="rounded-[28px] border border-ink/8 bg-white p-6 shadow-card sm:p-8">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-ink-300">Request BMP-2026-000128</p>
            <span className="rounded-full border border-leaf-200 bg-leaf-50 px-2.5 py-1 text-[10.5px] font-bold text-leaf-800">
              Approved
            </span>
          </div>
          <ol className="relative mt-6 space-y-6 border-l border-dashed border-ink/15 pl-6">
            {TIMELINE.map((step, index) => (
              <li key={step.label} className="relative">
                <span
                  className={cn(
                    'absolute -left-[35px] flex h-5 w-5 items-center justify-center rounded-full ring-4 ring-white',
                    step.state === 'active' ? 'bg-brand-500 text-white' : 'bg-leaf-500 text-white',
                  )}
                >
                  {step.state === 'active' ? <Clock className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                </span>
                <p className="text-[13.5px] font-bold text-ink">{step.label}</p>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-400">{step.text}</p>
                <p className="mt-1 font-mono text-[10.5px] text-ink-300">Step {index + 1} of 3</p>
              </li>
            ))}
          </ol>
          <div className="mt-6 flex items-center gap-2.5 rounded-xl bg-paper px-3.5 py-2.5">
            <BellRing className="h-4 w-4 shrink-0 text-brand-600" />
            <p className="text-[12px] text-ink-500">A notification arrives at every status change.</p>
          </div>
        </div>
      </Reveal>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Scene: allotment letter
   ──────────────────────────────────────────────────────────────────────────── */

function LetterScene() {
  const parallaxRef = useParallax(0.05);
  return (
    <div ref={parallaxRef} className="grid items-center gap-10 lg:grid-cols-[1.05fr_0.95fr]">
      <Reveal>
        <p className="eyebrow">Digital allotment letter</p>
        <h2 className="mt-3 font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-ink sm:text-[46px]">
          Your Parking.
          <br />
          <span className="text-brand-600">Officially Documented.</span>
        </h2>
        <p className="mt-5 max-w-md text-[15px] leading-relaxed text-ink-500">
          After approval, your allotment letter is generated as a PDF and stored privately in your account. Open it from
          your portal whenever you need a record of your parking.
        </p>
        <ul className="mt-5 space-y-2.5">
          {['Issued only after the parking office approves.', 'Unique document reference for every letter.', 'Download it anytime from your document vault.'].map((item) => (
            <li key={item} className="flex items-start gap-2 text-[13px] leading-snug text-ink-500">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" /> {item}
            </li>
          ))}
        </ul>
        <Button className="mt-6" onClick={() => (window.location.href = '/login')} rightIcon={<ArrowRight className="h-4 w-4" />}>
          View my documents
        </Button>
      </Reveal>

      <Reveal delay={120}>
        <div className="[perspective:1200px]">
          <div
            className="relative mx-auto w-full max-w-[430px] rounded-2xl border border-ink/10 bg-white p-6 shadow-pop transition-transform duration-700 sm:p-8"
            style={{ transform: 'rotateY(-12deg) rotateX(6deg) translateY(calc(var(--parallax, 0) * -0.35px))' }}
          >
            <span className="absolute right-4 top-4 rounded-full border border-sun-200 bg-sun-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-sun-800">
              Sample preview
            </span>
            <div className="flex items-center gap-2.5 border-b border-ink/10 pb-4">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-white ring-1 ring-ink/10">
                <img src="/ratna-logo.png" alt="" className="h-full w-full scale-125 object-contain" />
              </span>
              <div>
                <p className="font-display text-[15px] font-extrabold tracking-tight text-ink">Ratna Corp.</p>
                <p className="text-[8.5px] font-bold uppercase tracking-[0.18em] text-ink-400">Parking Allotment Letter</p>
              </div>
            </div>
            <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
              {[
                ['Resident', 'A. Rao'],
                ['Customer ID', 'BMP-C-0042'],
                ['Project', 'Ratna Meadows'],
                ['Block / flat', 'Tower A · A-1204'],
                ['Parking number', 'B2-041'],
                ['Document ref', 'BMP/AL/AHM/2026/00001/V1'],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt className="text-[8.5px] font-bold uppercase tracking-wider text-ink-300">{label}</dt>
                  <dd className="font-semibold text-ink-700">{value}</dd>
                </div>
              ))}
            </dl>
            <div className="mt-5 flex items-center justify-between rounded-lg bg-paper px-3 py-2">
              <span className="text-[10.5px] font-medium text-ink-400">PDF · 2 pages</span>
              <span className="inline-flex items-center gap-1 text-[10.5px] font-bold text-brand-700">
                <FileCheck2 className="h-3.5 w-3.5" /> Available after approval
              </span>
            </div>
            <p className="mt-4 text-[9px] leading-relaxed text-ink-300">
              This is an illustrative sample. Your actual letter is generated and stored securely in your account after
              the parking office approves your request.
            </p>
          </div>
        </div>
      </Reveal>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Benefits
   ──────────────────────────────────────────────────────────────────────────── */

const BENEFITS = [
  { icon: Search, title: 'Live parking availability', text: 'See which bays are open before you leave home.' },
  { icon: MousePointerClick, title: 'Easy parking requests', text: 'Choose an eligible bay and submit in a few taps.' },
  { icon: Timer, title: 'Temporary parking holds', text: 'A short hold keeps your chosen bay yours while you decide.' },
  { icon: ClipboardCheck, title: 'Transparent tracking', text: 'Follow every step from submission to approval.' },
  { icon: BellRing, title: 'Booking notifications', text: 'Know immediately when your request changes.' },
  { icon: FileText, title: 'Digital allotment letters', text: 'Download your official parking document anytime.' },
  { icon: CarFront, title: 'Your parking details', text: 'Bay, basement, reference and allocation in one place.' },
];

function BenefitsScene() {
  return (
    <div className="mx-auto max-w-[1200px]">
      <Reveal className="mx-auto max-w-2xl text-center">
        <p className="eyebrow">Simple benefits</p>
        <h2 className="mt-3 font-display text-[34px] font-extrabold leading-tight tracking-tight text-ink sm:text-[46px]">
          Everything You Need. <span className="text-brand-600">Nothing You Don't.</span>
        </h2>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
          Designed around the resident experience - clear, quick and always available.
        </p>
      </Reveal>
      <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {BENEFITS.map((benefit, index) => (
          <Reveal key={benefit.title} delay={index * 60}>
            <div className="group h-full rounded-3xl border border-ink/8 bg-white p-6 shadow-card transition duration-300 hover:-translate-y-1 hover:shadow-pop">
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 transition group-hover:bg-brand-500 group-hover:text-white">
                <benefit.icon className="h-4.5 w-4.5" aria-hidden />
              </span>
              <h3 className="mt-4 text-[15px] font-bold text-ink">{benefit.title}</h3>
              <p className="mt-1.5 text-[13px] leading-relaxed text-ink-400">{benefit.text}</p>
            </div>
          </Reveal>
        ))}
        <Reveal delay={420}>
          <div className="flex h-full flex-col justify-between rounded-3xl bg-ink p-6 text-white shadow-ink">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-brand-300">Resident first</p>
              <h3 className="mt-3 font-display text-[20px] font-extrabold leading-tight">Ready to find your parking?</h3>
              <p className="mt-2 text-[12.5px] leading-relaxed text-white/60">
                Sign in to see your block's layout, or activate the account your society invited you to.
              </p>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => (window.location.href = '/login')}>
                Sign in
              </Button>
              <Button size="sm" variant="ghost" className="border border-white/30 text-white hover:bg-white/10" onClick={() => (window.location.href = '/invite')}>
                Activate
              </Button>
            </div>
          </div>
        </Reveal>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   FAQs
   ──────────────────────────────────────────────────────────────────────────── */

const FAQS = [
  {
    q: 'How do I register?',
    a: 'Create your resident profile with your project, block and flat number. Your account starts with customer access, and the Ratna Corp. parking office can help with any details that need correction.',
  },
  {
    q: 'How do I find an available parking space?',
    a: 'After signing in, open “Find parking”. The board shows every bay in your block with a colour for its status - green bays are available and ready for a request.',
  },
  {
    q: 'Can I temporarily hold a parking bay?',
    a: 'Yes. When you choose an available bay it is held for you for a short window (15 minutes by default) while you complete your request. If you do not submit in time, the hold is released and you are notified.',
  },
  {
    q: 'What happens after submitting my request?',
    a: 'Your request enters the review queue and the bay is marked pending approval. The parking office reviews it and either approves it, rejects it with a reason, or suggests another bay.',
  },
  {
    q: 'How will I know if my request is approved?',
    a: 'You receive an in-app notification (and an email when enabled) as soon as a decision is made. Your booking page also shows the latest status and the full timeline.',
  },
  {
    q: 'Where can I download my allotment letter?',
    a: 'After approval, your allotment letter appears in “My documents” in your resident portal. Open it and choose Download - it is your own private copy.',
  },
  {
    q: 'Who can help if I face an issue?',
    a: 'Contact the Ratna Corp. resident support team at crmsupport@ratnacorp.com or +91 90169 61474, or use the support form on this page.',
  },
];

function FaqScene() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div id="faq" className="mx-auto grid max-w-[1200px] scroll-mt-28 gap-10 px-5 lg:grid-cols-[0.8fr_1.2fr]">
      <Reveal>
        <p className="eyebrow">FAQs</p>
        <h2 className="mt-3 font-display text-[34px] font-extrabold leading-tight tracking-tight text-ink sm:text-[46px]">
          Questions residents ask.
        </h2>
        <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
          Still unsure about something? Reach out to the Ratna Corp. resident support team.
        </p>
        <a href="#contact" className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 underline-offset-4 hover:underline">
          Contact support <ArrowRight className="h-4 w-4" />
        </a>
      </Reveal>
      <div className="space-y-2.5">
        {FAQS.map((faq, index) => {
          const isOpen = open === index;
          return (
            <Reveal key={faq.q} delay={index * 40}>
              <div className={cn('overflow-hidden rounded-2xl border bg-white transition', isOpen ? 'border-ink/15 shadow-card' : 'border-ink/8')}>
                <button
                  type="button"
                  onClick={() => setOpen(isOpen ? null : index)}
                  className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                  aria-expanded={isOpen}
                >
                  <span className="text-[14.5px] font-semibold text-ink">{faq.q}</span>
                  <ChevronDown className={cn('h-4 w-4 shrink-0 text-ink-400 transition-transform', isOpen && 'rotate-180')} aria-hidden />
                </button>
                {isOpen ? <p className="animate-fade-in px-5 pb-5 text-[13.5px] leading-relaxed text-ink-400">{faq.a}</p> : null}
              </div>
            </Reveal>
          );
        })}
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────────────────────────
   Page
   ──────────────────────────────────────────────────────────────────────────── */

export default function LandingPage() {
  const { status, homePath } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [mobileNav, setMobileNav] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [activeSection, setActiveSection] = useState('');
  const [contact, setContact] = useState({ name: '', email: '', phone: '', subject: CONTACT_SUBJECTS[0], message: '' });
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const reducedMotion = useReducedMotion();

  const signedIn = status === 'signed_in';

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 24);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const ids = ['how-it-works', 'availability', 'selection', 'tracking', 'documents', 'benefits', 'faq', 'contact'];
    const sections = ids.map((id) => document.getElementById(id)).filter((el): el is HTMLElement => Boolean(el));
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveSection(entry.target.id);
        }
      },
      { rootMargin: '-35% 0px -55% 0px', threshold: 0 },
    );
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, []);

  const handleContact = async (event: FormEvent) => {
    event.preventDefault();
    const errors: Record<string, string> = {};
    const nameErr = validateRequired(contact.name, 'Name', 2, 80);
    if (nameErr) errors.name = nameErr;
    if (!isEmail(contact.email)) errors.email = 'Enter a valid email address.';
    const subjectErr = validateRequired(contact.subject, 'Subject', 3, 100);
    if (subjectErr) errors.subject = subjectErr;
    const messageErr = validateRequired(contact.message, 'Message', 10, 1500);
    if (messageErr) errors.message = messageErr;
    setContactErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setSending(true);
    try {
      const res = await api.submitContactMessage({
        name: contact.name.trim(),
        email: contact.email.trim(),
        phone: contact.phone.trim(),
        subject: contact.subject,
        message: contact.message.trim(),
      });
      setSent(true);
      setContact({ name: '', email: '', phone: '', subject: CONTACT_SUBJECTS[0], message: '' });
      toast.success('Message sent', res.message);
    } catch (error) {
      toast.error('Could not send your message', getErrorMessage(error));
    } finally {
      setSending(false);
    }
  };

  const navLinks = [
    { id: 'how-it-works', label: 'How It Works' },
    { id: 'benefits', label: 'Features' },
    { id: 'faq', label: 'FAQs' },
    { id: 'contact', label: 'Contact' },
  ];

  const scrollTo = (id: string) => {
    setMobileNav(false);
    document.getElementById(id)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
  };

  const heroDescription = useMemo(
    () =>
      'Explore available parking spaces, request your preferred eligible bay and receive your digital allotment letter - all through one simple platform.',
    [],
  );

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper text-ink">
      <header
        className={cn(
          'fixed inset-x-0 top-0 z-50 transition-all duration-300',
          scrolled ? 'border-b border-ink/8 bg-white/85 shadow-sm backdrop-blur-xl' : 'bg-transparent',
        )}
      >
        <div className="mx-auto flex h-[68px] max-w-[1240px] items-center justify-between gap-4 px-5">
          <Link to="/" className="group inline-flex items-center gap-2.5" aria-label="Ratna Corp.">
            <span className="inline-flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-ink/10">
              <img src="/ratna-logo.png" alt="" className="h-full w-full scale-125 object-contain" />
            </span>
            <span className="font-display text-[20px] font-extrabold tracking-tight text-ink">Ratna Corp.</span>
          </Link>
          <nav className="hidden items-center gap-0.5 lg:flex" aria-label="Landing navigation">
            {navLinks.map((link) => (
              <button
                key={link.id}
                type="button"
                onClick={() => scrollTo(link.id)}
                className={cn(
                  'relative rounded-lg px-3.5 py-2 text-[13px] font-semibold transition',
                  activeSection === link.id ? 'text-ink' : 'text-ink-500 hover:bg-ink/[0.04] hover:text-ink',
                )}
              >
                {link.label}
                <span
                  className={cn(
                    'absolute inset-x-3 -bottom-0.5 h-0.5 rounded-full bg-brand-500 transition-opacity',
                    activeSection === link.id ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </button>
            ))}
          </nav>
          <div className="hidden items-center gap-2 sm:flex">
            {signedIn ? (
              <Button variant="dark" onClick={() => navigate(homePath)} rightIcon={<ArrowRight className="h-4 w-4" />}>
                Open your portal
              </Button>
            ) : (
              <Button onClick={() => navigate('/login')} rightIcon={<ArrowRight className="h-4 w-4" />}>
                Resident Sign In
              </Button>
            )}
          </div>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-ink/10 bg-white/80 text-ink backdrop-blur sm:hidden"
            onClick={() => setMobileNav((v) => !v)}
            aria-label={mobileNav ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileNav}
          >
            {mobileNav ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {mobileNav ? (
          <div className="border-t border-ink/8 bg-white/95 px-5 py-4 backdrop-blur-xl sm:hidden">
            <nav className="flex flex-col gap-1">
              {navLinks.map((link) => (
                <button
                  key={link.id}
                  type="button"
                  onClick={() => scrollTo(link.id)}
                  className="rounded-lg px-3 py-2.5 text-left text-sm font-semibold text-ink-600 hover:bg-ink/[0.05]"
                >
                  {link.label}
                </button>
              ))}
            </nav>
            <div className="mt-3 flex flex-col gap-2 border-t border-ink/8 pt-3">
              {signedIn ? (
                <Button variant="dark" onClick={() => navigate(homePath)}>
                  Open your portal
                </Button>
              ) : (
                <>
                  <Button variant="outline" onClick={() => navigate('/login')}>
                    Resident Sign In
                  </Button>
                  <Button onClick={() => navigate('/invite')}>Activate your account</Button>
                </>
              )}
            </div>
          </div>
        ) : null}
      </header>

      {/* ── Scene 1: hero ─────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden pb-20 pt-28 sm:pb-28 sm:pt-32 lg:pb-36 lg:pt-36">
        <div className="pointer-events-none absolute inset-0 -z-10" aria-hidden>
          <div className="grid-paper absolute inset-0 opacity-60 [mask-image:linear-gradient(to_bottom,black,transparent_88%)]" />
          <div className="absolute -right-32 -top-24 h-[520px] w-[520px] rounded-full bg-brand-200/40 blur-3xl" />
          <div className="absolute -left-24 top-72 h-[380px] w-[380px] rounded-full bg-navy-100/80 blur-3xl" />
        </div>

        <div className="mx-auto grid max-w-[1240px] items-center gap-14 px-5 lg:grid-cols-[1.02fr_0.98fr] lg:gap-8">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-ink/10 bg-white/80 py-1.5 pl-2.5 pr-3.5 text-[10.5px] font-bold uppercase tracking-[0.15em] text-ink-500 shadow-sm backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" /> Ratna Corp. · Resident parking portal
            </span>
            <h1 className="mt-5 font-display text-[44px] font-extrabold leading-[0.98] tracking-[-0.04em] text-ink sm:text-[62px] lg:text-[68px]">
              Your Parking.
              <br />
              Your Choice.
              <br />
              <span className="relative inline-block text-brand-600">
                Simplified.
                <svg className="absolute -bottom-2 left-0 h-3 w-full text-brand-300" viewBox="0 0 320 12" preserveAspectRatio="none" aria-hidden>
                  <path d="M3 9C70 2 210 2 317 7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" />
                </svg>
              </span>
            </h1>
            <p className="mt-7 max-w-xl text-[15.5px] leading-relaxed text-ink-500 sm:text-[17px]">{heroDescription}</p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              {signedIn ? (
                <Button size="lg" onClick={() => navigate(homePath)} rightIcon={<ArrowRight className="h-4.5 w-4.5" />}>
                  Open your portal
                </Button>
              ) : (
                <Button size="lg" onClick={() => navigate('/login')} rightIcon={<ArrowRight className="h-4.5 w-4.5" />}>
                  Resident Sign In
                </Button>
              )}
              <Button size="lg" variant="outline" onClick={() => navigate('/invite')} leftIcon={<Mail className="h-4.5 w-4.5" />}>
                Activate Your Account
              </Button>
            </div>
            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[12.5px] font-medium text-ink-400">
              {['2-minute registration', 'No paperwork', 'Digital allotment letter'].map((item) => (
                <span key={item} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-leaf-600" aria-hidden /> {item}
                </span>
              ))}
            </div>
          </div>

          <div className="animate-fade-up [animation-delay:140ms]">
            <HeroScene />
          </div>
        </div>

        <div className="mx-auto mt-16 hidden max-w-[1240px] px-5 sm:block">
          <button
            type="button"
            onClick={() => scrollTo('how-it-works')}
            className="group inline-flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.16em] text-ink-300 transition hover:text-ink-500"
          >
            Scroll to explore
            <span className="flex h-7 w-7 items-center justify-center rounded-full border border-ink/15 transition group-hover:border-ink/30">
              <ArrowDown className="h-3.5 w-3.5 animate-bounce motion-reduce:animate-none" />
            </span>
          </button>
        </div>
      </section>

      {/* ── Scene 2: how it works ─────────────────────────────────────────── */}
      <section id="how-it-works" className="relative scroll-mt-24 border-y border-ink/8 bg-cream py-20 sm:py-28">
        <div className="mx-auto max-w-[1240px] px-5">
          <Reveal className="mx-auto max-w-2xl text-center">
            <p className="eyebrow">How it works</p>
            <h2 className="mt-3 font-display text-[34px] font-extrabold leading-tight tracking-tight text-ink sm:text-[46px]">
              From your flat details to your allotment letter.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
              Four simple steps - whether you are requesting your first bay or adding another space for your home.
            </p>
          </Reveal>
          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { icon: UserRound, title: 'Register with your flat details', text: 'Sign up with your residential project, block and flat number. The parking office reviews your profile.' },
              { icon: Search, title: 'Explore available parking', text: 'Open the live layout for your basement and see every bay, its type and current status at a glance.' },
              { icon: MousePointerClick, title: 'Hold and request your bay', text: 'Tap an available bay to hold it briefly, confirm the terms and submit your request before it expires.' },
              { icon: FileCheck2, title: 'Get confirmed and download', text: 'After approval you receive a confirmation and can download your digital allotment letter.' },
            ].map((step, index) => (
              <Reveal key={step.title} delay={index * 80}>
                <div className="group relative h-full rounded-2xl border border-ink/8 bg-white p-6 shadow-card transition hover:-translate-y-1 hover:shadow-pop">
                  <div className="flex items-center justify-between">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-paper text-ink transition group-hover:bg-ink group-hover:text-white">
                      <step.icon className="h-5 w-5" aria-hidden />
                    </span>
                    <span className="font-display text-[34px] font-extrabold leading-none text-ink/10">0{index + 1}</span>
                  </div>
                  <h3 className="mt-5 text-[15.5px] font-bold text-ink">{step.title}</h3>
                  <p className="mt-2 text-[13px] leading-relaxed text-ink-400">{step.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ── Scene 3: availability ────────────────────────────────────────── */}
      <section id="availability" className="relative scroll-mt-24 py-20 sm:py-28">
        <div className="mx-auto max-w-[1240px] px-5">
          <AvailabilityScene />
        </div>
      </section>

      {/* ── Scene 4: selection ───────────────────────────────────────────── */}
      <section id="selection" className="relative scroll-mt-24 border-y border-ink/8 bg-cream py-20 sm:py-28">
        <div className="mx-auto max-w-[1240px] px-5">
          <SelectionScene />
        </div>
      </section>

      {/* ── Scene 5: tracking ────────────────────────────────────────────── */}
      <section id="tracking" className="relative scroll-mt-24 py-20 sm:py-28">
        <div className="mx-auto max-w-[1240px] px-5">
          <TrackingScene />
        </div>
      </section>

      {/* ── Scene 6: allotment letter ────────────────────────────────────── */}
      <section id="documents" className="relative scroll-mt-24 border-y border-ink/8 bg-cream py-20 sm:py-28">
        <div className="mx-auto max-w-[1240px] px-5">
          <LetterScene />
        </div>
      </section>

      {/* ── Scene 7: benefits ───────────────────────────────────────────── */}
      <section id="benefits" className="relative scroll-mt-24 px-5 py-20 sm:py-28">
        <BenefitsScene />
      </section>

      {/* ── Scene 8: FAQ ─────────────────────────────────────────────────── */}
      <section className="border-y border-ink/8 bg-cream py-20 sm:py-24">
        <FaqScene />
      </section>

      {/* ── Contact support ─────────────────────────────────────────────── */}
      <section id="contact" className="scroll-mt-24 py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1240px] gap-10 px-5 lg:grid-cols-[0.9fr_1.1fr]">
          <Reveal>
            <p className="eyebrow">Contact support</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
              Need assistance with your parking?
            </h2>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-ink-400">
              Have a question about your parking request, account, allotment or residential project? Contact the Ratna
              Corp. resident support team.
            </p>
            <div className="mt-8 space-y-3">
              {[
                { icon: Mail, title: 'Email', value: 'crmsupport@ratnacorp.com', href: 'mailto:crmsupport@ratnacorp.com' },
                { icon: Phone, title: 'Phone', value: '+91 90169 61474', href: 'tel:+919016961474' },
                { icon: MapPin, title: 'For residents of', value: 'Ratna Corp. residential projects', href: null },
              ].map((item) => {
                const content = (
                  <>
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper text-ink">
                      <item.icon className="h-4.5 w-4.5" aria-hidden />
                    </span>
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wider text-ink-300">{item.title}</p>
                      <p className="text-sm font-semibold text-ink">{item.value}</p>
                    </div>
                  </>
                );
                return item.href ? (
                  <a key={item.title} href={item.href} className="flex items-center gap-3.5 rounded-2xl border border-ink/8 bg-white p-4 transition hover:border-brand-300 hover:shadow-sm">
                    {content}
                  </a>
                ) : (
                  <div key={item.title} className="flex items-center gap-3.5 rounded-2xl border border-ink/8 bg-white p-4">
                    {content}
                  </div>
                );
              })}
            </div>
            <div className="mt-6 rounded-2xl border border-ink/8 bg-white/60 p-4 text-[12.5px] leading-relaxed text-ink-400">
              <span className="font-semibold text-ink-600">Resident access?</span> Accounts are activated through a Ratna
              Corp. invitation. Already activated?{' '}
              <Link to="/login" className="font-semibold text-brand-700 underline-offset-4 hover:underline">Sign in</Link> or{' '}
              <Link to="/invite" className="font-semibold text-brand-700 underline-offset-4 hover:underline">activate your account</Link>.
            </div>
          </Reveal>

          <Reveal delay={100}>
            <div className="rounded-3xl border border-ink/8 bg-white p-6 shadow-card sm:p-8">
              {sent ? (
                <div className="mb-5">
                  <Alert tone="success" title="Message received">
                    Thanks for reaching out - your support request is with the Ratna Corp. team and we’ll respond as soon as we can.
                  </Alert>
                </div>
              ) : null}
              <form onSubmit={(e) => void handleContact(e)} noValidate className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Full name" htmlFor="contact-name" error={contactErrors.name} required>
                    <input id="contact-name" value={contact.name} onChange={(e) => setContact({ ...contact, name: e.target.value })} className="field-input" placeholder="e.g. Ananya Rao" autoComplete="name" />
                  </Field>
                  <Field label="Email address" htmlFor="contact-email" error={contactErrors.email} required>
                    <input id="contact-email" type="email" value={contact.email} onChange={(e) => setContact({ ...contact, email: e.target.value })} className="field-input" placeholder="you@example.com" autoComplete="email" />
                  </Field>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="Phone (optional)" htmlFor="contact-phone">
                    <input id="contact-phone" value={contact.phone} onChange={(e) => setContact({ ...contact, phone: e.target.value })} className="field-input" placeholder="+91 98765 43210" autoComplete="tel" />
                  </Field>
                  <Field label="Subject" htmlFor="contact-subject" error={contactErrors.subject} required>
                    <select id="contact-subject" value={contact.subject} onChange={(e) => setContact({ ...contact, subject: e.target.value })} className="field-select">
                      {CONTACT_SUBJECTS.map((subject) => (
                        <option key={subject} value={subject}>{subject}</option>
                      ))}
                    </select>
                  </Field>
                </div>
                <Field label="Message" htmlFor="contact-message" error={contactErrors.message} required>
                  <textarea id="contact-message" rows={5} value={contact.message} onChange={(e) => setContact({ ...contact, message: e.target.value })} className="field-textarea resize-none" placeholder="Tell us about your parking request, account or the help you need…" />
                </Field>
                <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                  <p className="text-xs leading-relaxed text-ink-400">We use the details you submit only to respond to your support request.</p>
                  <Button type="submit" loading={sending} rightIcon={<Send className="h-4 w-4" />} className="w-full sm:w-auto">
                    Send message
                  </Button>
                </div>
              </form>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ── Final CTA ───────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden border-y border-ink/8 bg-ink py-20 text-white sm:py-24">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          <div className="absolute -left-24 top-0 h-72 w-72 rounded-full bg-brand-500/25 blur-3xl" />
          <div className="absolute -right-20 bottom-0 h-80 w-80 rounded-full bg-navy-500/30 blur-3xl" />
        </div>
        <Reveal className="relative mx-auto max-w-[820px] px-5 text-center">
          <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-brand-300">Ratna Corp. · Resident portal</p>
          <h2 className="mt-4 font-display text-[34px] font-extrabold leading-[1.05] tracking-tight text-white sm:text-[50px]">
            Your Parking Journey Starts Here.
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-[15px] leading-relaxed text-white/60">
            Access your Ratna Corp. residential parking portal and manage your parking experience with ease.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Button size="lg" onClick={() => navigate('/login')} rightIcon={<ArrowRight className="h-4.5 w-4.5" />}>
              Resident Sign In
            </Button>
            <Button size="lg" variant="ghost" className="border border-white/30 text-white hover:bg-white/10" onClick={() => navigate('/invite')}>
              Activate Your Account
            </Button>
          </div>
        </Reveal>
      </section>

      {/* ── Footer ──────────────────────────────────────────────────────── */}
      <footer className="bg-ink pb-10 pt-14 text-white">
        <div className="mx-auto max-w-[1240px] px-5">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.5fr_0.8fr_0.8fr_1fr]">
            <div>
              <Brand light />
              <p className="mt-4 max-w-xs text-[13px] leading-relaxed text-white/50">
                A secure digital parking management platform for Ratna Corp. residential projects.
              </p>
              <div className="mt-5">
                <RatnaCorpLockup light />
              </div>
              <SocialLinks light className="mt-5" />
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/35">Explore</p>
              <ul className="mt-3.5 space-y-2.5 text-[13.5px] text-white/65">
                <li><button type="button" onClick={() => scrollTo('how-it-works')} className="transition hover:text-white">How It Works</button></li>
                <li><button type="button" onClick={() => scrollTo('benefits')} className="transition hover:text-white">Features</button></li>
                <li><button type="button" onClick={() => scrollTo('faq')} className="transition hover:text-white">FAQs</button></li>
              </ul>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/35">Resident Access</p>
              <ul className="mt-3.5 space-y-2.5 text-[13.5px] text-white/65">
                <li><Link to="/login" className="transition hover:text-white">Sign In</Link></li>
                <li><Link to="/invite" className="transition hover:text-white">Activate Account</Link></li>
              </ul>
            </div>
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/35">Support</p>
              <ul className="mt-3.5 space-y-2.5 text-[13.5px] text-white/65">
                <li>
                  <a href="mailto:crmsupport@ratnacorp.com" className="flex items-center gap-2 transition hover:text-white">
                    <Mail className="h-3.5 w-3.5 text-white/35" /> crmsupport@ratnacorp.com
                  </a>
                </li>
                <li>
                  <a href="tel:+919016961474" className="flex items-center gap-2 transition hover:text-white">
                    <Phone className="h-3.5 w-3.5 text-white/35" /> +91 90169 61474
                  </a>
                </li>
              </ul>
            </div>
          </div>
          <div className="mt-12 border-t border-white/10 pt-6 text-[12px] text-white/40">
            <p>© 2026 Ratna Corp.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
