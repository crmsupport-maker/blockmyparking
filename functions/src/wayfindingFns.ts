import { REGION } from './config';
import { db, Timestamp } from './firebase';
import { defineCallable } from './https';
import { getActor, requirePermission } from './guards';
import { asRecord, requireId } from './validate';
import { badRequest, notFound } from './errors';
import { graphIssues, sanitizeWayfindingGraph } from './wayfindingGraph';
import type { BasementDoc } from './types';

/**
 * Indoor wayfinding configuration & resident map data.
 *
 * The graph itself is stored on the basement document (readable by signed-in
 * clients under the existing basement rules); only staff holding
 * `parking_layouts.manage` can write it, through this callable. Residents get
 * the published reconstruction through `getBasementMap`, scoped to their own
 * project and block.
 */

export const saveWayfindingGraph = defineCallable<
  { basementId: string; graph: unknown },
  { nodes: number; edges: number; message: string }
>({ region: REGION }, async (request) => {
  const actor = await requirePermission(request, 'parking_layouts.manage');
  const payload = asRecord(request.data);
  const basementId = requireId(payload.basementId, 'Basement id');
  const ref = db.collection('basements').doc(basementId);
  const snap = await ref.get();
  if (!snap.exists) throw notFound('Basement not found.');
  const now = Timestamp.now();

  if (payload.graph === null) {
    await ref.set({ wayfinding: null, updatedAt: now, updatedBy: actor.uid }, { merge: true });
    return { nodes: 0, edges: 0, message: 'Navigation configuration cleared.' };
  }

  const { graph, dropped } = sanitizeWayfindingGraph(payload.graph);
  if (graph.nodes.length === 0) throw badRequest('Add at least one navigation point, or clear the configuration.');
  const issues = graphIssues(graph);
  if (issues.length > 0) throw badRequest(issues.join(' '));

  await ref.set(
    {
      wayfinding: { ...graph, updatedAt: now, updatedBy: actor.uid, updatedByName: actor.name },
      updatedAt: now,
      updatedBy: actor.uid,
    },
    { merge: true },
  );
  return {
    nodes: graph.nodes.length,
    edges: graph.edges.length,
    message: `Navigation saved${dropped > 0 ? ` (${dropped} invalid ${dropped === 1 ? 'entry' : 'entries'} ignored)` : ''}.`,
  };
});

export interface BasementMap {
  basementName: string;
  levels: unknown[];
  ramps: unknown[];
  /** Admin-configured navigation graph (null until configured). */
  wayfinding: BasementDoc['wayfinding'] | null;
}

/** Published reconstruction for the resident 3D map (own project/block only). */
export const getBasementMap = defineCallable<{ basementId: string }, BasementMap | null>(
  { region: REGION, timeoutSeconds: 30 },
  async (request) => {
    const actor = await getActor(request);
    const payload = asRecord(request.data);
    const basementId = requireId(payload.basementId, 'Basement id');
    const snap = await db.collection('basements').doc(basementId).get();
    if (!snap.exists) throw notFound('Basement not found.');
    const basement = snap.data() as BasementDoc;
    if (
      actor.role === 'viewer' &&
      (basement.projectId !== actor.profile.projectId || basement.blockId !== actor.profile.blockId)
    ) {
      throw notFound('Basement not found.');
    }
    const importId = basement.layoutReconstruction?.importId;
    if (!importId) return null;
    const importSnap = await db.collection('layoutImports').doc(importId).get();
    if (!importSnap.exists) return null;
    const record = importSnap.data() as { status?: string; levels?: unknown[]; ramps?: unknown[] };
    if (record.status !== 'published') return null;
    return {
      basementName: basement.name,
      levels: record.levels ?? [],
      ramps: record.ramps ?? [],
      wayfinding: basement.wayfinding ?? null,
    };
  },
);
