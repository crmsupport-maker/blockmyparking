import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Ban,
  Building2,
  CarFront,
  Compass,
  Download,
  Eye,
  FileSpreadsheet,
  Image as ImageIcon,
  LayoutGrid,
  List,
  Lock,
  MoreHorizontal,
  Pencil,
  Plus,
  Power,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  Wrench,
} from 'lucide-react';
import { ParkingLayout } from '@/components/ParkingLayout';
import { ParkingModel3D } from '@/components/features/ParkingModel3D';
import { LayoutImporter } from '@/components/features/LayoutImporter';
import { SlotStatusPill, SlotTypePill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/controls';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import { Alert, EmptyState, Field, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { Pagination } from '@/components/ui/Pagination';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useSettings } from '@/hooks/useAdminData';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { useAllSlots } from '@/hooks/useSlots';
import { api } from '@/lib/api';
import { SLOT_STATUS_META, SLOT_STATUS_ORDER, SLOT_TYPE_META, SLOT_TYPE_ORDER } from '@/lib/constants';
import { exportRowsToCsv, exportRowsToXlsx, slotsToRows } from '@/lib/importExport';
import { computeWindow, searchDebounceMs } from '@/lib/virtualList';
import {
  ALLOWED_LAYOUT_MIME,
  MAX_LAYOUT_BYTES,
  cn,
  downloadBase64,
  fileToBase64,
  formatBytes,
  formatDateTime,
  getErrorMessage,
  tsToMillis,
} from '@/lib/utils';
import type { SlotDoc, SlotStatus, SlotType } from '@/types';
import { InventoryImportModal } from './InventoryImportModal';
import { SlotFormModal } from './SlotFormModal';
import { WayfindingEditor } from './WayfindingEditor';

type ViewMode = 'table' | 'layout';
type OverrideAction = 'reserve' | 'mark_unavailable' | 'mark_available' | 'mark_occupied';
type StatusFilter = 'all' | SlotStatus;
type TypeFilter = 'all' | SlotType;

const OVERRIDE_META: Record<OverrideAction, { label: string; description: string; button: string }> = {
  reserve: {
    label: 'Reserve for society use',
    description: 'Holds the bay as Reserved (e.g. visitor, emergency or staff parking). Residents cannot request it.',
    button: 'Reserve bay',
  },
  mark_unavailable: {
    label: 'Mark unavailable',
    description: 'Blocks the bay for maintenance or other operational reasons. It disappears from customer availability.',
    button: 'Mark unavailable',
  },
  mark_available: {
    label: 'Release back to available',
    description: 'Returns a Reserved or Unavailable bay to the open pool for residents to request.',
    button: 'Mark available',
  },
  mark_occupied: {
    label: 'Record as occupied (handover)',
    description: 'Marks an already-allocated bay as Occupied once the vehicle is parked. The allotment and letter stay valid.',
    button: 'Mark occupied',
  },
};

function overrideActionsFor(status: SlotStatus): OverrideAction[] {
  switch (status) {
    case 'available':
      return ['reserve', 'mark_unavailable'];
    case 'reserved':
      return ['mark_unavailable', 'mark_available'];
    case 'unavailable':
      return ['mark_available'];
    case 'allocated':
      return ['mark_occupied'];
    default:
      return [];
  }
}

interface LayoutPreview {
  basementId: string;
  fileName: string;
  mimeType: string;
  base64: string;
}

export function InventoryManager({ scope }: { scope: 'admin' | 'editor' }) {
  const { role, hasPerm } = useAuth();
  const { settings } = useSettings(true);
  const { projects, blocks, basements, loading: catalogLoading, error: catalogError } = useStaffCatalog(true);
  const { slots, loading: slotsLoading, error: slotsError } = useAllSlots(true);
  const toast = useToast();

  const editorBlocked = role === 'editor' && !settings.permissions.editorCanManageInventory;
  const canManage = hasPerm('inventory.manage') && !editorBlocked;
  const canDelete = hasPerm('inventory.delete');
  const canImport = hasPerm('inventory.import');
  const canOverride = hasPerm('slot.override');
  const canToggleActive = role === 'admin' || role === 'developer';
  const canExport = hasPerm('reports.export');
  const canUploadLayout = canManage;

  // ── Scope selection ───────────────────────────────────────────────────────
  const [projectId, setProjectId] = useState('');
  const [blockId, setBlockId] = useState('');
  const [basementId, setBasementId] = useState('');

  useEffect(() => {
    if (projects.length === 0) {
      if (projectId) setProjectId('');
      return;
    }
    if (!projects.some((p) => p.id === projectId)) setProjectId(projects[0].id);
  }, [projects, projectId]);

  useEffect(() => {
    const inProject = blocks.filter((b) => b.projectId === projectId);
    if (!inProject.some((b) => b.id === blockId)) setBlockId(inProject[0]?.id ?? '');
  }, [blocks, projectId, blockId]);

  useEffect(() => {
    const inBlock = basements.filter((b) => b.blockId === blockId);
    if (!inBlock.some((b) => b.id === basementId)) setBasementId(inBlock[0]?.id ?? '');
  }, [basements, blockId, basementId]);

  const projectBlocks = useMemo(() => blocks.filter((b) => b.projectId === projectId), [blocks, projectId]);
  const blockBasements = useMemo(() => basements.filter((b) => b.blockId === blockId), [basements, blockId]);
  const selectedProject = projects.find((p) => p.id === projectId) ?? null;
  const selectedBlock = blocks.find((b) => b.id === blockId) ?? null;
  const selectedBasement = basements.find((b) => b.id === basementId) ?? null;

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

  // ── View + filters ────────────────────────────────────────────────────────
  const [view, setView] = useState<ViewMode>('table');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all');
  const [tableScrollTop, setTableScrollTop] = useState(0);
  const tableScrollRef = useRef<HTMLDivElement | null>(null);
  const debouncedSearch = useDebouncedValue(search, searchDebounceMs(search));

  const basementSlots = useMemo(
    () => (basementId ? slots.filter((s) => s.basementId === basementId) : []),
    [slots, basementId],
  );

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<SlotStatus, number>> = {};
    for (const slot of basementSlots) counts[slot.status] = (counts[slot.status] ?? 0) + 1;
    return counts;
  }, [basementSlots]);

  const filteredSlots = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase();
    return basementSlots.filter((slot) => {
      if (statusFilter !== 'all' && slot.status !== statusFilter) return false;
      if (typeFilter !== 'all' && slot.slotType !== typeFilter) return false;
      if (
        needle &&
        !`${slot.parkingNumber} ${slot.parkingId} ${slot.allocatedCustomerName ?? ''} ${slot.notes ?? ''}`
          .toLowerCase()
          .includes(needle)
      ) {
        return false;
      }
      return true;
    });
  }, [basementSlots, debouncedSearch, statusFilter, typeFilter]);

  // Windowing: only the rows inside the scroll viewport are rendered, with
  // spacer rows keeping the scrollbar honest for thousands of bays.
  const INVENTORY_PAGE_SIZE = 10;
  const INVENTORY_ROW_H = 57;
  const INVENTORY_VIEWPORT_H = 520;

  useEffect(() => {
    if (tableScrollRef.current) tableScrollRef.current.scrollTop = 0;
    setTableScrollTop(0);
  }, [debouncedSearch, statusFilter, typeFilter, basementId]);

  const inventoryWindow = useMemo(
    () =>
      computeWindow({
        itemCount: filteredSlots.length,
        rowHeight: INVENTORY_ROW_H,
        viewportHeight: INVENTORY_VIEWPORT_H,
        scrollTop: tableScrollTop,
        overscan: 10,
      }),
    [filteredSlots.length, tableScrollTop],
  );
  const visibleSlots = filteredSlots.slice(inventoryWindow.start, inventoryWindow.end);
  const tailSpacer = Math.max(
    0,
    inventoryWindow.totalHeight - inventoryWindow.offsetTop - visibleSlots.length * INVENTORY_ROW_H,
  );
  const totalPages = Math.max(1, Math.ceil(filteredSlots.length / INVENTORY_PAGE_SIZE));
  const currentPage = Math.min(Math.floor(tableScrollTop / (INVENTORY_PAGE_SIZE * INVENTORY_ROW_H)) + 1, totalPages);
  const jumpToPage = (next: number) => {
    const top = (next - 1) * INVENTORY_PAGE_SIZE * INVENTORY_ROW_H;
    if (tableScrollRef.current) tableScrollRef.current.scrollTop = top;
    setTableScrollTop(top);
  };

  const typesPresent = useMemo(
    () => SLOT_TYPE_ORDER.filter((t) => basementSlots.some((s) => s.slotType === t)),
    [basementSlots],
  );

  // ── Modal state ───────────────────────────────────────────────────────────
  const [formOpen, setFormOpen] = useState(false);
  const [editingSlot, setEditingSlot] = useState<SlotDoc | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [inspectorSlotId, setInspectorSlotId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SlotDoc | null>(null);
  const [toggleTarget, setToggleTarget] = useState<SlotDoc | null>(null);
  const [overrideTarget, setOverrideTarget] = useState<SlotDoc | null>(null);
  const [overrideAction, setOverrideAction] = useState<OverrideAction>('reserve');
  const [overrideNote, setOverrideNote] = useState('');
  const [busy, setBusy] = useState(false);

  const inspectorSlot = inspectorSlotId ? slots.find((s) => s.id === inspectorSlotId) ?? null : null;

  const openAdd = () => {
    setEditingSlot(null);
    setFormOpen(true);
  };
  const openEdit = (slot: SlotDoc) => {
    setInspectorSlotId(null);
    setEditingSlot(slot);
    setFormOpen(true);
  };
  const openOverride = (slot: SlotDoc) => {
    const actions = overrideActionsFor(slot.status);
    if (actions.length === 0) return;
    setInspectorSlotId(null);
    setOverrideAction(actions[0]);
    setOverrideNote('');
    setOverrideTarget(slot);
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await api.deleteSlot({ slotId: deleteTarget.id });
      toast.success('Parking deleted', res.message);
      setDeleteTarget(null);
    } catch (err) {
      toast.error('Could not delete parking', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async () => {
    if (!toggleTarget) return;
    setBusy(true);
    try {
      const res = await api.saveSlot({
        slot: {
          id: toggleTarget.id,
          projectId: toggleTarget.projectId,
          blockId: toggleTarget.blockId,
          basementId: toggleTarget.basementId,
          parkingNumber: toggleTarget.parkingNumber,
          slotType: toggleTarget.slotType,
          floorOrZone: toggleTarget.floorOrZone,
          row: toggleTarget.row,
          col: toggleTarget.col,
          dimensions: toggleTarget.dimensions,
          notes: toggleTarget.notes,
          isActive: !toggleTarget.isActive,
        },
      });
      toast.success(toggleTarget.isActive ? 'Parking deactivated' : 'Parking activated', res.message);
      setToggleTarget(null);
    } catch (err) {
      toast.error('Could not change parking status', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOverride = async () => {
    if (!overrideTarget) return;
    setBusy(true);
    try {
      const res = await api.overrideSlot({
        slotId: overrideTarget.id,
        action: overrideAction,
        note: overrideNote.trim() || undefined,
      });
      toast.success('Parking status updated', res.message);
      setOverrideTarget(null);
    } catch (err) {
      toast.error('Override failed', getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  // ── Export ────────────────────────────────────────────────────────────────
  const exportSlots = (format: 'xlsx' | 'csv') => {
    const rows = slotsToRows(filteredSlots);
    const base = `bmp-inventory-${(selectedBasement?.code ?? 'basement').toLowerCase()}-${new Date().toISOString().slice(0, 10)}`;
    if (format === 'csv') exportRowsToCsv(`${base}.csv`, rows);
    else void exportRowsToXlsx(`${base}.xlsx`, 'Parking slots', rows);
    toast.success('Inventory exported', `${filteredSlots.length} bays exported as ${format.toUpperCase()}.`);
  };

  // ── Layout reference image ────────────────────────────────────────────────
  const layoutInputRef = useRef<HTMLInputElement | null>(null);
  const [layoutPreview, setLayoutPreview] = useState<LayoutPreview | null>(null);
  const [layoutModalOpen, setLayoutModalOpen] = useState(false);
  const [layoutLoading, setLayoutLoading] = useState(false);
  const [layoutUploading, setLayoutUploading] = useState(false);
  const [wayfindingOpen, setWayfindingOpen] = useState(false);

  useEffect(() => {
    setLayoutPreview(null);
    setLayoutModalOpen(false);
  }, [basementId]);

  const handleViewLayout = async () => {
    if (!selectedBasement) return;
    if (layoutPreview && layoutPreview.basementId === selectedBasement.id) {
      setLayoutModalOpen(true);
      return;
    }
    setLayoutLoading(true);
    try {
      const res = await api.getLayoutReference({ basementId: selectedBasement.id });
      if (!res) {
        toast.info('No layout image', 'No reference layout image has been uploaded for this basement yet.');
        return;
      }
      setLayoutPreview({
        basementId: selectedBasement.id,
        fileName: res.fileName,
        mimeType: res.contentType,
        base64: res.base64,
      });
      setLayoutModalOpen(true);
    } catch (err) {
      toast.error('Could not load layout image', getErrorMessage(err));
    } finally {
      setLayoutLoading(false);
    }
  };

  const handleLayoutFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (layoutInputRef.current) layoutInputRef.current.value = '';
    if (!file || !selectedBasement) return;
    if (!ALLOWED_LAYOUT_MIME.includes(file.type)) {
      toast.error('Unsupported image', 'Upload a PNG, JPG or WEBP image for the layout reference.');
      return;
    }
    if (file.size > MAX_LAYOUT_BYTES) {
      toast.error('Image too large', `The layout image must be ${formatBytes(MAX_LAYOUT_BYTES)} or smaller.`);
      return;
    }
    setLayoutUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await api.uploadLayoutReference({
        basementId: selectedBasement.id,
        fileName: file.name,
        contentType: file.type,
        base64,
      });
      toast.success('Layout reference saved', res.message);
      setLayoutPreview(null);
    } catch (err) {
      toast.error('Upload failed', getErrorMessage(err));
    } finally {
      setLayoutUploading(false);
    }
  };

  // ── Render ────────────────────────────────────────────────────────────────
  const loading = catalogLoading || slotsLoading;
  const loadError = catalogError || slotsError;
  const hasCatalog = projects.length > 0 && blocks.length > 0 && basements.length > 0;
  const basementInactive = selectedBasement?.status !== 'active';
  const layoutRef = selectedBasement?.layoutReference ?? null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'editor' ? 'Editor workspace' : 'Operations'}
        title="Parking inventory"
        description="Every bay in the society — browse the live layout, add or edit bays, import spreadsheets and manage holds, maintenance blocks and handovers."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canExport ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button variant="outline" leftIcon={<Download className="h-4 w-4" />} disabled={!selectedBasement || filteredSlots.length === 0}>
                    Export
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLabel>Export {filteredSlots.length} bays in view</DropdownMenuLabel>
                  <DropdownMenuItem onSelect={() => exportSlots('xlsx')}>
                    <FileSpreadsheet /> Excel workbook (.xlsx)
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => exportSlots('csv')}>
                    <Download /> CSV file (.csv)
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {canImport ? (
              <Button
                variant="outline"
                leftIcon={<Upload className="h-4 w-4" />}
                onClick={() => setImportOpen(true)}
                disabled={!hasCatalog}
              >
                Import
              </Button>
            ) : null}
            {canManage ? (
              <Button
                variant="primary"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={openAdd}
                disabled={!selectedBasement || basementInactive}
                title={!selectedBasement ? 'Select a basement first' : basementInactive ? 'Activate the basement before adding bays' : undefined}
              >
                Add parking
              </Button>
            ) : null}
          </div>
        }
      />

      {editorBlocked ? (
        <Alert
          tone="warning"
          title="Inventory editing is switched off for Editors"
          action={<Lock className="h-4 w-4 text-sun-700" aria-hidden />}
        >
          The Developer has disabled inventory management for Editor accounts. You can still browse the layout and current bay details; ask a
          Developer to enable <span className="font-semibold">Editor can manage inventory</span> under Editor permissions.
        </Alert>
      ) : null}

      {loadError ? (
        <Alert tone="error" title="Some inventory data could not be loaded">
          {loadError}
        </Alert>
      ) : null}

      {!hasCatalog && !loading ? (
        <EmptyState
          icon={<Building2 className="h-5.5 w-5.5" />}
          title="No projects, blocks or basements yet"
          description="Parking bays live inside a basement. Ask an Admin or Developer to create the project structure under Projects & blocks first."
        />
      ) : (
        <>
          {/* Scope selector */}
          <section className="card p-4 sm:p-5">
            <div className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="inv-project" className="field-label">
                  Project
                </label>
                <select
                  id="inv-project"
                  value={projectId}
                  onChange={(e) => handleProjectChange(e.target.value)}
                  className="field-select"
                  disabled={catalogLoading}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.code}){p.status !== 'active' ? ' · inactive' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-block" className="field-label">
                  Block / tower
                </label>
                <select
                  id="inv-block"
                  value={blockId}
                  onChange={(e) => handleBlockChange(e.target.value)}
                  className="field-select"
                  disabled={catalogLoading || projectBlocks.length === 0}
                >
                  {projectBlocks.length === 0 ? <option value="">No blocks in this project</option> : null}
                  {projectBlocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code}){b.status !== 'active' ? ' · inactive' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="inv-basement" className="field-label">
                  Basement
                </label>
                <select
                  id="inv-basement"
                  value={basementId}
                  onChange={(e) => setBasementId(e.target.value)}
                  className="field-select"
                  disabled={catalogLoading || blockBasements.length === 0}
                >
                  {blockBasements.length === 0 ? <option value="">No basements in this block</option> : null}
                  {blockBasements.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code}) · Level {b.level}{b.status !== 'active' ? ' · inactive' : ''}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {selectedBasement ? (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ink/6 pt-4">
                <span className="inline-flex items-center gap-1.5 rounded-md bg-ink px-2.5 py-1 text-[11.5px] font-bold text-white">
                  <CarFront className="h-3.5 w-3.5" aria-hidden />
                  {basementSlots.length} bays
                </span>
                {SLOT_STATUS_ORDER.filter((status) => (statusCounts[status] ?? 0) > 0).map((status) => (
                  <span
                    key={status}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] font-semibold',
                      SLOT_STATUS_META[status].chip,
                    )}
                  >
                    <span className={cn('h-1.5 w-1.5 rounded-full', SLOT_STATUS_META[status].dot)} aria-hidden />
                    {SLOT_STATUS_META[status].short} · {statusCounts[status]}
                  </span>
                ))}
                {basementInactive ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-sun-200 bg-sun-50 px-2.5 py-1 text-[11.5px] font-semibold text-sun-800">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden /> Basement inactive
                  </span>
                ) : null}
              </div>
            ) : null}
          </section>

          {!selectedBasement ? (
            <EmptyState
              icon={<Building2 className="h-5.5 w-5.5" />}
              title="This block has no basements yet"
              description="Create a basement under Projects & blocks so parking bays can be added to it."
            />
          ) : (
            <section className="card overflow-hidden">
              {/* Card header with view toggle */}
              <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white text-brand-700 shadow-sm ring-1 ring-ink/8">
                    <LayoutGrid className="h-4.5 w-4.5" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <h2 className="truncate font-display text-[17px] font-bold tracking-tight text-ink">
                      {selectedBasement.name} <span className="font-mono text-[13px] font-semibold text-ink-400">({selectedBasement.code})</span>
                    </h2>
                    <p className="truncate text-[12.5px] text-ink-400">
                      {selectedBlock?.name} · {selectedProject?.name} · Level {selectedBasement.level}
                    </p>
                  </div>
                </div>
                <div className="inline-flex w-fit shrink-0 items-center gap-1 rounded-md bg-ink/[0.06] p-1" role="tablist" aria-label="Inventory view">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'table'}
                    onClick={() => setView('table')}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold transition',
                      view === 'table' ? 'bg-white text-ink shadow-sm' : 'text-ink-500 hover:text-ink',
                    )}
                  >
                    <List className="h-3.5 w-3.5" aria-hidden /> Table
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={view === 'layout'}
                    onClick={() => setView('layout')}
                    className={cn(
                      'inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] font-semibold transition',
                      view === 'layout' ? 'bg-white text-ink shadow-sm' : 'text-ink-500 hover:text-ink',
                    )}
                  >
                    <LayoutGrid className="h-3.5 w-3.5" aria-hidden /> Layout map
                  </button>
                </div>
              </div>

              {view === 'layout' ? (
                <div className="space-y-4 p-4 sm:p-5">
                  {/* Layout reference strip */}
                  <div className="flex flex-col gap-3 rounded-lg border border-ink/8 bg-paper/40 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white text-sky-ink-700 shadow-sm ring-1 ring-ink/8">
                        <ImageIcon className="h-4.5 w-4.5" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="text-[13px] font-bold text-ink">Basement layout reference</p>
                        {layoutRef ? (
                          <p className="truncate text-[12px] text-ink-400" title={layoutRef.fileName}>
                            {layoutRef.fileName} · uploaded {formatDateTime(layoutRef.updatedAt)} · {formatBytes(layoutRef.size)}
                          </p>
                        ) : (
                          <p className="text-[12px] text-ink-400">No reference image uploaded yet — upload the architect’s plan for staff reference.</p>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {layoutRef ? (
                        <Button
                          size="sm"
                          variant="outline"
                          loading={layoutLoading}
                          onClick={() => void handleViewLayout()}
                          leftIcon={<Eye className="h-3.5 w-3.5" />}
                        >
                          View layout
                        </Button>
                      ) : null}
                      {canUploadLayout ? (
                        <>
                          <input
                            ref={layoutInputRef}
                            type="file"
                            accept={ALLOWED_LAYOUT_MIME.join(',')}
                            className="sr-only"
                            onChange={(e) => void handleLayoutFile(e)}
                            disabled={layoutUploading}
                          />
                          <Button
                            size="sm"
                            variant={layoutRef ? 'ghost' : 'dark'}
                            loading={layoutUploading}
                            onClick={() => layoutInputRef.current?.click()}
                            leftIcon={<Upload className="h-3.5 w-3.5" />}
                          >
                            {layoutRef ? 'Replace image' : 'Upload layout image'}
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  <ParkingModel3D basement={selectedBasement} slots={basementSlots} canManage={canUploadLayout} />

                  <LayoutImporter basement={selectedBasement} slots={basementSlots} canManage={canUploadLayout} />

                  {canUploadLayout ? (
                    <div className="flex flex-col gap-3 rounded-lg border border-ink/8 bg-paper/40 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-white text-brand-700 shadow-sm ring-1 ring-ink/8">
                          <Compass className="h-4.5 w-4.5" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[13px] font-bold text-ink">Indoor wayfinding</p>
                          <p className="truncate text-[12px] text-ink-400">
                            {selectedBasement.wayfinding?.nodes?.length
                              ? `${selectedBasement.wayfinding.nodes.length} points · ${selectedBasement.wayfinding.edges?.length ?? 0} connections configured.`
                              : 'Not configured yet — residents cannot get walking directions on the 3D map.'}
                          </p>
                        </div>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => setWayfindingOpen(true)} leftIcon={<Compass className="h-3.5 w-3.5" />}>
                        Configure navigation
                      </Button>
                    </div>
                  ) : null}

                  <ParkingLayout
                    slots={basementSlots}
                    mode="staff"
                    loading={slotsLoading}
                    onSelect={(slot) => setInspectorSlotId(slot.id)}
                    emptyTitle={`No bays in ${selectedBasement.name} yet`}
                    emptyDescription={
                      canManage
                        ? 'Use “Add parking” above or “Import” to load this basement’s bays. They will appear on the layout map instantly.'
                        : 'No parking bays have been added to this basement yet.'
                    }
                  />
                </div>
              ) : (
                <>
                  {/* Table toolbar */}
                  <div className="flex flex-col gap-2.5 border-b border-ink/8 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5">
                    <div className="relative flex-1">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
                      <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search parking number, ID, resident or note…"
                        aria-label="Search parking bays"
                        className="h-10 w-full rounded-md border border-ink/10 bg-paper/50 pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/10"
                      />
                    </div>
                    <div className="flex items-center gap-2">
                      <select
                        value={statusFilter}
                        onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
                        aria-label="Filter by status"
                        className="field-select h-10 flex-1 text-[13px] sm:w-[172px] sm:flex-none"
                      >
                        <option value="all">All statuses</option>
                        {SLOT_STATUS_ORDER.filter((s) => (statusCounts[s] ?? 0) > 0 || statusFilter === s).map((s) => (
                          <option key={s} value={s}>
                            {SLOT_STATUS_META[s].short} ({(statusCounts[s] ?? 0)})
                          </option>
                        ))}
                      </select>
                      <select
                        value={typeFilter}
                        onChange={(e) => setTypeFilter(e.target.value as TypeFilter)}
                        aria-label="Filter by slot type"
                        className="field-select h-10 flex-1 text-[13px] sm:w-[164px] sm:flex-none"
                      >
                        <option value="all">All slot types</option>
                        {typesPresent.map((t) => (
                          <option key={t} value={t}>
                            {SLOT_TYPE_META[t].label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {search || statusFilter !== 'all' || typeFilter !== 'all' ? (
                    <div className="flex flex-wrap items-center gap-1.5 border-b border-ink/8 bg-brand-50/40 px-4 py-2 sm:px-5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-ink-300">Active filters</span>
                      {search ? (
                        <span className="rounded-md border border-brand-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                          Search: {search}
                        </span>
                      ) : null}
                      {statusFilter !== 'all' ? (
                        <span className="rounded-md border border-brand-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                          {SLOT_STATUS_META[statusFilter].short}
                        </span>
                      ) : null}
                      {typeFilter !== 'all' ? (
                        <span className="rounded-md border border-brand-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-brand-800">
                          {SLOT_TYPE_META[typeFilter].label}
                        </span>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          setSearch('');
                          setStatusFilter('all');
                          setTypeFilter('all');
                        }}
                        className="ml-auto inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-semibold text-brand-800 transition hover:bg-white"
                      >
                        <RotateCcw className="h-3 w-3" aria-hidden /> Reset filters
                      </button>
                    </div>
                  ) : null}

                  {slotsLoading && slots.length === 0 ? (
                    <div className="p-5">
                      <ListSkeleton rows={5} />
                    </div>
                  ) : basementSlots.length === 0 ? (
                    <div className="p-5">
                      <EmptyState
                        icon={<CarFront className="h-5.5 w-5.5" />}
                        title={`No parking bays in ${selectedBasement.name} yet`}
                        description={
                          canManage
                            ? 'Add bays one at a time or import a spreadsheet from Excel/CSV. Every bay is mapped to a zone, row and column.'
                            : 'No parking bays have been added to this basement yet.'
                        }
                        action={
                          canManage ? (
                            <div className="flex flex-wrap justify-center gap-2">
                              <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={openAdd} disabled={basementInactive}>
                                Add parking
                              </Button>
                              {canImport ? (
                                <Button variant="outline" leftIcon={<Upload className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
                                  Import spreadsheet
                                </Button>
                              ) : null}
                            </div>
                          ) : undefined
                        }
                      />
                    </div>
                  ) : filteredSlots.length === 0 ? (
                    <div className="px-6 py-12 text-center">
                      <p className="text-sm font-semibold text-ink">No bays match these filters</p>
                      <p className="mt-1 text-sm text-ink-400">Try clearing the search or choosing a different status or type.</p>
                      <button
                        type="button"
                        className="mt-4 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline"
                        onClick={() => {
                          setSearch('');
                          setStatusFilter('all');
                          setTypeFilter('all');
                        }}
                      >
                        Reset filters
                      </button>
                    </div>
                  ) : (
                    <div
                      ref={tableScrollRef}
                      onScroll={(event) => setTableScrollTop(event.currentTarget.scrollTop)}
                      className="scroll-thin overflow-auto"
                      style={{ maxHeight: INVENTORY_VIEWPORT_H }}
                    >
                      <table className="w-full min-w-[960px] text-left text-sm">
                        <caption className="sr-only">
                          Parking bays in {selectedBasement.name}. {filteredSlots.length} bays match the current filters; use the search and
                          filters above to narrow the list.
                        </caption>
                        <thead className="sticky top-0 z-10 border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <tr>
                            <th className="px-4 py-3">Parking</th>
                            <th className="px-4 py-3">Type &amp; position</th>
                            <th className="px-4 py-3">Specs</th>
                            <th className="px-4 py-3">Status</th>
                            <th className="px-4 py-3">Allotted to</th>
                            <th className="px-4 py-3">Updated</th>
                            <th className="px-4 py-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {inventoryWindow.offsetTop > 0 ? (
                            <tr aria-hidden>
                              <td colSpan={7} className="p-0" style={{ height: inventoryWindow.offsetTop }} />
                            </tr>
                          ) : null}
                          {visibleSlots.map((slot) => (
                            <SlotRow
                              key={slot.id}
                              slot={slot}
                              canManage={canManage}
                              canOverride={canOverride}
                              canDelete={canDelete}
                              canToggleActive={canToggleActive}
                              onEdit={() => openEdit(slot)}
                              onOverride={() => openOverride(slot)}
                              onToggle={() => setToggleTarget(slot)}
                              onDelete={() => setDeleteTarget(slot)}
                            />
                          ))}
                          {tailSpacer > 0 ? (
                            <tr aria-hidden>
                              <td colSpan={7} className="p-0" style={{ height: tailSpacer }} />
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    </div>
                  )}

                  {basementSlots.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink/8 bg-paper/30 px-5 py-3 text-[12px] text-ink-400">
                      <span>
                        {basementSlots.length} bays in {selectedBasement.name}
                      </span>
                      <Pagination page={currentPage} pageSize={INVENTORY_PAGE_SIZE} total={filteredSlots.length} onPageChange={jumpToPage} />
                      <span className="hidden items-center gap-1.5 sm:inline-flex">
                        <Lock className="h-3.5 w-3.5" aria-hidden /> Staff view includes deactivated bays
                      </span>
                    </div>
                  ) : null}
                </>
              )}
            </section>
          )}
        </>
      )}

      {/* ── Add / edit slot ─────────────────────────────────────────────── */}
      <SlotFormModal
        open={formOpen}
        onOpenChange={setFormOpen}
        slot={editingSlot}
        projects={projects}
        blocks={blocks}
        basements={basements}
        defaultProjectId={projectId}
        defaultBlockId={blockId}
        defaultBasementId={basementId}
        onSaved={(message) => toast.success(editingSlot ? 'Parking updated' : 'Parking added', message)}
      />

      {/* ── Indoor wayfinding configuration ─────────────────────────────── */}
      {selectedBasement ? (
        <WayfindingEditor open={wayfindingOpen} onOpenChange={setWayfindingOpen} basement={selectedBasement} />
      ) : null}

      {/* ── Bulk import ─────────────────────────────────────────────────── */}
      {canImport ? (
        <InventoryImportModal
          open={importOpen}
          onOpenChange={setImportOpen}
          projects={projects}
          blocks={blocks}
          basements={basements}
          defaultProjectId={projectId}
          defaultBlockId={blockId}
          defaultBasementId={basementId}
        />
      ) : null}

      {/* ── Slot inspector (layout click) ───────────────────────────────── */}
      <Modal
        open={Boolean(inspectorSlot)}
        onOpenChange={(next) => {
          if (!next) setInspectorSlotId(null);
        }}
        title={inspectorSlot ? `Parking ${inspectorSlot.parkingNumber}` : 'Parking bay'}
        description={inspectorSlot ? inspectorSlot.parkingId : undefined}
        size="md"
        footer={
          inspectorSlot ? (
            <>
              {canDelete ? (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-600 hover:bg-red-50 hover:text-red-700"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectorSlot;
                    setInspectorSlotId(null);
                    setDeleteTarget(target);
                  }}
                >
                  Delete
                </Button>
              ) : null}
              {canToggleActive ? (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Power className="h-3.5 w-3.5" />}
                  onClick={() => {
                    const target = inspectorSlot;
                    setInspectorSlotId(null);
                    setToggleTarget(target);
                  }}
                >
                  {inspectorSlot.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              ) : null}
              {canOverride && overrideActionsFor(inspectorSlot.status).length > 0 ? (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Wrench className="h-3.5 w-3.5" />}
                  onClick={() => openOverride(inspectorSlot)}
                >
                  Override status
                </Button>
              ) : null}
              {canManage ? (
                <Button variant="primary" size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit(inspectorSlot)}>
                  Edit details
                </Button>
              ) : (
                <Button variant="outline" onClick={() => setInspectorSlotId(null)}>
                  Close
                </Button>
              )}
            </>
          ) : null
        }
      >
        {inspectorSlot ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <SlotStatusPill status={inspectorSlot.status} />
              <SlotTypePill type={inspectorSlot.slotType} />
              {!inspectorSlot.isActive ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-ink/10 bg-paper px-2.5 py-1 text-[11.5px] font-semibold text-ink-500">
                  <Ban className="h-3 w-3" aria-hidden /> Inactive
                </span>
              ) : null}
            </div>
            <dl className="grid gap-x-5 gap-y-3 rounded-lg border border-ink/8 bg-paper/40 p-4 text-[12.5px] sm:grid-cols-2">
              <InspectorRow label="Zone / floor" value={inspectorSlot.floorOrZone || 'Zone A'} />
              <InspectorRow label="Grid position" value={`Row ${inspectorSlot.row} · Column ${inspectorSlot.col}`} />
              <InspectorRow label="Dimensions" value={inspectorSlot.dimensions || '—'} />
              <InspectorRow label="Last updated" value={formatDateTime(inspectorSlot.updatedAt)} />
              <InspectorRow label="Allotted to" value={inspectorSlot.allocatedCustomerName || '—'} />
              <InspectorRow label="Status note" value={inspectorSlot.statusNote || '—'} />
            </dl>
            {inspectorSlot.statusNote ? (
              <p className="rounded-md bg-paper px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-500">
                <span className="font-semibold text-ink-600">Office note: </span>
                {inspectorSlot.statusNote}
              </p>
            ) : null}
            {inspectorSlot.notes ? (
              <p className="rounded-md bg-paper px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-500">
                <span className="font-semibold text-ink-600">Internal notes: </span>
                {inspectorSlot.notes}
              </p>
            ) : null}
            {overrideActionsFor(inspectorSlot.status).length === 0 && !canManage ? (
              <p className="text-[12px] leading-relaxed text-ink-400">
                Bays that are on hold, pending approval or part of a booking are managed from the Booking requests queue.
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>

      {/* ── Override modal ──────────────────────────────────────────────── */}
      <Modal
        open={Boolean(overrideTarget)}
        onOpenChange={(next) => {
          if (!busy) setOverrideTarget(next ? overrideTarget : null);
        }}
        title="Manual status override"
        description={
          overrideTarget
            ? `Parking ${overrideTarget.parkingNumber} · currently ${SLOT_STATUS_META[overrideTarget.status].label.toLowerCase()}`
            : undefined
        }
        size="md"
        hideClose={busy}
        footer={
          <>
            <Button variant="outline" onClick={() => setOverrideTarget(null)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="dark" loading={busy} onClick={() => void handleOverride()} leftIcon={<Wrench className="h-4 w-4" />}>
              {overrideTarget ? OVERRIDE_META[overrideAction].button : 'Apply override'}
            </Button>
          </>
        }
      >
        {overrideTarget ? (
          <div className="space-y-4">
            <Alert tone="warning" title="This bypasses the booking workflow">
              Manual overrides change the live bay status immediately and are written to the audit log with your name. Booking-linked
              holds, approvals and allocations should be handled from Booking requests instead.
            </Alert>

            <fieldset className="space-y-2.5">
              <legend className="field-label">Choose the new state</legend>
              {overrideActionsFor(overrideTarget.status).map((action) => (
                <label
                  key={action}
                  className={cn(
                    'flex cursor-pointer items-start gap-3 rounded-md border p-3.5 transition',
                    overrideAction === action
                      ? 'border-brand-300 bg-brand-50/60 ring-2 ring-brand-500/15'
                      : 'border-ink/10 bg-white hover:border-ink/20',
                  )}
                >
                  <input
                    type="radio"
                    name="override-action"
                    value={action}
                    checked={overrideAction === action}
                    onChange={() => setOverrideAction(action)}
                    className="mt-1 h-4 w-4 accent-brand-600"
                    disabled={busy}
                  />
                  <span>
                    <span className="block text-[13px] font-bold text-ink">{OVERRIDE_META[action].label}</span>
                    <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-400">{OVERRIDE_META[action].description}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            <Field label="Reason / note" htmlFor="override-note" hint="Optional, up to 200 characters. Shown to staff in the bay details.">
              <textarea
                id="override-note"
                value={overrideNote}
                onChange={(e) => setOverrideNote(e.target.value)}
                className="field-textarea min-h-[84px]"
                placeholder="e.g. Reserved for visitor parking near the clubhouse"
                maxLength={200}
                disabled={busy}
              />
            </Field>
          </div>
        ) : null}
      </Modal>

      {/* ── Layout reference preview ────────────────────────────────────── */}
      <Modal
        open={layoutModalOpen && Boolean(layoutPreview)}
        onOpenChange={setLayoutModalOpen}
        title={`Layout reference — ${selectedBasement?.name ?? 'basement'}`}
        description={layoutPreview ? `${layoutPreview.fileName} · private to staff` : undefined}
        size="xl"
        footer={
          layoutPreview ? (
            <>
              <Button
                variant="outline"
                leftIcon={<Download className="h-4 w-4" />}
                onClick={() => downloadBase64(layoutPreview.base64, layoutPreview.fileName, layoutPreview.mimeType)}
              >
                Download image
              </Button>
              <Button variant="dark" onClick={() => setLayoutModalOpen(false)}>
                Close
              </Button>
            </>
          ) : null
        }
      >
        {layoutPreview ? (
          <div className="rounded-lg border border-ink/8 bg-paper/50 p-3">
            <img
              src={`data:${layoutPreview.mimeType};base64,${layoutPreview.base64}`}
              alt={`Layout reference for ${selectedBasement?.name ?? 'basement'}`}
              className="mx-auto max-h-[64vh] w-auto max-w-full rounded-md object-contain"
            />
          </div>
        ) : null}
      </Modal>

      {/* ── Confirm: delete ─────────────────────────────────────────────── */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!busy && !next) setDeleteTarget(null);
        }}
        title={deleteTarget ? `Delete parking ${deleteTarget.parkingNumber}?` : 'Delete parking bay'}
        description="The bay is removed from the inventory permanently. This is only possible while it is available or unavailable."
        confirmLabel="Delete permanently"
        tone="danger"
        loading={busy}
        onConfirm={() => void handleDelete()}
      >
        {deleteTarget ? (
          <dl className="space-y-2 rounded-md border border-ink/8 bg-paper/50 p-3.5 text-[12.5px]">
            <div className="flex justify-between gap-3">
              <dt className="text-ink-400">Parking ID</dt>
              <dd className="font-mono font-semibold text-ink">{deleteTarget.parkingId}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-ink-400">Current status</dt>
              <dd>
                <SlotStatusPill status={deleteTarget.status} />
              </dd>
            </div>
          </dl>
        ) : null}
      </ConfirmDialog>

      {/* ── Confirm: deactivate / activate ──────────────────────────────── */}
      <ConfirmDialog
        open={Boolean(toggleTarget)}
        onOpenChange={(next) => {
          if (!busy && !next) setToggleTarget(null);
        }}
        title={
          toggleTarget
            ? `${toggleTarget.isActive ? 'Deactivate' : 'Activate'} parking ${toggleTarget.parkingNumber}?`
            : 'Change parking availability'
        }
        description={
          toggleTarget?.isActive
            ? 'Deactivated bays are hidden from residents and marked Unavailable. Bays that are on hold, requested or allotted must be released first.'
            : 'Activated bays return to the resident layout as Available.'
        }
        confirmLabel={toggleTarget?.isActive ? 'Deactivate bay' : 'Activate bay'}
        tone={toggleTarget?.isActive ? 'danger' : 'success'}
        loading={busy}
        onConfirm={() => void handleToggleActive()}
      >
        <p className="rounded-md bg-paper px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-500">
          Only bays that are currently <span className="font-semibold text-ink-600">Available</span> or{' '}
          <span className="font-semibold text-ink-600">Unavailable</span> can be deactivated. Use manual status override first if the bay
          holds a temporary lock.
        </p>
      </ConfirmDialog>
    </div>
  );
}

// ── Row renderer ─────────────────────────────────────────────────────────────

function SlotRow({
  slot,
  canManage,
  canOverride,
  canDelete,
  canToggleActive,
  onEdit,
  onOverride,
  onToggle,
  onDelete,
}: {
  slot: SlotDoc;
  canManage: boolean;
  canOverride: boolean;
  canDelete: boolean;
  canToggleActive: boolean;
  onEdit: () => void;
  onOverride: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const overrideActions = overrideActionsFor(slot.status);
  const hasAnyAction = canManage || (canOverride && overrideActions.length > 0) || canToggleActive || canDelete;
  const deactivateBlocked = slot.isActive && !['available', 'unavailable'].includes(slot.status);

  return (
    <tr className={cn('bg-white/60 transition-colors hover:bg-slate-50/70', !slot.isActive && 'bg-paper/30')}>
      <td className="px-4 py-3 align-top">
        <div className="flex items-center gap-2">
          <span className="font-mono text-[13px] font-bold text-ink">{slot.parkingNumber}</span>
          {!slot.isActive ? (
            <span className="rounded-md border border-ink/10 bg-paper px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-ink-400">
              Inactive
            </span>
          ) : null}
        </div>
        <p className="mt-0.5 font-mono text-[10.5px] text-ink-300">{slot.parkingId}</p>
      </td>
      <td className="px-4 py-3 align-top">
        <SlotTypePill type={slot.slotType} />
        <p className="mt-1 text-[11.5px] font-medium text-ink-400">
          {slot.floorOrZone || 'Zone A'} · R{slot.row} C{slot.col}
        </p>
      </td>
      <td className="max-w-[190px] px-4 py-3 align-top">
        <p className="text-[12.5px] font-medium text-ink-600">{slot.dimensions || '—'}</p>
        {slot.notes ? (
          <p className="mt-0.5 truncate text-[11.5px] text-ink-400" title={slot.notes}>
            {slot.notes}
          </p>
        ) : null}
      </td>
      <td className="max-w-[190px] px-4 py-3 align-top">
        <SlotStatusPill status={slot.status} />
        {slot.statusNote && ['reserved', 'unavailable', 'occupied'].includes(slot.status) ? (
          <p className="mt-1 truncate text-[11px] text-ink-400" title={slot.statusNote}>
            {slot.statusNote}
          </p>
        ) : null}
        {slot.status === 'locked' && slot.lockExpiresAt ? (
          <p className="mt-1 text-[11px] text-ink-400">Hold expires {formatDateTime(slot.lockExpiresAt)}</p>
        ) : null}
      </td>
      <td className="max-w-[180px] px-4 py-3 align-top">
        {slot.allocatedCustomerName ? (
          <>
            <p className="truncate text-[12.5px] font-semibold text-ink">{slot.allocatedCustomerName}</p>
            {slot.allocatedAt ? <p className="mt-0.5 text-[11px] text-ink-400">Since {formatDateTime(slot.allocatedAt, false)}</p> : null}
          </>
        ) : (
          <span className="text-ink-300">—</span>
        )}
      </td>
      <td className="whitespace-nowrap px-4 py-3 align-top text-[12px] text-ink-400">
        {formatDateTime(tsToMillis(slot.statusUpdatedAt) ? slot.statusUpdatedAt : slot.updatedAt)}
      </td>
      <td className="px-4 py-3 text-right align-top">
        {hasAnyAction ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={`Actions for parking ${slot.parkingNumber}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent className="w-56">
              <DropdownMenuLabel>Parking {slot.parkingNumber}</DropdownMenuLabel>
              {canManage ? (
                <DropdownMenuItem onSelect={onEdit}>
                  <Pencil /> Edit details
                </DropdownMenuItem>
              ) : null}
              {canOverride && overrideActions.length > 0 ? (
                <DropdownMenuItem onSelect={onOverride}>
                  <Wrench /> Override status…
                </DropdownMenuItem>
              ) : null}
              {canToggleActive ? (
                <DropdownMenuItem onSelect={onToggle} disabled={deactivateBlocked}>
                  {slot.isActive ? <Power /> : <RotateCcw />}
                  {slot.isActive ? 'Deactivate bay' : 'Activate bay'}
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={onDelete}
                    className="text-red-600 data-[highlighted]:bg-red-50 data-[highlighted]:text-red-700 [&>svg]:text-red-500"
                  >
                    <Trash2 /> Delete permanently
                  </DropdownMenuItem>
                </>
              ) : null}
              {deactivateBlocked && canToggleActive ? (
                <p className="px-2.5 pb-1 pt-1.5 text-[11px] leading-snug text-ink-400">
                  Release the active hold, request or allotment before deactivating.
                </p>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="inline-flex items-center gap-1 text-[11.5px] text-ink-300" title="Read-only access">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden /> View only
          </span>
        )}
      </td>
    </tr>
  );
}

function InspectorRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">{label}</dt>
      <dd className="mt-0.5 break-words font-medium text-ink-600">{value}</dd>
    </div>
  );
}
