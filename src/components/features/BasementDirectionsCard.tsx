import { useState } from 'react';
import { Compass, MapPinned } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, Spinner } from '@/components/ui/primitives';
import { Reconstruction3DViewer } from './Reconstruction3DViewer';
import { api } from '@/lib/api';
import { getErrorMessage } from '@/lib/utils';
import type { BasementMap } from '@/types';
import type { NavGraph } from '@/lib/wayfinding';

/** Converts the stored graph document into the routing graph shape. */
export function toNavGraph(stored: BasementMap['wayfinding']): NavGraph | null {
  if (!stored || stored.nodes.length === 0) return null;
  return {
    nodes: stored.nodes.map((node) => ({
      id: node.id,
      x: node.x,
      z: node.z,
      level: node.level,
      kind: node.kind as NavGraph['nodes'][number]['kind'],
      ...(node.label ? { label: node.label } : {}),
      ...(node.accessible === false ? { accessible: false } : {}),
    })),
    edges: stored.edges.map((edge) => ({
      from: edge.from,
      to: edge.to,
      kind: edge.kind as NavGraph['edges'][number]['kind'],
      ...(edge.blocked ? { blocked: true } : {}),
    })),
  };
}

/**
 * Collapsible basement map with walking directions to the resident's bay.
 * The map data comes from the published reconstruction through
 * `getBasementMap`, which enforces the resident's project/block scope.
 */
export function BasementDirectionsCard({
  basementId,
  parkingNumber,
  className,
}: {
  basementId: string;
  parkingNumber?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [map, setMap] = useState<BasementMap | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = async () => {
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
    if (map !== null || loading) return;
    setLoading(true);
    try {
      setMap(await api.getBasementMap({ basementId }));
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the basement map.'));
    } finally {
      setLoading(false);
    }
  };

  const graph = map ? toNavGraph(map.wayfinding) : null;

  return (
    <section className={className}>
      <div className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
            <Compass className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Walk to your parking</h2>
            <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-400">
              Step-by-step directions from the lift or entrance to your bay on the 3D basement map.
            </p>
          </div>
        </div>
        <Button variant="outline" onClick={() => void toggle()} aria-expanded={open} leftIcon={<MapPinned className="h-4 w-4" />}>
          {open ? 'Hide map' : 'Show map & directions'}
        </Button>
      </div>

      {open ? (
        <div className="mt-4 space-y-3">
          {loading ? (
            <div className="card flex items-center gap-3 p-6 text-sm text-ink-400">
              <Spinner /> Loading the basement map…
            </div>
          ) : error ? (
            <Alert tone="error" title="Map unavailable">
              {error}
            </Alert>
          ) : !map ? (
            <Alert tone="info" title="Map not published yet">
              The society office has not published a 3D layout for this basement yet. Your allotment letter still has the bay details.
            </Alert>
          ) : (
            <>
              <Reconstruction3DViewer
                levels={map.levels}
                activeLevelIndex={0}
                ramps={map.ramps}
                basementName={map.basementName}
                wayfindingGraph={graph}
                wayfindingEnabled
                wayfindingPreferredLabel={parkingNumber}
              />
              {!graph ? (
                <Alert tone="info" title="Walking directions are not configured">
                  The society office has not set up the indoor navigation for this basement yet. The map is still interactive.
                </Alert>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </section>
  );
}
