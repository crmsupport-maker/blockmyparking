import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/utils';

/**
 * Device notification (web push) state for the signed-in resident.
 *
 * A subscription is only registered when the deployment provides a VAPID
 * public key; otherwise the card explains that in-app notifications and email
 * still work. Lock-screen content is redacted server-side, never here.
 */

const VAPID_PUBLIC_KEY = ((import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined) ?? '').trim();

export type PushState = 'checking' | 'unsupported' | 'unconfigured' | 'denied' | 'default' | 'subscribed';

function isSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
}

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);
  for (let index = 0; index < raw.length; index += 1) output[index] = raw.charCodeAt(index);
  return output;
}

export function usePushNotifications() {
  const [state, setState] = useState<PushState>('checking');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isSupported()) {
      setState('unsupported');
      return undefined;
    }
    if (!VAPID_PUBLIC_KEY) {
      setState('unconfigured');
      return undefined;
    }
    if (Notification.permission === 'denied') {
      setState('denied');
      return undefined;
    }
    let cancelled = false;
    navigator.serviceWorker
      .register('/sw.js')
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => registration.pushManager.getSubscription())
      .then((subscription) => {
        if (!cancelled) setState(subscription ? 'subscribed' : 'default');
      })
      .catch(() => {
        if (!cancelled) setState('default');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const enable = useCallback(async () => {
    if (!isSupported() || !VAPID_PUBLIC_KEY) return;
    setBusy(true);
    setError(null);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setState(permission === 'denied' ? 'denied' : 'default');
        return;
      }
      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;
      const existing = await registration.pushManager.getSubscription();
      const subscription =
        existing ??
        (await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource,
        }));
      const json = subscription.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error('The browser did not return a complete subscription.');
      }
      await api.savePushSubscription({
        subscription: { endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } },
      });
      setState('subscribed');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not enable notifications on this device.'));
    } finally {
      setBusy(false);
    }
  }, []);

  const disable = useCallback(async () => {
    if (!isSupported()) return;
    setBusy(true);
    setError(null);
    try {
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription();
      if (subscription) {
        await api.removePushSubscription({ endpoint: subscription.endpoint });
        await subscription.unsubscribe();
      }
      setState('default');
    } catch (err) {
      setError(getErrorMessage(err, 'Could not turn off notifications on this device.'));
    } finally {
      setBusy(false);
    }
  }, []);

  return { state, busy, error, enable, disable, configured: Boolean(VAPID_PUBLIC_KEY) };
}
