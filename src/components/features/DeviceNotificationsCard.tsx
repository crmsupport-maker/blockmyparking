import { BellRing, CheckCircle2, MonitorSmartphone, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { cn } from '@/lib/utils';

/**
 * Push settings card: registers this browser for device notifications when
 * the deployment is configured for web push. In-app notifications are always
 * delivered regardless of this device setting.
 */
export function DeviceNotificationsCard({ className }: { className?: string }) {
  const { state, busy, error, enable, disable } = usePushNotifications();

  const statusChip =
    state === 'subscribed' ? (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-leaf-200 bg-leaf-50 px-2.5 py-1 text-[11px] font-semibold leading-none text-leaf-800">
        <CheckCircle2 className="h-3 w-3" aria-hidden /> This device is registered
      </span>
    ) : state === 'denied' ? (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-2.5 py-1 text-[11px] font-semibold leading-none text-red-700">
        <TriangleAlert className="h-3 w-3" aria-hidden /> Blocked in this browser
      </span>
    ) : state === 'unsupported' ? (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-ink/10 bg-paper px-2.5 py-1 text-[11px] font-semibold leading-none text-ink-500">
        Not supported on this browser
      </span>
    ) : state === 'unconfigured' ? (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-sun-200 bg-sun-50 px-2.5 py-1 text-[11px] font-semibold leading-none text-sun-800">
        Not configured on this deployment
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 rounded-md border border-ink/10 bg-white px-2.5 py-1 text-[11px] font-semibold leading-none text-ink-500">
        Off on this device
      </span>
    );

  return (
    <section className={cn('card p-5 sm:p-6', className)} aria-label="Device notifications">
      <div className="flex flex-wrap items-center gap-2">
        <BellRing className="h-4.5 w-4.5 text-brand-600" aria-hidden />
        <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Device notifications</h2>
        <span className="ml-auto">{statusChip}</span>
      </div>
      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-400">
        Get a short, redacted alert on this device when a request is decided or an allotment letter is ready. Your in-app notification
        bell is always updated, and email follows your communication preferences.
      </p>

      {error ? (
        <p className="mt-3 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12px] font-medium text-red-700" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        {state === 'subscribed' ? (
          <Button variant="outline" size="sm" loading={busy} onClick={() => void disable()} leftIcon={<BellRing className="h-3.5 w-3.5" />}>
            Turn off on this device
          </Button>
        ) : state === 'default' || state === 'checking' ? (
          <Button size="sm" loading={busy} disabled={state === 'checking'} onClick={() => void enable()} leftIcon={<MonitorSmartphone className="h-3.5 w-3.5" />}>
            Enable on this device
          </Button>
        ) : null}
        <p className="flex items-center gap-1.5 text-[11.5px] text-ink-400">
          <ShieldCheck className="h-3.5 w-3.5 text-leaf-600" aria-hidden />
          Lock-screen text never includes your email, phone or allocation details.
        </p>
      </div>

      {state === 'denied' ? (
        <p className="mt-3 text-[12px] leading-relaxed text-ink-400">
          Allow notifications for this site in your browser settings, then reload this page to enable them.
        </p>
      ) : null}
      {state === 'unconfigured' ? (
        <p className="mt-3 text-[12px] leading-relaxed text-ink-400">
          Web push needs a VAPID key pair from the deployment. You will still see everything in the notification bell and by email.
        </p>
      ) : null}
    </section>
  );
}
