#!/usr/bin/env node
/**
 * Cloudflare R2 connectivity & security check.
 *
 * Usage:
 *   npm run functions:build
 *   set R2_* environment variables (or FILE_STORAGE=r2 plus R2_* in functions/.env.local)
 *   node scripts/r2-check.mjs
 *
 * It uploads a temporary object, verifies metadata and contents, checks that
 * the same object is NOT accessible without a signature, creates a presigned
 * download URL and finally deletes the object and confirms it is gone.
 * It never touches existing application documents.
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

let r2;
try {
  r2 = require(path.join(ROOT, 'functions/lib/r2Storage.js'));
} catch {
  console.error('functions/lib/r2Storage.js not found. Run `npm run functions:build` first.');
  process.exit(1);
}

if (!r2.isR2Configured()) {
  console.error(
    'R2 is not configured. Set R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET_NAME and R2_ACCOUNT_ID (or R2_ENDPOINT).',
  );
  process.exit(1);
}

const key = r2.buildR2ObjectKey('diagnostics/connectivity', 'r2-check.txt');
const payload = Buffer.from(`BMP R2 connectivity check ${new Date().toISOString()}\n`);

try {
  const put = await r2.r2PutObject(key, payload, {
    contentType: 'text/plain',
    metadata: { purpose: 'bmp-connectivity-check' },
  });
  console.log(`uploaded ${payload.length} bytes → ${put.key}`);

  const head = await r2.r2HeadObject(key);
  assert.ok(head, 'object metadata should exist after upload');
  assert.equal(head.contentLength, payload.length);
  assert.equal(head.contentType, 'text/plain');
  console.log('metadata verified (size + content type)');

  const back = await r2.r2GetObject(key);
  assert.ok(back.equals(payload), 'downloaded bytes must match the uploaded bytes');
  console.log('content verified');

  const signed = await r2.r2PresignDownload(key, 60);
  assert.match(signed, /X-Amz-Signature/);
  console.log('presigned download URL generated');

  const unsigned = new URL(signed);
  unsigned.search = '';
  const response = await fetch(unsigned, { method: 'GET' });
  assert.ok(!response.ok, `object must not be publicly readable (got HTTP ${response.status})`);
  console.log(`unsigned access rejected (HTTP ${response.status})`);

  await r2.r2DeleteObject(key);
  assert.equal(await r2.r2HeadObject(key), null, 'object should be gone after delete');
  console.log('temporary object deleted');

  console.log('\nR2 CHECK PASSED');
} catch (error) {
  console.error(`\nR2 CHECK FAILED: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
  // Best-effort cleanup of the temporary object.
  await r2.r2DeleteObject(key).catch(() => undefined);
}
