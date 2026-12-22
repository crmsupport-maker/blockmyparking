#!/usr/bin/env node
/**
 * Backfills Firebase Auth custom claims from the authoritative users/{uid}
 * Firestore profiles. Safe to re-run: it only rewrites claims that differ and
 * never touches Firestore data.
 *
 * Usage:
 *   node scripts/backfill-claims.mjs --emulators --dry-run
 *   node scripts/backfill-claims.mjs --emulators
 *   node scripts/backfill-claims.mjs --service-account <key.json> [--dry-run]
 *   node scripts/backfill-claims.mjs            # uses Application Default Credentials
 *
 * Required for the project/block-scoped Firestore parking rules: Viewers need
 * projectId and blockId in their claims.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { applicationDefault, cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readDefaultProject() {
  try {
    const rc = JSON.parse(readFileSync(path.join(ROOT, '.firebaserc'), 'utf8'));
    return rc?.projects?.default || 'blockmyparking-3b98a';
  } catch {
    return 'blockmyparking-3b98a';
  }
}

function parseArgs(argv) {
  const args = { emulators: false, dryRun: false, project: null, serviceAccount: null };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--emulators') args.emulators = true;
    else if (token === '--dry-run') args.dryRun = true;
    else if (token === '--project') args.project = argv[++index];
    else if (token === '--service-account') args.serviceAccount = argv[++index];
    else if (token === '--help' || token === '-h') {
      console.log('Usage: node scripts/backfill-claims.mjs [--emulators] [--dry-run] [--service-account <file>] [--project <id>]');
      process.exit(0);
    } else {
      throw new Error(`Unknown option: ${token}`);
    }
  }
  return args;
}

const args = parseArgs(process.argv.slice(2));
const projectId = args.project || readDefaultProject();

let appOptions = { projectId };
if (args.emulators) {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
  process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
} else if (args.serviceAccount) {
  appOptions = {
    projectId,
    credential: cert(JSON.parse(readFileSync(path.resolve(args.serviceAccount), 'utf8'))),
  };
} else {
  appOptions = { projectId, credential: applicationDefault() };
}

const app = initializeApp(appOptions);
const auth = getAuth(app);
const db = getFirestore(app);

function desiredClaims(profile) {
  const claims = { role: profile.role, status: profile.status };
  if (profile.role === 'viewer') {
    claims.projectId = profile.projectId ?? '';
    claims.blockId = profile.blockId ?? '';
  }
  return claims;
}

function sameClaims(current, next) {
  return (
    current.role === next.role &&
    current.status === next.status &&
    (next.role !== 'viewer' || (current.projectId === next.projectId && current.blockId === next.blockId))
  );
}

const target = args.emulators ? 'LOCAL EMULATORS' : `REMOTE project ${projectId}`;
console.log(`BMP claim backfill · ${target}${args.dryRun ? ' · DRY RUN' : ''}`);

let pageToken;
let scanned = 0;
let changed = 0;
let unchanged = 0;
let skipped = 0;

do {
  const page = await auth.listUsers(1000, pageToken);
  for (const user of page.users) {
    scanned += 1;
    const profileSnap = await db.collection('users').doc(user.uid).get();
    if (!profileSnap.exists) {
      skipped += 1;
      continue;
    }
    const profile = profileSnap.data();
    if (!profile.role || !profile.status) {
      skipped += 1;
      continue;
    }
    const next = desiredClaims(profile);
    if (sameClaims(user.customClaims ?? {}, next)) {
      unchanged += 1;
      continue;
    }
    changed += 1;
    if (!args.dryRun) {
      await auth.setCustomUserClaims(user.uid, next);
      await auth.revokeRefreshTokens(user.uid).catch(() => undefined);
    }
  }
  pageToken = page.pageToken;
} while (pageToken);

console.log(`Scanned ${scanned} account(s): ${changed} ${args.dryRun ? 'would change' : 'updated'}, ${unchanged} unchanged, ${skipped} skipped (no profile).`);
console.log('Users pick up the new claims on their next token refresh.');
