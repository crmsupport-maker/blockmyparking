// Accessibility & responsive regression audit (axe-core + Playwright).
// Prerequisites: emulators running, `npm run seed`, and the Vite dev server.
// Usage: npm run test:a11y
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire('D:/projects/blockmyparking/package.json');
const { chromium } = require('playwright-core');
const AXE = require.resolve('axe-core/axe.min.js');
const BASE = process.env.BMP_BASE_URL || 'http://127.0.0.1:5173';
const shots = path.join(os.tmpdir(), 'bmp-write-artifacts', 'ui-audit');

const browser = await chromium.launch({ executablePath: process.env.BMP_CHROME_PATH || (process.platform === 'win32' ? 'C:/Program Files/Google/Chrome/Application/chrome.exe' : '/usr/bin/google-chrome'), headless: true });

async function login(page, email) {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.locator('#login-email').fill(email);
  await page.locator('#login-password').fill('BmpDemo#2026');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'), { timeout: 30000 });
}

async function audit(page, label, route, screenshot = false) {
  await page.goto(`${BASE}${route}`, { waitUntil: 'domcontentloaded' });
  await page.locator('h1').first().waitFor({ timeout: 25000 });
  await page.waitForTimeout(700);
  await page.addScriptTag({ path: AXE });
  const result = await page.evaluate(async () => {
    const axe = window.axe;
    const run = await axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] },
    });
    return {
      violations: run.violations.map((v) => ({
        id: v.id,
        impact: v.impact,
        nodes: v.nodes.length,
        target: (v.nodes[0]?.target ?? []).join(' '),
        summary: String(v.nodes[0]?.failureSummary ?? '').replace(/\s+/g, ' ').slice(0, 140),
      })),
      overflow: document.documentElement.scrollWidth - window.innerWidth,
    };
  });
  const compact = result.violations.map((v) => `${v.id}(${v.impact},${v.nodes})`).join(' ');
  console.log(`${label.padEnd(26)} overflow=${String(result.overflow).padStart(3)} violations=${result.violations.length} ${compact}`);
  for (const violation of result.violations.slice(0, 4)) {
    console.log(`   - ${violation.id}: ${violation.target} :: ${violation.summary}`);
  }
  if (screenshot) {
    await page.screenshot({ path: path.join(shots, `${label}.png`), fullPage: false });
  }
  return result;
}

const totals = { violations: 0, pages: 0, overflow: 0 };

async function runRole(email, pages, viewport, prefix) {
  const context = await browser.newContext({ viewport });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page, email);
  for (const [route, label] of pages) {
    const result = await audit(page, `${prefix}-${label}`, route, prefix === 'desktop');
    totals.violations += result.violations.length;
    totals.pages += 1;
    if (result.overflow > 0) totals.overflow += 1;
  }
  if (errors.length) console.log(`${prefix} browser errors: ${errors.join(' | ')}`);
  await context.close();
}

const desktop = { width: 1440, height: 950 };
const mobile = { width: 375, height: 800 };

await runRole('admin@blockmyparking.test', [
  ['/admin', 'admin-dashboard'],
  ['/admin/bookings', 'admin-bookings'],
  ['/admin/inventory', 'admin-inventory'],
  ['/admin/customers', 'admin-customers'],
  ['/admin/projects', 'admin-projects'],
  ['/admin/reports', 'admin-reports'],
  ['/admin/settings', 'admin-settings'],
], desktop, 'desktop');

await runRole('developer@blockmyparking.test', [
  ['/developer', 'developer-overview'],
  ['/developer/health', 'developer-health'],
  ['/developer/permissions', 'developer-permissions'],
  ['/developer/users', 'developer-users'],
], desktop, 'desktop');

await runRole('resident@blockmyparking.test', [
  ['/portal', 'portal-overview'],
  ['/portal/find', 'portal-find'],
  ['/portal/bookings', 'portal-bookings'],
  ['/portal/documents', 'portal-documents'],
  ['/portal/notifications', 'portal-notifications'],
  ['/portal/profile', 'portal-profile'],
], desktop, 'desktop');

await runRole('editor@blockmyparking.test', [
  ['/editor', 'editor-overview'],
  ['/editor/bookings', 'editor-bookings'],
  ['/editor/customers', 'editor-customers'],
], desktop, 'desktop');

await runRole('admin@blockmyparking.test', [
  ['/admin', 'm-admin-dashboard'],
  ['/admin/bookings', 'm-admin-bookings'],
  ['/admin/inventory', 'm-admin-inventory'],
], mobile, 'mobile');

await runRole('resident@blockmyparking.test', [
  ['/portal', 'm-portal-overview'],
  ['/portal/find', 'm-portal-find'],
], mobile, 'mobile');

console.log(`\nTOTAL pages=${totals.pages} violations=${totals.violations} overflowPages=${totals.overflow}`);
await browser.close();
if (totals.violations > 0 || totals.overflow > 0) process.exitCode = 1;
