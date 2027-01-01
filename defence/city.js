// The cycling and flight games read the same OSM snapshot. Map pixels are
// north-up, spanning 12.4 km. The radar and both renderers share this layer.
function unpack(data,type){
  const raw=atob(data), bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++) bytes[i]=raw.charCodeAt(i);
  return new type(bytes.buffer);
}
export function mapLayer(D) {
  const read=(k,t=Int16Array)=>unpack(D[k],t);
  const canvas=document.createElement('canvas');
  const n=canvas.width=canvas.height=4096, g=canvas.getContext('2d',{alpha:false});
  const rng=(()=>{let s=225;return ()=>((s=Math.imul(s,1664525)+1013904223>>>0)/4294967296)})();
  g.fillStyle='#978d70';g.fillRect(0,0,n,n);
  for(let i=0;i<35000;i++){
    g.fillStyle=i%2?'#4b583a21':'#ddd19c2d';
    g.fillRect(rng()*n,rng()*n,3+rng()*24,4+rng()*21);
  }
  g.translate(n/2,n/2);g.scale(n/12400,n/12400);
  function path(xy,ends,i) {
    for(let k=ends[i];k<ends[i+1];k++)g.lineTo(xy[2*k]/2,-xy[2*k+1]/2);
  }
  for(const [k,c] of [['p','#536643'],['w','#376775']]){
    const xy=read(k+'xy'),end=read(k+'end',Uint32Array);
    g.fillStyle=c;
    for(let i=0;i<end.length-1;i++){
      g.beginPath();path(xy,end,i);g.fill();
    }
  }
  const trees=read('txy'),ts=read('tsize',Uint8Array);
  for(let i=0;i<ts.length;i++){
    const x=trees[i*2]/2,z=-trees[2*i+1]/2,h=ts[i]*.166;
    g.fillStyle='#122a2288';g.fillRect(x-h*.98,z-h*.3,h,h);
    g.fillStyle=['#39563b','#2f4639','#586936','#556c43'][i%4];
    g.beginPath();g.arc(x,z,h*.56,0,Math.PI*2);g.fill();
  }
  const ways=read('rxy'),end=read('rend',Uint32Array),rw=read('rw',Uint16Array);
  g.lineJoin='round';g.lineCap='round';
  for(let i=0;i<rw.length;i++){
    g.beginPath();path(ways,end,i);
    const w=rw[i]/10;
    if(w>7){g.lineWidth=w+4;g.strokeStyle='#cec09d';g.stroke()}
    g.lineWidth=Math.max(2.1,w);g.strokeStyle=w<3?'#c2b38b':'#525456';g.stroke();
  }
  const xy=read('bxy'),ends=read('bend',Uint32Array),bh=read('bh',Uint16Array);
  const ids=read('bbld',Uint16Array),hole=read('bhole',Uint8Array),colors=read('bcol',Uint8Array);
  for(let pass=0;pass<2;pass++)for(let i=0;i<ids.length;i++){
    if(hole[i])continue;
    const b=ids[i],h=bh[b]/10;g.save();
    if(!pass)g.translate(-.78*h,.48*h);
    g.fillStyle=pass?['#c5b49d','#b9a994','#dfcbb1','#c3bbad','#d4b290'][b%5]:'#2126318a';
    g.beginPath();path(xy,ends,i);g.fill();g.restore();
  }
  g.translate(1622,73);g.rotate(Math.atan2(155.2,2934.5));
  g.fillStyle='#c6a282';g.fillRect(-2550,-9,2550,18);
  g.fillStyle='#7a7469';g.fillRect(-2550,-7.5,2420,15);
  g.fillStyle='#f5db99';for(let i=150;i<2550;i+=14)g.fillRect(-i,-.65,7,1.3);
  g.resetTransform();
  return {map:canvas,xy,ends,bh,ids,hole,colors,trees,ts};
}

// Perspective shared by the 3D camera, the Canvas renderer and HUD. Pitch is
// positive up, yaw turns clockwise, Z increases to the south.
export function follow(s,w,h) {
  const air=s.mode==='air',u=air?s.jet:s.soldier;
  const {a}=u,sa=Math.sin(a),ca=Math.cos(a);
  const f=Math.min(h*.934,w*(air?1.18:1.25));
  const amp=Math.sin(s.time*96)*u.fire;
  const pitch=air?u.pitch*.83-.137:-.045;
  const tilt=air?u.pitch*.83:0;
  const back=air?24.5:4.15,up=air?8.3:2.09,side=air?0:.78;
  const distance=back*Math.cos(tilt)+up*Math.sin(tilt);
  const cam={x:u.x-sa*distance+ca*side,y:u.y+up*Math.cos(tilt)-back*Math.sin(tilt)+amp*(air?.31:.09),z:u.z+ca*distance+sa*side};
  const cp=Math.cos(pitch),sp=Math.sin(pitch);
  function project(x,y,z){
    const dx=x-cam.x,dy=y-cam.y,dz=z-cam.z;
    const front=dx*sa-dz*ca,depth=front*cp+dy*sp;
    const k=f/Math.max(.01,depth);
    return {x:w/2+(dx*ca+dz*sa)*k,y:h/2+(front*sp-dy*cp)*k,z:depth};
  }
  return {w,h,f,cam,a,pitch,project,horizon:h*.5+f*Math.tan(pitch)};
}
