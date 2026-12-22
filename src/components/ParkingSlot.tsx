import type { ReactNode } from 'react';
import {
  Accessibility,
  Bike,
  Car,
  CarFront,
  Lock,
  Truck,
  Users,
  Zap,
} from 'lucide-react';
import { CUSTOMER_LEGEND, SLOT_STATUS_META, SLOT_TYPE_META } from '@/lib/constants';
import { cn, tsToMillis } from '@/lib/utils';
import type { SlotDoc, SlotStatus, SlotType } from '@/types';

export const SLOT_TYPE_ICON: Record<SlotType, typeof Car> = {
  standard: Car,
  compact: CarFront,
  suv: Truck,
  ev: Zap,
  accessible: Accessibility,
  two_wheeler: Bike,
  visitor: Users,
};

export function SlotLegend({
  variant = 'customer',
  counts,
  className,
}: {
  variant?: 'customer' | 'staff';
  counts?: Partial<Record<SlotStatus, number>>;
  className?: string;
}) {
  if (variant === 'customer') {
    return (
      <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
        {CUSTOMER_LEGEND.map((item) => (
          <span key={item.label} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <span className={cn('h-2 w-2 rounded-sm', item.swatch)} aria-hidden />
            {item.label}
          </span>
        ))}
      </div>
    );
  }
  return (
    <div className={cn('flex flex-wrap items-center gap-x-4 gap-y-2', className)}>
      {(Object.keys(SLOT_STATUS_META) as SlotStatus[]).map((status) => {
        const meta = SLOT_STATUS_META[status];
        return (
          <span key={status} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
            <span className={cn('h-2 w-2 rounded-sm', meta.swatch)} aria-hidden />
            {meta.short}
            {counts && counts[status] !== undefined ? (
              <span className="font-mono text-[11px] tabular-nums text-slate-400">({counts[status]})</span>
            ) : null}
          </span>
        );
      })}
    </div>
  );
}

export interface SlotTileProps {
  slot: SlotDoc;
  now: number;
  mode: 'customer' | 'staff';
  currentUserId?: string | null;
  selected?: boolean;
  onSelect?: (slot: SlotDoc) => void;
  showType?: boolean;
  className?: string;
  children?: ReactNode;
}

export function SlotTile({ slot, now, mode, currentUserId, selected = false, onSelect, showType = true, className }: SlotTileProps) {
  const meta = SLOT_STATUS_META[slot.status] ?? SLOT_STATUS_META.available;
  const typeMeta = SLOT_TYPE_META[slot.slotType] ?? SLOT_TYPE_META.standard;
  const Icon = SLOT_TYPE_ICON[slot.slotType] ?? Car;

  const lockedByMe = slot.status === 'locked' && Boolean(currentUserId) && slot.lockedBy === currentUserId;
  const pendingMine = slot.status === 'pending' && Boolean(currentUserId) && slot.pendingUserId === currentUserId;
  const allocatedMine = Boolean(currentUserId) && slot.allocatedTo === currentUserId;
  const isMine = lockedByMe || pendingMine || allocatedMine;

  const lockExpires = tsToMillis(slot.lockExpiresAt);
  const remainingMs = slot.status === 'locked' && lockExpires ? Math.max(0, lockExpires - now) : 0;
  const lockLabel =
    remainingMs > 0
      ? `${Math.floor(remainingMs / 60000)}:${String(Math.floor((remainingMs % 60000) / 1000)).padStart(2, '0')}`
      : null;

  const customerSelectable = meta.selectable || lockedByMe;
  const clickable = Boolean(onSelect) && (mode === 'staff' || customerSelectable);

  const statusLine =
    mode === 'customer'
      ? lockedByMe
        ? 'Your hold'
        : slot.status === 'approved'
          ? 'Approval in progress'
          : slot.status === 'pending'
            ? pendingMine
              ? 'Your request'
              : meta.customerLabel
            : meta.customerLabel
      : meta.short;

  const content = (
    <>
      <span className="flex items-start justify-between gap-1">
        <span className="truncate font-mono text-[11.5px] font-bold leading-none tracking-tight">{slot.parkingNumber}</span>
        {slot.status === 'locked' ? (
          <Lock className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
        ) : showType ? (
          <Icon className="h-3.5 w-3.5 shrink-0 opacity-65" aria-hidden />
        ) : null}
      </span>{' '}
      <span className="flex items-center gap-1.5 text-[10px] font-semibold leading-none">
        <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', meta.dot)} aria-hidden />
        <span className="truncate">{statusLine}</span>
      </span>{' '}
      {lockedByMe && lockLabel ? (
        <span className="absolute -top-2 left-1/2 -translate-x-1/2 rounded-full bg-sun-500 px-1.5 py-0.5 font-mono text-[9.5px] font-bold leading-none text-white shadow-sm">
          {lockLabel}
        </span>
      ) : null}
      {isMine && !lockedByMe ? (
        <span className="absolute -right-1.5 -top-2 rounded-full bg-brand-600 px-1.5 py-0.5 text-[9px] font-bold uppercase leading-none tracking-wide text-white shadow-sm">
          Yours
        </span>
      ) : null}
    </>
  );

  const baseClass = cn(
    'relative flex h-[66px] w-full min-w-[82px] flex-col justify-between rounded-md border-2 px-2 py-2 text-left transition-all duration-150',
    meta.tile,
    slot.status === 'locked' && lockedByMe && 'animate-soft-pulse',
    isMine && 'ring-2 ring-brand-500 ring-offset-1 ring-offset-white',
    selected && 'ring-2 ring-ink ring-offset-2 ring-offset-white -translate-y-0.5 shadow-md',
    clickable ? 'cursor-pointer' : 'cursor-default',
    !slot.isActive && 'opacity-55',
    className,
  );

  const accessibleName = `${slot.parkingNumber} ${statusLine}${lockLabel ? ` ${lockLabel}` : ''}${isMine && !lockedByMe ? ' Yours' : ''} · ${typeMeta.label}${slot.dimensions ? ` · ${slot.dimensions}` : ''}`;

  if (!clickable) {
    return (
      <div className={baseClass} title={accessibleName} aria-label={accessibleName}>
        {content}
      </div>
    );
  }

  return (
    <button
      type="button"
      className={baseClass}
      onClick={() => onSelect?.(slot)}
      aria-label={accessibleName}
      aria-pressed={selected}
      title={accessibleName}
    >
      {content}
    </button>
  );
}
