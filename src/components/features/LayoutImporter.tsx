import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Boxes,
  Check,
  CheckCircle2,
  Download,
  FileUp,
  Layers,
  Plus,
  Redo2,
  Save,
  Send,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Alert, Badge } from '@/components/ui/primitives';
import { Reconstruction3DViewer } from '@/components/features/Reconstruction3DViewer';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { SLOT_STATUS_META } from '@/lib/constants';
import { buildStandaloneLayoutHtml } from '@/lib/exportLayoutHtml';
import { describeBayDimensions, geometryIssues, levelExtent } from '@/lib/layoutGeometry';
import { cn, formatBytes, getErrorMessage } from '@/lib/utils';
import type {
  BasementDoc,
  DetectedBay,
  DetectedLevel,
  DetectedStructure,
  LayoutImportRecord,
  SlotDoc,
} from '@/types';

const MAX_DRAWING_BYTES = 3 * 1024 * 1024;
const ACCEPT = '.pdf,.dxf,.svg,.png,.jpg,.jpeg,.webp,.glb,.gltf,.obj,.stl';
const MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  dxf: 'application/dxf',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  obj: 'text/plain',
  stl: 'model/stl',
};

const STRUCTURE_TYPES = ['wall', 'pillar', 'core', 'lift', 'stair', 'ramp', 'driveway', 'entrance', 'exit', 'other'] as const;

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read the file.'));
    reader.readAsDataURL(file);
  });
}

function mimeFor(file: File): string {
  if (file.type) return file.type;
  const ext = (file.name.split('.').pop() ?? '').toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function base64ToObjectUrl(base64: string, mimeType: string): string {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return URL.createObjectURL(new Blob([bytes], { type: mimeType }));
}

const cloneLevels = (levels: DetectedLevel[]): DetectedLevel[] => JSON.parse(JSON.stringify(levels)) as DetectedLevel[];

/**
 * Universal drawing importer: any supported architectural drawing becomes
 * editable 3D parking geometry (levels → bays + structures) that a Developer
 * reviews against the original drawing, edits, maps onto BMP inventory
 * records (exact labels or MAP_SUGGEST suggestions) and then publishes.
 * Nothing is auto-published.
 */
export function LayoutImporter({
  basement,
  slots,
  canManage,
}: {
  basement: BasementDoc;
  slots: SlotDoc[];
  canManage: boolean;
}) {
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<LayoutImportRecord | null>(null);
  const [levels, setLevels] = useState<DetectedLevel[]>([]);
  const [activeLevel, setActiveLevel] = useState(0);
  const [selectedBayId, setSelectedBayId] = useState<string | null>(null);
  const [selectedStructureId, setSelectedStructureId] = useState<string | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [undoStack, setUndoStack] = useState<DetectedLevel[][]>([]);
  const [redoStack, setRedoStack] = useState<DetectedLevel[][]>([]);
  const [saving, setSaving] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [viewTab, setViewTab] = useState<'3d' | 'source' | 'split'>('3d');
  const [sourceUrl, setSourceUrl] = useState<string | null>(null);
  const [sourceLoading, setSourceLoading] = useState(false);
  const sourceUrlRef = useRef<string | null>(null);
  const sourceForRef = useRef<string | null>(null);
  const [lowConfOnly, setLowConfOnly] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiSuggestions, setAiSuggestions] = useState<
    { parkingNumber: string; nodeName: string; confidence: number; selected: boolean; bayId: string }[] | null
  >(null);

  const slotsById = useMemo(() => new Map(slots.map((slot) => [slot.id, slot])), [slots]);
  const level = levels[activeLevel] ?? null;
  const selectedBay = useMemo(() => {
    if (!selectedBayId) return null;
    for (const entry of levels) {
      const bay = entry.bays.find((candidate) => candidate.id === selectedBayId);
      if (bay) return bay;
    }
    return null;
  }, [levels, selectedBayId]);
  const selectedBayLevel = useMemo(
    () => levels.find((entry) => entry.bays.some((bay) => bay.id === selectedBayId)) ?? null,
    [levels, selectedBayId],
  );
  const selectedStructure = useMemo(() => {
    if (!selectedStructureId) return null;
    for (const entry of levels) {
      const found = entry.structures.find((candidate) => candidate.id === selectedStructureId);
      if (found) return found;
    }
    return null;
  }, [levels, selectedStructureId]);

  const slotByBayId = useMemo(() => {
    const out: Record<string, SlotDoc | null> = {};
    for (const [bayId, slotId] of Object.entries(mappings)) out[bayId] = slotId ? slotsById.get(slotId) ?? null : null;
    return out;
  }, [mappings, slotsById]);

  const selectedSlot = selectedBayId ? slotByBayId[selectedBayId] ?? null : null;
  const issues = useMemo(() => geometryIssues(levels), [levels]);
  const lowConfCount = useMemo(
    () => levels.reduce((sum, entry) => sum + entry.bays.filter((bay) => bay.confidence < 0.7).length, 0),
    [levels],
  );
  const scaleUnverified = useMemo(
    () =>
      record?.scaleKnown === false ||
      levels.some((entry) => entry.bays.some((bay) => bay.width <= 0 || bay.depth <= 0)),
    [record, levels],
  );

  const setSource = (url: string | null) => {
    if (sourceUrlRef.current && sourceUrlRef.current !== url) URL.revokeObjectURL(sourceUrlRef.current);
    sourceUrlRef.current = url;
    setSourceUrl(url);
  };

  useEffect(() => {
    return () => {
      if (sourceUrlRef.current) URL.revokeObjectURL(sourceUrlRef.current);
    };
  }, []);

  const seedMappings = (loaded: LayoutImportRecord, currentSlots: SlotDoc[]) => {
    const next: Record<string, string> = {};
    for (const slot of currentSlots) {
      const anchor = slot.model3d;
      if (anchor && slot.layoutImportId === loaded.id && anchor.bayId) next[anchor.bayId] = slot.id;
    }
    setMappings(next);
  };

  // Reopen the most recent import for this basement (drafts survive reloads).
  useEffect(() => {
    let cancelled = false;
    setRecord(null);
    setLevels([]);
    setSource(null);
    sourceForRef.current = null;
    setSelectedBayId(null);
    setSelectedStructureId(null);
    api
      .listLayoutImports({ basementId: basement.id })
      .then(async (res) => {
        const latest = res.imports.find((entry) => entry.status !== 'failed' && entry.levelCount > 0);
        if (!latest || cancelled) return;
        const loaded = await api.getLayoutImport({ importId: latest.id });
        if (cancelled || !loaded || loaded.levels.length === 0) return;
        setRecord(loaded);
        setLevels(loaded.levels);
        setActiveLevel(0);
        seedMappings(loaded, slots);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // slots intentionally read once per basement (live updates after that).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [basement.id]);

  const commit = (next: DetectedLevel[]) => {
    setUndoStack((prev) => [...prev.slice(-19), cloneLevels(levels)]);
    setRedoStack([]);
    setLevels(next);
  };

  const undo = () => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((redo) => [...redo, cloneLevels(levels)]);
      setLevels(last);
      return prev.slice(0, -1);
    });
  };

  const redo = () => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setUndoStack((undoStackPrev) => [...undoStackPrev, cloneLevels(levels)]);
      setLevels(last);
      return prev.slice(0, -1);
    });
  };

  const updateSelected = (patch: Partial<DetectedBay>) => {
    if (!selectedBayId) return;
    commit(
      levels.map((entry) => ({
        ...entry,
        bays: entry.bays.map((bay) => (bay.id === selectedBayId ? { ...bay, ...patch } : bay)),
      })),
    );
  };

  const updateStructure = (patch: Partial<DetectedStructure>) => {
    if (!selectedStructureId) return;
    commit(
      levels.map((entry) => ({
        ...entry,
        structures: entry.structures.map((s) => (s.id === selectedStructureId ? { ...s, ...patch } : s)),
      })),
    );
  };

  const addBay = () => {
    if (!level) return;
    const extent = levelExtent(level);
    const next: DetectedBay = {
      id: `bay-manual-${Date.now()}`,
      label: `NEW-${level.bays.length + 1}`,
      x: extent.cx,
      z: extent.cz,
      width: 2.5,
      depth: 5,
      rotation: 0,
      confidence: 1,
    };
    commit(levels.map((entry, index) => (index === activeLevel ? { ...entry, bays: [...entry.bays, next] } : entry)));
    setSelectedBayId(next.id);
  };

  const removeBay = () => {
    if (!selectedBayId) return;
    commit(levels.map((entry) => ({ ...entry, bays: entry.bays.filter((bay) => bay.id !== selectedBayId) })));
    setSelectedBayId(null);
  };

  const addStructure = () => {
    if (!level) return;
    const extent = levelExtent(level);
    const next: DetectedStructure = {
      id: `structure-manual-${Date.now()}`,
      type: 'core',
      label: null,
      x: extent.cx,
      z: extent.cz,
      width: 3,
      depth: 3,
      height: 2.8,
      rotation: 0,
      confidence: 1,
    };
    commit(levels.map((entry, index) => (index === activeLevel ? { ...entry, structures: [...entry.structures, next] } : entry)));
    setSelectedStructureId(next.id);
    setSelectedBayId(null);
  };

  const removeStructure = () => {
    if (!selectedStructureId) return;
    commit(levels.map((entry) => ({ ...entry, structures: entry.structures.filter((s) => s.id !== selectedStructureId) })));
    setSelectedStructureId(null);
  };

  const handleFile = async (file: File) => {
    if (file.size > MAX_DRAWING_BYTES) {
      toast.error('Drawing too large', `The file must be ${formatBytes(MAX_DRAWING_BYTES)} or smaller.`);
      return;
    }
    setImporting(true);
    setError(null);
    try {
      const base64 = await fileToBase64(file);
      const res = await api.createLayoutImport({
        basementId: basement.id,
        fileName: file.name,
        mimeType: mimeFor(file),
        base64,
        requestId: crypto.randomUUID(),
      });
      const loaded = await api.getLayoutImport({ importId: res.importId });
      if (!loaded) throw new Error('The imported drawing could not be loaded.');
      setRecord(loaded);
      setLevels(loaded.levels);
      setActiveLevel(0);
      setSelectedBayId(null);
      setSelectedStructureId(null);
      seedMappings(loaded, slots);
      setSource(URL.createObjectURL(file));
      sourceForRef.current = loaded.id;
      setViewTab('split');
      setUndoStack([]);
      setRedoStack([]);
      toast.success('Drawing imported', res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not import this drawing.');
      setError(message);
      toast.error('Import failed', message);
    } finally {
      setImporting(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const ensureServerSource = async () => {
    if (!record || sourceUrl || sourceLoading) return;
    if (sourceForRef.current === record.id) return;
    setSourceLoading(true);
    try {
      const source = await api.getLayoutImportSource({ importId: record.id });
      if (source) {
        setSource(base64ToObjectUrl(source.base64, source.mimeType));
        sourceForRef.current = record.id;
      }
    } catch {
      // Reference stays unavailable; the 3D reconstruction remains usable.
    } finally {
      setSourceLoading(false);
    }
  };

  useEffect(() => {
    if (viewTab !== '3d') void ensureServerSource();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewTab, record?.id]);

  const saveEdits = async () => {
    if (!record) return;
    setSaving(true);
    try {
      const res = await api.saveLayoutImportEdits({
        importId: record.id,
        levels,
        ramps: record.ramps ?? [],
      });
      toast.success('Edits saved', res.message);
    } catch (err) {
      toast.error('Could not save edits', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const autoMap = () => {
    const next: Record<string, string> = { ...mappings };
    let matched = 0;
    for (const entry of levels) {
      for (const bay of entry.bays) {
        const normalized = bay.label.trim().toUpperCase();
        if (!normalized) continue;
        const slot = slots.find((candidate) => candidate.parkingNumber.trim().toUpperCase() === normalized);
        if (slot) {
          next[bay.id] = slot.id;
          matched += 1;
        }
      }
    }
    setMappings(next);
    toast.info('Label matching complete', `${matched} detected bay(s) matched an existing BMP parking number.`);
  };

  const runAiSuggest = async () => {
    setAiLoading(true);
    setAiSuggestions(null);
    try {
      // Nodes are named by their detected bay label (level-suffixed when the
      // same label repeats across levels) so MAP_SUGGEST compares real names.
      const labelCounts = new Map<string, number>();
      for (const entry of levels) {
        for (const bay of entry.bays) {
          const key = bay.label.trim().toUpperCase();
          if (key) labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
        }
      }
      const nodeToBay = new Map<string, string>();
      const nodes: { name: string; x: number; z: number }[] = [];
      for (const entry of levels) {
        for (const bay of entry.bays) {
          const base = bay.label.trim() || bay.id;
          const dup = bay.label.trim() && (labelCounts.get(base.toUpperCase()) ?? 0) > 1;
          const name = dup ? `${base}__${entry.name}` : base;
          if (nodeToBay.has(name)) continue;
          nodeToBay.set(name, bay.id);
          nodes.push({ name, x: bay.x, z: bay.z });
        }
      }
      const mappedSlotIds = new Set(Object.values(mappings).filter(Boolean));
      const parkingNumbers = slots.filter((slot) => !mappedSlotIds.has(slot.id)).map((slot) => slot.parkingNumber);
      if (nodes.length === 0 || parkingNumbers.length === 0) {
        toast.info('Nothing to suggest', 'Add detected bays and unmapped BMP parking records first.');
        return;
      }
      const res = await api.suggestParking3DMapping({
        basementId: basement.id,
        nodes: nodes.slice(0, 500),
        parkingNumbers: parkingNumbers.slice(0, 500),
      });
      const suggestions = res.matches
        .map((match) => ({
          ...match,
          bayId: nodeToBay.get(match.nodeName) ?? '',
          selected: true,
        }))
        .filter((match) => match.bayId);
      setAiSuggestions(suggestions);
      toast.success('AI suggestions ready', `${suggestions.length} suggestion(s). Review each one before applying.`);
    } catch (err) {
      toast.error('AI mapping failed', getErrorMessage(err));
    } finally {
      setAiLoading(false);
    }
  };

  const applyAiSuggestions = () => {
    if (!aiSuggestions) return;
    const chosen = aiSuggestions.filter((s) => s.selected);
    setMappings((prev) => {
      const next = { ...prev };
      for (const suggestion of chosen) {
        const slot = slots.find((entry) => entry.parkingNumber === suggestion.parkingNumber);
        if (slot) next[suggestion.bayId] = slot.id;
      }
      return next;
    });
    setAiSuggestions(null);
    toast.success('Suggestions applied', `${chosen.length} mapping(s) copied. You can still correct any of them before publishing.`);
  };

  const exportHtml = () => {
    if (!record || levels.length === 0) return;
    const html = buildStandaloneLayoutHtml(
      levels,
      {
        title: `${basement.name} — ${record.fileName}`,
        sourceFileName: record.fileName,
        basementName: basement.name,
        scaleKnown: record.scaleKnown ?? null,
      },
      slotByBayId,
    );
    const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${record.fileName.replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9_-]+/g, '_') || 'layout'}_3d.html`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const publish = async () => {
    if (!record) return;
    setPublishing(true);
    try {
      const payload: Record<string, string | null> = {};
      for (const [bayId, slotId] of Object.entries(mappings)) payload[bayId] = slotId || null;
      const res = await api.publishLayoutImport({ importId: record.id, mappings: payload });
      toast.success('Mappings published', res.message);
      setPublishOpen(false);
      setRecord({ ...record, status: 'published' });
    } catch (err) {
      toast.error('Could not publish mappings', getErrorMessage(err));
    } finally {
      setPublishing(false);
    }
  };

  const mappedCount = Object.values(mappings).filter(Boolean).length;
  const sourceIsPdf = (record?.mimeType ?? '').includes('pdf') || (record?.fileName ?? '').toLowerCase().endsWith('.pdf');
  const sourceIsImage = (record?.mimeType ?? '').startsWith('image/');

  const renderSource = () => (
    <div className="relative h-[420px] w-full overflow-hidden rounded-xl border border-ink/10 bg-white sm:h-[480px]">
      {sourceLoading ? (
        <div className="flex h-full items-center justify-center text-[12.5px] text-ink-400">Loading the original drawing…</div>
      ) : sourceUrl ? (
        sourceIsPdf ? (
          <iframe title={`Original drawing ${record?.fileName ?? ''}`} src={`${sourceUrl}#toolbar=1&navpanes=0`} className="h-full w-full" />
        ) : sourceIsImage ? (
          // eslint-disable-next-line jsx-a11y/alt-text
          <img src={sourceUrl} alt={`Original drawing ${record?.fileName ?? ''}`} className="h-full w-full object-contain bg-paper/40" />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-[12.5px] text-ink-400">
            <p>This drawing type ({record?.format}) is previewed in its CAD/3D tool.</p>
            <a className="font-semibold text-brand-700 underline underline-offset-4" href={sourceUrl} download={record?.fileName}>
              Download the preserved original
            </a>
          </div>
        )
      ) : (
        <div className="flex h-full items-center justify-center px-4 text-center text-[12.5px] text-ink-400">
          The preserved original could not be loaded as a preview. The 3D reconstruction remains available.
        </div>
      )}
    </div>
  );

  const renderViewer = () => (
    <Reconstruction3DViewer
      levels={levels}
      activeLevelIndex={activeLevel}
      onActiveLevelChange={setActiveLevel}
      slotByBayId={slotByBayId}
      selectedBayId={selectedBayId}
      onSelectBay={(bayId) => {
        setSelectedBayId(bayId);
        if (bayId) setSelectedStructureId(null);
      }}
      ramps={record?.ramps ?? []}
      basementName={basement.name}
    />
  );

  return (
    <div className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Boxes className="h-4 w-4 text-brand-700" />
          <div>
            <h4 className="text-[13.5px] font-bold text-ink">Universal layout importer</h4>
            <p className="mt-0.5 text-[11.5px] text-ink-400">
              Architectural PDF/image/CAD → reviewed 3D reconstruction. The original drawing is kept as a reference layer; nothing is auto-published.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <input
            ref={fileRef}
            type="file"
            accept={ACCEPT}
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handleFile(file);
            }}
            disabled={importing || !canManage}
          />
          <Button
            size="sm"
            variant="dark"
            loading={importing}
            disabled={!canManage}
            leftIcon={<Upload className="h-3.5 w-3.5" />}
            onClick={() => fileRef.current?.click()}
          >
            Import drawing
          </Button>
        </div>
      </div>

      {error ? (
        <div className="mt-3">
          <Alert tone="error" title="Import failed">
            {error}
          </Alert>
        </div>
      ) : null}

      {!record ? (
        <div className="mt-3 rounded-xl border border-dashed border-ink/15 bg-paper/50 px-4 py-8 text-center text-[12.5px] leading-relaxed text-ink-400">
          <FileUp className="mx-auto mb-2 h-6 w-6 text-ink-300" />
          No drawing imported for {basement.name} yet. Upload an architectural parking drawing (PDF, DXF, SVG, PNG/JPG or a
          labelled 3D model) to reconstruct it as an interactive 3D map. Max {formatBytes(MAX_DRAWING_BYTES)}.
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ink/8 bg-paper/40 px-3 py-2 text-[11.5px] text-ink-500">
            <Badge className="border-brand-200 bg-brand-50 text-brand-800">{record.fileName}</Badge>
            <span className="uppercase">{record.format}</span>
            <span>· {record.parser} parser</span>
            {record.extractionMethod ? <span>· {record.extractionMethod}</span> : null}
            {record.pdfInspection ? <span>· {record.pdfInspection.pageCount} page(s) ({record.pdfInspection.kind})</span> : null}
            <span>· {record.status}</span>
            <span className="ml-auto">{levels.reduce((sum, entry) => sum + entry.bays.length, 0)} bay(s)</span>
            <Button size="sm" variant="ghost" leftIcon={<Download className="h-3.5 w-3.5" />} onClick={exportHtml}>
              Export HTML viewer
            </Button>
          </div>

          {scaleUnverified ? (
            <div className="flex items-start gap-2 rounded-xl border border-sun-200 bg-sun-50 px-3 py-2 text-[11.5px] leading-relaxed text-sun-800" role="note">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>
                <b>Scale unverified.</b> The drawing does not reliably state dimensions for every bay, so relative
                geometry is preserved and unknown sizes are shown as display estimates only — never as measured dimensions.
                {record.scaleNote ? ` ${record.scaleNote}` : ''}
              </span>
            </div>
          ) : null}

          {record.warnings.length > 0 ? (
            <div className="rounded-xl border border-sun-200 bg-sun-50 px-3 py-2 text-[11.5px] leading-relaxed text-sun-800">
              <p className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-3.5 w-3.5" /> Review notes
              </p>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                {record.warnings.slice(0, 6).map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          {issues.length > 0 ? (
            <div className="rounded-xl border border-sun-200 bg-sun-50 px-3 py-2 text-[11.5px] leading-relaxed text-sun-800">
              <p className="flex items-center gap-1.5 font-bold">
                <AlertTriangle className="h-3.5 w-3.5" /> Geometry checks ({issues.length})
              </p>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                {issues.slice(0, 6).map((issue) => (
                  <li key={`${issue.kind}-${issue.bayId ?? issue.label ?? ''}-${issue.message}`}>{issue.message}</li>
                ))}
              </ul>
              {issues.length > 6 ? <p className="mt-1">…and {issues.length - 6} more. Fix them before publishing.</p> : null}
            </div>
          ) : null}

          <div className="flex flex-wrap items-center gap-1.5">
            {levels.map((entry, index) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setActiveLevel(index)}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition',
                  index === activeLevel ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 bg-white text-ink-400 hover:border-ink/20',
                )}
              >
                <Layers className="h-3 w-3" /> {entry.name}
                <span className="text-[10px] opacity-70">{entry.bays.length}</span>
              </button>
            ))}
            <span className="ml-auto inline-flex rounded-xl border border-ink/10 bg-white p-0.5" role="group" aria-label="Reference view">
              {(
                [
                  ['3d', '3D map'],
                  ['source', 'Original drawing'],
                  ['split', 'Side by side'],
                ] as const
              ).map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  aria-pressed={viewTab === tab}
                  onClick={() => setViewTab(tab)}
                  className={cn(
                    'rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold transition',
                    viewTab === tab ? 'bg-brand-50 text-brand-900' : 'text-ink-400 hover:text-ink',
                  )}
                >
                  {label}
                </button>
              ))}
            </span>
          </div>

          <div className="grid gap-3 xl:grid-cols-[1.5fr_0.9fr]">
            <div>
              {viewTab === '3d' ? (
                renderViewer()
              ) : viewTab === 'source' ? (
                renderSource()
              ) : (
                <div className="grid gap-3 lg:grid-cols-2">
                  {renderSource()}
                  {renderViewer()}
                </div>
              )}
              <p className="mt-1.5 text-[11px] text-ink-400">
                The 3D map is rebuilt from the detected structured geometry — the original drawing on the left is a
                reference layer only.
              </p>

              {selectedStructure ? (
                <div className="mt-3 rounded-xl border border-ink/8 p-2.5">
                  <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-ink-300">
                    Edit structure · {selectedStructure.type}
                    {selectedStructure.label ? ` · ${selectedStructure.label}` : ''}
                  </p>
                  <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-4">
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                      Type
                      <select
                        className="field-select mt-0.5 h-7 px-1.5 text-[11.5px]"
                        value={selectedStructure.type}
                        onChange={(e) => updateStructure({ type: e.target.value })}
                      >
                        {STRUCTURE_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                      Label
                      <input
                        className="field-input mt-0.5 h-7 px-2 text-[11.5px]"
                        value={selectedStructure.label ?? ''}
                        onChange={(e) => updateStructure({ label: e.target.value || null })}
                      />
                    </label>
                    {(['x', 'z', 'width', 'depth', 'height', 'rotation'] as const).map((key) => (
                      <label key={key} className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                        {key}
                        <input
                          className="field-input mt-0.5 h-7 px-2 text-[11.5px]"
                          value={String(selectedStructure[key] ?? (key === 'height' ? 2.8 : 0))}
                          onChange={(event) => updateStructure({ [key]: Number(event.target.value) || 0 })}
                        />
                      </label>
                    ))}
                  </div>
                  <div className="mt-1.5">
                    <Button size="sm" variant="ghost" className="text-red-600" leftIcon={<Trash2 className="h-3 w-3" />} onClick={removeStructure}>
                      Delete structure
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="space-y-2.5">
              {selectedBay && selectedBayLevel ? (
                <div className="rounded-xl border border-ink/8 p-2.5">
                  <div className="mb-1.5 flex items-center justify-between">
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Selected bay</p>
                    {selectedBay.confidence < 0.7 ? (
                      <Badge className="border-sun-200 bg-sun-50 text-sun-800">Needs review · {Math.round(selectedBay.confidence * 100)}%</Badge>
                    ) : (
                      <Badge className="border-leaf-200 bg-leaf-50 text-leaf-800">{Math.round(selectedBay.confidence * 100)}% confidence</Badge>
                    )}
                  </div>
                  <dl className="mb-2 grid grid-cols-2 gap-x-3 gap-y-1 text-[11.5px]">
                    <div>
                      <dt className="text-ink-300">Parking number</dt>
                      <dd className="font-mono font-bold text-ink">{selectedBay.label.trim() || 'Unlabelled'}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-300">Basement / level</dt>
                      <dd className="font-semibold text-ink">
                        {basement.name} · {selectedBayLevel.name}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-300">Dimensions</dt>
                      <dd className="text-ink">{describeBayDimensions(selectedBay, selectedBayLevel)}</dd>
                    </div>
                    <div>
                      <dt className="text-ink-300">BMP record</dt>
                      <dd className="text-ink">
                        {selectedSlot ? (
                          <>
                            <span className="font-semibold">{selectedSlot.parkingNumber}</span> ·{' '}
                            <span style={{ color: SLOT_STATUS_META[selectedSlot.status].hex }}>
                              {SLOT_STATUS_META[selectedSlot.status].label}
                            </span>
                            {selectedSlot.allocatedCustomerName ? ` · ${selectedSlot.allocatedCustomerName}` : ''}
                          </>
                        ) : (
                          'Not mapped'
                        )}
                      </dd>
                    </div>
                  </dl>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['label', 'x', 'z', 'width', 'depth', 'rotation'] as const).map((key) => (
                      <label key={key} className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                        {key}
                        <input
                          className="field-input mt-0.5 h-7 px-2 text-[11.5px]"
                          value={String(selectedBay[key])}
                          onChange={(event) =>
                            updateSelected(
                              key === 'label' ? { label: event.target.value } : { [key]: Number(event.target.value) || 0 },
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                  {selectedBay.note ? <p className="mt-1.5 text-[11px] text-ink-400">Detection note: {selectedBay.note}</p> : null}
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    <Button size="sm" variant="ghost" className="text-red-600" leftIcon={<Trash2 className="h-3 w-3" />} onClick={removeBay}>
                      Delete
                    </Button>
                    <Button size="sm" variant="ghost" leftIcon={<Plus className="h-3 w-3" />} onClick={addBay}>
                      Add bay
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-ink/8 p-2.5 text-[11.5px] text-ink-400">
                  Select a bay in the 3D preview or the list to inspect its BMP record, confidence and dimensions.
                </div>
              )}

              <div className="rounded-xl border border-ink/8">
                <div className="flex flex-wrap items-center justify-between gap-1 border-b border-ink/8 px-2.5 py-1.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">
                    Detected bays ({level?.bays.length ?? 0})
                    {lowConfCount > 0 ? <span className="ml-1 text-sun-700">· {lowConfCount} low-confidence</span> : null}
                  </p>
                  <div className="flex items-center gap-1">
                    <label className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] font-semibold text-ink-400">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 accent-[#0e9fa1]"
                        checked={lowConfOnly}
                        onChange={(e) => setLowConfOnly(e.target.checked)}
                      />
                      Low-confidence only
                    </label>
                    <Button size="sm" variant="ghost" onClick={autoMap} leftIcon={<Wand2 className="h-3 w-3" />}>
                      Match labels
                    </Button>
                  </div>
                </div>
                <div className="scroll-thin max-h-[220px] overflow-y-auto">
                  {(level?.bays ?? [])
                    .filter((bay) => !lowConfOnly || bay.confidence < 0.7)
                    .map((bay) => (
                      <div
                        key={bay.id}
                        className={cn('flex items-center gap-1.5 border-b border-ink/5 px-2 py-1.5 last:border-0', selectedBayId === bay.id && 'bg-brand-50')}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedBayId(bay.id);
                            setSelectedStructureId(null);
                          }}
                          className="flex w-20 shrink-0 items-center gap-1 truncate text-left font-mono text-[11px] font-bold text-ink"
                        >
                          {bay.label.trim() || <span className="font-sans text-[10px] font-semibold text-sun-700">Unlabelled</span>}
                        </button>
                        <span className={cn('w-9 shrink-0 text-[10px]', bay.confidence < 0.7 ? 'font-bold text-sun-700' : 'text-ink-300')}>
                          {Math.round(bay.confidence * 100)}%
                        </span>
                        <select
                          className="field-select h-6 flex-1 px-1.5 text-[10.5px]"
                          aria-label={`Map ${bay.label || bay.id} to a BMP parking record`}
                          value={mappings[bay.id] ?? ''}
                          onChange={(event) => setMappings((prev) => ({ ...prev, [bay.id]: event.target.value }))}
                        >
                          <option value="">Not mapped</option>
                          {slots.map((slot) => (
                            <option key={slot.id} value={slot.id}>
                              {slot.parkingNumber} ({slot.status})
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  {(level?.bays ?? []).length === 0 ? (
                    <p className="px-2.5 py-3 text-[11.5px] text-ink-400">No bays detected on this level yet. Use “Add bay” after selecting one, or re-import.</p>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border border-ink/8">
                <div className="flex items-center justify-between border-b border-ink/8 px-2.5 py-1.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">
                    Structures ({level?.structures.length ?? 0})
                  </p>
                  <Button size="sm" variant="ghost" leftIcon={<Plus className="h-3 w-3" />} onClick={addStructure}>
                    Add core
                  </Button>
                </div>
                <div className="scroll-thin max-h-[140px] overflow-y-auto">
                  {(level?.structures ?? []).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        setSelectedStructureId(s.id);
                        setSelectedBayId(null);
                      }}
                      className={cn(
                        'flex w-full items-center justify-between border-b border-ink/5 px-2.5 py-1.5 text-left text-[11px] last:border-0',
                        selectedStructureId === s.id ? 'bg-brand-50 font-semibold text-brand-900' : 'text-ink-500 hover:bg-paper',
                      )}
                    >
                      <span>
                        {s.type}
                        {s.label ? <span className="text-ink-300"> · {s.label}</span> : null}
                      </span>
                      <span className="text-[10px] text-ink-300">
                        {s.width}×{s.depth}
                      </span>
                    </button>
                  ))}
                  {(level?.structures ?? []).length === 0 ? (
                    <p className="px-2.5 py-2.5 text-[11.5px] text-ink-400">No walls, cores, ramps or aisles detected on this level.</p>
                  ) : null}
                </div>
              </div>

              <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-2.5">
                <p className="flex items-center gap-1.5 text-[10.5px] font-bold uppercase tracking-wider text-brand-800">
                  <Sparkles className="h-3.5 w-3.5" /> AI mapping suggestions
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-ink-400">
                  MAP_SUGGEST compares detected bay labels with unmapped BMP records. Suggestions are never applied or
                  published without your review.
                </p>
                <Button
                  size="sm"
                  className="mt-2"
                  variant="outline"
                  loading={aiLoading}
                  disabled={slots.length === 0 || levels.length === 0}
                  leftIcon={<Sparkles className="h-3.5 w-3.5" />}
                  onClick={() => void runAiSuggest()}
                >
                  Suggest mappings
                </Button>
                {aiSuggestions ? (
                  aiSuggestions.length === 0 ? (
                    <p className="mt-2 text-[11.5px] text-ink-400">No confident matches were found.</p>
                  ) : (
                    <div className="mt-2 space-y-2">
                      <div className="scroll-thin max-h-44 space-y-1.5 overflow-y-auto">
                        {aiSuggestions.map((suggestion, index) => (
                          <div key={`${suggestion.parkingNumber}-${suggestion.bayId}`} className="rounded-lg border border-ink/8 bg-white p-1.5">
                            <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-600">
                              <input
                                type="checkbox"
                                className="h-3.5 w-3.5 accent-[#0e9fa1]"
                                checked={suggestion.selected}
                                onChange={(event) =>
                                  setAiSuggestions((prev) =>
                                    prev?.map((entry, i) => (i === index ? { ...entry, selected: event.target.checked } : entry)) ?? null,
                                  )
                                }
                                aria-label={`Accept AI mapping for ${suggestion.parkingNumber}`}
                              />
                              <span className="font-mono">{suggestion.parkingNumber}</span>
                              <span className="text-ink-300">→</span>
                              <span className="font-mono">{suggestion.nodeName.replace(/__.*$/, '')}</span>
                              <span className="ml-auto text-ink-300">{Math.round(suggestion.confidence * 100)}%</span>
                            </label>
                          </div>
                        ))}
                      </div>
                      <div className="flex gap-1.5">
                        <Button size="sm" onClick={applyAiSuggestions} disabled={aiSuggestions.filter((s) => s.selected).length === 0} leftIcon={<Check className="h-3.5 w-3.5" />}>
                          Apply selected
                        </Button>
                        <Button size="sm" variant="ghost" leftIcon={<X className="h-3.5 w-3.5" />} onClick={() => setAiSuggestions(null)}>
                          Reject all
                        </Button>
                      </div>
                    </div>
                  )
                ) : null}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="ghost" disabled={undoStack.length === 0} onClick={undo} leftIcon={<Undo2 className="h-3.5 w-3.5" />}>
              Undo
            </Button>
            <Button size="sm" variant="ghost" disabled={redoStack.length === 0} onClick={redo} leftIcon={<Redo2 className="h-3.5 w-3.5" />}>
              Redo
            </Button>
            <Button size="sm" variant="outline" loading={saving} onClick={() => void saveEdits()} leftIcon={<Save className="h-3.5 w-3.5" />}>
              Save draft edits
            </Button>
            <span className="text-[11.5px] text-ink-400">{mappedCount} bay(s) mapped</span>
            <Button
              size="sm"
              className="ml-auto"
              disabled={mappedCount === 0}
              onClick={() => setPublishOpen(true)}
              leftIcon={<Send className="h-3.5 w-3.5" />}
            >
              Publish mappings
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={publishOpen}
        onOpenChange={setPublishOpen}
        title="Publish these mappings?"
        description={`${mappedCount} detected bay(s) will be linked to BMP parking records. Existing bookings and allocations are not changed; only the 3D anchor of the mapped bays is updated.`}
        confirmLabel="Publish mappings"
        loading={publishing}
        onConfirm={() => void publish()}
      >
        <div className="rounded-xl bg-paper p-3 text-[12px] text-ink-500">
          <p className="flex items-center gap-1.5 font-semibold text-ink">
            <CheckCircle2 className="h-3.5 w-3.5 text-leaf-600" /> Review before publishing
          </p>
          <p className="mt-1">Unlabelled or low-confidence bays should be corrected first. The original drawing file is preserved.</p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
