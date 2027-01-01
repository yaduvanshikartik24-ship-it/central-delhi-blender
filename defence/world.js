import * as T from '../game/vendor/three.module.min.js';
import {createModels} from './models.js';

function texture(src,repX=1,repY=1){
  const t=typeof src==='string'?new T.TextureLoader().load('../game/art/'+src+'.webp'):new T.CanvasTexture(src);
  t.colorSpace=T.SRGBColorSpace;
  if(repX!==1||repY!==1){t.wrapS=t.wrapT=T.RepeatWrapping;t.repeat.set(repX,repY)}
  t.anisotropy=4;
  return t;
}
// Vertically extrude nearby map features, with facade shading baked by
// orientation. Fade to the ground atlas near the edge of flight range.
function architecture(scene,{ids,xy,ends,bh,hole,colors}){
  // Tint a repeated window atlas by the building's source colour. The
  // untextured roofs use the white mortar at the corner of the atlas.
  const atlas=document.createElement('canvas');atlas.width=atlas.height=256;
  const g=atlas.getContext('2d');g.fillStyle='#ffffff';g.fillRect(0,0,256,256);
  for(let i=0;i<8;i++)for(let j=0;j<8;j++){
    const x=i*32,y=j*32;
    g.fillStyle='#c9c2b5';g.fillRect(x,y+27,32,2);
    if((i*11+j*7)%13===0)continue;
    g.fillStyle='#5c6574';g.fillRect(x+7,y+8,18,16);
    g.fillStyle=['#a5b9c9','#637485','#ffdda7','#68818e'][(i+3*j+i*j)%4];g.fillRect(x+8,y+11,16,12);
    g.fillStyle='#d6d9d9';g.fillRect(x+15,y+9,1,15);
  }
  const windows=texture(atlas);windows.anisotropy=1;windows.wrapS=windows.wrapT=T.RepeatWrapping;
  const mat=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide,map:windows});
  const tiles=new Map(), rgb=new T.Color();
  for(let i=0;i<ids.length;i++){
    if(hole[i])continue;
    const start=ends[i], x=xy[2*start]/2, z=-xy[2*start+1]/2;
    const id=ids[i],h=bh[id]*.1;
    if(Math.abs(x)>4900||Math.abs(z)>4900||Math.hypot(x-1622,z-73)<22)continue;
    const key=Math.floor(x/800)*40+Math.floor(z/800);
    if(!tiles.has(key))tiles.set(key,{pos:[],idx:[],col:[],uv:[]});
    const {pos,idx,col,uv}=tiles.get(key),ring=[];
    for(let j=start;j<ends[i+1];j++){
      const p=new T.Vector2(xy[j*2]/2,-xy[j*2+1]/2);
      if(!p.equals(ring.at(-1)||{x:null,y:null}))ring.push(p);
    }
    if(ring.length<3)continue;
    const top=T.ShapeUtils.triangulateShape(ring,[]);
    const off=pos.length/3;
    rgb.setRGB(colors[id*3]/255,colors[id*3+1]/255,colors[id*3+2]/255);
    const flat=(s)=>col.push(s*rgb.r,s*rgb.g,s*rgb.b);
    for(const p of ring){pos.push(p.x,h,p.y);uv.push(.013,.988);flat(.65+(id%7)*.045)}
    for(const t of top)idx.push(...t.map(k=>k+off));
    for(let k=0;k<ring.length;k++){
      const p=ring[k],q=ring[(k+1)%ring.length],dx=q.x-p.x,dz=q.y-p.y;
      const b=pos.length/3,shade=.45+.21*(dz+.37*dx)/(Math.hypot(dx,dz)||1);
      pos.push(p.x,0,p.y,q.x,0,q.y,q.x,h,q.y,p.x,h,p.y);
      const U=Math.max(1,Math.round(Math.hypot(dx,dz)/3.4))/8,V=Math.max(1,Math.round(h/3.3))/8;
      uv.push(0,0,U,0,U,V,0,V);
      flat(shade*.55);flat(shade*.55);flat(shade);flat(shade);
      idx.push(b,b+1,b+2,b,b+2,b+3);
    }
  }
  const meshes=[];
  for(const tile of tiles.values()){
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(tile.pos,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(tile.col,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(tile.uv,2));
    geo.setIndex(tile.idx);geo.computeBoundingSphere();
    const m=new T.Mesh(geo,mat);
    scene.add(m);meshes.push(m);
  }
  return (cam,radius)=>{
    for(const m of meshes){
      const b=m.geometry.boundingSphere;
      m.visible=cam.distanceToSquared(b.center)<(radius+b.radius)**2;
    }
  };
}

function avenue(scene){
  const a=Math.atan2(155.2,2934.5);
  const road=new T.Group();road.position.set(1622,0,73);road.rotation.y=-a;scene.add(road);
  const strip=(z,w,y,mat)=>{
    const m=new T.Mesh(new T.PlaneGeometry(2090,w),mat);
    m.position.set(-1045,y,z);m.rotation.x=-Math.PI/2;
    m.receiveShadow=true;road.add(m);
  };
  strip(0,96,-.065,new T.MeshStandardMaterial({map:texture('grass',270,14),color:0xa6b374}));
  strip(0,22,-.03,new T.MeshStandardMaterial({map:texture('paving',370,4),color:0xeac8a6}));
  strip(0,14,0,new T.MeshStandardMaterial({map:texture('asphalt',270,2),color:0x9e9e9e}));
  const paint=new T.MeshBasicMaterial({color:0xe3ce98});
  for(const side of [-1,1])strip(side*6.7,.12,.012,paint);
  const marks=new T.InstancedMesh(new T.BoxGeometry(3,.006,.12),paint,214);
  for(let i=0;i<214;i++)marks.setMatrixAt(i,new T.Matrix4().makeTranslation(-64-i*9,.016,0));
  road.add(marks);
  return (d,r=0)=>[1622-d*Math.cos(a)-r*Math.sin(a),73-d*Math.sin(a)+r*Math.cos(a)];
}

function vegetation(scene,data,vista){
  const plane=new T.PlaneGeometry(1.3,1);plane.translate(0,.48,0);
  const leaves=new T.MeshBasicMaterial({map:texture('jacaranda'),alphaTest:.44,side:T.DoubleSide,toneMapped:false});
  const matrix=new T.Object3D(),points=[];
  for(let i=0;i<data.ts.length;i++){
    const x=data.trees[2*i]*.5,z=-data.trees[2*i+1]*.5;
    if(Math.hypot(x-1110,z-46)>1700)continue;
    if(x<1700&&x>-490&&Math.abs(z-(x-1622)*.0529-73)<11)continue;
    points.push([x,z,data.ts[i]*.166]);
  }
  for(let i=0;i<123;i++)for(const k of [-1,1])points.push([...vista(35+15*i,k*(16+Math.sin(i*9)*1.7)),10+Math.cos(i*34)*2]);
  const mesh=new T.InstancedMesh(plane,leaves,points.length*2);
  points.forEach(([x,z,h],i)=>{
    matrix.position.set(x,-.02,z);matrix.scale.setScalar(h);
    for(let j=0;j<2;j++){
      matrix.rotation.y=i*.035+Math.PI*j/2;matrix.updateMatrix();mesh.setMatrixAt(2*i+j,matrix.matrix);
    }
  });
  mesh.castShadow=true;scene.add(mesh);
  return mesh;
}

export function makeWorld(canvas,gl,data) {
  const renderer=new T.WebGLRenderer({context:gl,canvas,antialias:true});
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.10;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(58,1,.18,8100);
  const haze=new T.Color('#eed6b5');
  scene.background=haze;
  scene.fog=new T.FogExp2(haze,.00054);
  const sky=new T.Mesh(new T.SphereGeometry(6800,48,28),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,fog:false,uniforms:{tex:{value:texture('sky')},haze:{value:haze}},
    vertexShader:`varying vec2 v;varying vec3 d;void main(){v=uv;d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;varying vec3 d;uniform sampler2D tex;uniform vec3 haze;
    void main(){
      vec3 ray=normalize(d);
      float sun=max(0.,dot(normalize(vec3(1.,.185,-.43)),ray));
      vec3 sky=texture2D(tex,vec2(v.x,clamp(.5+(v.y-.5)*1.52,0.,1.))).rgb;
      vec3 color=mix(haze,sky*vec3(.92,1.02,1.12),smoothstep(-.018,.35,ray.y));
      color+=smoothstep(-.025,.10,ray.y)*vec3(1.,.52,.21)*(.41*pow(sun,16.)+.85*pow(sun,330.)+1.7*pow(sun,4600.));
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
    }`
  }));scene.add(sky);
  const sun=new T.DirectionalLight('#ffdfa9',3.5);
  sun.castShadow=true;sun.shadow.mapSize.set(1536,1536);
  Object.assign(sun.shadow.camera,{left:-43,right:43,bottom:-43,top:43,near:2,far:370});
  sun.shadow.camera.updateProjectionMatrix();sun.shadow.normalBias=.013;sun.shadow.bias=-.0002;
  scene.add(sun,sun.target,new T.HemisphereLight(0xe2f0ff,0xffcfac,1.68));
  const map=new T.Mesh(new T.PlaneGeometry(12400,12400),new T.MeshBasicMaterial({map:texture(data.map),toneMapped:false}));
  map.rotation.x=-Math.PI/2;map.position.y=-.12;scene.add(map);
  const vista=avenue(scene),treeMesh=vegetation(scene,data,vista),cull=architecture(scene,data);
  const street=window.createStreets({T,scene,renderer,lm:{india_gate:[1622,73],canopy:[1782.9,83.8]},vista,blocked:()=>false,roads:[],light:()=>.9});
  const models=createModels(T),actors=new Map(),base=models.base();scene.add(base);
  const glow=new T.PointLight(0xffa74b,0,15);scene.add(glow);
  const viewer={pos:new T.Vector3()},size=new T.Vector2();
  let last=0;
  return (s,v)=>{
    const air=s.mode==='air',hero=air?s.jet:s.soldier;
    const dt=Math.max(0,Math.min(.12,s.time-last));last=s.time;
    if (renderer.domElement.width!==v.w||renderer.domElement.height!==v.h||renderer.getSize(size).x!==v.w||size.y!==v.h) renderer.setSize(v.w,v.h,false);
    camera.position.copy(v.cam);
    camera.rotation.set(v.pitch,-v.a,0,'YXZ');
    camera.aspect=v.w/v.h;camera.fov=Math.atan2(v.h/2,v.f)*360/Math.PI;
    camera.near=air?1:.08;camera.updateProjectionMatrix();
    sky.position.copy(camera.position);
    scene.fog.density=air?.00058:.0018;
    sun.target.position.copy(camera.position);
    sun.position.copy(camera.position).add(new T.Vector3(92,87,-57));
    renderer.shadowMap.enabled=sun.castShadow=!air;
    treeMesh.visible=!air||camera.position.distanceToSquared(base.position)<1550**2;
    cull(camera.position,air?3350:1150);
    base.position.set(s.base.x,.21,s.base.z);
    viewer.pos.copy(camera.position);street(dt,viewer);
    for(const [u,obj] of actors)if(!s.units.includes(u)){scene.remove(obj);actors.delete(u)}
    for(const u of s.units){
      let obj=actors.get(u);
      if(!obj){obj=models.make(u);actors.set(u,obj);scene.add(obj)}
      obj.visible=u.hp>0;
      obj.position.set(u.x,u.y,u.z);obj.rotation.set(u.pitch,-u.a,-u.bank,'YXZ');
      models.animate(obj,u,s.time);
    }
    glow.intensity=hero.fire>0?(air?80:2.8):0;
    glow.position.set(hero.x+Math.sin(hero.a)*(air?4:1),hero.y+(air?.8:1.4),hero.z-Math.cos(hero.a)*(air?4:1));
    renderer.render(scene,camera);
  };
}
