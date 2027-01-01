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

function ringPoints(xy, end, r, close = true) {               // world (x, z) of ring r, consecutive duplicates removed
  const out = [];
  for (let k = end[r]; k < end[r + 1]; k++) {
    const x = xy[2 * k] * S, z = -xy[2 * k + 1] * S, n = out.length;
    if (!n || Math.abs(x - out[n - 1][0]) > 0.01 || Math.abs(z - out[n - 1][1]) > 0.01) out.push([x, z]);
  }
  const n = out.length;
  if (close && n > 1 && Math.abs(out[0][0] - out[n - 1][0]) < 0.01 && Math.abs(out[0][1] - out[n - 1][1]) < 0.01) out.pop();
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
const canvas = document.createElement('canvas');
const gl = canvas.getContext('webgl2', {antialias:true, powerPreference:'high-performance'});
const renderer = gl && new T.WebGLRenderer({canvas, context:gl, antialias:true});
const softwareMode = !renderer;
let daylight=1,targetLight=1,quality=1;
const touchScreen = matchMedia('(pointer: coarse)').matches;
if (renderer) {
  renderer.setPixelRatio(Math.min(devicePixelRatio, touchScreen ? 1.5 : 2));
  renderer.setSize(innerWidth,innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = T.PCFSoftShadowMap;
  renderer.toneMapping = T.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = T.SRGBColorSpace;
}
$('view').appendChild(canvas);
const texture = (url, size=1) => {
  const t = new T.TextureLoader().load(url);
  t.wrapS = t.wrapT = T.RepeatWrapping;
  t.colorSpace = T.SRGBColorSpace;
  t.repeat.setScalar(1/size);
  t.anisotropy = Math.min(8,renderer?.capabilities.getMaxAnisotropy()||1);
  return t;
};

const scene = new T.Scene();
const HAZE = new T.Color('#eedfca');
scene.fog = new T.Fog(HAZE, 70, 840);
const camera = new T.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.27, 1550);

// sun as measured for the Blender scene (azimuth from north, clockwise; elevation), and a sky dome
const az = D.sun[0] * Math.PI / 180, el = D.sun[1] * Math.PI / 180;
const sunDir = new T.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
const sun = new T.DirectionalLight('#ffe0b6', 3.45);
sun.castShadow = true;
sun.shadow.mapSize.setScalar(touchScreen ? 1024 : 2048);
sun.shadow.camera.near = 50; sun.shadow.camera.far = 1200;
sun.shadow.camera.left = sun.shadow.camera.bottom = -60; sun.shadow.camera.right = sun.shadow.camera.top = 60;
sun.shadow.bias = -0.00008; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const ambient=new T.HemisphereLight('#dfedff','#ddc09c',1.32);
scene.add(ambient);
// The sky texture is a tone-mapped Poly Haven panorama. Rotate the brightest
// part towards the measured sun. Blend the horizon with distance haze.
const sky = new T.Mesh(new T.SphereGeometry(1450,48,28), new T.ShaderMaterial({
  side:T.BackSide,depthWrite:false, fog:false,
  uniforms:{ panorama:{value:texture('art/sky.webp')}, haze:{value:HAZE} },
  vertexShader:'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader:`varying vec2 v;uniform sampler2D panorama; uniform vec3 haze;
    void main(){
      vec3 sky=texture2D(panorama,vec2(v.x,0.5+(v.y-0.5)*1.42)).rgb;
      gl_FragColor=vec4(mix(haze,sky*1.42,smoothstep(0.49,0.63,v.y)),1.);
      #include <colorspace_fragment>
    }`
}));
sky.rotation.y = -az + .6;
scene.add(sky);

const architecture=mappedArchitecture(D.details);
const facadeMats=softwareMode?[]:[0,1,2].map(facadeMaterial);
const roofMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
const asphaltTex = texture('art/asphalt.webp',5.8);
const roadMat = new T.MeshStandardMaterial({map:asphaltTex,vertexColors:true,roughness:.84});
const stripeMat = new T.MeshStandardMaterial({vertexColors:true,roughness:.8});
const grassTex = texture('art/grass.webp',6);
const flatMat = new T.MeshStandardMaterial({map:grassTex,vertexColors:true,roughness:1});
const waterMat = new T.MeshStandardMaterial({ color: '#4b7290', roughness: 0.35, metalness: 0.1 });

const ground = new T.Mesh(new T.PlaneGeometry(40000,40000,128,128), new T.MeshStandardMaterial({color:0xe0d3c3,roughness:1,map:texture('art/paving.webp',4.8)}));
const groundUV=ground.geometry.getAttribute('uv');
for(let i=0;i<groundUV.count;i++)groundUV.setXY(i,groundUV.getX(i)*40000,groundUV.getY(i)*40000);
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.12; ground.receiveShadow = true;
scene.add(ground);

// ---------------------------------------------------------------- geometry builders
function tileMesh(pos, nrm, col, uv, wallIdx, roofIdx, glassIdx, brickIdx) {
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  const idx = wallIdx.concat(roofIdx,glassIdx,brickIdx);
  g.setIndex(idx);
  if (wallIdx.length) g.addGroup(0, wallIdx.length, 0);
  if (roofIdx.length) g.addGroup(wallIdx.length, roofIdx.length, 1);
  const offset=wallIdx.length+roofIdx.length;
  if(glassIdx.length)g.addGroup(offset,glassIdx.length,2);
  if(brickIdx.length)g.addGroup(offset+glassIdx.length,brickIdx.length,3);
  const m = new T.Mesh(g, [facadeMats[0],roofMat,facadeMats[1],facadeMats[2]]);
  m.castShadow = m.receiveShadow = true;
  return m;
}
function addUV(g,pos) {
  const uv = new Float32Array(pos.length/3*2);
  for (let i=0,j=0;i<pos.length;i+=3) {uv[j++]=pos[i];uv[j++]=pos[i+2];}
  g.setAttribute('uv',new T.BufferAttribute(uv,2));
  return g;
}
// The exporter stores CCW exteriors and CW holes. World Z reverses winding.
function regions(xy,end) {
  const regions=[];
  for(let r=0;r<end.length-1;r++){
    const p=ringPoints(xy,end,r);
    if(p.length<3) continue;
    if(signedArea(p)>0){regions.at(-1)?.holes.push(p);continue;}
    const xs=p.map(q=>q[0]), zs=p.map(q=>q[1]);
    regions.push({p,holes:[],x0:Math.min(...xs),x1:Math.max(...xs),z0:Math.min(...zs),z1:Math.max(...zs)});
  }
  return regions;
}
function fillGeometry(polys,y,colour,variation){
  const pos=[],nrm=[],col=[],idx=[];
  for (const {p,holes} of polys) {
    const vectors=r=>r.map(([x,z])=>new T.Vector2(x,z));
    const tris=T.ShapeUtils.triangulateShape(vectors(p),holes.map(vectors));
    const base=pos.length/3, c=new T.Color(colour);
    const f=1+variation*Math.sin(p[0][0]*.37+p[0][1]*.11);
    for(const [x,z] of p.concat(...holes)){
      pos.push(x,y,z); nrm.push(0,1,0); col.push(c.r*f,c.g*f,c.b*f);
    }
    for(const [a,b,d] of tris) idx.push(base+a,base+d,base+b);
  }
  const g=new T.BufferGeometry();
  g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('normal',new T.Float32BufferAttribute(nrm,3));
  g.setAttribute('color',new T.Float32BufferAttribute(col,3));
  g.setIndex(idx);
  return addUV(g,pos);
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
    for (let k = 0; k < n - 1; k++) { const a = base + 2 * k; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }   // left_k, left_k+1, right_k ...
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  return addUV(g,pos);
}

const tiles = new Map();                          // "tx,ty" -> {pos, nrm, col, uv, wall, roof}
function building(i) {
  const h = Math.max(2.5, bh[i] * 0.1), cr = bcol[3 * i] / 255, cg = bcol[3 * i + 1] / 255, cb = bcol[3 * i + 2] / 255;
  const key = btx[i] + ',' + bty[i];
  let t = tiles.get(key);
  if (!t) { t = { pos: [], nrm: [], col: [], uv: [], wall: [], roof: [], glass: [], brick: [] }; tiles.set(key, t); }
  const roof = [Math.min(1, cr * 0.72 + 0.26), Math.min(1, cg * 0.72 + 0.24), Math.min(1, cb * 0.72 + 0.22)];
  const rings = ringsOf.get(i) || [];
  const style=architecture?(architecture.flags[i]>>2)&3:0;
  const face=style===2?t.brick:style===1?t.glass:t.wall;
  const lowWindow=['fort_walls','roof','bridge','ruins','shed','wall','construction','garages','garage'].includes(architecture?.featureType(i));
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
      // End at an integer number of bays to avoid cutting a window at the corner.
      const u=(i%4)*.25, v=(i%3)*.25;
      const du=Math.max(1,Math.round(len/3.1))*.25,dv=Math.max(1,Math.round(h/3.25))*.25;
      const surface=lowWindow||len<1.8?t.roof:face;
      t.uv.push(u,v,u+du,v,u+du,v+dv,u,v+dv);
      // wind so the face agrees with the outward normal
      const gx = -dz * h, gz = dx * h;      // (b0 - a0) x (a1 - a0)
      if (gx * nx + gz * nz > 0) surface.push(base, base + 1, base + 2, base, base + 2, base + 3); else surface.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }
  if (outer) {
    const contour = outer.map((p) => new T.Vector2(p[0], p[1]));
    const holeContours = rings.filter((r) => bhole[r] === 1).map((r) => ringPoints(bxy, bend, r)).filter((q) => q.length >= 3).map((q) => q.map((v) => new T.Vector2(v[0], v[1])));
    architecture?.rooftop(i,t,h,outer,holeContours.map(r=>r.map(p=>[p.x,p.y])));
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
  footprints.push({ i, p, holes: (ringsOf.get(i) || []).filter((r) => bhole[r] === 1).map((r) => ringPoints(bxy, bend, r)), x0, z0, x1, z1 });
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
// Roads and rivers overlap on the flat ride plane. Allow only elevated
// road corridors to interrupt a water collision, using actual half-widths.
const bridgeGrid=new Map();
function indexBridge(pts,w){
  const r=w*.5;
  for(let i=1;i<pts.length;i++){
    const [x,z]=pts[i-1], [u,v]=pts[i];
    const seg={x,z,dx:u-x,dz:v-z,rr:r*r,dd:(u-x)**2+(v-z)**2};
    if(!seg.dd)continue;
    for(let a=Math.floor((Math.min(x,u)-r)/CELL);a<=Math.floor((Math.max(x,u)+r)/CELL);a++){
      for(let b=Math.floor((Math.min(z,v)-r)/CELL);b<=Math.floor((Math.max(z,v)+r)/CELL);b++){
        const k=gridKey(a,b);
        if(!bridgeGrid.has(k))bridgeGrid.set(k,[]);
        bridgeGrid.get(k).push(seg);
      }
    }
  }
}
function onBridge(x,z){
  const list=bridgeGrid.get(gridKey(Math.floor(x/CELL),Math.floor(z/CELL)));
  return !!list?.some(seg=>{
    const dx=x-seg.x,dz=z-seg.z;
    const t=T.MathUtils.clamp((dx*seg.dx+dz*seg.dz)/seg.dd,0,1);
    return (dx-t*seg.dx)**2+(dz-t*seg.dz)**2<=seg.rr;
  });
}
function blocked(x, z) {
  const list = grid.get(gridKey(Math.floor(x / CELL), Math.floor(z / CELL))) || [];
  const [gx,gz]=lm.india_gate;
  const dx=x-gx,dz=z-gz;
  const pier=Math.abs(dx*ax+dz*azm)<6.9 && Math.abs(dz*ax-dx*azm)>4.3 && Math.abs(dz*ax-dx*azm)<17;
  return pier || Math.abs(x)>6150 || Math.abs(z)>6150 || insideAny(list,x,z) || (insideAny(waterPolys,x,z)&&!onBridge(x,z));
}
const waterPolys = [];

// ---------------------------------------------------------------- landmarks
const stone = new T.MeshStandardMaterial({ color: '#c9a97c', roughness: 0.9 });

const domeMat = new T.MeshStandardMaterial({ color: '#d9cdb4', roughness: 0.7 });
function dome(x, z, r, h, y) {
  const drum = new T.Mesh(new T.CylinderGeometry(r * 0.95, r, 2.0, 32), stone); drum.position.set(x, y + 1, z);
  const cap = new T.Mesh(new T.SphereGeometry(r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); cap.position.set(x, y + 2, z); cap.scale.y = h / r;
  const finial = new T.Mesh(new T.CylinderGeometry(0.25, 0.4, 3, 8), domeMat); finial.position.set(x, y + 2 + h + 1.2, z);
  for (const m of [drum, cap, finial]) { m.castShadow = m.receiveShadow = true; scene.add(m); }
}
for (const [x, y, r, h, roofH] of D.domes) dome(x, -y, r, h, roofH);
const lm = Object.fromEntries(D.landmarks.map(([k, n, x, y]) => [k, [x, -y]]));
// ---------------------------------------------------------------- districts
const districts = [['Central Vista', 300, 0, 1300], ['Connaught Place', 634, 2014, 800], ['Civil Lines', 900, 4600, 1600], ['Karol Bagh', -3900, 800, 1700],
  ['Old Delhi', 2600, 4100, 1600], ['Nizamuddin', 2600, -3300, 1500], ['Lutyens\' Bungalow Zone', -900, -1200, 1500], ['India Gate', 1700, -200, 800],
  ['Pragati Maidan', 2400, -750, 700], ['Yamuna Bank', 3900, -400, 900],
  ['Chanakyapuri', -3800, -1800, 1800], ['Inderpuri', -2900, -3200, 1400]];
function placeName(x, z) {
  let best = null, bd = 900;
  for (const [k, n, lx, ly] of D.landmarks) { const d = Math.hypot(lx - x, -ly - z); if (d < bd) { bd = d; best = n; } }
  if (best) return best;
  for (const [n, cx, cy, r] of districts) { if (Math.hypot(cx - x, -cy - z) < r) return n; }
  return 'Central Delhi';
}

// Axis of Kartavya Path, in the local east/south coordinate system.
const theta = Math.atan2(155.2,2934.5), ax=Math.cos(theta), azm=Math.sin(theta);
const vista=(metresWest,offset=0)=>[lm.india_gate[0]-metresWest*ax-offset*azm,lm.india_gate[1]-metresWest*azm+offset*ax];
const roads=[], stripes=[], parks=regions(pxy,pend);
waterPolys.push(...regions(wxy,wend));
const bike=buildRider(), gate=buildGate();
scene.add(bike,gate);
const state={mode:'ride',pos:new T.Vector3(),heading:-theta,v:0,lean:0,cam:0,orbit:0,pitch:0,zoom:1,metres:0};
const illuminate=softwareMode?null:rideLighting();
const panel=$('dialog'),keys=new Set();
let updateStreets=()=>{},built=false,playing=false,trial=false,started=false,elapsed=0,checkpoint=0,turn=0;
let actionTime=0,clock=0,drag=null,flashTime=0;
const straight=[1050,887,724,561,398,235,72].map(d=>vista(d));
const innerLoop=innerCircleRoute();
let course=straight,circuit=false;
const lapLength=innerLoop.slice(1).reduce((sum,[x,z],i)=>sum+Math.hypot(x-innerLoop[i][0],z-innerLoop[i][1]),0);
function stageHeading(){
  const [a,b]=innerLoop[checkpoint],[x,z]=innerLoop[checkpoint+1];
  return Math.atan2(b-z,x-a);
}
const startDistance=1213;
const baseMap=document.createElement('canvas');
const extent=6200;
const buildings=[], groves=[];
function materialize(g,m,cast=false) {
  const mesh=new T.Mesh(g,m);
  mesh.receiveShadow=true; mesh.castShadow=cast;
  scene.add(mesh);
  return mesh;
}
function addForest(){
  // Bake the CC0 tree once in Blender. Crossed, cut-out planes share a single
  // material. Split by neighbourhood so the GPU can skip distant groves.
  const art=texture('art/jacaranda.webp');
  const leaves=new T.MeshBasicMaterial({map:art,side:T.DoubleSide,alphaTest:.38,toneMapped:false});
  const planes=new T.PlaneGeometry(1.30,1);
  planes.translate(0,.48,0);
  const groups=new Map(), matrix=new T.Object3D(), tint=new T.Color();
  function plant(x,z,h,i){
    const k=Math.floor(x/310)+':'+Math.floor(z/310);
    if(!groups.has(k)) groups.set(k,[]);
    groups.get(k).push([x,z,h,i]);
  }
  for(let k=0;k<tsize.length;k++){
    const x=txy[k*2]*S,z=-txy[k*2+1]*S;
    if(x>-380&&x<1750&&Math.abs(z-(73+(x-1622)*Math.tan(theta)))<9.5)continue;
    if (Math.hypot(x-1590,z-77.5)<1) continue;
    plant(x,z,tsize[k]*.166,k);
  }
  // A double avenue gives the near field dense planting at riding height.
  for(let i=0;i<128;i++)for(const side of [-1,1]){
    const along=27+15.3*i;
    if([178,459,1077,1696].some(v=>Math.abs(along-v)<24))continue;
    const [x,z]=vista(along,side*(15+Math.sin(i*2.3)*2));
    if(!blocked(x,z)) plant(x,z,11+Math.sin(i*22.8+side)*2.5,i+side);
  }
  for(const trees of groups.values()){
    const mesh=new T.InstancedMesh(planes,leaves,trees.length*2);
    let n=0;
    for(const [x,z,h,k] of trees){
      matrix.position.set(x,-.07,z);
      matrix.scale.setScalar(h);
      tint.setRGB(1.06+.3*Math.sin(k),1.07+.23*Math.cos(7*k),.91+.13*Math.sin(11*k));
      for(let j=0;j<2;j++){
        matrix.rotation.y=k*2.4+j*Math.PI/2;
        matrix.updateMatrix();
        mesh.setMatrixAt(n,matrix.matrix); mesh.setColorAt(n++,tint);
      }
    }
    mesh.castShadow=true;mesh.computeBoundingSphere();
    groves.push(mesh);scene.add(mesh);
  }
}
let done=0;
function buildStep(){
  const t=performance.now();
  while(done<D.nb && performance.now()-t<30){
    const i=done++;
    if(!softwareMode)building(i);
    for(const r of (ringsOf.get(i)||[])){
      if(!bhole[r]){
        const p=ringPoints(bxy,bend,r);
        if(p.length>=3)indexBuilding(i,p);
      }
    }
  }
  $('loading').textContent='Loading Central Delhi · '+Math.floor(done/D.nb*90)+'%';
  if(done<D.nb){ requestAnimationFrame(buildStep);return; }
  for (const t of tiles.values()) {
    const mesh=tileMesh(t.pos,t.nrm,t.col,t.uv,t.wall,t.roof,t.glass,t.brick);
    mesh.geometry.computeBoundingSphere(); buildings.push(mesh); scene.add(mesh);
  }
  tiles.clear();
  for (let r=0;r<rend.length-1;r++) {
    const pts=ringPoints(rxy,rend,r,false), w=rw[r]/10;
    if(pts.length<2)continue;
    if(architecture?.bridges.has(r))indexBridge(pts,w);
    roads.push({pts,w,c:w<3?[2.2,1.95,1.4]:[.92,.94,1]});
    if(w>=12 && rcls[r]<=3) stripes.push({pts,w:.13,c:[.87,.76,.52]});
  }
  if (!softwareMode) {
    // Group by 500 m tiles for frustum culling. A whole long way stays intact.
    const bins=new Map();
    for(const r of roads){
      const [x,z]=r.pts[0],k=Math.floor(x/500)+':'+Math.floor(z/500);
      if(!bins.has(k))bins.set(k,[]);
      bins.get(k).push(r);
    }
    for(const ways of bins.values())materialize(ribbon(ways,.03),roadMat);
    materialize(ribbon(stripes,.037),stripeMat);
    const lane=Array.from({length:101},(_,i)=>vista(166.8+i*18.2));
    materialize(ribbon([{pts:lane,w:12,c:[.8,.81,.86]}],.045),roadMat);
    const marks=[];
    for(let d=168;d<1970;d+=9)marks.push({pts:[vista(d),vista(d+3)],w:.115,c:[.86,.83,.70]});
    materialize(ribbon(marks,.055),stripeMat);
    materialize(fillGeometry(parks,-.022,0xa3ffba,.1),flatMat);
    materialize(fillGeometry(waterPolys,.002,0xffffff,0),waterMat);
    architecture?.install();
    addForest();
    updateStreets=createStreets({T, scene, renderer, lm, vista, blocked, roads, light:()=>daylight, parks, footprints, bh, pointInRing});
  }
  buildMap();
  built=true;
  $('free').disabled=$('trial').disabled=false;
  $('loading').hidden=true;
  if(location.hash==='#ride')start(false);
}

// Both graphics modes share the same cached orthographic navigation map.
function buildMap(){
  const size=baseMap.width=baseMap.height=3072;
  const g=baseMap.getContext('2d'), scale=size/(extent*2);
  g.fillStyle='#233639'; g.fillRect(0,0,size,size);
  g.translate(size/2,size/2); g.scale(scale,scale);
  const path=pts=>{for(const [x,z] of pts)g.lineTo(x,z);};
  for(const [items,c] of [[parks,'#386650'],[waterPolys,'#297b98'],[footprints,'#33484b']]){
    g.fillStyle=c;
    for(const {p,holes} of items){
      g.beginPath(); path(p);g.closePath();
      for(const ring of holes){g.moveTo(...ring[0]);path(ring);g.closePath();}
      g.fill('evenodd');
    }
  }
  g.lineCap='round';g.lineJoin='round';
  for(const way of roads){
    g.strokeStyle=way.w>=9?'#aec1b7':'#687f7a';
    g.lineWidth=Math.max(3,way.w*.85);
    g.beginPath();path(way.pts);g.stroke();
  }
  g.strokeStyle='#f9c480';g.lineWidth=14;g.beginPath();path([vista(1990),vista(-150)]);g.stroke();
}
function drawMap(target,radius,whole=false){
  const g=target.getContext('2d'),w=target.width,h=target.height,scale=Math.min(w,h)/(2*radius);
  const x=whole?0:state.pos.x,z=whole?0:state.pos.z;
  g.fillStyle='#17292c';g.fillRect(0,0,w,h);
  g.save();g.translate(w/2,h/2);g.scale(scale,scale);g.translate(-x,-z);
  g.drawImage(baseMap,-extent,-extent,extent*2,extent*2);
  if(trial) {
    if(circuit){
      g.beginPath();for(const pt of innerLoop)g.lineTo(...pt);g.strokeStyle='#ffb66e';g.lineWidth=3/scale;g.stroke();
    }
    const next=course[checkpoint];
    if(next){
      g.lineWidth=5/scale; g.strokeStyle='#ffc176';
      g.beginPath();g.moveTo(state.pos.x,state.pos.z);g.lineTo(...next);g.stroke();
      g.beginPath();g.arc(...next,9/scale,0,Math.PI*2);g.fillStyle='#ff7532';g.fill();
    }
  }
  g.restore();
  const f=whole?Math.floor(w/42):21;
  g.font='bold '+f+'px system-ui';g.lineWidth=4;g.strokeStyle='#112423';g.fillStyle='#fff';g.textAlign='center';
  for(const [key,n,lx,ly] of D.landmarks){
    if(key==='canopy')continue;
    const tx=w/2+(lx-x)*scale,ty=h/2+(-ly-z)*scale;
    if (!whole&&Math.hypot(tx-w/2,ty-h/2)>w*.42)continue;
    g.fillStyle='#ffad60';g.beginPath();g.arc(tx,ty,whole?6:5,0,Math.PI*2);g.fill();
    const label=key==='birla_mandir'?'Birla Mandir':n;
    const offset=key==='jama_masjid'||key==='birla_mandir'||key==='rashtrapati_bhavan'?1.55:-.8;
    g.strokeText(label,tx,ty+offset*f);g.fillStyle='white';g.fillText(label,tx,ty+offset*f);
  }
  g.save();g.translate(w/2+(state.pos.x-x)*scale,h/2+(state.pos.z-z)*scale);
  g.rotate(-state.heading+Math.PI/2);
  const r=whole?20:18;
  g.beginPath();g.moveTo(0,-r);g.lineTo(r*.67,r*.74);g.lineTo(0,r*.42);g.lineTo(-r*.67,r*.74);g.closePath();
  g.strokeStyle='#ffffff';g.lineWidth=4;g.stroke();g.fillStyle='#f77827';g.fill();g.restore();
  if(!whole){g.fillStyle='#fff';g.strokeText('N',w/2,32);g.fillText('N',w/2,32);}
}
const readTime=t=>{const cs=Math.round(t*100);return Math.floor(cs/6000)+':'+((cs%6000)/100).toFixed(2).padStart(5,'0')};
function flash(text,sec=2.6){
  $('flash').textContent=text;$('flash').hidden=false;flashTime=sec;
}
function clearInput(){
  keys.clear();drag=null;
  for(const b of document.querySelectorAll('#touch button'))b.classList.remove('active');
}
function closePanel(){panel.close();clock=performance.now();clearInput();}
function dialog(title,body,options=[],css=''){
  clearInput();panel.className=css;
  $('content').innerHTML='<h2>'+title+'</h2>'+body;
  options.forEach(([text,cb],i)=>{
    const b=document.createElement('button');
    b.className='action '+(i===0?'primary':'');
    b.textContent=text;
    b.onclick=()=>{closePanel();cb();};
    $('content').appendChild(b);
  });
  if(!panel.open)panel.showModal();
  panel.scrollTop=0;
}
function help(){
  dialog('Controls',`<p>Explore Delhi or race along Kartavya Path and around Connaught Place. The timer starts on your first pedal stroke.</p>
  <div class="row"><span>Pedal and brake</span><b>W / S or ↑ / ↓</b></div>
  <div class="row"><span>Steer</span><b>A / D or ← / →</b></div>
  <div class="row"><span>Sprint</span><b>Shift or lightning</b></div>
  <div class="row"><span>Look around and zoom</span><b>Drag / scroll</b></div>
  <div class="row"><span>City map</span><b>M</b></div>
  <div class="row"><span>Switch camera</span><b>C</b></div>
  <div class="row"><span>Daylight or blue hour</span><b>L</b></div>
  <div class="row"><span>Save a 4K photo</span><b>K</b></div>
  ${softwareMode?'<p>Software graphics active. Free flight requires WebGL 2.</p>':`
  <div class="row"><span>Fly / land in free ride</span><b>R / F</b></div>
  <div class="row"><span>Fly up / down</span><b>Space / Shift</b></div>`}
  <div class="row"><span>Reset / pause</span><b>X / Escape</b></div>
  <p>On touchscreens, hold the steering and pedal buttons together. In Free Ride, open the map to pick a landmark or start on a street.</p>`,playing?[['Back to pause',pause]]:[]);
}
function credits(){
  dialog('Credits',`<p>Built in Blender and Three.js using the <a target="_blank" rel="noopener" href="https://gizmo-labs.com/guides/claude-code-blender-city/">Gizmo Labs city workflow</a>.</p>
  <p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL), extracted by Geofabrik. Heights and streets include approximations.</p>
  <p>Sky, Jacaranda, grass and asphalt by Poly Haven artists. Barlow Condensed by the Barlow Project Authors. Three.js by its contributors. Original AI-generated menu artwork.</p>
  <p><a href="https://github.com/yaduvanshikartik24-ship-it/central-delhi-blender/blob/main/CREDITS.md" target="_blank" rel="noopener">Full credits and asset sources</a></p>`);
}
function pause(){
  if(!playing)return;
  dialog('Paused','', [['Resume',()=>{}],[trial?'Restart trial':'Reset ride',()=>start(trial,circuit)],['Graphics',graphics],['Save 4K photo',photo],['Controls',help],['Main menu',menu]]);
}
function nearestStreet(x,z){
  let best=100**2, destination;
  for(const r of roads){
    const p=r.pts;
    for(let i=1;i<p.length;i++){
      const a=p[i-1],b=p[i];
      if(x<Math.min(a[0],b[0])-100||x>Math.max(a[0],b[0])+100||z<Math.min(a[1],b[1])-100||z>Math.max(a[1],b[1])+100)continue;
      const dx=b[0]-a[0],dz=b[1]-a[1];
      const t=T.MathUtils.clamp(((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz),0,1);
      const u=a[0]+t*dx,v=a[1]+t*dz,d2=(u-x)**2+(v-z)**2;
      if(d2<best&&!blocked(u,v)){best=d2;destination=[u,v,Math.atan2(-dz,dx)];}
    }
  }
  return destination;
}
function cityMap(){
  dialog('City map','<canvas id="map" width="1050" height="1050"></canvas><div id="destinations"></div>',[],'map');
  drawMap($('map'),extent,true);
  if(trial)return;
  const map=$('map');
  map.style.cursor='crosshair';
  map.title='Click to ride from the nearest mapped street';
  const hint=document.createElement('p');
  hint.id='mapHint';hint.textContent='Pick a landmark or tap a street to ride from there.';
  $('content').appendChild(hint);
  const at=e=>{
    const rect=map.getBoundingClientRect();
    return [((e.clientX-rect.left)/rect.width*2-1)*extent,((e.clientY-rect.top)/rect.height*2-1)*extent];
  };
  map.onpointermove=e=>{
    const [x,z]=at(e);
    const f=grid.get(gridKey(Math.floor(x/CELL),Math.floor(z/CELL)))?.find(f=>insideAny([f],x,z));
    const type=f&&architecture?.featureType(f.i);
    const source=f&&architecture?.flags[f.i]>>4;
    const how=['unknown','mapped height','from floors','type or size estimate','local estimate','city estimate'][source];
    hint.textContent=f&&architecture ? ((type==='yes'?'Building':type.replaceAll('_',' '))+' · '+(bh[f.i]/10).toFixed(1)+' m · '+how) : placeName(x,z)+' · Tap a street to start here';
  };
  map.onclick=e=>{
    const [x,z]=at(e);
    const target=nearestStreet(x,z);
    if(!target){hint.textContent='No open road within 100 m. Try a nearby street.';return;}
    closePanel();relocate(...target);
  };
  for(const [name,x,z,angle] of [['India Gate',...vista(99),-theta],['Connaught Place',596.5,-2232.5,1.63],['Central Park',675,-2294,-1.62],['Red Fort',2390,-4480,0],['Raisina Hill',-408,-36,Math.PI-theta]]){
    const b=document.createElement('button');b.textContent=name;
    b.onclick=()=>{closePanel();relocate(x,z,angle);};
    $('destinations').appendChild(b);
  }
}
function hud(){
  $('mode').textContent=state.mode==='fly'?'Flying':trial?(circuit?'Inner Circle':'Time trial'):'Free ride';
  $('fly').hidden=trial||softwareMode;
  $('fly').querySelector('use').setAttribute('href',state.mode==='fly'?'#bikeIcon':'#plane');
  $('cam').hidden=state.mode==='fly';
  $('race').hidden=!trial;
  $('tips').hidden=touchScreen||state.mode==='fly'||actionTime>9;
}
function flight(){
  if(!playing||trial||softwareMode)return;
  if(state.mode==='ride'){
    state.mode='fly';state.pos.y=84;state.pitch=-.46;
    flash('Drag to look around · W to fly · F to land');
  }else{
    if(blocked(state.pos.x,state.pos.z))return flash('Move above a road or an open space to land.');
    state.mode='ride';state.pos.y=0;state.pitch=0;
  }
  state.v=0;state.orbit=0;turn=0;hud();
}
function switchCamera(){
  if(state.mode==='fly')return;
  state.cam=(state.cam+1)%3; state.orbit=state.pitch=0;state.zoom=1;
  flash(['Chase view','Close view','Rider view'][state.cam],1.2);
}
function relocate(x,z,angle){
  // Find open ground if a map refresh puts the spawn inside a footprint.
  if(blocked(x,z)){
    let found=false;
    for(let r=3;r<120&&!found;r+=3)for(let a=0;a<6.28;a+=.25){
      const xx=x+r*Math.cos(a),zz=z+r*Math.sin(a);
      if(!blocked(xx,zz)){x=xx;z=zz;found=true;break;}
    }
    if(!found)return flash('No open ground nearby');
  }
  state.pos.set(x,0,z);
  Object.assign(state,{mode:'ride',heading:angle,v:0,orbit:0,pitch:0,lean:0,zoom:1});
  turn=0;clearInput();hud();
}
function resetPosition(){
  if(trial&&circuit)relocate(...innerLoop[checkpoint],stageHeading());
  else relocate(...vista(trial?startDistance-checkpoint*163+(checkpoint?16:0):99),-theta);
  if(trial&&started){elapsed+=3;flash('Back on course · +3 seconds');}
}
function placeGate(){
  gate.visible=trial&&checkpoint<course.length;
  if(!gate.visible)return;
  const [x,z]=course[checkpoint];
  gate.position.set(x,.02,z);gate.rotation.y=Math.PI/2+(circuit?stageHeading():-theta);
  gate.userData.animate(0,checkpoint===course.length-1);
}
function trialChooser(){
  dialog('Time trial', '<div class="courses" id="courses"></div><p>The timer starts when you pedal. Reset to the last gate for a three-second penalty.</p>');
  for(const [label,route,desc,turning] of [
    ['Kartavya Path',[vista(startDistance),...straight],'1.14 km · 7 gates · Sprint',false],
    ['Inner Circle',innerLoop,(lapLength/1000).toFixed(2)+' km · '+(innerLoop.length-1)+' gates · Circuit',true]
  ]){
    if(route.length<2)continue;
    const button=document.createElement('button'), preview=document.createElement('canvas');
    preview.width=320;preview.height=252;
    const g=preview.getContext('2d');
    const xs=route.map(p=>p[0]),zs=route.map(p=>p[1]);
    const cx=(Math.max(...xs)+Math.min(...xs))/2,cz=(Math.max(...zs)+Math.min(...zs))/2;
    const fit=Math.min(276/(Math.max(...xs)-Math.min(...xs)),205/(Math.max(...zs)-Math.min(...zs)));
    g.translate(160,126);g.scale(fit,fit);g.translate(-cx,-cz);
    g.drawImage(baseMap,-extent,-extent,extent*2,extent*2);
    g.beginPath();for(const p of route)g.lineTo(...p);
    g.lineWidth=6/fit;g.strokeStyle='#ff952f';g.stroke();
    for(const [x,z] of route){g.beginPath();g.arc(x,z,4.7/fit,0,Math.PI*2);g.fillStyle='#ffefd6';g.fill();}
    g.beginPath();g.arc(...route[0],8/fit,0,Math.PI*2);g.fillStyle='#14e8b0';g.fill();
    button.id=turning?'circuit':'sprint';
    button.appendChild(preview);
    const text=document.createElement('span');text.innerHTML='<b>'+label+'</b>'+desc;
    button.appendChild(text);
    button.onclick=()=>{closePanel();start(true,turning);};
    $('courses').appendChild(button);
  }
}
function start(timed,turning=false){
  if(!built)return;
  circuit=timed&&turning;course=circuit?innerLoop.slice(1):straight;
  trial=timed;playing=true;started=false;elapsed=checkpoint=actionTime=state.cam=state.metres=0;
  $('menu').hidden=true;$('hud').hidden=false;$('flash').hidden=true;document.body.classList.add('playing');
  resetPosition();placeGate();clock=performance.now();
  if(trial)flash(circuit?'Follow the marked gates around Inner Circle.':'Ride through all seven gates. Pedal to start.',3);
  else if(!touchScreen)flash('L for lighting · C for camera · K for a 4K photo',3);
  drawFrame(0);
}
function menu(){
  playing=false;clearInput();$('menu').hidden=false;$('hud').hidden=true;
  document.body.classList.remove('playing');$('free').focus({preventScroll:true});
}
function finish(){
  const storageKey=circuit?'ride-delhi.v1.circle':'ride-delhi.v1.vista';
  let best;
  try{
    best=Number(localStorage.getItem(storageKey))||Infinity;
    localStorage.setItem(storageKey,String(Math.min(elapsed,best)));
  }catch{}
  const record=best?(elapsed<best?'Personal best':'Best time '+readTime(best)):'Course complete';
  started=false;state.v=0;trial=false;hud();
  dialog('Finish',`<h3>${record}</h3><div class="display" style="font-size:4rem">${readTime(elapsed)}</div><p>${circuit?(lapLength/1000).toFixed(2)+' km around Inner Circle':'1.14 km along Kartavya Path'} · ${course.length} of ${course.length} gates</p>`,
    [['Race again',()=>start(true,circuit)],['Keep riding',()=>{}],['Main menu',menu]]);
}
function raceTick(){
  if(!trial)return;
  const [x,z]=course[checkpoint];
  const dx=state.pos.x-x,dz=state.pos.z-z;
  const vx=circuit?Math.cos(stageHeading()):ax, vz=circuit?-Math.sin(stageHeading()):azm;
  const forward=dx*vx+dz*vz,lateral=dz*vx-dx*vz;
  if(Math.abs(forward)<1.1 && Math.abs(lateral)<4.5){
    checkpoint++;placeGate();
    if(checkpoint===course.length){finish();return;}
    flash('Gate '+checkpoint+' cleared',1.1);
  } else if(forward>4 || (circuit&&Math.hypot(dx,dz)>130))resetPosition();
}
$('free').onclick=()=>start(false);$('trial').onclick=trialChooser;
$('help').onclick=help;$('credits').onclick=credits;
$('pause').onclick=pause;$('cam').onclick=switchCamera;$('fly').onclick=flight;
$('mapbtn').onclick=$('minimap').onclick=cityMap;
$('close').onclick=closePanel;
panel.oncancel=e=>{e.preventDefault();closePanel();};
panel.onclick=e=>{if(e.target===panel&&e.target.getBoundingClientRect().left>e.clientX)closePanel();};
$('full').hidden=!document.fullscreenEnabled;
$('full').onclick=async()=>{
 try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}
 catch{$('full').hidden=true;}
};
window.addEventListener('keydown',e=>{
  if(panel.open){if(e.code==='KeyM'&&panel.className==='map')closePanel();return;}
  if(!playing||e.metaKey||e.ctrlKey||e.altKey)return;
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.code))e.preventDefault();
  if(e.repeat)return;
  keys.add(e.code);
  if(e.code==='KeyF'&&state.mode==='fly'||e.code==='KeyR'&&state.mode==='ride')flight();
  if(e.code==='KeyM')cityMap();
  if(e.code==='KeyC')switchCamera();
  if(e.code==='KeyL')switchLight();
  if(e.code==='KeyK')photo();
  if(e.code==='KeyX')resetPosition();
  if(e.code==='Escape'||e.code==='KeyP'){e.preventDefault();pause();}
});
window.addEventListener('keyup',e=>keys.delete(e.code));
window.addEventListener('blur',clearInput);
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing&&!panel.open)pause();});
for(const code of ['A','W','S','D','Shift']){
  const btn=$('btn'+code),key=code==='Shift'?'ShiftLeft':'Key'+code;
  btn.onpointerdown=e=>{e.preventDefault();btn.setPointerCapture(e.pointerId);keys.add(key);btn.classList.add('active');};
  btn.onlostpointercapture=btn.onpointerup=btn.onpointercancel=()=>{keys.delete(key);btn.classList.remove('active');};
  btn.oncontextmenu=e=>e.preventDefault();
}
canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];};
canvas.onpointermove=e=>{
  if(!drag)return;
  const dx=e.clientX-drag[0],dy=e.clientY-drag[1];drag=[e.clientX,e.clientY];
  if(state.mode==='fly')state.heading-=dx*.004;
  else state.orbit-=dx*.006;
  state.pitch=T.MathUtils.clamp(state.pitch-dy*.003,state.mode==='fly'?-1.45:-.56,.8);
};
canvas.onpointerup=canvas.onpointercancel=()=>{drag=null;};
canvas.onwheel=e=>state.zoom=T.MathUtils.clamp(state.zoom*(1+e.deltaY*.001),.6,2.8);

function advance(dt){
  const pedal=keys.has('KeyW')||keys.has('ArrowUp');
  const brake=keys.has('KeyS')||keys.has('ArrowDown');
  const steer=Number(keys.has('KeyA')||keys.has('ArrowLeft'))-Number(keys.has('KeyD')||keys.has('ArrowRight'));
  const sprint=keys.has('ShiftLeft')||keys.has('ShiftRight');
  if(pedal||brake)started=true;
  if(started)actionTime+=dt;
  if(trial&&started)elapsed+=dt;
  if(state.mode==='fly'){
    const speed=(keys.has('ControlLeft')?240:68)*state.zoom;
    state.heading+=steer*dt*1.45;
    state.v=(Number(pedal)-Number(brake))*speed;
    const d=state.v*dt;
    state.pos.x=T.MathUtils.clamp(state.pos.x+d*Math.cos(state.heading)*Math.cos(state.pitch),-6100,6100);
    state.pos.z=T.MathUtils.clamp(state.pos.z-d*Math.sin(state.heading)*Math.cos(state.pitch),-6100,6100);
    state.pos.y=T.MathUtils.clamp(state.pos.y+d*Math.sin(state.pitch)+dt*46*(Number(keys.has('Space'))-Number(sprint)),5,1900);
    return;
  }
  const accel=pedal?(sprint?6.5:4.5):0;
  state.v+=dt*(accel-(brake?9:0)-state.v*(pedal?.115:.27));
  if(!pedal&&!brake && Math.abs(state.v)<.26)state.v=0;
  state.v=T.MathUtils.clamp(state.v,-3,sprint?17:Math.max(11,state.v-dt*4));
  turn=T.MathUtils.damp(turn,steer,15,dt);
  state.lean=T.MathUtils.damp(state.lean,turn*Math.min(1,Math.abs(state.v)/8)*.32,7,dt);
  state.heading+=dt*turn*2.3/(1+Math.abs(state.v)/6)*T.MathUtils.clamp(state.v/2.2,-1,1);
  const {x,z}=state.pos, nx=x+state.v*dt*Math.cos(state.heading),nz=z-state.v*dt*Math.sin(state.heading);
  if(!blocked(nx,nz))state.pos.set(nx,0,nz);
  else if(!blocked(nx,z)){state.pos.x=nx;state.v*=.63;}
  else if(!blocked(x,nz)){state.pos.z=nz;state.v*=.63;}
  else state.v=0;
  state.metres+=Math.hypot(state.pos.x-x,state.pos.z-z);
  if(!drag){
    state.orbit=T.MathUtils.damp(state.orbit,0,4,dt);
    state.pitch=T.MathUtils.damp(state.pitch,0,4,dt);
  }
  raceTick();
}
let mapClock=0;
const sight=new T.Vector3();
function drawFrame(dt){
  const {x,z}=state.pos, flying=state.mode==='fly';
  if(!softwareMode){
    illuminate(daylight);
    bike.visible=!flying&&state.cam!==2;
    bike.position.set(x,.055,z);
    bike.rotation.set(-state.lean,state.heading,0,'YXZ');
    bike.userData.ride(dt,state.v,turn);
    updateStreets(dt,state);
    if(trial)gate.userData.animate(dt,checkpoint===course.length-1);
    const yaw=state.heading+state.orbit,c=Math.cos(yaw),s=-Math.sin(yaw);
    if(flying){
      camera.position.copy(state.pos);
      sight.set(x+c,state.pos.y+Math.tan(state.pitch),z+s);
    }else if(state.cam===2){
      camera.position.set(x+.4*c,1.57,z+.4*s);
      sight.set(x+10*c,1.6+state.pitch*8,z+10*s);
    }else{
      const back=(state.cam===0?4.45:2.85)*state.zoom;
      const up=(state.cam===0?2.0:1.44)*Math.sqrt(state.zoom);
      camera.position.set(x-c*back,Math.max(.55,up),z-s*back);
      sight.set(x+c*3,1.39+state.pitch*6,z+s*3);
    }
    camera.lookAt(sight);
    if(!flying)camera.rotateZ(state.lean*(state.cam===2?.35:.13));
    const fov=58+Math.min(6,Math.abs(state.v)*.35);
    const far=flying?9500:1550;
    if(Math.abs(camera.fov-fov)>.1||camera.far!==far){
      camera.fov=fov;camera.near=flying?1:.27;camera.far=far;camera.updateProjectionMatrix();
    }
    scene.fog.near=flying?300:80;
    scene.fog.far=flying?5800:890;
    sky.scale.setScalar(flying?6:1);sky.position.copy(camera.position);
    sun.target.position.set(Math.round(x*10)/10,0,Math.round(z*10)/10);
    sun.position.copy(sun.target.position).addScaledVector(sunDir,600);
    for(const mesh of buildings){
      const b=mesh.geometry.boundingSphere;
      mesh.visible=b.center.distanceToSquared(state.pos)<(scene.fog.far+b.radius)**2;
    }
    for(const mesh of groves){
      const b=mesh.boundingSphere,dist=b.center.distanceToSquared(state.pos);
      mesh.visible=dist<((flying?2750:850)+b.radius)**2;
      mesh.castShadow=!flying&&dist<(130+b.radius)**2;
    }
    renderer.render(scene,camera);
  }else{
    drawSoftware(dt);
    if(daylight<1){
      const g=canvas.getContext('2d');
      g.save();g.resetTransform();g.globalCompositeOperation='multiply';
      g.globalAlpha=(1-daylight)*.59;g.fillStyle='#586ead';
      g.fillRect(0,0,canvas.width,canvas.height);g.restore();
    }
  }
  $('speed').textContent=Math.round(Math.abs(state.v)*(flying?1:3.6));
  $('unit').textContent=flying?'M/S':'KM/H';
  $('distance').textContent=flying?Math.round(state.pos.y)+' m altitude':(state.metres/1000).toFixed(2)+' km';
  $('pace').style.width=Math.min(100,100*Math.abs(state.v)/(flying?68:17))+'%';
  if(trial){
    $('time').textContent=readTime(elapsed);
    const [tx,tz]=course[checkpoint];
    const delta=Math.atan2(z-tz,tx-x)-state.heading;
    const yawError=Math.atan2(Math.sin(delta),Math.cos(delta));
    const hint=!circuit||Math.abs(yawError)<.12?'':yawError>0?'↰ ':'↱ ';
    $('gates').textContent=hint+(checkpoint===course.length-1?'Finish':'Gate '+(checkpoint+1)+' / '+course.length)+' · '+Math.round(Math.hypot(tx-x,tz-z))+' m';
  }
  if((mapClock-=dt)<=0||dt===0){
    $('place').textContent=(x<1350&&x>-370&&Math.abs(z-73-(x-1622)*Math.tan(theta))<50)?'Kartavya Path':placeName(x,z);
    drawMap($('minimap'),flying?1350:370);
    mapClock=.1;hud();
  }
  if((flashTime-=dt)<=0)$('flash').hidden=true;
}
function animate(now){
  requestAnimationFrame(animate);
  if(!playing||panel.open||document.hidden)return;
  const dt=Math.min(.25,Math.max(0,(now-clock)/1000));clock=now;
  daylight=T.MathUtils.damp(daylight,targetLight,4,dt);
  if(Math.abs(daylight-targetLight)<.003)daylight=targetLight;
  for(let t=dt;t>1e-6&&!panel.open;t-=1/90)advance(Math.min(1/90,t));
  drawFrame(dt);
}
function resize(){
  camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();
  const area=innerWidth*innerHeight;
  const limit=[1280*720, touchScreen?1966080:3686400,3840*2160][quality];
  const scale=Math.min(Math.sqrt(limit/area),[1,Math.min(touchScreen?1.5:2,devicePixelRatio||1),Math.max(devicePixelRatio||1,1.5)][quality]);
  if(renderer){
    renderer.setPixelRatio(scale);renderer.setSize(innerWidth,innerHeight);
    renderer.shadowMap.enabled=quality!==0;
  }else {canvas.width=Math.max(1,Math.round(innerWidth*scale));canvas.height=Math.max(1,Math.round(innerHeight*scale));}
  if(playing)drawFrame(0);
}
function lightIcon(){
  $('light').querySelector('use').setAttribute('href',targetLight?'#moonIcon':'#sunIcon');
  $('light').setAttribute('aria-label',targetLight?'Switch to blue hour':'Switch to daylight');
}
function switchLight(){
  targetLight=1-targetLight;lightIcon();
  flash(targetLight?'Daylight':'Blue hour',1.4);
}
function graphics(){
  const choices=(labels,idx,kind)=>labels.map((l,k)=>'<button id="'+kind+k+'" aria-pressed="'+(k===idx)+'">'+l+'</button>').join('');
  dialog('Graphics','<h3>Light</h3><div class="selections">'+choices(['Blue hour','Daylight'],targetLight,'sky')+'</div>'+
    '<h3>Resolution</h3><div class="selections">'+choices(['Eco','High','Ultra'],quality,'q')+'</div>'+
    '<p id="resolution"></p><button id="apply" class="primary action">'+(playing?'Resume ride':'Done')+'</button>');
  const change=()=>{
    for(let i=0;i<2;i++)$('sky'+i).setAttribute('aria-pressed',String(i===targetLight));
    for(let i=0;i<3;i++)$('q'+i).setAttribute('aria-pressed',String(i===quality));
    $('resolution').textContent=(softwareMode?'Software':'WebGL 2')+' · '+canvas.width+' × '+canvas.height+' px';
  };
  for(let i=0;i<3;i++)$('q'+i).onclick=()=>{quality=i;resize();change();};
  for(let i=0;i<2;i++)$('sky'+i).onclick=()=>{
    targetLight=daylight=i;lightIcon();change();if(playing)drawFrame(0);
  };
  $('apply').onclick=closePanel;change();
}
// Capture the live scene with the current camera. Re-render before reading
// the WebGL framebuffer and restore the previous display even on failure.
function photo(){
  if(!playing)return;
  const landscape=innerWidth>=innerHeight;
  const w=landscape?3840:2160,h=landscape?2160:3840;
  try{
    camera.aspect=w/h;camera.updateProjectionMatrix();
    if(renderer){renderer.setPixelRatio(1);renderer.setSize(w,h,false);}
    else {canvas.width=w;canvas.height=h;}
    drawFrame(0);
    const print=document.createElement('canvas');print.width=w;print.height=h;
    const ctx=print.getContext('2d');
    ctx.drawImage(canvas,0,0);
    ctx.font='500 26px sans-serif';ctx.fillStyle='rgba(10,20,27,.70)';
    ctx.fillRect(0,h-68,w,68);ctx.fillStyle='#fff8ee';
    ctx.fillText('RIDE DELHI   /   '+$('place').textContent,35,h-24);
    ctx.textAlign='right';ctx.fillText('Map data © OpenStreetMap contributors',w-35,h-24);
    print.toBlob(blob=>{
      if(!blob)return flash('Image could not be saved');
      const link=document.createElement('a'),url=URL.createObjectURL(blob);
      link.href=url;link.download='Ride-Delhi-'+Date.now()+'.png';link.click();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
      flash('4K photo ready',1.6);
    },'image/png');
  }catch{flash('Photo unavailable on this device');}
  finally{resize();clock=performance.now();}
}
$('light').onclick=switchLight;$('graphics').onclick=graphics;lightIcon();
window.addEventListener('resize',resize);
resize();
requestAnimationFrame(buildStep);
requestAnimationFrame(animate);
