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
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-600',
    tile: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:border-emerald-500 hover:bg-emerald-100',
    swatch: 'bg-emerald-600',
    hex: '#16A34A',
    selectable: true,
  },
  locked: {
    label: 'Temporarily locked',
    short: 'On hold',
    customerLabel: 'On hold',
    description: 'Held briefly by a resident while they complete their request.',
    chip: 'border-amber-400 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
    tile: 'border-amber-400 bg-amber-50 text-amber-900',
    swatch: 'bg-amber-500',
    hex: '#CA8A04',
    selectable: false,
  },
  pending: {
    label: 'Pending approval',
    short: 'Pending',
    customerLabel: 'Awaiting approval',
    description: 'A booking request for this slot is waiting for review.',
    chip: 'border-blue-300 bg-blue-50 text-blue-800',
    dot: 'bg-blue-600',
    tile: 'border-blue-300 bg-blue-50 text-blue-900',
    swatch: 'bg-blue-600',
    hex: '#2563EB',
    selectable: false,
  },
  approved: {
    label: 'Approved — letter pending',
    short: 'Approved',
    customerLabel: 'Approved',
    description: 'Approved by the society; the allotment letter is being generated.',
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-600',
    tile: 'border-emerald-300 bg-emerald-50 text-emerald-900',
    swatch: 'bg-emerald-600',
    hex: '#16A34A',
    selectable: false,
  },
  allocated: {
    label: 'Allocated',
    short: 'Allocated',
    customerLabel: 'Allocated',
    description: 'Allotted to a resident with an active allotment letter.',
    chip: 'border-red-300 bg-red-50 text-red-800',
    dot: 'bg-red-600',
    tile: 'border-red-300 bg-red-50 text-red-900',
    swatch: 'bg-red-600',
    hex: '#DC2626',
    selectable: false,
  },
  occupied: {
    label: 'Occupied',
    short: 'Occupied',
    customerLabel: 'Occupied',
    description: 'Handover recorded — the vehicle is parked in this slot.',
    chip: 'border-rose-300 bg-rose-100 text-rose-900',
    dot: 'bg-rose-800',
    tile: 'border-rose-400 bg-rose-100 text-rose-900',
    swatch: 'bg-rose-800',
    hex: '#991B1B',
    selectable: false,
  },
  reserved: {
    label: 'Reserved',
    short: 'Reserved',
    customerLabel: 'Reserved',
    description: 'Reserved by the society (e.g. visitor, emergency or staff parking).',
    chip: 'border-slate-300 bg-slate-100 text-slate-700',
    dot: 'bg-slate-500',
    tile: 'border-slate-300 bg-slate-100 text-slate-700',
    swatch: 'bg-slate-500',
    hex: '#64748B',
    selectable: false,
  },
  unavailable: {
    label: 'Unavailable',
    short: 'Unavailable',
    customerLabel: 'Unavailable',
    description: 'Blocked for maintenance, deactivated or otherwise not offered.',
    chip: 'border-slate-400 bg-slate-200/80 text-slate-700',
    dot: 'bg-red-700',
    tile: 'slot-unavailable border-slate-400 text-slate-700',
    swatch: 'bg-slate-400',
    hex: '#DC2626',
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
    chip: 'border-blue-300 bg-blue-50 text-blue-800',
    dot: 'bg-blue-600',
    description: 'Request received and queued for review by the society office.',
    terminal: false,
  },
  pending_review: {
    label: 'Under review',
    chip: 'border-amber-400 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
    description: 'The society office is reviewing your request.',
    terminal: false,
  },
  approved: {
    label: 'Approved',
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-800',
    dot: 'bg-emerald-600',
    description: 'Approved — your allotment letter is being generated.',
    terminal: false,
  },
  allocated: {
    label: 'Allocated',
    chip: 'border-red-300 bg-red-50 text-red-800',
    dot: 'bg-red-600',
    description: 'Parking allotted. Your allotment letter is ready to download.',
    terminal: false,
  },
  occupied: {
    label: 'Occupied',
    chip: 'border-rose-300 bg-rose-100 text-rose-900',
    dot: 'bg-rose-800',
    description: 'Handover recorded — vehicle parked in the allotted space.',
    terminal: false,
  },
  rejected: {
    label: 'Rejected',
    chip: 'border-red-300 bg-red-50 text-red-800',
    dot: 'bg-red-600',
    description: 'The request was declined and the slot released.',
    terminal: true,
  },
  expired: {
    label: 'Expired',
    chip: 'border-amber-400 bg-amber-50 text-amber-800',
    dot: 'bg-amber-500',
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
    blurb: 'Ratna Corp. front-desk staff who help with booking review, inventory upkeep, customers and reports within boundaries set by the Developer.',
    chip: 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800',
    home: '/editor',
  },
  admin: {
    label: 'Admin',
    title: 'Admin',
    blurb: 'Ratna Corp. parking managers who approve bookings, allot parking, manage inventory and projects, generate letters and run reports.',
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
  'Account Assistance',
  'Parking Request',
  'Allotment Letter',
  'Technical Support',
  'General Support',
];

