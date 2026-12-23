import { useEffect, useMemo, useState } from 'react';
import { Compass, Link2, Plus, Save, Sparkles, Trash2, Unlink } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Alert, Field } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { cn, getErrorMessage } from '@/lib/utils';
import {
  graphIssues,
  NAV_EDGE_KINDS,
  NAV_NODE_KINDS,
  type NavEdge,
  type NavEdgeKind,
  type NavGraph,
  type NavNode,
  type NavNodeKind,
} from '@/lib/wayfinding';
import type { BasementDoc, BasementMap, DetectedBay } from '@/types';

/**
 * Admin navigation configuration for a basement.
 *
 * Nodes and edges are drawn on top of the published reconstruction (top-down),
 * so coordinates match what residents see in the 3D viewer. Clicking the plan
 * adds a node of the chosen kind; edges are made from the lists below. The
 * server re-validates and bounds everything before saving.
 */

const VIEW_W = 560;
const VIEW_H = 340;
const PAD = 26;

const NODE_COLOURS: Record<NavNodeKind, string> = {
  landmark: '#0F1B2D',
  entrance: '#15803D',
  junction: '#64748B',
  bay: '#1E40AF',
  ramp: '#B45309',
};

const NODE_LABELS: Record<NavNodeKind, string> = {
  landmark: 'Landmark (lift, stairs…)',
  entrance: 'Entrance',
  junction: 'Junction',
  bay: 'Parking bay',
  ramp: 'Ramp',
};

export function WayfindingEditor({
  open,
  onOpenChange,
  basement,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  basement: BasementDoc;
}) {
  const toast = useToast();
  const [nodes, setNodes] = useState<NavNode[]>([]);
  const [edges, setEdges] = useState<NavEdge[]>([]);
  const [addKind, setAddKind] = useState<NavNodeKind | 'none'>('none');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [connectFrom, setConnectFrom] = useState('');
  const [connectTo, setConnectTo] = useState('');
  const [connectKind, setConnectKind] = useState<NavEdgeKind>('corridor');
  const [coord, setCoord] = useState({ x: 0, z: 0, kind: 'bay' as NavNodeKind });
  const [saving, setSaving] = useState(false);
  const [map, setMap] = useState<BasementMap | null>(null);
  const [mapLoading, setMapLoading] = useState(false);
  const [activeLevel, setActiveLevel] = useState(0);

  // Load the stored graph once per basement; live edits stay in local state.
  useEffect(() => {
    if (!open) return;
    const stored = basement.wayfinding;
    setNodes((stored?.nodes ?? []) as NavNode[]);
    setEdges((stored?.edges ?? []) as NavEdge[]);
    setSelectedNodeId(null);
    setConnectFrom('');
    setConnectTo('');
    setAddKind('none');
    setActiveLevel(0);
    setMap(null);
    setMapLoading(true);
    api
      .getBasementMap({ basementId: basement.id })
      .then((result) => setMap(result))
      .catch(() => setMap(null))
      .finally(() => setMapLoading(false));
  }, [open, basement.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const levels = map?.levels ?? [];
  const currentLevel = levels[Math.min(activeLevel, Math.max(levels.length - 1, 0))] ?? null;
  const bays: DetectedBay[] = currentLevel?.bays ?? [];

  const bounds = useMemo(() => {
    const xs: number[] = [];
    const zs: number[] = [];
    for (const bay of bays) {
      xs.push(bay.x - bay.width / 2, bay.x + bay.width / 2);
      zs.push(bay.z - bay.depth / 2, bay.z + bay.depth / 2);
    }
    for (const node of nodes) {
      xs.push(node.x);
      zs.push(node.z);
    }
    if (xs.length === 0) {
      xs.push(-10, 10);
      zs.push(-10, 10);
    }
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minZ = Math.min(...zs);
    const maxZ = Math.max(...zs);
    return { minX, maxX, minZ, maxZ, w: Math.max(maxX - minX, 1), h: Math.max(maxZ - minZ, 1) };
  }, [bays, nodes]);

  const scale = Math.min((VIEW_W - PAD * 2) / bounds.w, (VIEW_H - PAD * 2) / bounds.h);
  const toSvg = (x: number, z: number) => ({ x: PAD + (x - bounds.minX) * scale, y: PAD + (z - bounds.minZ) * scale });
  const fromSvg = (sx: number, sy: number) => ({ x: bounds.minX + (sx - PAD) / scale, z: bounds.minZ + (sy - PAD) / scale });

  const nextNodeId = () => {
    const ids = new Set(nodes.map((node) => node.id));
    let index = nodes.length + 1;
    while (ids.has(`n${index}`)) index += 1;
    return `n${index}`;
  };

  const appendNode = (kind: NavNodeKind, x: number, z: number) => {
    const id = nextNodeId();
    setNodes((prev) => [
      ...prev,
      {
        id,
        x: Math.round(x * 100) / 100,
        z: Math.round(z * 100) / 100,
        level: activeLevel,
        kind,
        label: `${NODE_LABELS[kind].split(' ')[0]} ${id}`,
      },
    ]);
    setSelectedNodeId(id);
  };

  const addNodeAt = (x: number, z: number) => {
    if (addKind === 'none') return;
    appendNode(addKind, x, z);
  };

  const suggestBays = () => {
    const existing = new Set(nodes.map((node) => node.id));
    const additions: NavNode[] = bays
      .filter((bay) => bay.label.trim() && !existing.has(`bay-${bay.id}`))
      .map((bay) => ({
        id: `bay-${bay.id}`,
        x: Math.round(bay.x * 100) / 100,
        z: Math.round(bay.z * 100) / 100,
        level: activeLevel,
        kind: 'bay' as const,
        label: bay.label.trim(),
      }));
    if (additions.length === 0) {
      toast.info('Nothing to add', 'No new labelled bays were found on this level.');
      return;
    }
    setNodes((prev) => [...prev, ...additions]);
    toast.success('Bays added', `${additions.length} bay node${additions.length === 1 ? '' : 's'} added from the layout.`);
  };

  const addEntrance = () => {
    const x = bounds.minX - 4;
    const z = (bounds.minZ + bounds.maxZ) / 2;
    const id = nextNodeId();
    setNodes((prev) => [...prev, { id, x, z, level: 0, kind: 'entrance', label: 'Main entrance' }]);
    setSelectedNodeId(id);
  };

  const connect = () => {
    if (!connectFrom || !connectTo || connectFrom === connectTo) {
      toast.info('Choose two different points', 'Pick a start and end point to connect.');
      return;
    }
    setEdges((prev) => [...prev, { from: connectFrom, to: connectTo, kind: connectKind }]);
    setConnectTo('');
  };

  const graph: NavGraph = { nodes, edges };
  const issues = useMemo(() => graphIssues(graph), [nodes, edges]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = async () => {
    setSaving(true);
    try {
      const res = await api.saveWayfindingGraph({ basementId: basement.id, graph: { nodes, edges } });
      toast.success('Navigation saved', res.message);
      onOpenChange(false);
    } catch (err) {
      toast.error('Navigation not saved', getErrorMessage(err, 'Could not save the navigation graph.'));
    } finally {
      setSaving(false);
    }
  };

  const clearAll = async () => {
    setSaving(true);
    try {
      const res = await api.saveWayfindingGraph({ basementId: basement.id, graph: null });
      toast.success('Navigation cleared', res.message);
      setNodes([]);
      setEdges([]);
      onOpenChange(false);
    } catch (err) {
      toast.error('Navigation not cleared', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      title="Wayfinding configuration"
      description={`${basement.name} · place landmarks, bays and the corridors between them.`}
      size="xl"
      footer={
        <>
          <Button variant="ghost" className="mr-auto text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => void clearAll()} disabled={saving} leftIcon={<Unlink className="h-4 w-4" />}>
            Clear navigation
          </Button>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} loading={saving} leftIcon={<Save className="h-4 w-4" />}>
            Save navigation
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.1em] text-ink-300">Add point</span>
          {(['none', ...NAV_NODE_KINDS] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={addKind === kind}
              onClick={() => setAddKind(kind)}
              className={cn(
                'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold transition',
                addKind === kind ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 bg-white text-ink-500 hover:border-ink/25',
              )}
            >
              {kind === 'none' ? 'Select only' : NODE_LABELS[kind]}
            </button>
          ))}
          <span className="ml-auto flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => void suggestBays()} disabled={saving || mapLoading} leftIcon={<Sparkles className="h-3.5 w-3.5" />}>
              Add labelled bays
            </Button>
            <Button size="sm" variant="outline" onClick={addEntrance} disabled={saving} leftIcon={<Plus className="h-3.5 w-3.5" />}>
              Entrance
            </Button>
          </span>
        </div>

        {levels.length > 1 ? (
          <div className="flex flex-wrap gap-1.5">
            {levels.map((level, index) => (
              <button
                key={level.id}
                type="button"
                aria-pressed={activeLevel === index}
                onClick={() => setActiveLevel(index)}
                className={cn(
                  'rounded-md border px-2.5 py-1 text-[11.5px] font-semibold',
                  activeLevel === index ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 bg-white text-ink-500',
                )}
              >
                {level.name}
              </button>
            ))}
          </div>
        ) : null}

        <div className="flex flex-wrap items-start gap-4">
          <div className="min-w-0 flex-1">
            <svg
              viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
              role="img"
              aria-label={`Navigation plan for ${basement.name}. ${nodes.length} points, ${edges.length} connections.`}
              className="w-full cursor-crosshair rounded-md border border-ink/10 bg-[#f2f6fa]"
              onClick={(event) => {
                const rect = event.currentTarget.getBoundingClientRect();
                const sx = (event.clientX - rect.left) * (VIEW_W / rect.width);
                const sy = (event.clientY - rect.top) * (VIEW_H / rect.height);
                const point = fromSvg(sx, sy);
                addNodeAt(point.x, point.z);
              }}
            >
              {bays.map((bay) => {
                const p = toSvg(bay.x, bay.z);
                return (
                  <rect
                    key={bay.id}
                    x={p.x - (bay.width * scale) / 2}
                    y={p.y - (bay.depth * scale) / 2}
                    width={Math.max(bay.width * scale, 3)}
                    height={Math.max(bay.depth * scale, 3)}
                    rx={2}
                    fill="#dbe6f1"
                    stroke="#9fb3c8"
                    strokeWidth={0.8}
                  />
                );
              })}
              {edges.map((edge, index) => {
                const a = nodes.find((node) => node.id === edge.from);
                const b = nodes.find((node) => node.id === edge.to);
                if (!a || !b) return null;
                const pa = toSvg(a.x, a.z);
                const pb = toSvg(b.x, b.z);
                return (
                  <line
                    key={`${edge.from}-${edge.to}-${index}`}
                    x1={pa.x}
                    y1={pa.y}
                    x2={pb.x}
                    y2={pb.y}
                    stroke={edge.blocked ? '#dc2626' : '#475569'}
                    strokeWidth={edge.kind === 'ramp' ? 3 : 2}
                    strokeDasharray={edge.blocked ? '5 4' : edge.kind === 'corridor' ? undefined : '2 3'}
                    opacity={0.75}
                  />
                );
              })}
              {nodes.map((node) => {
                const p = toSvg(node.x, node.z);
                const selected = node.id === selectedNodeId;
                return (
                  <g
                    key={node.id}
                    className="cursor-pointer"
                    onClick={(event) => {
                      event.stopPropagation();
                      setSelectedNodeId(node.id);
                    }}
                  >
                    <circle
                      cx={p.x}
                      cy={p.y}
                      r={selected ? 7 : 5}
                      fill={NODE_COLOURS[node.kind]}
                      stroke={selected ? '#1E40AF' : '#ffffff'}
                      strokeWidth={selected ? 3 : 1.5}
                    />
                    <text x={p.x + 8} y={p.y + 3.5} fontSize={9} fill="#334155" fontWeight={600}>
                      {node.label?.slice(0, 18) ?? node.id}
                    </text>
                  </g>
                );
              })}
            </svg>
            <p className="mt-1.5 text-[11px] text-ink-400">
              {mapLoading
                ? 'Loading the published layout…'
                : currentLevel
                  ? `Top-down plan of ${currentLevel.name}. Click the plan to place the selected point type.`
                  : 'No published reconstruction for this basement yet — coordinates still work, but there is no plan to align with.'}
            </p>
          </div>

          <div className="w-full space-y-3 sm:w-[240px]">
            <div className="rounded-md border border-ink/8 bg-paper/40 p-3">
              <p className="flex items-center gap-1.5 text-[12px] font-bold text-ink">
                <Link2 className="h-3.5 w-3.5 text-brand-600" aria-hidden /> Connect two points
              </p>
              <div className="mt-2 space-y-2">
                <select value={connectFrom} onChange={(event) => setConnectFrom(event.target.value)} className="field-select h-8 text-[12px]" aria-label="Connection start point">
                  <option value="">Start point…</option>
                  {nodes.map((node) => (
                    <option key={node.id} value={node.id}>{node.label ?? node.id}</option>
                  ))}
                </select>
                <select value={connectTo} onChange={(event) => setConnectTo(event.target.value)} className="field-select h-8 text-[12px]" aria-label="Connection end point">
                  <option value="">End point…</option>
                  {nodes.map((node) => (
                    <option key={node.id} value={node.id}>{node.label ?? node.id}</option>
                  ))}
                </select>
                <div className="flex gap-1.5">
                  <select value={connectKind} onChange={(event) => setConnectKind(event.target.value as NavEdgeKind)} className="field-select h-8 flex-1 text-[12px]" aria-label="Connection type">
                    {NAV_EDGE_KINDS.map((kind) => (
                      <option key={kind} value={kind}>{kind}</option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline" onClick={connect} disabled={saving}>Add</Button>
                </div>
              </div>
            </div>

            <div className="rounded-md border border-ink/8 bg-paper/40 p-3">
              <p className="text-[12px] font-bold text-ink">Add point by coordinates</p>
              <p className="mt-0.5 text-[10.5px] text-ink-400">Keyboard-friendly alternative to clicking the plan.</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5">
                <input
                  type="number"
                  step={0.1}
                  value={coord.x}
                  onChange={(event) => setCoord((prev) => ({ ...prev, x: Number(event.target.value || 0) }))}
                  className="field-input h-8 font-mono text-[11.5px]"
                  aria-label="New point X coordinate in metres"
                />
                <input
                  type="number"
                  step={0.1}
                  value={coord.z}
                  onChange={(event) => setCoord((prev) => ({ ...prev, z: Number(event.target.value || 0) }))}
                  className="field-input h-8 font-mono text-[11.5px]"
                  aria-label="New point Z coordinate in metres"
                />
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <select
                  value={coord.kind}
                  onChange={(event) => setCoord((prev) => ({ ...prev, kind: event.target.value as NavNodeKind }))}
                  className="field-select h-8 flex-1 text-[11.5px]"
                  aria-label="New point kind"
                >
                  {NAV_NODE_KINDS.map((kind) => (
                    <option key={kind} value={kind}>{kind}</option>
                  ))}
                </select>
                <Button size="sm" variant="outline" onClick={() => appendNode(coord.kind, coord.x, coord.z)}>Add</Button>
              </div>
            </div>

            <div className="rounded-md border border-ink/8 bg-white px-3 py-2.5 text-[12px]">
              <p className="font-bold text-ink">{nodes.length} points · {edges.length} connections</p>
              <p className="mt-0.5 text-ink-400">
                {nodes.filter((node) => node.kind === 'bay').length} bays, {nodes.filter((node) => node.kind === 'landmark' || node.kind === 'entrance').length} landmarks
              </p>
            </div>
          </div>
        </div>

        {issues.length > 0 ? (
          <Alert tone="warning" title="Navigation needs attention before it can be saved">
            <ul className="list-disc space-y-0.5 pl-4">
              {issues.map((issue) => (
                <li key={issue}>{issue}</li>
              ))}
            </ul>
          </Alert>
        ) : nodes.length > 0 ? (
          <Alert tone="success" title="Navigation is valid">
            Residents can now plan a walk from a landmark to any connected bay.
          </Alert>
        ) : null}

        <div className="grid gap-3 lg:grid-cols-2">
          <section className="rounded-md border border-ink/8">
            <header className="flex items-center justify-between border-b border-ink/8 bg-paper/50 px-3 py-2">
              <p className="text-[12px] font-bold text-ink">Points</p>
              {selectedNodeId ? (
                <button type="button" onClick={() => setSelectedNodeId(null)} className="text-[11px] font-semibold text-ink-400 hover:text-ink">
                  Deselect
                </button>
              ) : null}
            </header>
            <div className="scroll-thin max-h-[240px] divide-y divide-ink/5 overflow-y-auto">
              {nodes.length === 0 ? (
                <p className="px-3 py-4 text-[12px] text-ink-400">No points yet. Place landmarks, bays and an entrance on the plan.</p>
              ) : (
                nodes.map((node) => (
                  <div key={node.id} className={cn('flex items-center gap-2 px-3 py-1.5', node.id === selectedNodeId && 'bg-brand-50')}>
                    <button type="button" onClick={() => setSelectedNodeId(node.id)} className="min-w-0 flex-1 text-left">
                      <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-ink">
                        <span className="h-2 w-2 rounded-full" style={{ background: NODE_COLOURS[node.kind] }} aria-hidden />
                        <span className="truncate">{node.label ?? node.id}</span>
                      </span>
                      <span className="block truncate font-mono text-[10.5px] text-ink-400">
                        {node.id} · {node.kind} · {node.x}, {node.z}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setNodes((prev) => prev.filter((entry) => entry.id !== node.id));
                        setEdges((prev) => prev.filter((edge) => edge.from !== node.id && edge.to !== node.id));
                      }}
                      className="rounded p-1 text-ink-300 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Remove point ${node.label ?? node.id}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>

          <section className="rounded-md border border-ink/8">
            <header className="border-b border-ink/8 bg-paper/50 px-3 py-2">
              <p className="text-[12px] font-bold text-ink">Connections</p>
            </header>
            <div className="scroll-thin max-h-[240px] divide-y divide-ink/5 overflow-y-auto">
              {edges.length === 0 ? (
                <p className="px-3 py-4 text-[12px] text-ink-400">No connections yet. Bays are only reachable when connected to the aisle.</p>
              ) : (
                edges.map((edge, index) => (
                  <div key={`${edge.from}-${edge.to}-${index}`} className="flex items-center gap-2 px-3 py-1.5">
                    <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-600">
                      <span className="font-semibold">{edge.from}</span> ↔ <span className="font-semibold">{edge.to}</span>
                      <span className="ml-1 text-ink-400">({edge.kind})</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => setEdges((prev) => prev.filter((_, i) => i !== index))}
                      className="rounded p-1 text-ink-300 hover:bg-red-50 hover:text-red-600"
                      aria-label={`Remove connection ${edge.from} to ${edge.to}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        {selectedNodeId ? (
          <NodeInspector
            node={nodes.find((node) => node.id === selectedNodeId) ?? null}
            onChange={(next) => setNodes((prev) => prev.map((node) => (node.id === next.id ? next : node)))}
          />
        ) : null}
      </div>
    </Modal>
  );
}

function NodeInspector({ node, onChange }: { node: NavNode | null; onChange: (node: NavNode) => void }) {
  if (!node) return null;
  return (
    <div className="rounded-md border border-brand-200 bg-brand-50/40 p-3.5">
      <p className="mb-2 flex items-center gap-1.5 text-[12px] font-bold text-ink">
        <Compass className="h-3.5 w-3.5 text-brand-600" aria-hidden /> Edit {node.id}
      </p>
      <div className="grid gap-2.5 sm:grid-cols-4">
        <Field label="Label" htmlFor="wf-node-label">
          <input id="wf-node-label" value={node.label ?? ''} maxLength={80} onChange={(e) => onChange({ ...node, label: e.target.value })} className="field-input h-9 text-[12px]" />
        </Field>
        <Field label="Kind" htmlFor="wf-node-kind">
          <select id="wf-node-kind" value={node.kind} onChange={(e) => onChange({ ...node, kind: e.target.value as NavNodeKind })} className="field-select h-9 text-[12px]">
            {NAV_NODE_KINDS.map((kind) => (
              <option key={kind} value={kind}>{kind}</option>
            ))}
          </select>
        </Field>
        <Field label="X (m)" htmlFor="wf-node-x">
          <input id="wf-node-x" type="number" step={0.1} value={node.x} onChange={(e) => onChange({ ...node, x: Number(e.target.value || 0) })} className="field-input h-9 font-mono text-[12px]" />
        </Field>
        <Field label="Z (m)" htmlFor="wf-node-z">
          <input id="wf-node-z" type="number" step={0.1} value={node.z} onChange={(e) => onChange({ ...node, z: Number(e.target.value || 0) })} className="field-input h-9 font-mono text-[12px]" />
        </Field>
      </div>
      <label className="mt-2 flex items-center gap-2 text-[12px] text-ink-500">
        <input type="checkbox" checked={node.accessible !== false} onChange={(e) => onChange({ ...node, accessible: e.target.checked ? undefined : false })} className="h-3.5 w-3.5 accent-brand-600" />
        Walkable (include in resident routes)
      </label>
    </div>
  );
}
