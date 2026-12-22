import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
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
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Button } from '@/components/ui/Button';
import { EmptyState, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useMyNotifications } from '@/hooks/useNotifications';
import { db } from '@/lib/firebase';
import { cn, formatDateTime, formatRelative, getErrorMessage } from '@/lib/utils';
import type { NotificationDoc } from '@/types';

const TYPE_STYLE: Record<string, { icon: typeof Bell; className: string }> = {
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

export default function PortalNotificationsPage() {
  const { profile } = useAuth();
  const { notifications, unreadCount, loading, error, markAllRead } = useMyNotifications(profile?.uid, true);
  const [marking, setMarking] = useState<string | null>(null);
  const toast = useToast();
  const navigate = useNavigate();

  const openNotification = async (item: NotificationDoc) => {
    if (!item.read) {
      try {
        await updateDoc(doc(db, 'notifications', item.id), { read: true, readAt: serverTimestamp() });
      } catch (err) {
        toast.error('Could not update notification', getErrorMessage(err));
      }
    }
    if (item.documentId && !item.bookingId) navigate('/portal/documents');
    else if (item.bookingId) navigate(`/portal/bookings/${item.bookingId}`);
  };

  const handleMarkAll = async () => {
    setMarking('all');
    try {
      await markAllRead();
      toast.success('All notifications marked as read');
    } catch (err) {
      toast.error('Could not update notifications', getErrorMessage(err));
    } finally {
      setMarking(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Stay informed"
        title="Notifications"
        description="Updates about your parking requests, holds, allocations and documents."
        actions={
          unreadCount > 0 ? (
            <Button variant="outline" loading={marking === 'all'} onClick={() => void handleMarkAll()} leftIcon={<CheckCheck className="h-4 w-4" />}>
              Mark all as read
            </Button>
          ) : undefined
        }
      />

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Could not load notifications: {error}</div>
      ) : null}

      {loading ? (
        <ListSkeleton rows={5} />
      ) : notifications.length === 0 ? (
        <EmptyState
          icon={<Bell className="h-5.5 w-5.5" />}
          title="No notifications yet"
          description="When you submit a request, receive a decision, or get a new document, you’ll see it here."
          action={
            <Button variant="outline" onClick={() => navigate('/portal/find')}>
              Explore parking
            </Button>
          }
        />
      ) : (
        <div className="card divide-y divide-ink/6 overflow-hidden">
          {notifications.map((item) => {
            const style = TYPE_STYLE[item.type] ?? { icon: Bell, className: 'bg-paper text-ink-500' };
            const Icon = style.icon;
            const clickable = Boolean(item.bookingId || item.documentId) || !item.read;
            return (
              <div
                key={item.id}
                className={cn(
                  'flex items-start gap-4 px-5 py-4 transition',
                  item.read ? 'bg-white hover:bg-paper/50' : 'bg-brand-50/40 hover:bg-brand-50/70',
                )}
              >
                <span className={cn('mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl', style.className)}>
                  <Icon className="h-4.5 w-4.5" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => void openNotification(item)}
                    disabled={!clickable}
                    className={cn('block w-full text-left', clickable ? 'cursor-pointer' : 'cursor-default')}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1">
                      <p className={cn('text-[14px] leading-snug', item.read ? 'font-medium text-ink-600' : 'font-bold text-ink')}>
                        {item.title}
                        {!item.read ? <span className="ml-2 inline-block h-2 w-2 rounded-full bg-brand-600 align-middle" aria-label="Unread" /> : null}
                      </p>
                      <span className="shrink-0 text-[11.5px] font-medium text-ink-400" title={formatDateTime(item.createdAt)}>
                        {formatRelative(item.createdAt)}
                      </span>
                    </div>
                    <p className="mt-1 text-[13px] leading-relaxed text-ink-500">{item.message}</p>
                    {item.parkingNumber ? (
                      <span className="mt-2 inline-block rounded-full bg-paper px-2 py-0.5 font-mono text-[11.5px] font-semibold text-ink-500">
                        Parking {item.parkingNumber}
                      </span>
                    ) : null}
                  </button>
                  {item.bookingId || item.documentId ? (
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-[11.5px]">
                      {item.bookingId ? (
                        <Link
                          to={`/portal/bookings/${item.bookingId}`}
                          className="inline-flex min-h-6 items-center font-bold text-brand-700 underline-offset-4 hover:underline"
                        >
                          Open request →
                        </Link>
                      ) : null}
                      {item.documentId && !item.bookingId ? (
                        <Link
                          to="/portal/documents"
                          className="inline-flex min-h-6 items-center font-bold text-brand-700 underline-offset-4 hover:underline"
                        >
                          Open documents →
                        </Link>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
