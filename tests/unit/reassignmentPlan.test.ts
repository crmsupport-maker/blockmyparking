import { describe, expect, it } from 'vitest';
import { planReassignment, planSwap, summarisePlan, type PlanAllocation, type PlanSlot } from '../../functions/src/reassignmentPlan';

const slot = (over: Partial<PlanSlot> & { id: string }): PlanSlot => ({
  parkingNumber: over.id.toUpperCase(),
  projectId: 'p1',
  blockId: 'b1',
  basementId: 'base1',
  isActive: true,
  status: 'available',
  allocatedTo: null,
  activeBookingId: null,
  pendingUserId: null,
  lockedBy: null,
  ...over,
});

const alloc = (over: Partial<PlanAllocation> & { id: string; slotId: string }): PlanAllocation => ({
  bookingId: `booking-${over.id}`,
  userId: 'u1',
  parkingNumber: over.slotId.toUpperCase(),
  status: 'active',
  ...over,
});

const scope = { projectId: 'p1', blockId: 'b1' };

describe('bulk reassignment planning', () => {
  const sourceA = slot({ id: 's1', status: 'allocated', allocatedTo: 'u1', activeBookingId: 'booking-a1' });
  const sourceB = slot({ id: 's2', status: 'allocated', allocatedTo: 'u2', activeBookingId: 'booking-b1' });
  const target1 = slot({ id: 't1' });
  const target2 = slot({ id: 't2' });
  const a1 = alloc({ id: 'a1', slotId: 's1', userId: 'u1' });
  const b1 = alloc({ id: 'b1', slotId: 's2', userId: 'u2' });

  it('accepts a clean multi-allocation plan', () => {
    const plan = planReassignment({
      allocations: [a1, b1],
      slots: [sourceA, sourceB, target1, target2],
      targets: { a1: 't1', b1: 't2' },
      projectId: 'p1',
      blockId: 'b1',
    });
    expect(plan.issues).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(plan.moves).toHaveLength(2);
    expect(plan.moves[0]).toMatchObject({ fromSlotId: 's1', toSlotId: 't1', userId: 'u1' });
    expect(summarisePlan(plan).summary).toMatch(/2 allocations ready/);
  });

  it('rejects occupied, inactive, held or pending targets', () => {
    const cases: [PlanSlot, string][] = [
      [slot({ id: 't3', status: 'allocated', allocatedTo: 'u9', activeBookingId: 'x' }), 'target_slot_allocated'],
      [slot({ id: 't4', isActive: false }), 'target_slot_inactive'],
      [slot({ id: 't5', status: 'reserved' }), 'target_slot_unavailable'],
      [slot({ id: 't6', lockedBy: 'u9', status: 'locked' }), 'target_slot_unavailable'],
      [slot({ id: 't7', pendingUserId: 'u8' }), 'target_slot_pending'],
    ];
    for (const [target, code] of cases) {
      const plan = planReassignment({ allocations: [a1], slots: [sourceA, target], targets: { a1: target.id }, projectId: 'p1', blockId: 'b1' });
      expect(plan.ok).toBe(false);
      expect(plan.issues.map((i) => i.code)).toContain(code);
    }
  });

  it('rejects two allocations targeting the same bay', () => {
    const plan = planReassignment({ allocations: [a1, b1], slots: [sourceA, sourceB, target1], targets: { a1: 't1', b1: 't1' }, projectId: 'p1', blockId: 'b1' });
    expect(plan.ok).toBe(false);
    expect(plan.issues.filter((i) => i.code === 'duplicate_target')).toHaveLength(2);
  });

  it('rejects cross-project/block targets and moving onto the same bay', () => {
    const otherProject = slot({ id: 'tp', projectId: 'p2' });
    const otherBlock = slot({ id: 'tb', blockId: 'b9' });
    expect(planReassignment({ allocations: [a1], slots: [sourceA, otherProject], targets: { a1: 'tp' }, projectId: 'p1', blockId: 'b1' }).issues[0].code).toBe('project_mismatch');
    expect(planReassignment({ allocations: [a1], slots: [sourceA, otherBlock], targets: { a1: 'tb' }, projectId: 'p1', blockId: 'b1' }).issues[0].code).toBe('block_mismatch');
    expect(planReassignment({ allocations: [a1], slots: [sourceA], targets: { a1: 's1' }, projectId: 'p1', blockId: 'b1' }).issues[0].code).toBe('same_slot');
  });

  it('surfaces household ceilings and inactive allocations', () => {
    const plan = planReassignment({
      allocations: [a1, alloc({ id: 'old', slotId: 's9', status: 'revoked' })],
      slots: [sourceA, target1, slot({ id: 's9' })],
      targets: { a1: 't1' },
      projectId: 'p1',
      blockId: 'b1',
      householdCeilings: { u1: 1 },
      householdAllocated: { u1: 2 },
    });
    expect(plan.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['allocation_not_active', 'entitlement_exceeded']));
  });

  it('treats unselected allocations as pending, not moves', () => {
    const plan = planReassignment({ allocations: [a1], slots: [sourceA, target1], targets: {}, projectId: 'p1', blockId: 'b1' });
    expect(plan.moves).toEqual([]);
    expect(plan.ok).toBe(false);
  });
});

describe('controlled swaps', () => {
  const sourceA = slot({ id: 's1', status: 'allocated', allocatedTo: 'u1', activeBookingId: 'booking-a1' });
  const sourceB = slot({ id: 's2', status: 'allocated', allocatedTo: 'u2', activeBookingId: 'booking-b1' });
  const a1 = alloc({ id: 'a1', slotId: 's1', userId: 'u1' });
  const b1 = alloc({ id: 'b1', slotId: 's2', userId: 'u2' });

  it('plans a two-way swap even though each target is currently occupied by the other', () => {
    const plan = planSwap(a1, b1, [sourceA, sourceB], { projectId: 'p1', blockId: 'b1' });
    expect(plan.issues).toEqual([]);
    expect(plan.ok).toBe(true);
    expect(plan.moves).toEqual([
      expect.objectContaining({ allocationId: 'a1', fromSlotId: 's1', toSlotId: 's2' }),
      expect.objectContaining({ allocationId: 'b1', fromSlotId: 's2', toSlotId: 's1' }),
    ]);
  });

  it('rejects a swap across projects', () => {
    const foreign = slot({ id: 's2', projectId: 'p2', status: 'allocated', allocatedTo: 'u2', activeBookingId: 'booking-b1' });
    const plan = planSwap(a1, b1, [sourceA, foreign], { projectId: 'p1', blockId: 'b1' });
    expect(plan.ok).toBe(false);
    expect(plan.issues.map((i) => i.code)).toContain('project_mismatch');
  });
});
