import { describe, expect, it } from 'vitest';
import {
  computeHouseholdEntitlement,
  entitlementRefusal,
  MAX_VEHICLES_PER_HOUSEHOLD,
  normalizeVehicleRegistration,
  vehicleDocId,
} from '../../functions/src/householdEntitlement';
import { computeEntitlement as clientEntitlement } from '../../src/lib/eligibility';
import { MAX_VEHICLES_PER_HOUSEHOLD as CLIENT_MAX_VEHICLES } from '../../src/lib/vehicleConstants';

const policy = { bhkEntitlements: { '2 BHK': 1, '3 BHK': 2 }, additionalVehicleBays: 1, maxBaysPerHousehold: 3 };

describe('vehicle registrations', () => {
  it('normalises plates and rejects junk', () => {
    expect(normalizeVehicleRegistration('ka 01-ab 1234')).toBe('KA01AB1234');
    expect(normalizeVehicleRegistration(' GJ01AB1234 ')).toBe('GJ01AB1234');
    expect(normalizeVehicleRegistration('AB 12')).toBe('AB12');
    for (const bad of ['', 'AB', '!!!!', null, 42, 'A'.repeat(20)]) {
      expect(normalizeVehicleRegistration(bad)).toBeNull();
    }
  });

  it('derives a stable per-project id so duplicates collide atomically', () => {
    const a = vehicleDocId('project-1', 'KA01AB1234');
    expect(a).toBe(vehicleDocId('project-1', 'KA01AB1234'));
    expect(a).not.toBe(vehicleDocId('project-1', 'KA01AB9999'));
    expect(a).not.toBe(vehicleDocId('project-2', 'KA01AB1234'));
    expect(a).toMatch(/^[a-f0-9]{32}$/);
  });

  it('keeps the vehicle cap identical between server and client mirrors', () => {
    expect(CLIENT_MAX_VEHICLES).toBe(MAX_VEHICLES_PER_HOUSEHOLD);
  });
});

describe('household entitlement', () => {
  const base = { bhkType: '2 BHK', allocated: 0, pending: 0, registeredVehicles: 1 };

  it('preserves legacy single-bay behaviour by default (no policy extras)', () => {
    const result = computeHouseholdEntitlement(base, { bhkEntitlements: { '2 BHK': 1 } });
    expect(result.max).toBe(1);
    expect(result.additionalBays).toBe(0);
    expect(result.canRequestAnother).toBe(true);
  });

  it('grants a second-car entitlement without granting an allocation', () => {
    const oneVehicle = computeHouseholdEntitlement(base, policy);
    expect(oneVehicle.max).toBe(1);
    const twoVehicles = computeHouseholdEntitlement({ ...base, registeredVehicles: 2 }, policy);
    expect(twoVehicles.max).toBe(2);
    expect(twoVehicles.additionalBays).toBe(1);
    // Entitlement is a ceiling only: nothing is allocated automatically.
    expect(twoVehicles.allocated).toBe(0);
    expect(twoVehicles.remaining).toBe(2);
  });

  it('applies the household hard cap', () => {
    const result = computeHouseholdEntitlement({ ...base, registeredVehicles: 5 }, policy);
    expect(result.max).toBe(3);
  });

  it('reports a clear reason and refuses requests once the ceiling is reached', () => {
    const reached = computeHouseholdEntitlement({ ...base, allocated: 1, pending: 0, registeredVehicles: 1 }, policy);
    expect(reached.canRequestAnother).toBe(false);
    expect(reached.restrictionReason).toMatch(/maximum parking entitlement of 1/);
    expect(entitlementRefusal(reached)).toMatch(/maximum parking entitlement/);

    const allowed = computeHouseholdEntitlement({ ...base, allocated: 1, pending: 0, registeredVehicles: 2 }, policy);
    expect(allowed.canRequestAnother).toBe(true);
    expect(entitlementRefusal(allowed)).toBeNull();
  });

  it('counts pending requests against the ceiling', () => {
    const result = computeHouseholdEntitlement({ ...base, pending: 1 }, policy);
    expect(result.remaining).toBe(0);
    expect(result.canRequestAnother).toBe(false);
  });

  it('does not enforce a ceiling when BHK is unset (legacy behaviour)', () => {
    const result = computeHouseholdEntitlement({ ...base, bhkType: null }, policy);
    expect(result.max).toBeNull();
    expect(result.canRequestAnother).toBe(true);
    expect(entitlementRefusal(result)).toBeNull();
  });

  it('keeps the client mirror in sync with the server calculation', () => {
    const user = { bhkType: '3 BHK', allocatedSlotCount: 1, activeBookingCount: 0 };
    const server = computeHouseholdEntitlement(
      { bhkType: user.bhkType, allocated: user.allocatedSlotCount, pending: user.activeBookingCount, registeredVehicles: 2 },
      policy,
    );
    const client = clientEntitlement(user, policy, { registeredVehicles: 2 });
    expect(client.max).toBe(server.max);
    expect(client.remaining).toBe(server.remaining);
    expect(client.additionalBays).toBe(server.additionalBays);
    expect(client.canRequestAnother).toBe(server.canRequestAnother);
    expect(client.restrictionReason).toBe(server.restrictionReason);
  });
});
