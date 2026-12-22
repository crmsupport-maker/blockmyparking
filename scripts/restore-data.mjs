#!/usr/bin/env node
/**
 * Restores an application-level snapshot into a SCRATCH Firestore database.
 *
 * Usage:
 *   node scripts/restore-data.mjs --input <dir> --project <scratch-id> --service-account <key.json> [--apply]
 *
 * Safety:
 *  - Dry run unless --apply is given.
 *  - Refuses the production project outright.
 *  - Never touches the BMP production database.
 */
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { decodeValue } from './lib/firestoreCodec.mjs';

const PRODUCTION_PROJECT = 'blockmyparking-3b98a';
const argv = process.argv.slice(2);
const flag = (name) => {
  const index = argv.indexOf(name);
  return index >= 0 ? argv[index + 1] : null;
};
const inputDir = flag('--input');
const projectId = flag('--project');
const serviceAccount = flag('--service-account');
const apply = argv.includes('--apply');

if (!inputDir || !projectId || !serviceAccount) {
  console.error('Usage: node scripts/restore-data.mjs --input <dir> --project <scratch-id> --service-account <key.json> [--apply]');
  process.exit(1);
}
if (projectId === PRODUCTION_PROJECT) {
  console.error('Refusing to restore into the BMP production project. Use a scratch project and verify there.');
  process.exit(1);
}

const { cert, initializeApp } = await import('firebase-admin/app');
const { getFirestore } = await import('firebase-admin/firestore');
const app = initializeApp({ projectId, credential: cert(JSON.parse(readFileSync(path.resolve(serviceAccount), 'utf8'))) });
const db = getFirestore(app);

async function collectFiles(dir, relative = '') {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const nextRelative = path.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...(await collectFiles(path.join(dir, entry.name), nextRelative)));
    else if (entry.name === '_documents.json') files.push({ file: path.join(dir, entry.name), collectionPath: relative.split(path.sep).join('/') });
  }
  return files;
}

const files = await collectFiles(inputDir);
if (files.length === 0) {
  console.error('No _documents.json files found in the snapshot.');
  process.exit(1);
}

let written = 0;
for (const entry of files) {
  const docs = JSON.parse(await fs.readFile(entry.file, 'utf8'));
  for (let offset = 0; offset < docs.length; offset += 400) {
    const batch = db.batch();
    for (const doc of docs.slice(offset, offset + 400)) {
      batch.set(db.collection(entry.collectionPath).doc(doc.id), decodeValue(doc.data));
      written += 1;
    }
    if (apply) await batch.commit();
  }
  console.log(`  ${entry.collectionPath}: ${docs.length} document(s)${apply ? ' restored' : ' (dry run)'}`);
}
console.log(`\n${apply ? 'Restored' : 'Would restore'} ${written} document(s) into ${projectId}.`);
if (apply) console.log('Verify counts and a sample document before trusting this restore.');
