// Software renderer. Keep metre coordinates and camera projection identical
// to the WebGL view. The horizon is the vanishing line for the XZ plane.
const PI=Math.PI, TAU=PI*2;
const clamp=(n,min=0,max=1)=>Math.max(min,Math.min(n,max));
const sides=[-1,1];
const ready=img=>img && img.complete && img.naturalWidth;
function image(name){
  const img=new Image();
  img.src='../game/art/'+name+'.webp';
  return img;
}
function surface(w,h=w){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return c.getContext('2d');
}
function oval(g,x,y,w,h,color,angle=0){
  g.fillStyle=color;g.beginPath();
  g.ellipse(x,y,w,h,angle,0,TAU);g.fill();
}
function box(g,x,y,w,h,color){g.fillStyle=color;g.fillRect(x,y,w,h);}
function gradient(g,x,y,u,v,...stops){
  const c=g.createLinearGradient(x,y,u,v);
  stops.forEach((color,i)=>c.addColorStop(i/(stops.length-1),color));
  return c;
}
function glow(g,x,y,r,core,rim){
  const a=g.createRadialGradient(x,y,0,x,y,r);
  a.addColorStop(0,core);a.addColorStop(.29,rim);a.addColorStop(1,'rgba(255,166,66,0)');
  box(g,x-r,y-r,2*r,2*r,a);
}
function polygon(g,points,fill,stroke,width=1){
  if(points.some(q=>!q||q.z<.15))return;
  g.beginPath();
  for(const q of points)g.lineTo(q.x,q.y);
  g.closePath();
  if(fill){g.fillStyle=fill;g.fill();}
  if(stroke){g.strokeStyle=stroke;g.lineWidth=width;g.stroke();}
}
function line(g,a,b,color,width){
  if(!a||!b||a.z<.15||b.z<.15)return;
  g.beginPath();g.moveTo(a.x,a.y);g.lineTo(b.x,b.y);
  g.strokeStyle=color;g.lineWidth=width;g.stroke();
}
const vista=(d,x=0)=>[1622-d*.998605-x*.052815,73-d*.052815+x*.998605];

// Small, fixed spatial buckets for visible terrain detail. Packed coordinates
// in the map export are east/north half-metres. Landmark positions are metres.
function indexMap(D){
  const bins=new Map(), size=160;
  const key=(i,j)=>i*256+j;
  function insert(item){
    const k=key(Math.floor(item.x/size),Math.floor(item.z/size));
    if(!bins.has(k))bins.set(k,[]);
    bins.get(k).push(item);
  }
  const packed=(name,Type)=>{
    const str=atob(D[name]),bytes=new Uint8Array(str.length);
    for(let i=0;i<str.length;i++)bytes[i]=str.charCodeAt(i);
    return new Type(bytes.buffer);
  };
  if(D?.bxy){
    const xy=packed('bxy',Int16Array),ends=packed('bend',Uint32Array);
    const ids=packed('bbld',Uint16Array),holes=packed('bhole',Uint8Array),heights=packed('bh',Uint16Array);
    for(let r=0;r<ids.length;r++){
      if(holes[r])continue;
      const ring=[];
      let x0=Infinity,x1=-Infinity,z0=Infinity,z1=-Infinity;
      for(let k=ends[r];k<ends[r+1];k++){
        const x=xy[k*2]*.5,z=-xy[k*2+1]*.5;
        x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);
        ring.push([x,z]);
      }
      if(ring.length<3)continue;
      const x=(x0+x1)/2,z=(z0+z1)/2;
      const h=heights[ids[r]]/10;
      insert({kind:'block',x,z,h,ring,r:Math.hypot(x1-x0,z1-z0)/2,id:r});
    }
  }
  if(D?.txy){
    const xy=packed('txy',Int16Array),scale=packed('tsize',Uint8Array);
    for(let i=0;i<scale.length;i++){
      const x=xy[i*2]*.5,z=-xy[i*2+1]*.5;
      if(x>-400&&x<1745&&Math.abs(z-73-(x-1622)*.05289)<10)continue;
      insert({kind:'tree',x,z,h:scale[i]*.158,id:i});
    }
  }
  for(const [x,y,r,h,roof] of D?.domes||[])insert({kind:'dome',x,z:-y,h:h+2,roof,r});
  for(const side of sides){
    for(let n=0;n<134;n++){
      const d=26+n*14.7;
      if([178,459,1077,1696].some(v=>Math.abs(d-v)<18))continue;
      const [x,z]=vista(d,side*(15.4+Math.sin(n*5)));
      insert({kind:'tree',x,z,h:10.6+2.1*Math.sin(n*2+side),id:n});
    }
    for(let d=22;d<1980;d+=24){
      if([178,459,1077,1696].some(v=>Math.abs(d-v)<13))continue;
      const [x,z]=vista(d,side*(d<170?5.75:8.38));
      insert({kind:'lamp',x,z,h:5.3});
      if((d-22)%72===0){
        const [u,v]=vista(d+7,side*9.78);
        insert({kind:'flag',x:u,z:v,h:8.6});
      }
    }
  }
  insert({kind:'gate',x:1622,z:73,h:42,r:18});
  insert({kind:'dome',x:1782.9,z:83.8,h:5.5,r:6.8,roof:11,canopy:true});
  return (x,z,r,each)=>{
    const first=Math.floor((x-r)/size),last=Math.floor((x+r)/size);
    for(let i=first;i<=last;i++)for(let j=Math.floor((z-r)/size);j<=Math.floor((z+r)/size);j++){
      const bin=bins.get(key(i,j));
      if(bin)for(const item of bin)each(item);
    }
  };
}

export function makeCanvas(canvas,map){
  const g=canvas.getContext('2d',{alpha:false});
  const sky=image('sky'),tree=image('jacaranda'),arch=image('india-gate');
  const paving=image('paving'),asphalt=image('asphalt'),grass=image('grass');
  const collect=indexMap(window.DELHI);
  const aerial=surface(1680,980),far=surface(490,240),close=surface(1176,640),patch=surface(1536);
  const treeLevels=[];
  const ppm=map.width/12400;
  let ox=Infinity,oz=Infinity,artReady=false;
  function leaves(h){
    if(!treeLevels.length){
      let source=tree;
      for(const height of [300,150,75,38,19]){
        const dst=surface(Math.ceil(height*1.28),height);
        dst.drawImage(source,0,0,dst.canvas.width,dst.canvas.height);
        source=dst.canvas;
        treeLevels.push(source);
      }
    }
    return h>330?tree:treeLevels[h>150?0:h>75?1:h>38?2:h>19?3:4];
  }
  // Higher density near the infantry camera, preserving the public map as
  // the background. Hand-dressed detail follows the same local Vista axis.
  const magnify=12;
  function preparePatch(cam){
    const loaded=!!(ready(asphalt)&&ready(paving)&&ready(grass));
    if(Math.abs(cam.x-ox)<14&&Math.abs(cam.z-oz)<14&&artReady===loaded)return;
    ox=Math.round(cam.x);oz=Math.round(cam.z);artReady=loaded;
    const p=patch;
    p.setTransform(magnify,0,0,magnify,768-ox*magnify,768-oz*magnify);
    p.fillStyle='#9d9d72';p.fillRect(ox-70,oz-70,140,140);
    const span=68, tile=span*2*ppm;
    p.drawImage(map,(ox+6200-span)*ppm,(oz+6200-span)*ppm,tile,tile,ox-span,oz-span,span*2,span*2);
    function tilePattern(img,scale,fallback){
      if(!ready(img))return fallback;
      const a=p.createPattern(img,'repeat');
      a.setTransform(new DOMMatrix().scale(scale/img.width));
      return a;
    }
    const stone=tilePattern(paving,5.8,'#ceaa89');
    const surfaceRoad=tilePattern(asphalt,7.6,'#474c4c');
    const lawn=tilePattern(grass,9,'#858b58');
    p.save();
    p.translate(1622,73);p.rotate(.05284);
    for(const side of sides){
      box(p,-1980,side*14-6,2055,12,lawn);
      box(p,-1980,side*14-6,2055,12,'#547a3257');
    }
    box(p,-1980,-7.5,1812,15,surfaceRoad);
    box(p,-168,-5.85,248,11.7,stone);
    const from=Math.ceil((ox-1622-90)/9)*9,to=Math.min(ox-1622+90,-168);
    for(let x=Math.max(-1980,from);x<to;x+=9)box(p,x,-.079,3,.158,'#fff2bb');
    for(const s of sides){
      box(p,-1980,s*9.14-1.64,1812,3.28,stone);
      box(p,-1980,s*7.14-.065,1812,.13,'#ffedc6');
      for(let d=Math.max(-1980,from);d<to;d+=1.5)box(p,d,s*7.68-.19,1.5,.38,d%3?'#eee1c2':'#33363b');
      box(p,-168,s*4.95-.25,248,.5,'#95422a');
      box(p,-168,s*4.54-.068,248,.136,'#ffdfba');
    }
    for(const cross of [178,459,1077,1696]){
      if(Math.abs(ox-1622+cross)>89)continue;
      box(p,-cross-6,-24,12,48,surfaceRoad);
      for(let i=-6;i<6;i++)for(const a of sides)box(p,-cross+a*8-1.25,i+.22,2.5,.53,'#efead9');
    }
    p.restore();
    collect(ox,oz,88,item=>{
      if(item.kind!=='lamp'&&item.kind!=='tree')return;
      const {x,z,h}=item;
      line(p,{x,y:z,z:1},{x:x-.38*h,y:z-1.46*h,z:1},'#1a26394c',item.kind==='lamp'?.107:.28);
      if(item.kind==='tree'){
        const u=x-.33*h,v=z-1.21*h;
        oval(p,u,v,h*.49,h*.65,'#17232b27',-.35);
        if(ready(tree)){
          p.save();p.translate(x,z);p.transform(1,0,.26,1.64,0,0);p.globalAlpha=.33;
          p.drawImage(leaves(75),-h*.61,-h,1.22*h,h);p.restore();
        }
      }
    });
  }
  function atmosphere(W,H,view){
    const {a,horizon,f}=view;
    box(g,0,0,W,H,gradient(g,0,0,0,H,'#4884b3','#dbe1d7','#bcb695'));
    if(ready(sky)&&horizon>0){
      const width=TAU*f, u=W/2-((a/TAU+.31)%1)*width;
      const skyWidth=sky.naturalWidth;
      for(let x=u+Math.floor(-u/width)*width;x<W;x+=width){
        const left=Math.max(x,0),right=Math.min(W,x+width);
        if(right>left)g.drawImage(sky,(left-x)*skyWidth/width,0,(right-left)*skyWidth/width,
          sky.naturalHeight/2,left,horizon-width*.25,right-left,width*.25);
      }
    }
    const rel=Math.atan2(Math.sin(2.12-a),Math.cos(2.12-a));
    if(Math.abs(rel)<1.35)glow(g,W*.5+f*Math.tan(rel),horizon-f*.42,f*.46,'#fff2bbaa','#fff1c32e');
  }
  let lastX,lastZ,lastA,readyPatch=false;
  function ground(W,H,view,infantry){
    const {cam,a,pitch,horizon,f}=view;
    const cs=Math.cos(a),sn=Math.sin(a);
    const c=Math.max(.08,Math.cos(pitch)),sp=Math.sin(pitch);
    // At a fixed screen Y every ground point has the same camera depth.
    // Align each overhead texture once, and address it with horizontal strips.
    function align(ctx,img,k,offsetX,offsetZ){
      const w=ctx.canvas.width,h=ctx.canvas.height;
      ctx.fillStyle='#b4ac90';ctx.fillRect(0,0,w,h);
      ctx.setTransform(cs*k,-sn*k,sn*k,cs*k,w/2,h*.95);
      ctx.drawImage(img,offsetX,offsetZ);ctx.resetTransform();
    }
    if(!infantry || !readyPatch || cam.x!==lastX || cam.z!==lastZ || Math.abs(a-lastA)>.0006){
      align(infantry?far:aerial,map,1,-(6200+cam.x)*ppm,-(6200+cam.z)*ppm);
      if(infantry){
        preparePatch(cam);
        align(close,patch.canvas,1,(ox-cam.x)*magnify-768,(oz-cam.z)*magnify-768);
      }
      lastX=cam.x;lastZ=cam.z;lastA=a;readyPatch=infantry&&artReady;
    }
    const minDepth=Math.max(.2,cam.y);
    const limit=infantry?610:2750;
    box(g,0,Math.max(0,horizon),W,H,'#d0c6ad');
    for(let y=Math.max(0,Math.floor(horizon));y<H;){
      const gap=Math.max(.2,y-horizon);
      const step=gap<78?1:H>1350||infantry&&gap>156?3:2;
      const depth=minDepth*f/(gap*c),forward=(depth+minDepth*sp)/c;
      if(forward<limit){
        const near=infantry && forward<47;
        const layer=near?close.canvas:infantry?far.canvas:aerial.canvas;
        const m=near?magnify:ppm;
        const w=W*depth*m/f,sy=layer.height*.95-forward*m;
        const sh=Math.max(.23,depth*step*m/(gap*c));
        if(sy>=0&&sy<layer.height)g.drawImage(layer,(layer.width-w)*.5,sy,w,sh,0,y,W,step);
      }
      y+=step;
    }
    // The opaque band reaches the actual edge of the projected terrain,
    // even looking down a steep bank. Fade to the ground beyond that line.
    const rim=minDepth*f/(c*(limit*c-minDepth*sp));
    const start=horizon-H*.29,end=horizon+Math.max(H*.132,2.86*rim);
    const haze=g.createLinearGradient(0,start,0,end);
    const y=clamp((horizon-start)/(end-start),.02,.83);
    haze.addColorStop(0,'#ffe9c800');haze.addColorStop(y,'#e5dac4');
    haze.addColorStop(clamp((horizon+rim+2-start)/(end-start)), '#e5dac4');haze.addColorStop(1,'#e5dac400');
    box(g,0,start,W,end-start,haze);
  }
  function buildings(item,view,infantry){
    const {project,cam,f}=view;
    const ring=item.ring;
    const roof=ring.map(([x,z])=>project(x,item.h,z));
    const ground=ring.map(([x,z])=>project(x,0,z));
    const base=['#bfad94','#dbcdb7','#c7c3b4','#d7b093','#dbd2bd'][item.id%5];
    for(let i=0;i<ring.length;i++){
      const j=(i+1)%ring.length;
      const [x,z]=ring[i],dx=ring[j][0]-x,dz=ring[j][1]-z;
      if(dx*(cam.z-z)-dz*(cam.x-x)<=0)continue;
      const a=ground[i],b=ground[j],c=roof[j],d=roof[i];
      if(Math.min(a.z,b.z,c.z,d.z)<.25)continue;
      const q=dx+.34*dz;
      polygon(g,[a,b,c,d],q>0?base:'#8a827c','#61544232',.5);
      if(Math.abs(a.x-b.x)>15&&Math.max(a.z,b.z)<(infantry?220:540)){
        const levels=Math.min(18,Math.floor(item.h/3.22));
        const count=Math.min(18,Math.floor(Math.hypot(dx,dz)/3.2));
        const pt=(u,v)=>project(x+dx*u,v,z+dz*u);
        for(let row=0;row<levels;row++){
          const y=row*3.22+.82;
          for(let n=0;n<count;n++){
            const left=(n+.2)/count,right=(n+.77)/count;
            polygon(g,[pt(left,y),pt(right,y),pt(right,y+1.84),pt(left,y+1.84)],
              (n+row)%4===0?'#757b79':'#384e57');
          }
        }
      }
    }
    if(cam.y>item.h)polygon(g,roof,base,'#fff9d26b',.62);
    if(item.r>12&&cam.y>item.h&&item.r*f/item.depth>46){
      const pt=project(item.x,item.h+.43,item.z);
      const w=Math.min(9,f*1.58/item.depth);
      box(g,pt.x-w,pt.y-w,2*w,1.33*w,'#877f70');
      box(g,pt.x-w,pt.y-w,2*w,.87*w,'#ebe3ca');
    }
  }
  function scenery(item,view,time){
    const {kind,h,pt}=item;
    const k=view.f/pt.z;
    if(kind==='block'){buildings(item,view,view.cam.y<8);return;}
    if(kind==='tree'){
      const high=view.project(item.x,h,item.z);
      const height=Math.max(h*k*.38,pt.y-high.y);
      const w=h*k*1.26;
      if(height>6)oval(g,pt.x,pt.y,w*.18,height*.049,'#30352a4a');
      if(ready(tree))g.drawImage(leaves(height),pt.x-w*.5,pt.y-height*.976,w,height);
      else oval(g,pt.x,pt.y-height*.59,w*.42,height*.4,'#4c652f');
      return;
    }
    g.save();g.translate(pt.x,pt.y);g.scale(k,k);
    if(kind==='gate'){
      if(ready(arch))g.drawImage(arch,-16,-42,32,42);
      else {
        for(const s of sides)box(g,s*10-5,-31,10,31,'#c1895f');
        box(g,-15,-37,30,13,'#cb9b68');box(g,-16,-31,32,1,'#935836');
        box(g,-11,-42,22,5,'#e6b177');
      }
    }else if(kind==='dome'){
      const y=-item.roof,r=item.r;
      if(item.canopy)for(let i=-2;i<=2;i++)box(g,i*2.74-.39,y,.78,-y,'#ac6541');
      box(g,-r*1.12,y-1.12,r*2.24,1.12,'#a8643c');
      g.fillStyle=gradient(g,-r,0,r,0,'#81422a','#ecb783','#c78f60');
      g.beginPath();g.ellipse(0,y-1,r,h,0,PI,TAU);g.fill();
      box(g,-.22,y-h-3,.44,2.88,'#713620');
    }else if(kind==='lamp'){
      box(g,-.088,-4.48,.176,4.48,'#2b3634');box(g,-.212,-.83,.424,.83,'#273233');
      box(g,-.245,-.8,.49,.1,'#c69346');box(g,-.255,-4.96,.51,.77,'#243737');
      box(g,-.178,-4.84,.356,.55,'#fff1c2');box(g,-.35,-5,.7,.12,'#1b262c');
      oval(g,0,-5,.296,.161,'#202b2e');oval(g,0,-5.2,.08,.08,'#efba55');
    }else if(kind==='flag'){
      box(g,-.066,-8.62,.132,8.62,'#8f673d');oval(g,0,-8.67,.125,.125,'#deb372');
      const ripple=u=>-8.51+u*(.23+.178*Math.sin(7*u-4*time));
      for(let m=0;m<3;m++){
        g.beginPath();
        for(let i=0;i<=16;i++)g.lineTo(3*i/16,ripple(i/16)+m*2/3);
        for(let i=16;i>=0;i--)g.lineTo(3*i/16,ripple(i/16)+(m+1)*2/3+.01);
        g.fillStyle=['#ff8923','#fffef2','#148130'][m];g.fill();
      }
      const y=ripple(.5)+1;
      oval(g,1.5,y,.305,.305,'#0b2473');oval(g,1.5,y,.275,.275,'#fffdf4');
      for(let i=0;i<24;i++)line(g,{x:1.5,y,z:1},{x:1.5+.285*Math.cos(i*PI/12),y:y+.285*Math.sin(i*PI/12),z:1},'#09206e',.017);
    }
    g.restore();
  }
  function relay(base,view,time){
    const p=(dx,y,dz)=>view.project(base.x+dx,(base.y||0)+y,base.z+dz);
    const centre=p(0,0,0);
    if(centre.z<1.4)return;
    g.globalAlpha=clamp((centre.z-1.4)/2.8);
    const k=view.f/centre.z;
    const pad=(r,y)=>Array.from({length:32},(_,i)=>p(r*Math.cos(i*PI/16),y,r*Math.sin(i*PI/16)));
    polygon(g,pad(2,.038),'#192229','#354744',1);
    polygon(g,pad(1.91,.184),'#2a404e','#738596',.079*k);
    for(const r of [1.53,1.16,.41])polygon(g,pad(r,.215),null,'#66effc',Math.max(.71,.035*k));
    polygon(g,pad(.195,.222),'#befefe');
    for(let i=0;i<12;i++){
      const x=Math.cos(i*PI/6),z=Math.sin(i*PI/6);
      line(g,p(x*.45,.214,z*.45),p(x*1.48,.214,z*1.48),'#708390',.024*k);
      line(g,p(x*1.77-z*.178,.22,z*1.77+x*.178),p(x*1.77+z*.178,.22,z*1.77-x*.178),
        i%3?'#33d7ed':'#ffbc30',.074*k);
      if(i%3===0){
        const a=p(x*1.81,.45,z*1.81);
        line(g,p(x*1.81,.1,z*1.81),a,'#8b9998',.131*k);
        if(a.z>.15)glow(g,a.x,a.y,(.31+.07*Math.sin(time*6))*k,'#f2ffff','#36ffddc9');
      }
    }
  }
  return function draw(s,view){
    const W=canvas.width,H=canvas.height,cam=view.cam,groundMode=s.mode==='ground';
    g.setTransform(1,0,0,1,0,0);g.globalAlpha=1;
    g.lineJoin='round';g.lineCap='round';
    atmosphere(W,H,view);
    ground(W,H,view,groundMode);
    const queue=[];
    const radius=groundMode?616:Math.min(1680,1100+cam.y);
    collect(cam.x,cam.z,radius,item=>{
      const dx=item.x-cam.x,dz=item.z-cam.z;
      const d2=dx*dx+dz*dz;
      const range=item.kind==='tree'?(groundMode?372:530):item.kind==='block'?radius:2100;
      if(d2>range*range || (!groundMode&&d2>250**2&&(item.kind==='lamp'||item.kind==='flag')))return;
      const pt=view.project(item.x,0,item.z);
      if(pt.z<.48)return;
      const rad=(item.r||item.h)*view.f/pt.z;
      if(pt.x< -rad||pt.x>W+rad||pt.y>H+rad*2||pt.y< -rad*.45)return;
      if(item.kind==='tree' && rad<5)return;
      if(item.kind==='block' && rad<5.5)return;
      item.pt=pt;item.depth=pt.z;
      queue.push(item);
    });
    if(s.base){
      const pt=view.project(s.base.x,s.base.y||0,s.base.z);
      if(pt.z>1)queue.push({kind:'relay',depth:pt.z,base:s.base});
    }
    for(const u of s.units){
      if(u.hp<=0)continue;
      const pt=view.project(u.x,u.y,u.z);
      const jet=u.kind==='jet',r=jet?11:2.5;
      if(pt.z<.25||Math.abs(pt.x-W/2)>W/2+r*view.f/pt.z||pt.y>H+r*view.f/pt.z||pt.y< -r*view.f/pt.z)continue;
      if(jet){
        const hit=view.project(u.x-u.y*.29,.1,u.z-u.y*.62);
        if(hit.z>1){
          const k=view.f/hit.z;
          oval(g,hit.x,hit.y,6.8*k,2.5*k,'#16192437');
        }
      }
      queue.push({kind:'unit',depth:pt.z,unit:u,pt});
    }
    queue.sort((a,b)=>b.depth-a.depth);
    for(const q of queue){
      if(q.kind==='unit'){
        g.globalAlpha=1;
        if(q.unit.kind==='jet')aircraft(g,q.unit,view,s.time);
        else infantry(g,q.unit,view,s.time);
      }else if(q.kind==='relay'){
        g.globalAlpha=1;relay(q.base,view,s.time);
      }else{
        g.globalAlpha=clamp(1.12-q.depth/(groundMode?510:1730),.1,1);
        if(q.kind==='block')g.globalAlpha=clamp(1.46-q.depth/radius,.12,1);
        if(q.kind==='gate'||q.kind==='dome')g.globalAlpha=clamp(1.1-q.depth/3300);
        scenery(q,view,s.time);
      }
    }
    g.globalAlpha=1;
  };
}

// Local coordinates are right, up, forward. Rotate before projection so the
// silhouette and cockpit follow pitch and roll, including on crossing passes.
function aircraft(g,u,view,t){
  const c=Math.cos(u.a),s=Math.sin(u.a),cb=Math.cos(u.bank||0),sb=Math.sin(u.bank||0);
  const cp=Math.cos(u.pitch||0),sp=Math.sin(u.pitch||0),home=u.team==='in';
  const P=(x,y,z)=>{
    const R=x*cb+y*sb,U=y*cb-x*sb,d=z*cp-U*sp;
    return view.project(u.x+R*c+s*d,u.y+U*cp+z*sp,u.z+R*s-c*d);
  };
  const mid=P(0,0,0),k=view.f/mid.z;
  const rear=mid.z>P(0,0,-5).z;
  const top=home?'#dae4eb':'#8fa68e',side=home?'#8ea6b7':'#405f53',edge='#364e62';
  const tint=home?'#ff7b22':'#e7eddb',stripe=home?'#0a9357':'#00683c';
  const F=(color,...verts)=>polygon(g,verts.map(v=>P(...v)),color,k>4?'#2638496b':null,.62);
  const L=(a,b,col,w)=>line(g,P(...a),P(...b),col,Math.max(.53,k*w));
  if(k<1.85){
    F(side,[0,.24,8],[1,0,2],[6,0,-3],[1,0,-3],[3.7,0,-7],[-3.7,0,-7],[-1,0,-3],[-6,0,-3],[-1,0,2]);
    L([0,0,7],[0,0,-6],top,1.3);
    for(const a of sides)L([a,0,-5],[a*1.5,2,-7],edge,.88);
    if(rear)for(const a of sides){const b=P(a*.63,0,-7);glow(g,b.x,b.y,k*2.7,'#fff2ab','#ff6e2f');}
    return;
  }
  function roundel(a){
    const ring=(r,color)=>polygon(g,Array.from({length:20},(_,n)=>
      P(a*4.13+r*Math.cos(n*PI/10),.082,-2.55+r*Math.sin(n*PI/10))),color);
    ring(.64,tint);ring(.435,'#fff');ring(.255,stripe);
  }
  for(const a of sides){
    const pt=(x,z,h=.06)=>[x*a,h,z];
    F(side,pt(.71,3.7),pt(6.26,-2.73),pt(6.09,-4.5),pt(.83,-3.71));
    F(top,pt(.88,3.66),pt(6.15,-2.79),pt(6,-3.78),pt(.83,-3.33));
    F(side,pt(1.2,2.97),pt(2.7,-3.54),pt(.92,-3.76));
    F(edge,pt(2.18,-3.43),pt(5.84,-3.79),pt(5.82,-3.89),pt(2.13,-3.53));
    L(pt(5.99,-2.69),pt(.92,3.5),'#f9fcff',.068);
    L(pt(2.65,-3.85),pt(2.63,-.52),'#4655637a',.038);
    L(pt(6.09,-4.42),pt(6.29,-1.91),edge,.18);
    L(pt(6.1,-4.41),pt(6.29,-1.87),'#e2e9e6',.091);
    L(pt(6.24,-2.06),pt(6.25,-2.34),a<0?'#ff3b2f':'#4dff8c',.125);
    roundel(a);
    F(top,pt(.91,-3.74,.24),pt(3.66,-6.27,.24),pt(3.36,-7.49,.22),pt(.91,-7.06,.15));
    F(side,pt(1,-6.31,.25),pt(3.51,-6.72,.25),pt(3.36,-7.48,.22),pt(.95,-7.06,.16));
    L(pt(1.2,-4.1,.25),pt(3.56,-6.28,.25),'#edf6fa',.052);
  }
  const shades=home?['#d6e0e7','#abc0cb','#64778c','#384553','#374555','#678094','#b2c0cd','#f7fcff']:
                   ['#9aa994','#6c8c76','#304a3e','#283731','#253b32','#3a544c','#638575','#b3bba6'];
  function shell(sections,palette){
    const faces=[];
    let prev;
    for(const [z,y,w,h] of sections){
      const loop=Array.from({length:8},(_,n)=>P(w*Math.sin(n*PI/4),y+h*Math.cos(n*PI/4),z));
      if(prev)for(let i=0;i<8;i++){
        const j=(i+1)%8,v=[prev[i],prev[j],loop[j],loop[i]];
        faces.push({v,d:v[0].z+v[1].z+v[2].z+v[3].z,color:palette[i]});
      }
      prev=loop;
    }
    faces.sort((a,b)=>b.d-a.d);
    for(const face of faces)polygon(g,face.v,face.color,face.color,.51);
  }
  shell([[8,0,.04,.04],[6,0,.59,.48],[4,0,.8,.68],[2,0,1.4,.81],
         [-2.82,0,1.61,.77],[-5.32,0,1.39,.68],[-6.78,0,1.23,.51]],shades);
  shell([[5.7,.39,.05,.13],[4.71,.53,.41,.62],[3.53,.6,.53,.84],
         [2.36,.65,.49,.65],[1.28,.72,.11,.09]],
        ['#517198','#27536b','#28445d','#12202d','#152334','#112238','#48607a','#96d6f2']);
  L([0,1.42,3.45],[0,1.13,4.78],'#c4eefa',.062);
  for(const a of sides){
    L([a*.22,.884,1.49],[a*.69,.72,-4.67],'#5a7181',.09);
    L([a*.29,.9,1.59],[a*.69,.76,-4.65],'#eef2f4',.05);
    L([a*.97,.55,-2.8],[a*1.07,.49,-4.89],edge,.049);
    F(side,[a*.065,.75,.83],[a*.24,.79,-4.37],[a*.046,.69,-5.93]);
    const tail=(y,z)=>[a*(1.03+y*.285),y,z];
    F(side,tail(.2,-3.12),tail(2.87,-5.77),tail(2.64,-7.14),tail(.24,-6.48));
    F(top,tail(.45,-3.59),tail(2.79,-5.76),tail(2.64,-6.55),tail(.46,-6));
    for(const [i,col] of [tint,'#fff',stripe].entries()){
      const h=2.7-i*.25;
      F(col,tail(h,-5.6),tail(h,-6.93),tail(h-.25,-6.89),tail(h-.25,-5.36));
    }
    L(tail(2.75,-5.76),tail(.43,-3.41),'#eef9fe',.066);
    L(tail(2,-6.48),tail(.41,-5.99),edge,.047);
  }
  if(rear)for(const a of sides){
    const nozzle=(z,r,i)=>P(a*.686+r*Math.cos(i*PI/8),r*Math.sin(i*PI/8)-.1,z);
    for(let i=0;i<16;i++)polygon(g,[nozzle(-6.05,.652,i),nozzle(-6.05,.652,i+1),
      nozzle(-7.44,.53,i+1),nozzle(-7.44,.53,i)],['#66717d','#4c5665','#202f42'][i%3],edge,.49);
    const peak=.5+.5*Math.sin(t*39+a);
    for(const [r,col] of [[.548,'#9aabaf'],[.49,'#26323d'],[.412,'#ff681e'],[.347,'#ffbf5b'],[.21,'#fffce6']]){
      polygon(g,Array.from({length:16},(_,i)=>nozzle(-7.48,r,i)),col);
    }
    const light=P(a*.686,-.1,-7.5);
    glow(g,light.x,light.y,k*(1.58+peak*.4),'#fff3bd','#ff572f8f');
    L([a*.68,-.12,-7.51],[a*.68,-.12,-8.8-.49*peak],'#ffa23f7d',.39);
  }
}

// Articulated projected joints let the same character turn, advance and
// shoulder a weapon without a sprite sheet or direction snapping.
function infantry(g,u,view,t){
  const s=Math.sin(u.a),c=Math.cos(u.a),home=u.team==='in';
  const P=(x,y,z)=>view.project(u.x+c*x+s*z,u.y+y,u.z+s*x-c*z);
  const mid=P(0,.98,0),k=view.f/mid.z;
  if(k<.83)return;
  const rear=mid.z>P(0,.98,-1).z;
  const edge='#172329',dark=home?'#303e32':'#302e32',cloth=home?'#63734a':'#886348';
  const lit=home?'#91a26d':'#b99976',shade=home?'#424f38':'#614638';
  const boot='#222b28',metal='#556064',skin='#97583d';
  const L=(a,b,color,w)=>line(g,P(...a),P(...b),color,Math.max(.44,k*w));
  const E=(x,y,z,w,h,color)=>{
    const b=P(x,y,z);
    if(b.z>.1)oval(g,b.x,b.y,w*view.f/b.z,h*view.f/b.z,color);
  };
  const F=(color,...points)=>polygon(g,points.map(p=>P(...p)),color);
  const stride=clamp(Math.abs(u.speed)/3.4),step=t*10+(u.id||0),walk=Math.sin(step)*stride;
  const bob=.014*Math.sin(t*3)+.05*Math.abs(walk);
  const foot=P(0,0,0);
  if(foot.z>0)oval(g,foot.x,foot.y,k*.48,k*.125,'#15211966',-.088);
  for(const a of sides){
    const d=walk*a,x=a*.13;
    const ankle=[x,.117+stride*Math.max(0,-a*Math.cos(step))*.172,d*.35-.061];
    const knee=[x,.477+.059*d,.145+d*.15],hip=[x,.89+bob,0];
    L(hip,knee,dark,.249);L(hip,knee,cloth,.217);
    L(knee,ankle,shade,.195);
    E(x,.48+.059*d,.145+d*.15,.103,.116,dark);
    L([x,ankle[1]+.152,ankle[2]],ankle,boot,.167);
    L(ankle,[x,ankle[1]-.025,ankle[2]+.16],boot,.147);
    if(k>39){
      L([x+.045,.532+.059*d,.145+d*.15],[x+.045,.476+.059*d,.145+d*.15],lit,.065);
      L([x,.768+bob,d*.064],[x,.693+bob,d*.079],shade,.228);
    }
  }
  const B=(x,y,z)=>[x,y+bob,z];
  L(B(0,.943,0),B(0,1.301,.107),edge,.477);
  L(B(0,.943,0),B(0,1.301,.107),shade,.433);
  L(B(-.142,.888,0),B(.142,.888,0),boot,.135);
  for(const a of sides){
    L(B(a*.128,.937,-.04),B(a*.19,1.37,.082),dark,.096);
    L(B(a*.134,1.22,.076),B(a*.19,1.37,.08),lit,.083);
    const shoulder=B(a*.224,1.349,.114),elbow=B(a*.302,1.076,.241);
    const hand=B(.122,1.31,a>0?.42:.663);
    L(shoulder,elbow,dark,.205);L(shoulder,elbow,cloth,.179);
    L(shoulder,B(a*.264,1.253,.158),lit,.173);
    L(elbow,hand,shade,.147);L(hand,B(.122,1.366,hand[2]),boot,.11);
    L(B(a*.252,1.286,.139),B(a*.276,1.226,.167),home?'#ec9a3a':'#be3d32',.193);
    E(a*.203,.93+bob,-.04,.092,.103,cloth);
  }
  const pitch=u.pitch||0;
  const gun=z=>B(.137,1.373+(z-.19)*Math.sin(pitch),z);
  L(gun(.107),gun(.79),edge,.109);L(gun(.671),gun(1.041),edge,.042);
  L(gun(.52),B(.137,1.16,.551),boot,.073);
  L(B(.137,1.456,.36),B(.137,1.456,.515),metal,.067);
  L(gun(.65),gun(.75),metal,.081);
  if(u.fire>0){
    const b=P(...gun(1.077));
    if(b.z>.11)glow(g,b.x,b.y,k*.335,'#fffbe1','#ff8f2cbd');
  }
  if(rear){
    const panel=(x,y,w,h,z,col)=>F(col,B(x,y,z),B(x+w,y,z),B(x+w,y+h,z),B(x,y+h,z));
    panel(-.21,.944,.42,.485,-.19,edge);
    panel(-.185,.973,.37,.448,-.22,shade);
    panel(-.179,1.237,.358,.165,-.227,cloth);
    panel(-.166,1.382,.33,.021,-.23,lit);
    for(const x of [-.132,.097]){
      panel(x,.983,.036,.396,-.236,dark);
      panel(x-.005,1.213,.046,.044,-.238,metal);
    }
    for(let i=0;i<3;i++)panel(-.091,1.021+i*.061,.182,.024,-.238,dark);
    const flag=home?['#ff8e24','#fcfaea','#158044']:['#d6e8be','#1b6542','#1b6542'];
    flag.forEach((col,i)=>panel(-.063,1.329-i*.026,.126,.027,-.239,col));
    if(home)E(0,1.317+bob,-.241,.011,.011,'#284174');
    L(B(-.144,1.348,-.143),B(-.198,1.707,-.143),boot,.012);
  }
  E(0,1.543+bob,.164,.142,.183,skin);
  E(0,1.495+bob,.159,.148,.115,edge);
  E(0,1.664+bob,.158,.177,.15,dark);
  E(0,1.689+bob,.158,.168,.142,cloth);
  E(-.043,1.742+bob,.154,.097,.062,lit);
  E(.043,1.695+bob,.145,.068,.044,shade);
  L(B(-.154,1.621,.14),B(.154,1.621,.14),boot,.056);
  for(const a of sides)E(a*.143,1.568+bob,.149,.05,.073,shade);
  if(!rear){
    L(B(-.086,1.594,.272),B(.086,1.594,.272),edge,.092);
    L(B(-.071,1.606,.278),B(.058,1.606,.278),'#73909e',.035);
  }
}
