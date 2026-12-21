import * as XLSX from 'xlsx';
import type { BookingDoc, SlotDoc, UserDoc } from '@/types';
import { downloadBlob, formatDateTime, tsToMillis } from './utils';
import { BOOKING_STATUS_META, SLOT_STATUS_META, SLOT_TYPE_META } from './constants';

// ── Generic spreadsheet export ───────────────────────────────────────────────

export function exportRowsToXlsx(fileName: string, sheetName: string, rows: Record<string, unknown>[]): void {
  const workbook = XLSX.utils.book_new();
  const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: 'No data available' }]);
  const header = Object.keys(rows[0] ?? { Note: '' });
  sheet['!cols'] = header.map((key) => ({ wch: Math.min(42, Math.max(14, key.length + 4)) }));
  XLSX.utils.book_append_sheet(workbook, sheet, sheetName.slice(0, 31));
  const data = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  downloadBlob(
    new Blob([data], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`,
  );
}

export function exportRowsToCsv(fileName: string, rows: Record<string, unknown>[]): void {
  const sheet = XLSX.utils.json_to_sheet(rows.length ? rows : [{ Note: 'No data available' }]);
  const csv = XLSX.utils.sheet_to_csv(sheet);
  downloadBlob(new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }), fileName.endsWith('.csv') ? fileName : `${fileName}.csv`);
}

export function slotsToRows(slots: SlotDoc[]): Record<string, unknown>[] {
  return slots.map((s) => ({
    'Parking Number': s.parkingNumber,
    'Parking ID': s.parkingId,
    Type: SLOT_TYPE_META[s.slotType]?.label ?? s.slotType,
    Zone: s.floorOrZone,
    Row: s.row,
    Column: s.col,
    Dimensions: s.dimensions,
    Status: SLOT_STATUS_META[s.status]?.label ?? s.status,
    'Active': s.isActive ? 'Yes' : 'No',
    Notes: s.notes,
    'Allocated To': s.allocatedCustomerName ?? '',
  }));
}

export function bookingsToRows(bookings: BookingDoc[]): Record<string, unknown>[] {
  return bookings.map((b) => ({
    'Booking Ref': b.bookingRef,
    Status: BOOKING_STATUS_META[b.status]?.label ?? b.status,
    Customer: b.customerName,
    Email: b.customerEmail,
    Mobile: b.customerMobile,
    Project: b.projectName,
    Block: b.blockName,
    Basement: b.basementName,
    'Parking Number': b.parkingNumber,
    'Slot Type': SLOT_TYPE_META[b.slotType]?.label ?? b.slotType,
    'Flat / Unit': b.flatNumber,
    'Submitted At': formatDateTime(b.submittedAt),
    'Reviewed By': b.reviewedByName ?? '',
    'Approved At': b.approvedAt ? formatDateTime(b.approvedAt) : '',
    'Allocation Ref': b.allocationRef ?? '',
    'Document Ref': b.documentRef ?? '',
    'Last Updated': formatDateTime(b.updatedAt),
    Notes: b.rejectionReason || b.cancellationReason || b.note || '',
  }));
}

export function customersToRows(customers: UserDoc[]): Record<string, unknown>[] {
  return customers.map((u) => ({
    'Customer ID': u.customerCode ?? '',
    Name: u.fullName,
    Email: u.email,
    Mobile: u.mobile,
    Project: u.projectName ?? '',
    Block: u.blockName ?? '',
    'Flat / Unit': u.flatNumber ?? '',
    Status: u.status,
    'Active Requests': u.activeBookingCount ?? 0,
    Registered: formatDateTime(u.createdAt),
  }));
}

// ── Inventory import parsing ─────────────────────────────────────────────────

export interface ParsedImportRow {
  rowNumber: number;
  parkingNumber: string;
  slotType: string;
  floorOrZone: string;
  row: number | string;
  col: number | string;
  dimensions: string;
  notes: string;
}

export interface ImportParseResult {
  rows: ParsedImportRow[];
  headers: string[];
  sheetName: string;
}

const HEADER_ALIASES: Record<string, keyof Omit<ParsedImportRow, 'rowNumber'>> = {
  parkingnumber: 'parkingNumber',
  parkingno: 'parkingNumber',
  parking: 'parkingNumber',
  slotnumber: 'parkingNumber',
  slot: 'parkingNumber',
  number: 'parkingNumber',
  slottype: 'slotType',
  type: 'slotType',
  vehicletype: 'slotType',
  floororzone: 'floorOrZone',
  zone: 'floorOrZone',
  floor: 'floorOrZone',
  gridrow: 'row',
  row: 'row',
  gridcol: 'col',
  col: 'col',
  column: 'col',
  dimensions: 'dimensions',
  size: 'dimensions',
  notes: 'notes',
  note: 'notes',
  remarks: 'notes',
};

function normalizeHeader(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export async function parseInventoryFile(file: File): Promise<ImportParseResult> {
  const data = await file.arrayBuffer();
  const workbook = XLSX.read(data, { type: 'array' });
  const sheetName = workbook.SheetNames[0];
  if (!sheetName) throw new Error('The file does not contain any sheets.');
  const sheet = workbook.Sheets[sheetName];
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: '', raw: false });
  if (raw.length === 0) throw new Error('The file has a header row but no data rows.');
  if (raw.length > 2000) throw new Error('A single import can contain at most 2,000 rows. Split the file and try again.');

  const headers = Object.keys(raw[0]);
  const mapping = new Map<string, keyof Omit<ParsedImportRow, 'rowNumber'>>();
  for (const header of headers) {
    const key = HEADER_ALIASES[normalizeHeader(header)];
    if (key && !mapping.has(header)) mapping.set(header, key);
  }
  const mappedKeys = new Set(mapping.values());
  for (const required of ['parkingNumber', 'row', 'col'] as const) {
    if (!mappedKeys.has(required)) {
      throw new Error(
        `Required column "${required === 'parkingNumber' ? 'Parking Number' : required === 'row' ? 'Row' : 'Column'}" was not found. Download the template to see the expected headers.`,
      );
    }
  }

  const rows: ParsedImportRow[] = raw.map((record, index) => {
    const row: ParsedImportRow = {
      rowNumber: index + 2,
      parkingNumber: '',
      slotType: '',
      floorOrZone: '',
      row: '',
      col: '',
      dimensions: '',
      notes: '',
    };
    for (const [header, field] of mapping.entries()) {
      const value = record[header];
      if (field === 'row' || field === 'col') {
        const num = Number(String(value ?? '').trim());
        row[field] = Number.isFinite(num) && String(value ?? '').trim() !== '' ? num : String(value ?? '').trim();
      } else {
        row[field] = String(value ?? '').trim();
      }
    }
    if (!row.parkingNumber && !row.row && !row.col && !row.slotType) {
      row.rowNumber = -1; // blank row marker — ignored by the preview submitter
    }
    return row;
  });

  return { rows: rows.filter((r) => r.rowNumber > 0), headers, sheetName };
}

export function buildInventoryTemplateRows(): Record<string, unknown>[] {
  return [
    { 'Parking Number': 'A-101', 'Slot Type': 'standard', Zone: 'Zone A', Row: 1, Column: 1, Dimensions: '2.5m x 5.0m', Notes: 'Near lift lobby' },
    { 'Parking Number': 'A-102', 'Slot Type': 'compact', Zone: 'Zone A', Row: 1, Column: 2, Dimensions: '2.2m x 4.2m', Notes: '' },
    { 'Parking Number': 'A-103', 'Slot Type': 'suv', Zone: 'Zone A', Row: 1, Column: 3, Dimensions: '2.7m x 5.3m', Notes: '' },
    { 'Parking Number': 'E-201', 'Slot Type': 'ev', Zone: 'Zone B', Row: 2, Column: 1, Dimensions: '2.5m x 5.0m', Notes: 'Charging point installed' },
    { 'Parking Number': 'W-301', 'Slot Type': 'two_wheeler', Zone: 'Zone C', Row: 3, Column: 1, Dimensions: '0.9m x 2.1m', Notes: '' },
  ];
}

export function downloadInventoryTemplate(format: 'xlsx' | 'csv'): void {
  const rows = buildInventoryTemplateRows();
  if (format === 'csv') exportRowsToCsv('bmp-inventory-import-template.csv', rows);
  else exportRowsToXlsx('bmp-inventory-import-template.xlsx', 'Template', rows);
}

// ── Misc helpers ─────────────────────────────────────────────────────────────

export function parseInventoryRowsForApi(rows: ParsedImportRow[]): Record<string, unknown>[] {
  return rows.map((r) => ({
    rowNumber: r.rowNumber,
    parkingNumber: r.parkingNumber,
    slotType: r.slotType,
    floorOrZone: r.floorOrZone,
    row: r.row,
    col: r.col,
    dimensions: r.dimensions,
    notes: r.notes,
  }));
}

export function slotStatusChartData(slots: SlotDoc[]): { status: string; label: string; value: number; color: string }[] {
  const counts = new Map<string, number>();
  for (const slot of slots) counts.set(slot.status, (counts.get(slot.status) ?? 0) + 1);
  return Array.from(counts.entries()).map(([status, value]) => {
    const meta = SLOT_STATUS_META[status as keyof typeof SLOT_STATUS_META];
    return { status, label: meta?.short ?? status, value, color: meta?.hex ?? '#94A3B8' };
  });
}

export function bookingTimelineMs(booking: BookingDoc): number {
  return tsToMillis(booking.submittedAt) ?? 0;
}
