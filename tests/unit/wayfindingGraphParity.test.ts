import { describe, expect, it } from 'vitest';
import * as client from '@/lib/wayfinding';
import * as server from '../../functions/src/wayfindingGraph';

/**
 * The navigation graph sanitiser is duplicated so the admin editor (client)
 * and the save callable (server) validate identically. This test keeps the
 * copies in lock-step.
 */

const bigNodes = Array.from({ length: 260 }, (_, index) => ({
  id: `node-${index}`,
  x: index,
  z: index * 2,
  level: 0,
  kind: index % 5 === 0 ? 'bay' : 'junction',
}));

const fixtures: unknown[] = [
  null,
  undefined,
  {},
  { nodes: [], edges: [] },
  {
    nodes: [
      { id: 'lift', x: 0, z: 0, level: 0, kind: 'landmark', label: 'Lift' },
      { id: 'b1', x: 10, z: 4, level: 0, kind: 'bay', label: ' A-101 ' },
      { id: 'b1', x: 99, z: 99, level: 0, kind: 'bay' },
    ],
    edges: [
      { from: 'lift', to: 'b1', kind: 'corridor' },
      { from: 'lift', to: 'missing', kind: 'corridor' },
      { from: 'lift', to: 'lift', kind: 'ramp' },
      { from: 'lift', to: 'b1', kind: 'corridor', blocked: true },
    ],
  },
  {
    nodes: [
      { id: 'bad id!', x: 0, z: 0, kind: 'bay' },
      { id: 'n1', x: 'oops', z: 0, kind: 'junction' },
      { id: 'n2', x: 99999, z: -99999, level: 42, kind: 'nope' },
      { id: 'n3', x: 1.234, z: 2.345, level: -42, kind: 'entrance', accessible: false },
    ],
    edges: [{ from: 'n3', to: 'n3', kind: 'corridor' }],
  },
  { nodes: bigNodes, edges: Array.from({ length: 420 }, (_, index) => ({ from: `node-${index % 260}`, to: `node-${(index + 1) % 260}`, kind: 'corridor' })) },
];

describe('wayfinding graph parity', () => {
  it('sanitises identically on the client and the server', () => {
    for (const fixture of fixtures) {
      expect(client.sanitizeWayfindingGraph(fixture)).toEqual(server.sanitizeWayfindingGraph(fixture));
    }
  });

  it('caps runaway graphs', () => {
    const { graph, dropped } = client.sanitizeWayfindingGraph({ nodes: bigNodes, edges: [] });
    expect(graph.nodes).toHaveLength(client.MAX_NAV_NODES);
    expect(dropped).toBe(260 - client.MAX_NAV_NODES);
  });
});
