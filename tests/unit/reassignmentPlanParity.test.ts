import { describe, expect, it } from 'vitest';
import * as client from '@/lib/reassignmentPlan';
import * as server from '../../functions/src/reassignmentPlan';
import type { PlanInput } from '../../functions/src/reassignmentPlan';

/**
 * The planner is duplicated so both TS projects stay self-contained (the
 * admin preview imports the client copy, the callable the server copy). This
 * test guarantees the two never drift.
 */

const slots: PlanInput['slots'] = [
  { id: 's1', parkingNumber: 'A-101', projectId: 'p1', blockId: 'b1', basementId: 'base1', isActive: true, status: 'allocated', allocatedTo: 'u1', activeBookingId: 'a1' },
  { id: 's2', parkingNumber: 'A-102', projectId: 'p1', blockId: 'b1', basementId: 'base1', isActive: true, status: 'allocated', allocatedTo: 'u2', activeBookingId: 'b1' },
  { id: 't1', parkingNumber: 'A-201', projectId: 'p1', blockId: 'b1', basementId: 'base1', isActive: true, status: 'available', allocatedTo: null, activeBookingId: null },
  { id: 't2', parkingNumber: 'A-202', projectId: 'p1', blockId: 'b1', basementId: 'base1', isActive: true, status: 'reserved', allocatedTo: null, activeBookingId: null },
  { id: 't3', parkingNumber: 'A-203', projectId: 'p1', blockId: 'b1', basementId: 'base1', isActive: false, status: 'available', allocatedTo: null, activeBookingId: null },
  { id: 'tp', parkingNumber: 'P-101', projectId: 'p2', blockId: 'b2', basementId: 'base2', isActive: true, status: 'available', allocatedTo: null, activeBookingId: null },
  { id: 'held', parkingNumber: 'A-204', projectId: 'p1', blockId: 'b1', basementId: 'base1', isActive: true, status: 'locked', allocatedTo: null, activeBookingId: null, lockedBy: 'u9' },
];

const allocations: PlanInput['allocations'] = [
  { id: 'a1', bookingId: 'a1', userId: 'u1', slotId: 's1', parkingNumber: 'A-101', status: 'active' },
  { id: 'b1', bookingId: 'b1', userId: 'u2', slotId: 's2', parkingNumber: 'A-102', status: 'active' },
  { id: 'old', bookingId: 'old', userId: 'u1', slotId: 's1', parkingNumber: 'A-101', status: 'revoked' },
];

const cases: PlanInput[] = [
  { allocations, slots, targets: {}, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 't1' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 't1', b1: 't2' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 't2' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 't3' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 'tp' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 'held' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 't1', b1: 't1' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 's2', b1: 's1' }, projectId: 'p1', blockId: 'b1' },
  { allocations, slots, targets: { a1: 's1' }, projectId: 'p1', blockId: 'b1' },
  {
    allocations,
    slots,
    targets: { a1: 't1' },
    projectId: 'p1',
    blockId: 'b1',
    householdCeilings: { u1: 1, u2: null },
    householdAllocated: { u1: 2, u2: 1 },
  },
];

describe('reassignment planner parity', () => {
  it('produces identical results on the client and the server', () => {
    for (const input of cases) {
      expect(client.planReassignment(input)).toEqual(server.planReassignment(input));
    }
  });

  it('produces identical swap previews on the client and the server', () => {
    const scope = { projectId: 'p1', blockId: 'b1' };
    expect(client.planSwap(allocations[0], allocations[1], slots, scope)).toEqual(
      server.planSwap(allocations[0], allocations[1], slots, scope),
    );
    expect(client.summarisePlan(client.planSwap(allocations[0], allocations[1], slots, scope))).toEqual(
      server.summarisePlan(server.planSwap(allocations[0], allocations[1], slots, scope)),
    );
  });
});
