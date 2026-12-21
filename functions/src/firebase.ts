import { getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { getStorage } from 'firebase-admin/storage';

/**
 * Emulator support: the Functions emulator exposes the Storage emulator
 * host as FIREBASE_STORAGE_EMULATOR_HOST, while @google-cloud/storage reads
 * STORAGE_EMULATOR_HOST. Bridge the two before Storage is initialised.
 */
if (process.env.FIREBASE_STORAGE_EMULATOR_HOST && !process.env.STORAGE_EMULATOR_HOST) {
  process.env.STORAGE_EMULATOR_HOST = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
}

if (!getApps().length) {
  // initializeApp() picks up FIREBASE_CONFIG (projectId, storageBucket, ...)
  // in Cloud Functions and in the emulator.
  initializeApp();
}

export const db = getFirestore();
export const auth = getAuth();
export const storage = getStorage();

/** Default storage bucket resolved from FIREBASE_CONFIG or env fallback. */
export function defaultBucket() {
  let bucketName = process.env.FIREBASE_STORAGE_BUCKET;
  if (!bucketName) {
    try {
      const raw = process.env.FIREBASE_CONFIG;
      if (raw) bucketName = JSON.parse(raw).storageBucket as string | undefined;
    } catch {
      /* ignore malformed FIREBASE_CONFIG */
    }
  }
  if (!bucketName) {
    const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT || 'blockmyparking';
    bucketName = `${project}.firebasestorage.app`;
  }
  return storage.bucket(bucketName);
}

export { Timestamp };
export { FieldValue, FieldPath } from 'firebase-admin/firestore';
