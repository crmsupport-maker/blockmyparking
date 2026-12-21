import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Accessibility,
  ArrowRight,
  ArrowUpRight,
  BellRing,
  Bike,
  CarFront,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  ClipboardList,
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
  Timer,
  Truck,
  UserRound,
  X,
  Zap,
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

const HERO_SLOTS: { label: string; type: keyof typeof HERO_ICONS; status: keyof typeof SLOT_STATUS_META }[] = [
  { label: 'A-101', type: 'car', status: 'allocated' },
  { label: 'A-102', type: 'car', status: 'allocated' },
  { label: 'A-103', type: 'ev', status: 'available' },
  { label: 'A-104', type: 'car', status: 'locked' },
  { label: 'A-105', type: 'suv', status: 'pending' },
  { label: 'A-106', type: 'compact', status: 'available' },
  { label: 'A-107', type: 'accessible', status: 'reserved' },
  { label: 'A-108', type: 'car', status: 'available' },
  { label: 'A-109', type: 'ev', status: 'available' },
  { label: 'A-110', type: 'car', status: 'unavailable' },
  { label: 'A-111', type: 'bike', status: 'available' },
  { label: 'A-112', type: 'suv', status: 'allocated' },
];

const HERO_ICONS = {
  car: CarFront,
  compact: CarFront,
  suv: Truck,
  ev: Zap,
  bike: Bike,
  accessible: Accessibility,
};

const STEPS = [
  {
    icon: UserRound,
    title: 'Register with your flat details',
    text: 'Sign up with your residential project, block and flat number. Your profile is reviewed by the Ratna Corp. parking office.',
  },
  {
    icon: Search,
    title: 'Explore available parking',
    text: 'Open the live parking layout for your basement and see every bay, its type, zone and current status at a glance.',
  },
  {
    icon: MousePointerClick,
    title: 'Hold and request your bay',
    text: 'Tap an available bay to hold it for a short time, then confirm the terms and submit your request before the hold expires.',
  },
  {
    icon: FileCheck2,
    title: 'Get confirmed and download',
    text: 'Once the parking office approves your request, you receive a confirmation and can download your digital allotment letter.',
  },
];

const BENEFITS = [
  { icon: Clock, title: 'Check availability anytime', text: 'See which parking bays are open before you leave home - no phone calls or office visits.' },
  { icon: MousePointerClick, title: 'Choose from eligible spaces', text: 'Only bays in your registered block are shown, so every option is relevant to you.' },
  { icon: FileCheck2, title: 'No unnecessary paperwork', text: 'Your request, approval and allotment letter are handled digitally from start to finish.' },
  { icon: ClipboardCheck, title: 'Transparent tracking', text: 'Follow your request from submission to approval with a clear, visible status.' },
  { icon: BellRing, title: 'Updates that reach you', text: 'Get notified when your request is reviewed, approved, rejected or when a hold expires.' },
  { icon: FileText, title: 'Digital allotment letters', text: 'Download your allotment letter whenever you need it - no printed copies to chase.' },
  { icon: CarFront, title: 'Your parking, always accessible', text: 'View your allocation details and documents from any device, whenever you need them.' },
];

const FAQS = [
  {
    q: 'How do I register?',
    a: 'Create your resident profile with your project, block and flat number. Your account starts with customer access, and the Ratna Corp. parking office can help you with any details that need correction.',
  },
  {
    q: 'How do I find an available parking space?',
    a: 'After signing in, open “Find parking”. The live layout shows every bay in your block with a colour for its status - green bays are available and ready for a request.',
  },
  {
    q: 'Can I temporarily hold a parking bay?',
    a: 'Yes. When you choose an available bay it is held for you for a short window (15 minutes by default) while you complete your request. If you do not submit in time, the hold is released and you are notified.',
  },
  {
    q: 'What happens after submitting my request?',
    a: 'Your request enters the review queue and the bay is marked as pending approval. The parking office reviews it and either approves it, rejects it with a reason, or suggests another bay.',
  },
  {
    q: 'How will I know if my request is approved?',
    a: 'You receive an in-app notification (and an email when enabled) as soon as a decision is made. Your booking page also shows the latest status and timeline.',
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

const STATUS_HELP: Record<SlotStatus, string> = {
  available: 'Open and ready - choose this bay to start your request.',
  locked: 'Someone is completing a request right now. It frees up automatically if they do not finish.',
  pending: 'A request for this bay is waiting for approval.',
  approved: 'Approved - the allotment letter is being prepared.',
  allocated: 'This bay has been allotted to a resident.',
  occupied: 'The allotted vehicle is already parked here.',
  reserved: 'Kept by Ratna Corp. for visitors, emergencies or staff.',
  unavailable: 'Not open for parking right now - maintenance or blocked.',
};

function MiniHeroBoard() {
  return (
    <div className="relative mx-auto w-full max-w-[540px]">
      <div className="absolute -inset-8 -z-10 rounded-[42px] bg-gradient-to-br from-brand-100 via-navy-50 to-brand-50 blur-2xl" aria-hidden />
      <div className="rounded-[26px] border border-ink/10 bg-white p-4 shadow-ink sm:p-5">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-ink-300">Live parking board · Preview</p>
            <p className="mt-0.5 text-[15px] font-bold text-ink">Block A · Basement 1</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-leaf-200 bg-leaf-50 px-2.5 py-1 text-[11px] font-semibold text-leaf-800">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-leaf-500" />
            6 open bays
          </span>
        </div>

        <div className="mt-4 grid grid-cols-4 gap-2 rounded-2xl bg-paper/80 p-2.5">
          {HERO_SLOTS.map((slot) => {
            const meta = SLOT_STATUS_META[slot.status];
            const Icon = HERO_ICONS[slot.type];
            return (
              <div
                key={slot.label}
                className={cn(
                  'relative flex h-[58px] flex-col justify-between rounded-xl border-2 px-2 py-1.5',
                  meta.tile,
                  slot.status === 'locked' && 'ring-2 ring-sun-500 ring-offset-1 ring-offset-paper',
                )}
              >
                <span className="flex items-center justify-between font-mono text-[10.5px] font-bold leading-none">
                  {slot.label}
                  <Icon className="h-3 w-3 opacity-60" aria-hidden />
                </span>
                <span className="flex items-center gap-1 text-[9px] font-semibold leading-none">
                  <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} />
                  {slot.status === 'locked' ? '08:42' : meta.short}
                </span>
                {slot.status === 'locked' ? (
                  <span className="absolute -right-1.5 -top-2 rounded-full bg-brand-600 px-1.5 py-0.5 text-[8.5px] font-bold uppercase leading-none text-white">
                    You
                  </span>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="mt-3.5 flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
          {(['available', 'locked', 'pending', 'allocated', 'reserved'] as const).map((status) => (
            <span key={status} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-400">
              <span className={cn('h-2 w-2 rounded-[3px]', SLOT_STATUS_META[status].swatch)} />
              {SLOT_STATUS_META[status].short}
            </span>
          ))}
        </div>
      </div>

      <div className="absolute -right-3 -top-6 hidden w-[218px] animate-float rounded-2xl border border-ink/10 bg-ink p-3.5 text-white shadow-ink sm:block motion-reduce:animate-none">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-brand-200">
            <Timer className="h-3.5 w-3.5" /> Hold active
          </span>
          <span className="font-mono text-[12px] font-bold text-white">08:42</span>
        </div>
        <p className="mt-2 text-[13px] font-semibold">Slot A-104 is yours</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-white/55">Complete the request before the hold expires.</p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-[58%] rounded-full bg-brand-400" />
        </div>
      </div>

      <div className="absolute -bottom-7 -left-3 hidden w-[236px] animate-float rounded-2xl border border-ink/10 bg-white p-3.5 shadow-pop [animation-delay:1.2s] sm:block motion-reduce:animate-none">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-600">
            <FileCheck2 className="h-4.5 w-4.5" />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[12.5px] font-bold text-ink">Allotment letter ready</p>
            <p className="truncate font-mono text-[10px] text-ink-400">BMP/AL/BMP/2026/00001/V1</p>
          </div>
        </div>
        <div className="mt-2.5 flex items-center justify-between rounded-lg bg-paper px-2.5 py-1.5">
          <span className="text-[11px] font-medium text-ink-400">Parking A-104 · PDF</span>
          <span className="text-[11px] font-bold text-brand-700">Download</span>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  const { status, homePath } = useAuth();
  const navigate = useNavigate();
  const toast = useToast();
  const [mobileNav, setMobileNav] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [contact, setContact] = useState({ name: '', email: '', phone: '', subject: CONTACT_SUBJECTS[0], message: '' });
  const [contactErrors, setContactErrors] = useState<Record<string, string>>({});
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const signedIn = status === 'signed_in';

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
    { href: '#how-it-works', label: 'How it works' },
    { href: '#availability', label: 'Parking availability' },
    { href: '#why-bmp', label: 'Why BMP' },
    { href: '#faq', label: 'FAQ' },
    { href: '#contact', label: 'Support' },
  ];

  return (
    <div className="min-h-screen overflow-x-hidden bg-paper text-ink">
      {/* ── Navbar ───────────────────────────────────────────────────────── */}
      <header className="nav-blur sticky top-0 z-50 border-b border-ink/8">
        <div className="mx-auto flex h-[68px] max-w-[1200px] items-center justify-between gap-4 px-5">
          <Brand />
          <nav className="hidden items-center gap-1 lg:flex" aria-label="Landing navigation">
            {navLinks.map((link) => (
              <a
                key={link.href}
                href={link.href}
                className="rounded-lg px-3.5 py-2 text-[13.5px] font-semibold text-ink-500 transition hover:bg-ink/[0.05] hover:text-ink"
              >
                {link.label}
              </a>
            ))}
          </nav>
          <div className="hidden items-center gap-2 sm:flex">
            {signedIn ? (
              <Button variant="dark" onClick={() => navigate(homePath)} rightIcon={<ArrowRight className="h-4 w-4" />}>
                Open your portal
              </Button>
            ) : (
              <>
                <Button variant="ghost" onClick={() => navigate('/login')}>
                  Resident Sign In
                </Button>
                <Button onClick={() => navigate('/invite')} rightIcon={<ArrowRight className="h-4 w-4" />}>
                  Activate account
                </Button>
              </>
            )}
          </div>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-ink/10 bg-white text-ink sm:hidden"
            onClick={() => setMobileNav((v) => !v)}
            aria-label={mobileNav ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileNav}
          >
            {mobileNav ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
        {mobileNav ? (
          <div className="border-t border-ink/8 bg-cream px-5 py-4 sm:hidden">
            <nav className="flex flex-col gap-1">
              {navLinks.map((link) => (
                <a
                  key={link.href}
                  href={link.href}
                  onClick={() => setMobileNav(false)}
                  className="rounded-lg px-3 py-2.5 text-sm font-semibold text-ink-600 hover:bg-ink/[0.05]"
                >
                  {link.label}
                </a>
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

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      <section className="relative">
        <div className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden>
          <div className="grid-paper absolute inset-0 opacity-70 [mask-image:linear-gradient(to_bottom,black,transparent_85%)]" />
          <div className="absolute -right-40 -top-32 h-[480px] w-[480px] rounded-full bg-brand-200/40 blur-3xl" />
          <div className="absolute -left-32 top-64 h-[360px] w-[360px] rounded-full bg-navy-100/70 blur-3xl" />
        </div>

        <div className="mx-auto grid max-w-[1200px] items-center gap-14 px-5 pb-24 pt-12 lg:grid-cols-[1.04fr_0.96fr] lg:gap-10 lg:pb-32 lg:pt-20">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-ink/10 bg-white/80 py-1.5 pl-2.5 pr-3.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-500 shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              Ratna Corp. · Resident parking portal
            </span>

            <h1 className="mt-5 font-display text-[42px] font-extrabold leading-[1.03] tracking-[-0.035em] text-ink sm:text-[58px] lg:text-[62px]">
              Your Parking.
              <br />
              Your Choice.
              <br />
              <span className="relative inline-block text-brand-600">
                Simplified.
                <svg
                  className="absolute -bottom-2 left-0 h-3 w-full text-brand-300"
                  viewBox="0 0 320 12"
                  preserveAspectRatio="none"
                  aria-hidden
                >
                  <path d="M3 9C70 2 210 2 317 7" stroke="currentColor" strokeWidth="4" strokeLinecap="round" fill="none" />
                </svg>
              </span>
            </h1>

            <p className="mt-7 max-w-xl text-[16px] leading-relaxed text-ink-500 sm:text-[17px]">
              Explore available parking spaces, request your preferred eligible bay and receive your digital allotment
              letter - all in one simple resident portal.
            </p>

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

            <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] font-medium text-ink-400">
              {['2-minute registration', 'No paperwork', 'Digital allotment letter'].map((item) => (
                <span key={item} className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-leaf-600" aria-hidden />
                  {item}
                </span>
              ))}
            </div>
          </div>

          <div className="animate-fade-up [animation-delay:120ms]">
            <MiniHeroBoard />
          </div>
        </div>
      </section>

      {/* ── How it works ─────────────────────────────────────────────────── */}
      <section id="how-it-works" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-20 sm:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="eyebrow">How it works</p>
          <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
            From your flat details to your allotment letter.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-ink-400">
            Four simple steps - whether you are requesting your first bay or adding another space for your home.
          </p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <div
              key={step.title}
              className="group relative rounded-2xl border border-ink/8 bg-white p-6 shadow-card transition hover:-translate-y-1 hover:shadow-pop"
            >
              <div className="flex items-center justify-between">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-paper text-ink transition group-hover:bg-ink group-hover:text-white">
                  <step.icon className="h-5 w-5" aria-hidden />
                </span>
                <span className="font-display text-[34px] font-extrabold leading-none text-ink/10">0{index + 1}</span>
              </div>
              <h3 className="mt-5 text-[16px] font-bold text-ink">{step.title}</h3>
              <p className="mt-2 text-[13.5px] leading-relaxed text-ink-400">{step.text}</p>
            </div>
          ))}
        </div>

        <div className="mt-10 flex flex-col items-center justify-between gap-4 rounded-2xl border border-brand-100 bg-brand-50/70 px-6 py-5 sm:flex-row">
          <div className="flex items-center gap-3.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-600 shadow-sm">
              <Clock className="h-5 w-5" aria-hidden />
            </span>
            <p className="text-sm leading-relaxed text-ink-600">
              <span className="font-semibold text-ink">Your hold is temporary.</span> A bay stays yours only while you
              complete the request - after that it returns to the available pool for your neighbours.
            </p>
          </div>
          <Link
            to={signedIn ? homePath : '/login'}
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-bold text-brand-700 underline-offset-4 hover:underline"
          >
            {signedIn ? 'Open your portal' : 'Sign in to get started'} <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* ── Live parking availability ────────────────────────────────────── */}
      <section id="availability" className="scroll-mt-24 border-y border-ink/8 bg-cream py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-5 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
          <div>
            <p className="eyebrow">Live parking availability</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
              Every colour tells you something.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
              The parking layout updates in real time, so you always see the truth about each bay before you make a
              choice. Here is what the colours mean.
            </p>
            <div className="mt-6 inline-flex items-center gap-2.5 rounded-xl border border-ink/10 bg-white px-4 py-3 text-[13px] font-medium text-ink-500 shadow-sm">
              <Clock className="h-4 w-4 text-brand-600" aria-hidden />
              Holds expire on their own - stale holds are released automatically.
            </div>
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {SLOT_STATUS_ORDER.map((status) => {
              const meta = SLOT_STATUS_META[status];
              return (
                <div key={status} className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5">
                  <span className={cn('mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border', meta.tile)}>
                    <span className={cn('h-2.5 w-2.5 rounded-full', meta.dot)} />
                  </span>
                  <div>
                    <p className="text-[13.5px] font-bold text-ink">{meta.label}</p>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-ink-400">{STATUS_HELP[status]}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Why use BMP ──────────────────────────────────────────────────── */}
      <section id="why-bmp" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-20 sm:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="eyebrow">Why use BMP</p>
          <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
            Parking that works around your day.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-ink-400">
            A simpler, more transparent way to handle residential parking for you and your neighbours.
          </p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {BENEFITS.map((benefit) => (
            <div
              key={benefit.title}
              className="rounded-3xl border border-ink/8 bg-white p-6 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <benefit.icon className="h-4.5 w-4.5" aria-hidden />
              </span>
              <h3 className="mt-4 text-[15.5px] font-bold text-ink">{benefit.title}</h3>
              <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-400">{benefit.text}</p>
            </div>
          ))}
          <div className="flex flex-col justify-between rounded-3xl bg-ink p-6 text-white shadow-ink">
            <div>
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.13em] text-white/70">
                Resident first
              </span>
              <h3 className="mt-4 font-display text-[21px] font-extrabold leading-tight text-white">
                Ready to find your parking?
              </h3>
              <p className="mt-2 text-[13px] leading-relaxed text-white/60">
                Sign in to see your block's live layout, or activate the account your society invited you to.
              </p>
            </div>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => navigate('/login')}>
                Resident Sign In
              </Button>
              <Button size="sm" variant="outline" className="border-white/25 text-white hover:bg-white/10" onClick={() => navigate('/invite')}>
                Activate account
              </Button>
            </div>
          </div>
        </div>
      </section>

      {/* ── Your parking, made simple ────────────────────────────────────── */}
      <section className="border-y border-ink/8 bg-cream py-20 sm:py-24">
        <div className="mx-auto max-w-[1200px] px-5">
          <div className="grid gap-10 lg:grid-cols-[0.9fr_1.1fr] lg:items-center">
            <div>
              <p className="eyebrow">Your parking, made simple</p>
              <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
                One place for your requests, allocation and documents.
              </h2>
              <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
                No more visiting the office to ask about your parking. Sign in to see where things stand and keep
                everything you need in your own account.
              </p>
              <Button className="mt-6" onClick={() => navigate('/login')} rightIcon={<ArrowRight className="h-4 w-4" />}>
                Go to my parking
              </Button>
            </div>
            <div className="space-y-3">
              {[
                {
                  icon: ClipboardList,
                  title: 'Track your request',
                  text: 'See the current status and the full timeline of your request - submitted, under review, approved or rejected.',
                },
                {
                  icon: CarFront,
                  title: 'View your allocation',
                  text: 'Your bay number, basement, booking reference and allocation details stay available whenever you need them.',
                },
                {
                  icon: FileText,
                  title: 'Keep your documents',
                  text: 'Allotment letters and other shared documents live in your private document vault, ready to download.',
                },
              ].map((item) => (
                <div key={item.title} className="flex items-start gap-3.5 rounded-2xl border border-ink/8 bg-white p-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                    <item.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <div>
                    <p className="text-[14px] font-bold text-ink">{item.title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-400">{item.text}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────────────────────────── */}
      <section id="faq" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-20 sm:py-28">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="eyebrow">Questions, answered</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
              Everything you might ask before getting started.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
              Still curious about something? Send a note below and the Ratna Corp. resident support team will get back to
              you.
            </p>
            <a href="#contact" className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 underline-offset-4 hover:underline">
              Ask a question <ArrowRight className="h-4 w-4" />
            </a>
          </div>
          <div className="space-y-2.5">
            {FAQS.map((faq, index) => {
              const open = openFaq === index;
              return (
                <div
                  key={faq.q}
                  className={cn('overflow-hidden rounded-2xl border bg-white transition', open ? 'border-ink/15 shadow-card' : 'border-ink/8')}
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaq(open ? null : index)}
                    className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                    aria-expanded={open}
                  >
                    <span className="text-[14.5px] font-semibold text-ink">{faq.q}</span>
                    <ChevronDown className={cn('h-4 w-4 shrink-0 text-ink-400 transition-transform', open && 'rotate-180')} aria-hidden />
                  </button>
                  {open ? (
                    <p className="animate-fade-in px-5 pb-5 text-[13.5px] leading-relaxed text-ink-400">{faq.a}</p>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── Contact support ──────────────────────────────────────────────── */}
      <section id="contact" className="scroll-mt-24 border-t border-ink/8 bg-cream py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-5 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="eyebrow">Contact support</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
              Need Assistance with Your Parking?
            </h2>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-ink-400">
              Have a question about your parking request, account, allotment or residential project? Contact the Ratna
              Corp. resident support team for assistance.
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
                  <a
                    key={item.title}
                    href={item.href}
                    className="flex items-center gap-3.5 rounded-2xl border border-ink/8 bg-white p-4 transition hover:border-brand-300 hover:shadow-sm"
                  >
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
              <Link to="/login" className="font-semibold text-brand-700 underline-offset-4 hover:underline">
                Sign in
              </Link>{' '}
              or{' '}
              <Link to="/invite" className="font-semibold text-brand-700 underline-offset-4 hover:underline">
                activate your account
              </Link>
              .
            </div>
          </div>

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
                  <input
                    id="contact-name"
                    value={contact.name}
                    onChange={(e) => setContact({ ...contact, name: e.target.value })}
                    className="field-input"
                    placeholder="e.g. Ananya Rao"
                    autoComplete="name"
                  />
                </Field>
                <Field label="Email address" htmlFor="contact-email" error={contactErrors.email} required>
                  <input
                    id="contact-email"
                    type="email"
                    value={contact.email}
                    onChange={(e) => setContact({ ...contact, email: e.target.value })}
                    className="field-input"
                    placeholder="you@example.com"
                    autoComplete="email"
                  />
                </Field>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Phone (optional)" htmlFor="contact-phone">
                  <input
                    id="contact-phone"
                    value={contact.phone}
                    onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                    className="field-input"
                    placeholder="+91 98765 43210"
                    autoComplete="tel"
                  />
                </Field>
                <Field label="Subject" htmlFor="contact-subject" error={contactErrors.subject} required>
                  <select
                    id="contact-subject"
                    value={contact.subject}
                    onChange={(e) => setContact({ ...contact, subject: e.target.value })}
                    className="field-select"
                  >
                    {CONTACT_SUBJECTS.map((subject) => (
                      <option key={subject} value={subject}>
                        {subject}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Message" htmlFor="contact-message" error={contactErrors.message} required>
                <textarea
                  id="contact-message"
                  rows={5}
                  value={contact.message}
                  onChange={(e) => setContact({ ...contact, message: e.target.value })}
                  className="field-textarea resize-none"
                  placeholder="Tell us about your parking request, account or the help you need…"
                />
              </Field>
              <div className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
                <p className="text-xs leading-relaxed text-ink-400">
                  We use the details you submit only to respond to your support request.
                </p>
                <Button type="submit" loading={sending} rightIcon={<Send className="h-4 w-4" />} className="w-full sm:w-auto">
                  Send message
                </Button>
              </div>
            </form>
          </div>
        </div>
      </section>

      {/* ── Footer ───────────────────────────────────────────────────────── */}
      <footer className="bg-ink text-white">
        <div className="mx-auto max-w-[1200px] px-5 py-14">
          <div className="grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.5fr_0.8fr_0.8fr_1fr]">
            <div>
              <Brand light />
              <p className="mt-4 max-w-xs text-[13.5px] leading-relaxed text-white/50">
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
                <li><a href="#how-it-works" className="transition hover:text-white">How it works</a></li>
                <li><a href="#why-bmp" className="transition hover:text-white">Features</a></li>
                <li><a href="#faq" className="transition hover:text-white">FAQs</a></li>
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
