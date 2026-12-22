/**
 * Standalone HTML export for a reconstructed layout.
 *
 * Produces a self-contained viewer page (Three.js via CDN) driven by the
 * structured geometry JSON embedded in the page — never by an image of the
 * source drawing. Presentation heights are labelled as such.
 */
import type { DetectedLevel, SlotDoc } from '@/types';
import { bayDisplaySize, levelExtent, levelFloorY, PRESENTATION } from '@/lib/layoutGeometry';

export interface StandaloneExportMeta {
  title: string;
  sourceFileName?: string;
  basementName?: string;
  scaleKnown?: boolean | null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** JSON safe to embed inside a <script> tag. */
function embedJson(value: unknown): string {
  return JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e').replaceAll('&', '\\u0026');
}

export function buildStandaloneLayoutHtml(
  levels: DetectedLevel[],
  meta: StandaloneExportMeta,
  slotByBayId: Record<string, Pick<SlotDoc, 'parkingNumber' | 'status'> | null> = {},
): string {
  const data = {
    title: meta.title,
    sourceFileName: meta.sourceFileName ?? null,
    basementName: meta.basementName ?? null,
    scaleKnown: meta.scaleKnown ?? null,
    presentation: {
      floorHeightM: PRESENTATION.floorHeightM,
      wallHeightM: PRESENTATION.wallHeightM,
      note: 'Extrusion/stack heights are presentation defaults, not measured dimensions.',
    },
    levels: levels.map((level, index) => {
      const extent = levelExtent(level);
      return {
        name: level.name,
        floorY: levelFloorY(level, index),
        elevation: level.elevation ?? null,
        extent,
        bays: level.bays.map((bay) => {
          const size = bayDisplaySize(bay, level);
          const slot = slotByBayId[bay.id] ?? null;
          return {
            id: bay.id,
            label: bay.label,
            x: bay.x,
            z: bay.z,
            width: size.measured ? bay.width : 0,
            depth: size.measured ? bay.depth : 0,
            displayWidth: size.width,
            displayDepth: size.depth,
            dimensionsMeasured: size.measured,
            rotation: bay.rotation,
            confidence: bay.confidence,
            vehiclePresent: Boolean(bay.vehiclePresent),
            status: slot?.status ?? null,
            parkingNumber: slot?.parkingNumber ?? null,
          };
        }),
        structures: level.structures.map((s) => ({
          id: s.id,
          type: s.type,
          label: s.label ?? null,
          x: s.x,
          z: s.z,
          width: s.width,
          depth: s.depth,
          height: s.height ?? null,
          rotation: s.rotation ?? 0,
        })),
      };
    }),
  };

  const title = escapeHtml(meta.title);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${title} — 3D parking reconstruction</title>
<style>
  html,body{margin:0;height:100%;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#dbe7ef;color:#16324a}
  #app{display:flex;flex-direction:column;height:100%}
  header{display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding:10px 14px;background:#fff;border-bottom:1px solid #d7e3ec}
  header h1{font-size:15px;margin:0}
  header .meta{font-size:12px;color:#5b7489}
  #levels{display:flex;gap:6px;margin-left:auto;flex-wrap:wrap}
  #levels button{border:1px solid #b8cbdb;background:#fff;border-radius:8px;padding:6px 10px;font-size:12px;font-weight:600;cursor:pointer}
  #levels button.active{background:#0e5a8a;color:#fff;border-color:#0e5a8a}
  #scene{flex:1;min-height:0}
  canvas{display:block}
  #info{position:absolute;left:12px;bottom:12px;max-width:320px;background:rgba(255,255,255,.96);border:1px solid #c9d9e6;border-radius:12px;padding:10px 12px;font-size:12.5px;line-height:1.5}
  #info b{font-size:14px}
  .wrap{position:relative;flex:1;min-height:0;display:flex;flex-direction:column}
  #scene{position:relative}
  footer{padding:8px 14px;background:#fff;border-top:1px solid #d7e3ec;font-size:11.5px;color:#5b7489}
</style>
<script type="importmap">
{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.188.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.188.0/examples/jsm/"}}
</script>
</head>
<body>
<div id="app">
  <header>
    <h1>${title}</h1>
    <span class="meta" id="meta"></span>
    <nav id="levels" aria-label="Basement level"></nav>
  </header>
  <div class="wrap">
    <div id="scene"></div>
    <div id="info">Select a parking bay to inspect it.</div>
  </div>
  <footer>Drag to orbit · scroll to zoom · right-drag to pan. Heights are presentation defaults unless a source elevation is shown. Geometry data is embedded below; no drawing image is used.</footer>
</div>
<script type="application/json" id="layout-data">${embedJson(data)}</script>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DATA = JSON.parse(document.getElementById('layout-data').textContent);
const STATUS = {available:0x10b981,locked:0xf59e0b,pending:0x3b82f6,approved:0x6366f1,allocated:0xf43f5e,occupied:0xbe123c,reserved:0x94a3b8,unavailable:0xef4444};
const container = document.getElementById('scene');
const info = document.getElementById('info');
const meta = document.getElementById('meta');
meta.textContent = [DATA.basementName, DATA.sourceFileName, DATA.scaleKnown === false ? 'Scale unverified — relative geometry' : DATA.scaleKnown === true ? 'Scale from drawing' : 'Scale not stated'].filter(Boolean).join(' · ');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdbe7ef);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 5000);
const renderer = new THREE.WebGLRenderer({antialias:true});
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI / 2.05;
scene.add(new THREE.HemisphereLight(0xffffff, 0x8aa5b8, 1.1));
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(18, 30, 12);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
scene.add(sun);

const root = new THREE.Group();
scene.add(root);
let bayMeshes = [];
let active = 0;

function clearRoot(){
  root.traverse(o=>{ if(o.geometry) o.geometry.dispose(); const m=o.material; if(Array.isArray(m)) m.forEach(x=>x.dispose()); else if(m){ if(m.map) m.map.dispose(); m.dispose(); }});
  root.clear(); bayMeshes = [];
}

function textPlane(text){
  const c = document.createElement('canvas'); c.width = 256; c.height = 72;
  const g = c.getContext('2d');
  g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(22,50,74,0.92)'; g.fillText(text.slice(0,14), 128, 38);
  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.55), new THREE.MeshBasicMaterial({map:tex, transparent:true, depthWrite:false}));
  mesh.rotation.x = -Math.PI/2;
  return mesh;
}

function build(levelIndex){
  clearRoot();
  const level = DATA.levels[levelIndex];
  if(!level) return;
  const y = level.floorY;
  const ex = level.extent;
  const slab = new THREE.Mesh(new THREE.BoxGeometry(ex.width, 0.25, ex.depth), new THREE.MeshStandardMaterial({color:0xc7d3de, roughness:0.95}));
  slab.position.set(ex.cx, y - 0.125, ex.cz); slab.receiveShadow = true; root.add(slab);
  const grid = new THREE.GridHelper(Math.max(ex.width, ex.depth), Math.max(4, Math.round(Math.max(ex.width, ex.depth))), 0xa9c0d2, 0xd3e1ec);
  grid.position.set(ex.cx, y + 0.01, ex.cz); root.add(grid);

  for(const bay of level.bays){
    const w = Math.max(bay.displayWidth || 2.5, 0.4), d = Math.max(bay.displayDepth || 5, 0.4);
    const colour = bay.status && STATUS[bay.status] !== undefined ? STATUS[bay.status] : 0x8fa8bc;
    const fill = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({color:colour, transparent:true, opacity: bay.status ? 0.4 : 0.14, roughness:0.9}));
    fill.rotation.x = -Math.PI/2; fill.rotation.z = THREE.MathUtils.degToRad(bay.rotation || 0);
    fill.position.set(bay.x, y + 0.03, bay.z);
    fill.userData.bay = bay; fill.receiveShadow = true;
    root.add(fill); bayMeshes.push(fill);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(w, d)), new THREE.LineBasicMaterial({color: bay.confidence < 0.7 ? 0xd97706 : 0xf4f8fb}));
    edges.rotation.x = -Math.PI/2; edges.rotation.z = fill.rotation.z;
    edges.position.set(bay.x, y + 0.045, bay.z); root.add(edges);
    if(bay.label){
      const label = textPlane(bay.label);
      label.position.set(bay.x, y + 0.06, bay.z);
      label.rotation.z = THREE.MathUtils.degToRad(bay.rotation || 0);
      root.add(label);
    }
  }
  for(const s of level.structures){
    const isDrive = s.type === 'driveway';
    const h = isDrive ? 0.04 : Math.min(Math.max(s.height || DATA.presentation.wallHeightM, 0.3), 6);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(Math.max(s.width,0.15), h, Math.max(s.depth,0.15)), new THREE.MeshStandardMaterial({color: isDrive ? 0x5b6b7a : s.type === 'ramp' ? 0x7d8fa3 : 0x9db2c4, roughness:0.9, transparent:isDrive, opacity:isDrive?0.55:1}));
    mesh.position.set(s.x, y + h/2, s.z); mesh.rotation.y = THREE.MathUtils.degToRad(s.rotation || 0);
    mesh.castShadow = !isDrive; mesh.receiveShadow = true; root.add(mesh);
  }
  const maxDim = Math.max(ex.width, ex.depth, 10);
  camera.position.set(ex.cx + maxDim*0.75, y + maxDim*0.7, ex.cz + maxDim*0.75);
  controls.target.set(ex.cx, y, ex.cz);
  controls.update();
  sun.position.set(ex.cx + 18, y + 30, ex.cz + 12);
  sun.target.position.set(ex.cx, y, ex.cz); sun.target.updateMatrixWorld();
}

const nav = document.getElementById('levels');
DATA.levels.forEach((level, i)=>{
  const b = document.createElement('button');
  b.textContent = level.name + ' (' + level.bays.length + ')';
  b.addEventListener('click', ()=>{ active = i; [...nav.children].forEach((el,j)=>el.classList.toggle('active', j===i)); build(i); });
  if(i===0) b.classList.add('active');
  nav.appendChild(b);
});

const ray = new THREE.Raycaster();
let down = null;
renderer.domElement.addEventListener('pointerdown', e=>{ down = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener('pointerup', e=>{
  if(!down || Math.hypot(e.clientX-down[0], e.clientY-down[1]) > 6) return;
  down = null;
  const r = renderer.domElement.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX-r.left)/r.width)*2-1, -((e.clientY-r.top)/r.height)*2+1), camera);
  const hit = ray.intersectObjects(bayMeshes, false)[0];
  if(!hit) return;
  const b = hit.object.userData.bay;
  const rows = [['Parking number', b.parkingNumber || b.label || 'Unlabelled'], ['Level', DATA.levels[active].name], ['Status', b.status || 'Not mapped to a BMP record'], ['Dimensions', b.width>0&&b.depth>0 ? b.width+' × '+b.depth+' m (from drawing)' : 'Unknown — display size '+b.displayWidth+' × '+b.displayDepth+' m'], ['Confidence', Math.round((b.confidence||0)*100)+'%']];
  info.innerHTML = rows.map(([k,v])=>'<div><b>'+k+':</b> '+String(v).replace(/</g,'&lt;')+'</div>').join('');
});

function resize(){
  const w = container.clientWidth, h = container.clientHeight;
  if(!w || !h) return;
  camera.aspect = w/h; camera.updateProjectionMatrix(); renderer.setSize(w,h);
}
new ResizeObserver(resize).observe(container);
resize();
build(0);
(function animate(){ requestAnimationFrame(animate); controls.update(); renderer.render(scene, camera); })();
</script>
</body>
</html>
`;
}
