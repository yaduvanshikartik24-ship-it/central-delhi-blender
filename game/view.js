import {createInfected,infectedRow,infectedFrame} from './infected.js';

// Shared projection. On narrow phones the camera uses a broader horizontal
// field of view, while sight placement and picking still agree exactly.
export function projection(w,h,player){
  const f=Math.max(w*.45,Math.min(h*1.035,w*.99));
  return {w,h,f,project(x,y,z){
    const k=f/Math.max(.07,player.z-z);
    return {x:w*.5+(x-player.x)*k,y:h*.5+(1.6-y)*k,k};
  }};
}

export async function webgl(canvas,gl){
  const [T,{makeAvenue}]=await Promise.all([import('./vendor/three.module.min.js'),import('./avenue.js')]);
  const world=makeAvenue(canvas,gl),actors=new Map(),art=createInfected(T);
  const stamp=document.createElement('canvas');stamp.width=stamp.height=64;
  const ctx=stamp.getContext('2d'),g=ctx.createRadialGradient(32,32,0,32,32,32);
  g.addColorStop(0,'#000000ec');g.addColorStop(.53,'#000000aa');g.addColorStop(1,'#00000000');
  ctx.fillStyle=g;ctx.fillRect(0,0,64,64);
  const shadow=new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-Math.PI/2),
    new T.MeshBasicMaterial({map:new T.CanvasTexture(stamp),transparent:true,depthWrite:false}));
  return (s,v,fire)=>{
    for(const [z,pair] of actors)if(!s.zombies.includes(z)){
      world.models.remove(pair.model,pair.base);
      art.dispose(pair.model);actors.delete(z);
    }
    for(const z of s.zombies){
      if(!actors.has(z)){
        const model=art.make(z),base=shadow.clone();
        actors.set(z,{model,base});world.models.add(base,model);
      }
      const {model,base}=actors.get(z);
      const sink=Math.max(0,(z.dead-.48)*4);
      model.rotation.y=z.a;
      model.position.set(z.x,-sink,z.z);
      art.animate(model,z,s.time);
      base.position.set(z.x,.005,z.z);
      base.scale.setScalar(z.h*.96*Math.max(0,1-sink));
    }
    world.draw(s.player,v.w,v.h,v.f,s.time,fire);
  };
}

export async function loadBitmap(url){
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
}

export async function software(canvas){
  const ctx=canvas.getContext('2d',{alpha:false});
  const [street,sheet]=await Promise.all(['art/avenue.webp','art/infected.webp'].map(loadBitmap));
  return (s,v)=>{
    const {w,h,f,project}=v;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    const zoom=1+(1.5-s.player.z)*.014;
    // Keep the panorama covering tall screens even at maximum retreat.
    const H=Math.max(h,Math.max(h,f/.69)*zoom),W=2*H;
    const x=(w-W)*.5-s.player.x*f/30,y=(h-H)*.5;
    ctx.fillStyle='#18262d';ctx.fillRect(0,0,w,h);
    ctx.drawImage(street,x,y,W,H);
    // Contact shadows and faint reflections of the same animated figures.
    const bodies=s.zombies.slice().sort((a,b)=>a.z-b.z);
    for(const z of bodies){
      const p=project(z.x,0,z.z),size=z.h*p.k;
      if(p.y>h+size*.08)continue;
      ctx.fillStyle='#000912bb';ctx.beginPath();
      ctx.ellipse(p.x,p.y,size*.32,size*.047,0,0,6.284);ctx.fill();
      if(!z.dead){
        ctx.save();ctx.globalAlpha=.13;ctx.translate(p.x,p.y);ctx.scale(1,-.81);
        const k=size/288;
        ctx.drawImage(sheet,infectedFrame(z,s.time)*256,infectedRow(z)*320,256,320,-128*k,-312*k,256*k,320*k);
        ctx.restore();
      }
    }
    for(const z of bodies){
      const p=project(z.x,0,z.z),k=z.h*p.k/288;
      ctx.save();
      ctx.translate(p.x,p.y);
      if(z.dead){
        ctx.rotate(Math.min(1,z.dead*2.8)*(z.id%2?1:-1)*1.48);
        ctx.globalAlpha=Math.max(0,1-z.dead*1.4);
      }else if(z.hit>0)ctx.rotate((z.id%2?1:-1)*z.hit*.26);
      const pose=infectedFrame(z,z.stun?0:s.time);
      ctx.drawImage(sheet,pose*256,infectedRow(z)*320,256,320,-128*k,-312*k,256*k,320*k);
      if(z.hit>.085&&!z.dead){
        ctx.globalCompositeOperation='lighter';ctx.globalAlpha=.58;
        ctx.drawImage(sheet,pose*256,infectedRow(z)*320,256,320,-128*k,-312*k,256*k,320*k);
      }
      ctx.restore();
    }
  };
}
