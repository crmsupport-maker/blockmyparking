import type {
  BookingStatus,
  Role,
  SlotStatus,
  SlotType,
} from '@/types';

// ── Slot statuses ────────────────────────────────────────────────────────────
// Colour language: green = available, yellow = temporarily locked,
// blue = pending approval, red = allocated / unavailable, grey = reserved.

export interface SlotStatusMeta {
  label: string;
  short: string;
  customerLabel: string;
  description: string;
  /** Pill/chip classes */
  chip: string;
  /** Small indicator dot */
  dot: string;
  /** Interactive tile classes (layout grid) */
  tile: string;
  /** Solid swatch for legends / charts */
  swatch: string;
  hex: string;
  /** Whether a customer can newly select this slot */
  selectable: boolean;
}

export const SLOT_STATUS_META: Record<SlotStatus, SlotStatusMeta> = {
  available: {
    label: 'Available',
    short: 'Available',
    customerLabel: 'Available',
    description: 'Open for residents to hold and request.',
    chip: 'border-leaf-200 bg-leaf-50 text-leaf-800',
    dot: 'bg-leaf-500',
    tile: 'border-leaf-300 bg-leaf-50 text-leaf-900 hover:border-leaf-500 hover:bg-leaf-100 hover:shadow-md',
    swatch: 'bg-leaf-500',
    hex: '#10B981',
    selectable: true,
  },
  locked: {
    label: 'Temporarily locked',
    short: 'On hold',
    customerLabel: 'On hold',
    description: 'Held briefly by a resident while they complete their request.',
    chip: 'border-sun-200 bg-sun-50 text-sun-800',
    dot: 'bg-sun-500',
    tile: 'border-sun-300 bg-sun-50 text-sun-900',
    swatch: 'bg-sun-500',
    hex: '#F59E0B',
    selectable: false,
  },
  pending: {
    label: 'Pending approval',
    short: 'Pending',
    customerLabel: 'Awaiting approval',
    description: 'A booking request for this slot is waiting for review.',
    chip: 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800',
    dot: 'bg-sky-ink-500',
    tile: 'border-sky-ink-300 bg-sky-ink-50 text-sky-ink-900',
    swatch: 'bg-sky-ink-500',
    hex: '#3B82F6',
    selectable: false,
  },
  approved: {
    label: 'Approved — letter pending',
    short: 'Approved',
    customerLabel: 'Approved',
    description: 'Approved by the society; the allotment letter is being generated.',
    chip: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    dot: 'bg-indigo-500',
    tile: 'border-indigo-300 bg-indigo-50 text-indigo-900',
    swatch: 'bg-indigo-500',
    hex: '#6366F1',
    selectable: false,
  },
  allocated: {
    label: 'Allocated',
    short: 'Allocated',
    customerLabel: 'Allocated',
    description: 'Allotted to a resident with an active allotment letter.',
    chip: 'border-rose-200 bg-rose-50 text-rose-800',
    dot: 'bg-rose-500',
    tile: 'border-rose-300 bg-rose-50 text-rose-900',
    swatch: 'bg-rose-500',
    hex: '#F43F5E',
    selectable: false,
  },
  occupied: {
    label: 'Occupied',
    short: 'Occupied',
    customerLabel: 'Occupied',
    description: 'Handover recorded — the vehicle is parked in this slot.',
    chip: 'border-rose-300 bg-rose-100 text-rose-900',
    dot: 'bg-rose-700',
    tile: 'border-rose-400 bg-rose-100 text-rose-900',
    swatch: 'bg-rose-700',
    hex: '#BE123C',
    selectable: false,
  },
  reserved: {
    label: 'Reserved',
    short: 'Reserved',
    customerLabel: 'Reserved',
    description: 'Reserved by the society (e.g. visitor, emergency or staff parking).',
    chip: 'border-slate-300 bg-slate-100 text-slate-700',
    dot: 'bg-slate-400',
    tile: 'border-slate-300 bg-slate-100 text-slate-700',
    swatch: 'bg-slate-400',
    hex: '#94A3B8',
    selectable: false,
  },
  unavailable: {
    label: 'Unavailable',
    short: 'Unavailable',
    customerLabel: 'Unavailable',
    description: 'Blocked for maintenance, deactivated or otherwise not offered.',
    chip: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
    tile: 'slot-unavailable border-red-200 text-red-800',
    swatch: 'bg-red-500',
    hex: '#EF4444',
    selectable: false,
  },
};

export const SLOT_STATUS_ORDER: SlotStatus[] = [
  'available',
  'locked',
  'pending',
  'approved',
  'allocated',
  'occupied',
  'reserved',
  'unavailable',
];

/** Compact legend shown to customers (mirrors the 5 colour families). */
export const CUSTOMER_LEGEND: { statuses: SlotStatus[]; label: string; swatch: string }[] = [
  { statuses: ['available'], label: 'Available', swatch: 'bg-leaf-500' },
  { statuses: ['locked'], label: 'On hold (temporary lock)', swatch: 'bg-sun-500' },
  { statuses: ['pending', 'approved'], label: 'Pending approval', swatch: 'bg-sky-ink-500' },
  { statuses: ['allocated', 'occupied', 'unavailable'], label: 'Allocated / unavailable', swatch: 'bg-rose-500' },
  { statuses: ['reserved'], label: 'Reserved', swatch: 'bg-slate-400' },
];

// ── Slot types ───────────────────────────────────────────────────────────────

export interface SlotTypeMeta {
  label: string;
  short: string;
  description: string;
  /** Tailwind classes for a neutral type pill */
  chip: string;
}

export const SLOT_TYPE_META: Record<SlotType, SlotTypeMeta> = {
  standard: {
    label: 'Standard Car',
    short: 'Standard',
    description: 'Regular-sized sedan or hatchback bay.',
    chip: 'border-ink/10 bg-white text-ink-700',
  },
  compact: {
    label: 'Compact Car',
    short: 'Compact',
    description: 'Narrow bay suited to compact hatchbacks.',
    chip: 'border-teal-200 bg-teal-50 text-teal-800',
  },
  suv: {
    label: 'SUV / Large Car',
    short: 'SUV',
    description: 'Extra-length bay for SUVs and large vehicles.',
    chip: 'border-orange-200 bg-orange-50 text-orange-800',
  },
  ev: {
    label: 'EV Charging',
    short: 'EV',
    description: 'Bay equipped with an electric-vehicle charging point.',
    chip: 'border-lime-200 bg-lime-50 text-lime-800',
  },
  accessible: {
    label: 'Accessible',
    short: 'Accessible',
    description: 'Wide bay close to the lift, reserved for residents with accessibility needs.',
    chip: 'border-cyan-200 bg-cyan-50 text-cyan-800',
  },
  two_wheeler: {
    label: 'Two Wheeler',
    short: '2-Wheeler',
    description: 'Bay designated for motorcycles and scooters.',
    chip: 'border-violet-200 bg-violet-50 text-violet-800',
  },
  visitor: {
    label: 'Visitor',
    short: 'Visitor',
    description: 'Short-stay bay for guests of residents.',
    chip: 'border-pink-200 bg-pink-50 text-pink-800',
  },
};

export const SLOT_TYPE_ORDER: SlotType[] = [
  'standard',
  'compact',
  'suv',
  'ev',
  'accessible',
  'two_wheeler',
  'visitor',
];

// ── Booking statuses ─────────────────────────────────────────────────────────

export interface BookingStatusMeta {
  label: string;
  chip: string;
  dot: string;
  description: string;
  /** Terminal statuses are final unless staff perform another action. */
  terminal: boolean;
}

export const BOOKING_STATUS_META: Record<BookingStatus, BookingStatusMeta> = {
  submitted: {
    label: 'Submitted',
    chip: 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800',
    dot: 'bg-sky-ink-500',
    description: 'Request received and queued for review by the society office.',
    terminal: false,
  },
  pending_review: {
    label: 'Under review',
    chip: 'border-indigo-200 bg-indigo-50 text-indigo-800',
    dot: 'bg-indigo-500',
    description: 'The society office is reviewing your request.',
    terminal: false,
  },
  approved: {
    label: 'Approved',
    chip: 'border-leaf-200 bg-leaf-50 text-leaf-800',
    dot: 'bg-leaf-500',
    description: 'Approved — your allotment letter is being generated.',
    terminal: false,
  },
  allocated: {
    label: 'Allocated',
    chip: 'border-leaf-200 bg-leaf-50 text-leaf-800',
    dot: 'bg-leaf-600',
    description: 'Parking allotted. Your allotment letter is ready to download.',
    terminal: false,
  },
  occupied: {
    label: 'Occupied',
    chip: 'border-slate-300 bg-slate-100 text-slate-700',
    dot: 'bg-slate-500',
    description: 'Handover recorded — vehicle parked in the allotted space.',
    terminal: false,
  },
  rejected: {
    label: 'Rejected',
    chip: 'border-red-200 bg-red-50 text-red-700',
    dot: 'bg-red-500',
    description: 'The request was declined and the slot released.',
    terminal: true,
  },
  expired: {
    label: 'Expired',
    chip: 'border-sun-200 bg-sun-50 text-sun-800',
    dot: 'bg-sun-500',
    description: 'The request was not reviewed before its deadline and was released.',
    terminal: true,
  },
  cancelled: {
    label: 'Cancelled',
    chip: 'border-slate-300 bg-slate-100 text-slate-700',
    dot: 'bg-slate-500',
    description: 'The request or allocation was cancelled and the slot released.',
    terminal: true,
  },
};

export const BOOKING_STATUS_ORDER: BookingStatus[] = [
  'submitted',
  'pending_review',
  'approved',
  'allocated',
  'occupied',
  'rejected',
  'expired',
  'cancelled',
];

export const PENDING_BOOKING_STATUSES: BookingStatus[] = ['submitted', 'pending_review'];
export const ACTIVE_BOOKING_STATUSES: BookingStatus[] = ['submitted', 'pending_review'];
export const ALLOCATED_BOOKING_STATUSES: BookingStatus[] = ['approved', 'allocated', 'occupied'];

// ── Roles ────────────────────────────────────────────────────────────────────

export interface RoleMeta {
  label: string;
  /** Short role name used in tables */
  title: string;
  blurb: string;
  chip: string;
  home: string;
}

export const ROLE_META: Record<Role, RoleMeta> = {
  viewer: {
    label: 'Customer (Viewer)',
    title: 'Customer',
    blurb: 'Residents who explore availability, hold a slot, request parking and download their allotment letter.',
    chip: 'border-leaf-200 bg-leaf-50 text-leaf-800',
    home: '/portal',
  },
  editor: {
    label: 'Editor',
    title: 'Editor',
    blurb: 'Front-desk staff who help with booking review, inventory upkeep, customers and reports within boundaries set by the Developer.',
    chip: 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800',
    home: '/editor',
  },
  admin: {
    label: 'Admin',
    title: 'Admin',
    blurb: 'Society managers who approve bookings, allot parking, manage inventory and projects, generate letters and run reports.',
    chip: 'border-sun-200 bg-sun-50 text-sun-800',
    home: '/admin',
  },
  developer: {
    label: 'Developer',
    title: 'Developer',
    blurb: 'Platform owners with full control including role assignment, Editor permissions, booking engine rules and audit access.',
    chip: 'border-brand-200 bg-brand-50 text-brand-800',
    home: '/developer',
  },
};

export const ROLE_ORDER: Role[] = ['viewer', 'editor', 'admin', 'developer'];

export const CONTACT_SUBJECTS = [
  'General enquiry',
  'Request a product demo',
  'Onboarding my residential project',
  'Support for an existing resident',
  'Something else',
];

// ── Demo credentials (shown on the login screen ONLY in emulator mode) ───────

export const DEMO_PASSWORD = 'BmpDemo#2026';
export const DEMO_ACCOUNTS: { role: Role; label: string; email: string; name: string }[] = [
  { role: 'developer', label: 'Developer', email: 'developer@blockmyparking.test', name: 'Aarav Mehta' },
  { role: 'admin', label: 'Admin', email: 'admin@blockmyparking.test', name: 'Meera Nair' },
  { role: 'editor', label: 'Editor', email: 'editor@blockmyparking.test', name: 'Rohan Iyer' },
  { role: 'viewer', label: 'Customer', email: 'resident@blockmyparking.test', name: 'Kavya Reddy' },
];
