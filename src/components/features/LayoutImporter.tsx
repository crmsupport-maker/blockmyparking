import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  FileUp,
  Layers,
  Plus,
  Redo2,
  Save,
  Send,
  Trash2,
  Undo2,
  Upload,
  Wand2,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Alert, Badge } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { SLOT_STATUS_META } from '@/lib/constants';
import { cn, formatBytes, getErrorMessage } from '@/lib/utils';
import type { BasementDoc, DetectedBay, DetectedLevel, LayoutImportRecord, SlotDoc } from '@/types';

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

const cloneLevels = (levels: DetectedLevel[]): DetectedLevel[] => JSON.parse(JSON.stringify(levels)) as DetectedLevel[];

/**
 * Universal drawing importer: any supported architectural drawing becomes
 * editable 3D parking geometry (levels → bays + structures) that a Developer
 * reviews, edits, maps onto BMP inventory records and then publishes.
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
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<{ renderer: THREE.WebGLRenderer; scene: THREE.Scene; camera: THREE.PerspectiveCamera; controls: OrbitControls; bays: THREE.Mesh[] } | null>(null);

  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [record, setRecord] = useState<LayoutImportRecord | null>(null);
  const [levels, setLevels] = useState<DetectedLevel[]>([]);
  const [activeLevel, setActiveLevel] = useState(0);
  const [selectedBayId, setSelectedBayId] = useState<string | null>(null);
  const [mappings, setMappings] = useState<Record<string, string>>({});
  const [undoStack, setUndoStack] = useState<DetectedLevel[][]>([]);
  const [redoStack, setRedoStack] = useState<DetectedLevel[][]>([]);
  const [saving, setSaving] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);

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

  const addBay = () => {
    if (!level) return;
    const next: DetectedBay = {
      id: `bay-manual-${Date.now()}`,
      label: `NEW-${level.bays.length + 1}`,
      x: 0,
      z: 0,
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
      setMappings({});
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

  const saveEdits = async () => {
    if (!record) return;
    setSaving(true);
    try {
      const res = await api.saveLayoutImportEdits({ importId: record.id, levels });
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

  // 3D reconstruction preview (real box geometry for bays and structures).
  useEffect(() => {
    const container = containerRef.current;
    if (!container || levels.length === 0) return;
    let frame = 0;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef5fc');
    const camera = new THREE.PerspectiveCamera(45, container.clientWidth / Math.max(container.clientHeight, 1), 0.1, 5000);
    camera.position.set(16, 18, 20);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.maxPolarAngle = Math.PI / 2.05;
    scene.add(new THREE.AmbientLight(0xffffff, 1.2));
    scene.add(new THREE.HemisphereLight(0xcfeaf8, 0x0b4a6f, 1.4));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(10, 20, 10);
    scene.add(light);
    const grid = new THREE.GridHelper(60, 60, 0x9fd7e3, 0xd7e9f5);
    grid.position.y = -0.02;
    scene.add(grid);

    const bayMeshes: THREE.Mesh[] = [];
    levels.forEach((entry, levelIndex) => {
      const baseY = -levelIndex * 4;
      const dim = levelIndex === activeLevel ? 1 : 0.22;
      for (const bay of entry.bays) {
        const mapped = mappings[bay.id] ? slotsById.get(mappings[bay.id]) : null;
        const color = mapped ? SLOT_STATUS_META[mapped.status].hex : bay.confidence >= 0.7 ? '#20bfc0' : '#f59e0b';
        const width = Math.max(bay.width || 1, 0.6);
        const depth = Math.max(bay.depth || 1, 0.6);
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(width, 0.25, depth),
          new THREE.MeshStandardMaterial({ color, transparent: true, opacity: dim, emissive: new THREE.Color(color), emissiveIntensity: bay.id === selectedBayId ? 0.7 : 0.15 }),
        );
        mesh.position.set(bay.x, baseY + 0.13, bay.z);
        if (bay.rotation) mesh.rotation.y = (bay.rotation * Math.PI) / 180;
        mesh.userData.bayId = bay.id;
        scene.add(mesh);
        bayMeshes.push(mesh);
      }
      for (const structure of entry.structures) {
        const height = structure.height || 2.5;
        const mesh = new THREE.Mesh(
          new THREE.BoxGeometry(Math.max(structure.width, 0.1), height, Math.max(structure.depth, 0.1)),
          new THREE.MeshStandardMaterial({ color: '#64748b', transparent: true, opacity: dim * 0.85 }),
        );
        mesh.position.set(structure.x, baseY + height / 2, structure.z);
        scene.add(mesh);
      }
    });

    const raycaster = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
      down = null;
      const rect = renderer.domElement.getBoundingClientRect();
      raycaster.setFromCamera(
        new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1),
        camera,
      );
      const hit = raycaster.intersectObjects(bayMeshes, false)[0];
      if (hit?.object.userData.bayId) setSelectedBayId(hit.object.userData.bayId as string);
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const animate = () => {
      frame = requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    };
    animate();
    const onResize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (!width || !height) return;
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(container);
    sceneRef.current = { renderer, scene, camera, controls, bays: bayMeshes };

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        mesh.geometry?.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material?.dispose();
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement);
      sceneRef.current = null;
    };
  }, [levels, activeLevel, mappings, slotsById, selectedBayId]);

  const mappedCount = Object.values(mappings).filter(Boolean).length;

  return (
    <div className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Boxes className="h-4 w-4 text-brand-700" />
          <div>
            <h4 className="text-[13.5px] font-bold text-ink">Universal layout importer</h4>
            <p className="mt-0.5 text-[11.5px] text-ink-400">
              PDF, DXF, SVG, PNG/JPG, GLB/GLTF, OBJ or STL → 3D parking reconstruction. DWG/FBX/IFC/TIFF need conversion.
            </p>
          </div>
        </div>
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
          No drawing imported in this session. Upload an architectural parking drawing to detect levels, bays and
          structures. Max {formatBytes(MAX_DRAWING_BYTES)}.
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-ink/8 bg-paper/40 px-3 py-2 text-[11.5px] text-ink-500">
            <Badge className="border-brand-200 bg-brand-50 text-brand-800">{record.fileName}</Badge>
            <span className="uppercase">{record.format}</span>
            <span>· {record.parser} parser</span>
            <span>· {record.status}</span>
            <span className="ml-auto">{levels.reduce((sum, entry) => sum + entry.bays.length, 0)} bay(s)</span>
          </div>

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
              {record.scaleNote ? <p className="mt-1 font-semibold">Scale: {record.scaleNote}</p> : null}
            </div>
          ) : null}

          <div className="flex flex-wrap gap-1.5">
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
          </div>

          <div className="grid gap-3 lg:grid-cols-[1.35fr_0.9fr]">
            <div>
              <div ref={containerRef} className="h-[360px] w-full overflow-hidden rounded-xl border border-ink/10 bg-navy-50" />
              <p className="mt-1.5 text-[11px] text-ink-400">
                Drag to orbit · scroll to zoom · click a bay to select it. Other levels are dimmed.
              </p>
            </div>

            <div className="space-y-2.5">
              {selectedBay ? (
                <div className="rounded-xl border border-ink/8 p-2.5">
                  <p className="mb-1.5 text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Edit selected bay</p>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(['label', 'x', 'z', 'width', 'depth', 'rotation'] as const).map((key) => (
                      <label key={key} className="block text-[10px] font-semibold uppercase tracking-wide text-ink-400">
                        {key}
                        <input
                          className="field-input mt-0.5 h-7 px-2 text-[11.5px]"
                          value={String(selectedBay[key])}
                          onChange={(event) =>
                            updateSelected(
                              key === 'label'
                                ? { label: event.target.value }
                                : { [key]: Number(event.target.value) || 0 },
                            )
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <div className="mt-1.5 flex gap-1.5">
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
                  Select a bay in the 3D preview or the list to edit its label and boundary.
                </div>
              )}

              <div className="rounded-xl border border-ink/8">
                <div className="flex items-center justify-between border-b border-ink/8 px-2.5 py-1.5">
                  <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Detected bays ({level?.bays.length ?? 0})</p>
                  <Button size="sm" variant="ghost" onClick={autoMap} leftIcon={<Wand2 className="h-3 w-3" />}>
                    Match labels
                  </Button>
                </div>
                <div className="scroll-thin max-h-[220px] overflow-y-auto">
                  {(level?.bays ?? []).map((bay) => (
                    <div
                      key={bay.id}
                      className={cn('flex items-center gap-1.5 border-b border-ink/5 px-2 py-1.5 last:border-0', selectedBayId === bay.id && 'bg-brand-50')}
                    >
                      <button type="button" onClick={() => setSelectedBayId(bay.id)} className="w-16 shrink-0 truncate text-left font-mono text-[11px] font-bold text-ink">
                        {bay.label}
                      </button>
                      <span className="w-8 shrink-0 text-[10px] text-ink-300">{Math.round(bay.confidence * 100)}%</span>
                      <select
                        className="field-select h-6 flex-1 px-1.5 text-[10.5px]"
                        aria-label={`Map ${bay.label} to a BMP parking record`}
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
                </div>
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
              Save edits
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
          <p className="mt-1">You can re-import or remap later; the original drawing file is preserved.</p>
        </div>
      </ConfirmDialog>
    </div>
  );
}
