#!/usr/bin/env node
/**
 * Application-level Firestore snapshot (read-only).
 *
 * Usage:
 *   node scripts/export-data.mjs --emulators --out <dir>
 *   node scripts/export-data.mjs --service-account <key.json> --out <dir>
 *
 * Writes one JSON file per collection (and recursive subcollections) plus a
 * manifest. Never writes inside the repository. This is a safety snapshot, not
 * an atomic Firestore backup.
 */
import { existsSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { encodeValue } from './lib/firestoreCodec.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const flag = (name) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
};
const emulators = argv.includes('--emulators');
const serviceAccount = flag('--service-account');
const projectId = flag('--project') || 'blockmyparking-3b98a';
const outArg = flag('--out');
if (!outArg) {
  console.error('Missing --out <directory>. Choose a folder OUTSIDE this repository.');
  process.exit(1);
}
const outDir = path.resolve(outArg);
if (outDir.startsWith(ROOT + path.sep)) {
  console.error('Refusing to write the snapshot inside the repository. Use a folder outside it.');
  process.exit(1);
}
if (emulators) {
  process.env.FIRESTORE_EMULATOR_HOST = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
  process.env.FIREBASE_AUTH_EMULATOR_HOST = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
}

const { applicationDefault, cert, initializeApp } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');

const appOptions = { projectId };
if (serviceAccount) appOptions.credential = cert(JSON.parse(readFileSync(path.resolve(serviceAccount), 'utf8')));
else if (!emulators) appOptions.credential = applicationDefault();
const app = initializeApp(appOptions);
const db = getFirestore(app);

async function exportCollection(ref, relative) {
  const snap = await ref.get();
  const dir = path.join(outDir, relative);
  await fs.mkdir(dir, { recursive: true });
  const docs = [];
  for (const doc of snap.docs) {
    docs.push({ id: doc.id, data: encodeValue(doc.data()) });
    const subs = await doc.ref.listCollections();
    for (const sub of subs) await exportCollection(sub, path.join(relative, doc.id, sub.id));
  }
  await fs.writeFile(path.join(dir, '_documents.json'), JSON.stringify(docs));
  return docs.length;
}

const collections = await db.listCollections();
const manifest = { projectId, target: emulators ? 'emulators' : 'remote', exportedAt: new Date().toISOString(), collections: {} };
let total = 0;
for (const collection of collections) {
  const count = await exportCollection(collection, collection.id);
  manifest.collections[collection.id] = count;
  total += count;
  console.log(`  ${collection.id}: ${count} document(s)`);
}
await fs.writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`\nSnapshot written to ${outDir} (${total} top-level documents).`);
console.log(existsSync(path.join(outDir, 'manifest.json')) ? 'Manifest verified.' : 'Manifest missing!');
process.exit(0);
