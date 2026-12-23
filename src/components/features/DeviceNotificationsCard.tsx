import { useEffect, useState } from 'react';
import { BellRing, CheckCircle2, Mail, MonitorSmartphone, Save, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Switch } from '@/components/ui/controls';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { api } from '@/lib/api';
import { cn, getErrorMessage } from '@/lib/utils';
import type { NotificationPreferences } from '@/types';

const DEFAULT_PREFS: NotificationPreferences = { bookingUpdates: true, documentReady: true, expiryReminders: true };

const PREF_META: { key: keyof NotificationPreferences; label: string; description: string }[] = [
  { key: 'bookingUpdates', label: 'Booking decisions', description: 'Approval, rejection, cancellation and reassignment updates.' },
  { key: 'documentReady', label: 'Allotment letters', description: 'When a new or revised letter is ready to download.' },
  { key: 'expiryReminders', label: 'Holds & expiry', description: 'When a temporary hold or an unreviewed request expires.' },
];

/**
 * Push settings card: registers this browser for device notifications when
 * the deployment is configured for web push, and stores which notification
 * categories the resident wants. In-app notifications are always delivered;
 * email follows the communication preferences. Never re-prompts after denial.
 */
export function DeviceNotificationsCard({ className }: { className?: string }) {
  const { profile, refreshProfile } = useAuth();
  const toast = useToast();
  const { state, busy, error, enable, disable } = usePushNotifications();
  const [prefs, setPrefs] = useState<NotificationPreferences>(profile?.notificationPrefs ?? DEFAULT_PREFS);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [prefsError, setPrefsError] = useState<string | null>(null);
  const prefsKey = JSON.stringify(profile?.notificationPrefs ?? DEFAULT_PREFS);

  // Adopt the profile value when it (re)loads - keyed by value, not identity.
  useEffect(() => {
    setPrefs(JSON.parse(prefsKey) as NotificationPreferences);
  }, [prefsKey]);

  const dirty = JSON.stringify(prefs) !== prefsKey;

  const savePrefs = async () => {
    setSavingPrefs(true);
    setPrefsError(null);
    try {
      const res = await api.saveNotificationPreferences({ preferences: prefs });
      toast.success('Notification preferences saved', res.message);
      await refreshProfile();
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save notification preferences.');
      setPrefsError(message);
      toast.error('Preferences not saved', message);
    } finally {
      setSavingPrefs(false);
    }
  };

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
        Push not configured here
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
        Get a short, redacted alert on this device when a request is decided or an allotment letter is ready. The in-app bell is always
        updated, and email follows your communication preferences.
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
          Notifications are blocked for this site. BMP will not ask again — allow them in your browser settings, then reload this page.
        </p>
      ) : null}
      {state === 'unconfigured' ? (
        <p className="mt-3 text-[12px] leading-relaxed text-ink-400">
          Web push needs a VAPID key pair from the deployment. You will still see everything in the notification bell and by email.
        </p>
      ) : null}

      <div className="mt-5 border-t border-ink/8 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-[13px] font-bold text-ink">What should notify me</h3>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-ink-400">
            <Mail className="h-3 w-3" aria-hidden /> Email copies follow your communication email settings
          </span>
        </div>
        <div className="mt-3 space-y-2.5">
          {PREF_META.map((entry) => (
            <div key={entry.key} className="flex items-start justify-between gap-3 rounded-md border border-ink/8 bg-white p-3.5">
              <div className="min-w-0">
                <label htmlFor={`notify-${entry.key}`} className="block text-[13px] font-bold text-ink">
                  {entry.label}
                </label>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-ink-400">{entry.description}</p>
              </div>
              <Switch
                id={`notify-${entry.key}`}
                checked={prefs[entry.key]}
                onCheckedChange={(value) => setPrefs((prev) => ({ ...prev, [entry.key]: value }))}
                disabled={savingPrefs}
                className="mt-0.5"
              />
            </div>
          ))}
        </div>
        {prefsError ? (
          <p className="mt-2 text-[12px] font-medium text-red-600" role="alert">
            {prefsError}
          </p>
        ) : null}
        <div className="mt-3 flex items-center justify-between gap-2">
          <p className="text-[11.5px] text-ink-400">{dirty ? 'You have unsaved preferences.' : 'Preferences are saved.'}</p>
          <Button
            size="sm"
            variant="outline"
            loading={savingPrefs}
            disabled={!dirty}
            onClick={() => void savePrefs()}
            leftIcon={<Save className="h-3.5 w-3.5" />}
          >
            Save preferences
          </Button>
        </div>
      </div>
    </section>
  );
}
