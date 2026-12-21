import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CarFront, Save } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Alert, Field } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { SLOT_TYPE_META, SLOT_TYPE_ORDER } from '@/lib/constants';
import { getErrorMessage } from '@/lib/utils';
import { PARKING_NUMBER_RE } from '@/lib/validation';
import type { BasementDoc, BlockDoc, ProjectDoc, SlotDoc, SlotType } from '@/types';

export interface SlotFormModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Existing slot when editing; null when adding a new bay. */
  slot: SlotDoc | null;
  projects: ProjectDoc[];
  blocks: BlockDoc[];
  basements: BasementDoc[];
  defaultProjectId: string;
  defaultBlockId: string;
  defaultBasementId: string;
  onSaved: (message: string) => void;
}

export function SlotFormModal({
  open,
  onOpenChange,
  slot,
  projects,
  blocks,
  basements,
  defaultProjectId,
  defaultBlockId,
  defaultBasementId,
  onSaved,
}: SlotFormModalProps) {
  const toast = useToast();
  const isEdit = Boolean(slot);

  const [projectId, setProjectId] = useState('');
  const [blockId, setBlockId] = useState('');
  const [basementId, setBasementId] = useState('');
  const [parkingNumber, setParkingNumber] = useState('');
  const [slotType, setSlotType] = useState<SlotType>('standard');
  const [floorOrZone, setFloorOrZone] = useState('Zone A');
  const [row, setRow] = useState('1');
  const [col, setCol] = useState('1');
  const [dimensions, setDimensions] = useState('');
  const [notes, setNotes] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setErrors({});
    setFormError(null);
    if (slot) {
      setProjectId(slot.projectId);
      setBlockId(slot.blockId);
      setBasementId(slot.basementId);
      setParkingNumber(slot.parkingNumber);
      setSlotType(slot.slotType);
      setFloorOrZone(slot.floorOrZone || 'Zone A');
      setRow(String(slot.row));
      setCol(String(slot.col));
      setDimensions(slot.dimensions ?? '');
      setNotes(slot.notes ?? '');
    } else {
      setProjectId(defaultProjectId);
      setBlockId(defaultBlockId);
      setBasementId(defaultBasementId);
      setParkingNumber('');
      setSlotType('standard');
      setFloorOrZone('Zone A');
      setRow('1');
      setCol('1');
      setDimensions('');
      setNotes('');
    }
  }, [open, slot, defaultProjectId, defaultBlockId, defaultBasementId]);

  const projectBlocks = useMemo(() => blocks.filter((b) => b.projectId === projectId), [blocks, projectId]);
  const blockBasements = useMemo(() => basements.filter((b) => b.blockId === blockId), [basements, blockId]);

  const selectedBasement = basements.find((b) => b.id === basementId);
  const basementInactive = !isEdit && selectedBasement && selectedBasement.status !== 'active';

  const handleProjectChange = (nextProjectId: string) => {
    setProjectId(nextProjectId);
    const nextBlocks = blocks.filter((b) => b.projectId === nextProjectId);
    const nextBlock = nextBlocks[0];
    setBlockId(nextBlock?.id ?? '');
    const nextBasements = basements.filter((b) => b.blockId === (nextBlock?.id ?? ''));
    setBasementId(nextBasements[0]?.id ?? '');
  };

  const handleBlockChange = (nextBlockId: string) => {
    setBlockId(nextBlockId);
    const nextBasements = basements.filter((b) => b.blockId === nextBlockId);
    setBasementId(nextBasements[0]?.id ?? '');
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: Record<string, string> = {};
    if (!projectId) next.projectId = 'Select a project.';
    if (!blockId) next.blockId = 'Select a block.';
    if (!basementId) next.basementId = 'Select a basement.';

    const number = parkingNumber.trim().toUpperCase().replace(/\s+/g, ' ');
    if (!number) next.parkingNumber = 'Parking number is required.';
    else if (number.length > 15) next.parkingNumber = 'Parking number must be 15 characters or fewer.';
    else if (!PARKING_NUMBER_RE.test(number)) {
      next.parkingNumber = 'Use letters, numbers, spaces, hyphens, underscores or slashes only.';
    }

    const zone = floorOrZone.trim();
    if (zone.length > 40) next.floorOrZone = 'Zone must be 40 characters or fewer.';

    const rowNum = Number(row);
    if (!row.trim() || !Number.isInteger(rowNum) || rowNum < 1 || rowNum > 60) {
      next.row = 'Row must be a whole number between 1 and 60.';
    }
    const colNum = Number(col);
    if (!col.trim() || !Number.isInteger(colNum) || colNum < 1 || colNum > 80) {
      next.col = 'Column must be a whole number between 1 and 80.';
    }
    if (dimensions.trim().length > 30) next.dimensions = 'Dimensions must be 30 characters or fewer.';
    if (notes.trim().length > 300) next.notes = 'Notes must be 300 characters or fewer.';

    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        projectId,
        blockId,
        basementId,
        parkingNumber: number,
        slotType,
        floorOrZone: zone || 'Zone A',
        row: rowNum,
        col: colNum,
        dimensions: dimensions.trim(),
        notes: notes.trim(),
      };
      if (slot) payload.id = slot.id;
      const res = await api.saveSlot({ slot: payload });
      onSaved(res.message);
      onOpenChange(false);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save the parking slot.');
      setFormError(message);
      toast.error('Parking slot not saved', message);
    } finally {
      setSaving(false);
    }
  };

  const typeMeta = SLOT_TYPE_META[slotType];

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      title={isEdit ? `Edit parking ${slot?.parkingNumber ?? ''}` : 'Add a parking bay'}
      description={
        isEdit
          ? 'Update how this bay appears on the layout and in reports. Its zone, row and column must stay unique inside the basement.'
          : 'Bays are added to an active basement and appear on the live layout immediately.'
      }
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="slot-form"
            variant="primary"
            loading={saving}
            leftIcon={<Save className="h-4 w-4" />}
          >
            {isEdit ? 'Save changes' : 'Add parking bay'}
          </Button>
        </>
      }
    >
      <form id="slot-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        {formError ? (
          <Alert tone="error" title="Parking slot not saved">
            {formError}
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Project" htmlFor="slot-project" error={errors.projectId} required>
            <select
              id="slot-project"
              value={projectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="field-select"
              disabled={isEdit || saving}
            >
              <option value="">Select project…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Block / tower" htmlFor="slot-block" error={errors.blockId} required>
            <select
              id="slot-block"
              value={blockId}
              onChange={(e) => handleBlockChange(e.target.value)}
              className="field-select"
              disabled={isEdit || saving || !projectId}
            >
              <option value="">Select block…</option>
              {projectBlocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code}){b.status !== 'active' ? ' · inactive' : ''}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Basement" htmlFor="slot-basement" error={errors.basementId} required>
            <select
              id="slot-basement"
              value={basementId}
              onChange={(e) => setBasementId(e.target.value)}
              className="field-select"
              disabled={isEdit || saving || !blockId}
            >
              <option value="">Select basement…</option>
              {blockBasements.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code}){b.status !== 'active' ? ' · inactive' : ''}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {isEdit ? (
          <p className="rounded-xl bg-paper px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-500">
            Parking bays cannot be moved between projects, blocks or basements. Create a new bay in the target basement instead.
          </p>
        ) : basementInactive ? (
          <Alert tone="warning" title="This basement is inactive">
            Activate the basement under Projects &amp; blocks before adding parking bays to it.
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[1.1fr_1fr]">
          <Field
            label="Parking number"
            htmlFor="slot-number"
            error={errors.parkingNumber}
            hint="Shown to residents, e.g. A-101 or B2-045."
            required
          >
            <input
              id="slot-number"
              value={parkingNumber}
              onChange={(e) => setParkingNumber(e.target.value.toUpperCase())}
              className="field-input font-mono uppercase"
              placeholder="A-101"
              autoComplete="off"
              maxLength={15}
              disabled={saving}
            />
          </Field>
          <Field label="Slot type" htmlFor="slot-type" error={errors.slotType} hint={typeMeta.description} required>
            <select
              id="slot-type"
              value={slotType}
              onChange={(e) => setSlotType(e.target.value as SlotType)}
              className="field-select"
              disabled={saving}
            >
              {SLOT_TYPE_ORDER.map((type) => (
                <option key={type} value={type}>
                  {SLOT_TYPE_META[type].label}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Zone / floor" htmlFor="slot-zone" error={errors.floorOrZone} hint="Groups bays into rows on the layout.">
            <input
              id="slot-zone"
              value={floorOrZone}
              onChange={(e) => setFloorOrZone(e.target.value)}
              className="field-input"
              placeholder="Zone A"
              maxLength={40}
              disabled={saving}
            />
          </Field>
          <Field label="Grid row" htmlFor="slot-row" error={errors.row} required>
            <input
              id="slot-row"
              type="number"
              inputMode="numeric"
              min={1}
              max={60}
              value={row}
              onChange={(e) => setRow(e.target.value)}
              className="field-input font-mono"
              disabled={saving}
            />
          </Field>
          <Field label="Grid column" htmlFor="slot-col" error={errors.col} required>
            <input
              id="slot-col"
              type="number"
              inputMode="numeric"
              min={1}
              max={80}
              value={col}
              onChange={(e) => setCol(e.target.value)}
              className="field-input font-mono"
              disabled={saving}
            />
          </Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-[0.8fr_1.2fr]">
          <Field label="Dimensions" htmlFor="slot-dimensions" error={errors.dimensions} hint="Optional, e.g. 2.5m x 5.0m">
            <input
              id="slot-dimensions"
              value={dimensions}
              onChange={(e) => setDimensions(e.target.value)}
              className="field-input"
              placeholder="2.5m x 5.0m"
              maxLength={30}
              disabled={saving}
            />
          </Field>
          <Field label="Internal notes" htmlFor="slot-notes" error={errors.notes} hint="Optional — visible to staff only.">
            <input
              id="slot-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="field-input"
              placeholder="Near lift lobby, pillar clearance…"
              maxLength={300}
              disabled={saving}
            />
          </Field>
        </div>

        <div className="flex items-center gap-2.5 rounded-xl border border-ink/8 bg-paper/60 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
          <CarFront className="h-4 w-4 shrink-0 text-brand-600" aria-hidden />
          <span>
            New bays start as <span className="font-semibold text-leaf-700">Available</span> and active. Zone + row + column and parking
            number must be unique inside the basement.
          </span>
        </div>

        {/* Keeps the browser's native form validation hooks active. */}
      </form>
    </Modal>
  );
}
