import * as T from './vendor/three.module.min.js';
import {sector} from './sector.js';
import {createVista} from './streets.js';

const pi=Math.PI;
const cc=(c)=>new T.Color(c);
function asset(name,onLoad){
  const tex=new T.TextureLoader().load('art/'+name+'.webp',onLoad);
  tex.colorSpace=T.SRGBColorSpace;tex.anisotropy=4;
  return tex;
}
function paint(w,h,draw){
  const c=document.createElement('canvas');c.width=w;c.height=h;
  draw(c.getContext('2d'),w,h);
  const t=new T.CanvasTexture(c);t.colorSpace=T.SRGBColorSpace;
  return t;
}


function scenery(scene,renderer,invalidateReflection){
  const street=createVista(T,scene,renderer,sector.distance,sector.canopy);
  let seed=12371;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const glow=paint(128,128,c=>{
    const a=c.createRadialGradient(64,64,0,64,64,64);
    ['#fff','#ffffff52','#ffffff13','#ffffff00'].forEach((v,i)=>a.addColorStop([0,.12,.51,1][i],v));
    c.fillStyle=a;c.fillRect(0,0,128,128);
  });
  function flare(x,y,z,color,size,opacity){
    const b=new T.Sprite(new T.SpriteMaterial({map:glow,color,transparent:true,depthWrite:false,blending:T.AdditiveBlending,opacity,toneMapped:false}));
    b.scale.set(size,size,1);b.position.set(x,y,z);scene.add(b);return b;
  }
  const sky=new T.Mesh(new T.SphereGeometry(410,48,28),new T.ShaderMaterial({
    side:T.BackSide,depthWrite:false,uniforms:{sky:{value:asset('sky',invalidateReflection)}},
    vertexShader:`varying vec2 v;varying vec3 ray;
      void main(){v=uv;ray=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 v;varying vec3 ray;uniform sampler2D sky;
    void main(){
      vec3 r=normalize(ray);
      float height=max(0.,r.y),m=distance(r,normalize(vec3(-.185,.416,-1.)));
      vec3 tex=texture2D(sky,vec2(v.x+.02,clamp(.50+(v.y-.5)*2.65,.32,1.))).rgb;
      float cloud=dot(tex,vec3(.27,.55,.18));
      vec3 c=mix(vec3(.10,.21,.235),vec3(.004,.016,.030),pow(height,.35))*(.34+.98*cloud);
      c+=vec3(.30,.086,.022)*exp(-7.*abs(r.x+.02)-8.*height);
      c+=vec3(.26,.51,.68)*exp(-m*11.)+vec3(.60,.73,.70)*(1.-smoothstep(.023,.024,m))*(.65+cloud);
      gl_FragColor=vec4(c,1.);
      #include <colorspace_fragment>
    }`
  }));
  scene.add(sky);
  const trees=sector.trees.filter(([x,z])=>Math.abs(x)>Math.max(14,-z*.21));
  for(let i=0;i<100;i++){
    const side=i%2?1:-1;
    trees.push([(13+i*.14+random()*14)*side,-4-i*1.69,9+random()*7]);
  }
  const leaf=new T.PlaneGeometry(1.32,1);leaf.translate(0,.49,0);
  const grove=new T.InstancedMesh(leaf,new T.MeshBasicMaterial({map:asset('jacaranda',invalidateReflection),side:T.DoubleSide,color:0x456475,alphaTest:.28}),trees.length*2);
  const tmp=new T.Object3D();
  trees.forEach(([x,z,h],i)=>{
    tmp.position.set(x,-.10,z);tmp.scale.setScalar(h);
    for(let j=0;j<2;j++){
      tmp.rotation.y=i*2.71+j*pi/2;tmp.updateMatrix();grove.setMatrixAt(i*2+j,tmp.matrix);
    }
  });scene.add(grove);

  // Instanced concrete, abandoned vehicles, barriers and metallic debris.
  const blocks=[],lights=[];
  function box(x,y,z,w,h,d,col,angle=0,bank=0,lit=false){
    tmp.position.set(x,y,z);tmp.scale.set(w,h,d);tmp.rotation.set(0,angle,bank);
    tmp.updateMatrix();(lit?lights:blocks).push([tmp.matrix.clone(),cc(col)]);
  }
  for(const k of [-1,1]){
    for(let i=0;i<66;i++)box(7.68*k,.115,5-i*1.65,.4,.24,1.639,i%2?0xb9bfad:0x252933);
    for(let n=0;n<10;n++){
      const z=1-n*5.2;
      if(k>0&&Math.abs(z+20.7)<5 || k<0&&Math.abs(z+30)<5)continue;
      box(9.7*k,.66,z,2.4,1.32,4.97,0x4f555a);
      box(8.47*k,.97,z,.09,.26,4.91,0xf09235);
      box(8.58*k,.23,z,.37,.46,4.92,0x373d39);
      box(9.64*k,2.52,z+2.42,.08,3.95,.08,0x29373d);
    }
    for(const y of [2.3,2.55,3.71])box(9.64*k,y,-21,.024,.027,49,0x121722);
    for(let j=0;j<4;j++){
      const z=-14-j*10;
      for(const sign of [-1,1])box(k*7.15+sign*.83,.59,z,.095,1.18,.1,0x283039,0,.06*sign);
      box(k*7.15,.89,z,2.17,.36,.19,0x121c21);
      for(let n=0;n<6;n++)box(k*7.15-.89+n*.35,.89,z+.101,.165,.357,.02,0xe89431,0,-.49);
      box(k*7.15,1.2,z,.135,.19,.13,0xff512d,0,0,true);
      flare(k*7.15,1.24,z+.2,0xff3e0a,1.8,.83);
    }
    for(let j=0;j<180;j++){
      const w=.04+random()**2*.45;
      box(k*(4.5+random()*3),.012,-random()*42,w,.022,w*.63,[0x9c9881,0x171c20,0x44403c,0xaaa18e][j%4],random()*6);
    }
    // Mothballed emergency van with lightbar, glass and bumper.
    const x=k*8.37,z=k>0?-20.7:-30;
    box(x,1.04,z,3.35,1.21,5.4,0x53626b);
    box(x,2.17,z-.44,3.24,1.34,4.2,0x152631);
    box(x,2.91,z-.45,3.34,.19,4.46,0x777978);
    box(x,2.24,z+1.68,.075,1.17,.05,0x8f9d9d);
    box(x,.53,z+2.78,3.57,.21,.22,0x182028);
    box(x,1.19,z+2.74,1.56,.46,.06,0x142028);
    for(let i=0;i<4;i++)box(x,.98+i*.12,z+2.78,1.41,.037,.028,0x48555b);
    box(x,1.5,z+2.29,3.30,.17,.94,0x8a8f8f);
    for(const a of [-1,1]){
      box(x+a*1.3,.35,z+2.12,.51,.69,.79,0x18171a);
      box(x+a*1.58,2.22,z+1.68,.14,1.29,.15,0x464d55);
      box(x+a*.89,1.94,z+1.74,.99,.046,.044,0x171a1d,0,.092);
      box(x+a*1.85,1.97,z+1.86,.31,.54,.19,0x252a33);
      box(x+a*1.22,1.18,z+2.75,.49,.28,.10,0xffcca0,0,0,true);
      box(x+a*.65,3.09,z+1,.91,.18,.27,a<0?0x1588ff:0xff3529,0,0,true);
      flare(x+a*1.22,1.2,z+2.9,0xff9655,3.3,.82);
      flare(x+a*.65,3.18,z+1.2,a<0?0x1d7eff:0xff1c0e,5,.78);
    }
  }
  const mag=paint(1024,320,(g,w,h)=>{
    g.fillStyle='#171c1e';g.fillRect(0,0,w,h);
    g.strokeStyle='#dfac5a';g.lineWidth=11;g.strokeRect(12,12,w-24,h-24);
    g.fillStyle='#ecb650';g.font='bold 106px sans-serif';g.textAlign='center';g.fillText('QUARANTINE',512,137);
    g.font='bold 79px sans-serif';g.fillStyle='#e9deca';g.fillText('ZONE   /   07',512,253);
    for(let i=0;i<3000;i++){
      g.fillStyle='rgba(13,17,19,.39)';g.fillRect(w*random(),h*random(),5*random(),10*random());
    }
  });
  const sign=new T.Mesh(new T.PlaneGeometry(4.86,1.53),new T.MeshBasicMaterial({map:mag,color:0xb2bac2}));
  sign.position.set(-7.82,3.20,-10.39);sign.rotation.z=.07;sign.rotation.y=.35;scene.add(sign);
  for(const x of [-9.65,-5.99])box(x,1.65,-10.58-(x+7.82)*.36,.115,3.32,.115,0x1e252e);
  for(const [list,mat] of [[blocks,new T.MeshStandardMaterial({roughness:.58,metalness:.16})],[lights,new T.MeshBasicMaterial({toneMapped:false})]]){
    const mesh=new T.InstancedMesh(new T.BoxGeometry(),mat,list.length);
    list.forEach(([matrix,color],i)=>{mesh.setMatrixAt(i,matrix);mesh.setColorAt(i,color)});
    scene.add(mesh);
  }
  for(const [x,z] of [[5.9,-18],[-5.85,-27],[3.6,-46]]){
    flare(x,.94,z,0xff4c0d,10,.74);flare(x,1.18,z,0xffb038,3.4,1);
    const lamp=new T.PointLight(0xff4c0e,39,13,1.6);lamp.position.set(x,1.38,z);scene.add(lamp);
  }
  flare(0,5,-105,0xff7728,67,.26);
  return street;
}

// Reflect the actual scene in the wet road. The reflected camera is below
// grade. Perturb its image with the ground texture for broken puddle edges.
function roadSurface(reflection){
  const asphalt=asset('asphalt');asphalt.wrapS=asphalt.wrapT=T.RepeatWrapping;
  const material=new T.ShaderMaterial({
    uniforms:{ground:{value:asphalt},reflection:{value:reflection.texture},clock:{value:0},flash:{value:0}},
    vertexShader:`varying vec4 clip;varying vec3 point;
      void main(){point=(modelMatrix*vec4(position,1.)).xyz;
      clip=projectionMatrix*viewMatrix*vec4(point,1.);gl_Position=clip;}`,
    fragmentShader:`uniform sampler2D ground,reflection;uniform float clock,flash;varying vec4 clip;varying vec3 point;
    void main(){
      vec2 uv=point.xz, p=clip.xy/clip.w*.5+.5;
      float d=distance(cameraPosition,point);
      float a=texture2D(ground,uv*.125).r, b=texture2D(ground,uv*.29).g;
      float grain=(a*.69+b*.31)*3.8;
      float ripple=texture2D(ground,uv*vec2(.51,1.52)+clock*.009).r;
      float wet=smoothstep(.06,.28,texture2D(ground,uv*.052).r+.05*sin(point.x*3.+point.z)+.03);
      vec2 delta=vec2(ripple-.15,b-.12);
      vec2 coord=vec2(p.x,1.-p.y)+delta*vec2(.072,.21);
      vec3 refl=texture2D(reflection,clamp(coord,.001,.999)).rgb;
      float local=exp(-d*.076);
      vec3 color=vec3(.011,.019,.024)*(.31+grain);
      float stripe=(1.-smoothstep(.038,.065,abs(point.x)))*step(.56,fract(-point.z/6.));
      stripe+=1.-smoothstep(.036,.062,abs(abs(point.x)-6.84));
      color+=vec3(.36,.28,.13)*stripe*(.11+grain)*.33;
      color+=refl*(.15+.84*wet)*(.66+.44*grain);
      color*=1.-.48*smoothstep(7.5,8.,abs(point.x));
      color+=vec3(.002,.010,.013)*local+vec3(1.,.51,.22)*local*flash*.43;
      color=mix(color,vec3(.038,.072,.084),smoothstep(60.,230.,d));
      gl_FragColor=vec4(color,1.);
      #include <colorspace_fragment>
    }`
  });
  const plane=new T.Mesh(new T.PlaneGeometry(600,600),material);
  plane.rotation.x=-pi/2;plane.position.y=-.01;
  return plane;
}

export function makeAvenue(canvas,gl){
  const renderer=new T.WebGLRenderer({canvas,context:gl,antialias:true,alpha:false});
  renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
  renderer.outputColorSpace=T.SRGBColorSpace;
  const scene=new T.Scene(),cam=new T.PerspectiveCamera(60,1,.06,650);
  scene.background=cc(0x223a49);scene.fog=new T.FogExp2(0x293b45,.0048);
  let W=0,H=0,previous=null;
  // Even with a stationary camera the reflected scenery changes when its
  // images finish loading. A restored GL context also has an empty target.
  const invalidateReflection=()=>{previous=null};
  canvas.addEventListener('webglcontextrestored',invalidateReflection);
  const street=scenery(scene,renderer,invalidateReflection);
  const ambient=new T.HemisphereLight(0xc2e0ff,0x586269,1.18);
  const moon=new T.DirectionalLight(0x8ddcff,2.1);moon.position.set(-21,24,-35);
  const key=new T.DirectionalLight(0xf4dbc7,1.04);key.position.set(4,9,11);
  const flash=new T.PointLight(0xff9747,0,17,1.45);
  scene.add(ambient,moon,key,flash);
  const reflection=new T.WebGLRenderTarget(640,360,{depthBuffer:true});
  const plane=roadSurface(reflection);
  scene.add(plane);
  const models=new T.Group();scene.add(models);
  function draw(p,w,h,f,t,fire=0){
    if(w!==W||h!==H){
      renderer.setSize(w,h,false);W=w;H=h;
      reflection.setSize(Math.ceil(w*.36),Math.ceil(h*.36));previous=null;
    }
    cam.aspect=w/h;cam.fov=2*Math.atan(h/(2*f))*180/pi;
    cam.updateProjectionMatrix();cam.position.set(p.x,1.6,p.z);
    flash.position.copy(cam.position);flash.position.x+=.35;
    street(cam);
    const u=plane.material.uniforms;
    u.clock.value=t;u.flash.value=fire;
    // Stationary scenery remains in this low-resolution pass between steps.
    if(!previous||previous.distanceToSquared(cam.position)>.035){
      previous=cam.position.clone();cam.position.y=-1.6;
      // The road shader already applies the transient firing light each frame.
      flash.intensity=0;
      plane.visible=models.visible=false;
      renderer.setRenderTarget(reflection);renderer.render(scene,cam);renderer.setRenderTarget(null);
      cam.position.y=1.6;plane.visible=models.visible=true;
    }
    flash.intensity=fire*29;
    renderer.render(scene,cam);
  }
  return {draw,models,renderer};
}
