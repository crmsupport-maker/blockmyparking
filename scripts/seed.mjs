#!/usr/bin/env node
/**
 * BMP — Block My Parking · Demo seed script
 * ─────────────────────────────────────────────────────────────────────────────
 * Populates the LOCAL Firebase Emulator Suite (Auth, Firestore, Storage,
 * Functions) with a realistic, idempotent demo world:
 *
 *   • Demo accounts for Developer, Admin, Editor and Customers
 *   • Two residential projects with blocks, basements and 60 parking bays
 *   • Mixed bay states: available, reserved, unavailable, locked, pending…
 *   • Live workflow history created through the real Cloud Functions:
 *       – a request awaiting review (submitted)
 *       – a request under review (pending_review) with an Editor note
 *       – an approved + occupied allocation with a generated PDF letter
 *   • A rejected historical request for the main demo resident, contact
 *     enquiries, notifications, audit trail and system settings.
 *
 * SAFETY
 *   By default the script ONLY talks to the local emulators (127.0.0.1) and
 *   wipes their data first. Pointing it at a real Firebase project requires
 *   `ALLOW_REMOTE_SEED=1` and never wipes — it upserts the demo documents.
 *
 * Usage:
 *   npm run emulators:seed        (starts emulators, seeds, shuts down)
 *   npm run seed                  (seeds already-running emulators)
 *   ALLOW_REMOTE_SEED=1 node scripts/seed.mjs   (explicit remote upsert)
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function readDefaultProject() {
  try {
    const rc = JSON.parse(readFileSync(path.join(ROOT, '.firebaserc'), 'utf8'));
    return rc?.projects?.default || 'blockmyparking-3b98a';
  } catch {
    return 'blockmyparking-3b98a';
  }
}

const PROJECT_ID = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || readDefaultProject();
const REGION = 'asia-south1';
const DEMO_PASSWORD = 'BmpDemo#2026';

const ALLOW_REMOTE = process.env.ALLOW_REMOTE_SEED === '1';
const FIRESTORE_EMULATOR = process.env.FIRESTORE_EMULATOR_HOST || '127.0.0.1:8080';
const AUTH_EMULATOR = process.env.FIREBASE_AUTH_EMULATOR_HOST || '127.0.0.1:9099';
const STORAGE_EMULATOR = process.env.FIREBASE_STORAGE_EMULATOR_HOST || '127.0.0.1:9199';
const FUNCTIONS_EMULATOR = process.env.SEED_FUNCTIONS_HOST || '127.0.0.1:5001';

// Emulator mode (default): force local hosts. Remote mode requires ALLOW_REMOTE_SEED=1.
if (!ALLOW_REMOTE) {
  process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_EMULATOR;
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_EMULATOR;
  process.env.FIREBASE_STORAGE_EMULATOR_HOST = STORAGE_EMULATOR;
  process.env.STORAGE_EMULATOR_HOST = STORAGE_EMULATOR;
}
const EMULATOR_MODE = !ALLOW_REMOTE;

// ── Dynamic imports so emulator env vars are in place before SDK init ───────

const { initializeApp: initAdminApp } = await import('firebase-admin/app');
const { getFirestore, Timestamp } = await import('firebase-admin/firestore');
const { getAuth: getAdminAuth } = await import('firebase-admin/auth');

const adminApp = initAdminApp({
  projectId: PROJECT_ID,
  storageBucket: `${PROJECT_ID}.firebasestorage.app`,
});
const db = getFirestore(adminApp);
const adminAuth = getAdminAuth(adminApp);

// ── Small utilities ─────────────────────────────────────────────────────────

const now = new Date();
const YEAR = Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'Asia/Kolkata' }).format(now));

const daysAgo = (days) => new Date(now.getTime() - days * 86_400_000);
const hoursAgo = (hours) => new Date(now.getTime() - hours * 3_600_000);
const minutesAgo = (minutes) => new Date(now.getTime() - minutes * 60_000);
const minutesFromNow = (minutes) => new Date(now.getTime() + minutes * 60_000);

const ts = (date) => Timestamp.fromDate(date);

function rangeNumbers(prefix, start, count) {
  return Array.from({ length: count }, (_, i) => `${prefix}${start + i}`);
}

function log(...args) {
  console.log('[seed]', ...args);
}

function warn(...args) {
  console.warn('[seed] WARN', ...args);
}

// ── Static demo definitions ─────────────────────────────────────────────────

const STAFF_ACCOUNTS = [
  {
    key: 'developer',
    email: 'developer@blockmyparking.test',
    fullName: 'Aarav Mehta',
    mobile: '+91 98450 10001',
    role: 'developer',
  },
  {
    key: 'admin',
    email: 'admin@blockmyparking.test',
    fullName: 'Meera Nair',
    mobile: '+91 98450 10002',
    role: 'admin',
  },
  {
    key: 'editor',
    email: 'editor@blockmyparking.test',
    fullName: 'Rohan Iyer',
    mobile: '+91 98450 10003',
    role: 'editor',
  },
  {
    key: 'patel',
    email: 'patelhet.0507@gmail.com',
    fullName: 'Het Patel',
    mobile: '+91 98450 10010',
    role: 'developer',
  },
];

const CUSTOMER_ACCOUNTS = [
  {
    key: 'resident',
    email: 'resident@blockmyparking.test',
    fullName: 'Kavya Reddy',
    mobile: '+91 98450 10004',
    role: 'viewer',
    customerCode: 'BMPC-1001',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    flatNumber: 'A-1204',
    bhkType: '3 BHK',
  },
  {
    key: 'priya',
    email: 'priya@blockmyparking.test',
    fullName: 'Priya Sharma',
    mobile: '+91 98450 10005',
    role: 'viewer',
    customerCode: 'BMPC-1002',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    flatNumber: 'A-0807',
    bhkType: '2 BHK',
  },
  {
    key: 'arjun',
    email: 'arjun@blockmyparking.test',
    fullName: 'Arjun Nair',
    mobile: '+91 98450 10006',
    role: 'viewer',
    customerCode: 'BMPC-1003',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    flatNumber: 'A-0302',
    bhkType: '3 BHK',
  },
  {
    key: 'neha',
    email: 'neha@blockmyparking.test',
    fullName: 'Neha Kulkarni',
    mobile: '+91 98450 10007',
    role: 'viewer',
    customerCode: 'BMPC-1004',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    flatNumber: 'A-1101',
    bhkType: '2 BHK',
  },
  {
    key: 'sana',
    email: 'sana@blockmyparking.test',
    fullName: 'Sana Qureshi',
    mobile: '+91 98450 10008',
    role: 'viewer',
    customerCode: 'BMPC-1005',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    flatNumber: 'A-0903',
    bhkType: '1 BHK',
  },
  {
    key: 'vikram',
    email: 'vikram@blockmyparking.test',
    fullName: 'Vikram Deshpande',
    mobile: '+91 98450 10009',
    role: 'viewer',
    customerCode: 'BMPC-1006',
    projectId: 'project-river',
    blockId: 'block-river-wa',
    flatNumber: 'P-0704',
    bhkType: '4 BHK',
  },
];

const PROJECTS = [
  {
    id: 'project-palm',
    name: 'Palm Grove Residences',
    code: 'PALM',
    description:
      'Two residential towers set in landscaped greens with two basement parking levels, EV charging and dedicated visitor bays.',
    address: '24 Sarjapur Main Road, Bellandur',
    city: 'Bengaluru 560103',
    status: 'active',
    parkingPolicy: { bhkEntitlements: { '1 BHK': 1, '2 BHK': 1, '3 BHK': 2, '4 BHK': 2, '5 BHK': 3 } },
  },
  {
    id: 'project-river',
    name: 'Riverstone Enclave',
    code: 'RIVER',
    description:
      'Riverside mid-rise community with a covered basement, accessible bays near the lift lobby and secure two-wheeler parking.',
    address: 'Survey 118, Baner–Balewadi Link Road',
    city: 'Pune 411045',
    status: 'active',
    parkingPolicy: { bhkEntitlements: { '1 BHK': 1, '2 BHK': 1, '3 BHK': 2, '4 BHK': 3, '5 BHK': 4 } },
  },
];

const BLOCKS = [
  {
    id: 'block-palm-ta',
    projectId: 'project-palm',
    name: 'Tower A — Aster',
    code: 'TA',
    description: '24 floors · 96 homes · east podium',
    status: 'active',
  },
  {
    id: 'block-palm-tb',
    projectId: 'project-palm',
    name: 'Tower B — Banyan',
    code: 'TB',
    description: '22 floors · 88 homes · west podium',
    status: 'active',
  },
  {
    id: 'block-river-wa',
    projectId: 'project-river',
    name: 'Wing A — Cedar',
    code: 'WA',
    description: '18 floors · 72 homes · riverside face',
    status: 'active',
  },
];

const BASEMENTS = [
  {
    id: 'basement-palm-ta-b1',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    name: 'Basement 1 — North Core',
    code: 'B1',
    level: -1,
    description: 'Closest to the Tower A lift lobby. Sedans, SUVs, EV chargers and visitor bays.',
    status: 'active',
  },
  {
    id: 'basement-palm-ta-b2',
    projectId: 'project-palm',
    blockId: 'block-palm-ta',
    name: 'Basement 2 — South Core',
    code: 'B2',
    level: -2,
    description: 'Lower level with additional EV bays, compact parking and accessible spaces.',
    status: 'active',
  },
  {
    id: 'basement-palm-tb-b1',
    projectId: 'project-palm',
    blockId: 'block-palm-tb',
    name: 'Basement 1 — Tower B',
    code: 'B1',
    level: -1,
    description: 'Reserved and visitor bays for Tower B residents plus two-wheeler parking near the ramp.',
    status: 'active',
  },
  {
    id: 'basement-river-wa-b1',
    projectId: 'project-river',
    blockId: 'block-river-wa',
    name: 'Basement 1 — Cedar Wing',
    code: 'B1',
    level: -1,
    description: 'Covered basement for Wing A residents with EV, accessible and two-wheeler bays.',
    status: 'active',
  },
];

// Grid layout for each basement. `col` is derived from the position in `numbers`.
const SLOT_GRIDS = [
  {
    basementId: 'basement-palm-ta-b1',
    zones: [
      {
        zone: 'Zone A',
        rows: [
          { row: 1, numbers: rangeNumbers('A-', 101, 8) },
          { row: 2, numbers: rangeNumbers('A-', 201, 8) },
        ],
      },
      {
        zone: 'Zone B',
        rows: [
          { row: 1, numbers: rangeNumbers('B-', 301, 4) },
          { row: 2, numbers: rangeNumbers('B-', 401, 4) },
        ],
      },
    ],
  },
  {
    basementId: 'basement-palm-ta-b2',
    zones: [
      {
        zone: 'Zone C',
        rows: [
          { row: 1, numbers: rangeNumbers('C-', 501, 6) },
          { row: 2, numbers: rangeNumbers('C-', 601, 6) },
        ],
      },
    ],
  },
  {
    basementId: 'basement-palm-tb-b1',
    zones: [
      {
        zone: 'Zone D',
        rows: [
          { row: 1, numbers: rangeNumbers('D-', 101, 6) },
          { row: 2, numbers: rangeNumbers('D-', 201, 6) },
        ],
      },
    ],
  },
  {
    basementId: 'basement-river-wa-b1',
    zones: [
      {
        zone: 'Zone R',
        rows: [
          { row: 1, numbers: rangeNumbers('R-', 101, 6) },
          { row: 2, numbers: rangeNumbers('R-', 201, 6) },
        ],
      },
    ],
  },
];

const SLOT_TYPE_DIMENSIONS = {
  standard: '2.5 × 5.0 m',
  compact: '2.2 × 4.2 m',
  suv: '2.7 × 5.3 m',
  ev: '2.5 × 5.0 m',
  accessible: '3.2 × 5.5 m',
  two_wheeler: '1.2 × 2.4 m',
  visitor: '2.5 × 4.8 m',
};

const SLOT_TYPE_NOTES = {
  standard: '',
  compact: 'Compact bay — best suited to hatchbacks',
  suv: 'Extra-length bay for SUVs',
  ev: 'EV charger · Type-2 AC · 7.4 kW',
  accessible: 'Wide bay beside the lift lobby',
  two_wheeler: 'Two-wheeler bay near the ramp',
  visitor: 'Visitor bay · max 4 hours',
};

const SLOT_TYPES_BY_NUMBER = {
  'A-101': 'suv', 'A-102': 'suv', 'A-103': 'ev', 'A-104': 'ev',
  'A-105': 'suv', 'A-106': 'compact', 'A-107': 'standard', 'A-108': 'visitor',
  'A-201': 'accessible', 'A-202': 'accessible', 'A-203': 'standard', 'A-204': 'standard',
  'A-205': 'compact', 'A-206': 'suv', 'A-207': 'standard', 'A-208': 'ev',
  'B-301': 'two_wheeler', 'B-302': 'two_wheeler', 'B-303': 'compact', 'B-304': 'standard',
  'B-401': 'standard', 'B-402': 'compact', 'B-403': 'standard', 'B-404': 'visitor',
  'C-501': 'ev', 'C-502': 'ev', 'C-503': 'standard', 'C-504': 'standard',
  'C-505': 'standard', 'C-506': 'compact', 'C-601': 'accessible', 'C-602': 'standard',
  'C-603': 'compact', 'C-604': 'standard', 'C-605': 'suv', 'C-606': 'standard',
  'D-101': 'suv', 'D-102': 'standard', 'D-103': 'standard', 'D-104': 'ev',
  'D-105': 'compact', 'D-106': 'visitor', 'D-201': 'accessible', 'D-202': 'standard',
  'D-203': 'standard', 'D-204': 'two_wheeler', 'D-205': 'standard', 'D-206': 'suv',
  'R-101': 'suv', 'R-102': 'suv', 'R-103': 'ev', 'R-104': 'standard',
  'R-105': 'standard', 'R-106': 'visitor', 'R-201': 'accessible', 'R-202': 'standard',
  'R-203': 'compact', 'R-204': 'standard', 'R-205': 'compact', 'R-206': 'two_wheeler',
};

// Bays blocked by the society directly (status + note + when it was set).
const SLOT_STATUS_OVERRIDES = {
  'A-108': { status: 'reserved', note: 'Visitor bay — managed at the Tower A concierge desk', daysAgo: 8 },
  'B-404': { status: 'reserved', note: 'Emergency and ambulance bay — keep clear at all times', daysAgo: 20 },
  'A-107': { status: 'unavailable', note: 'Floor epoxy work — blocked until the weekend', daysAgo: 1 },
  'C-604': { status: 'reserved', note: 'Staff parking — facility team', daysAgo: 15 },
  'C-506': { status: 'unavailable', note: 'Boot area being repainted', daysAgo: 3 },
  'D-106': { status: 'reserved', note: 'Guest bay for the Tower B clubhouse', daysAgo: 11 },
  'D-203': { status: 'unavailable', note: 'Drainage line inspection', daysAgo: 2 },
  'R-105': { status: 'reserved', note: 'Sales office visitor bay', daysAgo: 9 },
  'R-204': { status: 'unavailable', note: 'Ventilation duct servicing', daysAgo: 4 },
};

// Slot temporarily held by Sana when the seed runs.
const LOCKED_SLOT_NUMBER = 'A-106';

// Bays assigned to the live workflow phase.
const WORKFLOW_SLOTS = {
  priya: 'A-104', // submitted — awaiting review
  neha: 'A-103', // pending_review — Editor picked it up
  arjun: 'A-105', // approved → letter generated → occupied
};

const REJECTED_BOOKING_SLOT = 'A-201';
const REJECTION_REASON =
  'Accessible bay A-201 is prioritised for residents with a registered accessibility requirement. Please choose a standard, compact or EV bay and submit a fresh request.';

const TERMS_AND_CONDITIONS = [
  '1. This allotment is granted solely for parking a private vehicle belonging to the allottee and is not transferable without prior written approval.',
  '2. The allotted parking space shall be used only for the vehicle category mentioned in this letter. Parking of commercial or unregistered vehicles is not permitted.',
  '3. The allottee shall comply with all society and project parking rules, including speed limits, designated entry and exit routes, and no-parking zones.',
  '4. The allotment is co-terminus with the allottee’s ownership or occupancy of the mentioned flat/unit, unless revoked earlier for breach of rules or non-payment of applicable charges.',
  '5. The management reserves the right to reassign or temporarily relocate the parking space for maintenance, emergency, or statutory requirements with prior intimation.',
  '6. This letter is a system-generated record of the allotment. Any alteration, manual editing, or misuse renders it invalid.',
].join('\n');

const SYSTEM_SETTINGS = {
  general: {
    orgName: 'BMP — Block My Parking',
    supportEmail: 'support@blockmyparking.com',
    supportPhone: '+91 90000 00000',
    signatoryName: 'Meera Nair',
    signatoryTitle: 'Society Admin & Parking Allotment Officer',
    letterPrefix: 'BMP/AL',
    termsAndConditions: TERMS_AND_CONDITIONS,
  },
  booking: {
    lockDurationMinutes: 15,
    pendingExpiryHours: 48,
    maxActiveRequestsPerUser: 1,
    allowCustomerCancelPending: true,
    autoExpireEnabled: true,
  },
  notifications: {
    emailProvider: 'console',
    emailFrom: 'notifications@blockmyparking.com',
    emailFromName: 'BMP — Block My Parking',
    notifyOnSubmit: true,
    notifyOnApprove: true,
    notifyOnReject: true,
    notifyOnLetter: true,
    notifyOnExpiry: true,
  },
  permissions: {
    editorCanManageInventory: true,
    editorCanReviewBookings: true,
    editorCanUploadDocuments: true,
    editorCanViewReports: true,
  },
};

const CONTACT_MESSAGES = [
  {
    id: 'msg-demo-1',
    name: 'Ananya Deshpande',
    email: 'ananya.d@example.com',
    phone: '+91 98220 41120',
    subject: 'Request a product demo',
    message:
      'We manage three cooperative housing societies in Pune and would like a walkthrough of BMP for our parking committee next week. Could someone from your team show us the allotment letter and approval workflow?',
    status: 'new',
    source: 'landing_page',
    createdAt: daysAgo(1),
    resolvedAt: null,
    resolvedByName: null,
  },
  {
    id: 'msg-demo-2',
    name: 'Karan Malhotra',
    email: 'karan.m@example.com',
    phone: '+91 98111 30245',
    subject: 'Onboarding my residential project',
    message:
      'Palm Meadows has 180 flats and two basement levels. How long does it take to import our inventory and start accepting resident requests? We already have bay numbers in an Excel sheet.',
    status: 'new',
    source: 'landing_page',
    createdAt: hoursAgo(6),
    resolvedAt: null,
    resolvedByName: null,
  },
  {
    id: 'msg-demo-3',
    name: 'Sneha Iyer',
    email: 'sneha.iyer@example.com',
    phone: '+91 90040 55218',
    subject: 'Support for an existing resident',
    message:
      'I submitted a parking request for Tower A two days ago and wanted to know how long approval usually takes. The portal shows my request as submitted.',
    status: 'resolved',
    source: 'landing_page',
    createdAt: daysAgo(5),
    resolvedAt: daysAgo(4),
    resolvedByName: 'Meera Nair',
  },
];

const COLLECTIONS_TO_WIPE = [
  'users',
  'projects',
  'blocks',
  'basements',
  'parkingSlots',
  'bookings',
  'allocations',
  'documents',
  'notifications',
  'auditLogs',
  'systemSettings',
  'contactMessages',
  'counters',
  'rateLimits',
  'customerInvitations',
  'permissionPresets',
];

// ── Emulator wipe helpers (never used against a remote project) ─────────────

async function deleteCollection(name) {
  const col = db.collection(name);
  let total = 0;
  for (;;) {
    const snap = await col.limit(300).get();
    if (snap.empty) break;
    const batch = db.batch();
    for (const doc of snap.docs) batch.delete(doc.ref);
    await batch.commit();
    total += snap.size;
  }
  return total;
}

async function wipeAuth() {
  let deleted = 0;
  let pageToken;
  do {
    const result = await adminAuth.listUsers(1000, pageToken);
    const uids = result.users.map((u) => u.uid);
    if (uids.length > 0) {
      await adminAuth.deleteUsers(uids);
      deleted += uids.length;
    }
    pageToken = result.pageToken;
  } while (pageToken);
  return deleted;
}

async function wipeEmulatorData() {
  log('Wiping local emulator data…');
  const counts = {};
  for (const name of COLLECTIONS_TO_WIPE) {
    counts[name] = await deleteCollection(name);
  }
  const authDeleted = await wipeAuth();
  const totalDocs = Object.values(counts).reduce((a, b) => a + b, 0);
  log(`Emulator wiped (${totalDocs} Firestore docs, ${authDeleted} Auth accounts).`);
}

// ── Account provisioning ────────────────────────────────────────────────────

async function ensureAuthAccount({ email, fullName, role, projectId, blockId }) {
  let uid;
  try {
    const existing = await adminAuth.getUserByEmail(email);
    uid = existing.uid;
    await adminAuth.updateUser(uid, {
      displayName: fullName,
      password: DEMO_PASSWORD,
      emailVerified: true,
      disabled: false,
    });
  } catch (error) {
    if (error?.code !== 'auth/user-not-found') throw error;
    const created = await adminAuth.createUser({
      email,
      password: DEMO_PASSWORD,
      displayName: fullName,
      emailVerified: true,
      disabled: false,
    });
    uid = created.uid;
  }
  await adminAuth.setCustomUserClaims(uid, {
    role,
    status: 'active',
    ...(role === 'viewer' ? { projectId: projectId ?? '', blockId: blockId ?? '' } : {}),
  });
  return uid;
}

async function ensureAccounts() {
  const accounts = {};
  for (const def of [...STAFF_ACCOUNTS, ...CUSTOMER_ACCOUNTS]) {
    const uid = await ensureAuthAccount(def);
    accounts[def.key] = { ...def, uid };
  }
  return accounts;
}

// ── Seed builders ───────────────────────────────────────────────────────────

function buildCatalog(nowDate, createdBy) {
  const catalog = { projects: [], blocks: [], basements: [] };
  for (const p of PROJECTS) {
    catalog.projects.push({
      ...p,
      createdAt: ts(daysAgo(45)),
      updatedAt: ts(daysAgo(45)),
      createdBy,
      updatedBy: createdBy,
    });
  }
  for (const b of BLOCKS) {
    catalog.blocks.push({
      ...b,
      createdAt: ts(daysAgo(44)),
      updatedAt: ts(daysAgo(44)),
      createdBy,
      updatedBy: createdBy,
    });
  }
  for (const b of BASEMENTS) {
    catalog.basements.push({
      ...b,
      layoutReference: null,
      createdAt: ts(daysAgo(43)),
      updatedAt: ts(daysAgo(43)),
      createdBy,
      updatedBy: createdBy,
    });
  }
  void nowDate;
  return catalog;
}

function buildSlots(catalog, accounts) {
  const slots = [];
  const byNumber = {};
  const projectById = new Map(catalog.projects.map((p) => [p.id, p]));
  const blockById = new Map(catalog.blocks.map((b) => [b.id, b]));
  const basementById = new Map(catalog.basements.map((b) => [b.id, b]));
  const createdBy = accounts.developer.uid;
  const adminUid = accounts.admin.uid;
  const sanaUid = accounts.sana.uid;

  for (const grid of SLOT_GRIDS) {
    const basement = basementById.get(grid.basementId);
    if (!basement) throw new Error(`Unknown basement in grid: ${grid.basementId}`);
    const block = blockById.get(basement.blockId);
    const project = projectById.get(basement.projectId);

    for (const zoneDef of grid.zones) {
      for (const rowDef of zoneDef.rows) {
        rowDef.numbers.forEach((parkingNumber, index) => {
          const col = index + 1;
          const id = `${basement.id}-${parkingNumber.toLowerCase()}`;
          const parkingId = [project.code, block.code, basement.code, parkingNumber.replace(/\s+/g, '')].join('-');
          const slotType = SLOT_TYPES_BY_NUMBER[parkingNumber] ?? 'standard';
          const override = SLOT_STATUS_OVERRIDES[parkingNumber];

          const slot = {
            id,
            parkingId,
            projectId: project.id,
            blockId: block.id,
            basementId: basement.id,
            parkingNumber,
            slotType,
            floorOrZone: zoneDef.zone,
            row: rowDef.row,
            col,
            dimensions: SLOT_TYPE_DIMENSIONS[slotType],
            notes: SLOT_TYPE_NOTES[slotType],
            status: 'available',
            isActive: true,
            lockedBy: null,
            lockedAt: null,
            lockExpiresAt: null,
            pendingUserId: null,
            pendingExpiresAt: null,
            activeBookingId: null,
            allocatedTo: null,
            allocatedCustomerName: null,
            allocatedAt: null,
            allocationId: null,
            statusNote: null,
            statusUpdatedAt: null,
            statusUpdatedBy: null,
            createdAt: ts(daysAgo(40)),
            updatedAt: ts(daysAgo(40)),
            createdBy,
            updatedBy: createdBy,
          };

          if (override) {
            const updatedAt = ts(daysAgo(override.daysAgo));
            slot.status = override.status;
            slot.statusNote = override.note;
            slot.statusUpdatedAt = updatedAt;
            slot.statusUpdatedBy = adminUid;
            slot.updatedAt = updatedAt;
            slot.updatedBy = adminUid;
          }

          if (parkingNumber === LOCKED_SLOT_NUMBER) {
            const lockedAt = minutesAgo(4);
            slot.status = 'locked';
            slot.lockedBy = sanaUid;
            slot.lockedAt = ts(lockedAt);
            slot.lockExpiresAt = ts(minutesFromNow(11));
            slot.updatedAt = ts(lockedAt);
            slot.updatedBy = sanaUid;
          }

          slots.push(slot);
          byNumber[parkingNumber] = slot;
        });
      }
    }
  }
  return { slots, byNumber };
}

function buildUserProfiles(catalog, accounts, slotsByNumber) {
  const nowDate = new Date();
  const profiles = [];
  const projectById = new Map(catalog.projects.map((p) => [p.id, p]));
  const blockById = new Map(catalog.blocks.map((b) => [b.id, b]));
  const lockedSlot = slotsByNumber[LOCKED_SLOT_NUMBER];

  for (const def of [...STAFF_ACCOUNTS, ...CUSTOMER_ACCOUNTS]) {
    const account = accounts[def.key];
    const isCustomer = def.role === 'viewer';
    const project = isCustomer ? projectById.get(def.projectId) : null;
    const block = isCustomer ? blockById.get(def.blockId) : null;
    profiles.push({
      uid: account.uid,
      email: def.email,
      fullName: def.fullName,
      mobile: def.mobile,
      customerCode: isCustomer ? def.customerCode : null,
      role: def.role,
      status: 'active',
      projectId: isCustomer ? def.projectId : null,
      projectName: isCustomer ? project?.name ?? null : null,
      blockId: isCustomer ? def.blockId : null,
      blockName: isCustomer ? block?.name ?? null : null,
      flatNumber: isCustomer ? def.flatNumber : null,
      bhkType: isCustomer ? def.bhkType ?? null : null,
      preferredEmail: null,
      activeBookingCount: 0,
      allocatedSlotCount: 0,
      lastLockSlotId: def.key === 'sana' ? lockedSlot?.id ?? null : null,
      createdAt: ts(def.role === 'developer' ? daysAgo(46) : daysAgo(30)),
      updatedAt: ts(nowDate),
      createdBy: def.role === 'developer' ? 'system' : accounts.developer.uid,
      updatedBy: null,
    });
  }
  return profiles;
}

function auditEntry({
  actorId,
  actorName,
  actorRole,
  action,
  entityType,
  entityId,
  summary,
  metadata = {},
  createdAt,
  projectId,
}) {
  const entry = {
    actorId,
    actorName,
    actorRole,
    action,
    entityType,
    entityId,
    summary,
    metadata,
    createdAt: ts(createdAt),
  };
  if (projectId) entry.projectId = projectId;
  return entry;
}

// ── Base seed (Admin SDK direct writes) ─────────────────────────────────────

async function seedBase() {
  const accounts = await ensureAccounts();
  const catalog = buildCatalog(now, accounts.developer.uid);
  const { slots, byNumber } = buildSlots(catalog, accounts);
  const profiles = buildUserProfiles(catalog, accounts, byNumber);

  const projectById = new Map(catalog.projects.map((p) => [p.id, p]));
  const blockById = new Map(catalog.blocks.map((b) => [b.id, b]));
  const basementById = new Map(catalog.basements.map((b) => [b.id, b]));

  // ── System settings ──
  {
    const batch = db.batch();
    batch.set(db.collection('systemSettings').doc('general'), {
      ...SYSTEM_SETTINGS.general,
      updatedAt: ts(daysAgo(14)),
      updatedBy: accounts.developer.uid,
      updatedByName: accounts.developer.fullName,
    });
    batch.set(db.collection('systemSettings').doc('booking'), {
      ...SYSTEM_SETTINGS.booking,
      updatedAt: ts(daysAgo(14)),
      updatedBy: accounts.developer.uid,
      updatedByName: accounts.developer.fullName,
    });
    batch.set(db.collection('systemSettings').doc('notifications'), {
      ...SYSTEM_SETTINGS.notifications,
      updatedAt: ts(daysAgo(14)),
      updatedBy: accounts.developer.uid,
      updatedByName: accounts.developer.fullName,
    });
    batch.set(db.collection('systemSettings').doc('permissions'), {
      ...SYSTEM_SETTINGS.permissions,
      updatedAt: ts(daysAgo(14)),
      updatedBy: accounts.developer.uid,
      updatedByName: accounts.developer.fullName,
    });
    await batch.commit();
  }

  // ── Catalog ──
  {
    const batch = db.batch();
    for (const project of catalog.projects) batch.set(db.collection('projects').doc(project.id), project);
    for (const block of catalog.blocks) batch.set(db.collection('blocks').doc(block.id), block);
    for (const basement of catalog.basements) batch.set(db.collection('basements').doc(basement.id), basement);
    await batch.commit();
  }

  // ── Users ──
  {
    const batch = db.batch();
    for (const profile of profiles) batch.set(db.collection('users').doc(profile.uid), profile);
    await batch.commit();
  }

  // ── Parking inventory ──
  for (let i = 0; i < slots.length; i += 300) {
    const batch = db.batch();
    for (const slot of slots.slice(i, i + 300)) batch.set(db.collection('parkingSlots').doc(slot.id), slot);
    await batch.commit();
  }

  // ── Rejected historical request for the demo resident (Kavya) ──
  const resident = accounts.resident;
  const rejectedSlot = byNumber[REJECTED_BOOKING_SLOT];
  const rejectedProject = projectById.get(rejectedSlot.projectId);
  const rejectedBlock = blockById.get(rejectedSlot.blockId);
  const rejectedBasement = basementById.get(rejectedSlot.basementId);
  const submittedAt = daysAgo(12);
  const rejectedAt = daysAgo(10);
  const rejectedBookingId = 'bk-rejected-0001';
  const rejectedBookingRef = `BMP-${YEAR}-000001`;

  const rejectedBooking = {
    id: rejectedBookingId,
    bookingRef: rejectedBookingRef,
    userId: resident.uid,
    customerName: resident.fullName,
    customerEmail: resident.email,
    customerMobile: resident.mobile,
    customerCode: resident.customerCode,
    projectId: rejectedProject.id,
    projectName: rejectedProject.name,
    projectCode: rejectedProject.code,
    blockId: rejectedBlock.id,
    blockName: rejectedBlock.name,
    blockCode: rejectedBlock.code,
    basementId: rejectedBasement.id,
    basementName: rejectedBasement.name,
    basementCode: rejectedBasement.code,
    slotId: rejectedSlot.id,
    parkingNumber: rejectedSlot.parkingNumber,
    slotType: rejectedSlot.slotType,
    floorOrZone: rejectedSlot.floorOrZone,
    dimensions: rejectedSlot.dimensions,
    flatNumber: resident.flatNumber,
    note: 'Would prefer a bay on the Tower A side close to the lift lobby for my parents’ visits.',
    status: 'rejected',
    isActive: false,
    allocationId: null,
    allocationRef: null,
    documentId: null,
    documentRef: null,
    rejectionReason: REJECTION_REASON,
    cancellationReason: null,
    createdAt: ts(submittedAt),
    updatedAt: ts(rejectedAt),
    submittedAt: ts(submittedAt),
    expiresAt: null,
    reviewedAt: ts(rejectedAt),
    reviewedBy: accounts.admin.uid,
    reviewedByName: accounts.admin.fullName,
    approvedAt: null,
    approvedBy: null,
    approvedByName: null,
    timeline: [
      {
        type: 'submitted',
        label: 'Booking request submitted',
        note: null,
        at: ts(submittedAt),
        byUid: resident.uid,
        byName: resident.fullName,
        byRole: 'viewer',
      },
      {
        type: 'rejected',
        label: 'Booking request rejected',
        note: REJECTION_REASON,
        at: ts(rejectedAt),
        byUid: accounts.admin.uid,
        byName: accounts.admin.fullName,
        byRole: 'admin',
      },
    ],
  };

  // ── Notifications for Kavya (stored without an inner `id`, matching functions) ──
  const welcomeNotification = {
    userId: resident.uid,
    type: 'account_welcome',
    title: 'Welcome to BMP — Block My Parking',
    message: `Your customer profile is ready. You are registered to ${rejectedProject.name}, ${rejectedBlock.name}, Flat ${resident.flatNumber}. Explore available parking spaces in your block and submit your first request.`,
    bookingId: null,
    documentId: null,
    slotId: null,
    parkingNumber: null,
    read: true,
    readAt: ts(daysAgo(12)),
    createdAt: ts(daysAgo(12)),
    email: null,
  };
  const rejectionNotification = {
    userId: resident.uid,
    type: 'booking_rejected',
    title: 'Booking request rejected',
    message: `Your request ${rejectedBookingRef} for parking ${rejectedSlot.parkingNumber} at ${rejectedProject.name} · ${rejectedBlock.name} · ${rejectedBasement.name} was not approved. ${REJECTION_REASON}`,
    bookingId: rejectedBookingId,
    documentId: null,
    slotId: rejectedSlot.id,
    parkingNumber: rejectedSlot.parkingNumber,
    read: false,
    readAt: null,
    createdAt: ts(rejectedAt),
    email: null,
  };

  // ── Contact enquiries ──
  const contactDocs = CONTACT_MESSAGES.map((msg) => ({
    ...msg,
    createdAt: ts(msg.createdAt),
    resolvedAt: msg.resolvedAt ? ts(msg.resolvedAt) : null,
  }));

  // ── Seeded audit trail entries (chronological backstory) ──
  const auditDocs = [
    auditEntry({
      actorId: accounts.developer.uid,
      actorName: accounts.developer.fullName,
      actorRole: 'developer',
      action: 'project.created',
      entityType: 'project',
      entityId: 'project-palm',
      projectId: 'project-palm',
      summary: 'Created project "Palm Grove Residences" (PALM)',
      metadata: { code: 'PALM', status: 'active' },
      createdAt: daysAgo(45),
    }),
    auditEntry({
      actorId: accounts.developer.uid,
      actorName: accounts.developer.fullName,
      actorRole: 'developer',
      action: 'project.created',
      entityType: 'project',
      entityId: 'project-river',
      projectId: 'project-river',
      summary: 'Created project "Riverstone Enclave" (RIVER)',
      metadata: { code: 'RIVER', status: 'active' },
      createdAt: daysAgo(44),
    }),
    auditEntry({
      actorId: accounts.admin.uid,
      actorName: accounts.admin.fullName,
      actorRole: 'admin',
      action: 'inventory.imported',
      entityType: 'project',
      entityId: 'project-palm',
      projectId: 'project-palm',
      summary: 'Imported 36 parking bays into Palm Grove Residences (Tower A and Tower B basements)',
      metadata: { created: 36, updated: 0, skipped: 0, total: 36 },
      createdAt: daysAgo(39),
    }),
    auditEntry({
      actorId: accounts.developer.uid,
      actorName: accounts.developer.fullName,
      actorRole: 'developer',
      action: 'settings.booking_updated',
      entityType: 'systemSettings',
      entityId: 'booking',
      summary: 'Updated Booking & hold rules: pendingExpiryHours, allowCustomerCancelPending',
      metadata: {
        section: 'booking',
        changedFields: ['pendingExpiryHours', 'allowCustomerCancelPending'],
        changes: {
          pendingExpiryHours: { from: 24, to: 48 },
          allowCustomerCancelPending: { from: false, to: true },
        },
      },
      createdAt: daysAgo(14),
    }),
    auditEntry({
      actorId: accounts.admin.uid,
      actorName: accounts.admin.fullName,
      actorRole: 'admin',
      action: 'slot.reserved',
      entityType: 'parkingSlot',
      entityId: 'palm-ta-b1-a-108',
      projectId: 'project-palm',
      summary: 'Reserved parking A-108 — Visitor bay managed at the Tower A concierge desk',
      metadata: { previousStatus: 'available', newStatus: 'reserved', note: 'Visitor bay — managed at the Tower A concierge desk' },
      createdAt: daysAgo(8),
    }),
    auditEntry({
      actorId: accounts.admin.uid,
      actorName: accounts.admin.fullName,
      actorRole: 'admin',
      action: 'contact.message_resolved',
      entityType: 'contactMessage',
      entityId: 'msg-demo-3',
      summary: 'Resolved contact enquiry from Sneha Iyer',
      metadata: { status: 'resolved' },
      createdAt: daysAgo(4),
    }),
  ];

  const batch = db.batch();
  // Counter ensures the first live booking becomes BMP-YYYY-000002.
  batch.set(db.collection('counters').doc('bookingRef'), { seq: 1, updatedAt: ts(now) });
  batch.set(db.collection('bookings').doc(rejectedBookingId), rejectedBooking);
  batch.set(db.collection('notifications').doc('notif-demo-welcome'), welcomeNotification);
  batch.set(db.collection('notifications').doc('notif-demo-rejected'), rejectionNotification);
  for (const doc of contactDocs) batch.set(db.collection('contactMessages').doc(doc.id), doc);
  auditDocs.forEach((entry, index) => {
    batch.set(db.collection('auditLogs').doc(`audit-seed-${String(index + 1).padStart(2, '0')}`), entry);
  });
  await batch.commit();

  return { accounts, catalog, slots, slotsByNumber: byNumber, rejectedBookingRef };
}

// ── Live workflow seeding (through the real callables) ──────────────────────

async function probeCallable(url) {
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: {} }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return false;
    const json = await res.json();
    return Array.isArray(json?.result);
  } catch {
    return false;
  }
}

async function waitForFunctions(url, timeoutMs = 45_000) {
  const started = Date.now();
  let attempts = 0;
  for (;;) {
    attempts += 1;
    if (await probeCallable(url)) return true;
    if (Date.now() - started >= timeoutMs) return false;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
}

async function seedLiveWorkflow({ accounts, slotsByNumber }) {
  const [fnHost, fnPortRaw] = FUNCTIONS_EMULATOR.split(':');
  const fnPort = Number(fnPortRaw || 5001);
  const probeUrl = `http://${FUNCTIONS_EMULATOR}/${PROJECT_ID}/${REGION}/getPublicCatalog`;

  log('Waiting for the Functions emulator to answer…');
  const ready = await waitForFunctions(probeUrl);
  if (!ready) {
    warn(
      `Functions emulator not reachable at ${FUNCTIONS_EMULATOR}. Skipping the live workflow phase ` +
        '(pending requests, approval, PDF letter, occupied bay). Start it with `npm run emulators` or use `npm run emulators:seed`.',
    );
    return null;
  }

  const { initializeApp: initClientApp, deleteApp } = await import('firebase/app');
  const {
    getAuth: getClientAuth,
    connectAuthEmulator,
    signInWithEmailAndPassword,
    signOut,
  } = await import('firebase/auth');
  const { getFunctions, connectFunctionsEmulator, httpsCallable } = await import('firebase/functions');

  const clientApp = initClientApp(
    {
      apiKey: 'emulator-demo-api-key',
      authDomain: `${PROJECT_ID}.firebaseapp.com`,
      projectId: PROJECT_ID,
      appId: '1:000000000000:web:0000000000000000000000',
    },
    `bmp-seed-client-${Date.now()}`,
  );
  const clientAuth = getClientAuth(clientApp);
  connectAuthEmulator(clientAuth, `http://${AUTH_EMULATOR}`, { disableWarnings: true });
  const functions = getFunctions(clientApp, REGION);
  connectFunctionsEmulator(functions, fnHost || '127.0.0.1', fnPort);

  const callable = (name) => httpsCallable(functions, name);

  async function as(email, fn) {
    await signInWithEmailAndPassword(clientAuth, email, DEMO_PASSWORD);
    try {
      return await fn();
    } finally {
      await signOut(clientAuth).catch(() => undefined);
    }
  }

  const result = {};
  try {
    const slotId = (parkingNumber) => {
      const slot = slotsByNumber[parkingNumber];
      if (!slot) throw new Error(`Workflow slot ${parkingNumber} is missing from the seed grid.`);
      return slot.id;
    };

    // 1) Priya — lock + submit, stays in "submitted" awaiting review.
    log('Priya → hold + submit booking request (submitted)…');
    result.priya = await as(accounts.priya.email, async () => {
      const id = slotId(WORKFLOW_SLOTS.priya);
      await callable('lockSlot')({ slotId: id });
      const created = await callable('createBooking')({
        slotId: id,
        termsAccepted: true,
        note: 'Family EV — would like the charging bay close to the Tower A lift lobby.',
      });
      return created.data;
    });

    // 2) Neha — lock + submit, then Editor starts review and adds a note.
    log('Neha → hold + submit booking request, Editor starts review (pending_review)…');
    result.neha = await as(accounts.neha.email, async () => {
      const id = slotId(WORKFLOW_SLOTS.neha);
      await callable('lockSlot')({ slotId: id });
      const created = await callable('createBooking')({
        slotId: id,
        termsAccepted: true,
        note: 'Second car for the family — requesting an EV bay with an active charger.',
      });
      return created.data;
    });
    await as(accounts.editor.email, async () => {
      await callable('startBookingReview')({ bookingId: result.neha.bookingId });
      await callable('addReviewNote')({
        bookingId: result.neha.bookingId,
        note: 'EV bay is free and maintenance dues are clear. Recommended for Admin approval.',
      });
    });

    // 3) Arjun — lock + submit, Editor reviews, Admin approves (PDF letter), then handover recorded.
    log('Arjun → hold + submit booking request, Editor review, Admin approval + letter, handover…');
    result.arjun = await as(accounts.arjun.email, async () => {
      const id = slotId(WORKFLOW_SLOTS.arjun);
      await callable('lockSlot')({ slotId: id });
      const created = await callable('createBooking')({
        slotId: id,
        termsAccepted: true,
        note: 'Primary family car — a midnight-blue Honda City, parked daily.',
      });
      return created.data;
    });
    await as(accounts.editor.email, async () => {
      await callable('startBookingReview')({ bookingId: result.arjun.bookingId });
      await callable('addReviewNote')({
        bookingId: result.arjun.bookingId,
        note: 'Registration papers and flat ownership record verified. Forwarding to Admin.',
      });
    });
    result.approval = await as(accounts.admin.email, async () => {
      const approved = await callable('approveBooking')({
        bookingId: result.arjun.bookingId,
        note: 'Documents verified. Allotting bay A-105.',
      });
      await callable('overrideSlot')({
        slotId: slotId(WORKFLOW_SLOTS.arjun),
        action: 'mark_occupied',
        note: 'Handover complete — access card issued at the Tower A concierge desk.',
      });
      return approved.data;
    });

    if (!result.approval?.letterGenerated) {
      throw new Error(
        `approveBooking did not generate the allotment letter${result.approval?.warning ? `: ${result.approval.warning}` : ''}`,
      );
    }
    result.arjunAfter = await as(accounts.arjun.email, async () => {
      const res = await callable('getPublicCatalog')({}).catch(() => null);
      void res;
      return true;
    });
    log(`Arjun's allotment letter generated: ${result.approval.documentRef}`);
  } finally {
    await deleteApp(clientApp).catch(() => undefined);
  }
  return result;
}

// ── Main ────────────────────────────────────────────────────────────────────

async function main() {
  log('──────────────────────────────────────────────────────────────────────');
  log(`BMP — Block My Parking · demo seed  (project: ${PROJECT_ID})`);
  log(EMULATOR_MODE ? 'Target: LOCAL Firebase emulators (emulator data will be wiped first)' : 'Target: REMOTE project (ALLOW_REMOTE_SEED=1 — upsert only, no wipe)');
  log('──────────────────────────────────────────────────────────────────────');

  if (EMULATOR_MODE) {
    await wipeEmulatorData();
  }

  const base = await seedBase();
  log(`Accounts: ${Object.keys(base.accounts).length} · Projects: ${base.catalog.projects.length} · Blocks: ${base.catalog.blocks.length} · Basements: ${base.catalog.basements.length} · Bays: ${base.slots.length}`);

  const live = await seedLiveWorkflow(base);

  log('──────────────────────────────────────────────────────────────────────');
  log('Demo seed complete. Sign in with password:', DEMO_PASSWORD);
  for (const def of [...STAFF_ACCOUNTS, ...CUSTOMER_ACCOUNTS.slice(0, 2)]) {
    log(`  ${def.role.padEnd(9)} ${def.email}  (${def.fullName})`);
  }
  if (live) {
    log(`Live workflow: Priya ${live.priya.bookingRef} (submitted) · Neha ${live.neha.bookingRef} (pending review) · Arjun ${live.arjun.bookingRef} (allocated, letter ${live.approval.documentRef})`);
  } else {
    warn('Live workflow was skipped — pending/allocated demo data is missing.');
  }
  log('──────────────────────────────────────────────────────────────────────');
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error('[seed] FAILED:', error);
    process.exit(1);
  });
