import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Compact client-side pagination control for tables and queues.
 * Callers slice their already-filtered rows with the same page size.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  className?: string;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), pages);
  const from = total === 0 ? 0 : (current - 1) * pageSize + 1;
  const to = Math.min(total, current * pageSize);

  return (
    <div className={cn('flex flex-wrap items-center gap-2 text-[11.5px] text-ink-400', className)}>
      <span>
        Showing <span className="font-semibold text-ink-600">{from}-{to}</span> of {total}
      </span>
      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={() => onPageChange(current - 1)}
          disabled={current <= 1}
          aria-label="Previous page"
          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-ink/[0.06] hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="px-1.5 font-semibold text-ink-600">
          {current} / {pages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(current + 1)}
          disabled={current >= pages}
          aria-label="Next page"
          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-ink/[0.06] hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
