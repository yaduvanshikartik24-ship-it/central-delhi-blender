// Rebuild the transparent 8-column sprite atlas from game/infected.js.
// Run with Node 24 after installing @napi-rs/canvas and node-gles-webgl2
// in a scratch directory. Set NODE_PATH to that directory's node_modules.
// node game/tools/bake_infected.mjs [optional-preview.jpg]
import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import * as T from '../vendor/three.module.min.js';
import {createInfected,infectedRow,infectedFrame} from '../infected.js';
const require=createRequire(import.meta.url);
const {createCanvas}=require('@napi-rs/canvas');
const native=require('node-gles-webgl2');
const w=256,h=320,S=3,W=w*S,H=h*S;
const gl=native.createWebGLRenderingContext({width:W,height:H,majorVersion:3,minorVersion:0,alpha:true});
Object.defineProperty(gl,'constructor',{value:{name:'WebGL2RenderingContext'}});
const noop=()=>{};
const canvas={width:W,height:H,addEventListener:noop,removeEventListener:noop,style:{},getContext:()=>gl};
gl.canvas=canvas;
globalThis.WebGL2RenderingContext=class WebGL2RenderingContext{};
const renderer=new T.WebGLRenderer({context:gl,canvas,alpha:true});
renderer.setClearColor(0,0);
renderer.toneMapping=T.ACESFilmicToneMapping;
renderer.toneMappingExposure=1.15;
const scene=new T.Scene();
const camera=new T.OrthographicCamera(-128/288,128/288,312/288,-8/288,.01,6);
camera.position.z=3;
function light(color,power,x,y,z){
  const l=new T.DirectionalLight(color,power);
  l.position.set(x,y,z);scene.add(l);
}
scene.add(new T.HemisphereLight(0xb8d2ee,0x6a4141,1.04));
light(0xffdeb8,2.43,-3,5,3);
light(0x65c6ff,4.4,4,3,-3);
light(0xff7847,2.1,-3,1,-1);
const cell=createCanvas(W,H),c=cell.getContext('2d'),pixels=new Uint8Array(W*H*4);
const atlas=createCanvas(8*w,6*h),g=atlas.getContext('2d');
g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
const demo=createCanvas(6*w,2*h),d=demo.getContext('2d');
d.fillStyle='#172330';d.fillRect(0,0,demo.width,demo.height);
const api=createInfected(T);
const kinds=['walker','walker','walker','runner','brute','boss'];
const data=c.createImageData(W,H);
function capture(){
  renderer.render(scene,camera);
  gl.readPixels(0,0,W,H,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
  if(gl.getError())throw Error('GLES readback failed');
  for(let y=0;y<H;y++)data.data.set(pixels.subarray(y*W*4,(y+1)*W*4),(H-1-y)*W*4);
  c.putImageData(data,0,0);
}
for(const [row,kind] of kinds.entries()){
  const z={kind,id:row+3,h:1,speed:1,dead:0,hit:0};
  if(infectedRow(z)!==row)throw Error('Variant mapping differs');
  const group=api.make(z);
  scene.add(group);
  let time=0,top=H,bottom=0,left=W,right=0;
  for(let f=0;f<8;f++){
    while(infectedFrame(z,time)!==f)time+=1/480;
    api.animate(group,z,time);
    capture();
    for(let i=0;i<W*H;i++)if(data.data[i*4+3]){
      const x=i%W,y=Math.floor(i/W);
      top=Math.min(y,top);bottom=Math.max(y,bottom);left=Math.min(x,left);right=Math.max(x,right);
    }
    g.drawImage(cell,f*w,row*h,w,h);
    if(f===1)d.drawImage(cell,row*w,0,w,h);
  }
  console.log(row,kind,'bounds',...[left,top,right,bottom].map(x=>Math.round(x/S)),
     renderer.info.render.calls,'draws',renderer.info.render.triangles,'triangles');
  camera.left=-.205;camera.right=.205;camera.top=1.109;camera.bottom=.596;
  camera.updateProjectionMatrix();
  group.rotation.y=-.32;capture();d.drawImage(cell,row*w,h,w,h);
  camera.left=-128/288;camera.right=128/288;camera.top=312/288;camera.bottom=-8/288;
  camera.updateProjectionMatrix();
  scene.remove(group);
}
writeFileSync(new URL('../art/infected.webp',import.meta.url),atlas.toBuffer('image/webp',92));
if(process.argv[2])writeFileSync(process.argv[2],demo.toBuffer('image/jpeg',95));
gl.destroy();
