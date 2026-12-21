import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { deleteFile } from './blobStore';
import { defineCallable } from './https';
import { requestContext, requirePermission } from './guards';
import { buildAuditEntry, newAuditRef } from './audit';
import {
  asRecord,
  optionalEnum,
  optionalNumber,
  requireEnum,
  requireId,
  requireString,
} from './validate';
import { alreadyExists, failedPrecondition, notFound } from './errors';
import type { BasementDoc, BlockDoc, ProjectDoc } from './types';

type CatalogType = 'project' | 'block' | 'basement';
const COLLECTION: Record<CatalogType, string> = {
  project: 'projects',
  block: 'blocks',
  basement: 'basements',
};
const STATUSES = ['active', 'inactive'] as const;
const CODE_PATTERN = /^[A-Z0-9][A-Z0-9-]{1,11}$/;

// ── Public catalog (used by registration + availability wizard) ─────────────

export interface PublicCatalogBasement {
  id: string;
  name: string;
  code: string;
  level: number;
  description: string;
}
export interface PublicCatalogBlock {
  id: string;
  name: string;
  code: string;
  description: string;
  basements: PublicCatalogBasement[];
}
export interface PublicCatalogProject {
  id: string;
  name: string;
  code: string;
  description: string;
  address: string;
  city: string;
  blocks: PublicCatalogBlock[];
}

export const getPublicCatalog = defineCallable<unknown, PublicCatalogProject[]>(
  { region: REGION, consumeAppCheckToken: false },
  async () => {
    const [projectsSnap, blocksSnap, basementsSnap] = await Promise.all([
      db.collection('projects').where('status', '==', 'active').get(),
      db.collection('blocks').where('status', '==', 'active').get(),
      db.collection('basements').where('status', '==', 'active').get(),
    ]);

    const blocksByProject = new Map<string, BlockDoc[]>();
    for (const doc of blocksSnap.docs) {
      const block = doc.data() as BlockDoc;
      const list = blocksByProject.get(block.projectId) ?? [];
      list.push(block);
      blocksByProject.set(block.projectId, list);
    }
    const basementsByBlock = new Map<string, BasementDoc[]>();
    for (const doc of basementsSnap.docs) {
      const basement = doc.data() as BasementDoc;
      const list = basementsByBlock.get(basement.blockId) ?? [];
      list.push(basement);
      basementsByBlock.set(basement.blockId, list);
    }

    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

    return projectsSnap.docs
      .map((doc) => doc.data() as ProjectDoc)
      .sort(byName)
      .map((project) => ({
        id: project.id,
        name: project.name,
        code: project.code,
        description: project.description ?? '',
        address: project.address ?? '',
        city: project.city ?? '',
        parkingPolicy: project.parkingPolicy?.bhkEntitlements ?? null,
        blocks: (blocksByProject.get(project.id) ?? []).sort(byName).map((block) => ({
          id: block.id,
          name: block.name,
          code: block.code,
          description: block.description ?? '',
          basements: (basementsByBlock.get(block.id) ?? []).sort((a, b) => b.level - a.level).map((basement) => ({
            id: basement.id,
            name: basement.name,
            code: basement.code,
            level: basement.level ?? -1,
            description: basement.description ?? '',
          })),
        })),
      }))
      .filter((project) => project.blocks.length > 0);
  },
);

// ── Internal helpers ────────────────────────────────────────────────────────

async function assertCodeAvailable(
  type: CatalogType,
  code: string,
  scope: { projectId?: string; blockId?: string },
  excludeId?: string,
): Promise<void> {
  let query = db.collection(COLLECTION[type]).where('code', '==', code);
  if (type === 'block') query = query.where('projectId', '==', scope.projectId);
  if (type === 'basement') query = query.where('blockId', '==', scope.blockId);
  const snap = await query.limit(2).get();
  const conflict = snap.docs.find((doc) => doc.id !== excludeId);
  if (conflict) {
    const label = type === 'project' ? 'Project code' : type === 'block' ? 'Block code' : 'Basement code';
    throw alreadyExists(`${label} "${code}" is already in use. Please choose a different code.`);
  }
}

// ── saveCatalogNode ─────────────────────────────────────────────────────────

interface SaveCatalogPayload {
  type: CatalogType;
  id?: string;
  data: Record<string, unknown>;
}

export const saveCatalogNode = defineCallable<SaveCatalogPayload, { id: string; message: string }>(
  { region: REGION },
  async (request) => {
    const payload = asRecord(request.data);
    const type = requireEnum(payload.type, 'Node type', ['project', 'block', 'basement'] as const);
    const permission =
    type === 'project' ? 'projects.manage' : type === 'block' ? 'blocks.manage' : 'basements.manage';
    const actor = await requirePermission(request, permission);
    const input = asRecord(payload.data, 'Node data');
    const id = payload.id ? requireId(payload.id, 'Record id') : undefined;
    const now = Timestamp.now();

    if (type === 'project') {
      const name = requireString(input.name, 'Project name', { min: 2, max: 80 });
      const code = requireString(input.code, 'Project code', {
        min: 2,
        max: 12,
        pattern: CODE_PATTERN,
        patternMessage: 'Project code must be 2–12 characters using uppercase letters, numbers or hyphens.',
      });
      const description = requireString(input.description ?? '', 'Description', { min: 0, max: 400 });
      const address = requireString(input.address ?? '', 'Address', { min: 0, max: 200 });
      const city = requireString(input.city ?? '', 'City', { min: 0, max: 60 });
      const status = optionalEnum(input.status, 'Status', STATUSES) ?? 'active';

      await assertCodeAvailable('project', code, {}, id);
      const ref = id ? db.collection('projects').doc(id) : db.collection('projects').doc();
      const existing = id ? (await ref.get()).data() as ProjectDoc | undefined : undefined;
      if (id && !existing) throw notFound('Project not found.');

      const data: Record<string, unknown> = {
        id: ref.id,
        name,
        code,
        description,
        address,
        city,
        status,
        createdAt: existing?.createdAt ?? now,
        createdBy: existing?.createdBy ?? actor.uid,
        updatedAt: now,
        updatedBy: actor.uid,
      };
      const auditRef = newAuditRef();
      const batch = db.batch();
      batch.set(ref, data);
      batch.set(
        auditRef,
        buildAuditEntry({
          actor,
          action: id ? 'project.updated' : 'project.created',
          entityType: 'project',
          entityId: ref.id,
          projectId: ref.id,
          summary: `${id ? 'Updated' : 'Created'} project "${name}" (${code})`,
          metadata: { code, status, changes: id ? { name, code, status } : undefined },
          request: requestContext(request),
        }),
      );
      await batch.commit();
      return { id: ref.id, message: `Project "${name}" ${id ? 'updated' : 'created'} successfully.` };
    }

    if (type === 'block') {
      const projectId = requireId(input.projectId, 'Project');
      const name = requireString(input.name, 'Block name', { min: 1, max: 60 });
      const code = requireString(input.code, 'Block code', {
        min: 1,
        max: 10,
        pattern: CODE_PATTERN,
        patternMessage: 'Block code must be 2–10 characters using uppercase letters, numbers or hyphens.',
      });
      const description = requireString(input.description ?? '', 'Description', { min: 0, max: 300 });
      const status = optionalEnum(input.status, 'Status', STATUSES) ?? 'active';

      const projectSnap = await db.collection('projects').doc(projectId).get();
      if (!projectSnap.exists) throw notFound('The selected project no longer exists.');
      await assertCodeAvailable('block', code, { projectId }, id);

      const ref = id ? db.collection('blocks').doc(id) : db.collection('blocks').doc();
      const existing = id ? (await ref.get()).data() as BlockDoc | undefined : undefined;
      if (id && !existing) throw notFound('Block not found.');
      if (existing && existing.projectId !== projectId) {
        throw failedPrecondition('A block cannot be moved to a different project.');
      }
      const data: Record<string, unknown> = {
        id: ref.id,
        projectId,
        name,
        code,
        description,
        status,
        createdAt: existing?.createdAt ?? now,
        createdBy: existing?.createdBy ?? actor.uid,
        updatedAt: now,
        updatedBy: actor.uid,
      };
      const auditRef = newAuditRef();
      const batch = db.batch();
      batch.set(ref, data);
      batch.set(
        auditRef,
        buildAuditEntry({
          actor,
          action: id ? 'block.updated' : 'block.created',
          entityType: 'block',
          entityId: ref.id,
          projectId,
          summary: `${id ? 'Updated' : 'Created'} block "${name}" (${code})`,
          metadata: { projectId, code, status },
          request: requestContext(request),
        }),
      );
      await batch.commit();
      return { id: ref.id, message: `Block "${name}" ${id ? 'updated' : 'created'} successfully.` };
    }

    // basement
    const projectId = requireId(input.projectId, 'Project');
    const blockId = requireId(input.blockId, 'Block');
    const name = requireString(input.name, 'Basement name', { min: 1, max: 60 });
    const code = requireString(input.code, 'Basement code', {
      min: 1,
      max: 8,
      pattern: CODE_PATTERN,
      patternMessage: 'Basement code must be 2–8 characters using uppercase letters, numbers or hyphens.',
    });
    const level = optionalNumber(input.level, 'Level', { min: -5, max: 5, integer: true }) ?? -1;
    const capacityInput = optionalNumber(input.capacity, 'Parking capacity', { min: 0, max: 10000, integer: true });
    const description = requireString(input.description ?? '', 'Description', { min: 0, max: 300 });
    const status = optionalEnum(input.status, 'Status', STATUSES) ?? 'active';

    const blockSnap = await db.collection('blocks').doc(blockId).get();
    const block = blockSnap.data() as BlockDoc | undefined;
    if (!block || block.projectId !== projectId) throw notFound('The selected block was not found in this project.');
    await assertCodeAvailable('basement', code, { blockId }, id);

    const ref = id ? db.collection('basements').doc(id) : db.collection('basements').doc();
    const existing = id ? (await ref.get()).data() as BasementDoc | undefined : undefined;
    if (id && !existing) throw notFound('Basement not found.');
    if (existing && (existing.projectId !== projectId || existing.blockId !== blockId)) {
      throw failedPrecondition('A basement cannot be moved to a different block.');
    }
    const capacity = capacityInput ?? existing?.capacity ?? null;
    const data: Record<string, unknown> = {
      id: ref.id,
      projectId,
      blockId,
      name,
      code,
      level,
      capacity,
      description,
      status,
      layoutReference: existing?.layoutReference ?? null,
      createdAt: existing?.createdAt ?? now,
      createdBy: existing?.createdBy ?? actor.uid,
      updatedAt: now,
      updatedBy: actor.uid,
    };
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.set(ref, data);
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: id ? 'basement.updated' : 'basement.created',
        entityType: 'basement',
        entityId: ref.id,
        projectId,
        summary: `${id ? 'Updated' : 'Created'} basement "${name}" (${code}) in block "${block.name}"`,
        metadata: { projectId, blockId, code, level, capacity, status },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { id: ref.id, message: `Basement "${name}" ${id ? 'updated' : 'created'} successfully.` };
  },
);

// ── deleteCatalogNode (only when empty) ─────────────────────────────────────

export const deleteCatalogNode = defineCallable<{ type: CatalogType; id: string }, { message: string }>(
  { region: REGION },
  async (request) => {
    const payload = asRecord(request.data);
    const type = requireEnum(payload.type, 'Node type', ['project', 'block', 'basement'] as const);
    const id = requireId(payload.id, 'Record id');
    const actor = await requirePermission(
    request,
    type === 'project' ? 'projects.delete' : type === 'block' ? 'blocks.delete' : 'basements.delete',
  );

    const ref = db.collection(COLLECTION[type]).doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw notFound('The record no longer exists.');
    const record = snap.data() as ProjectDoc | BlockDoc | BasementDoc;

    // Safety: refuse to delete anything that still has dependants.
    if (type === 'project') {
      const blocks = await db.collection('blocks').where('projectId', '==', id).limit(1).get();
      if (!blocks.empty) {
        throw failedPrecondition('This project still has blocks. Remove them first or set the project to inactive.');
      }
    }
    if (type === 'block') {
      const [basements, slots] = await Promise.all([
        db.collection('basements').where('blockId', '==', id).limit(1).get(),
        db.collection('parkingSlots').where('blockId', '==', id).limit(1).get(),
      ]);
      if (!basements.empty || !slots.empty) {
        throw failedPrecondition('This block still has basements or parking slots. Set it to inactive instead.');
      }
    }
    if (type === 'basement') {
      const slots = await db.collection('parkingSlots').where('basementId', '==', id).limit(1).get();
      if (!slots.empty) {
        throw failedPrecondition('This basement still has parking slots. Remove or move them first.');
      }
      const basement = record as BasementDoc;
      if (basement.layoutReference?.path) {
        await deleteFile(basement.layoutReference.path, basement.layoutReference.storageProvider).catch(() => undefined);
      }
    }

    const label = 'name' in record ? record.name : id;
    const projectId = type === 'project' ? id : (record as BlockDoc).projectId;
    const auditRef = newAuditRef();
    const batch = db.batch();
    batch.delete(ref);
    batch.set(
      auditRef,
      buildAuditEntry({
        actor,
        action: `${type}.deleted`,
        entityType: type,
        entityId: id,
        projectId,
        summary: `Deleted ${type} "${label}"`,
        metadata: { id, type },
        request: requestContext(request),
      }),
    );
    await batch.commit();
    return { message: `${type[0].toUpperCase() + type.slice(1)} "${label}" deleted.` };
  },
);

