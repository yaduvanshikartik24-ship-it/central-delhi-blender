// Optional rebuild for the fallback night scenery. Node 24, @napi-rs/canvas
// and node-gles-webgl2. HD=1 writes the full-resolution WebP.
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {createCanvas, loadImage, Path2D, DOMMatrix, Image}=require('@napi-rs/canvas');
const native=require('node-gles-webgl2');
import fs from 'node:fs';

const big=process.env.HD;
const w=big?3200:1440,h=big?1600:720;
const root=new URL('../art/',import.meta.url);
const gl=native.createWebGLRenderingContext({width:w,height:h,majorVersion:3,minorVersion:0});
Object.defineProperty(gl,'constructor',{value:{name:'WebGL2RenderingContext'}});
const alloc=gl.createFramebuffer.bind(gl),bind=gl.bindFramebuffer.bind(gl),del=gl.deleteFramebuffer.bind(gl);
Object.defineProperties(gl,{createFramebuffer:{value:()=>({id:alloc()})},bindFramebuffer:{value:(a,b)=>bind(a,b?.id??b)},deleteFramebuffer:{value:b=>del(b?.id??b)}});
const images={};
for(const n of ['jacaranda.webp','asphalt.webp','sky.webp'])images['art/'+n]=await loadImage(fs.readFileSync(new URL(n,root)));
for(const fn of ['texImage2D','texSubImage2D']){
 const raw=gl[fn].bind(gl);
 const wrapped=function(...args){
  const img=args.at(-1);
  if (img && (img instanceof Image || img.getContext)){
   const c=img.getContext?img:createCanvas(img.width,img.height);
   const ctx=c.getContext('2d');if(!img.getContext)ctx.drawImage(img,0,0);
   const data=new Uint8Array(ctx.getImageData(0,0,c.width,c.height).data.buffer);
   args.pop();
   if(fn==='texSubImage2D')args.splice(4,0,c.width,c.height);else args.splice(3,0,c.width,c.height,0);
   args.push(data);
  }
  return raw(...args);
 }
 Object.defineProperty(gl,fn,{value:wrapped});
}

globalThis.WebGL2RenderingContext=class WebGL2RenderingContext {};
import * as T from '../vendor/three.module.min.js';
import {makeAvenue} from '../avenue.js';
import path from 'node:path';
// node-gles-webgl2 handles UNPACK_FLIP_Y_WEBGL for typed arrays natively.
T.TextureLoader.prototype.load=function(src){
 const img=images['art/'+path.basename(src)];
 if(!img)throw Error('Missing '+src);
 const t=new T.Texture(img); t.needsUpdate=true;return t;
};
const noop=()=>{};
function elt(){
 const o=createCanvas(256,256);
 Object.assign(o,{style:{},addEventListener:noop,removeEventListener:noop,classList:{remove:noop,add:noop,toggle:noop},appendChild:noop,setAttribute:noop,querySelector:elt,focus:noop});
 return o;
}
globalThis.document={createElement:elt,createElementNS:elt};
globalThis.window=globalThis;
Object.assign(globalThis,{Image,DOMMatrix,Path2D,innerWidth:w,innerHeight:h,devicePixelRatio:1,addEventListener:noop,removeEventListener:noop,requestAnimationFrame:noop});
const canvas=elt();canvas.width=w;canvas.height=h;gl.canvas=canvas;canvas.getContext=()=>gl;

const stage=makeAvenue(canvas,gl);
stage.draw({x:0,z:1.5},w,h,h*.69,0,0);
const pix=new Uint8Array(w*h*4);gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pix);
const sc=createCanvas(w,h),g=sc.getContext('2d'),f=g.createImageData(w,h);
for(let y=0;y<h;y++)f.data.set(pix.subarray(y*w*4,(y+1)*w*4),(h-y-1)*w*4);
g.putImageData(f,0,0);
if(gl.getError()!==0)throw Error('GLES rendering failed');
if(big)fs.writeFileSync(new URL('avenue.webp',root),sc.toBuffer('image/webp',95));
else fs.writeFileSync(process.argv[2]||'preview.jpg',sc.toBuffer('image/jpeg',95));
console.log(w,h,stage.renderer.info.render.calls);
gl.destroy();
