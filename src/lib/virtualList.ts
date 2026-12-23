/**
 * Fixed-row windowing for large lists (pure, unit-testable).
 *
 * The inventory screens can hold thousands of bays; rendering them all freezes
 * the browser. This computes only the rows visible in the viewport (plus a
 * small overscan) with a spacer offset, so React renders O(viewport) rows
 * while scroll height stays correct.
 */

export interface WindowInput {
  itemCount: number;
  rowHeight: number;
  viewportHeight: number;
  scrollTop: number;
  /** Extra rows rendered above/below to avoid blank flashes. */
  overscan?: number;
}

export interface WindowRange {
  /** First rendered index (inclusive). */
  start: number;
  /** Last rendered index (exclusive). */
  end: number;
  /** Pixel offset of the first rendered row inside the spacer. */
  offsetTop: number;
  /** Total scrollable height for all rows. */
  totalHeight: number;
  visibleCount: number;
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(Math.max(Math.floor(value), min), max);
}

export function computeWindow(input: WindowInput): WindowRange {
  const itemCount = clampInt(input.itemCount, 0, Number.MAX_SAFE_INTEGER);
  const rowHeight = Math.max(1, Math.floor(input.rowHeight) || 1);
  const viewportHeight = Math.max(0, Math.floor(input.viewportHeight) || 0);
  const overscan = clampInt(input.overscan ?? 4, 0, 50);
  const totalHeight = itemCount * rowHeight;
  if (itemCount === 0) {
    return { start: 0, end: 0, offsetTop: 0, totalHeight: 0, visibleCount: 0 };
  }
  const scrollTop = Math.min(Math.max(0, Number.isFinite(input.scrollTop) ? input.scrollTop : 0), Math.max(0, totalHeight - 1));
  const firstVisible = Math.floor(scrollTop / rowHeight);
  const visibleRows = Math.max(1, Math.ceil(viewportHeight / rowHeight));
  const start = clampInt(firstVisible - overscan, 0, itemCount - 1);
  const end = clampInt(firstVisible + visibleRows + overscan, start, itemCount);
  return {
    start,
    end,
    offsetTop: start * rowHeight,
    totalHeight,
    visibleCount: end - start,
  };
}

/**
 * Debounce delay for search-as-you-type filtering: short inputs stay
 * responsive, long pasted values don't trigger a query per keystroke.
 */
export function searchDebounceMs(query: string): number {
  const trimmed = query.trim();
  if (trimmed.length === 0) return 0;
  if (trimmed.length <= 2) return 120;
  return 250;
}
