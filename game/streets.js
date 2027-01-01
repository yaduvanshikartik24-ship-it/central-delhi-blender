// The Vista's local frame has the gate at the origin. +X points across the
// boulevard towards the south, +Z goes west along the central promenade.
// All ornament, paving, fabric and vehicle meshes are generated here.
function createStreets() {
  if (!lm.india_gate) return () => {};
  const [gx, gz] = lm.india_gate;
  const pi = Math.PI, signs = [-1, 1];
  const axis = new T.Group();
  axis.name = 'Kartavya Path';
  axis.position.set(gx, 0, gz);
  axis.rotation.y = -pi / 2 - Math.atan2(155.2, 2934.5);
  scene.add(axis);

  let seed = 8273;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  function texture(w, h, paint) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    paint(c.getContext('2d'));
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    return t;
  }
  // One stone atlas with bed joints, mottled stone and occasional dark seams.
  const stoneMap = texture(1024, 1024, ctx => {
    ctx.fillStyle = '#afa18c'; ctx.fillRect(0, 0, 1024, 1024);
    for (let j = 0; j < 16; j++) {
      for (let i = -1; i < 8; i++) {
        const x = 128 * i + 64 * (j % 2), y = 64 * j, n = Math.floor(random() * 24);
        ctx.fillStyle = 'rgb(' + (255 - n) + ',' + (251 - n) + ',' + (245 - n) + ')';
        ctx.fillRect(x + 1, y + 1, 127, 63);
        ctx.fillStyle = 'rgba(133,83,39,.1)';
        ctx.fillRect(x + 1, y + 61, 127, 3);
      }
    }
    for (let i = 0; i < 8500; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(139,89,32,.045)' : 'rgba(255,255,255,.2)';
      ctx.fillRect(random() * 1024, random() * 1024, random() * 60, 1 + random() ** 6 * 12);
    }
    const im = ctx.getImageData(0, 0, 1024, 1024);
    for (let i = 0; i < im.data.length; i += 4) {
      const n = random() * 21 - 11;
      for (let j = 0; j < 3; j++) im.data[i + j] += n;
    }
    ctx.putImageData(im, 0, 0);
  });
  stoneMap.wrapS = stoneMap.wrapT = T.RepeatWrapping;
  const masonry = new T.MeshStandardMaterial({vertexColors:true, map:stoneMap, roughness:.89});
  const paint = new T.MeshStandardMaterial({vertexColors:true, roughness:.73});
  const cube = new T.BoxGeometry(), ball = new T.SphereGeometry(1, 10, 6);
  // Merge ornaments by material. UVs are projected in metres so that stone
  // courses run continuously across the pilasters, attic and arch extrusions.
  class Batch {
    constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.idx = []; }
    add(g, color, x, y, z, sx=1, sy=1, sz=1, rx=0, ry=0, rz=0) {
      const at = this.p.length / 3;
      const p = g.attributes.position, n = g.attributes.normal;
      const col = new T.Color(color), rot = new T.Euler(rx, ry, rz);
      const pos = new T.Vector3(), norm = new T.Vector3();
      const scale = new T.Vector3(sx,sy,sz);
      const q = new T.Quaternion().setFromEuler(rot);
      for (let i = 0; i < p.count; i++) {
        pos.fromBufferAttribute(p, i).multiply(scale).applyQuaternion(q);
        norm.fromBufferAttribute(n, i).divide(scale).normalize().applyQuaternion(q);
        const X = pos.x+x, Y = pos.y+y, Z = pos.z+z;
        this.p.push(X,Y,Z);
        this.n.push(norm.x, norm.y, norm.z);
        const ao = norm.y < -.1 ? .7 : .91 + norm.y * .09;
        this.c.push(col.r * ao, col.g * ao, col.b * ao);
        this.uv.push((Math.abs(norm.x) > .6 ? Z : X)/8, (Math.abs(norm.y) > .6 ? Z : Y)/8);
      }
      if (g.index) for (const index of g.index.array) this.idx.push(at + index);
      else for (let i = 0; i < p.count; i++) this.idx.push(at + i);
    }
    box(c,x,y,z,w,h,d) { this.add(cube,c,x,y,z,w,h,d); }
    cyl(c,x,y,z,top,bottom,h,n=12,rx=0) { this.add(new T.CylinderGeometry(top,bottom,h,n), c,x,y,z,1,1,1,rx); }
    geo() {
      const g = new T.BufferGeometry();
      for (const [name, data, n] of [['position',this.p,3],['normal',this.n,3],['color',this.c,3],['uv',this.uv,2]]) {
        g.setAttribute(name,new T.Float32BufferAttribute(data,n));
      }
      g.setIndex(this.idx);
      return g;
    }
  }
  function place(geo, mat, points, name, cast=true) {
    const mesh = new T.InstancedMesh(geo,mat,points.length);
    mesh.name = name;
    const transform = new T.Object3D();
    points.forEach(([x,y,z,ry=0],i) => {
      transform.position.set(x,y,z); transform.rotation.y = ry;
      transform.updateMatrix(); mesh.setMatrixAt(i,transform.matrix);
    });
    mesh.castShadow = cast; mesh.receiveShadow = true;
    axis.add(mesh);
    return mesh;
  }

  // Open arches in both directions. The spandrels are solid extrusions, with
  // articulated radial blocks, recessed soffits and a stepped stone cornice.
  const gate = new Batch();
  const buff = 0xf6cd98, warm = 0xe5b889, lip = 0xffdeb4, red = 0xac654d, umber = 0x935c42;
  function arch(cx, width, depth, radius, spring, top, rotation) {
    const p = new T.Shape();
    p.moveTo(-width/2,0); p.lineTo(-radius,0); p.lineTo(-radius,spring);
    p.absarc(0,spring,radius,pi,0,true);
    p.lineTo(radius,0); p.lineTo(width/2,0);
    p.lineTo(width/2,top); p.lineTo(-width/2,top); p.closePath();
    const g = new T.ExtrudeGeometry(p, {depth,bevelEnabled:false,curveSegments:22});
    g.translate(0,0,-depth/2);
    gate.add(g,buff,cx,0,0,1,1,1,0,rotation);
  }
  const r = 5.05, spring = 19.65;
  // Central arch consists of a bridge starting at its spring line only.
  const bridge = new T.Shape();
  bridge.moveTo(-r,spring);
  bridge.absarc(0,spring,r,pi,0,true);
  bridge.lineTo(r,28.3); bridge.lineTo(-r,28.3); bridge.closePath();
  gate.add(new T.ExtrudeGeometry(bridge,{depth:14.4,bevelEnabled:false,curveSegments:25}), buff,0,0,-7.2);
  for (const side of signs) {
    arch(side*10,14.4,9.9,2.23,12.5,28.3,pi/2);
    for (const face of signs) {
      // Footing, plinth, pilaster and string courses.
      const x = side*10;
      for (const [start,end,width,depth,col] of [
        [0,.48,11.36,6.0,red],[.48,.84,11,5.88,umber],[.84,3.08,10.45,5.4,warm],
        [3.08,3.22,10.55,5.55,lip],[3.22,3.55,10.24,5.41,buff],[3.55,13.21,9.96,5.26,warm],
        [13.21,13.37,10,5.35,umber],[13.37,13.67,10.25,5.47,lip],
        [13.67,13.94,10.11,5.4,buff],[13.94,19.15,9.94,5.15,warm],
        [19.15,19.27,10.1,5.4,umber],[19.27,19.65,10.21,5.54,lip]
      ]) gate.box(col,x,(start+end)/2,face*(2.26+depth/2),width,end-start,depth);
      gate.box(buff,side*11.7,12.35,face*7.46,6.1,17.6,.56);
      for (const [y,h,d,col] of [[3.55,.29,.82,lip],[13.4,.2,.96,umber],[13.68,.38,1.14,lip],[19.36,.46,.85,buff],[21.17,.31,.8,lip]]) {
        gate.box(col,side*11.7,y,face*7.54,6.34,h,d);
      }
      for (const [radius,depth,zOff,c] of [[1.55,.22,7.27,umber],[1.43,.23,7.43,lip],[1.17,.21,7.6,warm]]) {
        gate.cyl(c,side*11.28,23.95,face*zOff,radius,radius,depth,36,pi/2);
      }
      gate.box(warm,side*6.15,22.64,face*7.34,.28,5.9,.29);
      // Long carved panels on the narrow sides.
      gate.box(warm,side*15.03,23.17,0,.21,4.28,12.12);
      gate.box(buff,side*15.18,23.17,0,.12,3.87,11.7);
    }
    for (let i=0; i<29; i++) {
      const a = pi*(i+.5)/29, center = r+.42;
      gate.add(cube,i===14?lip:i%2?buff:warm,center*Math.cos(a),spring+center*Math.sin(a),side*7.32,
        i===14?1.28:.8,.555,i===14?.6:.35,0,0,a);
    }
    gate.box(warm,0,26.04,side*7.32,12.6,.37,.32);
    gate.box(lip,0,26.33,side*7.31,12.9,.18,.4);
  }
  for (const z of [-6.25,-3.2,0,3.2,6.25]) {
    const g = new T.TorusGeometry(r,.14,6,42,pi);
    gate.add(g,warm,0,spring,z);
  }
  for (const [bottom,top,w,d,c] of [
    [26.9,27.2,30.36,14.94,warm],[27.2,27.55,30.6,15.26,lip],
    [27.55,28.4,30.44,15.1,umber],[28.4,28.65,31.15,16.2,warm],[28.65,29.1,32,16.9,buff],
    [29.1,29.38,32.45,17.32,lip],[29.38,31.78,29.6,14.2,warm],
    [31.78,32.06,29.85,14.46,lip],[32.06,33.67,28.6,13.2,buff],
    [33.67,33.91,28.95,13.5,lip],[33.91,39.02,23,11.4,buff],
    [39.02,39.33,23.2,11.6,lip],[39.33,40.13,12.4,10.55,warm]
  ]) gate.box(c,0,(bottom+top)/2,0,w,top-bottom,d);
  for (const face of signs) {
    for (let k=-13; k<=13; k++) gate.box(k%2?buff:warm,k*1.12,28.04,face*7.71,.65,.8,1.06);
    for (let k=-6; k<=6; k++) gate.box(buff,face*15.34,28.04,k*1.12,1.06,.8,.65);
    gate.box(umber,0,36.59,face*5.81,10.96,2.97,.28);
    gate.box(lip,0,36.76,face*6,10.95,2.93,.32);
    for (const s of signs) {
      gate.cyl(umber,s*6.6,36.76,face*5.84,1.18,1.18,.43,28,pi/2);
      gate.cyl(lip,s*6.6,36.84,face*6,1.11,1.11,.45,28,pi/2);
    }
  }
  gate.cyl(buff,0,40.38,0,3.8,3.96,.5,32);
  gate.cyl(warm,0,41.15,0,3.65,2.78,1.04,32);
  gate.cyl(lip,0,41.83,0,3.72,3.72,.34,32);
  place(gate.geo(),masonry,[[0,0,0]],'India Gate');
  const plaque = texture(1024,256,c => {
    c.font = 'bold 153px Georgia, serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#fff1da'; c.fillText('I N D I A',512,144);
    c.fillStyle = '#6d422e'; c.fillText('I N D I A',512,138);
  });
  place(new T.PlaneGeometry(10.4,2.6),new T.MeshStandardMaterial({map:plaque,alphaTest:.36}),
        [[0,36.76,6.2],[0,36.76,-6.2,pi]],'India inscription',false);
  if (lm.canopy) {
    const dome = new Batch();
    dome.cyl(red,0,.34,0,8,8.45,.7,12);
    dome.cyl(warm,0,.87,0,7.4,7.62,.45,12);
    for (let i=0;i<8;i++) {
      const a = pi*(i+.5)/4, x = 5.6*Math.cos(a), z = 5.6*Math.sin(a);
      dome.cyl(warm,x,5.8,z,.41,.54,9.6);
      for (const y of [1.55,10.25]) dome.cyl(red,x,y,z,.63,.67,.86);
    }
    dome.cyl(red,0,11,0,7.35,6.55,1.12,16);
    dome.cyl(warm,0,11.85,0,7.94,7.61,.58,24);
    dome.cyl(red,0,12.52,0,6.71,6.71,.78,24);
    dome.add(new T.SphereGeometry(1,32,12,0,2*pi,0,pi/2),buff,0,12.86,0,6.6,4.9,6.6);
    dome.cyl(red,0,18.5,0,.19,1.35,1.95,16);
    dome.cyl(umber,0,20.18,0,.035,.15,1.48,10);
    const pos = axis.worldToLocal(new T.Vector3(lm.canopy[0],0,lm.canopy[1]));
    place(dome.geo(),masonry,[[pos.x,0,pos.z]],'Canopy');
  }
  // The OSM pedestrian ways stop short of the arch itself. Dress this section
  // in red sandstone, keeping the central passage open for the cycle route.
  const paving = new Batch(), lamps = [], flags = [], pots = [], benches = [];
  const iron = 0x293135, brass = 0xbc924a;
  paving.box(0xd39a79,0,.018,0,45,.075,30);
  for (const s of signs) {
    const len = s === 1 ? 152 : 80;
    const z = s*(15+len/2);
    paving.box(0xdfb293,0,.014,z,10.8,.08,len);
    for (const edge of signs) {
      paving.box(0x8c4936,edge*4.93,.016,z,.53,.082,len);
      paving.box(lip,edge*4.54,.017,z,.16,.083,len);
      paving.box(0xb7704f,edge*5.6,.06,z,.4,.26,len);
      paving.box(0xf3c391,edge*5.6,.22,z,.44,.066,len);
      paving.box(0xd49970,edge*6.96,.005,z,2.32,.098,len);
      for (let x=5.8; x<15; x+=.81) pots.push([x*edge,.054,s*8.8]);
      for (let k=19;k<9+len;k+=18) {
        lamps.push([edge*5.65,0,s*k]);
        for (let i=1;i<4;i++) pots.push([edge*5.98,.054,s*(k+i*2)]);
        if ((k-19)%36===0 && k+12 < 15+len) {
          flags.push([edge*6.14,.054,s*(k+8)]);
          benches.push([edge*7.34,.054,s*(k+12),-edge*pi/2]);
        }
      }
    }
  }
  // Leave crossings open at the arterial roads. Local Z is distance from
  // the arch, westwards along the boulevard, including its gentle rotation.
  const sidewalk = new Batch();
  const walks = [[192,442],[475,1058],[1093,1679],[1720,1976]];
  for (const [start,end] of walks) for (const side of signs) {
    const z=(start+end)/2, length=end-start;
    sidewalk.box(0xdcab84,side*7.78,.053,z,3.02,.247,length);
    sidewalk.box(0xa9674c,side*9.4,.05,z,.22,.254,length);
    sidewalk.box(0xf9ce89,side*8.2,.181,z,.36,.016,length);
    const n=Math.round(length/1.5), tile=length/n;
    for(let i=0;i<n;i++) {
      sidewalk.box(i%2 ? 0x39383b:0xe4d6b8,side*6.13,.07,start+(i+.5)*tile,.28,.269,tile-.014);
    }
    for(let k=start+10;k<end-5;k+=68) {
      benches.push([side*8.92,.175,k,-side*pi/2]);
      for (const offset of signs) pots.push([side*8.92,.175,k+offset*1.45]);
    }
  }
  place(sidewalk.geo(),masonry,[[0,0,0]],'Kartavya Path sidewalks',false);
  for (const side of signs) for (let z=196;z<1976;z+=33) {
    if (!walks.some(([start,end]) => z>start && z<end)) continue;
    lamps.push([side*6.68,.17,z]);
  }
  place(paving.geo(),masonry,[[0,0,0]],'Promenade paving',false);

  const lamp = new Batch();
  lamp.cyl(iron,0,.35,0,.16,.225,.66);
  lamp.cyl(iron,0,2.43,0,.056,.113,3.6);
  for (const [y,r,h,c] of [[.16,.27,.24,iron],[.7,.17,.11,brass],[.87,.15,.22,iron],[3.8,.1,.07,brass],
                          [4,.13,.22,iron],[4.19,.22,.1,iron],[4.81,.33,.08,iron],[5.12,.055,.21,brass]]) {
    lamp.cyl(c,0,y,0,r,r,h);
  }
  lamp.cyl(0xfff2ca,0,4.51,0,.27,.18,.55,6);
  lamp.cyl(iron,0,4.95,0,.05,.33,.22,6);
  for (let i=0;i<6;i++) {
    const a = i*pi/3;
    lamp.cyl(iron,.22*Math.cos(a),4.5,.22*Math.sin(a),.018,.015,.55,5);
  }
  place(lamp.geo(),paint,lamps,'Promenade lanterns');
  const seat = new Batch();
  for (let i=0;i<4;i++) {
    seat.box(0xa46539,0,.43,i*.13-.19,1.93,.06,.12);
    seat.box(0xa46539,0,.56+i*.113,-.28,1.93,.096,.058);
  }
  for (const edge of signs) {
    seat.box(iron,.74*edge,.46,-.3,.061,.92,.06);
    seat.box(iron,.74*edge,.21,.19,.06,.42,.06);
    seat.box(iron,.74*edge,.39,0,.06,.07,.58);
  }
  place(seat.geo(),paint,benches,'Timber benches');
  const planter = new Batch();
  planter.cyl(0xa54f32,0,.19,0,.29,.185,.38);
  planter.cyl(0xc5693d,0,.38,0,.31,.31,.082);
  planter.add(new T.IcosahedronGeometry(1,0),0x477237,0,.48,0,.355,.267,.355);
  for (let i=0;i<9;i++) {
    const a=i*2.4, h=random();
    planter.add(new T.OctahedronGeometry(.084),i%3 ? 0xffb222 : 0xff5520,
      .28*Math.cos(a)*Math.sqrt(1-h*h),.58+.18*h,.28*Math.sin(a)*Math.sqrt(1-h*h));
  }
  place(planter.geo(),paint,pots,'Marigold pots');
  const mast = new Batch();
  mast.cyl(0xd4ba83,0,4.37,0,.04,.088,8.74);
  mast.cyl(iron,0,.24,0,.135,.23,.48);
  mast.add(ball,brass,0,8.77,0,.095,.11,.095);
  place(mast.geo(),paint,flags,'Flagstaffs');
  const tricolor = texture(768,512,c=>{
    c.fillStyle = '#ff8721'; c.fillRect(0,0,768,171);
    c.fillStyle = 'white'; c.fillRect(0,171,768,170);
    c.fillStyle = '#148526'; c.fillRect(0,341,768,171);
    c.translate(384,256);
    c.strokeStyle = c.fillStyle = '#000080';
    c.lineWidth = 7; c.beginPath(); c.arc(0,0,76,0,pi*2); c.stroke();
    c.beginPath(); c.arc(0,0,12,0,pi*2); c.fill();
    for(let i=0;i<24;i++) {
      c.rotate(pi/12); c.beginPath(); c.moveTo(8,0);
      c.lineTo(29,2.7); c.lineTo(76,0); c.lineTo(29,-2.7); c.fill();
    }
  });
  const fabric = new T.PlaneGeometry(3,2,20,6);
  fabric.translate(1.5,7.5,0);
  const cloth = new T.MeshStandardMaterial({map:tricolor,side:T.DoubleSide,roughness:.9});
  place(fabric,cloth,flags,'Tricolours');
  // Connaught Place. The place label lies near the south edge of the park.
  // Derive the centre of curvature from the mapped park, then put bays along
  // actual footprint edges. Gaps between OSM buildings and radial roads stay open.
  function connaughtPlace(){
    if(!lm.connaught_place)return;
    const [lx,lz]=lm.connaught_place;
    const park=parks.find(p=>p.x0<lx && p.x1>lx && Math.abs(p.z1-lz)<12 &&
      p.x1-p.x0>205 && p.x1-p.x0<260 && p.z1-p.z0>205 && p.z1-p.z0<260);
    if(!park)return;
    const cx=(park.x0+park.x1)/2, cz=(park.z0+park.z1)/2;
    const district=new T.Group();
    district.name='Connaught Place · Central Park';
    district.position.set(cx,0,cz);
    scene.add(district);
    function add(geometry,material,name,count=0){
      const mesh=count?new T.InstancedMesh(geometry,material,count):new T.Mesh(geometry,material);
      mesh.name=name;
      mesh.castShadow=mesh.receiveShadow=true;
      district.add(mesh);
      return mesh;
    }

    // Geofabrik Northern Zone, OSM node 3686760511, man_made=flagpole,
    // 28.6320822 N / 77.2194015 E. The tagged height is 63 m. The banner
    // uses the original 90 by 60 ft proportions. Same local projection as common.py.
    const flagX=635.8411, flagZ=-2048.3711;
    if(!pointInRing(park.p,flagX,flagZ)||park.holes.some(p=>pointInRing(p,flagX,flagZ)))return;
    const plinth=new Batch();
    plinth.cyl(0xb87a51,0,.22,0,4.1,4.45,.44,32);
    plinth.cyl(0xf5d6ab,0,.52,0,3.74,3.95,.22,32);
    plinth.cyl(0x856452,0,1.05,0,1.37,1.6,.92,16);
    plinth.cyl(0xf0ebe3,0,31.9,0,.17,.54,62.2,18);
    plinth.add(ball,brass,0,63,0,.28,.31,.28);
    const staff=add(plinth.geo(),paint,'Central Park · National flagpole · OSM 3686760511');
    staff.position.set(flagX-cx,0,flagZ-cz);
    const panel=new T.PlaneGeometry(27.432,18.288,36,13);
    const banner=add(panel,cloth,'Central Park · Indian national flag');
    banner.position.copy(staff.position);
    banner.rotation.y=-.22;
    panel.boundingSphere=new T.Sphere(new T.Vector3(14,53,0),19);
    const {position,uv}=panel.attributes;
    position.setUsage(T.DynamicDrawUsage);
    function flutter(t){
      for(let i=0;i<position.count;i++){
        const u=uv.getX(i),v=uv.getY(i),phase=9*u-2.9*t+.68*v;
        const edge=Math.sqrt(u);
        position.setXYZ(i,.16+u*26.57+.19*u*Math.sin(2*phase),
          62.74+18.288*(v-1)+u*(.64*Math.cos(phase)-1.65),
          edge*(1.81*Math.sin(phase)+.51*Math.sin(2.1*phase-.8*t)));
      }
      position.needsUpdate=true;
      panel.computeVertexNormals();
    }
    flutter(0);

    // The building export keeps the original wall behind this cladding.
    // Every bay is a single shared geometry. X runs along the street, Z
    // from the storefront towards the curb, Y up. Heights follow OSM.
    const bay=new Batch();
    const white=0xfffaf0, ivory=0xe3dac7, dark=0x374549, glass=0x466164;
    const W=4.2,H=10.4;
    bay.box(ivory,0,.08,1.31,W,.16,2.62);
    bay.box(0xb39e85,0,.14,2.67,W,.12,.16);
    bay.box(white,0,H/2,.12,W,H,.23);
    bay.box(0x684e41,0,.42,.3,W,.55,.21);
    // Recessed glazing, transom and a projecting fascia at shop level.
    bay.box(dark,0,1.99,.28,3.83,3.54,.12);
    for(const s of signs) {
      bay.box(glass,s*.924,1.93,.37,1.75,3.21,.085);
      bay.box(0xacc0b8,s*.924,3.02,.43,1.75,.11,.05);
      bay.box(brass,s*.17,1.56,.46,.052,.61,.09);
    }
    bay.box(0x173e3c,0,4,.34,W,.77,.34);
    bay.box(0xbf9147,0,4.34,.55,W,.056,.14);
    bay.box(ivory,0,4.75,1.48,W,.29,2.96);
    bay.box(white,0,5,1.5,W,.27,3);
    bay.box(ivory,0,5.27,2.58,W,.34,.54);
    bay.box(white,0,5.49,2.58,W,.14,.63);
    // Paired vertical mullions and a high parapet. A narrow rail catches
    // sunlight in front of the recessed upper-storey windows.
    bay.box(ivory,0,7.35,.33,2.77,3.45,.36);
    bay.box(dark,0,7.35,.56,2.45,3.21,.16);
    for(const s of signs) {
      bay.box(glass,s*.55,7.35,.67,.962,2.9,.08);
      bay.box(white,s*.55,7.81,.74,1.2,.093,.11);
    }
    bay.box(white,0,7.32,.74,.1,3.03,.1);
    bay.box(white,0,5.76,.67,2.9,.21,.51);
    for(let i=0;i<11;i++)bay.box(0x253635,(i-5)*.375,5.87,2.54,.048,.68,.048);
    bay.box(0x243530,0,6.23,2.54,W,.079,.089);
    for(const [y,h,d,col] of [[9.23,.21,2.52,ivory],[9.43,.24,2.85,white],[9.86,.68,2.43,ivory],[10.3,.2,2.7,white]]){
      bay.box(col,0,y,d/2,W,h,d);
    }
    for(const [y,r1,r2,h,c] of [[.47,.4,.43,.61,white],[.86,.327,.36,.17,ivory],
        [2.59,.239,.297,3.34,white],[4.27,.31,.27,.22,ivory],[4.43,.387,.335,.15,white]]){
      bay.cyl(c,-1.89,y,2.36,r1,r2,h,12);
    }
    bay.box(white,-1.89,4.56,2.36,.89,.15,.89);
    bay.box(white,-1.89,7.36,2.23,.37,4.3,.4);

    // Measure frontage clearance against all nearby mapped road segments,
    // including footpaths, before allowing an outward projection.
    const segments=[];
    for(const {pts,w} of roads)for(let i=1;i<pts.length;i++){
      const [x,z]=pts[i-1], [u,v]=pts[i];
      if(Math.min(x,u)>cx+350||Math.max(x,u)<cx-350||Math.min(z,v)>cz+350||Math.max(z,v)<cz-350)continue;
      const dx=u-x,dz=v-z;
      segments.push({x,z,dx,dz,l:dx*dx+dz*dz||1,r:w/2});
    }
    const bays=[];
    for(const building of footprints){
      if(building.x0>cx+320||building.x1<cx-320||building.z0>cz+320||building.z1<cz-320)continue;
      const height=bh[building.i]/10;
      if(height<8||height>17||Math.max(building.x1-building.x0,building.z1-building.z0)<32)continue;
      const p=building.p;
      for(let i=0;i<p.length;i++) {
        const [a,b]=p[i],[x,z]=p[(i+1)%p.length];
        const len=Math.hypot(x-a,z-b);
        if(len<3)continue;
        const ux=(x-a)/len,uz=(z-b)/len;
        const mx=(x+a)/2-cx,mz=(z+b)/2-cz;
        const radius=Math.hypot(mx,mz);
        if(radius<158||radius>316||Math.abs(ux*mx+uz*mz)>.24*radius)continue;
        const count=Math.max(1,Math.round(len/W)),span=len/count;
        for(let j=0;j<count;j++){
          const X=a+ux*(j+.5)*span,Z=b+uz*(j+.5)*span;
          if(blocked(X-uz*1.5,Z+ux*1.5))continue;
          let depth=3;
          for(const seg of segments){
            const dx=X-seg.x,dz=Z-seg.z;
            const t=Math.max(0,Math.min(1,(dx*seg.dx+dz*seg.dz)/seg.l));
            const ds=(dx-t*seg.dx)**2+(dz-t*seg.dz)**2;
            if(ds>(seg.r+6)**2)continue;
            const dist=Math.sqrt(ds)-seg.r-.15;
            // Bound the whole overhang, including the end corners.
            const clear=dist*dist-(span*.5+.25)**2;
            if(dist<=0||clear<=0){depth=0;break;}
            depth=Math.min(depth,Math.sqrt(clear));
          }
          if(depth<1.5)continue;
          const tr=new T.Object3D();
          tr.position.set(X-cx,0,Z-cz);
          tr.rotation.y=-Math.atan2(uz,ux);
          tr.scale.set(span/W,height/H,depth/3);
          tr.updateMatrix();bays.push(tr.matrix);
        }
      }
    }
    if(bays.length){
      const arcade=add(bay.geo(),paint,'Connaught Place · curved colonnades',bays.length);
      bays.forEach((matrix,i)=>arcade.setMatrixAt(i,matrix));
      arcade.computeBoundingSphere();
    }
    return (x,z,t)=>{
      const r2=(x-cx)**2+(z-cz)**2;
      district.visible=r2<1400**2;
      if(district.visible)flutter(t);
    };
  }
  const updateCentralPark=connaughtPlace();
  // Ambient traffic follows the exported arterial polylines. A single instanced
  // mesh carries the three-wheeler chassis, tyres, cabin, driver and roof.
  const auto = new Batch(), green = 0x158550, yellow = 0xffb713;
  auto.box(iron,0,.35,0,2.25,.16,1.19);
  auto.box(green,-.53,.62,0,1.24,.42,1.25);
  auto.box(green,.81,.62,0,.46,.42,1.13);
  auto.box(0x243237,.12,.83,0,.4,.71,.85);
  auto.box(yellow,-1.06,1.22,0,.122,.83,1.22);
  auto.box(0x333634,-1.13,1.29,0,.04,.39,.85);
  auto.box(0x39464e,-.42,.96,0,.65,.22,1.03);
  auto.box(0x52737e,.91,1.19,0,.085,.64,1.08);
  auto.box(yellow,0,1.62,0,2.34,.21,1.35);
  auto.box(0xe5a11b,-.06,1.75,0,2.11,.085,1.19);
  auto.box(yellow,-1.177,.58,0,.03,.16,.39);
  auto.add(ball,0xa16642,.34,1.32,0,.125,.15,.125);
  auto.add(ball,0x271f1d,.34,1.41,0,.13,.088,.13);
  auto.add(ball,0xecdfc4,.31,1.04,0,.16,.24,.22);
  for (const s of signs) {
    auto.box(yellow,.94,1.17,.545*s,.07,.81,.07);
    auto.box(iron,-.37,1.18,.61*s,.057,.8,.045);
    auto.box(0xff3b24,-1.169,.64,.47*s,.035,.124,.12);
    auto.box(0xffebcb,1.06,.7,.39*s,.05,.14,.18);
    auto.box(iron,.87,1.16,.67*s,.23,.03,.28);
    auto.add(ball,iron,.96,1.22,.8*s,.05,.076,.069);
  }
  for (const [x,z] of [[-.81,.56],[-.81,-.56],[.94,0]]) {
    auto.cyl(0x191b1c,x,.235,z,.235,.235,.16,14,pi/2);
    auto.cyl(0x948c79,x,.235,z,.119,.119,.17,10,pi/2);
  }
  const routes=[];
  for (const way of roads) {
    if (way.w<9 || way.pts.length<2) continue;
    let d=0;
    const cumulative=[0];
    for (let i=1;i<way.pts.length;i++) {
      const [x,z]=way.pts[i-1], [u,v]=way.pts[i];
      d+=Math.hypot(x-u,z-v);
      cumulative.push(d);
    }
    if(d<350) continue;
    const mid=way.pts[Math.floor(way.pts.length/2)];
    if (Math.abs(mid[0]-gx)>3800 || Math.abs(mid[1]-gz)>3600) continue;
    routes.push({pts:way.pts,cumulative,d,offset:Math.min(3.7,way.w*.29),speed:6+random()*4,phase:random()*d});
  }
  const fleet=new T.InstancedMesh(auto.geo(),paint,Math.max(1,2*routes.length));
  fleet.count=0;
  fleet.instanceMatrix.setUsage(T.DynamicDrawUsage);
  fleet.name='Auto rickshaws'; fleet.castShadow = fleet.receiveShadow = true;
  fleet.frustumCulled=false;
  scene.add(fleet);
  const obj=new T.Object3D();
  let t=0;
  return function updateStreets(dt,player) {
    t+=dt;
    const {x,z} = player.pos;
    updateCentralPark?.(x,z,t);
    if(t<=dt || (Math.abs(x-gx)<550 && Math.abs(z-gz)<400)) {
      const {position,uv}=fabric.attributes;
      for(let i=0;i<position.count;i++) {
        const u=uv.getX(i), v=uv.getY(i);
        const a=2*pi*u-4*t+v*.47;
        position.setXYZ(i, .05+2.87*u,7.61+2*(v-.5)+u*(.086*Math.sin(a)-.21),
                        u*(.24*Math.sin(a)+.085*Math.sin(2.35*a)));
      }
      position.needsUpdate=true;
      fabric.computeVertexNormals();
    }
    let count=0;
    for(const {pts,cumulative,d,offset,speed,phase} of routes) {
      if(Math.abs(x-pts[0][0])>d+360 || Math.abs(z-pts[0][1])>d+360) continue;
      for(const dir of signs) {
        const k=(speed*t+phase+(dir===1?0:d*.42))%d;
        const distance=dir===1?k:d-k;
        let j=1;
        while (j<pts.length-1 && cumulative[j]<distance) j++;
        const [a,b]=pts[j-1], [u,v]=pts[j];
        const len=cumulative[j]-cumulative[j-1];
        if(len<.001) continue;
        const dx=(u-a)/len,dz=(v-b)/len, shift=dir*offset;
        const X=a+dx*(distance-cumulative[j-1])+dz*shift;
        const Z=b+dz*(distance-cumulative[j-1])-dx*shift;
        const range=(X-x)**2+(Z-z)**2;
        if(range>360**2) continue;
        const scale=Math.min(1,k/10,(d-k)/10, (360-Math.sqrt(range))/45);
        obj.position.set(X,.03,Z); obj.rotation.y=Math.atan2(-dir*dz,dir*dx);
        obj.scale.setScalar(scale); obj.updateMatrix();
        fleet.setMatrixAt(count++,obj.matrix);
      }
    }
    fleet.count=count; fleet.instanceMatrix.needsUpdate=true;
  };
}
