import { initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, type Auth } from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, type Functions } from 'firebase/functions';

const env = import.meta.env;

export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY as string,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN as string,
  projectId: env.VITE_FIREBASE_PROJECT_ID as string,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID as string,
  appId: env.VITE_FIREBASE_APP_ID as string,
  measurementId: (env.VITE_FIREBASE_MEASUREMENT_ID as string) || undefined,
};

if (!firebaseConfig.apiKey || !firebaseConfig.projectId || !firebaseConfig.appId) {
  // Surfaced clearly in the browser console instead of failing silently.
  console.error(
    '[BMP] Missing Firebase configuration. Copy .env.example to .env.local and fill in the VITE_FIREBASE_* values.',
  );
}

export const USE_EMULATORS = String(env.VITE_USE_EMULATORS ?? 'false').toLowerCase() === 'true';
export const FUNCTIONS_REGION = (env.VITE_FUNCTIONS_REGION as string) || 'asia-south1';

export const EMULATOR_HOST = '127.0.0.1';
export const EMULATOR_PORTS = {
  auth: 9099,
  firestore: 8080,
  functions: 5001,
  storage: 9199,
  hosting: 5050,
  ui: 4000,
} as const;

export const app: FirebaseApp = initializeApp(firebaseConfig);
export const auth: Auth = getAuth(app);
export const functions: Functions = getFunctions(app, FUNCTIONS_REGION);

/**
 * Firestore with a persistent (IndexedDB) cache so the portal keeps working
 * offline: previously loaded requests, slots and letters stay readable and
 * queued writes flush on reconnect. Falls back to the default cache when
 * IndexedDB is unavailable (private mode, old browsers).
 */
function createFirestore(): Firestore {
  try {
    return initializeFirestore(app, {
      localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
    });
  } catch (error) {
    console.warn('[BMP] Persistent Firestore cache unavailable; using the in-memory cache.', error);
    return getFirestore(app);
  }
}

export const db: Firestore = createFirestore();

// Connect SDKs to the local Firebase Emulator Suite once per browser runtime.
const flag = globalThis as typeof globalThis & { __bmpEmulatorsConnected?: boolean };
if (USE_EMULATORS && !flag.__bmpEmulatorsConnected) {
  flag.__bmpEmulatorsConnected = true;
  connectAuthEmulator(auth, `http://${EMULATOR_HOST}:${EMULATOR_PORTS.auth}`, {
    disableWarnings: true,
  });
  connectFirestoreEmulator(db, EMULATOR_HOST, EMULATOR_PORTS.firestore);
  connectFunctionsEmulator(functions, EMULATOR_HOST, EMULATOR_PORTS.functions);
}

// ── Analytics (optional, production only) ───────────────────────────────────

type AnalyticsModule = typeof import('firebase/analytics');
let analyticsModule: AnalyticsModule | null = null;
let analyticsReady = false;
let analyticsInit: Promise<void> | null = null;

async function ensureAnalytics(): Promise<void> {
  if (analyticsReady || USE_EMULATORS || !firebaseConfig.measurementId) return;
  if (!analyticsInit) {
    analyticsInit = (async () => {
      try {
        const mod = await import('firebase/analytics');
        if (await mod.isSupported()) {
          analyticsModule = mod;
          analyticsReady = true;
        }
      } catch {
        analyticsReady = false;
      }
    })();
  }
  await analyticsInit;
}

/** Initialise Firebase Analytics when supported. Never blocks the app. */
export async function initAnalytics(): Promise<void> {
  await ensureAnalytics();
  if (!analyticsReady || !analyticsModule) return;
  try {
    const existing = analyticsModule.getAnalytics(app);
    analyticsModule.setAnalyticsCollectionEnabled(existing, true);
  } catch {
    /* analytics is best-effort */
  }
}

/** Fire-and-forget analytics event. No-op in emulator mode. */
export function trackEvent(name: string, params?: Record<string, unknown>): void {
  if (!analyticsReady || !analyticsModule) return;
  try {
    analyticsModule.logEvent(analyticsModule.getAnalytics(app), name, params);
  } catch {
    /* analytics is best-effort */
  }
}
