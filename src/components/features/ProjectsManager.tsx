import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Building2,
  CarFront,
  CheckCircle2,
  ChevronRight,
  Layers,
  Lock,
  MapPin,
  Pencil,
  Plus,
  Save,
  Trash2,
  Warehouse,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import { Alert, EmptyState, Field, ListSkeleton, PageHeader, StatCard } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { useAllSlots } from '@/hooks/useSlots';
import { BlockUnitsButton, BlockUnitsModal } from '@/components/features/BlockUnitsModal';
import { api } from '@/lib/api';
import {
  BLOCK_CODE_RE,
  BASEMENT_CODE_RE,
  PROJECT_CODE_RE,
  validateRequired,
  type FieldErrors,
} from '@/lib/validation';
import { cn, formatDateTime, getErrorMessage } from '@/lib/utils';
import type { BasementDoc, BlockDoc, ProjectDoc } from '@/types';

type CatalogType = 'project' | 'block' | 'basement';
type CatalogNode = ProjectDoc | BlockDoc | BasementDoc;

type DeleteTarget = { type: CatalogType; node: CatalogNode; count: number; childLabel: string };

function StatusChip({ status }: { status: 'active' | 'inactive' }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11px] font-semibold leading-none',
        status === 'active'
          ? 'border-leaf-200 bg-leaf-50 text-leaf-800'
          : 'border-ink/10 bg-paper text-ink-500',
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', status === 'active' ? 'bg-leaf-500' : 'bg-ink-300')} aria-hidden />
      {status === 'active' ? 'Active' : 'Inactive'}
    </span>
  );
}

export function ProjectsManager({ scope }: { scope: 'admin' | 'developer' }) {
  const { hasPerm } = useAuth();
  const toast = useToast();
  const { projects, blocks, basements, loading, error } = useStaffCatalog(true);
  const { slots } = useAllSlots(true);

  const canManage = hasPerm('projects.manage') || hasPerm('catalog.manage');
  const canDeleteProject = hasPerm('projects.delete');
  const canDeleteNode = hasPerm('catalog.manage');

  const [selectedProjectId, setSelectedProjectId] = useState('');
  const [modal, setModal] = useState<{ type: CatalogType; node: CatalogNode | null; contextProjectId?: string; contextBlockId?: string } | null>(null);
  const [unitsBlock, setUnitsBlock] = useState<BlockDoc | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (projects.length === 0) {
      if (selectedProjectId) setSelectedProjectId('');
      return;
    }
    if (!projects.some((p) => p.id === selectedProjectId)) setSelectedProjectId(projects[0].id);
  }, [projects, selectedProjectId]);

  const selectedProject = projects.find((p) => p.id === selectedProjectId) ?? null;

  const slotsByBasement = useMemo(() => {
    const counts = new Map<string, number>();
    for (const slot of slots) counts.set(slot.basementId, (counts.get(slot.basementId) ?? 0) + 1);
    return counts;
  }, [slots]);

  const stats = useMemo(() => {
    const active = projects.filter((p) => p.status === 'active').length;
    return { projects: projects.length, active, blocks: blocks.length, basements: basements.length, bays: slots.length };
  }, [projects, blocks, basements, slots]);

  const projectBlocks = useMemo(
    () => (selectedProject ? blocks.filter((b) => b.projectId === selectedProject.id) : []),
    [blocks, selectedProject],
  );

  const openCreate = (type: CatalogType, context?: { projectId?: string; blockId?: string }) => {
    setModal({ type, node: null, contextProjectId: context?.projectId, contextBlockId: context?.blockId });
  };
  const openEdit = (type: CatalogType, node: CatalogNode) => setModal({ type, node });

  const requestDelete = (type: CatalogType, node: CatalogNode) => {
    let count = 0;
    let childLabel = 'records';
    if (type === 'project') {
      count = blocks.filter((b) => b.projectId === node.id).length;
      childLabel = `block${count === 1 ? '' : 's'}`;
    } else if (type === 'block') {
      const blockBasements = basements.filter((b) => b.blockId === node.id);
      const basementIds = new Set(blockBasements.map((b) => b.id));
      const blockSlots = slots.filter((s) => s.blockId === node.id || basementIds.has(s.basementId)).length;
      count = blockBasements.length + blockSlots;
      childLabel = `${blockBasements.length} basement${blockBasements.length === 1 ? '' : 's'} and ${blockSlots} bay${blockSlots === 1 ? '' : 's'}`;
    } else {
      count = slotsByBasement.get(node.id) ?? 0;
      childLabel = `parking bay${count === 1 ? '' : 's'}`;
    }
    setDeleteTarget({ type, node, count, childLabel });
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await api.deleteCatalogNode({ type: deleteTarget.type, id: deleteTarget.node.id });
      toast.success('Deleted', res.message);
      setDeleteTarget(null);
    } catch (err) {
      toast.error('Could not delete', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const totalWings = projectBlocks.reduce((sum, b) => sum + basements.filter((x) => x.blockId === b.id).length, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'developer' ? 'Developer console' : 'Society setup'}
        title="Projects & blocks"
        description="The physical hierarchy residents register into: a project contains blocks / towers, each block contains basements, and parking bays live inside a basement."
        actions={
          canManage ? (
            <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => openCreate('project')}>
              New project
            </Button>
          ) : null
        }
      />

      {error ? (
        <Alert tone="error" title="Could not load the project catalog">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Projects" value={stats.projects} hint={`${stats.active} active and accepting residents`} icon={<Building2 />} tone="brand" loading={loading} />
        <StatCard label="Blocks / towers" value={stats.blocks} hint="Across every project" icon={<Layers />} tone="sky" loading={loading} />
        <StatCard label="Basements" value={stats.basements} hint="Parking levels defined under blocks" icon={<Warehouse />} tone="sun" loading={loading} />
        <StatCard label="Parking bays" value={stats.bays} hint="All bays across every basement" icon={<CarFront />} tone="leaf" loading={loading} />
      </div>

      {loading && projects.length === 0 ? (
        <ListSkeleton rows={4} />
      ) : projects.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5.5 w-5.5" />}
          title="Create your first residential project"
          description="Add a project, then create its blocks / towers and basements. Once those exist, residents can register and you can add or import parking bays."
          action={
            canManage ? (
              <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => openCreate('project')}>
                New project
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid gap-5 xl:grid-cols-[320px_minmax(0,1fr)]">
          {/* Project list */}
          <aside className="space-y-2">
            <p className="px-1 text-[11px] font-bold uppercase tracking-[0.14em] text-ink-400">
              {projects.length} project{projects.length === 1 ? '' : 's'}
            </p>
            <div className="space-y-2">
              {projects.map((project) => {
                const active = project.id === selectedProjectId;
                const blockCount = blocks.filter((b) => b.projectId === project.id).length;
                const basementCount = basements.filter((b) => b.projectId === project.id).length;
                return (
                  <button
                    key={project.id}
                    type="button"
                    onClick={() => setSelectedProjectId(project.id)}
                    aria-current={active ? 'true' : undefined}
                    className={cn(
                      'group w-full rounded-2xl border p-3.5 text-left transition',
                      active
                        ? 'border-ink bg-ink text-white shadow-ink'
                        : 'border-ink/8 bg-white text-ink hover:border-ink/20 hover:bg-cream',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className={cn('truncate text-[14px] font-bold tracking-tight', active ? 'text-white' : 'text-ink')}>{project.name}</p>
                        <p className={cn('mt-0.5 font-mono text-[11px] font-semibold', active ? 'text-white/55' : 'text-ink-400')}>{project.code}</p>
                      </div>
                      <ChevronRight className={cn('mt-1 h-4 w-4 shrink-0 transition', active ? 'text-white/60' : 'text-ink-300 group-hover:translate-x-0.5 group-hover:text-ink')} aria-hidden />
                    </div>
                    <div className={cn('mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px]', active ? 'text-white/65' : 'text-ink-400')}>
                      <span>{blockCount} block{blockCount === 1 ? '' : 's'}</span>
                      <span aria-hidden>·</span>
                      <span>{basementCount} basement{basementCount === 1 ? '' : 's'}</span>
                      {project.status !== 'active' ? (
                        <>
                          <span aria-hidden>·</span>
                          <span className={active ? 'font-semibold text-sun-200' : 'font-semibold text-sun-700'}>Inactive</span>
                        </>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          </aside>

          {/* Project detail */}
          {selectedProject ? (
            <section className="min-w-0 space-y-5">
              <div className="card p-5 sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-display text-[22px] font-bold tracking-tight text-ink">{selectedProject.name}</h2>
                      <span className="rounded-md bg-paper px-2 py-0.5 font-mono text-[11.5px] font-bold text-ink-500">{selectedProject.code}</span>
                      <StatusChip status={selectedProject.status} />
                    </div>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-400">
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5" aria-hidden />
                        {[selectedProject.address, selectedProject.city].filter(Boolean).join(', ') || 'No address recorded'}
                      </span>
                      <span aria-hidden>·</span>
                      <span>
                        {projectBlocks.length} block{projectBlocks.length === 1 ? '' : 's'} · {totalWings} basement{totalWings === 1 ? '' : 's'}
                      </span>
                    </p>
                    {selectedProject.description ? (
                      <p className="mt-2 max-w-2xl text-[13px] leading-relaxed text-ink-500">{selectedProject.description}</p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    {canManage ? (
                      <>
                        <Button size="sm" variant="outline" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit('project', selectedProject)}>
                          Edit project
                        </Button>
                        <Button size="sm" variant="outline" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openCreate('block', { projectId: selectedProject.id })}>
                          Add block
                        </Button>
                      </>
                    ) : null}
                    {canDeleteProject ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50 hover:text-red-700"
                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                        onClick={() => requestDelete('project', selectedProject)}
                      >
                        Delete
                      </Button>
                    ) : null}
                  </div>
                </div>
              </div>

              {projectBlocks.length === 0 ? (
                <EmptyState
                  icon={<Layers className="h-5.5 w-5.5" />}
                  title="No blocks in this project yet"
                  description="Blocks (towers / wings) are what residents choose during registration. Add the first one to continue."
                  action={
                    canManage ? (
                      <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => openCreate('block', { projectId: selectedProject.id })}>
                        Add first block
                      </Button>
                    ) : undefined
                  }
                />
              ) : (
                <div className="space-y-4">
                  {projectBlocks.map((block) => {
                    const blockBasements = basements.filter((x) => x.blockId === block.id);
                    const blockSlotCount = slots.filter((s) => s.blockId === block.id).length;
                    return (
                      <div key={block.id} className="card overflow-hidden">
                        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/35 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                          <div className="flex min-w-0 items-start gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-ink shadow-sm ring-1 ring-ink/8">
                              <Layers className="h-4.5 w-4.5" aria-hidden />
                            </span>
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="truncate font-display text-[16.5px] font-bold tracking-tight text-ink">{block.name}</h3>
                                <span className="rounded-md bg-white px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-500 ring-1 ring-ink/8">{block.code}</span>
                                <StatusChip status={block.status} />
                              </div>
                              <p className="mt-0.5 truncate text-[12px] text-ink-400">
                                {blockBasements.length} basement{blockBasements.length === 1 ? '' : 's'} · {blockSlotCount} parking bay{blockSlotCount === 1 ? '' : 's'}
                                {block.description ? ` · ${block.description}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {canManage ? (
                              <>
                                <BlockUnitsButton onClick={() => setUnitsBlock(block)} />
                                <Button size="sm" variant="outline" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openCreate('basement', { projectId: selectedProject.id, blockId: block.id })}>
                                  Add basement
                                </Button>
                                <Button size="sm" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit('block', block)}>
                                  Edit
                                </Button>
                              </>
                            ) : null}
                            {canDeleteNode ? (
                              <Button
                                size="sm"
                                variant="ghost"
                                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                                leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                onClick={() => requestDelete('block', block)}
                              >
                                Delete
                              </Button>
                            ) : null}
                          </div>
                        </div>

                        {blockBasements.length === 0 ? (
                          <div className="px-5 py-6 text-center">
                            <p className="text-[13px] font-semibold text-ink">No basements in {block.name} yet</p>
                            <p className="mt-1 text-[12.5px] text-ink-400">Parking bays are added inside a basement. Create one to start building the inventory.</p>
                            {canManage ? (
                              <Button size="sm" variant="outline" className="mt-3.5" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => openCreate('basement', { projectId: selectedProject.id, blockId: block.id })}>
                                Add basement
                              </Button>
                            ) : null}
                          </div>
                        ) : (
                          <ul className="divide-y divide-ink/6">
                            {blockBasements
                              .slice()
                              .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))
                              .map((basement) => {
                                const bays = slotsByBasement.get(basement.id) ?? 0;
                                return (
                                  <li key={basement.id} className="flex flex-col gap-2.5 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                                    <div className="flex min-w-0 items-start gap-3">
                                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper text-ink-500">
                                        <Warehouse className="h-4 w-4" aria-hidden />
                                      </span>
                                      <div className="min-w-0">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <p className="text-[13.5px] font-bold text-ink">{basement.name}</p>
                                          <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[11px] font-bold text-ink-500">{basement.code}</span>
                                          <span className="rounded-full border border-ink/10 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-ink-500">
                                            Level {basement.level}
                                          </span>
                                          <span className="rounded-full border border-ink/10 bg-white px-2 py-0.5 text-[10.5px] font-semibold text-ink-500">
                                            Capacity {basement.capacity ?? 'not set'}
                                          </span>
                                          <StatusChip status={basement.status} />
                                        </div>
                                        <p className="mt-0.5 truncate text-[12px] text-ink-400">
                                          {bays} parking bay{bays === 1 ? '' : 's'}
                                          {basement.description ? ` · ${basement.description}` : ''}
                                          {basement.layoutReference ? ' · layout image on file' : ''}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                                      {bays === 0 ? (
                                        <span className="mr-1 hidden text-[11.5px] font-medium text-ink-300 sm:inline">No bays yet</span>
                                      ) : null}
                                      {canManage ? (
                                        <Button size="sm" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openEdit('basement', basement)}>
                                          Edit
                                        </Button>
                                      ) : null}
                                      {canDeleteNode ? (
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          className="text-red-600 hover:bg-red-50 hover:text-red-700"
                                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                          onClick={() => requestDelete('basement', basement)}
                                        >
                                          Delete
                                        </Button>
                                      ) : null}
                                    </div>
                                  </li>
                                );
                              })}
                          </ul>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : null}
        </div>
      )}

      {/* Create / edit modal */}
      {modal ? (
        <CatalogNodeModal
          key={`${modal.type}-${modal.node?.id ?? 'new'}-${modal.contextBlockId ?? ''}`}
          open
          onOpenChange={(next) => {
            if (!next) setModal(null);
          }}
          type={modal.type}
          node={modal.node}
          defaultProjectId={modal.node?.id && modal.type === 'block' ? (modal.node as BlockDoc).projectId : modal.contextProjectId ?? selectedProjectId}
          defaultBlockId={modal.contextBlockId ?? ''}
          projects={projects}
          blocks={blocks}
          onSaved={(message) => {
            toast.success('Catalog saved', message);
            setModal(null);
          }}
        />
      ) : null}

      {/* Delete confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => {
          if (!deleting && !next) setDeleteTarget(null);
        }}
        title={
          deleteTarget
            ? `Delete ${deleteTarget.type} “${deleteTarget.node.name}”?`
            : 'Delete catalog item'
        }
        description={
          deleteTarget?.type === 'project'
            ? 'Deleting a project is permanent. It is only allowed when no blocks, basements or parking bays remain under it.'
            : deleteTarget?.type === 'block'
              ? 'Deleting a block is permanent. Remove its basements and parking bays first.'
              : 'Deleting a basement is permanent. Remove or re-assign its parking bays first.'
        }
        confirmLabel="Delete permanently"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
      >
        {deleteTarget ? (
          <div className="space-y-3">
            {deleteTarget.count > 0 ? (
              <Alert tone="warning" title={`Contains ${deleteTarget.count} ${deleteTarget.childLabel}`}>
                The server will refuse this deletion while dependent records exist. Remove them first, then delete again.
              </Alert>
            ) : (
              <p className="flex items-start gap-2 rounded-xl bg-paper px-3.5 py-2.5 text-[12.5px] leading-relaxed text-ink-500">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-leaf-600" aria-hidden />
                No dependent records were found. The record will be removed and the action written to the audit log.
              </p>
            )}
            <dl className="space-y-2 rounded-xl border border-ink/8 bg-paper/50 p-3.5 text-[12.5px]">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Type</dt>
                <dd className="font-semibold capitalize text-ink">{deleteTarget.type}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Name</dt>
                <dd className="font-semibold text-ink">{deleteTarget.node.name}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-400">Code</dt>
                <dd className="font-mono font-semibold text-ink">{deleteTarget.node.code}</dd>
              </div>
            </dl>
          </div>
        ) : null}
      </ConfirmDialog>

      {unitsBlock ? (
        <BlockUnitsModal
          block={blocks.find((entry) => entry.id === unitsBlock.id) ?? unitsBlock}
          basements={basements.filter((entry) => entry.blockId === unitsBlock.id)}
          slots={slots}
          onClose={() => setUnitsBlock(null)}
        />
      ) : null}
    </div>
  );
}

// ── Create / edit modal ───────────────────────────────────────────────────────

interface CatalogNodeModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  type: CatalogType;
  node: CatalogNode | null;
  defaultProjectId: string;
  defaultBlockId: string;
  projects: ProjectDoc[];
  blocks: BlockDoc[];
  onSaved: (message: string) => void;
}

function CatalogNodeModal({
  open,
  onOpenChange,
  type,
  node,
  defaultProjectId,
  defaultBlockId,
  projects,
  blocks,
  onSaved,
}: CatalogNodeModalProps) {
  const toast = useToast();
  const isEdit = Boolean(node);
  const projectNode = type === 'project' ? (node as ProjectDoc | null) : null;
  const blockNode = type === 'block' ? (node as BlockDoc | null) : null;
  const basementNode = type === 'basement' ? (node as BasementDoc | null) : null;

  const [projectId, setProjectId] = useState(basementNode?.projectId ?? blockNode?.projectId ?? defaultProjectId);
  const [blockId, setBlockId] = useState(basementNode?.blockId ?? defaultBlockId);
  const [name, setName] = useState(node?.name ?? '');
  const [code, setCode] = useState(node?.code ?? '');
  const [description, setDescription] = useState(node?.description ?? '');
  const [address, setAddress] = useState(projectNode?.address ?? '');
  const [city, setCity] = useState(projectNode?.city ?? '');
  const [level, setLevel] = useState(String(basementNode?.level ?? -1));
  const [capacity, setCapacity] = useState(basementNode?.capacity !== null && basementNode?.capacity !== undefined ? String(basementNode.capacity) : '');
  const [status, setStatus] = useState<'active' | 'inactive'>(node?.status ?? 'active');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const projectBlocks = useMemo(() => blocks.filter((b) => b.projectId === projectId), [blocks, projectId]);

  useEffect(() => {
    if (type === 'basement' && !isEdit && projectId && !blockId) {
      const first = blocks.find((b) => b.projectId === projectId);
      if (first) setBlockId(first.id);
    }
  }, [type, isEdit, projectId, blockId, blocks]);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const next: FieldErrors = {};

    const nameErr = validateRequired(name, type === 'project' ? 'Project name' : type === 'block' ? 'Block name' : 'Basement name', type === 'project' ? 2 : 1, type === 'project' ? 80 : 60);
    if (nameErr) next.name = nameErr;

    const cleanCode = code.trim().toUpperCase();
    if (type === 'project') {
      if (!cleanCode) next.code = 'Project code is required.';
      else if (!PROJECT_CODE_RE.test(cleanCode)) next.code = 'Use 2–12 uppercase letters, numbers or hyphens (start with a letter or number).';
    } else if (type === 'block') {
      if (!cleanCode) next.code = 'Block code is required.';
      else if (!BLOCK_CODE_RE.test(cleanCode)) next.code = 'Use 2–10 uppercase letters, numbers or hyphens.';
    } else if (!cleanCode) {
      next.code = 'Basement code is required.';
    } else if (!BASEMENT_CODE_RE.test(cleanCode)) {
      next.code = 'Use 2–8 uppercase letters, numbers or hyphens.';
    }

    if (type === 'block' && !projectId) next.projectId = 'Select the parent project.';
    if (type === 'basement') {
      if (!projectId) next.projectId = 'Select the parent project.';
      if (!blockId) next.blockId = 'Select the parent block.';
      const levelNum = Number(level);
      if (!level.trim() || !Number.isInteger(levelNum) || levelNum < -5 || levelNum > 5) {
        next.level = 'Level must be a whole number between -5 and 5 (e.g. -1 for the first basement).';
      }
      if (capacity.trim()) {
        const capacityNum = Number(capacity);
        if (!Number.isInteger(capacityNum) || capacityNum < 0 || capacityNum > 10000) {
          next.capacity = 'Capacity must be a whole number between 0 and 10000.';
        }
      }
    }

    if (type === 'project') {
      if (description.trim().length > 400) next.description = 'Description must be 400 characters or fewer.';
      if (address.trim().length > 200) next.address = 'Address must be 200 characters or fewer.';
      if (city.trim().length > 60) next.city = 'City must be 60 characters or fewer.';
    } else if (description.trim().length > 300) {
      next.description = 'Description must be 300 characters or fewer.';
    }

    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;

    setSaving(true);
    try {
      let data: Record<string, unknown>;
      if (type === 'project') {
        data = {
          name: name.trim(),
          code: cleanCode,
          description: description.trim(),
          address: address.trim(),
          city: city.trim(),
          status,
        };
      } else if (type === 'block') {
        data = { projectId, name: name.trim(), code: cleanCode, description: description.trim(), status };
      } else {
        data = {
          projectId,
          blockId,
          name: name.trim(),
          code: cleanCode,
          level: Number(level),
          capacity: capacity.trim() === '' ? null : Number(capacity),
          description: description.trim(),
          status,
        };
      }
      const res = await api.saveCatalogNode({ type, id: node?.id, data });
      onSaved(res.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not save this record.');
      setFormError(message);
      toast.error('Catalog not saved', message);
    } finally {
      setSaving(false);
    }
  };

  const typeLabel = type === 'project' ? 'project' : type === 'block' ? 'block / tower' : 'basement';

  return (
    <Modal
      open={open}
      onOpenChange={(next) => {
        if (!saving) onOpenChange(next);
      }}
      title={isEdit ? `Edit ${typeLabel}` : `New ${typeLabel}`}
      description={
        type === 'project'
          ? 'Projects are the top of the parking hierarchy. Residents register against one project and one of its blocks.'
          : type === 'block'
            ? 'Blocks (towers / wings) belong to a project. Residents pick their block during registration.'
            : 'Basements are parking levels inside a block. Parking bays are added within a basement and inherit its project and block.'
      }
      size="lg"
      hideClose={saving}
      footer={
        <>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" form="catalog-node-form" variant="primary" loading={saving} leftIcon={<Save className="h-4 w-4" />}>
            {isEdit ? 'Save changes' : `Create ${typeLabel}`}
          </Button>
        </>
      }
    >
      <form id="catalog-node-form" onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
        {formError ? (
          <Alert tone="error" title="Could not save">
            {formError}
          </Alert>
        ) : null}

        {type !== 'project' ? (
          <div className={cn('grid gap-4', type === 'basement' ? 'sm:grid-cols-2' : 'sm:grid-cols-1')}>
            <Field label="Project" htmlFor="node-project" error={errors.projectId} required>
              <select
                id="node-project"
                value={projectId}
                onChange={(e) => {
                  const nextProjectId = e.target.value;
                  setProjectId(nextProjectId);
                  const nextBlock = blocks.find((b) => b.projectId === nextProjectId);
                  setBlockId(nextBlock?.id ?? '');
                }}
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
              {isEdit ? <p className="mt-1 text-[11.5px] text-ink-400">Records cannot be moved to another project once created.</p> : null}
            </Field>
            {type === 'basement' ? (
              <Field label="Block / tower" htmlFor="node-block" error={errors.blockId} required>
                <select
                  id="node-block"
                  value={blockId}
                  onChange={(e) => setBlockId(e.target.value)}
                  className="field-select"
                  disabled={isEdit || saving || !projectId}
                >
                  <option value="">{projectBlocks.length === 0 ? 'No blocks in this project' : 'Select block…'}</option>
                  {projectBlocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.code})
                    </option>
                  ))}
                </select>
                {isEdit ? <p className="mt-1 text-[11.5px] text-ink-400">Basements cannot be moved to another block.</p> : null}
              </Field>
            ) : null}
          </div>
        ) : null}

        {type === 'basement' && projectBlocks.length === 0 && projectId && !isEdit ? (
          <Alert tone="warning" title="This project has no blocks yet">
            Create a block / tower under the project first, then add basements to it.
          </Alert>
        ) : null}

        <div className="grid gap-4 sm:grid-cols-[1.35fr_0.65fr]">
          <Field
            label={type === 'project' ? 'Project name' : type === 'block' ? 'Block / tower name' : 'Basement name'}
            htmlFor="node-name"
            error={errors.name}
            required
          >
            <input
              id="node-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="field-input"
              placeholder={type === 'project' ? 'e.g. Palm Meadows Residency' : type === 'block' ? 'e.g. Tower A' : 'e.g. Basement 1'}
              maxLength={type === 'project' ? 80 : 60}
              disabled={saving}
              autoComplete="off"
            />
          </Field>
          <Field
            label="Code"
            htmlFor="node-code"
            error={errors.code}
            hint={type === 'project' ? 'e.g. PMR' : type === 'block' ? 'e.g. TA' : 'e.g. B1'}
            required
          >
            <input
              id="node-code"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="field-input font-mono uppercase"
              placeholder={type === 'project' ? 'PMR' : type === 'block' ? 'TA' : 'B1'}
              maxLength={type === 'project' ? 12 : type === 'block' ? 10 : 8}
              disabled={saving}
              autoComplete="off"
            />
          </Field>
        </div>

        {type === 'project' ? (
          <div className="grid gap-4 sm:grid-cols-[1.4fr_0.6fr]">
            <Field label="Address" htmlFor="node-address" error={errors.address} hint="Optional — helps residents confirm they are registering for the right society.">
              <input
                id="node-address"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="field-input"
                placeholder="e.g. Survey 42, Gachibowli Main Road"
                maxLength={200}
                disabled={saving}
                autoComplete="off"
              />
            </Field>
            <Field label="City" htmlFor="node-city" error={errors.city}>
              <input
                id="node-city"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="field-input"
                placeholder="e.g. Hyderabad"
                maxLength={60}
                disabled={saving}
                autoComplete="off"
              />
            </Field>
          </div>
        ) : null}

        {type === 'basement' ? (
          <div className="grid gap-4 sm:grid-cols-[0.5fr_0.6fr_1.4fr]">
            <Field label="Level" htmlFor="node-level" error={errors.level} hint="-1 = first basement, -2 = second…" required>
              <input
                id="node-level"
                type="number"
                inputMode="numeric"
                min={-5}
                max={5}
                value={level}
                onChange={(e) => setLevel(e.target.value)}
                className="field-input font-mono"
                disabled={saving}
              />
            </Field>
            <Field label="Capacity" htmlFor="node-capacity" error={errors.capacity} hint="Max bays">
              <input
                id="node-capacity"
                type="number"
                inputMode="numeric"
                min={0}
                max={10000}
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="field-input font-mono"
                placeholder="e.g. 40"
                disabled={saving}
              />
            </Field>
            <Field label="Description" htmlFor="node-description" error={errors.description} hint="Optional, e.g. “Entry from Gate 2, near Clubhouse”.">
              <input
                id="node-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="field-input"
                placeholder="Optional short note"
                maxLength={300}
                disabled={saving}
              />
            </Field>
          </div>
        ) : (
          <Field
            label="Description"
            htmlFor="node-description"
            error={errors.description}
            hint="Optional — shown on the public catalog where useful."
          >
            <textarea
              id="node-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="field-textarea min-h-[76px]"
              placeholder={type === 'project' ? 'Short description of the society' : 'Optional short note'}
              maxLength={type === 'project' ? 400 : 300}
              disabled={saving}
            />
          </Field>
        )}

        <fieldset>
          <legend className="field-label">Status</legend>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {(
              [
                { value: 'active' as const, title: 'Active', description: 'Visible to residents, selectable during registration and usable in inventory.' },
                { value: 'inactive' as const, title: 'Inactive', description: 'Hidden from new registrations. Existing records and bays are kept.' },
              ] as const
            ).map((opt) => (
              <label
                key={opt.value}
                className={cn(
                  'flex cursor-pointer items-start gap-2.5 rounded-xl border p-3 transition',
                  status === opt.value ? 'border-brand-300 bg-brand-50/60 ring-2 ring-brand-500/15' : 'border-ink/10 bg-white hover:border-ink/20',
                )}
              >
                <input
                  type="radio"
                  name="node-status"
                  value={opt.value}
                  checked={status === opt.value}
                  onChange={() => setStatus(opt.value)}
                  className="mt-0.5 h-4 w-4 accent-brand-600"
                  disabled={saving}
                />
                <span>
                  <span className="block text-[13px] font-bold text-ink">{opt.title}</span>
                  <span className="mt-0.5 block text-[11.5px] leading-relaxed text-ink-400">{opt.description}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {isEdit && node ? (
          <p className="flex items-center gap-1.5 rounded-xl bg-paper px-3.5 py-2.5 text-[11.5px] text-ink-400">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden />
            Last updated {formatDateTime(node.updatedAt)}. {type === 'project' ? 'Deactivating a project does not delete its blocks or bays.' : 'Deactivating keeps existing bays intact.'}
          </p>
        ) : null}

        {type === 'project' ? (
          <p className="flex items-start gap-2 rounded-xl border border-ink/8 bg-paper/50 px-3.5 py-2.5 text-[12px] leading-relaxed text-ink-500">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sun-600" aria-hidden />
            Project codes are unique across the platform and are used on allotment letter references. Choose a short code carefully.
          </p>
        ) : null}
      </form>
    </Modal>
  );
}
