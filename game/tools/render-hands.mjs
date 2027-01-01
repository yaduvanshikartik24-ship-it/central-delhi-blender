// Original first-person prop art. Run from game/tools with Node 24 after
// npm install --no-save @napi-rs/canvas@1.2.1 node-gles-webgl2@0.5.2
// All coordinates below are arbitrary illustration units.
import {createRequire} from 'node:module';
import fs from 'node:fs';
import * as T from '../vendor/three.module.min.js';
const require = createRequire(import.meta.url);
const {createCanvas,Image} = require('@napi-rs/canvas');
const native = require('node-gles-webgl2');
const scale=Number(process.env.SCALE)||2;
const W=1920*scale,H=1080*scale;
const x0=672*scale,y0=432*scale,w=1248*scale,h=864*scale;
const gl=native.createWebGLRenderingContext({width:w,height:h,majorVersion:3,minorVersion:0});
Object.defineProperty(gl,'constructor',{value:{name:'WebGL2RenderingContext'}});
const alloc=gl.createFramebuffer.bind(gl),bind=gl.bindFramebuffer.bind(gl),del=gl.deleteFramebuffer.bind(gl);
Object.defineProperties(gl,{createFramebuffer:{value:()=>({id:alloc()})},bindFramebuffer:{value:(a,b)=>bind(a,b?.id??b)},deleteFramebuffer:{value:b=>del(b?.id??b)}});
for(const fn of ['texImage2D','texSubImage2D']){
 const raw=gl[fn].bind(gl);
 Object.defineProperty(gl,fn,{value:function(...args){
   const img=args.at(-1);
   if(img?.getContext){
     const data=new Uint8Array(img.getContext('2d').getImageData(0,0,img.width,img.height).data.buffer);
     args.pop();
     if(fn==='texSubImage2D')args.splice(4,0,img.width,img.height);else args.splice(3,0,img.width,img.height,0);
     args.push(data);
   }
   return raw(...args);
 }});
}
const noop=()=>{};
function elt(){
 const o=createCanvas(32,32);
 Object.assign(o,{style:{},addEventListener:noop,removeEventListener:noop,setAttribute:noop});
 return o;
}
globalThis.WebGL2RenderingContext=class WebGL2RenderingContext {};
globalThis.document={createElement:elt,createElementNS:elt};
globalThis.window=globalThis;
Object.assign(globalThis,{Image,addEventListener:noop,removeEventListener:noop,requestAnimationFrame:noop});
const canvas=elt();canvas.width=w;canvas.height=h;gl.canvas=canvas;canvas.getContext=()=>gl;
const renderer=new T.WebGLRenderer({canvas,context:gl,alpha:true,premultipliedAlpha:false});
renderer.setSize(w,h,false);
renderer.setClearColor(0x000000,0);
renderer.shadowMap.enabled=true;
renderer.shadowMap.type=T.PCFSoftShadowMap;
const camera=new T.PerspectiveCamera(49,W/H,.1,85);
camera.setViewOffset(W,H,x0,y0,w,h);
const V=(...a)=>new T.Vector3(...a);
const pi=Math.PI, tau=2*pi, up=V(0,1,0);
const sides=[-1,1];
let scene,gun;
const baseX=2.77,baseY=-2.58;
function setup(){
  scene=new T.Scene();
  gun=new T.Group();
  gun.position.set(baseX,baseY,0);
  scene.add(gun);
  scene.add(new T.HemisphereLight(0xaad8fd,0xcb6840,.93));
  function key(color,intensity,x,y,z,shadow=false){
    const light=new T.DirectionalLight(color,intensity);
    light.position.set(x+2,y-3,z-14);light.target.position.set(2,-3,-14);
    if(shadow){
      light.castShadow=true;
      light.shadow.mapSize.set(2048,2048);
      Object.assign(light.shadow.camera,{left:-15,right:15,top:11,bottom:-11,near:.1,far:120});
      light.shadow.normalBias=.018;
      light.shadow.bias=-.00014;
    }
    scene.add(light,light.target);
  }
  key(0xffce9d,3.5,-18,29,-17,true);
  key(0x93d5ff,2.9,35,12,2);
  key(0xaadfff,1.43,-25,6,17);
  key(0xc8d1f9,.77,-3,19,22);
  key(0xff6429,3.16,-7,4,-35);
}
function mat(color,metalness=.35,roughness=.46,cloth=false){
  const m=new T.MeshStandardMaterial({color,metalness,roughness});
  // Procedural abrasion and brushed grain continuous across bevels.
  m.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <common>',`#include <common>
        float rnd(vec3 p) {
           p=fract(p*vec3(.1137,.1179,.1381));
           p+=dot(p,p.yzx+21.45);
           return fract((p.x+p.y)*p.z);
        }
        float valueNoise(vec3 p) {
          vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
          vec2 d=vec2(0.,1.);
          return mix(mix(mix(rnd(i),rnd(i+d.yxx),f.x),mix(rnd(i+d.xyx),rnd(i+d.yyx),f.x),f.y),
                     mix(mix(rnd(i+d.xxy),rnd(i+d.yxy),f.x),mix(rnd(i+d.xyy),rnd(i+1.),f.x),f.y),f.z);
        }`)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec3 p=vViewPosition;
        float grain=valueNoise(129.*p);
        float grime=valueNoise(4.*p)*.72+valueNoise(17.*p)*.28;
        diffuseColor.rgb*=.46+grain*.56+grime*.52;
        ${cloth?`
          float weave=sin(330.*(p.z*.85+p.x*.53+p.y*.28))*sin(332.*(p.x-p.z*.27+p.y*.86));
          diffuseColor.rgb*=.9+.24*weave;
        `:`
          float chip=smoothstep(.68,.87,valueNoise(p*vec3(13.,17.,18.))*.65+grain*.35);
          float scuff=smoothstep(.71,.92,valueNoise(70.*vec3(p.x+p.z*.04,p.y+p.z*.08,p.z*.046)));
          vec3 n=abs(normalize(vNormal));
          float edge=1.-max(max(n.x,n.y),n.z);
          diffuseColor.rgb+=vec3(.47,.43,.37)*(chip*.31+scuff*(.16+edge*1.3)+edge*grain*.76);
        `}
      `);
  };
  m.customProgramCacheKey=()=>cloth?'fabric':'steel';
  return m;
}
const basic=color=>new T.MeshBasicMaterial({color});
const metal=mat(0x46505a,.52,.34),light=mat(0x748089,.57,.29),slate=mat(0x2b3441,.38,.44);
const black=mat(0x141a21,.37,.39),ink=mat(0x0a0c10,.07,.7,true);
const rubber=mat(0x1b2127,.09,.66,true),cloth=mat(0x35424a,.02,.91,true);
const leather=mat(0x37322c,.09,.68,true),dust=mat(0x69584a,.08,.72,true);
const paint=mat(0xd84c12,.18,.4),red=mat(0xb12717,.22,.5),gold=mat(0xac7646,.53,.29);
const orange=basic(0xff731d),hot=basic(0xffbc60),teal=basic(0x55f4fa),white=basic(0xc3c7b7);
const M=(geo,material,x,y,z,rx=0,ry=0,rz=0)=>{
 const obj=new T.Mesh(geo,material);
 obj.position.set(x,y,z);obj.rotation.set(rx,ry,rz);
 obj.castShadow=obj.receiveShadow=!material.isMeshBasicMaterial;
 gun.add(obj);return obj;
};
// Rounded industrial castings with smooth bevels, flat central surfaces.
const boxes=new Map();
function box(m,x,y,z,a,b,c,r=.026,rx=0,ry=0,rz=0){
 r=Math.min(r,a*.48,b*.48,c*.48);
 const key=[a,b,c,r].join(',');
 let shape=boxes.get(key);
 if(!shape){
   shape=new T.BoxGeometry(a,b,c,r?5:1,r?5:1,r?5:1);
   if(r){
    const p=shape.attributes.position,n=shape.attributes.normal;
    for(let i=0;i<p.count;i++){
      const v=V().fromBufferAttribute(p,i);
      const norm=V(...v.toArray().map((t,j)=>Math.sign(t)*Math.max(0,Math.abs(t)/[a,b,c][j]-.101))).normalize();
      v.set(...v.toArray().map((t,j)=>Math.abs(t)<.00001?0:Math.sign(t)*([a,b,c][j]/2-r)));
      v.addScaledVector(norm,r);
      p.setXYZ(i,v.x,v.y,v.z);n.setXYZ(i,norm.x,norm.y,norm.z);
    }
   }
   boxes.set(key,shape);
 }
 return M(shape,m,x,y,z,rx,ry,rz);
}
function rod(m,a,b,r,s=r,n=20){
 const from=V(...a),to=V(...b),d=to.clone().sub(from);
 const obj=M(new T.CylinderGeometry(s,r,d.length(),n),m,...from.lerp(to,.5).toArray());
 obj.quaternion.setFromUnitVectors(up,d.normalize());return obj;
}
function tube(m,x,y,z,len,r,s=r,n=28){return rod(m,[x,y,z-len/2],[x,y,z+len/2],r,s,n)}
function ball(m,x,y,z,a,b,c,rx=0,ry=0,rz=0){
 const o=M(new T.SphereGeometry(1,24,18),m,x,y,z,rx,ry,rz);
 o.scale.set(a,b,c);return o;
}
function bolt(x,y,z,r=.078){
 rod(ink,[x+.018,y,z],[x-.023,y,z],r*1.42);
 rod(light,[x-.017,y,z],[x-.044,y,z],r,r,12);
 rod(black,[x-.04,y,z],[x-.049,y,z],r*.65,r*.65,6);
}
function label(x,y,z,width,height,text,fg='#c6c9bc',bg='#222832',turn=-pi/2){
 const canvas=createCanvas(640,128),g=canvas.getContext('2d');
 g.fillStyle=bg;g.fillRect(0,0,640,128);
 g.fillStyle=fg;g.textAlign='center';g.textBaseline='middle';
 g.font='bold 95px sans-serif';g.fillText(text,320,65,610);
 const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=12;
 M(new T.PlaneGeometry(width,height),new T.MeshBasicMaterial({map}),x,y,z,0,turn,0);
}
function vent(x,y,z,length,height=.138){
 box(black,x,y,z,.073,height+.056,length+.05,.032);
 box(ink,x-.041,y,z,.03,height,length,.014);
 box(metal,x-.048,y-height*.45,z,.018,.021,length-.046,.007);
}
function flashTip(z){
 tube(black,0,0,z+1.05,1.65,.235,.28);
 tube(slate,0,0,z+.54,.83,.33,.35,12);
 for(let i=0;i<4;i++)tube(i===2?paint:black,0,0,z+.3+i*.15,.081,.35,.36,12);
 tube(light,0,0,z+.96,.084,.359,.359,12);
 for(let i=0;i<6;i++)tube(metal,0,0,z+1.14+i*.1,.051,.295,.3,16);
}
function rail(lo,hi,y){
 box(black,0,y, (lo+hi)/2,.79,.122,hi-lo);
 for(let z=lo+.121;z<hi;z+=.268)box(slate,0,y+.101,z,.876,.16,.163,.037);
}
function hand(){
 // Windproof sleeve, elastic cuff and a wraparound field monitor.
 const a=V(-5.83,-4.96,-8.3), b=V(-1.36,-1.15,-15.2),axis=b.clone().sub(a).normalize();
 const off=V(-.31,.96,.13).addScaledVector(axis,-axis.dot(V(-.31,.96,.13))).normalize();
 const across=axis.clone().cross(off);
 const p=(t,o=0,h=0)=>a.clone().lerp(b,t).addScaledVector(off,o).addScaledVector(across,h).toArray();
 // Tailored cloth with a twisting seam and asymmetric bunching.
 const positions=[],index=[];
 const folds=(t,q)=>{
   const phase=t*64+2.2*Math.sin(q*2+t*8)+.58*Math.sin(5*q+t*13);
   const tight=Math.sin(phase)*.5+.5;
   return 1.159-.463*t-.176*tight**3+.074*Math.sin(28*t+q*2)+.037*Math.sin(5*q+t*3);
 };
 const sleeve=(t,q,raise=0)=>{
   const r=folds(t,q)+raise;
   return p(t,r*Math.cos(q),r*Math.sin(q));
 };
 for(let i=0;i<=196;i++)for(let j=0;j<96;j++){
   const t=i*.8/196,q=tau*j/96;
   positions.push(...sleeve(t,q));
   const a=i*96+j,b=i*96+(j+1)%96;
   if(i)index.push(a-96,b-96,b,a-96,b,a);
 }
 const jacket=new T.BufferGeometry();
 jacket.setAttribute('position',new T.Float32BufferAttribute(positions,3));
 jacket.setIndex(index);jacket.computeVertexNormals();
 M(jacket,cloth,0,0,0);
 for(let i=0;i<62;i++){
   const t=.3+i*.007,q=-.25+.43*t;
   rod(rubber,sleeve(t,q),sleeve(t+.007,q+.003),.037);
   if(i%2)rod(dust,sleeve(t,q,.037),sleeve(t+.007,q+.003,.037),.009);
 }
 rod(ink,p(.724),p(.92),.792,.684);
 for(let i=0;i<13;i++)rod(rubber,p(.736+i*.014),p(.743+i*.014),.801-.007*i,.795-.007*i);
 rod(paint,p(.757),p(.772),.83,.83);
 rod(orange,p(.769),p(.772),.84,.84);
 rod(black,p(.814),p(.889),.83,.75);
 rod(cloth,p(.897),p(.976),.68,.596);
 const watch=(m,t,o,h,w,d,depth)=>{
   const obj=box(m,...p(t,o,h),w,d,depth,.044);
   obj.quaternion.setFromRotationMatrix(new T.Matrix4().makeBasis(axis,off,across));
 };
 watch(black,.856,.776,0,.88,.258,1);
 watch(light,.856,.901,0,.744,.079,.836);
 watch(ink,.856,.95,0,.648,.075,.766);
 for(let i=0;i<6;i++)watch(i<4?teal:slate,.834+i*.01,.998,0,.046,.012,.38);
 watch(orange,.856,.999,.273,.476,.012,.047);
 // Palm and reinforced thumb above the left side of the shroud.
 ball(rubber,-.875,-.985,-16.02,.717,.69,1.089,-.39,-.57,.25);
 ball(leather,-.846,-.737,-16.52,.596,.622,.899,-.2,-.41);
 ball(rubber,-1.12,-.366,-16.4,.355,.628,.734,.48,.04,-.15);
 const thumb=[[-1.14,-.43,-16.24],[-1.137,.015,-16.83],[-.966,.216,-17.38],[-.829,.264,-17.75]];
 for(let i=0;i<3;i++){
    rod(i===1?leather:rubber,thumb[i],thumb[i+1],.268-i*.028,.24-i*.029);
    ball(rubber,...thumb[i+1],.236-i*.03,.235-i*.03,.256-i*.027);
 }
 ball(cloth,-1.322,.084,-16.87,.067,.167,.235,.38,-.1,-.2);
 ball(black,-1.392,-.444,-16.19,.185,.338,.529,.54,.04,-.25);
 ball(leather,-1.47,-.754,-15.901,.185,.428,.38,.61,.1,-.24);
 for(let i=0;i<3;i++)ball(rubber,-1.593,-.589-i*.11,-16.061+i*.122,.074,.111,.259,.49,.04,-.25);
 for(let i=0;i<5;i++)ball(leather,-1.16+i*.034,.163+i*.011,-17.113-i*.124,.153,.083,.071,-.06,-.13,-.12);
 for(let i=0;i<3;i++)ball(i===2?paint:slate,-1.467,-.28-i*.12,-16.39+i*.147,.056,.073,.25,.54,.04,-.25);
 for(let i=0;i<4;i++){
   const z=-17.19+i*.381,x=.006-.034*i,y=-1.172+.035*Math.sin(i);
   const pts=[[-.846,y+.13,z+.169],[x,y,z],[.634,y+.216,z-.045],[.852,y+.658,z-.046],[.787,y+.948,z-.07]];
   for(let j=0;j<4;j++){
      rod(j===1?leather:rubber,pts[j],pts[j+1],.196,.177);
      ball(rubber,...pts[j+1],.187,.2,.181);
   }
   ball(leather,-.317,y-.111,z,.412,.144,.177,.05,-.23,-.2);
 }
 // Rear glove and folded sleeve.
 rod(ink,[.11,-1.32,-10.1],[1.33,-2.48,-6.9],.612,1.023);
 rod(cloth,[.98,-2.19,-7.99],[1.69,-2.56,-5.9],.92,1.11);
 ball(leather,-.211,-1.211,-10.16,.59,.63,.92,.32,-.31);
 for(let i=0;i<3;i++){
   const y=-1.14-.26*i;
   ball(rubber,-.354,y,-10.52,.441,.191,.585,.031,-.123,.1);
   ball(cloth,-.668,y,-10.524,.16,.133,.311,.03,-.16,.1);
 }
 rod(rubber,[-.54,-1.12,-10.3],[-.718,-.736,-11.26],.24,.182);
 ball(leather,-.718,-.736,-11.267,.174,.18,.24);
}
function stock(short=false){
 box(black,0,-.373,-6.434,1.097,1.188,5.02,.205);
 box(rubber,0,-.058,-6.41,1.26,.803,4.61,.203);
 box(slate,0,-.076,-7.247,1.37,.796,1.94,.152);
 box(ink,0,.131,-7.349,1.207,.517,1.669,.142);
 for(let i=0;i<6;i++)box(i===0?metal:black,0,.377,-7.91+i*.227,.98,.076,.073);
 for(const s of sides){
    box(ink,s*.662,-.121,-6.42,.088,.41,3.675,.032);
    box(metal,s*.682,-.127,-6.51,.085,.29,2.899,.047);
    box(short?paint:black,s*.72,-.086,-6.62,.032,.114,2.589);
 }
 box(metal,0,-.132,-8.602,1.392,1.278,.576,.165);
 box(black,0,-.141,-8.42,1.432,1.139,.191,.092);
 box(paint,0,-.134,-8.263,1.333,1.019,.164,.078);
 box(orange,0,-.08,-8.227,1.36,.988,.033);
}
function sight(){
 // Clear sloped amber glass and iron housing for the floating reticle.
 const z=-12.99;
 box(black,0,.987,z,1.275,.37,2.09,.064);
 box(metal,0,1.16,z-.208,1.364,.269,1.147,.053);
 for(const s of sides){
   box(slate,s*.58,1.681,z-.237,.198,1.04,.72,.077,.045,0,s*.049);
   box(black,s*.551,1.693,z+.13,.163,.896,.131,.062,.039,0,s*.049);
   box(dust,s*.62,1.666,z+.206,.019,.673,.021,.005,.039,0,s*.049);
   box(black,s*.726,1.027,z+.413,.317,.242,.698,.044);
   box(paint,s*.864,1.053,z+.42,.073,.114,.426);
 }
 box(metal,0,2.109,z-.29,1.229,.227,.777,.096);
 box(black,0,2.042,z+.064,1.119,.141,.127,.04);
 box(paint,0,2.17,z+.103,.383,.058,.029);
 box(ink,0,1.286,z+.343,.979,.222,.609,.065);
 box(black,0,1.248,z+.776,.718,.169,.512,.043);
 for(let i=-2;i<=2;i++)box(i===2?metal:teal,i*.093,1.265,z+1.036,.061,.081,.018,.008);
 const glass=new T.MeshBasicMaterial({color:0x52ccdd,transparent:true,opacity:.225});
 box(glass,0,1.708,z-.202,1.02,.88,.033,.01);
 M(new T.RingGeometry(.127,.148,40),orange,0,1.709,z+.012);
 ball(hot,0,1.709,z+.047,.041,.041,.021);
 for(const s of sides){
   box(orange,s*.239,1.709,z+.044,.091,.019,.015);
   box(orange,0,1.709+s*.239,z+.044,.019,.096,.014);
 }
 for(let i=0;i<5;i++){
    const x=-.697-i*.062;
    rod(i===3?metal:black,[x,1.43,z-.24],[x-.065,1.43,z-.24],.235);
 }
 bolt(-1.013,1.43,z-.24,.122);
}
function carbine(){
 flashTip(-28.4);
 tube(black,0,0,-25.052,3.46,.246,.263);
 tube(metal,0,0,-23.811,.459,.32,.354,12);
 box(black,0,0,-19.18,1.131,1.066,8.982,.23);
 box(slate,0,.066,-19.11,1.262,1.108,8.818,.145);
 for(let i=0;i<5;i++){
   const z=-23.33+i*.586;
   box(black,0,.048,z,1.364,1.174,.127,.059);
   box(orange,-.681,.06,z,.029,.34,.079,.007,.239);
 }
 for(const s of sides){
   box(black,.613*s,-.238,-20.352,.192,.639,5.41,.094);
   box(paint,.701*s,-.118,-20.306,.083,.172,5.343);
   box(light,.613*s,.194,-19.91,.092,.279,5.633);
   for(let i=0;i<8;i++)vent(-.676,.195,-22.33+i*.679,.449,.163);
 }
 box(ink,0,-.55,-17.279,1.28,.813,4.454,.226);
 for(let i=0;i<12;i++)box(rubber,0,-.521,-18.912+i*.316,1.408,.834,.209,.092);
 rail(-22.672,-9.44,.655);
 box(black,0,.696,-22.694,.563,.472,.389,.073);
 box(paint,0,.839,-22.486,.139,.158,.042);
 box(black,0,-.092,-12.103,1.406,1.558,7.328,.162);
 box(metal,0,.191,-12.171,1.481,.869,7.328,.158);
 box(slate,0,-.127,-11.77,1.534,1.247,6.249,.14);
 box(black,0,-1.635,-13.54,1.068,2.69,1.806,.164,.176);
 for(let i=0;i<4;i++)box(metal,-.533,-1.59,-14.178+i*.393,.046,1.84,.087,.02,.176);
 box(slate,0,-.868,-13.627,1.394,.556,2.389,.085,.047);
 box(ink,-.776,.116,-11.262,.104,.889,4.663,.041);
 box(metal,-.836,.111,-11.842,.076,.74,3.175,.036);
 box(black,-.889,.181,-11.78,.083,.444,2.956,.04);
 label(-.934,.192,-11.86,2.68,.348,'V E C T O R     /   09','#c2ccc9','#1a2127');
 for(let i=0;i<6;i++)box(i<4?orange:metal,-.896,-.146,-13.158+i*.21,.041,.082,.138,.016,.197);
 box(black,-.826,.151,-9.568,.144,.701,1.342,.061);
 box(light,-.909,.163,-9.531,.056,.515,1.169,.026);
 label(-.942,.15,-9.55,1.072,.383,' //  V ','#66fdff','#101b23');
 for(let i=0;i<7;i++)box(i%3?paint:orange,-.778,-.489,-11.044+i*.237,.078,.212,.13,.014,.446);
 for(let i=0;i<4;i++)vent(-.726,.194,-15.391+i*.477,.285,.254);
 for(const [y,z] of [[-.39,-14.425],[-.418,-13.659],[-.527,-12.957],[-.543,-11.677],[.406,-8.774],[-.427,-8.813]])bolt(-.773,y,z);
 box(paint,-.316,.503,-14.72,.894,.092,1.269,.046);
 box(paint,-.726,.402,-14.712,.079,.161,1.269);
 box(orange,-.774,.447,-14.72,.028,.052,1.169);
 // Offset sliding controls and latch guards.
 tube(black,-.514,.529,-10.196,2.913,.124);
 box(slate,-.739,.614,-9.309,.916,.298,.432,.078);
 for(let i=0;i<5;i++)box(i===0?paint:black,-.829+i*.101,.762,-9.291,.061,.042,.29);
 box(black,-.735,-.361,-12.629,.36,.209,.657,.08,.29);
 stock();sight();hand();
}
function render(name,make){
 setup();make();
 renderer.render(scene,camera);
 const out=createCanvas(w,h),g=out.getContext('2d'),frame=g.createImageData(w,h);
 const pixels=new Uint8Array(w*h*4);
 gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
 for(let y=0;y<h;y++)frame.data.set(pixels.subarray(y*w*4,(y+1)*w*4),(h-y-1)*w*4);
 g.putImageData(frame,0,0);
 fs.writeFileSync(new URL('../art/'+name+'.webp',import.meta.url),out.toBuffer('image/webp',96));
 console.log(name,w,h,'GL',gl.getError());
}

function shotgun(){
 // Oversized parallel silhouette and contrasting oxblood side saddle.
 tube(metal,0,.252,-21.299,13.83,.466,.509,36);
 tube(black,0,-.591,-20.255,11.494,.405,.399,32);
 tube(gold,0,-.591,-26.02,.287,.442,.429);
 tube(black,0,-.591,-25.716,.374,.453,.462);
 for(let i=0;i<5;i++)tube(slate,0,.252,-27.943+i*.156,.121,.566,.566,12);
 tube(black,0,.252,-27.287,.594,.544,.524,24);
 tube(orange,0,.252,-26.925,.114,.529,.531);
 tube(black,0,.252,-26.612,.483,.507,.507);
 box(slate,0,.228,-26.146,1.027,1.108,.314,.093);
 box(black,0,.866,-26.287,.222,.302,.749,.057);
 box(orange,0,.929,-26.188,.149,.201,.614,.058);
 tube(ink,0,.24,-22.211,6.397,.552,.561,20);
 for(let i=0;i<12;i++){
   const z=-25.176+i*.493;
   tube(i===0?paint:metal,0,.241,z,.33,.593,.592,22);
   box(slate,0,.767,z,.767,.174,.359);
 }
 box(slate,0,.78,-22.23,.253,.215,6.737,.064);
 for(let i=0;i<4;i++)box(black,-.504,-.161,-24.586+i*.707,.144,.263,.372,.057);
 // Ribbed walnut-coloured pump with bright witness strips.
 tube(black,0,-.33,-17.626,5.04,.747,.783,16);
 box(rubber,0,-.32,-17.642,1.43,1.53,4.763,.344);
 for(let i=0;i<14;i++){
   const z=-19.875+i*.336;
   box(i===0||i===13?paint:leather,0,-.363,z,1.534,1.439,.226,.111);
   box(black,-.723,-.376,z,.119,.862,.117,.052);
 }
 tube(slate,0,.212,-17.941,5.576,.557,.552);
 box(metal,0,.603,-18.088,.853,.281,5.596,.091);
 box(ink,0,.716,-17.973,.439,.133,5.293,.053);
 box(orange,0,.79,-18.483,.055,.025,4.085,.007);
 // Low stepped receiver. Side cartridge rack with brushed brass caps.
 box(black,0,-.143,-11.865,1.464,1.859,7.327,.217);
 box(slate,0,-.09,-11.913,1.558,1.637,7.189,.162);
 box(metal,0,.381,-12.338,1.615,.861,6.747,.208);
 box(slate,0,.681,-11.933,1.128,.371,6.964,.133);
 box(black,0,.872,-11.592,.579,.06,6.041);
 for(let i=0;i<13;i++)box(metal,0,.934,-14.669+i*.227,.453,.083,.143);
 for(const s of sides){
   box(black,s*.382,.954,-10.884,.204,.448,.567,.077);
   ball(orange,s*.38,1.04,-10.596,.064,.064,.036);
   box(paint,s*.59,.803,-11.377,.106,.034,4.221,.016);
 }
 box(ink,-.8,-.052,-13.216,.129,1.69,3.733,.053);
 box(black,-.973,-.065,-13.223,.374,1.463,3.647,.068);
 for(let i=0;i<5;i++){
   const z=-14.335+i*.619;
   rod(i===4?paint:red,[-1.092,-.866,z],[-1.092,.466,z],.289);
   rod(gold,[-1.092,.322,z],[-1.092,.695,z],.294);
   rod(metal,[-1.092,.65,z],[-1.092,.687,z],.301);
   rod(gold,[-1.092,.701,z],[-1.092,.767,z],.321);
   rod(black,[-1.092,.755,z],[-1.092,.789,z],.123);
   rod(light,[-1.092,.776,z],[-1.092,.794,z],.086);
   for(let j=0;j<3;j++)rod(rubber,[-1.099,-.443+j*.131,z],[-1.099,-.331+j*.131,z],.315);
 }
 box(black,-1.392,-.262,-13.187,.06,.266,3.14,.029);
 for(let i=0;i<4;i++)box(i===3?metal:orange,-1.426,-.263,-12.578+i*.236,.018,.151,.124,.007,.271);
 label(-1.424,-.258,-13.831,1.144,.215,'S E C T O R    7','#dcd3ba','#17191c');
 box(black,-.816,.074,-10.162,.132,1.23,2.161,.058);
 for(let i=0;i<5;i++)vent(-.904,.271,-10.918+i*.346,.183,.318);
 label(-.891,-.189,-10.263,1.83,.337,'WARDEN   /   12','#ffb673','#191a1c');
 for(let i=0;i<6;i++)box(i<5?teal:metal,-.892,-.485,-10.549+i*.221,.032,.092,.161);
 for(const z of [-15.241,-11.382,-8.865])bolt(-.786,-.367,z,.115);
 box(black,0,.496,-8.892,1.594,.751,.769,.136);
 box(metal,0,.448,-8.519,1.353,.727,.337,.113);
 box(slate,0,.204,-7.162,1.351,.776,2.699,.151);
 box(rubber,0,-.072,-6.013,1.397,1.139,4.881,.216);
 box(leather,0,.336,-6.599,1.461,.585,3.843,.153);
 box(gold,0,.274,-8.296,1.479,.718,.16,.073);
 box(black,0,.661,-7.637,1.17,.161,1.171,.076);
 box(black,0,.664,-6.281,1.039,.178,1.344,.082);
 for(let i=0;i<4;i++)box(i===0?paint:slate,0,.753,-7.961+i*.217,.886,.094,.109,.046);
 for(let i=0;i<7;i++)box(i<5?teal:black,-.343+i*.114,.765,-6.71,.067,.025,.254,.01);
 for(let i=0;i<8;i++){
   const z=-8.064+i*.319;
   box(i===0?paint:rubber,-.726,.25,z,.102,.43,.153,.051,-.289);
 }
 hand();
}
if(!process.env.ONLY || process.env.ONLY==='carbine')render('carbine',carbine);
if(!process.env.ONLY || process.env.ONLY==='shotgun')render('shotgun',shotgun);
gl.destroy();
