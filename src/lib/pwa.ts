/**
 * Progressive web app plumbing: service-worker registration and cache
 * hygiene. The service worker only caches the same-origin app shell - never
 * API responses, Firebase traffic or resident data - so clearing these caches
 * on sign-out is enough to leave no offline copy of a session behind.
 */

export const SHELL_CACHE_PREFIX = 'bmp-shell-';

/** Registers the shell service worker (production builds only; safe no-op otherwise). */
export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (!import.meta.env.PROD) return null;
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    return await navigator.serviceWorker.register('/sw.js');
  } catch {
    return null;
  }
}

/** Deletes the PWA shell caches (sign-out / shared device). */
export async function clearAppCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const keys = await caches.keys();
    await Promise.all(keys.filter((key) => key.startsWith(SHELL_CACHE_PREFIX)).map((key) => caches.delete(key)));
  } catch {
    /* Cache Storage can be unavailable (private mode) - nothing to clear */
  }
}
