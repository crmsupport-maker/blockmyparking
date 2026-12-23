/**
 * SLA visibility & queue transparency (pure, unit-testable).
 *
 * Queue position is computed only among *comparable* requests (same project
 * and same active stage), ordered by manual priority then submission time.
 * Expected decision times come from configured SLA policies, optionally
 * counting business hours only; they are always estimates, never promises.
 */

export interface BusinessHours {
  startHour: number;
  endHour: number;
  /** Days open, 0 = Sunday … 6 = Saturday. */
  days: number[];
}

export interface SlaPolicy {
  acknowledgementMinutes: number;
  decisionMinutes: number;
  businessHoursOnly: boolean;
  businessHours: BusinessHours;
  /** Holidays as YYYY-MM-DD in the society timezone. */
  holidays: string[];
  /** Minutes east of UTC for the society (IST = 330). */
  timezoneOffsetMinutes: number;
}

export const DEFAULT_SLA_POLICY: SlaPolicy = {
  acknowledgementMinutes: 240,
  decisionMinutes: 2880,
  businessHoursOnly: false,
  businessHours: { startHour: 9, endHour: 18, days: [1, 2, 3, 4, 5, 6] },
  holidays: [],
  timezoneOffsetMinutes: 330,
};

const ACTIVE_REQUEST_STATUSES = ['submitted', 'pending_review'] as const;
export type ActiveRequestStatus = (typeof ACTIVE_REQUEST_STATUSES)[number];

export function isComparableStatus(status: string): status is ActiveRequestStatus {
  return (ACTIVE_REQUEST_STATUSES as readonly string[]).includes(status);
}

const DAY_MS = 86_400_000;

function localParts(ms: number, offsetMinutes: number) {
  const shifted = new Date(ms + offsetMinutes * 60_000);
  return {
    day: shifted.getUTCDay(),
    hour: shifted.getUTCHours(),
    minute: shifted.getUTCMinutes(),
    dateKey: shifted.toISOString().slice(0, 10),
  };
}

function isOpen(ms: number, policy: SlaPolicy): boolean {
  const { day, hour, dateKey } = localParts(ms, policy.timezoneOffsetMinutes);
  const bh = policy.businessHours;
  if (policy.holidays.includes(dateKey)) return false;
  if (!bh.days.includes(day)) return false;
  return hour >= bh.startHour && hour < bh.endHour;
}

/**
 * First open moment at or after `ms`: returns `ms` itself when already open,
 * the opening hour when on an open day but too early, else the next open day.
 */
function moveToOpening(ms: number, policy: SlaPolicy): number {
  const bh = policy.businessHours;
  let cursor = ms;
  for (let guard = 0; guard < 400; guard += 1) {
    if (isOpen(cursor, policy)) return cursor;
    const { hour, day, dateKey } = localParts(cursor, policy.timezoneOffsetMinutes);
    const local = new Date(cursor + policy.timezoneOffsetMinutes * 60_000);
    const openDay = bh.days.includes(day) && !policy.holidays.includes(dateKey);
    if (openDay && hour < bh.startHour) {
      local.setUTCHours(bh.startHour, 0, 0, 0);
      return local.getTime() - policy.timezoneOffsetMinutes * 60_000;
    }
    local.setUTCHours(0, 0, 0, 0);
    cursor = local.getTime() + DAY_MS - policy.timezoneOffsetMinutes * 60_000;
  }
  return cursor;
}

/** Adds `minutes` of SLA time, optionally counting business hours only. */
export function addSlaMinutes(startMs: number, minutes: number, policy: SlaPolicy): number {
  if (minutes <= 0) return startMs;
  if (!policy.businessHoursOnly) return startMs + minutes * 60_000;
  const bh = policy.businessHours;
  const openMinutes = Math.max(0, (bh.endHour - bh.startHour) * 60);
  if (openMinutes === 0) return startMs + minutes * 60_000;

  let remaining = minutes;
  let cursor = moveToOpening(startMs, policy);
  for (let guard = 0; guard < 400 && remaining > 0; guard += 1) {
    const { hour, minute } = localParts(cursor, policy.timezoneOffsetMinutes);
    const usedToday = (hour - bh.startHour) * 60 + minute;
    const leftToday = Math.max(0, openMinutes - usedToday);
    if (leftToday <= 0) {
      cursor = moveToOpening(cursor + 60_000, policy);
      continue;
    }
    const chunk = Math.min(remaining, leftToday);
    cursor += chunk * 60_000;
    remaining -= chunk;
    if (remaining > 0) cursor = moveToOpening(cursor + 60_000, policy);
  }
  return cursor;
}

export interface QueueRequest {
  id: string;
  projectId: string;
  status: string;
  submittedAt: number;
  /** Manual administrative priority (higher first), audit-logged by callers. */
  priority?: number;
}

export interface QueuePosition {
  /** 1-based position among comparable requests; null when not comparable. */
  position: number | null;
  ahead: number;
  comparable: number;
}

/** Position among comparable requests only (same project + active stage). */
export function computeQueuePosition(target: QueueRequest, peers: QueueRequest[]): QueuePosition {
  if (!isComparableStatus(target.status)) return { position: null, ahead: 0, comparable: 0 };
  const comparable = peers
    .filter((p) => p.projectId === target.projectId && isComparableStatus(p.status))
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0) || a.submittedAt - b.submittedAt || a.id.localeCompare(b.id));
  const index = comparable.findIndex((p) => p.id === target.id);
  if (index < 0) return { position: null, ahead: 0, comparable: comparable.length };
  return { position: index + 1, ahead: index, comparable: comparable.length };
}

export type SlaState = 'within' | 'approaching' | 'overdue' | 'met' | 'breached' | 'not_applicable';

export interface SlaAssessment {
  stage: 'acknowledgement' | 'decision' | 'closed';
  acknowledgementDueAt: number | null;
  decisionDueAt: number | null;
  /** The next deadline that still matters for this request. */
  dueAt: number | null;
  state: SlaState;
  overdueByMs: number;
  /** Clearly labelled estimate for residents; null when no reliable basis. */
  estimateLabel: string | null;
}

const APPROACHING_RATIO = 0.8;

/**
 * SLA assessment for one request. `decidedAt` is set for approved/rejected/
 * cancelled requests, which are evaluated against the decision target.
 */
export function assessSla(
  request: { submittedAt: number; status: string; decidedAt?: number | null },
  policy: SlaPolicy,
  nowMs: number,
): SlaAssessment {
  const ackDueAt = addSlaMinutes(request.submittedAt, policy.acknowledgementMinutes, policy);
  const decisionDueAt = addSlaMinutes(request.submittedAt, policy.decisionMinutes, policy);

  if (request.decidedAt) {
    const met = request.decidedAt <= decisionDueAt;
    return {
      stage: 'closed',
      acknowledgementDueAt: ackDueAt,
      decisionDueAt,
      dueAt: decisionDueAt,
      state: met ? 'met' : 'breached',
      overdueByMs: met ? 0 : request.decidedAt - decisionDueAt,
      estimateLabel: null,
    };
  }
  if (!isComparableStatus(request.status)) {
    return {
      stage: 'closed',
      acknowledgementDueAt: ackDueAt,
      decisionDueAt,
      dueAt: null,
      state: 'not_applicable',
      overdueByMs: 0,
      estimateLabel: null,
    };
  }

  const ackPending = request.status === 'submitted';
  const dueAt = ackPending ? ackDueAt : decisionDueAt;
  const windowStart = request.submittedAt;
  const windowMs = Math.max(1, dueAt - windowStart);
  const elapsed = nowMs - windowStart;
  let state: SlaState;
  if (nowMs > dueAt) state = 'overdue';
  else if (elapsed >= windowMs * APPROACHING_RATIO) state = 'approaching';
  else state = 'within';
  return {
    stage: ackPending ? 'acknowledgement' : 'decision',
    acknowledgementDueAt: ackDueAt,
    decisionDueAt,
    dueAt,
    state,
    overdueByMs: Math.max(0, nowMs - dueAt),
    estimateLabel: `Target decision by ${new Date(decisionDueAt).toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  };
}

/** Average processing minutes across decided requests (null when none). */
export function averageProcessingMinutes(requests: { submittedAt: number; decidedAt: number | null }[]): number | null {
  const decided = requests.filter((r) => r.decidedAt !== null && r.decidedAt >= r.submittedAt);
  if (decided.length === 0) return null;
  const total = decided.reduce((sum, r) => sum + (r.decidedAt! - r.submittedAt), 0);
  return Math.round(total / decided.length / 60_000);
}

/** Parses and bounds an admin-supplied policy (throws plain Error for callers to wrap). */
export function validateSlaPolicy(raw: unknown): SlaPolicy {
  const record = (raw ?? {}) as Record<string, unknown>;
  const int = (value: unknown, label: string, min: number, max: number, fallback: number): number => {
    if (value === undefined) return fallback;
    const n = Number(value);
    if (!Number.isInteger(n) || n < min || n > max) throw new Error(`${label} must be a whole number between ${min} and ${max}.`);
    return n;
  };
  const bh = (record.businessHours ?? {}) as Record<string, unknown>;
  const startHour = int(bh.startHour, 'Business opening hour', 0, 23, DEFAULT_SLA_POLICY.businessHours.startHour);
  const endHour = int(bh.endHour, 'Business closing hour', 0, 23, DEFAULT_SLA_POLICY.businessHours.endHour);
  if (endHour <= startHour) throw new Error('Business closing hour must be after the opening hour.');
  const days = Array.isArray(bh.days)
    ? [...new Set(bh.days.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))].sort()
    : DEFAULT_SLA_POLICY.businessHours.days;
  if (days.length === 0) throw new Error('Choose at least one working day.');
  const holidays = Array.isArray(record.holidays)
    ? [...new Set(record.holidays.filter((h): h is string => typeof h === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(h)))].slice(0, 100)
    : [];
  return {
    acknowledgementMinutes: int(record.acknowledgementMinutes, 'Acknowledgement target', 0, 60 * 24 * 7, DEFAULT_SLA_POLICY.acknowledgementMinutes),
    decisionMinutes: int(record.decisionMinutes, 'Decision target', 0, 60 * 24 * 60, DEFAULT_SLA_POLICY.decisionMinutes),
    businessHoursOnly: record.businessHoursOnly === true,
    businessHours: { startHour, endHour, days },
    holidays,
    timezoneOffsetMinutes: int(record.timezoneOffsetMinutes, 'Timezone offset', -720, 840, DEFAULT_SLA_POLICY.timezoneOffsetMinutes),
  };
}
