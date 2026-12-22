import { readSheet } from 'read-excel-file/browser';
import writeXlsxFile from 'write-excel-file/browser';
import type { BookingDoc, SlotDoc, UserDoc } from '@/types';
import { downloadBlob, formatDateTime, tsToMillis } from './utils';
import { BOOKING_STATUS_META, SLOT_STATUS_META, SLOT_TYPE_META } from './constants';

// ── Generic spreadsheet helpers ─────────────────────────────────────────────

type SheetCell = string | number | boolean | null;
type SheetRow = SheetCell[];

function rowsToSheet(rows: Record<string, unknown>[]): { header: string[]; data: SheetRow[] } {
  const source = rows.length ? rows : [{ Note: 'No data available' }];
  const header = Object.keys(source[0]);
  const data = source.map((row) =>
    header.map((key): SheetCell => {
      const value = row[key];
      if (typeof value === 'number') return value;
      if (typeof value === 'boolean') return value ? 'Yes' : 'No';
      if (value === null || value === undefined) return '';
      return String(value);
    }),
  );
  return { header, data };
}

/** Excel export. Async because the browser writer returns a download handle. */
export async function exportRowsToXlsx(
  fileName: string,
  sheetName: string,
  rows: Record<string, unknown>[],
): Promise<void> {
  const { header, data } = rowsToSheet(rows);
  const sheet: SheetRow[] = [header, ...data];
  const columns = header.map((key) => ({ width: Math.min(42, Math.max(14, key.length + 4)) }));
  const file = writeXlsxFile(sheet, { sheet: sheetName.slice(0, 31), columns });
  await file.toFile(fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function exportRowsToCsv(fileName: string, rows: Record<string, unknown>[]): void {
  const { header, data } = rowsToSheet(rows);
  const csv = [header, ...data].map((row) => row.map(csvCell).join(',')).join('\r\n');
  downloadBlob(
    new Blob([`\ufeff${csv}`], { type: 'text/csv;charset=utf-8' }),
    fileName.endsWith('.csv') ? fileName : `${fileName}.csv`,
  );
}

/** Small RFC-4180 style CSV parser (quoted fields, escaped quotes, CRLF). */
export function parseCsv(text: string): string[][] {
  const input = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (quoted) {
      if (char === '"') {
        if (input[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(cell);
      cell = '';
    } else if (char === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (char !== '\r') {
      cell += char;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((entry) => entry.some((value) => value.trim() !== ''));
}

export interface SpreadsheetData {
  headers: string[];
  rows: Record<string, unknown>[];
  sheetName: string;
}

/** Reads CSV or XLSX/XLS through the maintained browser libraries. */
export async function parseSpreadsheetFile(file: File): Promise<SpreadsheetData> {
  const lower = file.name.toLowerCase();
  let matrix: unknown[][];
  if (lower.endsWith('.csv') || file.type === 'text/csv') {
    matrix = parseCsv(await file.text());
  } else {
    matrix = await readSheet(file);
  }
  if (!matrix.length) throw new Error('The file is empty.');
  const headers = (matrix[0] ?? []).map((header) => String(header ?? '').trim());
  const rows = matrix
    .slice(1)
    .filter((row) => row.some((cell) => String(cell ?? '').trim() !== ''))
    .map((row) => Object.fromEntries(headers.map((header, index) => [header, row[index] ?? ''])));
  return { headers, rows, sheetName: file.name.replace(/\.[^.]+$/, '').slice(0, 31) || 'Sheet1' };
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
  const { rows: raw, sheetName, headers } = await parseSpreadsheetFile(file);
  if (raw.length === 0) throw new Error('The file has a header row but no data rows.');
  if (raw.length > 2000) throw new Error('A single import can contain at most 2,000 rows. Split the file and try again.');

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
  else void exportRowsToXlsx('bmp-inventory-import-template.xlsx', 'Template', rows);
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
