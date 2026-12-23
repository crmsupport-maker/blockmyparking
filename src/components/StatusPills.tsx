import { useLocale } from '@/context/LanguageContext';
import { BOOKING_STATUS_META, ROLE_META, SLOT_STATUS_META, SLOT_TYPE_META } from '@/lib/constants';
import { translateOr } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { BookingStatus, Role, SlotStatus, SlotType } from '@/types';

export function SlotStatusPill({ status, className, short = false }: { status: SlotStatus; className?: string; short?: boolean }) {
  const { locale } = useLocale();
  const meta = SLOT_STATUS_META[status];
  const label = translateOr(locale, `slotStatus.${status}`, short ? meta.short : meta.label);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium leading-none',
        meta.chip,
        className,
      )}
    >
      <span className={cn('h-2 w-2 rounded-sm', meta.dot)} aria-hidden />
      {label}
    </span>
  );
}

export function BookingStatusPill({ status, className }: { status: BookingStatus; className?: string }) {
  const { locale } = useLocale();
  const meta = BOOKING_STATUS_META[status] ?? BOOKING_STATUS_META.submitted;
  const label = translateOr(locale, `bookingStatus.${status}`, meta.label);
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium leading-none',
        meta.chip,
        className,
      )}
    >
      <span className={cn('h-2 w-2 rounded-sm', meta.dot)} aria-hidden />
      {label}
    </span>
  );
}

export function SlotTypePill({ type, className, short = false }: { type: SlotType; className?: string; short?: boolean }) {
  const meta = SLOT_TYPE_META[type] ?? SLOT_TYPE_META.standard;
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium leading-none',
        meta.chip,
        className,
      )}
    >
      {short ? meta.short : meta.label}
    </span>
  );
}

export function RolePill({ role, className }: { role: Role; className?: string }) {
  const meta = ROLE_META[role];
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-medium leading-none',
        meta.chip,
        className,
      )}
    >
      {meta.title}
    </span>
  );
}
