/**
 * Indoor parking wayfinding (pure, unit-testable).
 *
 * Mirrored verbatim in `src/lib/wayfinding.ts` so both TS projects stay
 * self-contained; a unit test asserts the graph sanitiser never drifts.
 *
 * Routes are planned on the graph of connections an administrator has
 * configured (corridors, ramps, lifts, stairs). The planner can only traverse
 * those edges - it never invents a route through a wall or an inaccessible
 * area - and returns an explicit unavailable state when the geometry is
 * insufficient.
 */

export type NavNodeKind = 'landmark' | 'junction' | 'bay' | 'ramp' | 'entrance';

export interface NavNode {
  id: string;
  x: number;
  z: number;
  /** Basement level index (0 = ground floor, basements negative). */
  level: number;
  kind: NavNodeKind;
  label?: string;
  /** Restricted areas are excluded from routes. */
  accessible?: boolean;
}

export type NavEdgeKind = 'corridor' | 'ramp' | 'lift' | 'stairs';

export interface NavEdge {
  from: string;
  to: string;
  kind: NavEdgeKind;
  /** Closed/maintenance edges are never used. */
  blocked?: boolean;
}

export interface NavGraph {
  nodes: NavNode[];
  edges: NavEdge[];
}

export type RouteFailure = 'start_not_found' | 'destination_not_found' | 'no_route' | 'insufficient_geometry';

export type RouteResult =
  | { ok: true; path: string[]; distanceM: number; directions: string[]; levelsCrossed: number }
  | { ok: false; reason: RouteFailure };

/** Extra walking cost for changing one basement level (ramp/lift/stairs). */
const LEVEL_CHANGE_PENALTY_M = 8;

function distance(a: NavNode, b: NavNode): number {
  const planar = Math.hypot(b.x - a.x, b.z - a.z);
  const levels = Math.abs(b.level - a.level);
  return planar + levels * LEVEL_CHANGE_PENALTY_M;
}

function compass(dx: number, dz: number): string {
  const angle = (Math.atan2(dz, dx) * 180) / Math.PI;
  if (angle >= -45 && angle < 45) return 'east';
  if (angle >= 45 && angle < 135) return 'south';
  if (angle >= -135 && angle < -45) return 'north';
  return 'west';
}

const LEVEL_LABEL = (level: number): string => (level >= 0 ? 'ground level' : `basement ${Math.abs(level)}`);

/**
 * Shortest accessible route between two nodes (Dijkstra). Undirected edges.
 * Returns `insufficient_geometry` when there is nothing to route on, and
 * `no_route` when configured connections do not join the two points.
 */
export function planRoute(graph: NavGraph, startId: string, destinationId: string): RouteResult {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]));
  const start = nodeById.get(startId);
  if (!start) return { ok: false, reason: 'start_not_found' };
  const destination = nodeById.get(destinationId);
  if (!destination) return { ok: false, reason: 'destination_not_found' };
  if (startId === destinationId) return { ok: true, path: [startId], distanceM: 0, directions: ['You are already at the destination.'], levelsCrossed: 0 };
  if (graph.nodes.length < 2 || graph.edges.length === 0) return { ok: false, reason: 'insufficient_geometry' };

  const adjacency = new Map<string, { to: string; weight: number; kind: NavEdgeKind }[]>();
  for (const edge of graph.edges) {
    if (edge.blocked) continue;
    const a = nodeById.get(edge.from);
    const b = nodeById.get(edge.to);
    if (!a || !b) continue;
    if (a.accessible === false || b.accessible === false) continue;
    const weight = distance(a, b);
    adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), { to: edge.to, weight, kind: edge.kind }]);
    adjacency.set(edge.to, [...(adjacency.get(edge.to) ?? []), { to: edge.from, weight, kind: edge.kind }]);
  }

  const dist = new Map<string, number>([[startId, 0]]);
  const prev = new Map<string, { from: string; kind: NavEdgeKind }>();
  const visited = new Set<string>();
  const frontier: string[] = [startId];

  while (frontier.length > 0) {
    frontier.sort((a, b) => (dist.get(a) ?? Infinity) - (dist.get(b) ?? Infinity));
    const current = frontier.shift()!;
    if (visited.has(current)) continue;
    visited.add(current);
    if (current === destinationId) break;
    for (const neighbour of adjacency.get(current) ?? []) {
      if (visited.has(neighbour.to)) continue;
      const candidate = (dist.get(current) ?? Infinity) + neighbour.weight;
      if (candidate < (dist.get(neighbour.to) ?? Infinity)) {
        dist.set(neighbour.to, candidate);
        prev.set(neighbour.to, { from: current, kind: neighbour.kind });
        frontier.push(neighbour.to);
      }
    }
  }

  if (!dist.has(destinationId)) return { ok: false, reason: 'no_route' };

  const path: string[] = [destinationId];
  const kinds: NavEdgeKind[] = [];
  let cursor = destinationId;
  while (cursor !== startId) {
    const step = prev.get(cursor);
    if (!step) return { ok: false, reason: 'no_route' };
    path.unshift(step.from);
    kinds.unshift(step.kind);
    cursor = step.from;
  }

  const directions: string[] = [];
  let levelsCrossed = 0;
  for (let i = 0; i < path.length - 1; i += 1) {
    const a = nodeById.get(path[i])!;
    const b = nodeById.get(path[i + 1])!;
    const kind = kinds[i];
    const metres = Math.round(Math.hypot(b.x - a.x, b.z - a.z));
    if (b.level !== a.level) {
      levelsCrossed += Math.abs(b.level - a.level);
      const by = kind === 'lift' ? 'the lift' : kind === 'stairs' ? 'the stairs' : 'the ramp';
      directions.push(`Take ${by} from ${LEVEL_LABEL(a.level)} to ${LEVEL_LABEL(b.level)}${b.label ? ` (${b.label})` : ''}.`);
    } else if (kind === 'corridor' || kind === 'ramp') {
      directions.push(`Walk ${metres} m ${compass(b.x - a.x, b.z - a.z)}${b.label ? ` towards ${b.label}` : ''}.`);
    } else {
      directions.push(`Continue via ${kind} ${metres} m${b.label ? ` to ${b.label}` : ''}.`);
    }
  }
  directions.push(`Arrive at ${destination.label ?? 'your parking bay'}.`);

  return { ok: true, path, distanceM: Math.round(dist.get(destinationId) ?? 0), directions, levelsCrossed };
}

export const NAV_NODE_KINDS: NavNodeKind[] = ['landmark', 'junction', 'bay', 'ramp', 'entrance'];
export const NAV_EDGE_KINDS: NavEdgeKind[] = ['corridor', 'ramp', 'lift', 'stairs'];

const NODE_ID_RE = /^[A-Za-z0-9_:.-]{1,64}$/;
export const MAX_NAV_NODES = 200;
export const MAX_NAV_EDGES = 400;

export interface SanitisedGraph {
  graph: NavGraph;
  /** Entries that were malformed, duplicated or referenced missing nodes. */
  dropped: number;
}

/**
 * Bounds and cleans an admin-supplied navigation graph. Never invents nodes:
 * dangling edges are dropped, coordinates are clamped to the basement bounds,
 * and unknown kinds are rejected. The server runs the same function before
 * storing anything.
 */
export function sanitizeWayfindingGraph(raw: unknown): SanitisedGraph {
  const record = (raw ?? {}) as Record<string, unknown>;
  const rawNodes = Array.isArray(record.nodes) ? record.nodes : [];
  const rawEdges = Array.isArray(record.edges) ? record.edges : [];
  let dropped = 0;
  const nodes: NavNode[] = [];
  const seen = new Set<string>();
  for (const entry of rawNodes) {
    if (nodes.length >= MAX_NAV_NODES) {
      dropped += 1;
      continue;
    }
    const node = (entry ?? {}) as Record<string, unknown>;
    const id = typeof node.id === 'string' ? node.id.trim() : '';
    const x = Number(node.x);
    const z = Number(node.z);
    const level = Number(node.level ?? 0);
    const kind = node.kind as NavNodeKind;
    if (!NODE_ID_RE.test(id) || seen.has(id) || !Number.isFinite(x) || !Number.isFinite(z) || !NAV_NODE_KINDS.includes(kind)) {
      dropped += 1;
      continue;
    }
    seen.add(id);
    nodes.push({
      id,
      x: Math.round(Math.min(Math.max(x, -10000), 10000) * 100) / 100,
      z: Math.round(Math.min(Math.max(z, -10000), 10000) * 100) / 100,
      level: Math.min(Math.max(Math.trunc(Number.isFinite(level) ? level : 0), -10), 10),
      kind,
      ...(typeof node.label === 'string' && node.label.trim() ? { label: node.label.trim().slice(0, 80) } : {}),
      ...(node.accessible === false ? { accessible: false } : {}),
    });
  }
  const edges: NavEdge[] = [];
  const edgeKeys = new Set<string>();
  for (const entry of rawEdges) {
    if (edges.length >= MAX_NAV_EDGES) {
      dropped += 1;
      continue;
    }
    const edge = (entry ?? {}) as Record<string, unknown>;
    const from = typeof edge.from === 'string' ? edge.from.trim() : '';
    const to = typeof edge.to === 'string' ? edge.to.trim() : '';
    const kind = edge.kind as NavEdgeKind;
    const key = [from, to].sort().join('|') + `|${kind}`;
    if (!seen.has(from) || !seen.has(to) || from === to || !NAV_EDGE_KINDS.includes(kind) || edgeKeys.has(key)) {
      dropped += 1;
      continue;
    }
    edgeKeys.add(key);
    edges.push({ from, to, kind, ...(edge.blocked === true ? { blocked: true } : {}) });
  }
  return { graph: { nodes, edges }, dropped };
}

export interface GridBay {
  id: string;
  label?: string;
  row: number;
  col: number;
  /** Position in metres on the floor plan. */
  x: number;
  z: number;
}

export interface GridNavOptions {
  /** How far the left-hand aisle sits from the first bay, in metres. */
  aisleOffsetM?: number;
  entranceLabel?: string;
  entranceKind?: 'landmark' | 'entrance';
}

/**
 * Derives a walkable graph from a parking grid: every bay connects to the
 * aisle for its row, aisles connect along a left-hand spine, and the entrance
 * connects to the nearest aisle. It only uses positions the caller provides,
 * so the route follows real aisles between rows - never through a bay.
 */
export function buildGridNavGraph(bays: GridBay[], options: GridNavOptions = {}): NavGraph {
  const aisleOffset = options.aisleOffsetM ?? 1.2;
  if (bays.length === 0) return { nodes: [], edges: [] };

  const nodes: NavNode[] = [];
  const edges: NavEdge[] = [];
  const rows = [...new Set(bays.map((bay) => bay.row))].sort((a, b) => a - b);
  const minX = Math.min(...bays.map((bay) => bay.x));

  for (const row of rows) {
    const rowBays = bays.filter((bay) => bay.row === row);
    const aisleZ = rowBays.reduce((sum, bay) => sum + bay.z, 0) / rowBays.length;
    const aisleId = `aisle-${row}`;
    nodes.push({ id: aisleId, x: minX - aisleOffset, z: aisleZ, level: 0, kind: 'junction', label: `Aisle ${row}` });
    for (const bay of rowBays) {
      nodes.push({ id: bay.id, x: bay.x, z: bay.z, level: 0, kind: 'bay', label: bay.label ?? bay.id });
      edges.push({ from: bay.id, to: aisleId, kind: 'corridor' });
    }
  }
  for (let i = 0; i < rows.length - 1; i += 1) {
    edges.push({ from: `aisle-${rows[i]}`, to: `aisle-${rows[i + 1]}`, kind: 'corridor' });
  }

  const firstAisle = nodes.find((node) => node.id === `aisle-${rows[0]}`);
  if (firstAisle) {
    const entranceZ = Math.min(...bays.map((bay) => bay.z)) - 4;
    nodes.push({
      id: 'entrance',
      x: firstAisle.x,
      z: Math.min(entranceZ, firstAisle.z - 1),
      level: 0,
      kind: options.entranceKind ?? 'landmark',
      label: options.entranceLabel ?? 'Lift / entrance',
    });
    edges.push({ from: 'entrance', to: `aisle-${rows[0]}`, kind: 'corridor' });
  }

  return { nodes, edges };
}

/** Graph completeness check used by the admin configuration UI. */
export function graphIssues(graph: NavGraph): string[] {
  const issues: string[] = [];
  const ids = new Set(graph.nodes.map((node) => node.id));
  if (!graph.nodes.some((node) => node.kind === 'landmark')) issues.push('Add at least one start point (lift, stairs or entrance).');
  if (!graph.nodes.some((node) => node.kind === 'bay')) issues.push('Add parking bay destinations.');
  for (const edge of graph.edges) {
    if (!ids.has(edge.from) || !ids.has(edge.to)) issues.push(`Connection ${edge.from} → ${edge.to} references a missing point.`);
    if (edge.from === edge.to) issues.push(`Connection ${edge.from} points at itself.`);
  }
  if (graph.nodes.length > 0 && graph.edges.length === 0) issues.push('No connections configured yet - routing is unavailable.');
  return [...new Set(issues)];
}
