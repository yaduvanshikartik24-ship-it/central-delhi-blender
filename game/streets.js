// The Vista's local frame has the gate at the origin. +X points across the
// boulevard towards the south, +Z goes west along the central promenade.
// D is the arena offset from the arch along the mapped avenue.
export function createVista(T,scene,renderer,D,canopyDistance) {
  const pi=Math.PI,signs=[-1,1];
  const axis=new T.Group();
  axis.position.set(0,0,-D);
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
    constructor() { this.p = []; this.n = []; this.c = []; this.uv = []; this.idx = []; this.ink = []; }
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
        this.p.push(X,Y,Z); this.ink.push(color);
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

  // A second UV set carries the baked floodlight pattern.
  const emitters=[], translucent=[];
  function lightAtDusk(material,color,power,map=null) {
    material.emissive.set(color);
    material.emissiveMap=map;
    material.emissiveIntensity=0;
    emitters.push([material,power]);
    return material;
  }
  const lampAtlas=texture(256,16,ctx=>{
    ['#000','#ffdc9c','#ff3514','#fff7da'].forEach((color,i)=>{
      ctx.fillStyle=color;ctx.fillRect(64*i,0,64,16);
    });
  });
  lampAtlas.channel=1;
  lampAtlas.generateMipmaps=false;
  lampAtlas.minFilter=lampAtlas.magFilter=T.NearestFilter;
  function withBulbs(batch,colors,power){
    const geometry=batch.geo(), uv=new Float32Array(batch.ink.length*2);
    for(let i=0;i<batch.ink.length;i++){
      const slot=colors[batch.ink[i]]||0;
      uv[2*i]=.125+slot*.25; uv[2*i+1]=.5;
    }
    geometry.setAttribute('uv1',new T.BufferAttribute(uv,2));
    return [geometry,lightAtDusk(paint.clone(),0xffffff,power,lampAtlas)];
  }
  // Painted in local metres. Pale overlapping cones wash the piers, while
  // cornices and the attic get separate, shallower bands of grazing light.
  function floodlit(batch,width,height,beams,power){
    const geo=batch.geo();
    const {position,normal}=geo.attributes;
    const uv=new Float32Array(position.count*2);
    for(let i=0;i<position.count;i++){
      const narrow=Math.abs(normal.getX(i))>.8;
      uv[i*2]=.5+(narrow?position.getZ(i)*1.55:position.getX(i))/width;
      uv[i*2+1]=Math.max(0,Math.min(1,position.getY(i)/height));
    }
    geo.setAttribute('uv1',new T.BufferAttribute(uv,2));
    const lights=texture(512,512,g=>{
      g.fillStyle='#4d2a12';g.fillRect(0,0,512,512);
      g.translate(256,512);g.scale(512/width,-512/height);
      g.globalCompositeOperation='lighter';
      for(const [x,y,w,h,strength] of beams){
        g.save();g.translate(x,y);g.scale(w,h);
        const glow=g.createRadialGradient(0,0,0,0,0,1);
        glow.addColorStop(0,'#ffdc90');glow.addColorStop(.36,'#ef994e');
        glow.addColorStop(1,'#9d481100');
        g.globalAlpha=strength;g.fillStyle=glow;g.fillRect(-1,-1,2,2);
        g.restore();
      }
    });
    lights.channel=1;
    const material=lightAtDusk(masonry.clone(),0xfff8ea,power,lights);
    // Modulate the lamp wash by the local stone colour and joints.
    material.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\n totalEmissiveRadiance *= mix(vec3(.26),diffuseColor.rgb, .82);');
    };
    return [geo,material];
  }
  // A shared transparent falloff, facing the camera for the lamp glass,
  // and facing up on the wet promenade.
  const falloff=texture(128,128,c=>{
    const a=c.createRadialGradient(64,64,0,64,64,64);
    for(const [v,alpha] of [[0,1],[.14,.71],[.38,.32],[.67,.097],[1,0]])
      a.addColorStop(v,'rgba(255,255,255,'+alpha+')');
    c.fillStyle=a;c.fillRect(0,0,128,128);
  });
  function glowMaterial(color,strength){
    const mat=new T.MeshBasicMaterial({map:falloff,color,transparent:true,depthWrite:false,
      blending:T.AdditiveBlending,toneMapped:false,fog:false});
    mat.opacity=0;
    translucent.push([mat,strength]);
    return mat;
  }
  function updateLighting(){
    const dusk=1;
    for(const [mat,power] of emitters)mat.emissiveIntensity=power*dusk;
    for(const [mat,power] of translucent){
      mat.opacity=power*dusk;
      mat.visible=dusk>.005;
    }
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
  // Recessed coffers follow the semicircular soffit. Each frame is made
  // of four narrow stone mouldings instead of another full arch.
  for(let k=0;k<11;k++){
    const a=(k+.5)*pi/11;
    for(const z of [-4.75,-1.6,1.6,4.75]){
      for(const s of signs){
        const edge=a+s*.103;
        gate.add(cube,lip,5.01*Math.cos(edge),spring+5.01*Math.sin(edge),z,
          .12,.095,2.18,0,0,edge);
        gate.add(cube,lip,4.99*Math.cos(a),spring+4.99*Math.sin(a),z+s*1.06,
          .13,1.11,.095,0,0,a);
      }
    }
  }
  const beams=[[0,26.5,13,4,.6],[0,36.7,13,7.6,.75],[0,40.8,6,2.8,.52]];
  for(const s of signs) {
    beams.push([s*11.5,4.5,4.9,16,.81],[s*6.65,6.1,2.86,16,.65],
      [s*10.8,19.9,7.8,11,.63],[s*6.3,21,3.84,6.4,.61],
      [s*10,30,9,5,.77],[s*9.2,35,4.6,4.5,.51]);
  }
  place(...floodlit(gate,34,42,beams,.75),[[0,0,0]],'India Gate');
  const plaque = texture(1024,256,c => {
    c.font = 'bold 153px Georgia, serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = '#fff1da'; c.fillText('I N D I A',512,144);
    c.fillStyle = '#6d422e'; c.fillText('I N D I A',512,138);
  });
  place(new T.PlaneGeometry(10.4,2.6),new T.MeshStandardMaterial({map:plaque,alphaTest:.36}),
        [[0,36.76,6.2],[0,36.76,-6.2,pi]],'India inscription',false);
  if (canopyDistance) {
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
    const pos = new T.Vector3(0,0,-canopyDistance);
    place(...floodlit(dome,22,21,[[0,15,11,8,.96],[5,5,5,9,.89],[-5,5,5,9,.89]],.97),
          [[pos.x,0,pos.z]],'Canopy');
  }
  const iron=0x293135,brass=0xb38a4c,lamps=[];
  for(let k=0;k<8;k++)for(const s of signs)lamps.push([s*8,.05,D-11-k*15]);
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
  place(...withBulbs(lamp,{[0xfff2ca]:1},3.1),lamps,'Promenade lanterns');
  const haloMaterial=glowMaterial(0xffb55c,.65);
  // Align a billboard with the viewing direction, with a small offset
  // towards the camera so the lamp's opaque housing does not hide the glow.
  const halos=place(new T.PlaneGeometry(3.8,3.8),haloMaterial,lamps,'Lantern halos',false);
  const reflections=place(new T.PlaneGeometry(13,15).rotateX(-pi/2),glowMaterial(0xffac47,.42),
    lamps.map(([x,y,z])=>[x*.82,.081,z]),'Pools of lamplight',false);
  const haloTransform=new T.Object3D();
  const relativeViewer=new T.Vector3(),toVista=axis.quaternion.clone().invert();
  function updateLanterns(player){
    if(!haloMaterial.visible)return;
    relativeViewer.copy(player.pos).sub(axis.position).applyQuaternion(toVista);
    const v=relativeViewer;
    let count=0;
    for(const [x,y,z] of lamps){
      const d=Math.hypot(x-v.x,z-v.z,v.y);
      if(d>440)continue;
      const angle=Math.atan2(v.x-x,v.z-z);
      haloTransform.position.set(x+.28*Math.sin(angle),4.51+y,z+.28*Math.cos(angle));
      haloTransform.rotation.y=angle;
      haloTransform.scale.setScalar(Math.min(1,(440-d)/95));
      haloTransform.updateMatrix();halos.setMatrixAt(count++,haloTransform.matrix);
    }
    halos.count=count;halos.instanceMatrix.needsUpdate=true;
    reflections.visible=count>0;
  }
  halos.frustumCulled=false;
  halos.instanceMatrix.setUsage(T.DynamicDrawUsage);
  updateLighting();
  return camera=>updateLanterns({pos:camera.position});
}
