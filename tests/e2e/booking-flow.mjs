#!/usr/bin/env node
/**
 * BMP — Block My Parking · end-to-end booking flow (real browser)
 * ─────────────────────────────────────────────────────────────────────────────
 * Drives the real React app in Chrome against the Firebase Emulator Suite:
 *
 *   A. Register a new resident → hold an available bay → accept terms → submit
 *   B. Editor picks up the request (review only — cannot approve) + route guard
 *   C. Admin approves & allots → PDF allotment letter is generated
 *   D. Resident sees the allocation, downloads the private PDF letter and the
 *      documents vault + notification feed reflect it
 *   E. Second resident submits a request → Admin rejects it → bay returns to
 *      the board as Available and the resident sees the rejection reason
 *
 * Prerequisites (local):
 *   1. `npm run emulators` (auth :9099, firestore :8080, storage :9199, functions :5001)
 *   2. `npm run seed`             (seeds demo roles + parking inventory)
 *   3. `npm run dev`              (Vite on http://127.0.0.1:5173)
 *   4. `npm run test:e2e`
 *
 * Environment overrides:
 *   BMP_BASE_URL   app URL                        (default http://127.0.0.1:5173)
 *   BMP_CHROME_PATH path to Chrome/Chromium       (auto-detected if omitted)
 *   BMP_HEADED=1   show the browser window        (default headless)
 *   BMP_E2E_ARTIFACTS directory for failure shots (default OS temp dir)
 *
 * Each run registers fresh residents (unique emails/codes) and consumes one
 * available bay per approved flow. Re-run `npm run seed` to reset demo data.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');

const BASE_URL = (process.env.BMP_BASE_URL || 'http://127.0.0.1:5173').replace(/\/+$/, '');
const HEADLESS = process.env.BMP_HEADED !== '1';
const ARTIFACT_DIR = process.env.BMP_E2E_ARTIFACTS || path.join(os.tmpdir(), 'bmp-e2e-artifacts');
const DEMO_PASSWORD = 'BmpDemo#2026';
const DEMO_EMAILS = {
  developer: 'developer@blockmyparking.test',
  admin: 'admin@blockmyparking.test',
  editor: 'editor@blockmyparking.test',
};

const PROJECT_ID = 'project-palm';
const BLOCK_ID = 'block-palm-ta';

function chromeExecutable() {
  if (process.env.BMP_CHROME_PATH) return process.env.BMP_CHROME_PATH;
  const candidates =
    process.platform === 'win32'
      ? [
          'C:/Program Files/Google/Chrome/Application/chrome.exe',
          'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
          'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
        ]
      : process.platform === 'darwin'
        ? ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
        : ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((candidate) => {
    try {
      // eslint-disable-next-line no-sync
      return require('node:fs').existsSync(candidate);
    } catch {
      return false;
    }
  });
}

const startedAt = Date.now();
const stamp = Date.now().toString(36).toUpperCase();
const runSuffix = stamp.slice(-8);
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pages = [];
const consoleErrors = [];

function log(message) {
  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1).padStart(5, ' ');
  console.log(`[e2e ${elapsed}s] ${message}`);
}

function step(title) {
  log(`▶ ${title}`);
}

function pass(title) {
  log(`✓ ${title}`);
}

async function waitForHttp(url, timeoutMs = 20000) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return res;
      lastError = new Error(`HTTP ${res.status}`);
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw new Error(`Cannot reach ${url} — ${lastError?.message ?? 'no response'}`);
}

/** Waits until the Functions emulator answers a real callable request. */
async function waitForCallable(projectId, timeoutMs = 20000) {
  const url = `http://127.0.0.1:5001/${projectId}/asia-south1/getPublicCatalog`;
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: {} }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json && typeof json.result === 'object') return;
        lastError = new Error('callable returned an unexpected body');
      } else {
        lastError = new Error(`HTTP ${res.status}`);
      }
    } catch (error) {
      lastError = error;
    }
    await sleep(500);
  }
  throw new Error(`Functions emulator callable not ready (${url}) — ${lastError?.message ?? 'no response'}`);
}

/** Creates a browser context + page wired to collect console/page errors. */
async function newPage(browser, label, options = {}) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    acceptDownloads: true,
    ...options,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(25000);
  page.on('pageerror', (error) => consoleErrors.push(`[${label}] pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const text = message.text();
    // Browser-emitted noise that does not indicate an app error.
    if (/Failed to load resource: the server responded with a status of 401\b/.test(text)) return;
    consoleErrors.push(`[${label}] console.error: ${text}`);
  });
  pages.push({ label, page });
  return page;
}

async function goto(page, pathname) {
  await page.goto(`${BASE_URL}${pathname}`, { waitUntil: 'domcontentloaded' });
}

async function bodyText(page) {
  return (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
}

async function loginWithDemo(page, email) {
  await goto(page, '/login');
  const demoButton = page.locator('button', { hasText: email }).first();
  await demoButton.waitFor();
  await demoButton.click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 25000 });
}

async function loginWithPassword(page, email, password) {
  await goto(page, '/login');
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 25000 });
}

async function registerResident(page, { fullName, mobile, customerCode, flatNumber, email, password }) {
  await goto(page, '/register');
  await page.locator('#reg-name').waitFor();
  await page.waitForFunction(
    (projectId) => Boolean(document.querySelector(`#reg-project option[value="${projectId}"]`)),
    PROJECT_ID,
    { timeout: 20000 },
  );
  await page.fill('#reg-name', fullName);
  await page.fill('#reg-mobile', mobile);
  await page.fill('#reg-code', customerCode);
  await page.selectOption('#reg-project', PROJECT_ID);
  await page.waitForFunction(
    (blockId) => Boolean(document.querySelector(`#reg-block option[value="${blockId}"]`)),
    BLOCK_ID,
    { timeout: 10000 },
  );
  await page.selectOption('#reg-block', BLOCK_ID);
  await page.fill('#reg-flat', flatNumber);
  await page.fill('#reg-email', email);
  await page.fill('#reg-password', password);
  await page.fill('#reg-confirm', password);
  await page.getByRole('button', { name: 'Create my resident profile' }).click();
  await page.waitForURL('**/portal', { timeout: 30000 });
  await page.locator('h1', { hasText: /Namaste,/ }).waitFor({ timeout: 25000 });
}

/**
 * Holds the first available bay shown on the live board and submits a booking
 * request. Returns the request reference, parking number and URL booking id.
 */
async function holdAndSubmit(page, note) {
  await goto(page, '/portal/find');
  const availableTile = page.locator('button[role="listitem"][aria-label*="· Available ·"]').first();
  await availableTile.waitFor({ timeout: 25000 });
  const label = await availableTile.getAttribute('aria-label');
  assert.ok(label, 'available bay tile should expose an aria-label');
  const parkingNumber = label.split(' · ')[0].trim();
  log(`  holding bay ${parkingNumber}`);

  await availableTile.click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  await dialog.getByText(`Hold parking ${parkingNumber}`).waitFor();

  await dialog.getByRole('button', { name: 'Hold this bay for me' }).click();
  const submitButton = dialog.getByRole('button', { name: 'Submit booking request' });
  await submitButton.waitFor({ timeout: 20000 });
  await dialog.getByText('Your hold is active').waitFor();

  await dialog.locator('#booking-note').fill(note);
  await dialog.getByRole('checkbox').click();
  assert.equal(await dialog.getByRole('checkbox').getAttribute('data-state'), 'checked', 'terms checkbox should be checked');
  await submitButton.click();

  await page.waitForURL('**/portal/bookings/**', { timeout: 30000 });
  const bookingId = new URL(page.url()).pathname.split('/').pop() ?? '';
  assert.ok(bookingId, 'booking detail URL should contain the booking id');

  await page.getByText(`Parking ${parkingNumber}`, { exact: true }).waitFor({ timeout: 20000 });
  const text = await bodyText(page);
  const refMatch = text.match(/\bBMP-\d{4}-\d{6}\b/);
  assert.ok(refMatch, 'booking detail should show a BMP-YYYY-NNNNNN reference');
  return { bookingRef: refMatch[0], bookingId, parkingNumber };
}

/** Opens a booking from the staff queue via search and returns the open dialog. */
async function openBookingFromQueue(page, bookingRef) {
  await page.locator('h1', { hasText: 'Booking requests' }).waitFor({ timeout: 20000 });
  const search = page.getByLabel('Search booking requests');
  await search.waitFor();
  await search.fill(bookingRef);
  const row = page.locator('tbody tr', { hasText: bookingRef });
  await row.waitFor({ timeout: 15000 });
  await row.getByRole('button', { name: 'Review', exact: true }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.waitFor();
  await dialog.getByText(bookingRef).first().waitFor();
  return dialog;
}

/** Clicks a trigger that downloads a blob and validates the resulting PDF. */
async function expectPdfDownload(page, trigger) {
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 30000 }), trigger()]);
  const fileName = download.suggestedFilename();
  const failure = await download.failure();
  assert.equal(failure, null, `download should not fail (${failure})`);
  const filePath = await download.path();
  const buffer = await fs.readFile(filePath);
  assert.ok(fileName.toLowerCase().endsWith('.pdf'), `expected a .pdf download, got "${fileName}"`);
  assert.equal(buffer.subarray(0, 5).toString('latin1'), '%PDF-', 'downloaded file should have a PDF header');
  assert.ok(buffer.length > 2000, `downloaded PDF looks too small (${buffer.length} bytes)`);
  return { fileName, bytes: buffer.length };
}

// ── Main flow ────────────────────────────────────────────────────────────────

let browser;
let failure;

try {
  await fs.mkdir(ARTIFACT_DIR, { recursive: true });
  step('Checking that the app and emulators are reachable');
  await waitForHttp(`${BASE_URL}/login`, 15000);
  await waitForHttp('http://127.0.0.1:9099/', 8000).catch(() => {
    throw new Error('Auth emulator (:9099) is not reachable. Start it with `npm run emulators`.');
  });
  await waitForCallable('blockmyparking-3b98a', 8000).catch((error) => {
    throw new Error(`Functions emulator (:5001) is not ready (${error.message}). Start it with \`npm run emulators\`.`);
  });
  pass(`App + emulators reachable at ${BASE_URL}`);

  const launchOptions = { headless: HEADLESS };
  const executablePath = chromeExecutable();
  if (executablePath) launchOptions.executablePath = executablePath;
  browser = await chromium.launch(launchOptions);
  log(`  browser: ${executablePath ?? 'Playwright bundled Chromium (channel default)'}`);
  if (!process.env.BMP_DISABLE_WEBSERVER) log(`  base URL: ${BASE_URL}`);

  // ── A. New resident registers, holds a bay and submits a request ──────────
  step('Resident A registers a brand-new customer account');
  const residentEmail = `e2e.${runSuffix.toLowerCase()}.approve@blockmyparking.test`;
  const residentPassword = 'E2eFlow#2026';
  const residentName = `E2E Approve ${runSuffix}`;
  const residentCode = `E2E-A-${runSuffix}`;
  const residentPage = await newPage(browser, 'resident');

  await goto(residentPage, '/');
  await residentPage.locator('h1').first().waitFor();
  const landingTitle = await residentPage.title();
  assert.match(landingTitle, /BMP/, 'landing page title should mention BMP');
  const landingText = await bodyText(residentPage);
  assert.match(landingText, /Your Parking\.\s*Your Choice\.\s*Simplified\./i, 'landing hero headline should render');
  pass('Landing page renders');

  await registerResident(residentPage, {
    fullName: residentName,
    mobile: '+91 98765 43001',
    customerCode: residentCode,
    flatNumber: `E-${runSuffix.slice(-3)}`,
    email: residentEmail,
    password: residentPassword,
  });
  assert.equal(new URL(residentPage.url()).pathname, '/portal');
  assert.match(await bodyText(residentPage), new RegExp(`Namaste, ${residentName.split(' ')[0]}`), 'portal greeting should address the new resident');
  pass(`Registered self-service viewer account (${residentEmail}) and landed on resident portal`);

  step('Resident holds an available bay, accepts terms and submits a request');
  const first = await holdAndSubmit(residentPage, 'E2E automated request — approval flow');
  let detailText = await bodyText(residentPage);
  assert.ok(detailText.includes(first.bookingRef), 'detail page should show booking reference');
  assert.match(detailText, /\bSubmitted\b/, 'booking should start in Submitted status');
  await residentPage.getByRole('button', { name: 'Cancel request' }).waitFor();
  pass(`Submitted ${first.bookingRef} for bay ${first.parkingNumber} (status: Submitted)`);

  // Residents must not reach privileged workspaces.
  await goto(residentPage, '/admin');
  await residentPage.waitForURL('**/portal', { timeout: 15000 });
  await goto(residentPage, '/editor');
  await residentPage.waitForURL('**/portal', { timeout: 15000 });
  pass('Resident route guards redirect /admin and /editor back to /portal');

  // Bookmark the resident session for the final download checks.
  await goto(residentPage, '/portal/bookings');
  await residentPage.locator('h1', { hasText: 'My booking requests' }).waitFor();

  // ── B. Editor can pick up the request but cannot approve ──────────────────
  step('Editor signs in and picks up the request for review');
  const editorPage = await newPage(browser, 'editor');
  await loginWithDemo(editorPage, DEMO_EMAILS.editor);
  await editorPage.waitForURL('**/editor', { timeout: 20000 });
  await goto(editorPage, '/editor/bookings');
  const editorDialog = await openBookingFromQueue(editorPage, first.bookingRef);
  assert.equal(await editorDialog.getByRole('button', { name: 'Approve & allot' }).count(), 0, 'editor must not see the Approve action');
  assert.equal(await editorDialog.getByRole('button', { name: 'Reject', exact: true }).count(), 0, 'editor must not see the Reject action');
  assert.equal(await editorDialog.getByRole('button', { name: 'Revoke allocation' }).count(), 0, 'editor must not see the Revoke action');
  await editorDialog.getByRole('button', { name: 'Start review' }).click();
  await editorDialog.getByText('Under review', { exact: true }).waitFor({ timeout: 20000 });
  assert.equal(await editorDialog.getByRole('button', { name: 'Start review' }).count(), 0, 'review can only be picked up once');
  await editorDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await editorDialog.waitFor({ state: 'detached' });
  pass('Editor moved the request to Under review with no decision buttons');

  await goto(editorPage, '/admin/bookings');
  await editorPage.waitForURL('**/editor', { timeout: 15000 });
  await goto(editorPage, '/developer/users');
  await editorPage.waitForURL('**/editor', { timeout: 15000 });
  pass('Editor route guards block /admin and /developer');

  // ── C. Admin approves the request and generates the allotment letter ──────
  step('Admin signs in, approves the request and generates the PDF letter');
  const adminPage = await newPage(browser, 'admin');
  await loginWithDemo(adminPage, DEMO_EMAILS.admin);
  await adminPage.waitForURL('**/admin', { timeout: 20000 });
  await goto(adminPage, '/admin/bookings');
  const adminDialog = await openBookingFromQueue(adminPage, first.bookingRef);
  await adminDialog.getByText('Under review', { exact: true }).waitFor();
  await adminDialog.getByRole('button', { name: 'Approve & allot' }).click();
  const approveConfirm = adminDialog.getByRole('button', { name: 'Approve & generate letter' });
  await approveConfirm.waitFor();
  await approveConfirm.click();
  await adminDialog.getByRole('button', { name: 'Download latest letter' }).waitFor({ timeout: 60000 });
  await adminDialog.getByText('Allocated', { exact: true }).first().waitFor({ timeout: 20000 });
  const adminSuccess = await bodyText(adminPage);
  assert.match(adminSuccess, /BMP\/AL\//, 'generated allotment letter reference should be visible to the admin');
  pass('Admin approval allocated the bay and generated the numbered PDF letter');

  const adminDownload = await expectPdfDownload(adminPage, () =>
    adminDialog.getByRole('button', { name: 'Download latest letter' }).click(),
  );
  log(`  admin downloaded ${adminDownload.fileName} (${adminDownload.bytes} bytes, PDF header verified)`);
  await adminDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await adminDialog.waitFor({ state: 'detached' });

  await goto(adminPage, '/developer');
  await adminPage.waitForURL('**/admin', { timeout: 15000 });
  pass('Admin route guard blocks /developer');

  // ── D. Resident sees the allocation and downloads the private PDF ─────────
  step('Resident verifies allocation, downloads the allotment letter and checks notifications');
  await goto(residentPage, '/portal/bookings');
  await residentPage.locator('h1', { hasText: 'My booking requests' }).waitFor();
  const myRow = residentPage.locator('a', { hasText: first.bookingRef }).first();
  await myRow.waitFor({ timeout: 20000 });
  await myRow.click();
  await residentPage.waitForURL(`**/portal/bookings/${first.bookingId}`, { timeout: 15000 });
  await residentPage.getByRole('button', { name: 'Download allotment letter' }).waitFor({ timeout: 25000 });
  detailText = await bodyText(residentPage);
  assert.ok(detailText.includes(first.bookingRef), 'detail should still show booking ref');
  assert.ok(detailText.includes(first.parkingNumber), 'detail should show the allotted bay number');
  assert.match(detailText, /Allocated/, 'resident should see the Allocated status');

  const residentDownload = await expectPdfDownload(residentPage, () =>
    residentPage.getByRole('button', { name: 'Download allotment letter' }).click(),
  );
  assert.ok(residentDownload.bytes > 2000, 'resident PDF should not be empty');
  pass(`Resident downloaded the private PDF (${residentDownload.fileName}, ${residentDownload.bytes} bytes)`);

  await goto(residentPage, '/portal/documents');
  await residentPage.locator('h1', { hasText: 'My documents' }).waitFor();
  const docCard = residentPage.locator('article', { hasText: 'Allotment letter' }).first();
  await docCard.waitFor({ timeout: 20000 });
  assert.match(await docCard.innerText(), /BMP\/AL\//, 'documents vault should list the generated letter reference');
  await docCard.getByRole('button', { name: /Download/i }).first().waitFor();
  pass('Documents vault lists the active allotment letter');

  await goto(residentPage, '/portal/notifications');
  await residentPage.locator('h1', { hasText: 'Notifications' }).waitFor();
  await residentPage.getByText('Booking approved — parking allotted').first().waitFor({ timeout: 20000 });
  pass('Notification feed shows the approval update');

  // ── E. Second resident submits and Admin rejects → bay released ───────────
  step('Second resident registers, holds another bay and submits a request');
  const rejectEmail = `e2e.${runSuffix.toLowerCase()}.reject@blockmyparking.test`;
  const rejectName = `E2E Reject ${runSuffix}`;
  const rejectPage = await newPage(browser, 'resident-reject');
  await registerResident(rejectPage, {
    fullName: rejectName,
    mobile: '+91 98765 43002',
    customerCode: `E2E-R-${runSuffix}`,
    flatNumber: `R-${runSuffix.slice(-3)}`,
    email: rejectEmail,
    password: residentPassword,
  });
  const second = await holdAndSubmit(rejectPage, 'E2E automated request — rejection flow');
  assert.notEqual(second.parkingNumber, first.parkingNumber, 'second request should hold a different bay');
  pass(`Submitted ${second.bookingRef} for bay ${second.parkingNumber}`);

  step('Admin rejects the second request with a reason');
  await goto(adminPage, '/admin/bookings');
  const rejectDialog = await openBookingFromQueue(adminPage, second.bookingRef);
  await rejectDialog.getByRole('button', { name: 'Reject', exact: true }).click();
  await rejectDialog.locator('#action-text').fill('E2E: bay reserved for society maintenance');
  await rejectDialog.getByRole('button', { name: 'Reject request' }).click();
  await rejectDialog.getByText('Rejected', { exact: true }).first().waitFor({ timeout: 25000 });
  await rejectDialog.getByText('E2E: bay reserved for society maintenance').first().waitFor({ timeout: 15000 });
  await rejectDialog.getByRole('button', { name: 'Close', exact: true }).click();
  await rejectDialog.waitFor({ state: 'detached' });
  pass('Admin rejection recorded with reason');

  step('Second resident sees the rejection and the bay returns to the board');
  await goto(rejectPage, '/portal/bookings');
  await rejectPage.locator('h1', { hasText: 'My booking requests' }).waitFor();
  const rejectedRow = rejectPage.locator('a', { hasText: second.bookingRef }).first();
  await rejectedRow.waitFor({ timeout: 20000 });
  assert.match(await rejectedRow.innerText(), /Rejected/, 'resident request list should show Rejected');
  await rejectedRow.click();
  await rejectPage.waitForURL(`**/portal/bookings/${second.bookingId}`, { timeout: 15000 });
  await rejectPage.getByText('E2E: bay reserved for society maintenance').first().waitFor({ timeout: 20000 });
  assert.equal(await rejectPage.getByRole('button', { name: 'Cancel request' }).count(), 0, 'closed requests cannot be cancelled');
  pass('Resident sees the rejection reason; cancel action is gone');

  await goto(rejectPage, '/portal/find');
  await rejectPage.locator('button[role="listitem"]').first().waitFor({ timeout: 25000 });
  const releasedTile = rejectPage.locator(`button[role="listitem"][aria-label^="${second.parkingNumber} · "]`);
  await releasedTile.waitFor({ timeout: 20000 });
  const releasedLabel = await releasedTile.getAttribute('aria-label');
  assert.match(releasedLabel ?? '', /· Available ·/, `bay ${second.parkingNumber} should be available again after rejection`);
  pass(`Bay ${second.parkingNumber} was automatically released back to Available`);

  step('Admin audit log captures the workflow');
  await goto(adminPage, '/admin/audit-logs');
  await adminPage.locator('h1').first().waitFor();
  const auditText = await bodyText(adminPage);
  assert.match(auditText, /audit/i, 'audit log workspace should render');
  pass('Audit log workspace renders for Admin');

  // ── Wrap up ────────────────────────────────────────────────────────────────
  if (consoleErrors.length > 0) {
    throw new Error(`Browser console reported errors:\n${consoleErrors.join('\n')}`);
  }
  pass('No browser console errors during the entire flow');

  const totalSeconds = ((Date.now() - startedAt) / 1000).toFixed(1);
  console.log(`\n[e2e] ALL PASSED in ${totalSeconds}s`);
  console.log(`[e2e] approved: ${first.bookingRef} · bay ${first.parkingNumber} · resident ${residentEmail}`);
  console.log(`[e2e] rejected: ${second.bookingRef} · bay ${second.parkingNumber} · resident ${rejectEmail}`);
  if (consoleErrors.length > 0) {
    console.log(`[e2e] console errors:\n${consoleErrors.join('\n')}`);
  }
} catch (error) {
  failure = error;
  console.error(`\n[e2e] FAILED: ${error?.stack ?? error}`);
  if (consoleErrors.length > 0) {
    console.error(`\n[e2e] Console errors captured before failure:\n${consoleErrors.join('\n')}`);
  }
  for (const { label, page } of pages) {
    try {
      if (page.isClosed()) continue;
      const file = path.join(ARTIFACT_DIR, `failure-${label}.png`);
      await page.screenshot({ path: file, fullPage: false });
      console.error(`[e2e] Screenshot: ${file} (url: ${page.url()})`);
    } catch {
      // ignore screenshot errors during teardown
    }
  }
} finally {
  await browser?.close().catch(() => undefined);
}

process.exit(failure ? 1 : 0);
