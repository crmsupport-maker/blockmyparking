import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RULES_PATH = path.resolve(__dirname, '../../firestore.rules');

const PROJECT_ID = 'demo-bmp-rules';
let testEnv: RulesTestEnvironment;

// ── Fixtures ─────────────────────────────────────────────────────────────────

const VIEWER_1 = 'viewer-1';
const VIEWER_2 = 'viewer-2';
const EDITOR_1 = 'editor-1';
const ADMIN_1 = 'admin-1';
const DEV_1 = 'dev-1';

const claims = {
  viewer1: { role: 'viewer', status: 'active', projectId: 'project-active', blockId: 'block-active' },
  viewer2: { role: 'viewer', status: 'active', projectId: 'project-other', blockId: 'block-other' },
  editor: { role: 'editor', status: 'active' },
  admin: { role: 'admin', status: 'active' },
  developer: { role: 'developer', status: 'active' },
  disabledAdmin: { role: 'admin', status: 'disabled' },
  adminWithoutStatus: { role: 'admin' },
  forgedRole: { role: 'superadmin', status: 'active' },
  viewerNoStatus: { role: 'viewer' },
};

const seed = {
  users: {
    [VIEWER_1]: { uid: VIEWER_1, email: 'viewer1@test.dev', role: 'viewer', status: 'active' },
    [VIEWER_2]: { uid: VIEWER_2, email: 'viewer2@test.dev', role: 'viewer', status: 'active' },
    [ADMIN_1]: { uid: ADMIN_1, email: 'admin@test.dev', role: 'admin', status: 'active' },
  },
  projects: {
    'project-active': { name: 'Active Project', code: 'ACT', status: 'active' },
    'project-inactive': { name: 'Old Project', code: 'OLD', status: 'inactive' },
  },
  blocks: {
    'block-active': { projectId: 'project-active', name: 'Block A', code: 'A', status: 'active' },
    'block-inactive': { projectId: 'project-active', name: 'Block Old', code: 'B', status: 'inactive' },
  },
  basements: {
    'basement-active': { projectId: 'project-active', blockId: 'block-active', name: 'Basement 1', code: 'B1', status: 'active' },
    'basement-inactive': { projectId: 'project-active', blockId: 'block-active', name: 'Basement Old', code: 'B2', status: 'inactive' },
  },
  parkingSlots: {
    'slot-active': { projectId: 'project-active', blockId: 'block-active', basementId: 'basement-active', isActive: true, status: 'available' },
    'slot-deactivated': { projectId: 'project-active', blockId: 'block-active', basementId: 'basement-active', isActive: false, status: 'available' },
    'slot-other': { projectId: 'project-other', blockId: 'block-other', basementId: 'basement-other', isActive: true, status: 'available' },
  },
  bookings: {
    'bk-1': { userId: VIEWER_1, bookingRef: 'BMP-2026-000001', status: 'submitted' },
    'bk-2': { userId: VIEWER_2, bookingRef: 'BMP-2026-000002', status: 'submitted' },
  },
  allocations: {
    'al-1': { userId: VIEWER_1, allocationRef: 'ALC-2026-000001', status: 'active' },
    'al-2': { userId: VIEWER_2, allocationRef: 'ALC-2026-000002', status: 'active' },
  },
  documents: {
    'doc-1': { userId: VIEWER_1, docRef: 'BMP/AL/ACT/2026/00001/V1', type: 'allotment_letter' },
    'doc-2': { userId: VIEWER_2, docRef: 'BMP/AL/ACT/2026/00002/V1', type: 'allotment_letter' },
  },
  notifications: {
    'notif-1': { userId: VIEWER_1, title: 'Welcome', read: false, readAt: null },
    'notif-2': { userId: VIEWER_2, title: 'Private', read: false, readAt: null },
  },
  auditLogs: {
    'audit-1': { actorId: DEV_1, action: 'slot.locked', summary: 'Locked A-101' },
  },
  contactMessages: {
    'msg-1': { name: 'Visitor', email: 'visitor@example.com', message: 'Hello', status: 'new' },
  },
  systemSettings: {
    general: { orgName: 'BMP', letterPrefix: 'BMP/AL' },
    booking: { lockDurationMinutes: 15, pendingExpiryHours: 48 },
  },
  counters: {
    bookingRef: { seq: 4 },
  },
  rateLimits: {
    'lockSlot:viewer-1': { count: 3 },
  },
  pushSubscriptions: {
    'push-1': { userId: VIEWER_1, endpoint: 'https://push.example/device-1' },
  },
};

async function seedData() {
  await testEnv.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const [name, docs] of Object.entries(seed)) {
      for (const [id, data] of Object.entries(docs)) {
        await setDoc(doc(db, name, id), data);
      }
    }
  });
}

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: readFileSync(RULES_PATH, 'utf8'),
    },
  });
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await seedData();
});

afterAll(async () => {
  await testEnv?.cleanup();
});

function dbFor(uid: string, token: Record<string, unknown>) {
  return testEnv.authenticatedContext(uid, token).firestore();
}

const anon = () => testEnv.unauthenticatedContext().firestore();
const viewer1 = () => dbFor(VIEWER_1, claims.viewer1);
const viewer2 = () => dbFor(VIEWER_2, claims.viewer2);
const editor = () => dbFor(EDITOR_1, claims.editor);
const admin = () => dbFor(ADMIN_1, claims.admin);
const developer = () => dbFor(DEV_1, claims.developer);

// ── Unauthenticated ──────────────────────────────────────────────────────────

describe('unauthenticated clients', () => {
  it('cannot read catalog, users or operational data', async () => {
    const db = anon();
    const targets: [string, string][] = [
      ['projects', 'project-active'],
      ['blocks', 'block-active'],
      ['basements', 'basement-active'],
      ['parkingSlots', 'slot-active'],
      ['users', VIEWER_1],
      ['bookings', 'bk-1'],
      ['allocations', 'al-1'],
      ['documents', 'doc-1'],
      ['notifications', 'notif-1'],
      ['auditLogs', 'audit-1'],
      ['contactMessages', 'msg-1'],
      ['systemSettings', 'general'],
      ['counters', 'bookingRef'],
      ['rateLimits', 'lockSlot:viewer-1'],
      ['pushSubscriptions', 'push-1'],
    ];
    for (const [col, id] of targets) {
      await assertFails(getDoc(doc(db, col, id)));
    }
  });

  it('cannot write anything, including a contact message or counter', async () => {
    const db = anon();
    await assertFails(setDoc(doc(db, 'contactMessages', 'new-msg'), { name: 'x' }));
    await assertFails(setDoc(doc(db, 'counters', 'bookingRef'), { seq: 999 }));
    await assertFails(updateDoc(doc(db, 'parkingSlots', 'slot-active'), { status: 'available' }));
  });
});

// ── Customer (Viewer) reads ──────────────────────────────────────────────────

describe('viewer reads', () => {
  it('can read their own profile but not another resident profile', async () => {
    const db = viewer1();
    await assertSucceeds(getDoc(doc(db, 'users', VIEWER_1)));
    await assertFails(getDoc(doc(db, 'users', VIEWER_2)));
    await assertFails(getDocs(collection(db, 'users')));
  });

  it('can read active catalog nodes & active slots, not inactive ones', async () => {
    const db = viewer1();
    await assertSucceeds(getDoc(doc(db, 'projects', 'project-active')));
    await assertSucceeds(getDoc(doc(db, 'blocks', 'block-active')));
    await assertSucceeds(getDoc(doc(db, 'basements', 'basement-active')));
    await assertSucceeds(getDoc(doc(db, 'parkingSlots', 'slot-active')));

    await assertFails(getDoc(doc(db, 'projects', 'project-inactive')));
    await assertFails(getDoc(doc(db, 'blocks', 'block-inactive')));
    await assertFails(getDoc(doc(db, 'basements', 'basement-inactive')));
    await assertFails(getDoc(doc(db, 'parkingSlots', 'slot-deactivated')));
    // Another project/block is out of scope even though the slot is active.
    await assertFails(getDoc(doc(db, 'parkingSlots', 'slot-other')));
  });

  it('can list active slots only when the query is scoped to their project and block', async () => {
    const db = viewer1();
    await assertSucceeds(
      getDocs(
        query(
          collection(db, 'parkingSlots'),
          where('projectId', '==', 'project-active'),
          where('blockId', '==', 'block-active'),
          where('isActive', '==', true),
        ),
      ),
    );
    // Unscoped or cross-project queries must fail closed.
    await assertFails(getDocs(query(collection(db, 'parkingSlots'), where('isActive', '==', true))));
    await assertFails(
      getDocs(
        query(
          collection(db, 'parkingSlots'),
          where('projectId', '==', 'project-other'),
          where('blockId', '==', 'block-other'),
          where('isActive', '==', true),
        ),
      ),
    );
    await assertFails(getDocs(collection(db, 'parkingSlots')));
    await assertFails(getDocs(query(collection(db, 'parkingSlots'), where('isActive', '==', false))));
  });

  it('can read their own bookings, allocations and documents only', async () => {
    const db = viewer1();
    await assertSucceeds(getDoc(doc(db, 'bookings', 'bk-1')));
    await assertSucceeds(getDoc(doc(db, 'allocations', 'al-1')));
    await assertSucceeds(getDoc(doc(db, 'documents', 'doc-1')));

    await assertFails(getDoc(doc(db, 'bookings', 'bk-2')));
    await assertFails(getDoc(doc(db, 'allocations', 'al-2')));
    await assertFails(getDoc(doc(db, 'documents', 'doc-2')));

    await assertSucceeds(getDocs(query(collection(db, 'bookings'), where('userId', '==', VIEWER_1))));
    await assertFails(getDocs(collection(db, 'bookings')));
    await assertFails(getDocs(query(collection(db, 'bookings'), where('userId', '==', VIEWER_2))));
    await assertFails(getDocs(collection(db, 'allocations')));
    await assertFails(getDocs(collection(db, 'documents')));
  });

  it('can read their own notifications but nobody else’s', async () => {
    const db = viewer1();
    await assertSucceeds(getDoc(doc(db, 'notifications', 'notif-1')));
    await assertFails(getDoc(doc(db, 'notifications', 'notif-2')));
    await assertSucceeds(getDocs(query(collection(db, 'notifications'), where('userId', '==', VIEWER_1))));
    await assertFails(getDocs(collection(db, 'notifications')));
  });

  it('cannot read audit logs, contact messages, settings or server-only collections', async () => {
    const db = viewer1();
    for (const [col, id] of [
      ['auditLogs', 'audit-1'],
      ['contactMessages', 'msg-1'],
      ['systemSettings', 'general'],
      ['systemSettings', 'booking'],
      ['counters', 'bookingRef'],
      ['rateLimits', 'lockSlot:viewer-1'],
      ['pushSubscriptions', 'push-1'],
    ] as const) {
      await assertFails(getDoc(doc(db, col, id)));
      await assertFails(getDocs(collection(db, col)));
    }
  });
});

// ── Viewer notification updates (the only client write) ──────────────────────

describe('viewer notification updates', () => {
  it('allows the owner to mark their notification read', async () => {
    const db = viewer1();
    await assertSucceeds(
      updateDoc(doc(db, 'notifications', 'notif-1'), { read: true, readAt: new Date() }),
    );
    await assertSucceeds(updateDoc(doc(db, 'notifications', 'notif-1'), { read: false }));
  });

  it('rejects tampering with other fields, other users’ notifications, creation, deletion', async () => {
    const db = viewer1();
    await assertFails(updateDoc(doc(db, 'notifications', 'notif-1'), { read: true, title: 'Changed' }));
    await assertFails(updateDoc(doc(db, 'notifications', 'notif-1'), { title: 'Changed' }));
    await assertFails(updateDoc(doc(db, 'notifications', 'notif-1'), { userId: VIEWER_2 }));
    await assertFails(updateDoc(doc(db, 'notifications', 'notif-1'), { read: 'yes' }));
    await assertFails(updateDoc(doc(db, 'notifications', 'notif-2'), { read: true }));
    await assertFails(setDoc(doc(db, 'notifications', 'notif-3'), { userId: VIEWER_1, title: 'Fake', read: false }));
    await assertFails(deleteDoc(doc(db, 'notifications', 'notif-1')));
  });

  it('denies updates from other viewers and from unauthenticated users', async () => {
    await assertFails(updateDoc(doc(viewer2(), 'notifications', 'notif-1'), { read: true }));
    await assertFails(updateDoc(doc(anon(), 'notifications', 'notif-1'), { read: true }));
  });
});

// ── Clients can never write business data ────────────────────────────────────

describe('blocked client writes', () => {
  it('viewers cannot mutate profiles, roles, catalog, slots, bookings, allocations, documents or settings', async () => {
    const db = viewer1();
    await assertFails(updateDoc(doc(db, 'users', VIEWER_1), { role: 'developer' }));
    await assertFails(updateDoc(doc(db, 'users', VIEWER_1), { status: 'disabled' }));
    await assertFails(setDoc(doc(db, 'users', 'new-user'), { role: 'admin', status: 'active' }));
    await assertFails(deleteDoc(doc(db, 'users', VIEWER_2)));

    await assertFails(setDoc(doc(db, 'projects', 'p2'), { name: 'Mine', status: 'active' }));
    await assertFails(updateDoc(doc(db, 'blocks', 'block-active'), { status: 'inactive' }));
    await assertFails(setDoc(doc(db, 'basements', 'b2'), { name: 'B', status: 'active' }));

    await assertFails(updateDoc(doc(db, 'parkingSlots', 'slot-active'), { status: 'reserved' }));
    await assertFails(updateDoc(doc(db, 'parkingSlots', 'slot-active'), { isActive: false }));
    await assertFails(setDoc(doc(db, 'parkingSlots', 'slot-new'), { status: 'available', isActive: true }));
    await assertFails(deleteDoc(doc(db, 'parkingSlots', 'slot-active')));

    await assertFails(updateDoc(doc(db, 'bookings', 'bk-1'), { status: 'allocated' }));
    await assertFails(setDoc(doc(db, 'bookings', 'bk-new'), { userId: VIEWER_1, status: 'submitted' }));
    await assertFails(deleteDoc(doc(db, 'bookings', 'bk-1')));
    await assertFails(updateDoc(doc(db, 'allocations', 'al-1'), { status: 'revoked' }));
    await assertFails(setDoc(doc(db, 'documents', 'doc-new'), { userId: VIEWER_1, type: 'allotment_letter' }));
    await assertFails(updateDoc(doc(db, 'documents', 'doc-1'), { status: 'superseded' }));

    await assertFails(setDoc(doc(db, 'systemSettings', 'general'), { orgName: 'Hacked' }));
    await assertFails(updateDoc(doc(db, 'systemSettings', 'general'), { orgName: 'Hacked' }));
    await assertFails(setDoc(doc(db, 'auditLogs', 'audit-new'), { action: 'fake' }));
    await assertFails(setDoc(doc(db, 'contactMessages', 'msg-new'), { name: 'x' }));
    await assertFails(updateDoc(doc(db, 'contactMessages', 'msg-1'), { status: 'resolved' }));
    await assertFails(setDoc(doc(db, 'counters', 'bookingRef'), { seq: 0 }));
    await assertFails(setDoc(doc(db, 'rateLimits', 'x'), { count: 0 }));
    await assertFails(setDoc(doc(db, 'pushSubscriptions', 'push-2'), { userId: VIEWER_1, endpoint: 'https://push.example/device-2' }));
    await assertFails(updateDoc(doc(db, 'pushSubscriptions', 'push-1'), { userId: VIEWER_2 }));
  });

  it('staff cannot bypass Cloud Functions to write data from the client SDK', async () => {
    for (const db of [editor(), admin(), developer()]) {
      await assertFails(updateDoc(doc(db, 'users', VIEWER_1), { role: 'editor' }));
      await assertFails(setDoc(doc(db, 'parkingSlots', 'slot-x'), { status: 'reserved', isActive: true }));
      await assertFails(updateDoc(doc(db, 'bookings', 'bk-1'), { status: 'approved' }));
      await assertFails(updateDoc(doc(db, 'systemSettings', 'general'), { orgName: 'Changed' }));
      await assertFails(setDoc(doc(db, 'auditLogs', 'audit-x'), { action: 'fake' }));
      await assertFails(deleteDoc(doc(db, 'bookings', 'bk-1')));
    }
  });
});

// ── Staff / admin access ─────────────────────────────────────────────────────

describe('staff reads', () => {
  it('editors can read all operational collections including inactive catalog and deactivated slots', async () => {
    const db = editor();
    const readable: [string, string][] = [
      ['users', VIEWER_1],
      ['users', VIEWER_2],
      ['projects', 'project-active'],
      ['projects', 'project-inactive'],
      ['blocks', 'block-inactive'],
      ['basements', 'basement-inactive'],
      ['parkingSlots', 'slot-active'],
      ['parkingSlots', 'slot-deactivated'],
      ['bookings', 'bk-1'],
      ['bookings', 'bk-2'],
      ['allocations', 'al-1'],
      ['allocations', 'al-2'],
      ['documents', 'doc-1'],
      ['documents', 'doc-2'],
      ['systemSettings', 'general'],
      ['systemSettings', 'booking'],
    ];
    for (const [col, id] of readable) {
      await assertSucceeds(getDoc(doc(db, col, id)));
    }
    await assertSucceeds(getDocs(collection(db, 'users')));
    await assertSucceeds(getDocs(collection(db, 'parkingSlots')));
    await assertSucceeds(getDocs(collection(db, 'bookings')));
    await assertSucceeds(getDocs(collection(db, 'documents')));
  });

  it('editors cannot read audit logs, contact messages, counters or rate limits', async () => {
    const db = editor();
    for (const [col, id] of [
      ['auditLogs', 'audit-1'],
      ['contactMessages', 'msg-1'],
      ['counters', 'bookingRef'],
      ['rateLimits', 'lockSlot:viewer-1'],
      ['pushSubscriptions', 'push-1'],
    ] as const) {
      await assertFails(getDoc(doc(db, col, id)));
      await assertFails(getDocs(collection(db, col)));
    }
  });

  it('admins and developers can read audit logs, contact messages and settings, but never counters/rate limits', async () => {
    for (const db of [admin(), developer()]) {
      await assertSucceeds(getDoc(doc(db, 'auditLogs', 'audit-1')));
      await assertSucceeds(getDocs(collection(db, 'auditLogs')));
      await assertSucceeds(getDoc(doc(db, 'contactMessages', 'msg-1')));
      await assertSucceeds(getDocs(collection(db, 'contactMessages')));
      await assertSucceeds(getDoc(doc(db, 'systemSettings', 'general')));
      await assertSucceeds(getDoc(doc(db, 'users', VIEWER_2)));
      await assertFails(getDoc(doc(db, 'counters', 'bookingRef')));
      await assertFails(getDoc(doc(db, 'rateLimits', 'lockSlot:viewer-1')));
      await assertFails(getDocs(collection(db, 'counters')));
      await assertFails(getDoc(doc(db, 'pushSubscriptions', 'push-1')));
    }
  });

  it('staff can only read notifications they own and may mark them read', async () => {
    await assertFails(getDoc(doc(admin(), 'notifications', 'notif-1')));
    await assertFails(getDocs(collection(admin(), 'notifications')));
    // Own notification seeded for the admin
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(), 'notifications', 'notif-admin'), {
        userId: ADMIN_1,
        title: 'Admin notice',
        read: false,
        readAt: null,
      });
    });
    await assertSucceeds(getDoc(doc(admin(), 'notifications', 'notif-admin')));
    await assertSucceeds(updateDoc(doc(admin(), 'notifications', 'notif-admin'), { read: true, readAt: new Date() }));
    await assertFails(updateDoc(doc(admin(), 'notifications', 'notif-admin'), { read: true, title: 'X' }));
  });
});

// ── Stale / malformed / forged claims ────────────────────────────────────────

describe('claim enforcement', () => {
  it('denies everything to a disabled admin even though the role claim is admin', async () => {
    const db = dbFor('disabled-admin', claims.disabledAdmin);
    for (const [col, id] of [
      ['users', VIEWER_1],
      ['projects', 'project-active'],
      ['parkingSlots', 'slot-active'],
      ['bookings', 'bk-1'],
      ['auditLogs', 'audit-1'],
      ['contactMessages', 'msg-1'],
      ['systemSettings', 'general'],
      ['notifications', 'notif-1'],
    ] as const) {
      await assertFails(getDoc(doc(db, col, id)));
    }
    await assertFails(setDoc(doc(db, 'contactMessages', 'x'), { name: 'x' }));
  });

  it('requires the status claim — role alone grants nothing', async () => {
    const adminDb = dbFor('no-status-admin', claims.adminWithoutStatus);
    await assertFails(getDoc(doc(adminDb, 'users', VIEWER_1)));
    await assertFails(getDoc(doc(adminDb, 'auditLogs', 'audit-1')));
    await assertFails(getDoc(doc(adminDb, 'bookings', 'bk-1')));

    const viewerDb = dbFor(VIEWER_1, claims.viewerNoStatus);
    await assertFails(getDoc(doc(viewerDb, 'users', VIEWER_1)));
    await assertFails(getDoc(doc(viewerDb, 'bookings', 'bk-1')));
    await assertFails(getDoc(doc(viewerDb, 'notifications', 'notif-1')));
    await assertFails(updateDoc(doc(viewerDb, 'notifications', 'notif-1'), { read: true }));
  });

  it('treats an unknown forged role claim as a non-staff user with no special access', async () => {
    const db = dbFor('forged', claims.forgedRole);
    await assertFails(getDoc(doc(db, 'users', VIEWER_1)));
    await assertSucceeds(getDoc(doc(db, 'users', 'forged')));
    await assertFails(getDoc(doc(db, 'bookings', 'bk-1')));
    await assertFails(getDoc(doc(db, 'documents', 'doc-1')));
    await assertFails(getDoc(doc(db, 'auditLogs', 'audit-1')));
    await assertFails(getDoc(doc(db, 'contactMessages', 'msg-1')));
    await assertFails(getDoc(doc(db, 'systemSettings', 'general')));
    await assertFails(getDoc(doc(db, 'parkingSlots', 'slot-deactivated')));
    await assertFails(updateDoc(doc(db, 'parkingSlots', 'slot-active'), { status: 'reserved' }));
  });

  it('does not treat an editor claim as admin', async () => {
    const db = editor();
    await assertFails(getDoc(doc(db, 'auditLogs', 'audit-1')));
    await assertFails(getDoc(doc(db, 'contactMessages', 'msg-1')));
  });
});

// ── Unknown collections ──────────────────────────────────────────────────────

describe('catch-all deny', () => {
  it('blocks reads and writes to collections without explicit rules', async () => {
    for (const db of [admin(), developer(), viewer1()]) {
      await assertFails(setDoc(doc(db, 'randomStuff', 'x'), { hello: 'world' }));
      await assertFails(getDoc(doc(db, 'randomStuff', 'x')));
    }
  });
});

void seed;
