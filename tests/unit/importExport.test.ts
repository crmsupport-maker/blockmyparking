import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import {
  BOOKING_STATUS_ORDER,
  CUSTOMER_LEGEND,
  ROLE_META,
  SLOT_STATUS_META,
  SLOT_STATUS_ORDER,
  SLOT_TYPE_META,
  SLOT_TYPE_ORDER,
} from '@/lib/constants';
import {
  buildInventoryTemplateRows,
  bookingsToRows,
  customersToRows,
  parseInventoryFile,
  parseInventoryRowsForApi,
  slotStatusChartData,
  slotsToRows,
} from '@/lib/importExport';
import type { BookingDoc, SlotDoc, UserDoc } from '@/types';

function makeSlot(partial: Partial<SlotDoc> & Pick<SlotDoc, 'id' | 'status'>): SlotDoc {
  return {
    parkingId: 'PALM-TA-B1-A-101',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    basementId: 'basement-palm-ta-b1',
    parkingNumber: 'A-101',
    slotType: 'standard',
    floorOrZone: 'Zone A',
    row: 1,
    col: 1,
    dimensions: '2.5 × 5.0 m',
    notes: '',
    isActive: true,
    lockedBy: null,
    lockedAt: null,
    lockExpiresAt: null,
    pendingUserId: null,
    pendingExpiresAt: null,
    activeBookingId: null,
    allocatedTo: null,
    allocatedCustomerName: null,
    allocatedAt: null,
    allocationId: null,
    statusNote: null,
    statusUpdatedAt: null,
    statusUpdatedBy: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    createdBy: 'dev',
    updatedBy: 'dev',
    ...partial,
  } as SlotDoc;
}

describe('status colour language', () => {
  it('maps every slot status to a legend entry with all statuses covered', () => {
    for (const status of SLOT_STATUS_ORDER) {
      expect(SLOT_STATUS_META[status]).toBeTruthy();
      expect(SLOT_STATUS_META[status].hex).toMatch(/^#[0-9A-F]{6}$/i);
    }
    const covered = CUSTOMER_LEGEND.flatMap((item) => item.statuses).sort();
    expect(covered).toEqual([...SLOT_STATUS_ORDER].sort());
    expect(SLOT_STATUS_META.available.selectable).toBe(true);
    for (const status of SLOT_STATUS_ORDER.filter((s) => s !== 'available')) {
      expect(SLOT_STATUS_META[status].selectable).toBe(false);
    }
  });

  it('documents an explicit colour family per legend item', () => {
    expect(SLOT_STATUS_META.available.hex).not.toBe(SLOT_STATUS_META.locked.hex);
    expect(SLOT_STATUS_META.locked.hex).not.toBe(SLOT_STATUS_META.pending.hex);
    expect(SLOT_STATUS_META.pending.hex).not.toBe(SLOT_STATUS_META.allocated.hex);
    expect(SLOT_STATUS_META.allocated.hex).not.toBe(SLOT_STATUS_META.reserved.hex);
    expect(SLOT_STATUS_META.unavailable.hex).not.toBe(SLOT_STATUS_META.available.hex);
  });

  it('defines metadata for every slot type, booking status and role', () => {
    expect(SLOT_TYPE_ORDER).toHaveLength(7);
    for (const type of SLOT_TYPE_ORDER) {
      expect(SLOT_TYPE_META[type].label.length).toBeGreaterThan(0);
      expect(SLOT_TYPE_META[type].chip.length).toBeGreaterThan(0);
    }
    expect(BOOKING_STATUS_ORDER).toEqual([
      'submitted',
      'pending_review',
      'approved',
      'allocated',
      'occupied',
      'rejected',
      'expired',
      'cancelled',
    ]);
    expect(ROLE_META.viewer.home).toBe('/portal');
    expect(ROLE_META.editor.home).toBe('/editor');
    expect(ROLE_META.admin.home).toBe('/admin');
    expect(ROLE_META.developer.home).toBe('/developer');
  });
});

describe('inventory import parsing', () => {
  function makeWorkbookFile(rows: Record<string, unknown>[], sheetName = 'Inventory'): File {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), sheetName);
    const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    return new File([data], 'inventory.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
  }

  it('parses alias headers, trims values and numbers row/column', async () => {
    const file = makeWorkbookFile([
      {
        'Parking No': ' A-101 ',
        Type: 'EV',
        Zone: 'Zone A',
        Row: '1',
        Column: '2',
        Size: '2.5 x 5.0 m',
        Remarks: 'Near lift',
      },
      {
        'Parking No': 'A-102',
        Type: '',
        Zone: '',
        Row: '2',
        Column: 3,
        Size: '',
        Remarks: '',
      },
    ]);
    const parsed = await parseInventoryFile(file);
    expect(parsed.sheetName).toBe('Inventory');
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toEqual({
      rowNumber: 2,
      parkingNumber: 'A-101',
      slotType: 'EV',
      floorOrZone: 'Zone A',
      row: 1,
      col: 2,
      dimensions: '2.5 x 5.0 m',
      notes: 'Near lift',
    });
    expect(parsed.rows[1].row).toBe(2);
    expect(parsed.rows[1].col).toBe(3);
    expect(parsed.rows[1].parkingNumber).toBe('A-102');
  });

  it('fails when required columns are missing', async () => {
    const file = makeWorkbookFile([{ 'Parking Number': 'A-101', Notes: 'no row or col' }]);
    await expect(parseInventoryFile(file)).rejects.toThrow(/Required column/);
  });

  it('fails on an empty data sheet', async () => {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Parking Number', 'Row', 'Column']]), 'Empty');
    const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
    const file = new File([data], 'empty.xlsx');
    await expect(parseInventoryFile(file)).rejects.toThrow(/no data rows/);
  });

  it('maps parsed rows for the callable payload', () => {
    const template = buildInventoryTemplateRows();
    expect(Object.keys(template[0])).toEqual([
      'Parking Number',
      'Slot Type',
      'Zone',
      'Row',
      'Column',
      'Dimensions',
      'Notes',
    ]);
    const api = parseInventoryRowsForApi([
      {
        rowNumber: 2,
        parkingNumber: 'A-101',
        slotType: 'standard',
        floorOrZone: 'Zone A',
        row: 1,
        col: 1,
        dimensions: '',
        notes: '',
      },
    ]);
    expect(api).toEqual([
      {
        rowNumber: 2,
        parkingNumber: 'A-101',
        slotType: 'standard',
        floorOrZone: 'Zone A',
        row: 1,
        col: 1,
        dimensions: '',
        notes: '',
      },
    ]);
  });
});

describe('spreadsheet exports and charts', () => {
  it('flattens slots with human-readable status and type labels', () => {
    const rows = slotsToRows([
      makeSlot({ id: 's1', status: 'available' }),
      makeSlot({ id: 's2', status: 'allocated', allocatedCustomerName: 'Kavya Reddy' }),
    ]);
    expect(rows[0]['Parking Number']).toBe('A-101');
    expect(rows[0].Type).toBe('Standard Car');
    expect(rows[0].Status).toBe('Available');
    expect(rows[1].Status).toBe('Allocated');
    expect(rows[1]['Allocated To']).toBe('Kavya Reddy');
  });

  it('flattens bookings and customers', () => {
    const now = new Date();
    const booking = {
      bookingRef: 'BMP-2026-000001',
      status: 'rejected',
      customerName: 'Kavya Reddy',
      customerEmail: 'resident@blockmyparking.test',
      customerMobile: '+91 98450 10004',
      projectName: 'Palm Grove Residences',
      blockName: 'Tower A — Aster',
      basementName: 'Basement 1 — North Core',
      parkingNumber: 'A-201',
      slotType: 'accessible',
      flatNumber: 'A-1204',
      submittedAt: now,
      reviewedByName: 'Meera Nair',
      approvedAt: null,
      allocationRef: null,
      documentRef: null,
      updatedAt: now,
      rejectionReason: 'Prioritised for residents with accessibility needs.',
      cancellationReason: null,
      note: null,
    } as unknown as BookingDoc;
    const bookingRow = bookingsToRows([booking])[0];
    expect(bookingRow['Booking Ref']).toBe('BMP-2026-000001');
    expect(bookingRow.Status).toBe('Rejected');
    expect(bookingRow['Slot Type']).toBe('Accessible');
    expect(bookingRow.Notes).toMatch(/Prioritised/);

    const customer = {
      customerCode: 'BMPC-1001',
      fullName: 'Kavya Reddy',
      email: 'resident@blockmyparking.test',
      mobile: '+91 98450 10004',
      projectName: 'Palm Grove Residences',
      blockName: 'Tower A — Aster',
      flatNumber: 'A-1204',
      status: 'active',
      activeBookingCount: 1,
      createdAt: now,
    } as unknown as UserDoc;
    const customerRow = customersToRows([customer])[0];
    expect(customerRow['Customer ID']).toBe('BMPC-1001');
    expect(customerRow.Status).toBe('active');
    expect(customerRow['Active Requests']).toBe(1);
  });

  it('builds slot status chart data from live counts', () => {
    const data = slotStatusChartData([
      makeSlot({ id: '1', status: 'available' }),
      makeSlot({ id: '2', status: 'available' }),
      makeSlot({ id: '3', status: 'locked' }),
      makeSlot({ id: '4', status: 'allocated' }),
    ]);
    const byStatus = Object.fromEntries(data.map((d) => [d.status, d]));
    expect(byStatus.available.value).toBe(2);
    expect(byStatus.available.label).toBe('Available');
    expect(byStatus.locked.value).toBe(1);
    expect(byStatus.allocated.value).toBe(1);
    expect(byStatus.allocated.color).toBe(SLOT_STATUS_META.allocated.hex);
    expect(slotStatusChartData([])).toEqual([]);
  });
});
