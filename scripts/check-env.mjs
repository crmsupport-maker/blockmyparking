#!/usr/bin/env node
/**
 * BMP environment validation. Prints only variable NAMES and status - never
 * values. Exit code 1 with --strict when a required variable is missing.
 *
 * Usage:
 *   node scripts/check-env.mjs                    # local development
 *   node scripts/check-env.mjs --mode=production  # deployed configuration
 *   node scripts/check-env.mjs --mode=production --strict
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const strict = args.includes('--strict');
const mode = (args.find((arg) => arg.startsWith('--mode='))?.split('=')[1] ?? 'local').toLowerCase();

function loadEnvFile(relative) {
  const file = path.join(ROOT, relative);
  const out = {};
  if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    out[match[1]] = match[2].replace(/^['"]|['"]$/g, '');
  }
  return out;
}

const env = {
  ...loadEnvFile('.env.local'),
  ...loadEnvFile('functions/.env.local'),
  ...process.env,
};

const has = (key) => typeof env[key] === 'string' && env[key].trim() !== '';
const groups = {
  'Frontend (Vite)': [
    'VITE_FIREBASE_API_KEY',
    'VITE_FIREBASE_AUTH_DOMAIN',
    'VITE_FIREBASE_PROJECT_ID',
    'VITE_FIREBASE_STORAGE_BUCKET',
    'VITE_FIREBASE_MESSAGING_SENDER_ID',
    'VITE_FIREBASE_APP_ID',
    'VITE_FUNCTIONS_REGION',
  ],
  'Backend / deployment': mode === 'local'
    ? []
    : ['FIREBASE_SERVICE_ACCOUNT', 'FILE_STORAGE', 'APP_BASE_URL', 'CRON_SECRET', 'ALLOWED_ORIGINS'],
};

const problems = [];
const warnings = [];

console.log(`BMP environment check · mode: ${mode}${strict ? ' (strict)' : ''}`);

for (const [group, keys] of Object.entries(groups)) {
  if (keys.length === 0) continue;
  const missing = keys.filter((key) => !has(key));
  if (missing.length === 0) console.log(`  OK  ${group}: ${keys.length}/${keys.length} configured`);
  else {
    console.log(`  MISSING  ${group}: ${missing.join(', ')}`);
    problems.push(`${group}: ${missing.join(', ')}`);
  }
}

// Conditional groups.
const smtpKeys = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL'];
const smtpTouched = smtpKeys.some((key) => has(key));
if (smtpTouched) {
  const missing = smtpKeys.filter((key) => !has(key));
  if (missing.length) warnings.push(`SMTP is partially configured; missing ${missing.join(', ')}`);
  else console.log('  OK  SMTP: configured');
}

if (has('GEMINI_API_KEY') && !has('GEMINI_MODEL')) {
  warnings.push('GEMINI_API_KEY is set but GEMINI_MODEL is missing (AI calls will fail).');
}

if ((env.FILE_STORAGE ?? '').toLowerCase() === 'r2') {
  const missing = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET_NAME'].filter((key) => !has(key));
  if (missing.length) problems.push(`R2 storage selected but missing: ${missing.join(', ')}`);
  else console.log('  OK  Cloudflare R2: configured');
}

if (mode !== 'local' && String(env.VITE_USE_EMULATORS ?? '').toLowerCase() === 'true') {
  warnings.push('VITE_USE_EMULATORS=true in a production check - the frontend would target local emulators.');
}

const leaked = Object.keys(env).filter(
  (key) => key.startsWith('VITE_') && /(SECRET|SERVICE_ACCOUNT|SMTP_PASS|API_KEY_ID|ACCESS_KEY)/i.test(key) && !key.includes('FIREBASE_API_KEY'),
);
if (leaked.length) problems.push(`Server-only values must not use a VITE_ prefix: ${leaked.join(', ')}`);

for (const warning of warnings) console.log(`  WARN  ${warning}`);
console.log('Values are never printed by this check.');

if (problems.length > 0) {
  console.log(`\n${problems.length} configuration problem(s) found${strict ? '' : ' (non-strict: not failing)'}.`);
  if (strict) process.exit(1);
} else {
  console.log('\nEnvironment looks consistent.');
}
