import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Ban,
  Bell,
  CheckCheck,
  CheckCircle2,
  Eye,
  FileCheck2,
  FileText,
  RefreshCw,
  Send,
  ShieldX,
  Sparkles,
  TimerOff,
  UserCog,
  XCircle,
} from 'lucide-react';
import * as DropdownPrimitive from '@radix-ui/react-dropdown-menu';
import { db } from '@/lib/firebase';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useMyNotifications } from '@/hooks/useNotifications';
import { cn, formatRelative, getErrorMessage } from '@/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from './ui/controls';
import type { NotificationDoc } from '@/types';

const TYPE_ICON: Record<string, { icon: typeof Bell; className: string }> = {
  booking_submitted: { icon: Send, className: 'bg-sky-ink-50 text-sky-ink-700' },
  booking_under_review: { icon: Eye, className: 'bg-indigo-50 text-indigo-700' },
  booking_approved: { icon: CheckCircle2, className: 'bg-leaf-50 text-leaf-700' },
  booking_rejected: { icon: XCircle, className: 'bg-red-50 text-red-600' },
  booking_expired: { icon: TimerOff, className: 'bg-sun-50 text-sun-700' },
  booking_cancelled: { icon: Ban, className: 'bg-slate-100 text-slate-600' },
  letter_ready: { icon: FileCheck2, className: 'bg-brand-50 text-brand-700' },
  allocation_updated: { icon: RefreshCw, className: 'bg-sky-ink-50 text-sky-ink-700' },
  allocation_revoked: { icon: ShieldX, className: 'bg-red-50 text-red-600' },
  slot_lock_expired: { icon: TimerOff, className: 'bg-sun-50 text-sun-700' },
  document_shared: { icon: FileText, className: 'bg-brand-50 text-brand-700' },
  account_welcome: { icon: Sparkles, className: 'bg-leaf-50 text-leaf-700' },
  account_updated: { icon: UserCog, className: 'bg-indigo-50 text-indigo-700' },
};

export function NotificationBell() {
  const { user, role, homePath } = useAuth();
  const { notifications, unreadCount, markAllRead } = useMyNotifications(user?.uid, true);
  const [open, setOpen] = useState(false);
  const [marking, setMarking] = useState(false);
  const navigate = useNavigate();
  const toast = useToast();

  const openNotification = async (item: NotificationDoc) => {
    setOpen(false);
    if (!item.read) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), { read: true, readAt: serverTimestamp() });
      } catch {
        /* non-blocking */
      }
    }
    if (role === 'viewer' && item.bookingId) {
      navigate(`/portal/bookings/${item.bookingId}`);
    } else if (role === 'viewer' && item.documentId) {
      navigate('/portal/documents');
    } else if (role === 'viewer') {
      navigate('/portal/notifications');
    } else {
      navigate(homePath);
    }
  };

  const handleMarkAll = async () => {
    setMarking(true);
    try {
      await markAllRead();
      toast.success('All notifications marked as read');
    } catch (error) {
      toast.error('Could not update notifications', getErrorMessage(error));
    } finally {
      setMarking(false);
    }
  };

  const recent = notifications.slice(0, 7);

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-ink/10 bg-white text-ink-500 transition hover:border-ink/20 hover:text-ink"
          aria-label={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        >
          <Bell className="h-[18px] w-[18px]" aria-hidden />
          {unreadCount > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-cream">
              {unreadCount > 9 ? '9+' : unreadCount}
            </span>
          ) : null}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[370px] max-w-[calc(100vw-1.5rem)] p-0" align="end">
        <div className="flex items-center justify-between gap-2 border-b border-ink/8 px-4 py-3">
          <div>
            <p className="text-sm font-bold text-ink">Notifications</p>
            <p className="text-[11.5px] text-ink-400">
              {unreadCount > 0 ? `${unreadCount} unread` : 'You are all caught up'}
            </p>
          </div>
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={(event) => {
                event.preventDefault();
                void handleMarkAll();
              }}
              disabled={marking}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-brand-700 transition hover:bg-brand-50 disabled:opacity-50"
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden />
              Mark all read
            </button>
          ) : null}
        </div>

        <div className="scroll-thin max-h-[380px] overflow-y-auto">
          {recent.length === 0 ? (
            <div className="px-4 py-10 text-center">
              <Bell className="mx-auto h-6 w-6 text-ink-300" aria-hidden />
              <p className="mt-2 text-sm font-medium text-ink-500">No notifications yet</p>
              <p className="mt-1 text-xs text-ink-400">Updates about your requests and documents will show up here.</p>
            </div>
          ) : (
            recent.map((item) => {
              const style = TYPE_ICON[item.type] ?? { icon: Bell, className: 'bg-paper text-ink-500' };
              const Icon = style.icon;
              return (
                <DropdownPrimitive.Item
                  key={item.id}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 border-b border-ink/5 px-4 py-3 outline-none transition last:border-b-0 data-[highlighted]:bg-paper/80',
                    !item.read && 'bg-brand-50/40',
                  )}
                  onSelect={() => void openNotification(item)}
                >
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl', style.className)}>
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className={cn('text-[13px] leading-snug', item.read ? 'font-medium text-ink-600' : 'font-semibold text-ink')}>
                        {item.title}
                      </span>
                      {!item.read ? <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand-600" aria-label="Unread" /> : null}
                    </span>
                    <span className="mt-0.5 block line-clamp-2 text-xs leading-relaxed text-ink-400">{item.message}</span>
                    <span className="mt-1 block text-[11px] font-medium text-ink-300">{formatRelative(item.createdAt)}</span>
                  </span>
                </DropdownPrimitive.Item>
              );
            })
          )}
        </div>

        {role === 'viewer' ? (
          <div className="border-t border-ink/8 p-1.5">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate('/portal/notifications');
              }}
              className="w-full rounded-lg px-3 py-2 text-center text-[13px] font-semibold text-brand-700 transition hover:bg-brand-50"
            >
              View all notifications
            </button>
          </div>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
