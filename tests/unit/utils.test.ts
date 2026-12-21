import { describe, expect, it } from 'vitest';
import {
  formatBytes,
  formatCountdown,
  formatDurationCompact,
  getErrorMessage,
  groupBy,
  initials,
  pct,
  roleHome,
  sortBy,
  titleCase,
  truncate,
  tsToDate,
  tsToMillis,
} from '@/lib/utils';

describe('timestamp helpers', () => {
  it('reads Firestore-like timestamps, Dates and numbers', () => {
    const millis = 1_700_000_000_000;
    const fakeTs = { seconds: 1_700_000_000, nanoseconds: 0, toMillis: () => millis, toDate: () => new Date(millis) };
    expect(tsToMillis(fakeTs)).toBe(millis);
    expect(tsToMillis(new Date(millis))).toBe(millis);
    expect(tsToMillis(millis)).toBe(millis);
    expect(tsToMillis({ seconds: 1_700_000_000 })).toBe(millis);
    expect(tsToMillis('2024-01-01T00:00:00.000Z')).toBe(Date.parse('2024-01-01T00:00:00.000Z'));
    expect(tsToMillis(null)).toBeNull();
    expect(tsToMillis(undefined)).toBeNull();
    expect(tsToMillis('not-a-date')).toBeNull();
    expect(tsToDate(fakeTs)?.getTime()).toBe(millis);
    expect(tsToDate('nope')).toBeNull();
  });
});

describe('formatting helpers', () => {
  it('formats countdowns', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-5000)).toBe('00:00');
    expect(formatCountdown(59_999)).toBe('00:59');
    expect(formatCountdown(61_000)).toBe('01:01');
    expect(formatCountdown(3_661_000)).toBe('1:01:01');
  });

  it('formats compact durations', () => {
    expect(formatDurationCompact(0)).toBe('expired');
    expect(formatDurationCompact(14 * 60_000)).toBe('14 min');
    expect(formatDurationCompact(90 * 60_000)).toBe('1h 30m');
    expect(formatDurationCompact(120 * 60_000)).toBe('2h');
    expect(formatDurationCompact(26 * 3_600_000)).toBe('1d 2h');
    expect(formatDurationCompact(48 * 3_600_000)).toBe('2d');
  });

  it('formats byte sizes', () => {
    expect(formatBytes(0)).toBe('0 KB');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(2048)).toBe('2.0 KB');
    expect(formatBytes(3 * 1024 * 1024)).toBe('3.00 MB');
  });

  it('builds initials, title case, truncation and percentages', () => {
    expect(initials('Aarav Mehta')).toBe('AM');
    expect(initials('Meera Nair Rao')).toBe('MR');
    expect(initials('Kavya')).toBe('KA');
    expect(initials('')).toBe('?');
    expect(initials(null)).toBe('?');
    expect(titleCase('pending_review')).toBe('Pending Review');
    expect(titleCase('allotment-letter')).toBe('Allotment Letter');
    expect(truncate('short', 10)).toBe('short');
    expect(truncate('0123456789', 5)).toBe('0123…');
    expect(pct(1, 4)).toBe(25);
    expect(pct(1, 0)).toBe(0);
  });
});

describe('collections helpers', () => {
  it('groups items by key', () => {
    const grouped = groupBy(
      [
        { name: 'a', kind: 'x' },
        { name: 'b', kind: 'y' },
        { name: 'c', kind: 'x' },
      ],
      (item) => item.kind,
    );
    expect(grouped.x?.map((i) => i.name)).toEqual(['a', 'c']);
    expect(grouped.y?.map((i) => i.name)).toEqual(['b']);
  });

  it('sorts without mutating the input', () => {
    const items = [{ n: 3 }, { n: 1 }, { n: 2 }];
    const copy = [...items];
    expect(sortBy(items, (i) => i.n, 'asc').map((i) => i.n)).toEqual([1, 2, 3]);
    expect(sortBy(items, (i) => i.n).map((i) => i.n)).toEqual([3, 2, 1]);
    expect(items).toEqual(copy);
  });
});

describe('misc helpers', () => {
  it('maps roles to their home route', () => {
    expect(roleHome('viewer')).toBe('/portal');
    expect(roleHome('editor')).toBe('/editor');
    expect(roleHome('admin')).toBe('/admin');
    expect(roleHome('developer')).toBe('/developer');
  });

  it('extracts error messages with fallback', () => {
    expect(getErrorMessage(new Error('Boom'))).toBe('Boom');
    expect(getErrorMessage('Plain text')).toBe('Plain text');
    expect(getErrorMessage({})).toBe('Something went wrong. Please try again.');
    expect(getErrorMessage(null, 'Custom fallback')).toBe('Custom fallback');
  });
});
