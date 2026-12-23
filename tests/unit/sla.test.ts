import { describe, expect, it } from 'vitest';
import {
  addSlaMinutes,
  assessSla,
  averageProcessingMinutes,
  computeQueuePosition,
  DEFAULT_SLA_POLICY,
  validateSlaPolicy,
  type QueueRequest,
} from '../../functions/src/sla';

const IST = 330;
// Monday 2026-06-01 10:00 IST
const MON_10AM = Date.UTC(2026, 5, 1, 10, 0) - IST * 60_000;
const SAT_10AM = Date.UTC(2026, 5, 6, 10, 0) - IST * 60_000;
const SUN_10AM = Date.UTC(2026, 5, 7, 10, 0) - IST * 60_000;

const req = (over: Partial<QueueRequest> & { id: string }): QueueRequest => ({
  projectId: 'p1',
  status: 'submitted',
  submittedAt: 1000,
  ...over,
});

describe('queue position', () => {
  const peers: QueueRequest[] = [
    req({ id: 'a', submittedAt: 100 }),
    req({ id: 'b', submittedAt: 200 }),
    req({ id: 'c', submittedAt: 300, status: 'pending_review' }),
    req({ id: 'd', submittedAt: 50, priority: 5 }),
    req({ id: 'e', submittedAt: 10, projectId: 'p2' }),
    req({ id: 'f', submittedAt: 20, status: 'approved' }),
  ];

  it('counts only comparable requests in the same project', () => {
    const pos = computeQueuePosition(peers[1], peers);
    expect(pos.comparable).toBe(4); // a, b, c, d (not e: other project, f: decided)
    expect(pos.position).toBe(3); // d (priority), a (100), then b
    expect(pos.ahead).toBe(2);
  });

  it('puts manually prioritised requests first without exposing others', () => {
    expect(computeQueuePosition(peers[3], peers).position).toBe(1);
  });

  it('returns null for decided or unknown requests', () => {
    expect(computeQueuePosition(peers[5], peers)).toMatchObject({ position: null, ahead: 0 });
    expect(computeQueuePosition(req({ id: 'missing' }), peers).position).toBe(null);
  });
});

describe('SLA assessment', () => {
  const policy = { ...DEFAULT_SLA_POLICY, acknowledgementMinutes: 60, decisionMinutes: 1440 };

  it('tracks the acknowledgement stage first, then the decision stage', () => {
    const submitted = assessSla({ submittedAt: 0, status: 'submitted' }, policy, 10 * 60_000);
    expect(submitted.stage).toBe('acknowledgement');
    expect(submitted.state).toBe('within');
    expect(submitted.dueAt).toBe(60 * 60_000);

    const underReview = assessSla({ submittedAt: 0, status: 'pending_review' }, policy, 10 * 60_000);
    expect(underReview.stage).toBe('decision');
    expect(underReview.dueAt).toBe(1440 * 60_000);
    expect(underReview.estimateLabel).toMatch(/Target decision by/);
  });

  it('flags approaching and overdue requests', () => {
    expect(assessSla({ submittedAt: 0, status: 'pending_review' }, policy, 1440 * 60_000 * 0.85).state).toBe('approaching');
    const overdue = assessSla({ submittedAt: 0, status: 'pending_review' }, policy, 2000 * 60_000);
    expect(overdue.state).toBe('overdue');
    expect(overdue.overdueByMs).toBe(560 * 60_000);
  });

  it('evaluates decided requests against the decision target', () => {
    expect(assessSla({ submittedAt: 0, status: 'allocated', decidedAt: 1000 * 60_000 }, policy, 9e9)).toMatchObject({ state: 'met', stage: 'closed' });
    expect(assessSla({ submittedAt: 0, status: 'rejected', decidedAt: 2000 * 60_000 }, policy, 9e9).state).toBe('breached');
    expect(assessSla({ submittedAt: 0, status: 'cancelled' }, policy, 9e9).state).toBe('not_applicable');
  });
});

describe('business-hours SLA clock', () => {
  const policy = { ...DEFAULT_SLA_POLICY, businessHoursOnly: true, businessHours: { startHour: 9, endHour: 18, days: [1, 2, 3, 4, 5] } };

  it('counts only working hours', () => {
    // Monday 10:00 + 60 min = 11:00 same day
    expect(addSlaMinutes(MON_10AM, 60, policy)).toBe(MON_10AM + 60 * 60_000);
    // Monday 17:30 + 60 min → next Tuesday 09:30 (30 min used Monday)
    const mon1730 = MON_10AM + 7.5 * 3600_000;
    const result = addSlaMinutes(mon1730, 60, policy);
    const local = new Date(result + IST * 60_000);
    expect(local.getUTCDay()).toBe(2);
    expect(local.getUTCHours()).toBe(9);
    expect(local.getUTCMinutes()).toBe(30);
  });

  it('skips weekends and holidays', () => {
    const saturday = addSlaMinutes(SAT_10AM, 30, policy);
    const local = new Date(saturday + IST * 60_000);
    expect(local.getUTCDay()).toBe(1); // Monday
    expect(local.getUTCHours()).toBe(9);
    expect(local.getUTCMinutes()).toBe(30);

    const withHoliday = { ...policy, holidays: ['2026-06-02'] };
    const acrossHoliday = addSlaMinutes(MON_10AM, 9 * 60, withHoliday); // full Monday + into Wednesday
    const h = new Date(acrossHoliday + IST * 60_000);
    expect(h.getUTCDay()).toBe(3);
  });

  it('falls back to calendar time when configured off', () => {
    expect(addSlaMinutes(SUN_10AM, 60, DEFAULT_SLA_POLICY)).toBe(SUN_10AM + 3600_000);
  });
});

describe('processing time and validation', () => {
  it('averages decided requests only', () => {
    expect(averageProcessingMinutes([{ submittedAt: 0, decidedAt: 120 * 60_000 }, { submittedAt: 0, decidedAt: 240 * 60_000 }, { submittedAt: 0, decidedAt: null }])).toBe(180);
    expect(averageProcessingMinutes([{ submittedAt: 0, decidedAt: null }])).toBeNull();
  });

  it('validates and bounds admin policy input', () => {
    expect(validateSlaPolicy({})).toEqual(DEFAULT_SLA_POLICY);
    expect(validateSlaPolicy({ acknowledgementMinutes: 30, businessHoursOnly: true, holidays: ['2026-01-26', 'bad'] })).toMatchObject({
      acknowledgementMinutes: 30,
      businessHoursOnly: true,
      holidays: ['2026-01-26'],
    });
    expect(() => validateSlaPolicy({ decisionMinutes: -1 })).toThrow(/Decision target/);
    expect(() => validateSlaPolicy({ businessHours: { startHour: 18, endHour: 9 } })).toThrow(/closing hour/);
    expect(() => validateSlaPolicy({ businessHours: { days: [] } })).toThrow(/working day/);
  });
});
