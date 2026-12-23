import { describe, expect, it } from 'vitest';
import { buildGridNavGraph, graphIssues, planRoute, type GridBay, type NavGraph } from '../../src/lib/wayfinding';

const node = (id: string, x: number, z: number, level = 0, over: object = {}) => ({ id, x, z, level, kind: 'junction' as const, ...over });

const graph: NavGraph = {
  nodes: [
    node('lift-d', 0, 0, 0, { kind: 'landmark', label: 'Lift D' }),
    node('j1', 10, 0),
    node('j2', 10, 20),
    node('a-104', 12, 24, 0, { kind: 'bay', label: 'A-104' }),
    node('ramp', 30, 0),
    node('b-lift', 30, 0, -1, { kind: 'landmark', label: 'B2 Lift' }),
    node('b-j1', 30, 15, -1),
    node('b-201', 33, 18, -1, { kind: 'bay', label: 'B2-201' }),
    node('isolated', 99, 99),
    node('restricted', 5, 5, 0, { accessible: false }),
  ],
  edges: [
    { from: 'lift-d', to: 'j1', kind: 'corridor' },
    { from: 'j1', to: 'j2', kind: 'corridor' },
    { from: 'j2', to: 'a-104', kind: 'corridor' },
    { from: 'j1', to: 'ramp', kind: 'ramp' },
    { from: 'ramp', to: 'b-lift', kind: 'ramp' },
    { from: 'b-lift', to: 'b-j1', kind: 'corridor' },
    { from: 'b-j1', to: 'b-201', kind: 'corridor' },
    { from: 'lift-d', to: 'restricted', kind: 'corridor' },
  ],
};

describe('wayfinding routes', () => {
  it('finds a route to a bay with turn-by-turn directions', () => {
    const result = planRoute(graph, 'lift-d', 'a-104');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path).toEqual(['lift-d', 'j1', 'j2', 'a-104']);
    expect(result.distanceM).toBeGreaterThan(30);
    expect(result.directions.join(' ')).toMatch(/Walk \d+ m south towards A-104/);
    expect(result.directions.at(-1)).toBe('Arrive at A-104.');
  });

  it('navigates between basement levels via the ramp', () => {
    const result = planRoute(graph, 'lift-d', 'b-201');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.levelsCrossed).toBe(1);
    expect(result.directions.join(' ')).toMatch(/Take the ramp from ground level to basement 1/);
  });

  it('never routes through blocked edges or restricted nodes', () => {
    const blocked: NavGraph = { ...graph, edges: graph.edges.map((e) => (e.from === 'j1' && e.to === 'j2' ? { ...e, blocked: true } : e)) };
    expect(planRoute(blocked, 'lift-d', 'a-104')).toEqual({ ok: false, reason: 'no_route' });
    expect(planRoute(graph, 'lift-d', 'restricted')).toEqual({ ok: false, reason: 'no_route' });
  });

  it('reports missing or disconnected targets explicitly', () => {
    expect(planRoute(graph, 'nope', 'a-104')).toEqual({ ok: false, reason: 'start_not_found' });
    expect(planRoute(graph, 'lift-d', 'nope')).toEqual({ ok: false, reason: 'destination_not_found' });
    expect(planRoute(graph, 'lift-d', 'isolated')).toEqual({ ok: false, reason: 'no_route' });
    expect(planRoute({ nodes: [node('only', 0, 0)], edges: [] }, 'only', 'only')).toMatchObject({ ok: true, path: ['only'] });
    expect(planRoute({ nodes: [], edges: [] }, 'a', 'b')).toEqual({ ok: false, reason: 'start_not_found' });
  });

  it('prefers the shorter path when alternatives exist', () => {
    const short: NavGraph = {
      nodes: [node('s', 0, 0), node('long', 50, 0), node('short', 2, 0), node('d', 10, 0)],
      edges: [
        { from: 's', to: 'long', kind: 'corridor' },
        { from: 'long', to: 'd', kind: 'corridor' },
        { from: 's', to: 'short', kind: 'corridor' },
        { from: 'short', to: 'd', kind: 'corridor' },
      ],
    };
    const result = planRoute(short, 's', 'd');
    expect(result.ok && result.path).toEqual(['s', 'short', 'd']);
  });
});

describe('grid wayfinding graph', () => {
  const bay = (id: string, row: number, col: number): GridBay => ({ id, label: id.toUpperCase(), row, col, x: (col - 1) * 5.5 + 2.75, z: (row - 1) * 3.9 + 1.9 });

  it('connects every bay to its row aisle and the entrance to the spine', () => {
    const graph = buildGridNavGraph([bay('a-101', 1, 1), bay('a-102', 1, 2), bay('a-201', 2, 1)]);
    expect(graphIssues(graph)).toEqual([]);
    expect(graph.nodes.filter((node) => node.kind === 'bay')).toHaveLength(3);
    expect(graph.nodes.find((node) => node.id === 'entrance')?.label).toBe('Lift / entrance');
    // Each bay is one corridor hop from its aisle.
    expect(graph.edges.filter((edge) => edge.from.startsWith('a-'))).toHaveLength(3);
    expect(graph.edges).toEqual(
      expect.arrayContaining([
        { from: 'aisle-1', to: 'aisle-2', kind: 'corridor' },
        { from: 'entrance', to: 'aisle-1', kind: 'corridor' },
      ]),
    );
  });

  it('plans a route from the entrance to a far bay without crossing bays', () => {
    const graph = buildGridNavGraph([bay('a-101', 1, 1), bay('a-102', 1, 2), bay('a-201', 2, 1), bay('a-202', 2, 2)]);
    const route = planRoute(graph, 'entrance', 'a-202');
    expect(route.ok).toBe(true);
    if (!route.ok) return;
    expect(route.path[0]).toBe('entrance');
    expect(route.path.at(-1)).toBe('a-202');
    // A bay only ever appears as the start or destination of the path.
    const bayIds = new Set(graph.nodes.filter((node) => node.kind === 'bay').map((node) => node.id));
    expect(route.path.slice(1, -1).some((id) => bayIds.has(id))).toBe(false);
    expect(route.directions.at(-1)).toBe('Arrive at A-202.');
  });

  it('returns an empty graph when there is nothing to route on', () => {
    expect(buildGridNavGraph([])).toEqual({ nodes: [], edges: [] });
  });
});

describe('graph completeness', () => {
  it('reports missing landmarks, bays, dangling edges and no connections', () => {
    const issues = graphIssues({
      nodes: [node('x', 0, 0)],
      edges: [{ from: 'x', to: 'missing', kind: 'corridor' }],
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        'Add at least one start point (lift, stairs or entrance).',
        'Add parking bay destinations.',
        'Connection x → missing references a missing point.',
      ]),
    );
    expect(graphIssues({ nodes: [node('x', 0, 0)], edges: [] })).toContain('No connections configured yet - routing is unavailable.');
    expect(graphIssues(graph)).toEqual([]);
  });
});
