// Ride Delhi - fly over Central Delhi, land on a bike and ride anywhere. An original browser game
// built on the same OpenStreetMap-derived layers as the Blender scene (see export_game_data.py).
// Rendering: three.js (inlined by build_game.py). World units are metres; x is east, -z is north, y is up.
const T = window.THREE, D = window.DELHI;
const S = 0.5;                                   // data positions are half metres
const $ = (id) => document.getElementById(id);

// ---------------------------------------------------------------- data
const b64 = (s, Type) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Type(u.buffer); };
const bxy = b64(D.bxy, Int16Array), bend = b64(D.bend, Uint32Array), bbld = b64(D.bbld, Uint16Array), bhole = b64(D.bhole, Uint8Array);
const bh = b64(D.bh, Uint16Array), bcol = b64(D.bcol, Uint8Array), btx = b64(D.btx, Uint8Array), bty = b64(D.bty, Uint8Array);
const rxy = b64(D.rxy, Int16Array), rend = b64(D.rend, Uint32Array), rw = b64(D.rw, Uint16Array), rcls = b64(D.rcls, Uint8Array);
const wxy = b64(D.wxy, Int16Array), wend = b64(D.wend, Uint32Array), pxy = b64(D.pxy, Int16Array), pend = b64(D.pend, Uint32Array);
const txy = b64(D.txy, Int16Array), tsize = b64(D.tsize, Uint8Array);

function ringPoints(xy, end, r) {               // world (x, z) of ring r, consecutive duplicates removed
  const out = [];
  for (let k = end[r]; k < end[r + 1]; k++) {
    const x = xy[2 * k] * S, z = -xy[2 * k + 1] * S, n = out.length;
    if (!n || Math.abs(x - out[n - 1][0]) > 0.01 || Math.abs(z - out[n - 1][1]) > 0.01) out.push([x, z]);
  }
  const n = out.length;
  if (n > 1 && Math.abs(out[0][0] - out[n - 1][0]) < 0.01 && Math.abs(out[0][1] - out[n - 1][1]) < 0.01) out.pop();
  return out;
}
const signedArea = (p) => { let a = 0; for (let i = 0; i < p.length; i++) { const q = p[i], r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; } return a / 2; };
const pointInRing = (p, x, z) => {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
};

const ringsOf = new Map();
for (let r = 0; r < bend.length - 1; r++) { const b = bbld[r]; if (!ringsOf.has(b)) ringsOf.set(b, []); ringsOf.get(b).push(r); }

// ---------------------------------------------------------------- scene
const renderer = new T.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = T.PCFSoftShadowMap;
renderer.toneMapping = T.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = T.SRGBColorSpace;
$('view').appendChild(renderer.domElement);

const scene = new T.Scene();
const HAZE = new T.Color('#d3dbe0');
scene.fog = new T.Fog(HAZE, 600, 7500);
const camera = new T.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.5, 30000);

// sun as measured for the Blender scene (azimuth from north, clockwise; elevation), and a sky dome
const az = D.sun[0] * Math.PI / 180, el = D.sun[1] * Math.PI / 180;
const sunDir = new T.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
const sun = new T.DirectionalLight('#ffe6c2', 2.6);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 50; sun.shadow.camera.far = 1200;
sun.shadow.camera.left = sun.shadow.camera.bottom = -260; sun.shadow.camera.right = sun.shadow.camera.top = 260;
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.6;
scene.add(sun, sun.target);
scene.add(new T.HemisphereLight('#b7cde4', '#8c7c66', 0.95));
const sky = new T.Mesh(new T.SphereGeometry(20000, 24, 12), new T.ShaderMaterial({
  side: T.BackSide, depthWrite: false, fog: false,
  uniforms: { top: { value: new T.Color('#3f6fa8') }, horizon: { value: HAZE } },
  vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform vec3 top, horizon; varying vec3 vP; void main(){ float h = clamp(normalize(vP).y, 0.0, 1.0); gl_FragColor = vec4(mix(horizon, top, pow(h, 0.55)), 1.0); }'
}));
scene.add(sky);

// a bay-and-a-floor window texture, multiplied by each building's colour
function windowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#e9e4da'; g.fillRect(30, 28, 68, 78);            // frame
  g.fillStyle = '#2d3a45'; g.fillRect(36, 34, 56, 66);            // glass
  g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(36, 34, 22, 66);
  g.fillStyle = '#cfc8bb'; g.fillRect(28, 106, 72, 6);            // sill
  g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, 124, 128, 4);   // floor line
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.colorSpace = T.SRGBColorSpace;
  t.anisotropy = renderer.capabilities.getMaxAnisotropy(); return t;
}
const wallMat = new T.MeshStandardMaterial({ map: windowTexture(), vertexColors: true, roughness: 0.85, metalness: 0.0 });
const roofMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
const roadMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
const flatMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 1.0 });
const waterMat = new T.MeshStandardMaterial({ color: '#4b7290', roughness: 0.35, metalness: 0.1 });

const ground = new T.Mesh(new T.PlaneGeometry(40000, 40000), new T.MeshStandardMaterial({ color: '#b9ad98', roughness: 1 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.05; ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- geometry builders
function tileMesh(pos, nrm, col, uv, wallIdx, roofIdx) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const idx = wallIdx.concat(roofIdx);
  g.setIndex(idx);
  if (wallIdx.length) g.addGroup(0, wallIdx.length, 0);
  if (roofIdx.length) g.addGroup(wallIdx.length, roofIdx.length, 1);
  const m = new T.Mesh(g, [wallMat, roofMat]);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function fillGeometry(polys, y, colour, variation) {
  const pos = [], nrm = [], col = [], idx = [];
  for (const poly of polys) {
    if (poly.length < 3) continue;
    const contour = poly.map((p) => new T.Vector2(p[0], p[1]));
    const tris = T.ShapeUtils.triangulateShape(contour, []);
    const base = pos.length / 3, c = new T.Color(colour);
    const f = 1 + (variation || 0) * (Math.sin(poly[0][0] * 0.37 + poly[0][1] * 0.11) * 0.5);
    for (const p of poly) { pos.push(p[0], y, p[1]); nrm.push(0, 1, 0); col.push(c.r * f, c.g * f, c.b * f); }
    for (const t of tris) {
      const a = poly[t[0]], b = poly[t[1]], d = poly[t[2]];
      const up = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0;   // in the x-z plane a negative cross product faces up (+y)
      if (up) idx.push(base + t[0], base + t[1], base + t[2]); else idx.push(base + t[0], base + t[2], base + t[1]);
    }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}
function ribbon(ways, y) {
  // ways: [{pts:[[x,z]...], w, c:[r,g,b]}] -> flat mitred strips
  const pos = [], nrm = [], col = [], idx = [];
  for (const way of ways) {
    const p = way.pts, n = p.length;
    if (n < 2) continue;
    const base = pos.length / 3, h = way.w / 2, dirs = [];
    for (let k = 0; k < n - 1; k++) { const dx = p[k + 1][0] - p[k][0], dz = p[k + 1][1] - p[k][1], l = Math.hypot(dx, dz) || 1; dirs.push([dx / l, dz / l]); }
    const off = (d) => [d[1], -d[0]];                      // right of travel
    for (let k = 0; k < n; k++) {
      let o;
      if (k === 0) o = off(dirs[0]);
      else if (k === n - 1) o = off(dirs[n - 2]);
      else {
        const a = off(dirs[k - 1]), b = off(dirs[k]), dot = a[0] * b[0] + a[1] * b[1];
        o = dot < 0.5 ? a : [(a[0] + b[0]) / (1 + dot), (a[1] + b[1]) / (1 + dot)];
      }
      pos.push(p[k][0] + o[0] * h, y, p[k][1] + o[1] * h, p[k][0] - o[0] * h, y, p[k][1] - o[1] * h);
      nrm.push(0, 1, 0, 0, 1, 0); col.push(way.c[0], way.c[1], way.c[2], way.c[0], way.c[1], way.c[2]);
    }
    for (let k = 0; k < n - 1; k++) { const a = base + 2 * k; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }   // left_k, left_k+1, right_k ...
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return g;
}

const tiles = new Map();                          // "tx,ty" -> {pos, nrm, col, uv, wall, roof}
function building(i) {
  const h = Math.max(2.5, bh[i] * 0.1), cr = bcol[3 * i] / 255, cg = bcol[3 * i + 1] / 255, cb = bcol[3 * i + 2] / 255;
  const key = btx[i] + ',' + bty[i];
  let t = tiles.get(key);
  if (!t) { t = { pos: [], nrm: [], col: [], uv: [], wall: [], roof: [] }; tiles.set(key, t); }
  const roof = [Math.min(1, cr * 0.72 + 0.26), Math.min(1, cg * 0.72 + 0.24), Math.min(1, cb * 0.72 + 0.22)];
  const rings = ringsOf.get(i) || [];
  let outer = null;
  for (const r of rings) {
    const p = ringPoints(bxy, bend, r);
    if (p.length < 3) continue;
    const hole = bhole[r] === 1, sgn = signedArea(p) >= 0 ? 1 : -1, flip = sgn * (hole ? -1 : 1);
    if (!hole && !outer) outer = p;
    for (let k = 0; k < p.length; k++) {
      const a = p[k], b = p[(k + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 0.02) continue;
      const nx = flip * dz / len, nz = -flip * dx / len;          // outward (into the hole for holes)
      const base = t.pos.length / 3;
      t.pos.push(a[0], 0, a[1], b[0], 0, b[1], b[0], h, b[1], a[0], h, a[1]);
      for (let q = 0; q < 4; q++) t.nrm.push(nx, 0, nz);
      t.col.push(cr * 0.78, cg * 0.78, cb * 0.78, cr * 0.78, cg * 0.78, cb * 0.78, cr, cg, cb, cr, cg, cb);
      t.uv.push(0, 0, len / 3.0, 0, len / 3.0, h / 3.2, 0, h / 3.2);
      // wind so the face agrees with the outward normal
      const gx = (b[1] - a[1]) * h, gz = -(b[0] - a[0]) * h;      // (b0 - a0) x (a1 - a0)
      if (gx * nx + gz * nz > 0) t.wall.push(base, base + 1, base + 2, base, base + 2, base + 3); else t.wall.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  if (outer) {
    const contour = outer.map((p) => new T.Vector2(p[0], p[1]));
    const holeContours = rings.filter((r) => bhole[r] === 1).map((r) => ringPoints(bxy, bend, r)).filter((q) => q.length >= 3).map((q) => q.map((v) => new T.Vector2(v[0], v[1])));
    const tris = T.ShapeUtils.triangulateShape(contour, holeContours);
    const capPts = outer.concat(...holeContours.map((hc) => hc.map((v) => [v.x, v.y])));   // triangulation indices cover contour and holes
    const base = t.pos.length / 3;
    for (const p of capPts) { t.pos.push(p[0], h, p[1]); t.nrm.push(0, 1, 0); t.col.push(roof[0], roof[1], roof[2]); t.uv.push(0, 0); }
    for (const tr of tris) {
      const a = capPts[tr[0]], b = capPts[tr[1]], d = capPts[tr[2]];
      const up = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]) < 0;
      if (up) t.roof.push(base + tr[0], base + tr[1], base + tr[2]); else t.roof.push(base + tr[0], base + tr[2], base + tr[1]);
    }
  }
}

// collision: a grid of building bounding boxes (64 m cells)
const CELL = 64, grid = new Map(), footprints = [];
function gridKey(cx, cy) { return cx + ',' + cy; }
function indexBuilding(i, p) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const q of p) { x0 = Math.min(x0, q[0]); z0 = Math.min(z0, q[1]); x1 = Math.max(x1, q[0]); z1 = Math.max(z1, q[1]); }
  const id = footprints.length;
  footprints.push({ p, holes: (ringsOf.get(i) || []).filter((r) => bhole[r] === 1).map((r) => ringPoints(bxy, bend, r)), x0, z0, x1, z1 });
  for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) for (let cy = Math.floor(z0 / CELL); cy <= Math.floor(z1 / CELL); cy++) {
    const k = gridKey(cx, cy); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(footprints[id]);
  }
}
function insideAny(list, x, z) {
  for (const f of list) {
    if (x < f.x0 || x > f.x1 || z < f.z0 || z > f.z1 || !pointInRing(f.p, x, z)) continue;
    if (!(f.holes && f.holes.some((h) => pointInRing(h, x, z)))) return true;
  }
  return false;
}
function blocked(x, z) {
  const list = grid.get(gridKey(Math.floor(x / CELL), Math.floor(z / CELL))) || [];
  return insideAny(list, x, z) || insideAny(waterPolys, x, z);
}
const waterPolys = [];

// ---------------------------------------------------------------- landmarks
const stone = new T.MeshStandardMaterial({ color: '#c9a97c', roughness: 0.9 });
const marble = new T.MeshStandardMaterial({ color: '#e6dfd0', roughness: 0.8 });
const domeMat = new T.MeshStandardMaterial({ color: '#d9cdb4', roughness: 0.7 });
function block(w, h, d, x, y, z, mat) { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat || stone); m.position.set(x, y, z); m.castShadow = m.receiveShadow = true; scene.add(m); return m; }
function dome(x, z, r, h, y) {
  const drum = new T.Mesh(new T.CylinderGeometry(r * 0.95, r, 2.0, 32), stone); drum.position.set(x, y + 1, z);
  const cap = new T.Mesh(new T.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); cap.position.set(x, y + 2, z); cap.scale.y = h / r;
  const finial = new T.Mesh(new T.CylinderGeometry(0.25, 0.4, 3, 8), domeMat); finial.position.set(x, y + 2 + h + 1.2, z);
  for (const m of [drum, cap, finial]) { m.castShadow = m.receiveShadow = true; scene.add(m); }
}
for (const [x, y, r, h, roofH] of D.domes) dome(x * S, -y * S, r, h, roofH);
const lm = Object.fromEntries(D.landmarks.map(([k, n, x, y]) => [k, [x * S, -y * S]]));
function indiaGate(x, z) {
  // a 42 m arch: two piers, the lintel and a cornice, along the Vista (east-west)
  for (const s of [-1, 1]) block(6.5, 33, 13, x + s * 10.5, 16.5, z);
  block(34, 8, 13, x, 37, z); block(36, 1.2, 15, x, 41.6, z);
  const top = new T.Mesh(new T.CylinderGeometry(1.4, 1.4, 4, 8), domeMat); top.position.set(x, 44, z); top.castShadow = true; scene.add(top);
}
if (lm.india_gate) indiaGate(lm.india_gate[0], lm.india_gate[1]);
if (lm.canopy) {
  const [x, z] = lm.canopy;
  for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4; block(0.9, 11, 0.9, x + Math.cos(a) * 6.5, 5.5, z + Math.sin(a) * 6.5, marble); }
  const roof = new T.Mesh(new T.CylinderGeometry(8.2, 7.6, 1.4, 24), marble); roof.position.set(x, 11.7, z); roof.castShadow = true; scene.add(roof);
  const base = new T.Mesh(new T.CylinderGeometry(7, 7, 0.6, 24), stone); base.position.set(x, 0.3, z); base.receiveShadow = true; scene.add(base);
}

// ---------------------------------------------------------------- bike and rider
const bike = new T.Group();
const black = new T.MeshStandardMaterial({ color: '#1d1d20', roughness: 0.6 });
const paint = new T.MeshStandardMaterial({ color: '#b5342a', roughness: 0.4, metalness: 0.3 });
const chrome = new T.MeshStandardMaterial({ color: '#cfd3d6', roughness: 0.3, metalness: 0.8 });
const shirt = new T.MeshStandardMaterial({ color: '#f1ede4', roughness: 0.9 });
const skin = new T.MeshStandardMaterial({ color: '#b07a52', roughness: 0.8 });
const denim = new T.MeshStandardMaterial({ color: '#2f4460', roughness: 0.9 });
const dark = new T.MeshStandardMaterial({ color: '#2a2622', roughness: 0.9 });
function tube(a, b, r, mat) {
  const d = new T.Vector3().subVectors(b, a), m = new T.Mesh(new T.CylinderGeometry(r, r, d.length(), 8), mat);
  m.position.copy(a).addScaledVector(d, 0.5); m.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), d.clone().normalize()); m.castShadow = true; bike.add(m); return m;
}
const V = (x, y, z) => new T.Vector3(x, y, z);
const wheels = [];
for (const x of [-0.55, 0.55]) {     // x along the bike (forward is +x in the bike's own frame)
  const w = new T.Group();
  const tyre = new T.Mesh(new T.TorusGeometry(0.34, 0.035, 8, 28), black); tyre.rotation.y = Math.PI / 2; tyre.castShadow = true; w.add(tyre);
  for (let k = 0; k < 6; k++) { const sp = new T.Mesh(new T.BoxGeometry(0.012, 0.64, 0.012), chrome); sp.rotation.x = k * Math.PI / 6; w.add(sp); }
  w.position.set(x, 0.34, 0); bike.add(w); wheels.push(w);
}
tube(V(-0.55, 0.34, 0), V(-0.1, 0.34, 0), 0.02, black); tube(V(-0.1, 0.34, 0), V(-0.18, 0.95, 0), 0.025, paint);
tube(V(-0.18, 0.95, 0), V(0.38, 0.98, 0), 0.03, paint); tube(V(0.38, 0.98, 0), V(0.3, 0.4, 0), 0.03, paint);
tube(V(0.3, 0.4, 0), V(0.55, 0.34, 0), 0.025, paint); tube(V(0.38, 0.98, 0), V(0.42, 1.12, 0), 0.025, chrome);
tube(V(0.42, 1.12, -0.24), V(0.42, 1.12, 0.24), 0.02, chrome);
const seat = new T.Mesh(new T.BoxGeometry(0.26, 0.06, 0.14), black); seat.position.set(-0.2, 1.0, 0); seat.castShadow = true; bike.add(seat);
const crank = new T.Group(); crank.position.set(-0.1, 0.34, 0); bike.add(crank);
for (const s of [-1, 1]) { const arm = new T.Mesh(new T.BoxGeometry(0.03, 0.18, 0.03), chrome); arm.position.set(0, s * 0.09, s * 0.08); crank.add(arm); }
const torso = new T.Mesh(new T.CapsuleGeometry(0.17, 0.42, 4, 10), shirt); torso.position.set(0.02, 1.3, 0); torso.rotation.z = 1.15; torso.castShadow = true; bike.add(torso);
const head = new T.Mesh(new T.SphereGeometry(0.115, 14, 10), skin); head.position.set(0.3, 1.62, 0); head.castShadow = true; bike.add(head);
const helmet = new T.Mesh(new T.SphereGeometry(0.13, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2), paint); helmet.position.set(0.3, 1.64, 0); bike.add(helmet);
for (const s of [-1, 1]) {
  tube(V(0.22, 1.48, s * 0.16), V(0.42, 1.14, s * 0.2), 0.045, shirt);
  tube(V(-0.12, 0.98, s * 0.1), V(0.0, 0.6, s * 0.1), 0.07, denim); tube(V(0.0, 0.6, s * 0.1), V(-0.08, 0.4, s * 0.16), 0.06, denim);
  const shoe = new T.Mesh(new T.BoxGeometry(0.2, 0.06, 0.08), dark); shoe.position.set(-0.02, 0.4, s * 0.17); bike.add(shoe);
}

scene.add(bike);

// ---------------------------------------------------------------- state and controls
const state = { mode: 'fly', pos: new T.Vector3(2500, 320, 950), yaw: 2.62, pitch: -0.17, v: 0, heading: 0.3, lean: 0, cam: 0, orbit: 0, zoom: 1 };
const keys = new Set();
const codeOf = (e) => e.code || (e.key && e.key.length === 1 ? 'Key' + e.key.toUpperCase() : e.key);
window.addEventListener('keydown', (e) => { if (e.repeat) return; keys.add(codeOf(e)); if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault(); if (codeOf(e) === 'KeyF') land(); if (codeOf(e) === 'KeyR') takeOff(); if (codeOf(e) === 'KeyC') state.cam = (state.cam + 1) % 3; if (codeOf(e) === 'KeyM') toggleMap(); });
window.addEventListener('keyup', (e) => keys.delete(codeOf(e)));
window.addEventListener('blur', () => keys.clear());
let dragging = false, lastX = 0, lastY = 0, locked = false;
const canvas = renderer.domElement;
canvas.addEventListener('mousedown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
window.addEventListener('mouseup', () => { dragging = false; });
window.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement === canvas) { look(e.movementX, e.movementY); return; }
  if (dragging) look(e.clientX - lastX, e.clientY - lastY), lastX = e.clientX, lastY = e.clientY;
});
function look(dx, dy) {
  if (state.mode === 'fly') { state.yaw -= dx * 0.0022; state.pitch = Math.max(-1.5, Math.min(1.2, state.pitch - dy * 0.0022)); }
  else { state.orbit -= dx * 0.005; state.pitch = Math.max(-1.2, Math.min(0.6, state.pitch - dy * 0.004)); }
}
canvas.addEventListener('wheel', (e) => { state.zoom = Math.max(0.5, Math.min(4, state.zoom * (1 + e.deltaY * 0.001))); }, { passive: true });
canvas.addEventListener('click', () => { if (!locked && state.mode === 'fly') canvas.requestPointerLock?.(); });
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
// touch: drag to look, buttons to ride
let touch = null;
canvas.addEventListener('touchstart', (e) => { touch = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
canvas.addEventListener('touchmove', (e) => { if (!touch) return; look(e.touches[0].clientX - touch[0], e.touches[0].clientY - touch[1]); touch = [e.touches[0].clientX, e.touches[0].clientY]; }, { passive: true });
canvas.addEventListener('touchend', () => { touch = null; });
for (const [id, code] of [['btnW', 'KeyW'], ['btnS', 'KeyS'], ['btnA', 'KeyA'], ['btnD', 'KeyD']]) {
  $(id).addEventListener('touchstart', (e) => { e.preventDefault(); keys.add(code); }, { passive: false });
  $(id).addEventListener('touchend', () => keys.delete(code));
}
$('land').addEventListener('click', land); $('takeoff').addEventListener('click', takeOff);
$('cam').addEventListener('click', () => { state.cam = (state.cam + 1) % 3; }); $('mapbtn').addEventListener('click', toggleMap);

function land() {
  if (state.mode !== 'fly') return;
  const x = state.pos.x, z = state.pos.z;
  if (blocked(x, z)) { flash('Cannot land on a building or water - fly over a road, park or open ground.'); return; }
  state.heading = state.yaw; state.v = 0; state.pos.set(x, 0, z); state.mode = 'ride'; state.pitch = -0.3; state.orbit = 0;
  document.exitPointerLock?.(); updateHud();
  flash('Landed. W to pedal, A and D to steer, Shift to sprint, R to take off.');
}
function takeOff() {
  if (state.mode !== 'ride') return;
  state.mode = 'fly'; state.yaw = state.heading; state.pitch = -0.5; state.pos.y = 60; state.v = 0; updateHud();
  flash('Flying. Click the view to steer with the mouse (Esc to release), W A S D to move, Space and Shift for height, F to land.');
}
let flashTimer = 0;
function flash(msg) { $('flash').textContent = msg; $('flash').classList.add('show'); flashTimer = 5; }

// ---------------------------------------------------------------- build the city in chunks (keeps the page responsive)
const jobs = [];
let mapParks = [], mapWater = [], mapRoads = [];
for (let i = 0; i < D.nb; i++) jobs.push(i);
let done = 0, built = false;
const roads = [], bigRoads = [];
function buildStep() {
  const t0 = performance.now();
  while (jobs.length && performance.now() - t0 < 24) {
    const i = jobs.shift();
    try { building(i); } catch (e) { console.error('building ' + i + ' failed: ' + e.message + ' rings=' + JSON.stringify((ringsOf.get(i) || []).map((r) => [r, bhole[r], bend[r + 1] - bend[r]]))); throw e; }
    const outer = (ringsOf.get(i) || []).find((r) => bhole[r] === 0);
    if (outer !== undefined) { const p = ringPoints(bxy, bend, outer); if (p.length >= 3) indexBuilding(i, p); }
    done++;
  }
  $('progress').style.width = (done / D.nb * 88) + '%';
  if (jobs.length) { requestAnimationFrame(buildStep); return; }
  finishCity();
}
function finishCity() {
  for (const [key, t] of tiles) scene.add(tileMesh(t.pos, t.nrm, t.col, t.uv, t.wall, t.roof));
  tiles.clear();
  const asphalt = [0.2, 0.2, 0.22], minor = [0.26, 0.26, 0.28], path = [0.52, 0.47, 0.4];
  for (let r = 0; r < rend.length - 1; r++) {
    const p = ringPoints(rxy, rend, r), w = rw[r] / 10, cls = rcls[r];
    if (p.length < 2) continue;
    const way = { pts: p, w, c: w < 3 ? path : (w >= 10 ? asphalt : minor) };
    roads.push(way);
    if (w >= 12 && cls <= 3) bigRoads.push({ pts: p, w: 0.35, c: [0.85, 0.76, 0.45] });
  }
  const roadMesh = new T.Mesh(ribbon(roads, 0.03), roadMat); roadMesh.receiveShadow = true; scene.add(roadMesh);
  const lineMesh = new T.Mesh(ribbon(bigRoads, 0.05), roadMat); scene.add(lineMesh);
  const parks = []; for (let r = 0; r < pend.length - 1; r++) parks.push(ringPoints(pxy, pend, r));
  mapParks = parks; mapRoads = bigRoads;
  const parkMesh = new T.Mesh(fillGeometry(parks, 0.08, '#6f8f49', 0.12), flatMat); parkMesh.receiveShadow = true; scene.add(parkMesh);
  const water = []; mapWater = water; for (let r = 0; r < wend.length - 1; r++) { const p = ringPoints(wxy, wend, r); water.push(p); if (p.length >= 3) waterPolys.push({ p, x0: Math.min(...p.map((q) => q[0])), x1: Math.max(...p.map((q) => q[0])), z0: Math.min(...p.map((q) => q[1])), z1: Math.max(...p.map((q) => q[1])) }); }
  const waterMesh = new T.Mesh(fillGeometry(water, -0.4, '#4b7290', 0), waterMat); scene.add(waterMesh);
  // trees: two instanced meshes (trunks, canopies) sharing the same placements
  const pick = []; for (let k = 0; k < tsize.length; k++) if (k % 2 === 0) pick.push(k);   // every other tree: 35k is plenty at riding speed
  const n = pick.length, trunkGeo = new T.CylinderGeometry(0.18, 0.28, 2.6, 6), crownGeo = new T.IcosahedronGeometry(2.0, 1);
  const trunks = new T.InstancedMesh(trunkGeo, new T.MeshStandardMaterial({ color: '#5a4632', roughness: 1 }), n);
  const crowns = new T.InstancedMesh(crownGeo, new T.MeshStandardMaterial({ color: '#ffffff', roughness: 0.95 }), n);
  const m = new T.Matrix4(), q = new T.Quaternion(), sc = new T.Vector3(), c = new T.Color();
  for (let j = 0; j < n; j++) {
    const k = pick[j], s = 0.8 + tsize[k] / 100 * 1.6, x = txy[2 * k] * S, z = -txy[2 * k + 1] * S;
    q.setFromAxisAngle(new T.Vector3(0, 1, 0), (k * 0.618) % 6.283);
    m.compose(new T.Vector3(x, 1.3 * s, z), q, sc.set(s, s, s)); trunks.setMatrixAt(j, m);
    m.compose(new T.Vector3(x, 2.6 * s + 1.4 * s, z), q, sc.set(s * 1.15, s, s * 1.15)); crowns.setMatrixAt(j, m);
    c.setHSL(0.24 + 0.06 * ((k * 0.37) % 1), 0.42, 0.3 + 0.12 * ((k * 0.61) % 1)); crowns.setColorAt(j, c);
  }
  trunks.castShadow = crowns.castShadow = true; crowns.receiveShadow = true;
  scene.add(trunks, crowns);
  drawMinimapBase();
  $('progress').style.width = '100%';
  setTimeout(() => { $('loading').classList.add('hide'); built = true; }, 250);
  if (location.hash === '#ride') {                 // a fixed ride for screenshots and tests
    setTimeout(() => { state.pos.set(1500, 0, 60); state.yaw = 3.14; land(); keys.add('KeyW'); setTimeout(() => keys.delete('KeyW'), 4000); }, 600);
  }
}

// ---------------------------------------------------------------- minimap
const mapCanvas = $('minimap'), mapCtx = mapCanvas.getContext('2d'), mapBase = document.createElement('canvas');
const MAP_EXTENT = 6200;
function drawMinimapBase() {
  mapBase.width = mapBase.height = 512;
  const g = mapBase.getContext('2d'), k = 512 / (2 * MAP_EXTENT);
  const px = (x) => 256 + x * k, pz = (z) => 256 + z * k;
  g.fillStyle = '#cdc3ad'; g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#7f9c58'; for (const p of mapParks) { g.beginPath(); p.forEach((q, i) => i ? g.lineTo(px(q[0]), pz(q[1])) : g.moveTo(px(q[0]), pz(q[1]))); g.closePath(); g.fill(); }
  g.fillStyle = '#5b809c'; for (const w of mapWater) { g.beginPath(); w.forEach((q, i) => i ? g.lineTo(px(q[0]), pz(q[1])) : g.moveTo(px(q[0]), pz(q[1]))); g.closePath(); g.fill(); }
  g.strokeStyle = '#f4f1ea'; g.lineWidth = 1.2; for (const way of mapRoads) { g.beginPath(); way.pts.forEach((q, i) => i ? g.lineTo(px(q[0]), pz(q[1])) : g.moveTo(px(q[0]), pz(q[1]))); g.stroke(); }
}
function toggleMap() { mapCanvas.classList.toggle('hide'); }
function drawMinimap() {
  if (mapCanvas.classList.contains('hide')) return;
  const w = mapCanvas.width, k = w / (2 * MAP_EXTENT);
  mapCtx.clearRect(0, 0, w, w);
  mapCtx.drawImage(mapBase, 0, 0, w, w);
  const x = state.pos.x, z = state.pos.z;
  const sx = w / 2 + x * k, sz = w / 2 + z * k, ang = state.mode === 'fly' ? -state.yaw : -state.heading;
  mapCtx.save(); mapCtx.translate(sx, sz); mapCtx.rotate(ang + Math.PI / 2);
  mapCtx.fillStyle = '#c8382e'; mapCtx.beginPath(); mapCtx.moveTo(0, -9); mapCtx.lineTo(6, 7); mapCtx.lineTo(0, 4); mapCtx.lineTo(-6, 7); mapCtx.closePath(); mapCtx.fill();
  mapCtx.restore();
  // a zoomed inset ring
  mapCtx.strokeStyle = 'rgba(255,255,255,0.35)'; mapCtx.lineWidth = 1; mapCtx.beginPath(); mapCtx.arc(sx, sz, 36, 0, Math.PI * 2); mapCtx.stroke();
}

// ---------------------------------------------------------------- districts
const districts = [['Central Vista', 300, 0, 1300], ['Connaught Place', 634, 2014, 800], ['Civil Lines', 900, 4600, 1600], ['Karol Bagh', -3900, 800, 1700],
  ['Old Delhi', 2600, 4100, 1600], ['Nizamuddin', 2600, -3300, 1500], ['Lutyens\' Bungalow Zone', -900, -1200, 1500], ['India Gate', 1700, -200, 800],
  ['Pragati Maidan', 2400, -750, 700], ['Yamuna Bank', 3900, -400, 900],
  ['Chanakyapuri', -3800, -1800, 1800], ['Inderpuri', -2900, -3200, 1400]];
function placeName(x, z) {
  let best = null, bd = 900;
  for (const [k, n, lx, ly] of D.landmarks) { const d = Math.hypot(lx * S - x, -ly * S - z); if (d < bd) { bd = d; best = n; } }
  if (best) return best;
  for (const [n, cx, cy, r] of districts) { if (Math.hypot(cx - x, -cy - z) < r) return n; }
  return 'Central Delhi';
}
function updateHud() {
  $('mode').textContent = state.mode === 'fly' ? 'Flying' : 'Riding';
  $('land').classList.toggle('hide', state.mode !== 'fly'); $('takeoff').classList.toggle('hide', state.mode !== 'ride');
}

// ---------------------------------------------------------------- loop
const clock = new T.Clock();
const fwd = new T.Vector3(), right = new T.Vector3(), camTarget = new T.Vector3(), desired = new T.Vector3();
let labelT = 0;
function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());
  if (flashTimer > 0) { flashTimer -= dt; if (flashTimer <= 0) $('flash').classList.remove('show'); }
  if (built) {
    const W = keys.has('KeyW') || keys.has('ArrowUp'), Ss = keys.has('KeyS') || keys.has('ArrowDown'), A = keys.has('KeyA') || keys.has('ArrowLeft'), Dd = keys.has('KeyD') || keys.has('ArrowRight');
    if (state.mode === 'fly') {
      fwd.set(Math.cos(state.yaw) * Math.cos(state.pitch), Math.sin(state.pitch), -Math.sin(state.yaw) * Math.cos(state.pitch));
      right.set(-Math.sin(state.yaw), 0, -Math.cos(state.yaw));
      const speed = 90 * (keys.has('ControlLeft') ? 5 : 1) * state.zoom;
      if (W) state.pos.addScaledVector(fwd, speed * dt);
      if (Ss) state.pos.addScaledVector(fwd, -speed * dt);
      if (A) state.pos.addScaledVector(right, -speed * dt);
      if (Dd) state.pos.addScaledVector(right, speed * dt);
      if (keys.has('Space')) state.pos.y += speed * 0.6 * dt;
      if (keys.has('ShiftLeft') || keys.has('ShiftRight')) state.pos.y -= speed * 0.6 * dt;
      state.pos.y = Math.max(4, Math.min(3000, state.pos.y));
      camera.position.copy(state.pos);
      camera.lookAt(state.pos.x + fwd.x, state.pos.y + fwd.y, state.pos.z + fwd.z);
      $('speed').textContent = Math.round(speed) + ' m/s';
    } else {
      const sprint = keys.has('ShiftLeft') || keys.has('ShiftRight'), vmax = sprint ? 17 : 11;
      if (W) state.v += 4.5 * dt;
      if (Ss) state.v -= 9 * dt;
      state.v -= state.v * 0.1 * dt;
      if (!W && !Ss && Math.abs(state.v) < 0.3) state.v = 0;
      state.v = Math.max(-3, Math.min(vmax, state.v));
      const steer = (A ? 1 : 0) - (Dd ? 1 : 0), rate = 2.4 / (1 + Math.abs(state.v) / 7);
      state.heading += steer * rate * dt * Math.min(1, Math.abs(state.v) / 2.5) * (state.v < 0 ? -1 : 1);
      state.lean += ((steer * Math.min(1, Math.abs(state.v) / 8) * 0.32) - state.lean) * Math.min(1, dt * 6);
      const fx = Math.cos(state.heading), fz = -Math.sin(state.heading);
      const nx = state.pos.x + fx * state.v * dt, nz = state.pos.z + fz * state.v * dt;
      if (!blocked(nx, nz)) { state.pos.x = nx; state.pos.z = nz; }
      else if (!blocked(nx, state.pos.z)) { state.pos.x = nx; state.v *= 0.6; }
      else if (!blocked(state.pos.x, nz)) { state.pos.z = nz; state.v *= 0.6; }
      else state.v = 0;
      bike.position.set(state.pos.x, 0, state.pos.z);
      bike.rotation.order = 'YXZ';                               // heading 0 = east (+x), turning towards north (-z)
      bike.rotation.set(state.lean, state.heading, 0);
      for (const w of wheels) w.rotation.x += state.v * dt / 0.34;
      crank.rotation.x += state.v * dt / 0.34 * 0.5;
      // cameras: 0 chase, 1 close, 2 first person
      const back = state.cam === 1 ? 3.2 : 6.5, up = state.cam === 1 ? 1.6 : 2.6, yawc = state.heading + state.orbit;
      const cx = Math.cos(yawc), cz = -Math.sin(yawc);
      if (state.cam === 2) {
        desired.set(state.pos.x + fx * 0.35, 1.66, state.pos.z + fz * 0.35); camera.position.copy(desired);
        camera.lookAt(state.pos.x + fx * 10, 1.5 + state.pitch * 8, state.pos.z + fz * 10);
      } else {
        desired.set(state.pos.x - cx * back * state.zoom, up * state.zoom, state.pos.z - cz * back * state.zoom);
        camera.position.lerp(desired, Math.min(1, dt * 7));
        camTarget.set(state.pos.x + fx * 2, 1.2, state.pos.z + fz * 2); camera.lookAt(camTarget);
      }
      $('speed').textContent = Math.round(Math.abs(state.v) * 3.6) + ' km/h';
    }
    sun.position.copy(state.pos).addScaledVector(sunDir, 600); sun.target.position.copy(state.pos);
    sky.position.set(camera.position.x, 0, camera.position.z);
    labelT -= dt;
    if (labelT <= 0) { labelT = 0.5; $('place').textContent = placeName(state.pos.x, state.pos.z); drawMinimap(); }
    $('camlabel').textContent = ['chase camera', 'close camera', 'handlebar view'][state.cam];
  }
  renderer.render(scene, camera);
}
window.addEventListener('resize', () => { camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix(); renderer.setSize(window.innerWidth, window.innerHeight); });
updateHud();
requestAnimationFrame(buildStep);
animate();
