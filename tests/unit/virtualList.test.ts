import { describe, expect, it } from 'vitest';
import { computeWindow, searchDebounceMs } from '../../src/lib/virtualList';

describe('virtual list windowing', () => {
  const base = { itemCount: 5000, rowHeight: 56, viewportHeight: 560 };

  it('handles empty and tiny lists', () => {
    expect(computeWindow({ ...base, itemCount: 0, scrollTop: 0 })).toEqual({ start: 0, end: 0, offsetTop: 0, totalHeight: 0, visibleCount: 0 });
    const tiny = computeWindow({ ...base, itemCount: 2, scrollTop: 0, overscan: 4 });
    expect(tiny).toMatchObject({ start: 0, end: 2, offsetTop: 0, totalHeight: 112 });
  });

  it('renders only the viewport plus overscan for 5,000 rows', () => {
    const first = computeWindow({ ...base, scrollTop: 0 });
    expect(first.start).toBe(0);
    // 10 visible rows + 4 overscan
    expect(first.end).toBe(14);
    expect(first.visibleCount).toBeLessThan(20);
    expect(first.totalHeight).toBe(5000 * 56);
  });

  it('moves the window with scroll and keeps the spacer offset exact', () => {
    const middle = computeWindow({ ...base, scrollTop: 56 * 1000 });
    expect(middle.start).toBe(1000 - 4);
    expect(middle.end).toBe(1000 + 10 + 4);
    expect(middle.offsetTop).toBe((1000 - 4) * 56);
  });

  it('clamps at the end of the list and for overscroll', () => {
    const end = computeWindow({ ...base, scrollTop: 5000 * 56 });
    expect(end.end).toBe(5000);
    expect(end.start).toBeGreaterThanOrEqual(0);
    expect(end.start).toBeLessThan(5000);
    const negative = computeWindow({ ...base, scrollTop: -500 });
    expect(negative.start).toBe(0);
  });

  it('tolerates invalid input without throwing', () => {
    const weird = computeWindow({ itemCount: -5, rowHeight: 0, viewportHeight: -10, scrollTop: NaN, overscan: -3 });
    expect(weird).toEqual({ start: 0, end: 0, offsetTop: 0, totalHeight: 0, visibleCount: 0 });
    const huge = computeWindow({ ...base, scrollTop: Number.POSITIVE_INFINITY });
    expect(huge.start).toBeGreaterThanOrEqual(0);
    expect(huge.end).toBeLessThanOrEqual(5000);
  });

  it('caps overscan so memory stays bounded', () => {
    const capped = computeWindow({ ...base, scrollTop: 0, overscan: 10_000 });
    expect(capped.visibleCount).toBeLessThanOrEqual(10 + 50);
  });
});

describe('search debounce', () => {
  it('does not debounce empty queries and scales with length', () => {
    expect(searchDebounceMs('   ')).toBe(0);
    expect(searchDebounceMs('a')).toBe(120);
    expect(searchDebounceMs('A-1')).toBe(250);
    expect(searchDebounceMs('long pasted parking number')).toBe(250);
  });
});
