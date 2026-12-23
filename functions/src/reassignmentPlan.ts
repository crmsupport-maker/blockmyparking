/**
 * Bulk reassignment & swap planning (pure, unit-testable).
 *
 * The same planner is used by the admin preview and by the transactional
 * callable, so what an administrator previews is exactly what is validated
 * before any write. It never mutates data and never silently overwrites an
 * existing allocation: every conflict is reported as a blocking issue.
 */

export interface PlanSlot {
  id: string;
  parkingNumber: string;
  projectId: string;
  blockId: string;
  basementId: string;
  isActive: boolean;
  status: string;
  allocatedTo: string | null;
  activeBookingId: string | null;
  pendingUserId?: string | null;
  lockedBy?: string | null;
}

export interface PlanAllocation {
  id: string;
  bookingId: string;
  userId: string;
  slotId: string;
  parkingNumber: string;
  status: string;
}

export interface PlannedMove {
  allocationId: string;
  bookingId: string;
  userId: string;
  fromSlotId: string;
  fromParkingNumber: string;
  toSlotId: string;
  toParkingNumber: string;
}

export type PlanIssueCode =
  | 'allocation_not_active'
  | 'source_slot_missing'
  | 'target_slot_missing'
  | 'target_slot_inactive'
  | 'target_slot_unavailable'
  | 'target_slot_held'
  | 'target_slot_pending'
  | 'target_slot_allocated'
  | 'duplicate_target'
  | 'same_slot'
  | 'project_mismatch'
  | 'block_mismatch'
  | 'entitlement_exceeded';

export interface PlanIssue {
  code: PlanIssueCode;
  /** Allocation id the issue belongs to (when applicable). */
  allocationId?: string;
  message: string;
}

export interface PlanInput {
  /** Allocations being moved (already filtered by the admin UI). */
  allocations: PlanAllocation[];
  /** Every slot referenced: sources plus candidate targets. */
  slots: PlanSlot[];
  /** Target slot chosen for each allocation id. */
  targets: Record<string, string>;
  /** Project the operation is scoped to. */
  projectId: string;
  /** Optional block restriction (cross-basement within the block is allowed). */
  blockId?: string | null;
  /** Per-household ceiling (null = unlimited) and current allocated counts. */
  householdCeilings?: Record<string, number | null>;
  householdAllocated?: Record<string, number>;
}

export interface PlanResult {
  moves: PlannedMove[];
  issues: PlanIssue[];
  /** True only when there are no blocking issues. */
  ok: boolean;
}

const FREE_STATUSES = new Set(['available']);

/**
 * Validates a bulk reassignment. Targets must be genuinely free
 * (`available`, active, not allocated/held/pending) and unique; household
 * ceilings are checked after the moves (counts don't change in a same-user
 * reassignment, but a ceiling can already be exceeded and must surface).
 */
export function planReassignment(input: PlanInput): PlanResult {
  const slotById = new Map(input.slots.map((slot) => [slot.id, slot]));
  const issues: PlanIssue[] = [];
  const moves: PlannedMove[] = [];
  const targetUse = new Map<string, string[]>();
  // Slots freed by this same plan (swap sources) may be used as targets.
  const vacating = new Set(input.allocations.filter((a) => a.status === 'active').map((a) => a.slotId));

  for (const allocation of input.allocations) {
    if (allocation.status !== 'active') {
      issues.push({ code: 'allocation_not_active', allocationId: allocation.id, message: `Allocation ${allocation.id} is not active and cannot be moved.` });
      continue;
    }
    const source = slotById.get(allocation.slotId);
    if (!source) {
      issues.push({ code: 'source_slot_missing', allocationId: allocation.id, message: 'The current bay record for this allocation is missing.' });
      continue;
    }
    const targetId = input.targets[allocation.id];
    if (!targetId) continue; // not selected yet - preview shows it as pending
    if (targetId === allocation.slotId) {
      issues.push({ code: 'same_slot', allocationId: allocation.id, message: `Choose a different bay for ${allocation.parkingNumber}.` });
      continue;
    }
    const target = slotById.get(targetId);
    if (!target) {
      issues.push({ code: 'target_slot_missing', allocationId: allocation.id, message: 'The selected replacement bay no longer exists.' });
      continue;
    }
    if (target.projectId !== input.projectId || source.projectId !== input.projectId) {
      issues.push({ code: 'project_mismatch', allocationId: allocation.id, message: 'The replacement bay belongs to another project.' });
      continue;
    }
    if (input.blockId && (target.blockId !== input.blockId || source.blockId !== input.blockId)) {
      issues.push({ code: 'block_mismatch', allocationId: allocation.id, message: 'The replacement bay belongs to another block.' });
      continue;
    }
    if (!target.isActive) {
      issues.push({ code: 'target_slot_inactive', allocationId: allocation.id, message: `Bay ${target.parkingNumber} is deactivated.` });
      continue;
    }
    // A slot vacated by this same plan (swap) is a valid target; its current
    // occupant moves out atomically. Everything else must be genuinely free.
    const isVacating = vacating.has(targetId);
    if (!isVacating) {
      if (target.allocatedTo || target.activeBookingId) {
        issues.push({ code: 'target_slot_allocated', allocationId: allocation.id, message: `Bay ${target.parkingNumber} is already allocated.` });
        continue;
      }
      if (!FREE_STATUSES.has(target.status)) {
        issues.push({ code: 'target_slot_unavailable', allocationId: allocation.id, message: `Bay ${target.parkingNumber} is ${target.status.replaceAll('_', ' ')} and cannot be used.` });
        continue;
      }
      if (target.lockedBy) {
        issues.push({ code: 'target_slot_held', allocationId: allocation.id, message: `Bay ${target.parkingNumber} is temporarily held by a resident.` });
        continue;
      }
      if (target.pendingUserId) {
        issues.push({ code: 'target_slot_pending', allocationId: allocation.id, message: `Bay ${target.parkingNumber} has a pending request.` });
        continue;
      }
    }
    targetUse.set(targetId, [...(targetUse.get(targetId) ?? []), allocation.id]);
    moves.push({
      allocationId: allocation.id,
      bookingId: allocation.bookingId,
      userId: allocation.userId,
      fromSlotId: allocation.slotId,
      fromParkingNumber: allocation.parkingNumber,
      toSlotId: targetId,
      toParkingNumber: target.parkingNumber,
    });
  }

  for (const [targetId, allocationIds] of targetUse) {
    if (allocationIds.length > 1) {
      const slot = slotById.get(targetId);
      for (const allocationId of allocationIds) {
        issues.push({ code: 'duplicate_target', allocationId, message: `Bay ${slot?.parkingNumber ?? targetId} is selected for more than one allocation.` });
      }
    }
  }

  for (const [userId, ceiling] of Object.entries(input.householdCeilings ?? {})) {
    const allocatedNow = input.householdAllocated?.[userId] ?? 0;
    if (ceiling !== null && allocatedNow > ceiling) {
      issues.push({ code: 'entitlement_exceeded', message: `Household ${userId} already exceeds its entitlement (${allocatedNow} > ${ceiling}); resolve it before reassigning.` });
    }
  }

  // Not "ok" while nothing is selected: a plan needs at least one move.
  return {
    moves,
    issues,
    ok: issues.length === 0 && moves.length > 0 && moves.length === input.allocations.filter((a) => input.targets[a.id]).length,
  };
}

/** A swap is two reassignments whose targets are each other's current bays. */
export function planSwap(
  a: PlanAllocation,
  b: PlanAllocation,
  slots: PlanSlot[],
  scope: { projectId: string; blockId?: string | null },
): PlanResult {
  return planReassignment({
    allocations: [a, b],
    slots,
    targets: { [a.id]: b.slotId, [b.id]: a.slotId },
    projectId: scope.projectId,
    blockId: scope.blockId,
  });
}

/** Short human summary for confirmation dialogs and progress reports. */
export function summarisePlan(result: PlanResult): { moves: number; blocking: number; summary: string } {
  const blocking = result.issues.length;
  return {
    moves: result.moves.length,
    blocking,
    summary:
      blocking === 0
        ? `${result.moves.length} allocation${result.moves.length === 1 ? '' : 's'} ready to move.`
        : `${blocking} issue${blocking === 1 ? '' : 's'} must be resolved before applying ${result.moves.length} move${result.moves.length === 1 ? '' : 's'}.`,
  };
}
