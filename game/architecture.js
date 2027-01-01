// Geometry shared with the terrain build. Packed positions use X east and Z south.
function mappedArchitecture(d) {
  if(!d) return null;
  const arr=(name,type=Uint8Array)=>b64(d[name],type);
  const roofIds=arr('roofIds',Uint16Array), end=arr('roofEnd',Uint32Array), xyz=arr('roofXYZ',Float32Array);
  const kind=arr('kind'), flags=arr('flags'), heading=arr('heading');
  const ids=new Map(Array.from(roofIds,(id,k)=>[id,k]));
  const bridges=new Set(arr('bridgeIds',Uint16Array));
  const types=d.types;
  const boxes=[], tanks=[];
  const featureType=i=>types[kind[i]];
  function slopingRoof(i,t,h){
    const k=ids.get(i);
    if(k===undefined)return false;
    const colour=.88+.18*Math.sin(i*4.739);
    for(let n=end[k];n<end[k+1];n+=9){
      const u=xyz[n+3]-xyz[n],v=xyz[n+4]-xyz[n+1],w=xyz[n+5]-xyz[n+2];
      const a=xyz[n+6]-xyz[n],b=xyz[n+7]-xyz[n+1],c=xyz[n+8]-xyz[n+2];
      const x=v*c-w*b,y=w*a-u*c,z=u*b-v*a,mag=Math.hypot(x,y,z);
      if(mag<1e-6)continue;
      const sign=y<0?-1:1, base=t.pos.length/3;
      for(let v=n;v<n+9;v+=3){
        t.pos.push(xyz[v],h+xyz[v+1],xyz[v+2]);
        t.nrm.push(x*sign/mag,y*sign/mag,z*sign/mag);
        t.col.push(.64*colour,.194*colour,.084*colour);
        t.uv.push(0,0);
      }
      if(sign===1)t.roof.push(base,base+1,base+2);
      else t.roof.push(base,base+2,base+1);
    }
    return true;
  }
  // Populate only the two Blender detail zones. Keep tanks and stairheads
  // inside the actual outer ring, clear of courtyards and of each other.
  function rooftop(i,t,h,p,holes){
    if(slopingRoof(i,t,h) || !(flags[i]&2) || h<4.5 || Math.abs(signedArea(p))<65)return;
    const kind=featureType(i);
    if(['fort_walls','temple','church','mosque','government','monument','roof','bridge','cathedral'].includes(kind))return;
    const angle=heading[i]*Math.PI/180;
    let seed=i+12;
    const rng=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296);
    const xs=p.map(v=>v[0]),zs=p.map(v=>v[1]);
    const left=Math.min(...xs),top=Math.min(...zs),width=Math.max(...xs)-left,depth=Math.max(...zs)-top;
    const accepted=[];
    for(let tries=0;tries<32 && accepted.length<Math.min(5,1+Math.floor(width*depth/360));tries++){
      const x=left+width*rng(),z=top+depth*rng(),tower=rng()<.22,r=tower?2.17:1.1;
      if(accepted.some(([u,v])=>Math.hypot(x-u,z-v)<3.7))continue;
      if(!pointInRing(p,x,z)||holes.some(ring=>pointInRing(ring,x,z)))continue;
      if([p,...holes].some(ring=>ring.some(([u,v],j)=>{
        const q=ring[(j+1)%ring.length],dx=q[0]-u,dz=q[1]-v;
        const w=T.MathUtils.clamp(((x-u)*dx+(z-v)*dz)/(dx*dx+dz*dz||1),0,1);
        return Math.hypot(u+w*dx-x,v+w*dz-z)<r;
      })))continue;
      accepted.push([x,z]);
      if(tower){
        boxes.push([x,h+1.18,z,2.48,2.36,2.94,angle,0xd3bea3],[x,h+2.42,z,2.72,.13,3.19,angle,0xf9ecd4]);
      }else if(rng()<.68){
        const tint=rng()<.82?0x2a3035:0xc8c0ad;
        boxes.push([x,h+.12,z,1.15,.24,1.15,angle,0xaea79c]);
        tanks.push([x,h+.88,z,.57,1.28,.57,0,tint],[x,h+1.57,z,.34,.11,.34,0,0x222522]);
      }else{
        boxes.push([x,h+.42,z,1.55,.84,.76,angle,0xc1c1bc],[x,h+.86,z,1.1,.048,.54,angle,0x4f575a]);
      }
    }
  }
  function install(){
    const matrix=new T.Object3D(), mat=new T.MeshStandardMaterial({roughness:.86});
    for(const [records,geo,label] of [[tanks,new T.CylinderGeometry(1,1,1,10),'Rooftop water tanks'],[boxes,new T.BoxGeometry(),'Stairheads and mechanical equipment']]){
      if(!records.length)continue;
      const m=new T.InstancedMesh(geo,mat,records.length);
      records.forEach(([x,y,z,sx,sy,sz,yaw,rgb],n)=>{
        matrix.position.set(x,y,z);matrix.scale.set(sx,sy,sz);matrix.rotation.y=yaw;matrix.updateMatrix();
        m.setMatrixAt(n,matrix.matrix);m.setColorAt(n,new T.Color(rgb));
      });
      m.name=label;m.receiveShadow=true;scene.add(m);records.length=0;
    }
  }
  return {flags,featureType,bridges,roofIds,rooftop,install};
}

// Four floors and four bays per tile. Independent window reflections, blinds,
// reveals, vents, cornices, masonry courses and recessed balcony rails.
function facadeMaterial(style){
  const canvas=document.createElement('canvas'), side=1024;
  canvas.width=canvas.height=side;
  const g=canvas.getContext('2d');
  const mask=document.createElement('canvas');mask.width=mask.height=side;
  const m=mask.getContext('2d');
  m.fillStyle='#000';m.fillRect(0,0,side,side);
  const box=(x,y,w,h,c)=>{g.fillStyle=c;g.fillRect(x,y,w,h);};
  let seed=117+style;
  const rng=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for(let k=0;k<16;k++){
    g.save();g.translate(k%4*256,(k>>2)*256);
    const glazed=style===1,brick=style===2;
    box(0,0,256,256,glazed?'#d8d6cc':brick?'#c2ada2':'#fffefa');
    if(brick)for(let r=0;r<24;r++)for(let b=-1;b<8;b++){
      const l=Math.floor(166+55*rng());
      const x=b*32+16*(r%2),y=r*256/24;
      box(Math.max(x,0),y+1,x<0?15:Math.min(31,256-x),9.6,'rgb('+l+','+(l-32)+','+(l-47)+')');
    }
    const x=glazed?6:47,w=256-2*x,y=glazed?15:45,h=glazed?207:145;
    if(Math.sin(k*47.2+style*3)>.04){
      const ox=k%4*256,oy=(k>>2)*256;
      m.fillStyle=k%3===2?'#ffe4af':'#f9a656';
      m.fillRect(ox+x+6,oy+y+7,w-12,h-14);
      m.fillStyle='#111';m.fillRect(ox+125,oy+y,6,h);m.fillRect(ox+x,oy+y+h*.24,w,4);
      if(glazed)for(const col of [66,190])m.fillRect(ox+col,oy+y,5,h);
      if(k%2===0){m.fillStyle='#643a2e';m.fillRect(ox+x+6,oy+y+7,w*.43,h-14);}
    }
    box(x-6,y-4,w+12,h+12,'#e4dfd4');
    box(x,y,w,h,'#574f46');
    const light=g.createLinearGradient(0,y,0,y+h);
    light.addColorStop(0,rng()<.46?'#8ba9bb':'#7493a4');light.addColorStop(.52,'#43596a');light.addColorStop(1,'#1d3034');
    box(x+5,y+6,w-10,h-10,light);
    box(x+5,y+6,w-10,11,'#13202a66');
    if(rng()>.5){
      const len=Math.floor(rng()*h*.88);
      for(let s=0;s<len;s+=5)box(x+7,y+s+7,w/2-9,4,'#e5dfd4a0');
    }
    box(x+10,y+8,w*.11,h-16,'#f2f2fb2c');
    box(x+3,y+h*.24,w-6,4,'#bfbbb3');
    box(125,y+2,6,h-4,'#bab9b4');
    if(glazed)for(const col of [66,190])box(col,7,4,228,'#babdc1');
    box(x-8,y+h+7,w+16,11,'#493a2b44');
    box(x-9,y+h+3,w+18,6,'#fff8ed');
    if(!glazed&&rng()<.5){
      box(24,201,208,36,'#51443740');
      for(let u=24;u<=232;u+=13)box(u,154,2,58,'#474337');
      box(21,153,214,4,'#312f29');box(21,208,214,9,'#fbfaf7');
    }
    box(0,0,256,15,'#20160427');box(0,0,256,4,'#4137287a');box(0,247,256,9,'#ffffff');
    g.restore();
  }
  const map=new T.CanvasTexture(canvas);
  map.colorSpace=T.SRGBColorSpace;map.wrapS=map.wrapT=T.RepeatWrapping;
  map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());
  const emissiveMap=new T.CanvasTexture(mask);
  emissiveMap.colorSpace=T.SRGBColorSpace;emissiveMap.wrapS=emissiveMap.wrapT=T.RepeatWrapping;
  return new T.MeshStandardMaterial({map,emissiveMap,emissive:0xffefd8,emissiveIntensity:0,vertexColors:true,roughness:style===1?.42:.86,metalness:style===1?.12:0});
}
