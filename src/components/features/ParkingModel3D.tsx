import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { Box, Check, Crosshair, Loader2, Save, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Alert, Badge } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { SLOT_STATUS_META, SLOT_STATUS_ORDER } from '@/lib/constants';
import { cn, formatBytes, formatDateTime, getErrorMessage } from '@/lib/utils';
import type { BasementDoc, SlotDoc } from '@/types';

const MAX_MODEL_BYTES = 3 * 1024 * 1024;

interface Anchor {
  x: number;
  y: number;
  z: number;
  nodeName?: string | null;
}

interface NodeInfo {
  name: string;
  x: number;
  y: number;
  z: number;
  meshCount: number;
  vertexCount: number;
}

interface SceneRefs {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  controls: OrbitControls;
  markers: THREE.Group;
  raycaster: THREE.Raycaster;
  modelRoot: THREE.Object3D;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

/** Billboard label used to show the selected parking ID in the 3D scene. */
function makeLabelSprite(text: string): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = 'rgba(6, 75, 135, 0.94)';
    ctx.fillRect(4, 10, 248, 44);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 14), 128, 33);
  }
  const texture = new THREE.CanvasTexture(canvas);
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(2.8, 0.7, 1);
  return sprite;
}

/**
 * 3D parking model workspace: upload a GLB, map parking bays to anchors on the
 * model (manually by clicking, or with Gemini suggestions), and save.
 */
export function ParkingModel3D({
  basement,
  slots,
  canManage,
}: {
  basement: BasementDoc;
  slots: SlotDoc[];
  canManage: boolean;
}) {
  const toast = useToast();
  const [model, setModel] = useState<{ fileName: string; size: number; base64: string; updatedAt: number | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const refs = useRef<SceneRefs | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [nodes, setNodes] = useState<NodeInfo[]>([]);
  const [selectedSlotId, setSelectedSlotId] = useState<string | null>(null);
  const [anchors, setAnchors] = useState<Record<string, Anchor>>({});
  const [saving, setSaving] = useState(false);
  const [geminiLoading, setGeminiLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<
    { parkingNumber: string; nodeName: string; confidence: number; selected: boolean }[] | null
  >(null);
  const initializedFor = useRef<string | null>(null);

  const slotsById = useMemo(() => new Map(slots.map((slot) => [slot.id, slot])), [slots]);
  const selectedSlot = selectedSlotId ? slotsById.get(selectedSlotId) ?? null : null;

  // Seed local anchors from the server once per basement.
  useEffect(() => {
    if (initializedFor.current === basement.id) return;
    if (slots.length === 0) return;
    initializedFor.current = basement.id;
    const next: Record<string, Anchor> = {};
    for (const slot of slots) if (slot.model3d) next[slot.id] = slot.model3d;
    setAnchors(next);
    setSelectedSlotId(null);
  }, [basement.id, slots]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .get3DModel({ basementId: basement.id })
      .then((result) => {
        if (cancelled) return;
        setModel(result ? { fileName: result.fileName, size: result.size, base64: result.base64, updatedAt: result.updatedAt } : null);
      })
      .catch((err) => {
        if (!cancelled) setError(getErrorMessage(err, 'Could not load the 3D model.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [basement.id, reloadKey]);

  const pickRef = useRef<(point: { x: number; y: number; z: number }, nodeName: string | null) => void>(() => undefined);
  pickRef.current = (point, nodeName) => {
    if (!selectedSlotId) return;
    setAnchors((prev) => ({ ...prev, [selectedSlotId]: { ...point, nodeName } }));
  };
  const selectRef = useRef<(slotId: string) => void>(() => undefined);
  selectRef.current = (slotId) => setSelectedSlotId(slotId);

  // Build the three.js scene for the loaded model.
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !model) return;
    let disposed = false;
    let frame = 0;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#eef5fc');
    const camera = new THREE.PerspectiveCamera(45, container.clientWidth / Math.max(container.clientHeight, 1), 0.1, 2000);
    camera.position.set(10, 9, 12);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(renderer.domElement);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.05;

    scene.add(new THREE.AmbientLight(0xffffff, 1.1));
    scene.add(new THREE.HemisphereLight(0xcfeaf8, 0x0b4a6f, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.4);
    key.position.set(8, 14, 8);
    scene.add(key);
    const grid = new THREE.GridHelper(30, 30, 0x9fd7e3, 0xd7e9f5);
    grid.position.y = -0.02;
    scene.add(grid);
    const markers = new THREE.Group();
    scene.add(markers);
    const raycaster = new THREE.Raycaster();

    const loader = new GLTFLoader();
    const bytes = Uint8Array.from(atob(model.base64), (char) => char.charCodeAt(0));
    loader.parse(
      bytes.buffer,
      '',
      (gltf) => {
        if (disposed) return;
        const root = gltf.scene;
        const box = new THREE.Box3().setFromObject(root);
        const size = box.getSize(new THREE.Vector3());
        const center = box.getCenter(new THREE.Vector3());
        root.position.sub(center);
        const maxDim = Math.max(size.x, size.y, size.z, 0.001);
        root.scale.setScalar(12 / maxDim);
        root.updateMatrixWorld(true);
        root.traverse((child) => {
          if ((child as THREE.Mesh).isMesh) {
            (child as THREE.Mesh).castShadow = true;
            (child as THREE.Mesh).receiveShadow = true;
          }
        });
        scene.add(root);

        const collected: NodeInfo[] = [];
        const seen = new Set<string>();
        root.traverse((child) => {
          if (!child.name || seen.has(child.name)) return;
          seen.add(child.name);
          const position = new THREE.Vector3();
          child.getWorldPosition(position);
          let meshCount = 0;
          let vertexCount = 0;
          child.traverse((descendant) => {
            const mesh = descendant as THREE.Mesh;
            if (mesh.isMesh) {
              meshCount += 1;
              vertexCount += mesh.geometry?.attributes?.position?.count ?? 0;
            }
          });
          collected.push({
            name: child.name,
            x: Math.round(position.x * 1000) / 1000,
            y: Math.round(position.y * 1000) / 1000,
            z: Math.round(position.z * 1000) / 1000,
            meshCount,
            vertexCount,
          });
        });
        setNodes(collected);
        refs.current = { scene, camera, renderer, controls, markers, raycaster, modelRoot: root };
        setSceneReady(true);
      },
      (err) => {
        if (!disposed) setError(`The 3D model could not be parsed: ${err instanceof Error ? err.message : String(err)}`);
      },
    );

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

    let down: { x: number; y: number } | null = null;
    const onPointerDown = (event: PointerEvent) => {
      down = { x: event.clientX, y: event.clientY };
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) return;
      down = null;
      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((event.clientX - rect.left) / rect.width) * 2 - 1,
        -((event.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(ndc, camera);

      const markerHits = raycaster.intersectObjects(markers.children, true);
      if (markerHits.length > 0) {
        const slotId = markerHits[0].object.userData.slotId as string | undefined;
        if (slotId) selectRef.current(slotId);
        return;
      }
      const currentRoot = refs.current?.modelRoot;
      if (!currentRoot) return;
      const hits = raycaster.intersectObject(currentRoot, true);
      if (hits.length > 0) {
        const hit = hits[0];
        let nodeName: string | null = hit.object.name || null;
        let parent = hit.object.parent;
        while (!nodeName && parent) {
          nodeName = parent.name || null;
          parent = parent.parent;
        }
        pickRef.current(
          { x: Math.round(hit.point.x * 1000) / 1000, y: Math.round(hit.point.y * 1000) / 1000, z: Math.round(hit.point.z * 1000) / 1000 },
          nodeName,
        );
      }
    };
    const canvas = renderer.domElement;
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointerup', onPointerUp);

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (mesh.geometry) mesh.geometry.dispose();
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material?.dispose();
      });
      renderer.dispose();
      if (canvas.parentElement === container) container.removeChild(canvas);
      refs.current = null;
      setSceneReady(false);
    };
  }, [model]);

  // Refresh the 3D markers whenever anchors, selections or bay statuses change.
  useEffect(() => {
    const current = refs.current;
    if (!current) return;
    for (const child of [...current.markers.children]) {
      current.markers.remove(child);
      const object = child as THREE.Mesh & { material?: THREE.Material & { map?: THREE.Texture } };
      object.geometry?.dispose();
      object.material?.map?.dispose();
      object.material?.dispose();
    }
    for (const [slotId, anchor] of Object.entries(anchors)) {
      const slot = slotsById.get(slotId);
      const color = SLOT_STATUS_META[slot?.status ?? 'available'].hex;
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.22, 0.7, 16),
        new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), emissiveIntensity: 0.35 }),
      );
      marker.position.set(anchor.x, anchor.y + 0.45, anchor.z);
      marker.rotation.x = Math.PI;
      marker.userData.slotId = slotId;
      current.markers.add(marker);
    }
    const selectedAnchor = selectedSlotId ? anchors[selectedSlotId] : undefined;
    if (selectedSlotId && selectedAnchor) {
      const label = makeLabelSprite(slotsById.get(selectedSlotId)?.parkingNumber ?? '');
      label.position.set(selectedAnchor.x, selectedAnchor.y + 1.25, selectedAnchor.z);
      label.userData.slotId = selectedSlotId;
      current.markers.add(label);
    }
  }, [anchors, slotsById, sceneReady, selectedSlotId]);

  const handleUpload = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.glb')) {
      toast.error('Unsupported file', 'Upload a binary glTF model (.glb).');
      return;
    }
    if (file.size > MAX_MODEL_BYTES) {
      toast.error('Model too large', `The 3D model must be ${formatBytes(MAX_MODEL_BYTES)} or smaller.`);
      return;
    }
    setUploading(true);
    try {
      const base64 = await fileToBase64(file);
      const res = await api.upload3DModel({
        basementId: basement.id,
        fileName: file.name,
        contentType: 'model/gltf-binary',
        base64,
      });
      toast.success('3D model saved', res.message);
      setReloadKey((value) => value + 1);
    } catch (err) {
      toast.error('Upload failed', getErrorMessage(err));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      const res = await api.delete3DModel({ basementId: basement.id });
      toast.success('3D model removed', res.message);
      setModel(null);
      setNodes([]);
      setDeleteOpen(false);
      setReloadKey((value) => value + 1);
    } catch (err) {
      toast.error('Could not remove the model', getErrorMessage(err));
    } finally {
      setDeleting(false);
    }
  };

  const unmappedNumbers = slots.filter((slot) => !anchors[slot.id]).map((slot) => slot.parkingNumber);

  const runGemini = async () => {
    setGeminiLoading(true);
    setSuggestions(null);
    try {
      const res = await api.suggestParking3DMapping({
        basementId: basement.id,
        nodes: nodes.slice(0, 500).map(({ name, x, y, z, meshCount, vertexCount }) => ({
          name,
          x,
          y,
          z,
          meshCount,
          vertexCount,
        })),
        parkingNumbers: unmappedNumbers.slice(0, 500),
      });
      setSuggestions(res.matches.map((match) => ({ ...match, selected: true })));
      toast.success('AI suggestions ready', res.message);
    } catch (err) {
      toast.error('AI mapping failed', getErrorMessage(err));
    } finally {
      setGeminiLoading(false);
    }
  };

  const applySuggestions = () => {
    if (!suggestions) return;
    const chosen = suggestions.filter((suggestion) => suggestion.selected);
    setAnchors((prev) => {
      const next = { ...prev };
      for (const suggestion of chosen) {
        const slot = slots.find((entry) => entry.parkingNumber === suggestion.parkingNumber);
        const node = nodes.find((entry) => entry.name === suggestion.nodeName);
        if (slot && node) next[slot.id] = { x: node.x, y: node.y, z: node.z, nodeName: node.name };
      }
      return next;
    });
    setSuggestions(null);
    toast.success('Suggestions applied', `${chosen.length} anchor(s) added. Review them, then save the mapping.`);
  };

  const saveMapping = async () => {
    const mapping: Record<string, unknown> = {};
    for (const [slotId, anchor] of Object.entries(anchors)) {
      const previous = slotsById.get(slotId)?.model3d;
      const changed =
        !previous ||
        previous.x !== anchor.x ||
        previous.y !== anchor.y ||
        previous.z !== anchor.z ||
        (previous.nodeName ?? null) !== (anchor.nodeName ?? null);
      if (changed) mapping[slotId] = anchor;
    }
    for (const slot of slots) {
      if (slot.model3d && !anchors[slot.id]) mapping[slot.id] = null;
    }
    if (Object.keys(mapping).length === 0) {
      toast.info('Nothing to save', 'No mapping changes yet.');
      return;
    }
    setSaving(true);
    try {
      const res = await api.saveParking3DMapping({ basementId: basement.id, mapping });
      toast.success('3D mapping saved', res.message);
    } catch (err) {
      toast.error('Could not save the mapping', getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const meta = basement.threeDModel;

  return (
    <div className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <Box className="h-4 w-4 text-brand-700" />
          <div>
            <h4 className="text-[13.5px] font-bold text-ink">3D parking model</h4>
            <p className="mt-0.5 text-[11.5px] text-ink-400">
              Upload a GLB model, then map bays by clicking the model or let Gemini suggest matches.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {model ? (
            <Badge className="border-brand-200 bg-brand-50 text-brand-800">
              {model.fileName} · {formatBytes(model.size)}
              {model.updatedAt ? ` · ${formatDateTime(model.updatedAt)}` : ''}
            </Badge>
          ) : null}
          {canManage ? (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".glb,model/gltf-binary"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void handleUpload(file);
                }}
                disabled={uploading}
              />
              <Button size="sm" variant={model ? 'ghost' : 'dark'} loading={uploading} leftIcon={<Upload className="h-3.5 w-3.5" />} onClick={() => fileRef.current?.click()}>
                {model ? 'Replace model' : 'Upload 3D model'}
              </Button>
              {meta ? (
                <Button size="sm" variant="ghost" className="text-red-600" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setDeleteOpen(true)}>
                  Remove
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="mt-3">
          <Alert tone="error" title="3D model unavailable">
            {error}
          </Alert>
        </div>
      ) : null}

      {loading ? (
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-ink/8 bg-paper/50 px-4 py-10 text-[12.5px] text-ink-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading the 3D model…
        </div>
      ) : !model ? (
        <div className="mt-3 rounded-xl border border-dashed border-ink/15 bg-paper/50 px-4 py-8 text-center text-[12.5px] text-ink-400">
          No 3D model uploaded for {basement.name} yet.
          {canManage ? ' Use “Upload 3D model” (binary glTF .glb, max 3 MB).' : ''}
        </div>
      ) : (
        <div className="mt-3 grid gap-3 lg:grid-cols-[1.45fr_0.85fr]">
          <div>
            <div ref={containerRef} className="h-[380px] w-full overflow-hidden rounded-xl border border-ink/10 bg-navy-50" />
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              {SLOT_STATUS_ORDER.map((status) => (
                <span key={status} className="inline-flex items-center gap-1 text-[10.5px] font-medium text-ink-400">
                  <span className="h-2 w-2 rounded-[2px]" style={{ background: SLOT_STATUS_META[status].hex }} />
                  {SLOT_STATUS_META[status].short}
                </span>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-ink-400">
              Drag to orbit · scroll to zoom · click a bay marker to select it
              {selectedSlot ? ` · click the model to place ${selectedSlot.parkingNumber}` : ' · select a bay to start mapping'}
            </p>
          </div>

          <div className="space-y-3">
            <div className="rounded-xl border border-ink/8 bg-paper/50 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-300">Selected bay</p>
              {selectedSlot ? (
                <>
                  <p className="mt-1 font-mono text-[13px] font-bold text-ink">{selectedSlot.parkingNumber}</p>
                  <p className="mt-0.5 text-[11.5px] text-ink-400">
                    {anchors[selectedSlot.id]
                      ? `Anchored at ${anchors[selectedSlot.id].x}, ${anchors[selectedSlot.id].y}, ${anchors[selectedSlot.id].z}`
                      : 'Click the 3D model to place this bay.'}
                  </p>
                  <div className="mt-2 flex gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!anchors[selectedSlot.id]}
                      onClick={() =>
                        setAnchors((prev) => {
                          const next = { ...prev };
                          delete next[selectedSlot.id];
                          return next;
                        })
                      }
                    >
                      Clear anchor
                    </Button>
                  </div>
                </>
              ) : (
                <p className="mt-1 text-[11.5px] text-ink-400">Click a marker or a bay below to select it.</p>
              )}
            </div>

            <div className="rounded-xl border border-ink/8 p-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-ink-300">Bays ({Object.keys(anchors).length} mapped)</p>
              <div className="scroll-thin mt-1.5 max-h-28 space-y-1 overflow-y-auto">
                {slots.map((slot) => (
                  <button
                    key={slot.id}
                    type="button"
                    onClick={() => setSelectedSlotId(slot.id)}
                    className={cn(
                      'flex w-full items-center justify-between rounded-lg px-2 py-1 text-left text-[11.5px] transition',
                      selectedSlotId === slot.id ? 'bg-brand-50 font-bold text-brand-900' : 'text-ink-500 hover:bg-paper',
                    )}
                  >
                    <span className="font-mono">{slot.parkingNumber}</span>
                    <span className="flex items-center gap-1.5">
                      <span className="h-2 w-2 rounded-[2px]" style={{ background: SLOT_STATUS_META[slot.status].hex }} />
                      {anchors[slot.id] ? <Check className="h-3 w-3 text-leaf-600" /> : <Crosshair className="h-3 w-3 text-ink-300" />}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-brand-200 bg-brand-50/50 p-3">
              <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-brand-800">
                <Sparkles className="h-3.5 w-3.5" /> Auto-attach with Gemini
              </p>
              <p className="mt-1 text-[11.5px] leading-relaxed text-ink-400">
                Matches unmapped bay numbers to node names inside the model. Review before applying.
              </p>
              <Button
                size="sm"
                className="mt-2"
                variant="outline"
                loading={geminiLoading}
                disabled={!sceneReady || nodes.length === 0 || unmappedNumbers.length === 0}
                leftIcon={<Wand2 className="h-3.5 w-3.5" />}
                onClick={() => void runGemini()}
              >
                Suggest mapping
              </Button>
              {suggestions ? (
                suggestions.length === 0 ? (
                  <p className="mt-2 text-[11.5px] text-ink-400">No confident matches were found.</p>
                ) : (
                  <div className="mt-2 space-y-2">
                    <div className="scroll-thin max-h-52 space-y-1.5 overflow-y-auto">
                      {suggestions.map((suggestion, index) => (
                        <div key={suggestion.parkingNumber} className="rounded-lg border border-ink/8 bg-white p-1.5">
                          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-ink-600">
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5 accent-[#0e9fa1]"
                              checked={suggestion.selected}
                              onChange={(event) =>
                                setSuggestions((prev) =>
                                  prev?.map((entry, i) => (i === index ? { ...entry, selected: event.target.checked } : entry)) ?? null,
                                )
                              }
                              aria-label={`Accept mapping for ${suggestion.parkingNumber}`}
                            />
                            <span className="font-mono">{suggestion.parkingNumber}</span>
                            <span className="ml-auto text-ink-300">{Math.round(suggestion.confidence * 100)}%</span>
                          </label>
                          <select
                            aria-label={`Model node for ${suggestion.parkingNumber}`}
                            className="field-select mt-1 h-7 text-[11px]"
                            value={suggestion.nodeName}
                            onChange={(event) =>
                              setSuggestions((prev) =>
                                prev?.map((entry, i) => (i === index ? { ...entry, nodeName: event.target.value } : entry)) ?? null,
                              )
                            }
                          >
                            {nodes.map((node) => (
                              <option key={node.name} value={node.name}>
                                {node.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                    <Button
                      size="sm"
                      onClick={applySuggestions}
                      disabled={suggestions.filter((entry) => entry.selected).length === 0}
                      leftIcon={<Check className="h-3.5 w-3.5" />}
                    >
                      Apply {suggestions.filter((entry) => entry.selected).length} selected
                    </Button>
                  </div>
                )
              ) : null}
            </div>

            <Button className="w-full" loading={saving} leftIcon={<Save className="h-4 w-4" />} onClick={() => void saveMapping()}>
              Save 3D mapping
            </Button>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Remove the 3D parking model?"
        description="The uploaded model file is deleted. Existing bay anchors are kept for reference but will not display until a new model is mapped."
        confirmLabel="Remove model"
        tone="danger"
        loading={deleting}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
}
