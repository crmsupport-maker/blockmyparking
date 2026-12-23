import { useEffect, useId, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Compass, Maximize2, Minus, Plus, RotateCcw, X } from 'lucide-react';
import { SLOT_STATUS_META, SLOT_STATUS_ORDER } from '@/lib/constants';
import { bayDisplaySize, elevationsEstimated, levelExtent, levelFloorY, PRESENTATION } from '@/lib/layoutGeometry';
import { planRoute, type NavGraph, type NavNode, type RouteFailure } from '@/lib/wayfinding';
import { cn } from '@/lib/utils';
import type { DetectedBay, DetectedLevel, DetectedRamp, SlotDoc } from '@/types';

/**
 * Reusable interactive 3D reconstruction viewer.
 *
 * Renders structured detected geometry (levels → bays/structures) as real
 * Three.js geometry: floor slabs, bay markings with per-bay labels and
 * status fills, walls/columns/cores/stairs/ramps/drive aisles, lighting and
 * shadows. Storage stays in the levels data; this component is only the
 * rendering layer. Heights/extrusions are presentation defaults (see
 * PRESENTATION) unless the drawing stated an elevation.
 */

export interface Reconstruction3DViewerProps {
  levels: DetectedLevel[];
  activeLevelIndex: number;
  onActiveLevelChange?: (index: number) => void;
  /** Resolved BMP slot per detected bay (null/undefined = unmapped). */
  slotByBayId?: Record<string, SlotDoc | null | undefined>;
  selectedBayId?: string | null;
  onSelectBay?: (bayId: string | null) => void;
  ramps?: DetectedRamp[];
  basementName?: string;
  className?: string;
  /** Admin-configured indoor navigation graph. When present the direction panel is available. */
  wayfindingGraph?: NavGraph | null;
  /** Opens the directions panel by default (resident view). */
  wayfindingEnabled?: boolean;
  /** Bay number to preselect as the destination (e.g. the resident's own bay). */
  wayfindingPreferredLabel?: string;
}

type ViewMode = 'iso' | 'top' | 'front';

const ROUTE_FAILURE_TEXT: Record<RouteFailure, string> = {
  start_not_found: 'The starting landmark is not part of this map.',
  destination_not_found: 'That parking bay is not part of this map.',
  no_route: 'No walkable route joins this landmark and bay in the configured navigation.',
  insufficient_geometry: 'Navigation has not been configured for this basement yet.',
};
type LevelMode = number | 'all';

const CONCRETE = 0xc9d6e2;
const CONCRETE_DARK = 0x8ea3b8;
const WALL_COLOUR = 0xa7bccd;
const CAR_COLOURS = [0x5b7a99, 0x7a8b99, 0x4f6f8f, 0x8a9ba8, 0x6b7f8e, 0x54677a];

interface BayVisualRefs {
  fill: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  edge: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>;
  baseOpacity: number;
}

function makeTextSprite(text: string, opts: { bg: string; fg?: string; scaleW?: number } ): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = opts.bg;
    ctx.beginPath();
    ctx.roundRect(6, 14, 372, 68, 18);
    ctx.fill();
    ctx.fillStyle = opts.fg ?? '#ffffff';
    ctx.font = 'bold 42px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text.slice(0, 18), 192, 50);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }));
  const w = opts.scaleW ?? 3.2;
  sprite.scale.set(w, w * 0.25, 1);
  sprite.renderOrder = 20;
  return sprite;
}

function makeFloorLabel(text: string): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 72;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.font = 'bold 44px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(28,52,74,0.88)';
    ctx.fillText(text.slice(0, 14), 128, 38);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 0.53),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  mesh.renderOrder = 3;
  return mesh;
}

function carColourFor(label: string): number {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  return CAR_COLOURS[hash % CAR_COLOURS.length];
}

const sharedUnitPlane = new THREE.PlaneGeometry(1, 1);
const sharedUnitEdges = new THREE.EdgesGeometry(sharedUnitPlane);
const sharedWheelGeometry = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 18);

function buildCar(label: string): THREE.Group {
  const group = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: carColourFor(label), roughness: 0.45, metalness: 0.25 });
  const body = new THREE.Mesh(new RoundedBoxGeometry(1.78, 0.55, 4.3, 4, 0.12), bodyMat);
  body.position.y = 0.48;
  body.castShadow = true;
  group.add(body);
  const cabin = new THREE.Mesh(
    new RoundedBoxGeometry(1.58, 0.5, 2.1, 4, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x22344a, roughness: 0.3, metalness: 0.15 }),
  );
  cabin.position.set(0, 0.96, -0.25);
  cabin.castShadow = true;
  group.add(cabin);
  const wheelMat = new THREE.MeshStandardMaterial({ color: 0x141c26, roughness: 0.9 });
  for (const [wx, wz] of [
    [-0.82, 1.35],
    [0.82, 1.35],
    [-0.82, -1.35],
    [0.82, -1.35],
  ] as const) {
    const wheel = new THREE.Mesh(sharedWheelGeometry, wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.33, wz);
    group.add(wheel);
  }
  return group;
}

function buildArrow(): THREE.Group {
  const group = new THREE.Group();
  const shape = new THREE.Shape();
  shape.moveTo(-0.9, -0.16);
  shape.lineTo(0.35, -0.16);
  shape.lineTo(0.35, -0.38);
  shape.lineTo(0.95, 0);
  shape.lineTo(0.35, 0.38);
  shape.lineTo(0.35, 0.16);
  shape.lineTo(-0.9, 0.16);
  shape.closePath();
  const mesh = new THREE.Mesh(
    new THREE.ShapeGeometry(shape),
    new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.85, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 2;
  group.add(mesh);
  return group;
}

interface StructureLike {
  id: string;
  type: string;
  label?: string | null;
  x: number;
  z: number;
  width: number;
  depth: number;
  height?: number;
  rotation?: number;
}

function structureHeight(s: StructureLike, combined: boolean): number {
  if (s.height && s.height > 0) return Math.min(s.height, 8);
  return combined ? PRESENTATION.wallHeightM * 0.5 : PRESENTATION.wallHeightM;
}

function buildStructure(s: StructureLike, floorY: number, combined: boolean, showLabel: boolean): THREE.Group {
  const group = new THREE.Group();
  const type = s.type.toLowerCase();
  const rad = ((s.rotation ?? 0) * Math.PI) / 180;
  group.position.set(s.x, floorY, s.z);
  group.rotation.y = rad;
  const w = Math.max(s.width, 0.1);
  const d = Math.max(s.depth, 0.1);

  if (type === 'driveway' || type === 'drive_aisle' || type === 'drive') {
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.04, d),
      new THREE.MeshStandardMaterial({ color: 0x64768a, roughness: 0.95, transparent: true, opacity: 0.5 }),
    );
    slab.position.y = 0.02;
    slab.receiveShadow = true;
    group.add(slab);
    const alongX = w >= d;
    const length = alongX ? w : d;
    const count = Math.max(1, Math.min(6, Math.floor(length / 5)));
    for (let i = 0; i < count; i += 1) {
      const arrow = buildArrow();
      const t = count === 1 ? 0.5 : i / (count - 1);
      const offset = -length / 2 + t * length;
      if (alongX) {
        arrow.position.set(offset, 0.06, 0);
      } else {
        arrow.position.set(0, 0.06, offset);
        arrow.rotation.y = Math.PI / 2;
      }
      group.add(arrow);
    }
    return group;
  }

  if (type === 'ramp') {
    const rise = Math.min(PRESENTATION.floorHeightM * 0.55, Math.max(d * 0.35, 0.4));
    const angle = Math.atan2(rise, d);
    const slab = new THREE.Mesh(
      new THREE.BoxGeometry(w, 0.18, d),
      new THREE.MeshStandardMaterial({ color: 0x7d92a8, roughness: 0.9 }),
    );
    slab.position.y = rise / 2;
    slab.rotation.x = angle;
    slab.castShadow = true;
    slab.receiveShadow = true;
    group.add(slab);
    for (const side of [-1, 1] as const) {
      const kerb = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.3, d),
        new THREE.MeshStandardMaterial({ color: 0xd7a021, roughness: 0.8 }),
      );
      kerb.position.set(side * (w / 2 - 0.07), rise / 2 + 0.1, 0);
      kerb.rotation.x = angle;
      kerb.castShadow = true;
      group.add(kerb);
    }
    if (showLabel) {
      const label = makeTextSprite(s.label || 'RAMP', { bg: 'rgba(63,84,104,0.92)', scaleW: Math.max(2, w * 0.7) });
      label.position.set(0, rise + 1.1, 0);
      group.add(label);
    }
    return group;
  }

  if (type === 'stair' || type === 'staircase') {
    const h = structureHeight(s, combined);
    const steps = 10;
    for (let i = 0; i < steps; i += 1) {
      const stepH = ((i + 1) / steps) * h;
      const step = new THREE.Mesh(
        new THREE.BoxGeometry(w * 0.85, stepH, d / steps),
        new THREE.MeshStandardMaterial({ color: 0x9db4ca, roughness: 0.9 }),
      );
      step.position.set(0, stepH / 2, -d / 2 + ((i + 0.5) * d) / steps);
      step.castShadow = true;
      step.receiveShadow = true;
      group.add(step);
    }
    if (showLabel) {
      const label = makeTextSprite(s.label || 'STAIRS', { bg: 'rgba(63,84,104,0.92)', scaleW: Math.max(2, w * 0.7) });
      label.position.set(0, h + 0.9, 0);
      group.add(label);
    }
    return group;
  }

  if (type === 'core' || type === 'lift' || type === 'elevator') {
    const h = structureHeight(s, combined);
    const shaft = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      new THREE.MeshStandardMaterial({ color: 0xa9bfd2, roughness: 0.9 }),
    );
    shaft.position.y = h / 2;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    group.add(shaft);
    const door = new THREE.Mesh(
      new THREE.PlaneGeometry(Math.min(w * 0.45, 1.4), Math.min(h * 0.62, 2.2)),
      new THREE.MeshStandardMaterial({ color: 0x33475e, roughness: 0.6 }),
    );
    door.position.set(0, Math.min(h * 0.62, 2.2) / 2 + 0.05, d / 2 + 0.02);
    group.add(door);
    if (showLabel) {
      const label = makeTextSprite(s.label || (type === 'lift' ? 'LIFT' : 'CORE'), {
        bg: 'rgba(63,84,104,0.92)',
        scaleW: Math.max(2, w * 0.7),
      });
      label.position.set(0, h + 0.9, 0);
      group.add(label);
    }
    return group;
  }

  if (type === 'entrance' || type === 'entry' || type === 'exit' || type === 'gate') {
    const isExit = type === 'exit';
    const pylonMat = new THREE.MeshStandardMaterial({ color: isExit ? 0xb4503f : 0x3f8a5f, roughness: 0.8 });
    for (const side of [-1, 1] as const) {
      const pylon = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.3, 0.3), pylonMat);
      pylon.position.set(side * Math.max(w / 2, 0.6), 0.65, 0);
      pylon.castShadow = true;
      group.add(pylon);
    }
    if (showLabel) {
      const label = makeTextSprite(s.label || (isExit ? 'EXIT' : 'ENTRY'), {
        bg: isExit ? 'rgba(150,58,42,0.92)' : 'rgba(38,110,72,0.92)',
        scaleW: 2,
      });
      label.position.set(0, 1.9, 0);
      group.add(label);
    }
    return group;
  }

  if (type === 'pillar' || type === 'column' || type === 'col') {
    const h = combined ? PRESENTATION.columnHeightM * 0.7 : PRESENTATION.columnHeightM;
    const cw = Math.max(w, 0.45);
    const cd = Math.max(d, 0.45);
    const column = new THREE.Mesh(new THREE.BoxGeometry(cw, h, cd), new THREE.MeshStandardMaterial({ color: CONCRETE_DARK, roughness: 0.95 }));
    column.position.y = h / 2;
    column.castShadow = true;
    column.receiveShadow = true;
    group.add(column);
    const capital = new THREE.Mesh(
      new THREE.BoxGeometry(cw * 1.35, 0.22, cd * 1.35),
      new THREE.MeshStandardMaterial({ color: CONCRETE, roughness: 0.95 }),
    );
    capital.position.y = h - 0.11;
    capital.castShadow = true;
    group.add(capital);
    return group;
  }

  // wall and any other structure: extruded box at presentation height.
  const h = type === 'wall' ? structureHeight(s, combined) : structureHeight(s, combined) * 0.7;
  const thickW = type === 'wall' && w < 0.18 ? 0.18 : w;
  const thickD = type === 'wall' && d < 0.18 ? 0.18 : d;
  const mesh = new THREE.Mesh(
    new THREE.BoxGeometry(thickW, h, thickD),
    new THREE.MeshStandardMaterial({ color: type === 'wall' ? WALL_COLOUR : 0x93a9bd, roughness: 0.92 }),
  );
  mesh.position.y = h / 2;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  if (showLabel && (s.label || type === 'wall')) {
    if (s.label) {
      const label = makeTextSprite(s.label, { bg: 'rgba(63,84,104,0.92)', scaleW: 2 });
      label.position.set(0, h + 0.8, 0);
      group.add(label);
    }
  }
  return group;
}

export function Reconstruction3DViewer({
  levels,
  activeLevelIndex,
  onActiveLevelChange,
  slotByBayId,
  selectedBayId,
  onSelectBay,
  ramps,
  basementName,
  className,
  wayfindingGraph,
  wayfindingEnabled = false,
  wayfindingPreferredLabel,
}: Reconstruction3DViewerProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const summaryId = useId();
  const cameraRef = useRef<{
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    target: THREE.Vector3;
    maxDim: number;
    centre: THREE.Vector3;
  } | null>(null);
  const bayVisualsRef = useRef<Map<string, BayVisualRefs>>(new Map());
  const tweenRef = useRef<{ fromPos: THREE.Vector3; toPos: THREE.Vector3; fromTgt: THREE.Vector3; toTgt: THREE.Vector3; start: number } | null>(null);
  const [levelMode, setLevelMode] = useState<LevelMode>(activeLevelIndex);
  const [showLabels, setShowLabels] = useState(true);
  const [showWalls, setShowWalls] = useState(true);
  const [showStructures, setShowStructures] = useState(true);
  const [showVehicles, setShowVehicles] = useState(false);
  const [hoveredBayId, setHoveredBayId] = useState<string | null>(null);
  const [hoverPos, setHoverPos] = useState<{ x: number; y: number } | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [directionsOpen, setDirectionsOpen] = useState(wayfindingEnabled);
  const [startId, setStartId] = useState('');
  const [destinationId, setDestinationId] = useState('');

  const navStarts = useMemo<NavNode[]>(
    () => (wayfindingGraph?.nodes ?? []).filter((node) => node.kind === 'landmark' || node.kind === 'entrance' || node.kind === 'ramp'),
    [wayfindingGraph],
  );
  const navDestinations = useMemo<NavNode[]>(() => {
    const bays = (wayfindingGraph?.nodes ?? []).filter((node) => node.kind === 'bay');
    if (!wayfindingPreferredLabel) return bays;
    const norm = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
    const wanted = norm(wayfindingPreferredLabel);
    const score = (node: NavNode) => (norm(node.label ?? node.id) === wanted ? 2 : norm(node.label ?? node.id).includes(wanted) ? 1 : 0);
    return [...bays].sort((a, b) => score(b) - score(a));
  }, [wayfindingGraph, wayfindingPreferredLabel]);

  useEffect(() => {
    setStartId((prev) => (navStarts.some((node) => node.id === prev) ? prev : (navStarts[0]?.id ?? '')));
  }, [navStarts]);
  useEffect(() => {
    setDestinationId((prev) => (navDestinations.some((node) => node.id === prev) ? prev : (navDestinations[0]?.id ?? '')));
  }, [navDestinations]);

  const route = useMemo(
    () => (directionsOpen && startId && destinationId && wayfindingGraph ? planRoute(wayfindingGraph, startId, destinationId) : null),
    [directionsOpen, startId, destinationId, wayfindingGraph],
  );
  const routeNodes = useMemo<NavNode[]>(() => {
    if (!route?.ok || !wayfindingGraph) return [];
    const byId = new Map(wayfindingGraph.nodes.map((node) => [node.id, node]));
    return route.path.map((id) => byId.get(id)).filter((node): node is NavNode => Boolean(node));
  }, [route, wayfindingGraph]);

  // Keep the viewer's single-level selection in sync when the parent changes it.
  useEffect(() => {
    setLevelMode((prev) => (prev === 'all' ? prev : activeLevelIndex));
  }, [activeLevelIndex]);

  const bayById = useMemo(() => {
    const map = new Map<string, { bay: DetectedBay; level: DetectedLevel }>();
    for (const level of levels) for (const bay of level.bays) map.set(bay.id, { bay, level });
    return map;
  }, [levels]);

  const hovered = hoveredBayId ? bayById.get(hoveredBayId) : undefined;
  const hoveredSlot = hoveredBayId ? slotByBayId?.[hoveredBayId] : undefined;

  // Selection / hover emphasis without rebuilding the scene.
  useEffect(() => {
    for (const [bayId, visual] of bayVisualsRef.current) {
      const selected = bayId === selectedBayId;
      const hoveredFlag = bayId === hoveredBayId;
      visual.fill.material.opacity = selected ? 0.6 : hoveredFlag ? Math.min(visual.baseOpacity + 0.22, 0.62) : visual.baseOpacity;
      visual.fill.material.emissiveIntensity = selected ? 0.55 : hoveredFlag ? 0.3 : 0.12;
      visual.edge.material.color.set(selected ? '#0e5a8a' : visual.edge.userData.baseColour ?? '#f8fafc');
      visual.edge.material.opacity = selected || hoveredFlag ? 1 : 0.9;
    }
  }, [selectedBayId, hoveredBayId]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || levels.length === 0) return;
    const combined = levelMode === 'all';
    const visible: { level: DetectedLevel; index: number }[] = combined
      ? levels.map((level, index) => ({ level, index }))
      : [{ level: levels[Math.min(levelMode, levels.length - 1)] ?? levels[0], index: Math.min(levelMode, levels.length - 1) }];
    // Combined view is an exploded stack (presentation separation) so every
    // level stays visible; single-level view uses source elevations.
    const EXPLODED_GAP = PRESENTATION.floorHeightM * 2.4;
    const displayY = (level: DetectedLevel, index: number) =>
      combined ? -index * EXPLODED_GAP : levelFloorY(level, index);

    let disposed = false;
    let frame = 0;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#9dbdd6');
    scene.fog = new THREE.Fog(0x9dbdd6, 420, 1400);

    const camera = new THREE.PerspectiveCamera(45, Math.max(container.clientWidth, 1) / Math.max(container.clientHeight, 1), 0.1, 5000);
    const renderer = new THREE.WebGLRenderer({ antialias: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.touchAction = 'none';

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI / 2.02;
    controls.screenSpacePanning = false;

    scene.add(new THREE.HemisphereLight(0xffffff, 0x7e97ad, 0.95));
    const sun = new THREE.DirectionalLight(0xffffff, 2.6);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    scene.add(sun);
    scene.add(sun.target);

    // Scene extent / camera framing.
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const { level, index } of visible) {
      const ext = levelExtent(level);
      const y = displayY(level, index);
      minX = Math.min(minX, ext.cx - ext.width / 2);
      maxX = Math.max(maxX, ext.cx + ext.width / 2);
      minZ = Math.min(minZ, ext.cz - ext.depth / 2);
      maxZ = Math.max(maxZ, ext.cz + ext.depth / 2);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    if (!Number.isFinite(minX)) {
      minX = -10; maxX = 10; minZ = -7; maxZ = 7; minY = 0; maxY = 0;
    }
    const centre = new THREE.Vector3((minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
    const maxDim = Math.max(maxX - minX, maxZ - minZ, 12);
    const topY = maxY + (combined ? PRESENTATION.floorHeightM : PRESENTATION.wallHeightM);

    sun.position.set(centre.x + maxDim * 0.7, topY + maxDim * 0.9, centre.z + maxDim * 0.5);
    sun.target.position.copy(centre);
    const sc = sun.shadow.camera;
    sc.left = -maxDim;
    sc.right = maxDim;
    sc.top = maxDim;
    sc.bottom = -maxDim;
    sc.near = 1;
    sc.far = maxDim * 4;
    sc.updateProjectionMatrix();

    const bayMeshes: THREE.Object3D[] = [];
    const bayVisuals = new Map<string, BayVisualRefs>();

    const fitCorners: THREE.Vector3[] = [];
    for (const cx of [minX, maxX]) {
      for (const cy of [minY, topY]) {
        for (const cz of [minZ, maxZ]) fitCorners.push(new THREE.Vector3(cx, cy, cz));
      }
    }

    // Fit by projecting the scene bounds: binary-search the smallest camera
    // distance (along the view direction) that keeps every corner in frame.
    const fitDistance = (dir: THREE.Vector3): number => {
      const corners = fitCorners;
      const fits = (dist: number): boolean => {
        camera.position.copy(centre).addScaledVector(dir, dist);
        camera.up.set(0, 1, 0);
        camera.lookAt(centre);
        camera.updateMatrixWorld(true);
        camera.updateProjectionMatrix();
        for (const corner of corners) {
          const p = corner.clone().project(camera);
          if (Math.abs(p.x) > 0.97 || Math.abs(p.y) > 0.95 || p.z > 1) return false;
        }
        return true;
      };
      let lo = maxDim * 0.4;
      let hi = maxDim * 3.2;
      if (!fits(hi)) return hi;
      for (let i = 0; i < 14; i += 1) {
        const mid = (lo + hi) / 2;
        if (fits(mid)) hi = mid;
        else lo = mid;
      }
      return hi;
    };

    const fitCamera = (mode: ViewMode, animate: boolean) => {
      const target = centre.clone();
      const dir =
        mode === 'top'
          ? new THREE.Vector3(0, 1, 0.02).normalize()
          : mode === 'front'
            ? new THREE.Vector3(0, 0.32, 1).normalize()
            : new THREE.Vector3(1, 1, 1).normalize();
      const dist = fitDistance(dir);
      // Recentring: perspective makes the projected bounds asymmetric around
      // the geometric centre, so shift camera+target to centre the bounds.
      camera.position.copy(centre).addScaledVector(dir, dist);
      camera.up.set(0, 1, 0);
      camera.lookAt(centre);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix();
      let projMinX = Infinity;
      let projMaxX = -Infinity;
      let projMinY = Infinity;
      let projMaxY = -Infinity;
      for (const corner of fitCorners) {
        const p = corner.clone().project(camera);
        projMinX = Math.min(projMinX, p.x);
        projMaxX = Math.max(projMaxX, p.x);
        projMinY = Math.min(projMinY, p.y);
        projMaxY = Math.max(projMaxY, p.y);
      }
      const projCx = (projMinX + projMaxX) / 2;
      const projCy = (projMinY + projMaxY) / 2;
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const upVec = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const halfH = dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
      target
        .addScaledVector(right, projCx * halfH * camera.aspect)
        .addScaledVector(upVec, projCy * halfH);
      // Shrink distance so the centred projected span fills the frame
      // (the corner-fit distance alone leaves headroom due to perspective).
      const spanScale = Math.max((projMaxY - projMinY) / 1.9, (projMaxX - projMinX) / 1.94);
      const finalDist = spanScale > 0 && spanScale < 1 ? dist * spanScale : dist;
      const pos = target.clone().addScaledVector(dir, finalDist);
      camera.up.set(0, 1, 0);
      if (!animate) {
        camera.position.copy(pos);
        controls.target.copy(target);
        controls.update();
        tweenRef.current = null;
      } else {
        tweenRef.current = {
          fromPos: camera.position.clone(),
          toPos: pos,
          fromTgt: controls.target.clone(),
          toTgt: target,
          start: performance.now(),
        };
      }
    };

    for (const { level, index } of visible) {
      const floorY = displayY(level, index);
      const ext = levelExtent(level);
      const levelGroup = new THREE.Group();
      scene.add(levelGroup);

      const slabOpacity = combined ? 0.55 : 1;
      const slab = new THREE.Mesh(
        new THREE.BoxGeometry(ext.width, 0.25, ext.depth),
        new THREE.MeshStandardMaterial({ color: CONCRETE, roughness: 0.96, transparent: slabOpacity < 1, opacity: slabOpacity }),
      );
      slab.position.set(ext.cx, floorY - 0.125, ext.cz);
      slab.receiveShadow = true;
      levelGroup.add(slab);
      const slabEdge = new THREE.LineSegments(
        new THREE.EdgesGeometry(slab.geometry),
        new THREE.LineBasicMaterial({ color: 0x6e869c, transparent: true, opacity: 0.8 }),
      );
      slabEdge.position.copy(slab.position);
      levelGroup.add(slabEdge);

      // Expansion-joint grid clipped to the slab rectangle (every ~6 m).
      const gridPoints: number[] = [];
      const step = 6;
      for (let gx = ext.cx - ext.width / 2; gx <= ext.cx + ext.width / 2 + 0.01; gx += step) {
        gridPoints.push(gx, 0, ext.cz - ext.depth / 2, gx, 0, ext.cz + ext.depth / 2);
      }
      for (let gz = ext.cz - ext.depth / 2; gz <= ext.cz + ext.depth / 2 + 0.01; gz += step) {
        gridPoints.push(ext.cx - ext.width / 2, 0, gz, ext.cx + ext.width / 2, 0, gz);
      }
      const gridGeometry = new THREE.BufferGeometry();
      gridGeometry.setAttribute('position', new THREE.Float32BufferAttribute(gridPoints, 3));
      const grid = new THREE.LineSegments(
        gridGeometry,
        new THREE.LineBasicMaterial({ color: 0x8fa9bd, transparent: true, opacity: 0.45 }),
      );
      grid.position.set(0, floorY + 0.012, 0);
      levelGroup.add(grid);

      // Perimeter walls only from a stated boundary — never invented.
      if (showWalls && ext.fromBoundary) {
        const wallH = combined ? PRESENTATION.wallHeightM * 0.45 : PRESENTATION.wallHeightM;
        const t = 0.25;
        const wallMat = new THREE.MeshStandardMaterial({ color: WALL_COLOUR, roughness: 0.92 });
        const mkWall = (w: number, d: number, x: number, z: number) => {
          const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), wallMat);
          wall.position.set(x, floorY + wallH / 2, z);
          wall.castShadow = true;
          wall.receiveShadow = true;
          levelGroup.add(wall);
        };
        mkWall(ext.width, t, ext.cx, ext.cz - ext.depth / 2);
        mkWall(ext.width, t, ext.cx, ext.cz + ext.depth / 2);
        mkWall(t, ext.depth, ext.cx - ext.width / 2, ext.cz);
        mkWall(t, ext.depth, ext.cx + ext.width / 2, ext.cz);
      }

      for (const bay of level.bays) {
        const size = bayDisplaySize(bay, level);
        const slot = slotByBayId?.[bay.id];
        const statusColour = slot ? SLOT_STATUS_META[slot.status].hex : null;
        const fillColour = statusColour ?? (bay.confidence < 0.7 ? '#d97706' : '#7e97ad');
        const baseOpacity = slot ? 0.5 : bay.confidence < 0.7 ? 0.2 : 0.16;
        const rad = (bay.rotation * Math.PI) / 180;
        const fill = new THREE.Mesh(
          sharedUnitPlane,
          new THREE.MeshStandardMaterial({
            color: fillColour,
            roughness: 0.9,
            transparent: true,
            opacity: baseOpacity,
            emissive: new THREE.Color(fillColour),
            emissiveIntensity: 0.12,
            side: THREE.DoubleSide,
          }),
        ) as BayVisualRefs['fill'];
        fill.rotation.x = -Math.PI / 2;
        fill.rotation.z = rad;
        fill.scale.set(size.width, size.depth, 1);
        fill.position.set(bay.x, floorY + 0.03, bay.z);
        fill.receiveShadow = true;
        fill.userData.bayId = bay.id;
        levelGroup.add(fill);
        bayMeshes.push(fill);

        const edgeColour = bay.confidence < 0.7 ? '#d97706' : '#f8fafc';
        const edge = new THREE.LineSegments(
          sharedUnitEdges,
          new THREE.LineBasicMaterial({ color: edgeColour, transparent: true, opacity: 0.95 }),
        );
        edge.userData.baseColour = edgeColour;
        edge.position.set(0, 0, 0.015);
        fill.add(edge);
        bayVisuals.set(bay.id, { fill, edge: edge as BayVisualRefs['edge'], baseOpacity });

        if (showLabels && bay.label.trim()) {
          const label = makeFloorLabel(bay.label.trim());
          const offsetAlong = size.depth * 0.3;
          const ox = Math.sin(rad) * offsetAlong;
          const oz = Math.cos(rad) * offsetAlong;
          label.rotation.x = -Math.PI / 2;
          label.rotation.z = rad;
          label.position.set(bay.x + ox, floorY + 0.055, bay.z + oz);
          levelGroup.add(label);
        }

        const wantVehicle =
          showVehicles &&
          (bay.vehiclePresent || slot?.status === 'allocated' || slot?.status === 'occupied');
        if (wantVehicle && size.width >= 1.6 && size.depth >= 3.2) {
          const car = buildCar(bay.label || bay.id);
          const carScale = Math.min(size.width / 2.0, size.depth / 4.6, 1);
          car.scale.setScalar(Math.max(carScale, 0.55));
          // Shift toward the back of the bay so the floor label stays readable.
          const backOffset = size.depth * 0.16;
          car.position.set(bay.x - Math.sin(rad) * backOffset, floorY + 0.04, bay.z - Math.cos(rad) * backOffset);
          car.rotation.y = rad;
          levelGroup.add(car);
        }
      }

      if (showStructures) {
        for (const s of level.structures) {
          levelGroup.add(buildStructure(s, floorY, combined, showLabels));
        }
      }

      if (showLabels) {
        const levelLabel = makeTextSprite(level.name, { bg: 'rgba(20,52,78,0.92)', scaleW: Math.max(3, Math.min(ext.width * 0.22, 6)) });
        levelLabel.position.set(ext.cx - ext.width / 2 + 2.2, floorY + (combined ? 1.4 : PRESENTATION.wallHeightM + 0.8), ext.cz - ext.depth / 2 + 1);
        levelGroup.add(levelLabel);
      }
    }

    // Wayfinding ribbon: the planned route drawn on the active floor.
    if (routeNodes.length > 1) {
      const baseY = displayY(visible[0].level, visible[0].index) + 0.09;
      const points = routeNodes.map((node) => new THREE.Vector3(node.x, baseY, node.z));
      scene.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(points),
          new THREE.LineBasicMaterial({ color: 0x1e40af }),
        ),
      );
      points.forEach((point, index) => {
        const last = index === points.length - 1;
        const marker = new THREE.Mesh(
          new THREE.SphereGeometry(last || index === 0 ? 0.55 : 0.3, 16, 12),
          new THREE.MeshBasicMaterial({ color: last ? 0x1e40af : 0xffffff }),
        );
        marker.position.copy(point);
        scene.add(marker);
      });
    }

    // Inter-level ramps (combined view): sloped slabs between stacked floors.
    if (combined && ramps && ramps.length > 0) {
      levels.forEach((level, index) => {
        if (index === 0) return;
        const y = displayY(level, index);
        for (const ramp of ramps) {
          if (ramp.toLevel !== level.name && ramp.fromLevel !== level.name) continue;
          const len = Math.max(ramp.depth, ramp.width, 4);
          const slabMesh = new THREE.Mesh(
            new THREE.BoxGeometry(Math.max(ramp.width, 3), 0.18, len),
            new THREE.MeshStandardMaterial({ color: 0x7d92a8, roughness: 0.9 }),
          );
          slabMesh.position.set(ramp.x, y + EXPLODED_GAP * 0.25, ramp.z);
          slabMesh.rotation.x = Math.atan2(EXPLODED_GAP * 0.5, len);
          slabMesh.castShadow = true;
          scene.add(slabMesh);
        }
      });
    }

    // Selected bay billboard.
    const selectedInfo = selectedBayId ? bayById.get(selectedBayId) : undefined;
    if (selectedInfo && (combined || visible.some(({ level }) => level.id === selectedInfo.level.id))) {
      const lvlIndex = levels.indexOf(selectedInfo.level);
      const y = displayY(selectedInfo.level, lvlIndex);
      const labelText = selectedInfo.bay.label.trim() || 'Unlabelled';
      const sprite = makeTextSprite(labelText, { bg: 'rgba(14,90,138,0.95)', scaleW: 3.4 });
      sprite.position.set(selectedInfo.bay.x, y + 2, selectedInfo.bay.z);
      scene.add(sprite);
    }

    bayVisualsRef.current = bayVisuals;
    cameraRef.current = { camera, controls, target: centre, maxDim, centre };
    fitCamera('iso', false);

    const raycaster = new THREE.Raycaster();
    let down: { x: number; y: number } | null = null;
    let hoverFrame = 0;
    const pick = (event: PointerEvent): string | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      raycaster.setFromCamera(
        new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1),
        camera,
      );
      const hit = raycaster.intersectObjects(bayMeshes, false)[0];
      return (hit?.object.userData.bayId as string | undefined) ?? null;
    };
    let userMoved = false;
    const onPointerDown = (event: PointerEvent) => {
      userMoved = true;
      down = { x: event.clientX, y: event.clientY };
    };
    const onWheel = () => {
      userMoved = true;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 6) {
        down = null;
        return;
      }
      down = null;
      onSelectBay?.(pick(event));
    };
    const onPointerMove = (event: PointerEvent) => {
      if (event.buttons !== 0) {
        setHoveredBayId(null);
        setHoverPos(null);
        return;
      }
      if (hoverFrame) return;
      hoverFrame = requestAnimationFrame(() => {
        hoverFrame = 0;
        if (disposed) return;
        const id = pick(event);
        setHoveredBayId(id);
        const rect = container.getBoundingClientRect();
        setHoverPos(id ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null);
        renderer.domElement.style.cursor = id ? 'pointer' : '';
      });
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: true });

    const onResize = () => {
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (!w || !h) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      // Refit until the user takes camera control (handles late layout).
      if (!userMoved) fitCamera('iso', false);
    };
    const observer = new ResizeObserver(onResize);
    observer.observe(container);

    const animate = () => {
      if (disposed) return;
      frame = requestAnimationFrame(animate);
      const tween = tweenRef.current;
      if (tween) {
        const t = Math.min((performance.now() - tween.start) / 650, 1);
        const e = 1 - Math.pow(1 - t, 3);
        camera.position.lerpVectors(tween.fromPos, tween.toPos, e);
        controls.target.lerpVectors(tween.fromTgt, tween.toTgt, e);
        if (t >= 1) tweenRef.current = null;
      }
      controls.update();
      renderer.render(scene, camera);
    };
    animate();

    // Expose imperative view helpers for the toolbar in this closure.
    (container as HTMLElement & { __fitCamera?: typeof fitCamera }).__fitCamera = fitCamera;

    return () => {
      disposed = true;
      cancelAnimationFrame(frame);
      if (hoverFrame) cancelAnimationFrame(hoverFrame);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('wheel', onWheel);
      controls.dispose();
      scene.traverse((object) => {
        const mesh = object as THREE.Mesh;
        const geometry = mesh.geometry as THREE.BufferGeometry | undefined;
        // Shared geometries must survive rebuilds.
        if (geometry && geometry !== sharedUnitPlane && geometry !== sharedUnitEdges && geometry !== sharedWheelGeometry) {
          geometry.dispose();
        }
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        const disposeMat = (m: THREE.Material) => {
          const withMap = m as THREE.Material & { map?: THREE.Texture };
          withMap.map?.dispose();
          m.dispose();
        };
        if (Array.isArray(material)) material.forEach(disposeMat);
        else if (material) disposeMat(material);
      });
      renderer.dispose();
      if (renderer.domElement.parentElement === container) container.removeChild(renderer.domElement);
      bayVisualsRef.current = new Map();
      cameraRef.current = null;
      delete (container as HTMLElement & { __fitCamera?: unknown }).__fitCamera;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levels, levelMode, showLabels, showWalls, showStructures, showVehicles, slotByBayId, ramps, selectedBayId, routeNodes]);

  const statusesPresent = useMemo(() => {
    const present = new Set<string>();
    for (const value of Object.values(slotByBayId ?? {})) if (value) present.add(value.status);
    return SLOT_STATUS_ORDER.filter((s) => present.has(s));
  }, [slotByBayId]);

  const goView = (mode: ViewMode | 'reset') => {
    const container = containerRef.current as (HTMLElement & { __fitCamera?: (m: ViewMode, a: boolean) => void }) | null;
    container?.__fitCamera?.(mode === 'reset' ? 'iso' : mode, true);
  };

  const dolly = (factor: number) => {
    const current = cameraRef.current;
    if (!current) return;
    const { camera, controls, target } = current;
    const next = camera.position.clone().sub(target).multiplyScalar(factor).add(target);
    tweenRef.current = {
      fromPos: camera.position.clone(),
      toPos: next,
      fromTgt: controls.target.clone(),
      toTgt: controls.target.clone(),
      start: performance.now(),
    };
  };

  const toggleFullscreen = async () => {
    const wrap = wrapRef.current;
    if (!wrap) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await wrap.requestFullscreen();
    } catch {
      // Fullscreen may be unavailable (iframe permissions); the viewer still works inline.
    }
  };

  useEffect(() => {
    const onChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  if (levels.length === 0) {
    return (
      <div className={cn('flex h-[360px] items-center justify-center rounded-md border border-dashed border-ink/15 bg-paper/50 px-4 text-center text-[12.5px] text-ink-400', className)}>
        No reconstructed levels to display yet. Import a drawing to build the 3D map.
      </div>
    );
  }

  const toolBtn = 'inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold text-ink-600 transition hover:bg-paper';
  const toggleBtn = (on: boolean) =>
    cn(
      'rounded-md border px-2.5 py-1 text-[10.5px] font-semibold transition',
      on ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 bg-white/90 text-ink-400 hover:text-ink',
    );

  return (
    <div ref={wrapRef} className={cn('relative flex flex-col overflow-hidden rounded-md border border-ink/10 bg-[#9dbdd6]', isFullscreen && 'rounded-none', className)}>
      <div className="flex flex-wrap items-center gap-1.5 border-b border-ink/8 bg-white/95 px-2.5 py-2">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Basement level">
          {levels.map((level, index) => (
            <button
              key={level.id}
              type="button"
              aria-pressed={levelMode === index}
              onClick={() => {
                setLevelMode(index);
                onActiveLevelChange?.(index);
              }}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition',
                levelMode === index ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 bg-white text-ink-400 hover:border-ink/20',
              )}
            >
              {level.name}
              <span className="text-[10px] opacity-70">{level.bays.length}</span>
            </button>
          ))}
          <button
            type="button"
            aria-pressed={levelMode === 'all'}
            onClick={() => setLevelMode('all')}
            className={cn(
              'rounded-lg border px-2.5 py-1.5 text-[11.5px] font-semibold transition',
              levelMode === 'all' ? 'border-brand-300 bg-brand-50 text-brand-900' : 'border-ink/10 bg-white text-ink-400 hover:border-ink/20',
            )}
          >
            All levels
          </button>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-0.5" role="toolbar" aria-label="3D view controls">
          <button type="button" className={toolBtn} onClick={() => goView('reset')} title="Reset camera (isometric fit)" aria-label="Reset camera">
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
          <button type="button" className={toolBtn} onClick={() => goView('top')} title="Top-down plan view">Top</button>
          <button type="button" className={toolBtn} onClick={() => goView('iso')} title="Isometric view">Iso</button>
          <button type="button" className={toolBtn} onClick={() => goView('front')} title="Perspective (front) view">Front</button>
          <button type="button" className={toolBtn} onClick={() => dolly(0.78)} aria-label="Zoom in" title="Zoom in">
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button type="button" className={toolBtn} onClick={() => dolly(1.28)} aria-label="Zoom out" title="Zoom out">
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button type="button" className={toolBtn} onClick={() => void toggleFullscreen()} title="Toggle fullscreen" aria-label="Toggle fullscreen">
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
          {wayfindingGraph ? (
            <button
              type="button"
              className={cn(toolBtn, directionsOpen && 'bg-brand-50 text-brand-900')}
              aria-pressed={directionsOpen}
              onClick={() => setDirectionsOpen((open) => !open)}
              title="Walking directions"
            >
              <Compass className="h-3.5 w-3.5" /> Directions
            </button>
          ) : null}
        </div>
      </div>

      <div className="relative h-[420px] w-full sm:h-[480px]" data-testid="reconstruction-3d">
        <p id={summaryId} className="sr-only">
          Interactive 3D reconstruction{basementName ? ` of ${basementName}` : ''} with {levels.length} level{levels.length === 1 ? '' : 's'}:{' '}
          {levels.map((level) => `${level.name}, ${level.bays.length} bays`).join('; ')}. Use the level buttons to filter the view and the
          Directions panel for a text route with step-by-step directions.
        </p>
        <div ref={containerRef} aria-describedby={summaryId} className="absolute inset-0" />
        {hovered && hoverPos ? (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-ink/10 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-card"
            style={{ left: hoverPos.x, top: Math.max(hoverPos.y - 52, 6) }}
          >
            <span className="font-mono font-bold text-ink">{hovered.bay.label.trim() || 'Unlabelled bay'}</span>
            <span className="text-ink-400"> · {hovered.level.name} · </span>
            <span className="font-semibold" style={{ color: hoveredSlot ? SLOT_STATUS_META[hoveredSlot.status].hex : '#64748b' }}>
              {hoveredSlot ? SLOT_STATUS_META[hoveredSlot.status].label : 'Not mapped'}
            </span>
          </div>
        ) : null}
        {wayfindingGraph && directionsOpen ? (
          <div className="absolute left-2 top-2 z-10 w-[270px] max-w-[calc(100%-1rem)] rounded-lg border border-ink/10 bg-white/95 p-3 shadow-card backdrop-blur">
            <div className="flex items-center justify-between gap-2">
              <p className="flex items-center gap-1.5 text-[12.5px] font-bold text-ink">
                <Compass className="h-3.5 w-3.5 text-brand-600" aria-hidden /> Walk to a bay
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
            <div className="mt-2 grid gap-2">
              <div>
                <label htmlFor="wf-start" className="field-label">
                  From
                </label>
                <select id="wf-start" value={startId} onChange={(event) => setStartId(event.target.value)} className="field-select h-8 text-[12px]">
                  {navStarts.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.label ?? node.id}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="wf-destination" className="field-label">
                  To
                </label>
                <select
                  id="wf-destination"
                  value={destinationId}
                  onChange={(event) => setDestinationId(event.target.value)}
                  className="field-select h-8 text-[12px]"
                >
                  {navDestinations.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.label ?? node.id}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {route && !route.ok ? (
              <p className="mt-2 rounded-md border border-sun-200 bg-sun-50 px-2.5 py-2 text-[11.5px] leading-relaxed text-sun-800">
                {ROUTE_FAILURE_TEXT[route.reason]}
              </p>
            ) : null}
            {route?.ok ? (
              <div className="mt-2">
                <p className="text-[11.5px] font-semibold text-ink-600">
                  {route.distanceM} m · about {Math.max(1, Math.round(route.distanceM / 1.2 / 60))} min walk
                </p>
                <ol className="scroll-thin mt-1.5 max-h-[150px] space-y-1 overflow-y-auto pr-1" aria-live="polite">
                  {route.directions.map((direction, index) => (
                    <li key={`${direction}-${index}`} className="flex gap-1.5 text-[11.5px] leading-relaxed text-ink-500">
                      <span className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[9px] font-bold text-brand-700">
                        {index + 1}
                      </span>
                      {direction}
                    </li>
                  ))}
                </ol>
              </div>
            ) : null}
          </div>
        ) : null}
        <div className="absolute bottom-2 right-2 flex flex-wrap justify-end gap-1.5">
          <button type="button" aria-pressed={showLabels} onClick={() => setShowLabels((v) => !v)} className={toggleBtn(showLabels)}>Labels</button>
          <button type="button" aria-pressed={showWalls} onClick={() => setShowWalls((v) => !v)} className={toggleBtn(showWalls)}>Walls</button>
          <button type="button" aria-pressed={showStructures} onClick={() => setShowStructures((v) => !v)} className={toggleBtn(showStructures)}>Structures</button>
          <button type="button" aria-pressed={showVehicles} onClick={() => setShowVehicles((v) => !v)} className={toggleBtn(showVehicles)} title="Presentation aid: simple vehicles in allocated bays / bays where the drawing shows a car">
            Vehicles
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5 border-t border-ink/8 bg-white/95 px-3 py-2">
        {statusesPresent.map((status) => (
          <span key={status} className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-ink-400">
            <span className="h-2.5 w-2.5 rounded-[3px]" style={{ background: SLOT_STATUS_META[status].hex }} />
            {SLOT_STATUS_META[status].short}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-ink-400">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-slate-400/50 ring-1 ring-slate-400" /> Unmapped
        </span>
        <span className="inline-flex items-center gap-1.5 text-[10.5px] font-medium text-ink-400">
          <span className="h-2.5 w-2.5 rounded-[3px] bg-amber-500/20 ring-1 ring-amber-600" /> Low confidence
        </span>
        <span className="ml-auto text-[10.5px] text-ink-300">
          Drag orbit · scroll zoom · right-drag pan · click bay to inspect
          {basementName ? ` · ${basementName}` : ''}
          {elevationsEstimated(levels) ? ' · level stacking is a presentation default (no source elevations)' : ''}
        </span>
      </div>
    </div>
  );
}
