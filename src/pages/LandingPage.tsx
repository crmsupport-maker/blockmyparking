import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Accessibility,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  BellRing,
  Bike,
  Building2,
  CarFront,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardCheck,
  Clock,
  FileCheck2,
  FileText,
  History,
  Layers,
  Lock,
  Mail,
  MapPin,
  Menu,
  MousePointerClick,
  Phone,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Timer,
  Truck,
  UserCog,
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
import { CONTACT_SUBJECTS, ROLE_META, SLOT_STATUS_META, SLOT_STATUS_ORDER } from '@/lib/constants';
import { cn, getErrorMessage } from '@/lib/utils';
import { isEmail, validateRequired } from '@/lib/validation';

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
    title: 'Activate your resident profile',
    text: 'Use your Ratna Corp. invitation to access BMP. Your project, block, flat and apartment configuration are prefilled by the parking office.',
  },
  {
    icon: Search,
    title: 'Explore the live layout',
    text: 'See every bay in your basement, colour-coded by real-time status, with zone, slot type and dimensions at a glance.',
  },
  {
    icon: MousePointerClick,
    title: 'Hold and request your bay',
    text: 'Tap an available bay to lock it atomically for a short window, then confirm the terms and submit your request before the hold expires.',
  },
  {
    icon: FileCheck2,
    title: 'Get approved, download your letter',
    text: 'Once the Ratna Corp. parking office approves, a versioned PDF allotment letter is generated automatically and stored privately for you.',
  },
];

const FEATURES = [
  {
    icon: Lock,
    title: 'Atomic slot locking',
    text: 'Firestore transactions guarantee two residents can never hold the same bay. Expired holds release themselves automatically.',
  },
  {
    icon: ClipboardCheck,
    title: 'Review that leaves a trail',
    text: 'Every request moves through submitted → under review → approved, rejected, expired or cancelled, with a visible timeline for residents.',
  },
  {
    icon: FileCheck2,
    title: 'Versioned allotment letters',
    text: 'Approval triggers a branded PDF letter with a unique document reference. Reassignments reissue a new version and retire the old one.',
  },
  {
    icon: ShieldCheck,
    title: 'Four roles, strict boundaries',
    text: 'Developer, Admin, Editor and Customer permissions are enforced by custom claims, Security Rules and server-side RBAC — never by the browser.',
  },
  {
    icon: Layers,
    title: 'Inventory that scales',
    text: 'Create bays one at a time or import a whole basement from CSV/XLSX, upload your layout reference image and override any slot status.',
  },
  {
    icon: BarChart3,
    title: 'CRM, reports & audit logs',
    text: 'Search residents, review allocations, export occupancy reports and inspect a tamper-resistant log of every sensitive action.',
  },
];

const ROLE_CARDS = [
  {
    role: 'viewer' as const,
    icon: CarFront,
    points: ['See live availability in your own block', 'Hold one bay at a time and submit requests', 'Download your own allotment letters & documents'],
  },
  {
    role: 'editor' as const,
    icon: ClipboardCheck,
    points: ['Pick up and annotate booking requests', 'Maintain parking inventory within limits', 'Search customer records and view reports'],
  },
  {
    role: 'admin' as const,
    icon: Building2,
    points: ['Approve, reject, reassign or revoke allocations', 'Manage projects, blocks, basements and slots', 'Generate letters, run expiry sweeps, message CRM'],
  },
  {
    role: 'developer' as const,
    icon: UserCog,
    points: ['Everything an Admin can do, plus:', 'Assign roles & configure Editor permissions', 'Tune booking rules, manage settings, full audit access'],
  },
];

const FAQS = [
  {
    q: 'What is BMP?',
    a: 'BMP — Block My Parking is Ratna Corp.’s residential parking management platform. Residents of Ratna Corp. projects use it to view eligible parking, request a bay and track their allocation. Authorized company staff use it to maintain inventory, review requests and issue digital allotment letters.',
  },
  {
    q: 'How does the temporary hold on a parking space work?',
    a: 'When you select an available bay it is locked for you using an atomic database transaction, so nobody else can take it while you complete the request. The default hold window is 15 minutes and is configurable by the platform administrator. If you do not submit before it expires, the bay returns to the available pool and you are notified.',
  },
  {
    q: 'What happens after I submit a parking request?',
    a: 'The bay moves to “Pending approval” and your request enters the review queue. The Ratna Corp. parking office can mark it under review, add internal notes, approve it (allotting the bay and generating your PDF letter), reject it with a reason, or reassign a different bay. Every step appears in your notifications.',
  },
  {
    q: 'Who can see my personal details and documents?',
    a: 'Only you and authorized Ratna Corp. staff can read your profile, requests and documents. Documents live in private storage and are never served directly from the browser — every download is authorized by the backend. Staff capabilities are separated by role, and every sensitive action is written to an audit log.',
  },
  {
    q: 'How is existing parking inventory managed?',
    a: 'Ratna Corp. staff create the project, block and basement records, then add parking bays individually or import them in bulk from Excel or CSV with parking number, type, zone, grid position and dimensions. A ready-to-use template is available inside the import wizard.',
  },
  {
    q: 'Which services power BMP?',
    a: 'BMP uses Firebase Authentication and Cloud Firestore for identity and data, private file storage for documents, and server-side functions for trusted operations. Security rules and server-side role checks protect every record, and the client never writes business data directly.',
  },
];

function MiniHeroBoard() {
  return (
    <div className="relative mx-auto w-full max-w-[540px]">
      <div className="absolute -inset-8 -z-10 rounded-[42px] bg-gradient-to-br from-brand-100 via-sun-50 to-leaf-50 blur-2xl" aria-hidden />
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

      {/* Floating hold card */}
      <div className="absolute -right-3 -top-6 hidden w-[218px] animate-float rounded-2xl border border-ink/10 bg-ink p-3.5 text-white shadow-ink sm:block motion-reduce:animate-none">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-sun-200">
            <Timer className="h-3.5 w-3.5" /> Hold active
          </span>
          <span className="font-mono text-[12px] font-bold text-white">08:42</span>
        </div>
        <p className="mt-2 text-[13px] font-semibold">Slot A-104 is yours</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-white/55">Complete the request before the hold expires.</p>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-[58%] rounded-full bg-sun-400" />
        </div>
      </div>

      {/* Floating letter card */}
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
    { href: '#features', label: 'Features' },
    { href: '#roles', label: 'Roles' },
    { href: '#faq', label: 'FAQ' },
    { href: '#contact', label: 'Contact' },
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
                    Sign in
                  </Button>
                  <Button onClick={() => navigate('/invite')}>Activate account</Button>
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
          <div className="absolute -left-32 top-64 h-[360px] w-[360px] rounded-full bg-sun-100/70 blur-3xl" />
        </div>

        <div className="mx-auto grid max-w-[1200px] items-center gap-14 px-5 pb-24 pt-12 lg:grid-cols-[1.04fr_0.96fr] lg:gap-10 lg:pb-32 lg:pt-20">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-ink/10 bg-white/80 py-1.5 pl-2.5 pr-3.5 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-500 shadow-sm">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              Ratna Corp. · Residential parking platform
            </span>

            <h1 className="mt-5 font-display text-[42px] font-extrabold leading-[1.03] tracking-[-0.035em] text-ink sm:text-[58px] lg:text-[62px]">
              Parking Management.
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
              A smarter way to manage residential parking across Ratna Corp. projects. Explore available spaces, request
              your preferred eligible bay and track your parking allocation through one secure digital platform.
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
              {['2-minute registration', 'No paperwork', 'Instant PDF allotment letter'].map((item) => (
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

      {/* ── Stats band ───────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-[1200px] px-5">
        <div className="relative overflow-hidden rounded-[28px] bg-ink px-6 py-8 text-white shadow-ink sm:px-10 sm:py-10">
          <div className="pointer-events-none absolute -right-16 -top-20 h-64 w-64 rounded-full bg-brand-600/30 blur-3xl" aria-hidden />
          <div className="pointer-events-none absolute -bottom-24 left-1/3 h-56 w-56 rounded-full bg-leaf-500/15 blur-3xl" aria-hidden />
          <div className="relative grid gap-7 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { value: '7', label: 'live parking states', sub: 'From available to occupied — always in sync.' },
              { value: '4', label: 'role-based workspaces', sub: 'Customer, Editor, Admin and Developer.' },
              { value: '0', label: 'direct client writes', sub: 'Every change is validated server-side.' },
              { value: 'PDF', label: 'versioned allotment letters', sub: 'Generated on approval, stored privately.' },
            ].map((stat) => (
              <div key={stat.label} className="border-l border-white/10 pl-5 first:border-l-0 first:pl-0 sm:first:border-l sm:first:pl-5 lg:first:border-l-0 lg:first:pl-0">
                <p className="font-display text-[38px] font-extrabold leading-none tracking-tight text-white sm:text-[42px]">
                  {stat.value}
                </p>
                <p className="mt-2 text-sm font-semibold text-white">{stat.label}</p>
                <p className="mt-1 text-[12.5px] leading-relaxed text-white/50">{stat.sub}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How it works ─────────────────────────────────────────────────── */}
      <section id="how-it-works" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-20 sm:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="eyebrow">How it works</p>
          <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
            From resident profile to allotment letter in four steps.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-ink-400">
            Residents and authorized Ratna Corp. staff use one platform: residents choose an eligible bay, while the
            parking office reviews and allots it with a complete digital record.
          </p>
        </div>

        <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((step, index) => (
            <div key={step.title} className="group relative rounded-2xl border border-ink/8 bg-white p-6 shadow-card transition hover:-translate-y-1 hover:shadow-pop">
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
              <span className="font-semibold text-ink">One active request at a time.</span> A resident can hold one parking
              space at a time by default — so one household can’t camp on multiple bays while deciding.
            </p>
          </div>
          <Link
            to={signedIn ? homePath : '/invite'}
            className="inline-flex shrink-0 items-center gap-1.5 text-sm font-bold text-brand-700 underline-offset-4 hover:underline"
          >
            {signedIn ? 'Open your portal' : 'Activate your account'} <ArrowUpRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {/* ── Features bento ───────────────────────────────────────────────── */}
      <section id="features" className="scroll-mt-24 border-y border-ink/8 bg-cream py-20 sm:py-28">
        <div className="mx-auto max-w-[1200px] px-5">
          <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <p className="eyebrow">Built for residential parking</p>
              <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
                One calm system for residents and Ratna Corp. staff.
              </h2>
            </div>
            <p className="max-w-md text-[15px] leading-relaxed text-ink-400">
              Built on Firebase Authentication, Cloud Firestore, Cloud Storage and Cloud Functions — with security rules
              that keep every write on the server.
            </p>
          </div>

          <div className="mt-12 grid gap-4 lg:grid-cols-3">
            {/* Highlight card */}
            <div className="relative overflow-hidden rounded-3xl bg-ink p-7 text-white shadow-ink lg:col-span-2 lg:p-9">
              <div className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-brand-600/30 blur-3xl" aria-hidden />
              <div className="relative flex h-full flex-col justify-between gap-8">
                <div className="max-w-lg">
                  <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.13em] text-white/70">
                    <Sparkles className="h-3.5 w-3.5 text-brand-300" /> Live availability board
                  </span>
                  <h3 className="mt-5 font-display text-[26px] font-extrabold leading-tight tracking-tight text-white sm:text-[32px]">
                    A parking layout your residents can actually read.
                  </h3>
                  <p className="mt-3 text-[14.5px] leading-relaxed text-white/60">
                    Bays are arranged by zone, row and column so the digital layout mirrors your basement. Every status
                    change — a neighbour’s hold, a pending request, an allotment — appears live, without refreshing the page.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 sm:grid-cols-4">
                  {(['available', 'locked', 'pending', 'allocated'] as const).map((status) => (
                    <div key={status} className="rounded-xl bg-white/[0.06] p-3">
                      <span className={cn('inline-block h-2 w-2 rounded-[3px]', SLOT_STATUS_META[status].swatch)} />
                      <p className="mt-2 text-[12px] font-semibold text-white">{SLOT_STATUS_META[status].short}</p>
                      <p className="mt-0.5 text-[11px] text-white/45">
                        {status === 'available'
                          ? 'Ready to request'
                          : status === 'locked'
                            ? 'Short atomic hold'
                            : status === 'pending'
                              ? 'Awaiting decision'
                              : 'Allotted to a resident'}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Bell card */}
            <div className="flex flex-col justify-between rounded-3xl border border-ink/8 bg-white p-7 shadow-card">
              <div>
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sun-50 text-sun-700">
                  <BellRing className="h-5 w-5" aria-hidden />
                </span>
                <h3 className="mt-5 text-[17px] font-bold text-ink">Notifications that keep everyone in the loop</h3>
                <p className="mt-2 text-[13.5px] leading-relaxed text-ink-400">
                  Submission, review, approval, rejection, hold expiry and letter readiness all raise in-app notifications
                  and can be emailed through a configurable provider.
                </p>
              </div>
              <div className="mt-6 space-y-2">
                {[
                  { label: 'Booking approved — parking A-104 allotted', tone: 'bg-leaf-50 text-leaf-700' },
                  { label: 'Your allotment letter is ready', tone: 'bg-brand-50 text-brand-700' },
                  { label: 'Hold on A-103 expires in 05:00', tone: 'bg-sun-50 text-sun-700' },
                ].map((n) => (
                  <div key={n.label} className="flex items-center gap-2.5 rounded-xl border border-ink/8 bg-paper/60 px-3 py-2.5">
                    <span className={cn('flex h-7 w-7 shrink-0 items-center justify-center rounded-lg', n.tone)}>
                      <BellRing className="h-3.5 w-3.5" />
                    </span>
                    <span className="truncate text-[12.5px] font-medium text-ink-600">{n.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {FEATURES.map((feature) => (
              <div key={feature.title} className="rounded-3xl border border-ink/8 bg-white p-6 shadow-card transition hover:-translate-y-0.5 hover:shadow-pop">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-paper text-ink">
                  <feature.icon className="h-4.5 w-4.5" aria-hidden />
                </span>
                <h3 className="mt-4 text-[15.5px] font-bold text-ink">{feature.title}</h3>
                <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-400">{feature.text}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Roles ────────────────────────────────────────────────────────── */}
      <section id="roles" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-20 sm:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="eyebrow">Role-based access</p>
          <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[42px]">
            Four roles. Clear boundaries. No grey areas.
          </h2>
          <p className="mt-4 text-[15.5px] leading-relaxed text-ink-400">
            Four roles keep access controlled across Ratna Corp.’s platform. Permissions are stored as custom claims and
            enforced again on the server: a customer only sees their own records, an Editor cannot approve allotments, and
            only a Developer can provision privileged accounts.
          </p>
        </div>

        <div className="mt-12 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {ROLE_CARDS.map((card, index) => {
            const meta = ROLE_META[card.role];
            const dark = index === 3;
            return (
              <div
                key={card.role}
                className={cn(
                  'flex flex-col rounded-3xl border p-6 shadow-card transition hover:-translate-y-1',
                  dark ? 'border-ink bg-ink text-white shadow-ink' : 'border-ink/8 bg-white',
                )}
              >
                <div className="flex items-center justify-between">
                  <span
                    className={cn(
                      'flex h-11 w-11 items-center justify-center rounded-xl',
                      dark ? 'bg-white/10 text-brand-300' : 'bg-paper text-ink',
                    )}
                  >
                    <card.icon className="h-5 w-5" aria-hidden />
                  </span>
                  <span className={cn('rounded-full border px-2.5 py-1 text-[11px] font-semibold', meta.chip)}>{meta.title}</span>
                </div>
                <h3 className={cn('mt-5 text-[18px] font-bold', dark ? 'text-white' : 'text-ink')}>{meta.label}</h3>
                <p className={cn('mt-1.5 text-[13px] leading-relaxed', dark ? 'text-white/55' : 'text-ink-400')}>{meta.blurb}</p>
                <ul className="mt-5 space-y-2.5">
                  {card.points.map((point) => (
                    <li key={point} className={cn('flex items-start gap-2 text-[13px] leading-snug', dark ? 'text-white/80' : 'text-ink-600')}>
                      <Check className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', dark ? 'text-leaf-400' : 'text-leaf-600')} aria-hidden />
                      {point}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* ── Status legend ────────────────────────────────────────────────── */}
      <section className="border-y border-ink/8 bg-cream py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-5 lg:grid-cols-[0.85fr_1.15fr] lg:items-center">
          <div>
            <p className="eyebrow">The status colour language</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
              Every colour means one thing.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
              Residents and staff see the same truthful picture of every bay. Colours update in real time from the database
              — green to request, yellow while someone is deciding, blue while a request awaits approval, red once allotted
              or blocked and grey when Ratna Corp. has reserved the bay.
            </p>
            <div className="mt-6 inline-flex items-center gap-2.5 rounded-xl border border-ink/10 bg-white px-4 py-3 text-[13px] font-medium text-ink-500 shadow-sm">
              <History className="h-4 w-4 text-brand-600" aria-hidden />
              Holds expire on their own — the sweeper releases stale locks and requests every few minutes.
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
                    <p className="mt-0.5 text-[12px] leading-relaxed text-ink-400">{meta.description}</p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ── FAQ ──────────────────────────────────────────────────────────── */}
      <section id="faq" className="mx-auto max-w-[1200px] scroll-mt-24 px-5 py-20 sm:py-28">
        <div className="grid gap-10 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <p className="eyebrow">Questions, answered</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
              Everything you might ask before trying BMP.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-ink-400">
              Still curious about something? Send us a note below and a member of the BMP team will get back to you.
            </p>
            <a href="#contact" className="mt-5 inline-flex items-center gap-1.5 text-sm font-bold text-brand-700 underline-offset-4 hover:underline">
              Ask a question <ArrowRight className="h-4 w-4" />
            </a>
          </div>
          <div className="space-y-2.5">
            {FAQS.map((faq, index) => {
              const open = openFaq === index;
              return (
                <div key={faq.q} className={cn('overflow-hidden rounded-2xl border bg-white transition', open ? 'border-ink/15 shadow-card' : 'border-ink/8')}>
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

      {/* ── Contact ──────────────────────────────────────────────────────── */}
      <section id="contact" className="scroll-mt-24 border-t border-ink/8 bg-cream py-20 sm:py-24">
        <div className="mx-auto grid max-w-[1200px] gap-10 px-5 lg:grid-cols-[0.9fr_1.1fr]">
          <div>
            <p className="eyebrow">Support</p>
            <h2 className="mt-3 font-display text-[32px] font-extrabold leading-tight tracking-tight text-ink sm:text-[40px]">
              Need Assistance with Your Parking?
            </h2>
            <p className="mt-4 max-w-lg text-[15px] leading-relaxed text-ink-400">
              Have a question about your parking request, account, allotment or residential project? Contact the Ratna
              Corp. support team for assistance.
            </p>
            <div className="mt-8 space-y-3">
              {[
                { icon: Mail, title: 'Email', value: 'crmsupport@ratnacorp.com', href: 'mailto:crmsupport@ratnacorp.com' },
                { icon: Phone, title: 'Phone', value: '+91 90169 61474', href: 'tel:+919016961474' },
                { icon: MapPin, title: 'Coverage', value: 'Ratna Corp. residential projects', href: null },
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
                  Thanks for reaching out — your support request is with the Ratna Corp. team and we’ll respond as soon as we can.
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
          <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.45fr_0.65fr_0.8fr_0.9fr]">
            <div>
              <div className="flex flex-wrap items-center gap-4">
                <Brand light />
                <span className="hidden h-8 w-px bg-white/15 sm:block" />
                <RatnaCorpLockup light />
              </div>
              <p className="mt-4 max-w-sm text-[13.5px] leading-relaxed text-white/50">
                A secure digital parking management platform for Ratna Corp. residential projects.
              </p>
              <div className="mt-5 flex flex-wrap gap-2">
                {[
                  { icon: ShieldCheck, label: 'Secure access' },
                  { icon: UserCog, label: 'Role-based permissions' },
                  { icon: FileText, label: 'Digital allotment records' },
                ].map((item) => (
                  <span
                    key={item.label}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] font-medium text-white/60"
                  >
                    <item.icon className="h-3 w-3 text-brand-300" aria-hidden /> {item.label}
                  </span>
                ))}
              </div>
              <SocialLinks light className="mt-5" />
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/35">Platform</p>
              <ul className="mt-3.5 space-y-2.5 text-[13.5px] text-white/65">
                <li><a href="#how-it-works" className="transition hover:text-white">How it works</a></li>
                <li><a href="#features" className="transition hover:text-white">Features</a></li>
                <li><a href="#roles" className="transition hover:text-white">Roles</a></li>
                <li><a href="#faq" className="transition hover:text-white">FAQ</a></li>
              </ul>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/35">Resident Access</p>
              <ul className="mt-3.5 space-y-2.5 text-[13.5px] text-white/65">
                <li><Link to="/login" className="transition hover:text-white">Sign In</Link></li>
                <li><Link to="/invite" className="transition hover:text-white">Activate Account</Link></li>
                <li><Link to="/forgot-password" className="transition hover:text-white">Forgot Password</Link></li>
              </ul>
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/35">Support</p>
              <ul className="mt-3.5 space-y-2.5 text-[13.5px] text-white/65">
                <li>
                  <a href="#contact" className="transition hover:text-white">Contact Support</a>
                </li>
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
