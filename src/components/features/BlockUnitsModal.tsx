import { useMemo, useState } from 'react';
import { CarFront, CheckCircle2, Layers, Plus, RefreshCw, Save, Trash2, TriangleAlert, Warehouse } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import { Alert, Badge } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { cn, getErrorMessage } from '@/lib/utils';
import type { BasementDoc, BlockDoc, ParkingPlan, ResidentialUnitRow, SlotDoc } from '@/types';

interface EditableRow {
  id: string;
  unitType: string;
  count: string;
  unitNumbers: string;
  parkingPerUnit: string;
}

function toEditable(row: ResidentialUnitRow): EditableRow {
  return {
    id: row.id,
    unitType: row.unitType,
    count: String(row.count),
    unitNumbers: row.unitNumbers.join(', '),
    parkingPerUnit: String(row.parkingPerUnit),
  };
}

function parseRows(rows: EditableRow[]): ResidentialUnitRow[] {
  return rows.map((row) => {
    const unitNumbers = row.unitNumbers
      .split(',')
      .map((entry) => entry.trim().toUpperCase())
      .filter(Boolean);
    const count = unitNumbers.length > 0 ? unitNumbers.length : Math.max(0, Number(row.count) || 0);
    return {
      id: row.id,
      unitType: row.unitType.trim().toUpperCase() || 'UNIT',
      count,
      unitNumbers,
      parkingPerUnit: Math.max(0, Number(row.parkingPerUnit) || 0),
    };
  });
}

export function BlockUnitsModal({
  block,
  basements,
  slots,
  onClose,
}: {
  block: BlockDoc;
  basements: BasementDoc[];
  slots: SlotDoc[];
  onClose: () => void;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<EditableRow[]>(() => {
    const existing = block.residentialConfig?.rows ?? [];
    return existing.length > 0
      ? existing.map(toEditable)
      : [{ id: `row-${Date.now()}`, unitType: '2 BHK', count: '', unitNumbers: '', parkingPerUnit: '2' }];
  });
  const [saving, setSaving] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  const [plan, setPlan] = useState<ParkingPlan | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [distribution, setDistribution] = useState<Record<string, string>>({});
  const [manual, setManual] = useState(false);
  const [planError, setPlanError] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [generation, setGeneration] = useState<{ generated: number; byBasement: Record<string, number>; batchId: string } | null>(null);

  const [capacityDraft, setCapacityDraft] = useState<Record<string, string>>({});
  const [savingCapacity, setSavingCapacity] = useState<string | null>(null);

  const parsed = useMemo(() => parseRows(rows), [rows]);
  const totalRequired = parsed.reduce((sum, row) => sum + row.count * row.parkingPerUnit, 0);
  const totalUnits = parsed.reduce((sum, row) => sum + row.count, 0);

  const generated = slots.filter((slot) => slot.generatedFromConfig === true);
  const assigned = generated.filter((slot) => Boolean(slot.residentialUnitNumber)).length;
  const unassigned = generated.length - assigned;
  const generatedSlots = useMemo(
    () =>
      slots
        .filter((slot) => slot.blockId === block.id && slot.generatedFromConfig === true)
        .sort((a, b) => a.parkingNumber.localeCompare(b.parkingNumber, undefined, { numeric: true })),
    [slots, block.id],
  );
  const occupiedByBasement = useMemo(() => {
    const map = new Map<string, number>();
    for (const slot of slots) map.set(slot.basementId, (map.get(slot.basementId) ?? 0) + 1);
    return map;
  }, [slots]);
  const totalCapacity = basements.reduce((sum, b) => sum + (typeof b.capacity === 'number' ? b.capacity : 0), 0);
  const totalOccupied = basements.reduce((sum, b) => sum + (occupiedByBasement.get(b.id) ?? 0), 0);
  const remainingCapacity = totalCapacity - totalOccupied;
  const unconfiguredBasements = basements.filter((b) => typeof b.capacity !== 'number');

  const update = (id: string, patch: Partial<EditableRow>) => {
    setRows((prev) => prev.map((row) => (row.id === id ? { ...row, ...patch } : row)));
    setPlan(null);
    setGeneration(null);
  };

  const saveConfig = async () => {
    setSaving(true);
    setConfigError(null);
    try {
      const res = await api.saveBlockUnitConfig({ blockId: block.id, rows: parsed });
      toast.success('Configuration saved', res.message);
      setPlan(null);
    } catch (error) {
      const message = getErrorMessage(error, 'Could not save the configuration.');
      setConfigError(message);
      toast.error('Configuration not saved', message);
    } finally {
      setSaving(false);
    }
  };

  const distributionNumbers = () => {
    const out: Record<string, number> = {};
    for (const [key, value] of Object.entries(distribution)) out[key] = Math.max(0, Number(value) || 0);
    return out;
  };

  const preview = async (withDistribution: boolean) => {
    setPreviewing(true);
    setPlanError(null);
    try {
      const result = await api.previewBlockParking({
        blockId: block.id,
        distribution: withDistribution ? distributionNumbers() : null,
      });
      setPlan(result);
      setDistribution(
        Object.fromEntries(result.basements.map((basement) => [basement.id, String(result.distribution[basement.id] ?? 0)])),
      );
      setManual(withDistribution);
    } catch (error) {
      const message = getErrorMessage(error, 'Could not preview the parking requirement.');
      setPlanError(message);
      toast.error('Preview failed', message);
    } finally {
      setPreviewing(false);
    }
  };

  const generate = async () => {
    setGenerating(true);
    try {
      const result = await api.generateBlockParking({ blockId: block.id, distribution: distributionNumbers() });
      setGeneration({ generated: result.generated, byBasement: result.byBasement, batchId: result.batchId });
      toast.success('Parking inventory generated', result.message);
      setConfirmOpen(false);
      setPlan(null);
    } catch (error) {
      toast.error('Generation failed', getErrorMessage(error, 'Could not generate parking inventory.'));
      setConfirmOpen(false);
    } finally {
      setGenerating(false);
    }
  };

  const saveCapacity = async (basement: BasementDoc) => {
    const raw = capacityDraft[basement.id];
    const value = raw === undefined ? basement.capacity ?? null : raw.trim() === '' ? null : Number(raw);
    if (value !== null && (!Number.isInteger(value) || value < 0 || value > 10000)) {
      toast.error('Invalid capacity', 'Capacity must be a whole number between 0 and 10000.');
      return;
    }
    setSavingCapacity(basement.id);
    try {
      const res = await api.saveCatalogNode({
        type: 'basement',
        id: basement.id,
        data: {
          projectId: basement.projectId,
          blockId: basement.blockId,
          name: basement.name,
          code: basement.code,
          level: basement.level,
          description: basement.description,
          status: basement.status,
          capacity: value,
        },
      });
      toast.success('Basement capacity updated', res.message);
      setCapacityDraft((prev) => {
        const next = { ...prev };
        delete next[basement.id];
        return next;
      });
      setPlan(null);
    } catch (error) {
      toast.error('Could not update capacity', getErrorMessage(error));
    } finally {
      setSavingCapacity(null);
    }
  };

  const confirmSummary = plan
    ? `${plan.totalDelta} bay(s) will be generated across ${Object.values(distributionNumbers()).filter((n) => n > 0).length} basement(s) for ${plan.totalUnits} residential unit(s).`
    : '';

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={`Residential Units & Parking Configuration · ${block.name}`}
      description="Define the unit mix for this block, then generate the matching parking inventory across its basements. Existing bays, holds and allocations are never deleted or overwritten."
      size="2xl"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Close
          </Button>
          <Button leftIcon={<Save className="h-4 w-4" />} loading={saving} onClick={() => void saveConfig()}>
            Save configuration
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        {/* Entitlement summary */}
        <section className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: 'Residential units', value: totalUnits, hint: parsed.map((row) => `${row.count} × ${row.unitType}`).join(' · ') || 'None yet' },
            { label: 'Parking entitlement', value: totalRequired, hint: 'Units × parking per unit' },
            { label: 'Generated bays', value: generated.length, hint: `${assigned} assigned · ${unassigned} unassigned` },
            { label: 'Remaining capacity', value: remainingCapacity, hint: `${totalOccupied} of ${totalCapacity} bays used` },
          ].map((stat) => (
            <div key={stat.label} className="rounded-lg border border-ink/8 bg-white p-4">
              <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">{stat.label}</p>
              <p className="mt-1 font-display text-[24px] font-extrabold leading-none text-ink">{stat.value}</p>
              <p className="mt-1.5 truncate text-[11.5px] text-ink-400" title={stat.hint}>{stat.hint}</p>
            </div>
          ))}
        </section>

        {/* Generated inventory */}
        <section className="rounded-lg border border-ink/8 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CarFront className="h-4 w-4 text-brand-700" />
              <h3 className="text-[14px] font-bold text-ink">Generated parking inventory</h3>
            </div>
            <Badge className="border-brand-200 bg-brand-50 text-brand-800">
              {generatedSlots.length} bay{generatedSlots.length === 1 ? '' : 's'} · {assigned} assigned · {unassigned} unassigned
            </Badge>
          </div>
          {generatedSlots.length === 0 ? (
            <p className="mt-3 rounded-md border border-dashed border-ink/15 bg-paper/60 px-4 py-6 text-center text-[12.5px] text-ink-400">
              No generated bays yet. Configure the unit mix and generate the inventory below.
            </p>
          ) : (
            <div className="mt-3 max-h-64 overflow-auto rounded-md border border-ink/8">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="sticky top-0 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-3 py-2">Bay</th>
                    <th className="px-3 py-2">Unit type</th>
                    <th className="px-3 py-2">Unit number</th>
                    <th className="px-3 py-2">Basement</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {generatedSlots.map((slot) => (
                    <tr key={slot.id} className="border-t border-ink/6">
                      <td className="px-3 py-1.5 font-mono font-bold text-ink">{slot.parkingNumber}</td>
                      <td className="px-3 py-1.5 text-ink-500">{slot.unitType ?? '—'}</td>
                      <td className="px-3 py-1.5 text-ink-500">{slot.residentialUnitNumber ?? <span className="text-ink-300">Unassigned</span>}</td>
                      <td className="px-3 py-1.5 text-ink-400">{basements.find((entry) => entry.id === slot.basementId)?.name ?? slot.basementId}</td>
                      <td className="px-3 py-1.5">
                        <span className="rounded-md border border-ink/10 bg-paper px-2 py-0.5 text-[10.5px] font-semibold capitalize text-ink-500">
                          {slot.status.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="rounded-lg border border-ink/8 bg-white p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-bold text-ink">Unit mix & parking per unit</h3>
              <p className="mt-0.5 text-[12px] text-ink-400">
                Enter unit numbers (comma separated) for individual tracking, or just a count.
              </p>
            </div>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => setRows((prev) => [...prev, { id: `row-${Date.now()}`, unitType: '3 BHK', count: '', unitNumbers: '', parkingPerUnit: '2' }])}
            >
              Add unit type
            </Button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-2 py-2">Unit type</th>
                  <th className="px-2 py-2">Unit numbers (optional)</th>
                  <th className="px-2 py-2">Number of units</th>
                  <th className="px-2 py-2">Parking / unit</th>
                  <th className="px-2 py-2 text-right">Total</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => {
                  const numbers = row.unitNumbers.split(',').map((s) => s.trim()).filter(Boolean);
                  const count = numbers.length > 0 ? numbers.length : Number(row.count) || 0;
                  const total = count * (Number(row.parkingPerUnit) || 0);
                  return (
                    <tr key={row.id} className="border-b border-ink/6 last:border-0">
                      <td className="px-2 py-2">
                        <input
                          className="field-input h-9 w-28 text-[12.5px]"
                          value={row.unitType}
                          onChange={(e) => update(row.id, { unitType: e.target.value })}
                          aria-label="Unit type"
                          placeholder="3 BHK"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          className="field-input h-9 min-w-[220px] text-[12.5px]"
                          value={row.unitNumbers}
                          onChange={(e) => update(row.id, { unitNumbers: e.target.value })}
                          aria-label="Unit numbers"
                          placeholder="A-101, A-102 (leave empty for aggregate)"
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          max={999}
                          className="field-input h-9 w-20 text-center font-mono text-[12.5px]"
                          value={row.count}
                          onChange={(e) => update(row.id, { count: e.target.value })}
                          aria-label="Number of units"
                          disabled={numbers.length > 0}
                          title={numbers.length > 0 ? 'Derived from the unit numbers' : undefined}
                        />
                      </td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          max={10}
                          className="field-input h-9 w-20 text-center font-mono text-[12.5px]"
                          value={row.parkingPerUnit}
                          onChange={(e) => update(row.id, { parkingPerUnit: e.target.value })}
                          aria-label="Parking per unit"
                        />
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-bold text-ink">{total}</td>
                      <td className="px-2 py-2 text-right">
                        <button
                          type="button"
                          className="rounded-lg p-1.5 text-ink-300 transition hover:bg-red-50 hover:text-red-600"
                          onClick={() => setRows((prev) => prev.filter((entry) => entry.id !== row.id))}
                          aria-label="Remove unit type"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {configError ? (
            <div className="mt-3">
              <Alert tone="error" title="Configuration not saved">
                {configError}
              </Alert>
            </div>
          ) : null}
        </section>

        {/* Basement capacities */}
        <section className="rounded-lg border border-ink/8 bg-white p-4 sm:p-5">
          <div className="flex items-center gap-2">
            <Warehouse className="h-4 w-4 text-brand-700" />
            <h3 className="text-[14px] font-bold text-ink">Basement capacity</h3>
            {unconfiguredBasements.length > 0 ? (
              <Badge className="border-sun-200 bg-sun-50 text-sun-800">{unconfiguredBasements.length} without capacity</Badge>
            ) : null}
          </div>
          <p className="mt-1 text-[12px] text-ink-400">
            Capacity is the maximum number of bays a basement may hold (manual + generated). Generation is blocked when it would exceed capacity.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[620px] text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-2 py-2">Basement</th>
                  <th className="px-2 py-2">Level</th>
                  <th className="px-2 py-2">Capacity</th>
                  <th className="px-2 py-2">Occupied</th>
                  <th className="px-2 py-2">Remaining</th>
                  <th className="px-2 py-2" />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {basements.map((basement) => {
                  const occupied = occupiedByBasement.get(basement.id) ?? 0;
                  const draft = capacityDraft[basement.id] ?? (typeof basement.capacity === 'number' ? String(basement.capacity) : '');
                  const remaining = typeof basement.capacity === 'number' ? Math.max(0, basement.capacity - occupied) : null;
                  return (
                    <tr key={basement.id} className="border-b border-ink/6 last:border-0">
                      <td className="px-2 py-2 font-semibold text-ink">{basement.name} <span className="font-mono text-[11px] text-ink-300">{basement.code}</span></td>
                      <td className="px-2 py-2 text-ink-400">{basement.level}</td>
                      <td className="px-2 py-2">
                        <input
                          type="number"
                          min={0}
                          max={10000}
                          className="field-input h-8 w-24 text-center font-mono text-[12px]"
                          value={draft}
                          onChange={(e) => setCapacityDraft((prev) => ({ ...prev, [basement.id]: e.target.value }))}
                          aria-label={`Capacity for ${basement.name}`}
                          placeholder="not set"
                        />
                      </td>
                      <td className="px-2 py-2 text-ink-500">{occupied}</td>
                      <td className="px-2 py-2">
                        {remaining === null ? <span className="text-sun-700">Not configured</span> : <span className="font-semibold text-ink">{remaining}</span>}
                      </td>
                      <td className="px-2 py-2 text-right">
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={savingCapacity === basement.id}
                          disabled={draft === (typeof basement.capacity === 'number' ? String(basement.capacity) : '')}
                          onClick={() => void saveCapacity(basement)}
                        >
                          Save
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Preview + generation */}
        <section className="rounded-lg border border-brand-200 bg-brand-50/40 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-bold text-ink">Preview parking generation</h3>
              <p className="mt-0.5 text-[12px] text-ink-400">
                The backend recalculates the requirement, the already generated bays and the basement capacity before anything is written.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" loading={previewing} leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void preview(false)}>
                Auto preview
              </Button>
              <Button size="sm" variant="outline" loading={previewing} onClick={() => void preview(true)} disabled={!plan}>
                Recalculate distribution
              </Button>
            </div>
          </div>

          {planError ? (
            <div className="mt-3">
              <Alert tone="error" title="Preview failed">
                {planError}
              </Alert>
            </div>
          ) : null}

          {generation ? (
            <div className="mt-3">
              <Alert tone="success" title="Parking inventory generated">
                {generation.generated} bay(s) created · batch {generation.batchId} ·{' '}
                {Object.entries(generation.byBasement)
                  .map(([basementId, count]) => `${basements.find((b) => b.id === basementId)?.name ?? basementId}: ${count}`)
                  .join(', ')}
              </Alert>
            </div>
          ) : null}

          {plan ? (
            <div className="mt-4 space-y-4">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {plan.rows.map((row) => (
                  <div key={row.unitType} className="rounded-md border border-ink/8 bg-white px-3 py-2 text-[12px]">
                    <p className="font-bold text-ink">{row.unitType}</p>
                    <p className="mt-0.5 text-ink-400">
                      Required {row.required} · generated {row.existing} · <span className="font-semibold text-brand-700">new {row.delta}</span>
                    </p>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap gap-3 text-[12px] font-semibold text-ink-500">
                <span>Units: {plan.totalUnits}</span>
                <span>Requirement: {plan.totalRequired}</span>
                <span>Existing generated: {plan.totalExisting}</span>
                <span className="text-brand-800">To generate: {plan.totalDelta}</span>
              </div>

              {plan.warnings.map((warning) => (
                <p key={warning} className="flex items-start gap-2 rounded-lg bg-sun-50 px-3 py-2 text-[11.5px] text-sun-800">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {warning}
                </p>
              ))}
              {plan.errors.map((error) => (
                <p key={error} className="flex items-start gap-2 rounded-lg bg-red-50 px-3 py-2 text-[11.5px] text-red-700">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {error}
                </p>
              ))}

              <div className="overflow-hidden rounded-md border border-ink/8 bg-white">
                <div className="grid grid-cols-[1.6fr_0.7fr_0.7fr_0.7fr_0.8fr] bg-paper px-3 py-2 text-[10.5px] font-bold uppercase tracking-wider text-ink-300">
                  <span>Basement</span>
                  <span>Capacity</span>
                  <span>Occupied</span>
                  <span>Remaining</span>
                  <span>Generate</span>
                </div>
                {plan.basements.map((basement) => (
                  <div key={basement.id} className="grid grid-cols-[1.6fr_0.7fr_0.7fr_0.7fr_0.8fr] items-center border-t border-ink/6 px-3 py-1.5 text-[12px]">
                    <span className="font-semibold text-ink">{basement.name}</span>
                    <span className="text-ink-400">{basement.capacity ?? '—'}</span>
                    <span className="text-ink-400">{basement.occupied}</span>
                    <span className="text-ink-400">{basement.remaining ?? '—'}</span>
                    <input
                      type="number"
                      min={0}
                      max={basement.remaining ?? 0}
                      className="field-input h-8 w-20 text-center font-mono text-[12px]"
                      value={distribution[basement.id] ?? '0'}
                      onChange={(event) => {
                        setDistribution((prev) => ({ ...prev, [basement.id]: event.target.value }));
                        setManual(true);
                      }}
                      aria-label={`Bays to generate in ${basement.name}`}
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11.5px] text-ink-400">
                  {manual ? 'Manual distribution - the backend validates the total and each basement capacity.' : 'Automatic distribution by available basement capacity.'}
                </p>
                <Button
                  leftIcon={<CarFront className="h-4 w-4" />}
                  disabled={!plan.canGenerate || Object.values(distributionNumbers()).reduce((a, b) => a + b, 0) === 0}
                  onClick={() => setConfirmOpen(true)}
                >
                  Generate parking inventory
                </Button>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-2 rounded-md border border-dashed border-ink/15 bg-white/60 px-4 py-6 text-[12.5px] text-ink-400">
              <Layers className="h-4 w-4" /> Save your configuration, then preview to see the requirement, capacities and distribution before generating.
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="Generate parking inventory?"
        description={confirmSummary}
        confirmLabel="Generate inventory"
        loading={generating}
        onConfirm={() => void generate()}
      >
        <div className="space-y-1.5 rounded-md bg-paper p-3 text-[12px] text-ink-500">
          {plan?.basements
            .filter((basement) => (distributionNumbers()[basement.id] ?? 0) > 0)
            .map((basement) => (
              <p key={basement.id} className="flex items-center justify-between">
                <span>{basement.name}</span>
                <span className="font-mono font-bold text-ink">{distributionNumbers()[basement.id]} bays</span>
              </p>
            ))}
          <p className="flex items-center gap-1.5 border-t border-ink/10 pt-1.5 text-[11.5px] text-leaf-700">
            <CheckCircle2 className="h-3.5 w-3.5" /> Existing bays, bookings and letters are preserved.
          </p>
          {plan?.warnings.map((warning) => (
            <p key={warning} className="text-[11.5px] text-sun-800">
              {warning}
            </p>
          ))}
        </div>
      </ConfirmDialog>
    </Modal>
  );
}

export function BlockUnitsButton({ onClick, disabled }: { onClick: () => void; disabled?: boolean }) {
  return (
    <Button
      size="sm"
      variant="outline"
      className={cn('border-brand-200 bg-brand-50 text-brand-900 hover:bg-brand-100')}
      leftIcon={<Layers className="h-3.5 w-3.5" />}
      onClick={onClick}
      disabled={disabled}
    >
      Units & parking
    </Button>
  );
}
