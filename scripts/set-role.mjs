#!/usr/bin/env node
/**
 * BMP — Block My Parking · Role & status bootstrap
 * ─────────────────────────────────────────────────────────────────────────────
 * Grants (or revokes) a BMP role by updating BOTH the auth custom claims and
 * the authoritative `users/{uid}` Firestore profile. Use it for the initial
 * Developer bootstrap on a fresh Firebase project, for recovery, or to toggle
 * an account between active and disabled.
 *
 * Usage:
 *   node scripts/set-role.mjs --email you@example.com --role developer
 *   node scripts/set-role.mjs --email ops@example.com --role admin --status active
 *   node scripts/set-role.mjs --email former@example.com --status disabled
 *   node scripts/set-role.mjs --email dev@test.com --role developer --emulators
 *
 * Options:
 *   --email <addr>            Account email (must already exist in Firebase Auth)
 *   --role <role>             viewer | editor | admin | developer
 *   --status <status>         active | disabled
 *   --name <full name>        Display name used only if a profile is created
 *   --project <projectId>     Override the Firebase project id
 *   --service-account <file>  Path to a service account JSON key (remote only)
 *   --emulators               Force the local emulators (127.0.0.1)
 *   --dry-run                 Print the planned change without writing
 *
 * Remote use requires Application Default Credentials, e.g.
 *   gcloud auth application-default login
 * or a service account key with Firebase Auth + Firestore permissions.
 * Never commit service-account keys.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const ROLES = ['viewer', 'editor', 'admin', 'developer'];
const STATUSES = ['active', 'disabled'];

const USAGE = `Usage: node scripts/set-role.mjs --email <email> [--role ${ROLES.join('|')}] [--status ${STATUSES.join('|')}] [--name "Full Name"] [--project <id>] [--service-account <file>] [--emulators] [--dry-run]`;

function parseArgs(argv) {
  const args = { emulators: false, dryRun: false };
  const takesValue = new Set(['email', 'role', 'status', 'name', 'project', 'service-account']);
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    if (token === '--emulators') {
      args.emulators = true;
      continue;
    }
    if (token === '--dry-run') {
      args.dryRun = true;
      continue;
    }
    if (!token.startsWith('--')) throw new Error(`Unexpected argument: ${token}`);
    const eq = token.indexOf('=');
    const key = (eq === -1 ? token.slice(2) : token.slice(2, eq)).toLowerCase();
    if (!takesValue.has(key)) throw new Error(`Unknown option: --${key}`);
    let value;
    if (eq !== -1) {
      value = token.slice(eq + 1);
    } else {
      value = argv[i + 1];
      i += 1;
    }
    if (value === undefined) throw new Error(`Missing value for --${key}`);
    args[key] = value;
  }
  return args;
}

function readDefaultProject() {
  try {
    const rc = JSON.parse(readFileSync(path.join(ROOT, '.firebaserc'), 'utf8'));
    return rc?.projects?.default || 'blockmyparking-3b98a';
  } catch {
    return 'blockmyparking-3b98a';
  }
}

let args;
try {
  args = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`\nError: ${error.message}\n\n${USAGE}\n`);
  process.exit(1);
}

if (args.help) {
  console.log(USAGE);
  process.exit(0);
}

const email = (args.email || '').trim().toLowerCase();
if (!email) {
  console.error(`\nError: --email is required.\n\n${USAGE}\n`);
  process.exit(1);
}
if (args.role !== undefined && !ROLES.includes(args.role)) {
  console.error(`\nError: --role must be one of: ${ROLES.join(', ')}\n`);
  process.exit(1);
}
if (args.status !== undefined && !STATUSES.includes(args.status)) {
  console.error(`\nError: --status must be one of: ${STATUSES.join(', ')}\n`);
  process.exit(1);
}
if (args.role === undefined && args.status === undefined) {
  console.error(`\nError: provide --role and/or --status.\n\n${USAGE}\n`);
  process.exit(1);
}

const PROJECT_ID = args.project || process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || readDefaultProject();
const useEmulators =
  args.emulators ||
  Boolean(process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST);

if (useEmulators) {
  process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  if (process.env.GOOGLE_APPLICATION_CREDENTIALS && !args['service-account']) {
    // Emulators accept fake credentials; never use real ADC against them.
    process.env.GOOGLE_APPLICATION_CREDENTIALS = '';
  }
}

const { initializeApp, cert, applicationDefault } = await import('firebase-admin/app');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
const { getAuth } = await import('firebase-admin/auth');

let app;
if (useEmulators) {
  app = initializeApp({ projectId: PROJECT_ID }, `bmp-set-role-${Date.now()}`);
} else if (args['service-account']) {
  const keyPath = path.resolve(args['service-account']);
  const serviceAccount = JSON.parse(readFileSync(keyPath, 'utf8'));
  app = initializeApp({ credential: cert(serviceAccount), projectId: serviceAccount.project_id || PROJECT_ID }, `bmp-set-role-${Date.now()}`);
} else {
  app = initializeApp({ credential: applicationDefault(), projectId: PROJECT_ID }, `bmp-set-role-${Date.now()}`);
}

const auth = getAuth(app);
const db = getFirestore(app);

async function main() {
  console.log(`BMP set-role · project ${PROJECT_ID} · ${useEmulators ? 'LOCAL EMULATORS' : 'REMOTE (Admin SDK)'}`);

  let userRecord;
  try {
    userRecord = await auth.getUserByEmail(email);
  } catch (error) {
    if (error?.code === 'auth/user-not-found') {
      console.error(`\nNo Firebase Auth account exists for ${email}.`);
      console.error('Create it first (register in the app, or Firebase Console → Authentication → Add user), then re-run.');
      process.exit(1);
    }
    throw error;
  }

  const uid = userRecord.uid;
  const userRef = db.collection('users').doc(uid);
  const snap = await userRef.get();
  const existing = snap.exists ? snap.data() : null;
  const existingClaims = userRecord.customClaims || {};

  const nextRole = args.role || existing?.role || (ROLES.includes(existingClaims.role) ? existingClaims.role : 'viewer');
  const nextStatus = args.status || existing?.status || (STATUSES.includes(existingClaims.status) ? existingClaims.status : 'active');

  console.log(`Account : ${email} (uid ${uid})`);
  console.log(`Profile : ${snap.exists ? 'exists' : 'MISSING — will be created'}`);
  console.log(`Role    : ${existing?.role ?? existingClaims.role ?? '(none)'} → ${nextRole}`);
  console.log(`Status  : ${existing?.status ?? existingClaims.status ?? '(none)'} → ${nextStatus}`);

  if (args.dryRun) {
    console.log('Dry run — no changes written.');
    return;
  }

  const now = Timestamp.now();

  if (!snap.exists) {
    const fullName = (args.name || userRecord.displayName || email.split('@')[0]).trim();
    await userRef.set({
      uid,
      email,
      fullName,
      mobile: userRecord.phoneNumber || '',
      customerCode: null,
      role: nextRole,
      status: nextStatus,
      projectId: null,
      projectName: null,
      blockId: null,
      blockName: null,
      flatNumber: null,
      activeBookingCount: 0,
      lastLockSlotId: null,
      createdAt: now,
      updatedAt: now,
      createdBy: 'set-role-script',
      updatedBy: 'set-role-script',
    });
  } else {
    await userRef.set(
      {
        ...(args.role ? { role: nextRole } : {}),
        ...(args.status ? { status: nextStatus } : {}),
        ...(nextStatus === 'active' ? { disabledReason: null } : {}),
        updatedAt: now,
        updatedBy: 'set-role-script',
      },
      { merge: true },
    );
  }

  const scopedClaims = { role: nextRole, status: nextStatus };
  if (nextRole === 'viewer') {
    scopedClaims.projectId = existing?.projectId ?? existingClaims.projectId ?? '';
    scopedClaims.blockId = existing?.blockId ?? existingClaims.blockId ?? '';
  }
  await auth.setCustomUserClaims(uid, scopedClaims);
  if (nextStatus === 'disabled') {
    await auth.revokeRefreshTokens(uid);
  } else {
    // Force existing sessions to pick up new claims on their next token refresh.
    await auth.revokeRefreshTokens(uid).catch(() => undefined);
  }

  console.log('Done. Custom claims and users/{uid} updated.');
  console.log('The account holder may need to sign out and sign back in (or wait for token refresh) to see the new role.');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('\nset-role failed:', error?.message || error);
    if (!useEmulators && !args['service-account']) {
      console.error('Tip: authenticate with `gcloud auth application-default login` or pass --service-account <key.json>.');
    }
    process.exit(1);
  });
