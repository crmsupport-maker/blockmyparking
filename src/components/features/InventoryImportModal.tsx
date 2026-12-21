import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileUp,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Alert, Field } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { SLOT_TYPE_META } from '@/lib/constants';
import {
  downloadInventoryTemplate,
  parseInventoryFile,
  parseInventoryRowsForApi,
  type ImportParseResult,
} from '@/lib/importExport';
import { cn, formatBytes, getErrorMessage } from '@/lib/utils';
import type { BasementDoc, BlockDoc, BulkImportResult, ProjectDoc } from '@/types';

type ImportMode = 'skip' | 'update';

export interface InventoryImportModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  projects: ProjectDoc[];
  blocks: BlockDoc[];
  basements: BasementDoc[];
  defaultProjectId: string;
  defaultBlockId: string;
  defaultBasementId: string;
  onImported?: () => void;
}

export function InventoryImportModal({
  open,
  onOpenChange,
  projects,
  blocks,
  basements,
  defaultProjectId,
  defaultBlockId,
  defaultBasementId,
  onImported,
}: InventoryImportModalProps) {
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [projectId, setProjectId] = useState('');
  const [blockId, setBlockId] = useState('');
  const [basementId, setBasementId] = useState('');
  const [mode, setMode] = useState<ImportMode>('skip');
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [parsed, setParsed] = useState<ImportParseResult | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parsing, setParsing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<BulkImportResult | null>(null);

  useEffect(() => {
    if (!open) return;
    setProjectId(defaultProjectId);
    setBlockId(defaultBlockId);
    setBasementId(defaultBasementId);
    setMode('skip');
    setFileName('');
    setFileSize(0);
    setParsed(null);
    setParseError(null);
    setParsing(false);
    setImporting(false);
    setResult(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  }, [open, defaultProjectId, defaultBlockId, defaultBasementId]);

  const projectBlocks = useMemo(() => blocks.filter((b) => b.projectId === projectId), [blocks, projectId]);
  const blockBasements = useMemo(() => basements.filter((b) => b.blockId === blockId), [basements, blockId]);
  const selectedBasement = basements.find((b) => b.id === basementId);
  const locked = Boolean(result) || importing;

  const handleProjectChange = (nextId: string) => {
    setProjectId(nextId);
    const nextBlock = blocks.find((b) => b.projectId === nextId) ?? null;
    setBlockId(nextBlock?.id ?? '');
    const nextBasement = basements.find((b) => b.blockId === (nextBlock?.id ?? '')) ?? null;
    setBasementId(nextBasement?.id ?? '');
  };

  const handleBlockChange = (nextId: string) => {
    setBlockId(nextId);
    const nextBasement = basements.find((b) => b.blockId === nextId) ?? null;
    setBasementId(nextBasement?.id ?? '');
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setParsed(null);
    setParseError(null);
    setResult(null);
    setFileName(file.name);
    setFileSize(file.size);
    setParsing(true);
    try {
      const next = await parseInventoryFile(file);
      if (next.rows.length === 0) {
        setParseError('The file did not contain any usable data rows.');
      } else {
        setParsed(next);
      }
    } catch (err) {
      setParseError(getErrorMessage(err, 'Could not read the spreadsheet.'));
    } finally {
      setParsing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImport = async () => {
    if (!parsed) return;
    if (!projectId || !blockId || !basementId) {
      setParseError('Choose the project, block and basement that should receive these bays.');
      return;
    }
    setImporting(true);
    setParseError(null);
    try {
      const res = await api.bulkImportSlots({
        projectId,
        blockId,
        basementId,
        mode,
        rows: parseInventoryRowsForApi(parsed.rows),
      });
      setResult(res);
      if (res.errorCount > 0) {
        toast.info('Import finished with skipped rows', `${res.created + res.updated} saved, ${res.errorCount} rows need attention.`);
      } else {
        toast.success('Inventory imported', res.message);
      }
      onImported?.();
    } catch (err) {
      const message = getErrorMessage(err, 'The import could not be completed.');
      setParseError(message);
      toast.error('Import failed', message);
    } finally {
      setImporting(false);
    }
  };

  const errorRows = result?.errors.slice(0, 12) ?? [];
  const typeLabel = (raw: string) => {
    const value = raw.trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (value in SLOT_TYPE_META) return SLOT_TYPE_META[value as keyof typeof SLOT_TYPE_META].short;
    if (!value) return 'Standard';
    return raw;
  };

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!importing) onOpenChange(next);
      }}
      title="Import parking inventory"
      description="Bulk-load bays from an Excel or CSV file into one basement. Duplicate numbers or grid positions inside the file are rejected row by row."
      size="xl"
      hideClose={importing}
      footer={
        result ? (
          <Button variant="dark" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        ) : (
          <>
            <Button variant="outline" onClick={() => onOpenChange(false)} disabled={importing}>
              Cancel
            </Button>
            <Button
              variant="primary"
              loading={importing}
              disabled={!parsed || parsing}
              onClick={() => void handleImport()}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              Import {parsed ? `${parsed.rows.length} rows` : 'inventory'}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-5">
        {/* Destination */}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Project" htmlFor="import-project" required>
            <select
              id="import-project"
              value={projectId}
              onChange={(e) => handleProjectChange(e.target.value)}
              className="field-select"
              disabled={locked}
            >
              <option value="">Select project…</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Block / tower" htmlFor="import-block" required>
            <select
              id="import-block"
              value={blockId}
              onChange={(e) => handleBlockChange(e.target.value)}
              className="field-select"
              disabled={locked || !projectId}
            >
              <option value="">Select block…</option>
              {projectBlocks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </Field>
          <Field label="Basement" htmlFor="import-basement" required>
            <select
              id="import-basement"
              value={basementId}
              onChange={(e) => setBasementId(e.target.value)}
              className="field-select"
              disabled={locked || !blockId}
            >
              <option value="">Select basement…</option>
              {blockBasements.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.code})
                </option>
              ))}
            </select>
          </Field>
        </div>

        {selectedBasement && selectedBasement.status !== 'active' ? (
          <Alert tone="warning" title="This basement is inactive">
            Activate the basement under Projects &amp; blocks before importing bays into it.
          </Alert>
        ) : null}

        {!result ? (
          <>
            {/* Template + file picker */}
            <div className="rounded-2xl border border-ink/8 bg-paper/45 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-[13px] font-bold text-ink">1. Prepare your file</p>
                  <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-400">
                    Required columns: <span className="font-semibold text-ink-500">Parking Number</span>,{' '}
                    <span className="font-semibold text-ink-500">Row</span>, <span className="font-semibold text-ink-500">Column</span>.
                    Optional: Slot Type, Zone, Dimensions, Notes. Up to 2,000 rows per file.
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadInventoryTemplate('xlsx')}
                    leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}
                  >
                    Excel template
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => downloadInventoryTemplate('csv')}
                    leftIcon={<Download className="h-3.5 w-3.5" />}
                  >
                    CSV template
                  </Button>
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-dashed border-ink/15 bg-white p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-ink-50 text-sky-ink-700">
                    <FileUp className="h-5 w-5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-[13px] font-bold text-ink">
                      {fileName || '2. Choose a filled .xlsx, .xls or .csv file'}
                    </p>
                    <p className="mt-0.5 truncate text-[12px] text-ink-400">
                      {parsing
                        ? 'Reading rows…'
                        : fileName
                          ? `${formatBytes(fileSize)}${parsed ? ` · ${parsed.rows.length} data rows in “${parsed.sheetName}”` : ''}`
                          : 'The first sheet is read automatically; header names are matched flexibly.'}
                    </p>
                  </div>
                </div>
                <input
                  ref={fileInputRef}
                  id="inventory-import-file"
                  type="file"
                  accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                  className="sr-only"
                  onChange={(e) => void handleFileChange(e)}
                  disabled={parsing || importing}
                />
                <Button
                  variant="dark"
                  size="sm"
                  loading={parsing}
                  onClick={() => fileInputRef.current?.click()}
                  leftIcon={<Upload className="h-3.5 w-3.5" />}
                >
                  {parsed ? 'Choose another file' : 'Browse file'}
                </Button>
              </div>
              {parseError ? (
                <Alert tone="error" title="File issue" className="mt-4">
                  {parseError}
                </Alert>
              ) : null}
            </div>

            {parsed && parsed.rows.length > 0 ? (
              <div className="overflow-hidden rounded-2xl border border-ink/8">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 bg-paper/45 px-4 py-3">
                  <p className="text-[13px] font-bold text-ink">Preview — first {Math.min(parsed.rows.length, 8)} of {parsed.rows.length} rows</p>
                  <span className="text-[11.5px] text-ink-400">Nothing is saved until you press Import.</span>
                </div>
                <div className="scroll-thin overflow-x-auto">
                  <table className="w-full min-w-[680px] text-left text-[12.5px]">
                    <thead className="bg-white text-[11px] font-bold uppercase tracking-wider text-ink-400">
                      <tr>
                        <th className="px-4 py-2.5">Row</th>
                        <th className="px-4 py-2.5">Parking no.</th>
                        <th className="px-4 py-2.5">Type</th>
                        <th className="px-4 py-2.5">Zone</th>
                        <th className="px-4 py-2.5">Grid (r, c)</th>
                        <th className="px-4 py-2.5">Dimensions</th>
                        <th className="px-4 py-2.5">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-ink/6">
                      {parsed.rows.slice(0, 8).map((row) => (
                        <tr key={row.rowNumber} className="bg-white/60">
                          <td className="px-4 py-2.5 font-mono text-[11.5px] text-ink-400">{row.rowNumber}</td>
                          <td className="px-4 py-2.5 font-mono font-bold text-ink">{row.parkingNumber || '—'}</td>
                          <td className="px-4 py-2.5 text-ink-600">{typeLabel(String(row.slotType))}</td>
                          <td className="px-4 py-2.5 text-ink-600">{row.floorOrZone || 'Zone A'}</td>
                          <td className="px-4 py-2.5 font-mono text-ink-600">
                            {String(row.row)} , {String(row.col)}
                          </td>
                          <td className="max-w-[140px] truncate px-4 py-2.5 text-ink-500">{row.dimensions || '—'}</td>
                          <td className="max-w-[180px] truncate px-4 py-2.5 text-ink-500">{row.notes || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            {/* Mode */}
            <fieldset>
              <legend className="field-label">3. If a parking number already exists in this basement</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    {
                      value: 'skip' as ImportMode,
                      title: 'Skip existing bays',
                      description: 'Leave any matching parking number untouched and only add new ones.',
                    },
                    {
                      value: 'update' as ImportMode,
                      title: 'Update existing bays',
                      description: 'Refresh type, zone, grid position, dimensions and notes for matching numbers.',
                    },
                  ] as const
                ).map((opt) => (
                  <label
                    key={opt.value}
                    className={cn(
                      'flex cursor-pointer items-start gap-3 rounded-xl border p-3.5 text-left transition',
                      mode === opt.value ? 'border-brand-300 bg-brand-50/60 ring-2 ring-brand-500/15' : 'border-ink/10 bg-white hover:border-ink/20',
                    )}
                  >
                    <input
                      type="radio"
                      name="import-mode"
                      value={opt.value}
                      checked={mode === opt.value}
                      onChange={() => setMode(opt.value)}
                      className="mt-1 h-4 w-4 accent-brand-600"
                      disabled={importing}
                    />
                    <span>
                      <span className="block text-[13px] font-bold text-ink">{opt.title}</span>
                      <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-400">{opt.description}</span>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>

            <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sun-600" aria-hidden />
              Imported bays are added as active and available. Rows with missing/invalid numbers, duplicate numbers or clashing grid
              coordinates are reported after import and skipped safely.
            </p>
          </>
        ) : (
          /* Result summary */
          <div className="space-y-4">
            <div className="flex items-start gap-3 rounded-2xl border border-leaf-200 bg-leaf-50 p-4">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-leaf-700" aria-hidden />
              <div>
                <p className="text-[14px] font-bold text-leaf-800">Import finished</p>
                <p className="mt-0.5 text-[12.5px] leading-relaxed text-leaf-800/80">{result?.message}</p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <ResultStat label="Added" value={result?.created ?? 0} tone="leaf" />
              <ResultStat label="Updated" value={result?.updated ?? 0} tone="sky" />
              <ResultStat label="Unchanged / skipped" value={result?.skipped ?? 0} tone="neutral" />
              <ResultStat label="Rows with errors" value={result?.errorCount ?? 0} tone={result && result.errorCount > 0 ? 'sun' : 'neutral'} />
            </div>
            <p className="text-[12.5px] text-ink-400">
              Processed {result?.total ?? 0} rows from {fileName || 'the uploaded file'}. The live slot list has been refreshed.
            </p>
            {result && result.errors.length > 0 ? (
              <div className="overflow-hidden rounded-2xl border border-sun-200">
                <div className="flex items-center gap-2 border-b border-sun-200 bg-sun-50 px-4 py-2.5 text-[12.5px] font-bold text-sun-800">
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                  Rows that need attention ({result.errors.length})
                </div>
                <ul className="scroll-thin max-h-[220px] divide-y divide-ink/6 overflow-y-auto bg-white text-[12.5px]">
                  {errorRows.map((err, index) => (
                    <li key={`${err.row}-${index}`} className="flex items-start gap-3 px-4 py-2.5">
                      <span className="shrink-0 rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-500">
                        Row {err.row}
                      </span>
                      <span className="text-ink-600">{err.message}</span>
                    </li>
                  ))}
                </ul>
                {result.errors.length > errorRows.length ? (
                  <p className="border-t border-ink/6 bg-paper/50 px-4 py-2 text-[11.5px] text-ink-400">
                    +{result.errors.length - errorRows.length} more rows — fix them in the file and import again.
                  </p>
                ) : null}
              </div>
            ) : null}
            {result && result.errorCount > 0 ? (
              <Alert tone="info" title="Fix and re-import">
                Importing the corrected file again is safe: choose <strong>Update existing bays</strong> to refresh rows that already
                landed, and only the remaining rows will be added.
              </Alert>
            ) : null}
            <div className="flex items-center gap-2 text-[12px] text-ink-400">
              <RefreshCw className="h-3.5 w-3.5" aria-hidden /> Tip: export the current inventory to Excel to review everything now in place.
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

function ResultStat({ label, value, tone }: { label: string; value: number; tone: 'leaf' | 'sky' | 'sun' | 'neutral' }) {
  const tones = {
    leaf: 'bg-leaf-50 text-leaf-800 border-leaf-200',
    sky: 'bg-sky-ink-50 text-sky-ink-800 border-sky-ink-200',
    sun: 'bg-sun-50 text-sun-800 border-sun-200',
    neutral: 'bg-paper text-ink-700 border-ink/10',
  } as const;
  return (
    <div className={cn('rounded-xl border px-4 py-3', tones[tone])}>
      <p className="font-display text-[24px] font-extrabold leading-none">{value}</p>
      <p className="mt-1 text-[11.5px] font-semibold opacity-80">{label}</p>
    </div>
  );
}
