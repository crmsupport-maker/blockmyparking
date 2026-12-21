import { useMemo, useRef, useState } from 'react';
import { Maximize2, Minus, Plus, RotateCcw, RotateCw, Move3d } from 'lucide-react';
import { SLOT_STATUS_META } from '@/lib/constants';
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

export function Parking3DView({
  slots,
  currentUserId,
  selectedSlotId,
  onSelect,
  className,
}: {
  slots: SlotDoc[];
  currentUserId?: string | null;
  selectedSlotId?: string | null;
  onSelect?: (slot: SlotDoc) => void;
  className?: string;
}) {
  const [rotate, setRotate] = useState(-34);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);

  const { cols, rows } = useMemo(() => {
    const maxRow = Math.max(...slots.map((slot) => slot.row || 1), 1);
    const maxCol = Math.max(...slots.map((slot) => slot.col || 1), 1);
    return { rows: maxRow, cols: maxCol };
  }, [slots]);

  const width = Math.max(cols * CELL_W + 40, 320);
  const height = Math.max(rows * CELL_H + 40, 220);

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
    <div className={cn('relative overflow-hidden rounded-2xl border border-ink/10 bg-[radial-gradient(circle_at_50%_20%,#eef5fc_0%,#ffffff_55%,#e8f8f8_100%)]', className)}>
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
                className="absolute -inset-6 rounded-3xl border border-navy-200/70 bg-white/60"
                style={{ transform: 'translateZ(-6px)', boxShadow: '0 30px 60px -20px rgba(6,75,135,0.25)' }}
              />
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
        <div className="absolute right-3 top-3 flex items-center gap-1.5 rounded-xl border border-ink/10 bg-white/95 p-1 shadow-card backdrop-blur">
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
        </div>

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
