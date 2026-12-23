import { useEffect, useMemo, useRef, useState } from 'react';
import { Compass, Maximize2, Minus, Plus, RotateCcw, RotateCw, Move3d, X } from 'lucide-react';
import { SLOT_STATUS_META } from '@/lib/constants';
import { buildGridNavGraph, planRoute, type RouteResult } from '@/lib/wayfinding';
import { cn } from '@/lib/utils';
import type { SlotDoc } from '@/types';

/**
 * Interactive 3D parking board.
 *
 * A perspective-projected (CSS 3D) rendering of the live inventory: each bay is
 * an extruded block positioned by its row/column, colour-coded by status, with
 * hover details and click-to-select. It is driven by the same live Firestore
 * slot listener as the flat board, so statuses update in real time. Zoom,
 * rotate and pan are handled locally; basement navigation happens in the
 * parent page.
 */

const CELL_W = 88;
const CELL_H = 62;
const BAY_W = 72;
const BAY_H = 44;
/** Metres-to-pixels for wayfinding distances (one bay ≈ 5.5 m). */
const PX_PER_M = 16;

const ROUTE_FAILURE_TEXT: Record<string, string> = {
  start_not_found: 'The entrance point is missing from this layout.',
  destination_not_found: 'That parking bay is not on this layout.',
  no_route: 'No walkable route joins the entrance to this bay in the current layout.',
  insufficient_geometry: 'This basement has no walkable connections configured yet.',
};

export function Parking3DView({
  slots,
  currentUserId,
  selectedSlotId,
  onSelect,
  className,
  mode = 'staff',
  allSlots,
}: {
  slots: SlotDoc[];
  currentUserId?: string | null;
  selectedSlotId?: string | null;
  onSelect?: (slot: SlotDoc) => void;
  className?: string;
  mode?: 'customer' | 'staff';
  /** Unfiltered slots: keeps "your bays" and directions correct while filters hide them. */
  allSlots?: SlotDoc[];
}) {
  const [rotate, setRotate] = useState(-34);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const [directionsOpen, setDirectionsOpen] = useState(mode === 'customer');
  const [destinationId, setDestinationId] = useState<string>('');

  const { cols, rows } = useMemo(() => {
    const maxRow = Math.max(...slots.map((slot) => slot.row || 1), 1);
    const maxCol = Math.max(...slots.map((slot) => slot.col || 1), 1);
    return { rows: maxRow, cols: maxCol };
  }, [slots]);

  const width = Math.max(cols * CELL_W + 40, 320);
  const height = Math.max(rows * CELL_H + 40, 220);

  const boardSlots = allSlots && allSlots.length > 0 ? allSlots : slots;
  const myBays = useMemo(
    () =>
      currentUserId
        ? boardSlots.filter((slot) => slot.lockedBy === currentUserId || slot.pendingUserId === currentUserId || slot.allocatedTo === currentUserId)
        : [],
    [boardSlots, currentUserId],
  );

  // Keep the destination valid as the live board changes.
  useEffect(() => {
    if (destinationId && boardSlots.some((slot) => slot.id === destinationId)) return;
    const own = myBays[0]?.id ?? boardSlots[0]?.id ?? '';
    setDestinationId(own);
  }, [boardSlots, destinationId, myBays]);

  const navGraph = useMemo(
    () =>
      buildGridNavGraph(
        boardSlots.map((slot) => ({
          id: slot.id,
          label: slot.parkingNumber,
          row: slot.row || 1,
          col: slot.col || 1,
          x: ((slot.col - 1) * CELL_W + 20 + BAY_W / 2) / PX_PER_M,
          z: ((slot.row - 1) * CELL_H + 20 + BAY_H / 2) / PX_PER_M,
        })),
        { entranceLabel: 'Lift / entrance' },
      ),
    [boardSlots],
  );

  const route = useMemo<RouteResult | null>(
    () => (directionsOpen && destinationId ? planRoute(navGraph, 'entrance', destinationId) : null),
    [navGraph, destinationId, directionsOpen],
  );
  const nodeById = useMemo(() => new Map(navGraph.nodes.map((node) => [node.id, node])), [navGraph]);

  const reset = () => {
    setRotate(-34);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const selectable = (slot: SlotDoc) =>
    slot.status === 'available' ||
    slot.lockedBy === currentUserId ||
    slot.pendingUserId === currentUserId ||
    slot.allocatedTo === currentUserId;

  return (
    <div className={cn('relative overflow-hidden rounded-lg border border-ink/10 bg-[radial-gradient(circle_at_50%_20%,#eef5fc_0%,#ffffff_55%,#e8f8f8_100%)]', className)}>
      <div
        className="relative h-[520px] cursor-grab touch-none select-none active:cursor-grabbing"
        onPointerDown={(event) => {
          drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
          (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
        }}
        onPointerMove={(event) => {
          if (!drag.current) return;
          setPan({
            x: drag.current.panX + (event.clientX - drag.current.x),
            y: drag.current.panY + (event.clientY - drag.current.y),
          });
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerLeave={() => {
          drag.current = null;
        }}
      >
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div
            style={{
              transform: `translate(${pan.x}px, ${pan.y - 80}px) scale(${zoom}) rotateX(52deg) rotateZ(${rotate}deg)`,
              transformStyle: 'preserve-3d',
              transition: drag.current ? 'none' : 'transform 200ms ease-out',
            }}
          >
            <div className="relative" style={{ width, height }}>
              {/* Floor */}
              <div
                className="absolute -inset-6 rounded-lg border border-navy-200/70 bg-white/60"
                style={{ transform: 'translateZ(-6px)', boxShadow: '0 30px 60px -20px rgba(6,75,135,0.25)' }}
              />
              {/* Wayfinding overlay: follows the planned route on the floor plan */}
              {directionsOpen && route?.ok ? (
                <svg className="pointer-events-none absolute inset-0" width={width} height={height} aria-hidden>
                  <polyline
                    points={route.path
                      .map((id) => {
                        const node = nodeById.get(id);
                        return node ? `${node.x * PX_PER_M},${node.z * PX_PER_M}` : '';
                      })
                      .join(' ')}
                    fill="none"
                    stroke="#1E40AF"
                    strokeWidth={3}
                    strokeDasharray="7 5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    opacity={0.8}
                  />
                  {route.path.map((id, index) => {
                    const node = nodeById.get(id);
                    if (!node) return null;
                    const last = index === route.path.length - 1;
                    return (
                      <circle
                        key={`${id}-${index}`}
                        cx={node.x * PX_PER_M}
                        cy={node.z * PX_PER_M}
                        r={index === 0 || last ? 6 : 3.5}
                        fill={last ? '#1E40AF' : '#ffffff'}
                        stroke="#1E40AF"
                        strokeWidth={2}
                      />
                    );
                  })}
                </svg>
              ) : null}
              {slots.map((slot) => {
                const meta = SLOT_STATUS_META[slot.status];
                const mine =
                  slot.lockedBy === currentUserId ||
                  slot.pendingUserId === currentUserId ||
                  slot.allocatedTo === currentUserId;
                const selected = slot.id === selectedSlotId;
                const clickable = Boolean(onSelect) && selectable(slot);
                return (
                  <button
                    key={slot.id}
                    type="button"
                    title={`${slot.parkingNumber} · ${meta.label} · ${slot.floorOrZone || 'Zone A'}${slot.slotType ? ` · ${slot.slotType}` : ''}${mine ? ' · yours' : ''}`}
                    aria-label={`${slot.parkingNumber} · ${meta.label}`}
                    onClick={() => {
                      if (clickable) onSelect?.(slot);
                    }}
                    className={cn(
                      'group absolute flex flex-col items-center justify-center rounded-lg border-2 text-white transition',
                      clickable ? 'cursor-pointer hover:brightness-110' : 'cursor-default',
                      selected && 'ring-4 ring-white ring-offset-2 ring-offset-brand-500',
                    )}
                    style={{
                      left: (slot.col - 1) * CELL_W + 20,
                      top: (slot.row - 1) * CELL_H + 20,
                      width: BAY_W,
                      height: BAY_H,
                      background: meta.hex,
                      borderColor: 'rgba(255,255,255,0.65)',
                      transform: 'translateZ(16px)',
                      transformStyle: 'preserve-3d',
                      boxShadow: 'inset 0 -6px 0 rgba(0,0,0,0.18), 0 8px 14px -6px rgba(23,50,77,0.45)',
                    }}
                  >
                    <span className="pointer-events-none font-mono text-[12px] font-bold leading-none drop-shadow-sm">
                      {slot.parkingNumber}
                    </span>
                    <span className="pointer-events-none mt-1 text-[8px] font-bold uppercase tracking-wide opacity-80">
                      {meta.short}
                    </span>
                    {mine ? (
                      <span className="pointer-events-none absolute -right-1.5 -top-1.5 rounded-full bg-white px-1.5 py-0.5 text-[8px] font-extrabold uppercase text-brand-800 shadow">
                        You
                      </span>
                    ) : null}
                    {/* extruded side */}
                    <span
                      aria-hidden
                      className="pointer-events-none absolute left-0 top-full h-2.5 w-full rounded-b-md"
                      style={{ background: 'rgba(0,0,0,0.22)' }}
                    />
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Controls */}
        <div className="absolute right-3 top-3 flex items-center gap-1.5 rounded-md border border-ink/10 bg-white/95 p-1 shadow-card backdrop-blur">
          <button type="button" aria-label="Zoom in" title="Zoom in" className="rounded-lg p-1.5 text-ink-500 hover:bg-paper" onClick={() => setZoom((z) => Math.min(2, +(z + 0.15).toFixed(2)))}>
            <Plus className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Zoom out" title="Zoom out" className="rounded-lg p-1.5 text-ink-500 hover:bg-paper" onClick={() => setZoom((z) => Math.max(0.45, +(z - 0.15).toFixed(2)))}>
            <Minus className="h-4 w-4" />
          </button>
          <span className="mx-0.5 h-5 w-px bg-ink/10" />
          <button type="button" aria-label="Rotate left" title="Rotate left" className="rounded-lg p-1.5 text-ink-500 hover:bg-paper" onClick={() => setRotate((r) => r - 15)}>
            <RotateCcw className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Rotate right" title="Rotate right" className="rounded-lg p-1.5 text-ink-500 hover:bg-paper" onClick={() => setRotate((r) => r + 15)}>
            <RotateCw className="h-4 w-4" />
          </button>
          <button type="button" aria-label="Reset view" title="Reset view" className="rounded-lg p-1.5 text-ink-500 hover:bg-paper" onClick={reset}>
            <Maximize2 className="h-4 w-4" />
          </button>
          {slots.length > 0 ? (
            <>
              <span className="mx-0.5 h-5 w-px bg-ink/10" />
              <button
                type="button"
                aria-label="Toggle directions"
                aria-pressed={directionsOpen}
                title="Walking directions"
                className={cn('rounded-lg p-1.5 hover:bg-paper', directionsOpen ? 'bg-brand-50 text-brand-700' : 'text-ink-500')}
                onClick={() => setDirectionsOpen((open) => !open)}
              >
                <Compass className="h-4 w-4" />
              </button>
            </>
          ) : null}
        </div>

        {/* Live customer bay status: updates with the Firestore slot listener */}
        {myBays.length > 0 ? (
          <div className="absolute left-3 top-3 z-10 flex max-w-[55%] flex-wrap items-center gap-1.5 rounded-md border border-ink/10 bg-white/95 px-2 py-1.5 shadow-card backdrop-blur">
            <span className="mr-0.5 inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-ink-400">
              <span className="relative flex h-1.5 w-1.5" aria-hidden>
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-leaf-400 opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-leaf-600" />
              </span>
              Your bays · live
            </span>
            {myBays.map((slot) => {
              const meta = SLOT_STATUS_META[slot.status];
              return (
                <span
                  key={slot.id}
                  className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-semibold leading-none', meta.chip)}
                  title={`${slot.parkingNumber} · ${meta.label}`}
                >
                  <span className={cn('h-1.5 w-1.5 rounded-sm', meta.dot)} aria-hidden />
                  {slot.parkingNumber} · {meta.short}
                </span>
              );
            })}
          </div>
        ) : null}

        {/* Wayfinding panel */}
        {directionsOpen && slots.length > 0 ? (
          <div className="absolute right-3 top-16 z-10 w-[280px] max-w-[calc(100%-1.5rem)] rounded-lg border border-ink/10 bg-white/95 p-3.5 shadow-card backdrop-blur">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
                <Compass className="h-3.5 w-3.5 text-brand-600" aria-hidden /> Walking directions
              </p>
              <button
                type="button"
                onClick={() => setDirectionsOpen(false)}
                className="rounded p-0.5 text-ink-400 hover:bg-paper hover:text-ink"
                aria-label="Close directions"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <p className="mt-0.5 text-[11px] leading-relaxed text-ink-400">From the lift / entrance to a bay, following the aisles shown.</p>
            <label htmlFor="wayfinding-destination" className="field-label mt-2.5">
              Destination bay
            </label>
            <select
              id="wayfinding-destination"
              value={destinationId}
              onChange={(event) => setDestinationId(event.target.value)}
              className="field-select h-9 text-[12.5px]"
            >
              {[...boardSlots]
                .sort((a, b) => a.parkingNumber.localeCompare(b.parkingNumber, undefined, { numeric: true }))
                .map((slot) => (
                  <option key={slot.id} value={slot.id}>
                    {slot.parkingNumber}
                    {myBays.some((bay) => bay.id === slot.id) ? ' · yours' : ''}
                  </option>
                ))}
            </select>
            {route && !route.ok ? (
              <p className="mt-2 flex items-start gap-1.5 rounded-md border border-sun-200 bg-sun-50 px-2.5 py-2 text-[11.5px] leading-relaxed text-sun-800">
                <span aria-hidden>!</span>
                {ROUTE_FAILURE_TEXT[route.reason] ?? 'A route could not be planned for this bay.'}
              </p>
            ) : null}
            {route?.ok ? (
              <div className="mt-2.5 space-y-2">
                <p className="text-[11.5px] font-semibold text-ink-600">
                  {route.distanceM} m · about {Math.max(1, Math.round(route.distanceM / 1.2 / 60))} min walk
                  {route.levelsCrossed > 0 ? ` · ${route.levelsCrossed} level change${route.levelsCrossed === 1 ? '' : 's'}` : ''}
                </p>
                <ol className="scroll-thin max-h-[170px] space-y-1 overflow-y-auto pr-1">
                  {route.directions.map((direction, index) => (
                    <li key={`${direction}-${index}`} className="flex gap-1.5 text-[11.5px] leading-relaxed text-ink-500">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[9px] font-bold text-brand-700">
                        {index + 1}
                      </span>
                      {direction}
                    </li>
                  ))}
                </ol>
                <p className="text-[10px] leading-relaxed text-ink-300">
                  Distances are estimates derived from the shown layout. Follow on-site signs where they differ.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="pointer-events-none absolute bottom-3 left-3 flex items-center gap-2 rounded-lg border border-ink/10 bg-white/90 px-2.5 py-1.5 text-[11px] font-semibold text-ink-400 shadow-sm backdrop-blur">
          <Move3d className="h-3.5 w-3.5 text-brand-600" />
          Drag to pan · use the controls to zoom and rotate · click a bay to select
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-ink/8 bg-white/80 px-4 py-2.5">
        {(['available', 'locked', 'pending', 'allocated', 'reserved', 'unavailable'] as const).map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-400">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SLOT_STATUS_META[status].hex }} />
            {SLOT_STATUS_META[status].short}
          </span>
        ))}
      </div>
    </div>
  );
}
