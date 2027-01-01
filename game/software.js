// Canvas perspective renderer for browsers that cannot create a WebGL 2 context.
// Same world coordinates, collisions, checkpoints, controls and acceleration.
// Plan views are cached locally and sampled a scanline at a time in perspective.
function drawSoftware(dt) {
  if (!drawSoftware.view) drawSoftware.view = makeSoftwareView();
  drawSoftware.view(dt);
}

function makeSoftwareView() {
  const g = canvas.getContext('2d', {alpha:false});
  const pi = Math.PI;
  const surface = (w,h=w) => {
    const layer=document.createElement('canvas');
    layer.width=w; layer.height=h;
    return layer.getContext('2d');
  };
  const image=src=>{const img=new Image();img.src=src;return img;};
  const tree=image('art/jacaranda.webp');
  const gateArt=image('art/india-gate.webp'), pavingArt=image('art/paving.webp');
  const skyArt=sky.material.uniforms.panorama.value;
  const foliage=[];
  function canopy(pixels){
    // Pre-filter distant foliage once instead of shrinking a 768px image
    // hundreds of times every frame on a low-power device.
    if(!foliage.length){
      let src=tree;
      for(const h of [300,150,75,38,19]) {
        const level=surface(Math.round(h*1.28),h);
        level.drawImage(src,0,0,level.canvas.width,h);
        src=level.canvas;
        foliage.push(src);
      }
    }
    return pixels>300?tree:foliage[pixels>150?0:pixels>75?1:pixels>38?2:pixels>19?3:4];
  }
  const loaded=im=>im && im.complete && im.naturalWidth;
  const plan=surface(2048), aligned=surface(1200,600);
  // A second, much smaller ground tile provides centimetre-scale detail
  // close to the tyre without increasing the cost of the distant map.
  const near=surface(1344), precise=surface(768,384), finePP=42;
  let originX=Infinity,originZ=Infinity,pavementReady=false;
  let nearX=Infinity,nearZ=Infinity;
  const soft=surface(128);
  const radial=soft.createRadialGradient(64,64,0,64,64,64);
  radial.addColorStop(0,'#0a1214d0');radial.addColorStop(.45,'#0a121466');
  radial.addColorStop(1,'#0a121400');soft.fillStyle=radial;soft.fillRect(0,0,128,128);
  const glow=surface(128);
  const light=glow.createRadialGradient(64,64,0,64,64,64);
  light.addColorStop(0,'#ffffe6fa');light.addColorStop(.15,'#ffdc89c0');
  light.addColorStop(.43,'#ff983a4c');light.addColorStop(1,'#ff7b2600');
  glow.fillStyle=light;glow.fillRect(0,0,128,128);
  let shadowTree=null;
  const pp=10; // plan pixels per metre
  let time=0;
  const bins=new Map();
  function put(type,x,z,size=0,info=null){
    const key=gridKey(Math.floor(x/96),Math.floor(z/96));
    if(!bins.has(key)) bins.set(key,[]);
    bins.get(key).push({type,x,z,size,info});
  }
  // OSM node 3686760511, distinct from the centre of the park.
  put('nationalFlag',635.8411,-2048.3711,63);
  for(let k=0;k<tsize.length;k++){
    const x=txy[k*2]*S, z=-txy[k*2+1]*S;
    if(x>-380 && x<1750 && Math.abs(z-lm.india_gate[1]-(x-lm.india_gate[0])*Math.tan(theta))<9.5)continue;
    put('tree',x,z,tsize[k]*.166,k);
  }
  for (const s of [-1,1]){
    for(let i=0;i<128;i++){
      const d=27+15.3*i;
      if([178,459,1077,1696].some(c=>Math.abs(d-c)<24))continue;
      put('tree',...vista(d,s*(15+Math.sin(i*2.3)*2)),11+Math.sin(i*22.8+s)*2.5,i+s);
    }
    for(let d=-76;d<167;d+=18) {
      if(Math.abs(d)<17)continue;
      put('lamp',...vista(d,s*5.6),5.3);
      if(d%36===-4 || d%36===32)put('flag',...vista(d+7,s*6.17),8.8);
      for(let n=0;n<3;n++)put('pot',...vista(d+2+n*1.3,s*6),.8);
    }
    for(let d=196;d<1976;d+=33) if(![459,1077,1696].some(c=>Math.abs(c-d)<20)) {
      put('lamp',...vista(d,s*6.7),5.3);
    }
    for(let i=0;i<12;i++)for(const end of [-1,1])put('pot',...vista(end*8.8,s*(5.85+i*.8)),.83);
  }
  for(const [x,y,r,h,roof] of D.domes)put('dome',x,-y,roof+h+2,{r,h,roof});
  if(lm.canopy)put('canopy',...lm.canopy,20);
  // Pre-index bounding boxes once. A road may cross the visible area even
  // when there isn't a single OSM node near the player.
  const roadBounds=roads.map(({pts,w})=>{
    let x0=Infinity,z0=Infinity,x1=-Infinity,z1=-Infinity;
    for(const [x,z] of pts){x0=Math.min(x0,x);x1=Math.max(x1,x);z0=Math.min(z0,z);z1=Math.max(z1,z);}
    return {pts,w,x0,x1,z0,z1};
  });
  // Trace the inner carriageway rather than drawing a perfect circle.
  const inner=roadBounds.find(r=>r.w>6 && r.x1-r.x0>225 && r.x1-r.x0<285 &&
    r.z1-r.z0>225 && r.z1-r.z0<285 && r.pts.length>25 &&
    Math.hypot((r.x0+r.x1)/2-666,(r.z0+r.z1)/2+2129)<24);
  if(inner){
    const mx=(inner.x0+inner.x1)/2,mz=(inner.z0+inner.z1)/2;
    for(let i=1;i<inner.pts.length-1;i+=3){
      const [x,z]=inner.pts[i],d=Math.hypot(x-mx,z-mz);
      const nx=(x-mx)/d,nz=(z-mz)/d;
      const lx=x+nx*(inner.w*.5+2.6),lz=z+nz*(inner.w*.5+2.6);
      if(blocked(lx,lz))continue;
      put('lamp',lx,lz,5.3);
      for(const shift of [-2.1,-1.1,1.1,2.1])put('pot',lx+shift*nz,lz-shift*nx,.85);
    }
  }
  const stone=surface(48);
  stone.fillStyle='#af8a6a';stone.fillRect(0,0,48,48);
  for(let i=0;i<4;i++)for(let j=0;j<8;j++){
    stone.fillStyle=['#d7b68c','#d3ae8d','#d2b89b','#dabe9b'][(i*i+j*3+i*j)%4];
    stone.fillRect(i*12,j*6,11,5);
  }
  const paving=plan.createPattern(stone.canvas,'repeat');
  paving.setTransform(new DOMMatrix().scale(1/pp));
  const groundArt=(img,fallback,scale)=>{
    if(!loaded(img))return fallback;
    const pat=plan.createPattern(img,'repeat');
    pat.setTransform(new DOMMatrix().scale(scale/img.width));
    return pat;
  };
  function bakePlan(plan,pp,x,z,nearby){
    const half=plan.canvas.width/2, radius=half/pp+14;
    const visible=r=>r.x0<x+radius&&r.x1>x-radius&&r.z0<z+radius&&r.z1>z-radius;
    plan.setTransform(pp,0,0,pp,half-pp*x,half-pp*z);
    const path=pts=>{plan.moveTo(...pts[0]);for(let i=1;i<pts.length;i++)plan.lineTo(...pts[i]);};
    const road=groundArt(asphaltTex.image,'#67676b',9);
    const grass=groundArt(grassTex.image,'#879563',14);
    const granite=groundArt(pavingArt,paving,5.6);
    const fill=(shape,color)=>{
      plan.fillStyle=color; plan.beginPath();path(shape.p);
      for(const hole of shape.holes)path(hole);
      plan.fill('evenodd');
    };
    plan.fillStyle=Math.hypot(x-666,z+2129)<440?granite:'#b8a78e';
    plan.fillRect(x-108,z-108,216,216);
    for (const shape of parks) if(visible(shape)) {
      fill(shape,grass); fill(shape,'#59803268');
    }
    for (const shape of waterPolys) if(visible(shape)) fill(shape,'#6da2ae');
    plan.lineCap=plan.lineJoin='round';
    const stroke=(pts,w,color)=>{
      plan.beginPath(); path(pts); plan.strokeStyle=color;plan.lineWidth=w;plan.stroke();
    };
    const list=roadBounds.filter(visible).sort((a,b)=>a.w-b.w);
    // Paved shoulders, painted kerbs and worn lane stripes are baked into
    // the local map. Asphalt is the last pass so junctions remain open.
    const major=list.filter(r=>r.w>=8);
    for(const r of major)stroke(r.pts,r.w+4.5,granite);
    for(const r of list) stroke(r.pts,r.w+.6,'#c6af94');
    plan.lineCap='butt';
    for(const r of major)stroke(r.pts,r.w+.61,'#383936');
    plan.setLineDash([1.3,1.3]);
    for(const r of major)stroke(r.pts,r.w+.61,'#e6dbb9');
    plan.setLineDash([]);
    for(const r of major)stroke(r.pts,r.w,'#f9eccc');
    plan.lineCap='round';
    for(const r of list) stroke(r.pts,r.w>=8?r.w-.26:r.w,r.w>=3?road:'#d1bb9a');
    plan.setLineDash([3,5]);
    for(const r of major)stroke(r.pts,.14,'#f9dea1');
    plan.setLineDash([]);
    plan.save();
    plan.translate(...lm.india_gate);plan.rotate(theta);
    const rect=(c,a,b,w,h)=>{plan.fillStyle=c;plan.fillRect(a,b,w,h);};
    rect(road,-1987,-6,1820,12);
    const start=Math.max(-1984,Math.floor((x-lm.india_gate[0]-128)/9)*9);
    const end=Math.min(-167,x-lm.india_gate[0]+128);
    for(let d=start;d<end;d+=9)rect('#f7eeda',d,-.075,3,.15);
    for(const s of [-1,1]){
      for(const [a,b] of [[192,442],[475,1058],[1093,1679],[1720,1976]]){
        rect(granite,-b,s*7.7-1.7,b-a,3.4);
        rect('#ff996c47',-b,s*7.7-1.7,b-a,3.4);
        rect('#edc58b',-b,s*8.2-.17,b-a,.34);
        rect('#f4e7c4',-b,s*5.62-.065,b-a,.13);
      }
      for(let d=start;d<end;d+=1.5) {
        if([178,459,1077,1696].some(c=>Math.abs(c+d)<17)) continue;
        rect((d%3)?'#f5e6d2':'#282b2c',d,s*6.14-.18,1.5,.36);
      }
    }
    // Warm jointed paving, worn edges and a narrow red sandstone inlay.
    if(Math.abs(x-lm.india_gate[0])<330 && Math.abs(z-lm.india_gate[1])<200){
      rect(granite,-167,-8.15,262,16.3);
      rect('#ffc48b5e',-167,-8.15,262,16.3);
      rect('#ac563749',-15,-22.5,30,45);
      for(const s of [-1,1]){
        rect('#99472d',-167,s*4.9-.27,262,.54);
        rect('#ffdfb3',-167,s*4.54-.08,262,.16);
        rect('#a65b39',-167,s*5.6-.24,262,.48);
        rect('#ffd490',-167,s*5.6-.16,262,.32);
        rect('#171d2f48',-8,s*10-5,16,10);
      }
    }
    plan.restore();
    // Soft projected tree and lamppost shadows. Their positions stay fixed
    // in world space and move through the view with the mapped road.
    for(const item of nearby){
      if(Math.abs(item.x-x)>radius || Math.abs(item.z-z)>radius)continue;
      if(item.type==='tree'){
        const h=item.size;
        const sx=item.x-h*.35,sz=item.z-h*1.24;
        if(loaded(tree)) {
          if(!shadowTree){
            const shadow=surface(192,150);
            shadow.drawImage(canopy(145),0,0,192,150);
            shadow.globalCompositeOperation='source-in';shadow.fillStyle='#081528';shadow.fillRect(0,0,192,150);
            shadowTree=shadow.canvas;
          }
          plan.save();plan.translate(item.x,item.z);
          plan.transform(1,-.16,.39,1.58,0,0);plan.globalAlpha=.34;
          plan.drawImage(shadowTree,-h*.64,-h*.98,h*1.28,h);plan.restore();
        }
        plan.save();plan.globalAlpha=.31;
        plan.drawImage(soft.canvas,sx-.54*h,sz-.72*h,h*1.08,h*1.44);
        plan.globalAlpha=.75;
        plan.drawImage(soft.canvas,item.x-.13*h,item.z-.13*h,.26*h,.26*h);
        plan.restore();
      } else if(item.type==='lamp'||item.type==='flag'){
        stroke([[item.x,item.z],[item.x-item.size*.43,item.z-item.size*1.68]],.115,'#22263144');
      }
    }
  }

  // Render the gate's two masonry elevations into one transparent sprite.
  // The open central arch and the piers are projected separately below.
  const face=surface(768,1008);
  function makeFacade(){
    const c=face;
    c.setTransform(24,0,0,-24,384,1008);
    const block=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    const disc=(color,x,y,r)=>{c.beginPath();c.arc(x,y,r,0,pi*2);c.fillStyle=color;c.fill();};
    c.save();c.beginPath();c.moveTo(-15,0);c.lineTo(-5.05,0);c.lineTo(-5.05,19.65);
    c.arc(0,19.65,5.05,pi,0,true);c.lineTo(5.05,0);c.lineTo(15,0);c.lineTo(15,29);
    c.lineTo(-15,29);c.closePath();c.clip();
    block('#ba815d',-15,0,30,29);
    for(let i=-16;i<15;i++)for(let j=0;j<56;j++){
      const b=209+Math.floor(9*Math.sin(i*17+j*31));
      block('rgb('+b+','+(b-47)+','+(b-85)+')',i+.5*(j&1),j/2,.986,.48);
    }
    for (const s of [-1,1]){
      const x=s*11.32;
      block('#6d3627',x-3.67,0,7.34,21.5);
      block('#edbb86',x-3.49,.25,6.98,21.06);
      for(let i=0;i<39;i++)block('#be79575c',x-3.49,i*.55,6.98,.06);
      for(const [y,h] of [[.05,.68],[3.22,.24],[13.45,.43],[19.38,.24],[21.26,.21]]) {
        block('#814e32',s*10-5,y-.18,10,h);block('#f7d3a0',s*10-5,y,10,h);
      }
      disc('#8b5437',x,23.9,1.52);disc('#f6cc99',x,24.08,1.49);disc('#dba676',x,24.16,1.19);
    }
    c.restore();
    c.beginPath();c.arc(0,19.65,5.46,pi,0,true);c.lineWidth=.8;c.strokeStyle='#f8cd98';c.stroke();
    block('#a87147',-.43,24.4,.86,1.58);
    for(const [y,w,h,color] of [[26.8,30,.51,'#f0bd81'],[27.31,30.6,1.3,'#6d3c24'],[28.53,32,.71,'#efc08b'],
      [29.24,29.4,2.72,'#ce905d'],[31.96,28.9,2,'#e5ae72'],[33.96,23,5.4,'#dca775'],
      [39.36,13,.86,'#f1c692'],[40.22,7.7,1.35,'#b47642'],[41.57,7.91,.43,'#f6cc99']])block(color,-w/2,y,w,h);
    for(let i=-13;i<=13;i++)block('#d59362',i*1.11-.35,27.74,.7,.85);
    for(const s of [-1,1]){disc('#7e482f',s*6.7,36.5,1.18);disc('#f2c591',s*6.7,36.75,1.16);}
    block('#805237',-5.5,34.97,11,3);block('#f2c592',-5.5,35.17,11,3);
    c.scale(1,-1);c.font='bold 1.94px Georgia,serif';c.textAlign='center';c.fillStyle='#552b18';
    c.fillText('I N D I A',0,-35.93);
  }
  makeFacade();

  // Reuse one painted bay per lighting condition. The OSM arcs are short
  // straight edges, so the number of bays follows each edge's length.
  function arcadeBay(shaded,variant,lit) {
    const c=surface(112,300);
    const rect=(x,y,w,h,col)=>{c.fillStyle=col;c.fillRect(x,y,w,h);};
    const ivory='#fff7e4', stone='#d8cdb6';
    rect(0,0,112,300,'#f2e8d5');
    // Roof balustrade, coping and the dark shadow beneath the cornice.
    for(let x=1;x<112;x+=11){
      rect(x,4,7,17,'#a99882');rect(x+1,8,6,13,'#bdae99');
      rect(x+6,7,2,14,ivory);
    }
    for(const [y,h,col] of [[0,4,ivory],[21,5,stone],[26,6,ivory],[32,8,'#918575'],[40,4,stone],
      [126,7,'#998e82'],[133,8,ivory],[141,4,'#bbab95'],[145,7,ivory]])rect(0,y,112,h,col);
    // Arched upper sash, fanlight, clerestory and projecting sill.
    for(const [x,y,r,col] of [[58,83,31,'#bdae95'],[55,80,30,ivory],[55,80,22,'#38444a']]){
      c.beginPath();c.arc(x,y,r,Math.PI,Math.PI*2);c.fillStyle=col;c.fill();
      rect(x-r,y,2*r,122-y,col);
    }
    rect(36,83,38,34,'#536364');
    for(let i=0;i<=6;i++){
      const a=pi*i/6;
      c.strokeStyle='#cabda9';c.lineWidth=2;
      c.beginPath();c.moveTo(55,80);c.lineTo(55+22*Math.cos(a),80-22*Math.sin(a));c.stroke();
    }
    rect(53,80,3,40,ivory);rect(33,94,44,2,stone);
    rect(22,119,68,6,ivory);rect(25,125,66,4,'#998972');
    // Recessed promenade, shopfront glazing, column bases and capitals.
    rect(0,152,112,132,'#493e35');rect(0,164,112,115,'#64574b');
    rect(12,184,88,87,'#202e34');rect(20,192,31,69,'#43545a');rect(57,192,35,69,'#32444a');
    const tint=['#3e544d','#914934','#254057','#6b4925'][variant];
    rect(20,207,72,3,'#1a2c35');rect(17,165,85,19,tint);
    rect(17,183,85,2,'#edc084');
    c.font='bold 11px serif';c.textAlign='center';c.fillStyle='#ffe9be';
    c.fillText(['BOOKS','CAFÉ','TEXTILES','TEA'][variant],60,178);
    for(let i=0;i<4;i++){
      rect(19+20*i,188,19,6,'#f2d69b56');
      rect(20+20*i,191,1.4,70,'#c8d7de5c');
      rect(23+20*i,248-(i*5+variant*3)%11,9,12,'#d6ae746b');
    }
    if(variant%2===1) {
      for(let j=0;j<8;j++)rect(33,84+j*4,44,2,'#dfcbae6b');
    }
    rect(0,271,112,13,'#a8997f');rect(0,284,112,16,'#dfcfab');
    rect(0,284,112,2,'#f9f0d7');rect(0,291,112,3,'#988873');
    const shaft=c.createLinearGradient(0,0,20,0);
    shaft.addColorStop(0,'#948a77');shaft.addColorStop(.31,'#d4c9b4');
    shaft.addColorStop(.75,ivory);shaft.addColorStop(1,'#ddd0b8');
    rect(16,157,12,118,'#171a214f');rect(0,161,20,112,shaft);
    for(const [y,w,h,col] of [[152,28,6,ivory],[158,24,3,'#b7a98c'],[161,23,5,ivory],
      [166,21,3,'#998d7b'],[261,22,5,ivory],[266,24,4,stone],[270,27,14,ivory]])rect(0,y,w,h,col);
    if(shaded) rect(0,0,112,300,'#23324447');
    if(lit) {
      const litGlass=c.createLinearGradient(0,194,0,267);
      litGlass.addColorStop(0,'#ffefaeef');litGlass.addColorStop(.74,'#ffb34f79');litGlass.addColorStop(1,'#ff8e230f');
      rect(20,192,31,69,litGlass);rect(57,192,35,69,litGlass);
      if(variant!==1) {
        rect(35,82,17,11,'#ffe094ea');rect(57,82,18,11,'#ffe094ea');
        rect(35,97,17,20,'#ffbe62cc');rect(57,97,18,20,'#ffbe62cc');
      }
    }
    return c.canvas;
  }
  const arcades=[false,true].map(lit=>[false,true].map(shaded=>[0,1,2,3].map(variant=>arcadeBay(shaded,variant,lit))));
  const [cpX,cpZ]=lm.connaught_place;
  const arcadeBlocks=new Set(footprints.filter(b=>
    Math.hypot((b.x0+b.x1)/2-cpX,(b.z0+b.z1)/2-cpZ)<490 &&
    bh[b.i]>=75 && bh[b.i]<=240 && Math.abs(signedArea(b.p))>450));


  // Paint the three aspects of an auto once. Foreshortening the two visible
  // faces according to the viewing angle keeps traffic cheap on a CPU.
  function autoPanel(side,front) {
    const w=side?252:138, c=surface(w,183);
    const fill=(x,y,a,b,col)=>{c.fillStyle=col;c.fillRect(x,y,a,b);};
    const round=(x,y,a,b,r,col)=>{
      c.beginPath();c.roundRect(x,y,a,b,r);c.fillStyle=col;c.fill();
    };
    const shade=(top,bottom,y=0,dy=80)=>{
      const v=c.createLinearGradient(0,y,0,y+dy);
      v.addColorStop(0,top);v.addColorStop(1,bottom);return v;
    };
    const yellow=shade('#ffe058','#db850a'),paint=shade('#2baf59','#00663e',93,61);
    const dark='#1a2425', glass=shade('#7692a3','#273541',26,70);
    const wheel=x=>{
      round(x-10,137,20,46,7,'#14191a');
      for(let j=0;j<3;j++)fill(x-7+j*6,157,1.5,25,'#393d3a');
    };
    if(side){
      for(const x of [43,216]){
        for(const [r,col] of [[24,'#101619'],[14,'#aca994'],[10,'#626b67'],[4,dark]]){
          c.beginPath();c.arc(x,159,r,0,2*pi);c.fillStyle=col;c.fill();
        }
      }
      fill(15,68,206,78,dark);
      fill(21,23,19,102,yellow);
      fill(40,31,148,42,'#404848');
      round(132,73,38,52,13,'#f4d4a1');
      round(140,54,24,27,9,'#bd7648');
      round(139,50,24,11,5,dark);
      fill(103,26,5,91,'#faab13');
      round(4,92,105,47,6,paint);fill(6,95,102,5,'#8cca81');
      round(179,94,72,44,10,paint);
      c.beginPath();c.moveTo(183,100);c.lineTo(188,25);c.lineTo(210,25);c.lineTo(232,100);
      c.fillStyle=glass;c.fill();c.strokeStyle=yellow;c.lineWidth=6;c.stroke();
      fill(1,113,6,13,'#e76935');fill(239,107,13,12,'#fff2c3');
      round(91,139,97,10,4,'#748077');round(9,5,207,29,12,yellow);
    }else{
      wheel(22);wheel(w-22);
      if(front)wheel(w/2);
      round(4,91,w-8,66,12,paint);
      round(1,4,w-2,93,20,yellow);
      round(5,13,w-10,5,2,'#ffe183');
      round(1,90,w-2,9,4,'#467237');
      round(4,96,w-8,4,2,'#90bf83');
      if(front){
        round(10,24,118,65,9,dark); round(14,27,110,58,7,glass);
        round(52,59,34,26,8,'#69685c'); round(58,42,21,23,9,'#494138');
        fill(19,34,98,4,'#cbe6f25f');
        c.beginPath();c.moveTo(65,84);c.lineTo(100,52);c.strokeStyle=dark;c.lineWidth=3;c.stroke();
        round(56,117,27,31,12,'#00693f');
      }else{
        round(24,27,90,42,6,dark);round(29,31,80,32,4,glass);
        fill(29,32,80,4,'#deeef257');fill(48,65,42,2,'#93938b');
        for(let i=0;i<4;i++)fill(42,105+4*i,54,2,'#17372c');
      }
      for(const x of [21,117]){
        round(x-11,103,22,19,6,dark);round(x-8,105,16,14,5,front?'#fff5ca':'#ed3219');
        fill(x-7,106,14,4,front?'#fdc742':'#ff9550');
      }
      round(49,front?107:124,40,13,2,'#ffbd14');
      c.font='bold 8px sans-serif';c.textAlign='center';c.fillStyle=dark;
      c.fillText('DELHI',69,front?117:134);
      round(3,148,132,9,4,'#242d2e');fill(9,148,120,2,'#98987b');
    }
    return c.canvas;
  }
  const profile=autoPanel(true), cab=autoPanel(false,true), back=autoPanel(false,false);
  function drawAuto(along,across,lamps){
    const side=2.52*Math.abs(across),end=1.38*Math.abs(along);
    const w=side+end, front=along<0;
    g.drawImage(soft.canvas,-.73*w,-.24,1.46*w,.46);
    // The end facing the viewer goes on the opposite side when moving away.
    g.scale(across<0?-1:1,1);
    const start=front?w/2-end:-w/2;
    if(side>.018)g.drawImage(profile,front?-w/2:-w/2+end,-1.83,side+.007,1.83);
    if(end>.018)g.drawImage(front?cab:back,start,-1.83,end,1.83);
    if(lamps>0 && end>.12){
      g.globalAlpha*=lamps;
      for(const fraction of [.15,.85]){
        const x=start+fraction*end;
        if(front){
          g.drawImage(glow.canvas,x-.57,-1.26,1.14,1.14);
          g.drawImage(glow.canvas,x-.67,-.19,1.34,.38);
        }else{
          g.fillStyle='#ff3d13a6';g.beginPath();g.arc(x,-.7,.13,0,2*pi);g.fill();
        }
      }
    }
  }

  return function draw(dt){
    time+=dt;
    const dusk=1-daylight;
    const lamps=T.MathUtils.smoothstep(dusk,.26,.78);
    const W=canvas.width,H=canvas.height,C=W/2;
    const yaw=state.heading+state.orbit, fx=Math.cos(yaw), fz=-Math.sin(yaw);
    const zoom=T.MathUtils.clamp(state.zoom,.82,2.2);
    const onboard=state.cam===2, close=state.cam===1;
    const distance=onboard?-.34:(close?3.52:5.34)*zoom;
    const eye=onboard?1.58:(close?1.87:2.45)*Math.sqrt(zoom);
    const F=H*(onboard?.835:.91);
    const horizon=H*((onboard?.457:close?.396:.408)+state.pitch*.25);
    const cx=state.pos.x-fx*distance, cz=state.pos.z-fz*distance;
    const gx=Math.floor(cx/96), gz=Math.floor(cz/96);
    const nearby=[],walls=new Set();
    for(let i=gx-4;i<=gx+4;i++)for(let j=gz-4;j<=gz+4;j++){
      const list=bins.get(gridKey(i,j));if(list)nearby.push(...list);
    }
    const px=Math.floor(cx/CELL), pz=Math.floor(cz/CELL);
    for(let i=px-6;i<=px+6;i++)for(let j=pz-6;j<=pz+6;j++){
      const list=grid.get(gridKey(i,j)); if(list)for(const w of list)walls.add(w);
    }
    const ready=[asphaltTex.image,grassTex.image,tree,pavingArt].map(im=>+!!loaded(im)).join('');
    if(Math.abs(cx-originX)>22||Math.abs(cz-originZ)>22||pavementReady!==ready){
      originX=Math.round(cx);originZ=Math.round(cz);
      bakePlan(plan,pp,originX,originZ,nearby);
    }
    if(Math.abs(cx-nearX)>4||Math.abs(cz-nearZ)>4||pavementReady!==ready){
      nearX=Math.round(cx);nearZ=Math.round(cz);
      bakePlan(near,finePP,nearX,nearZ,nearby);
    }
    pavementReady=ready;
    g.fillStyle='#92bad1';g.fillRect(0,0,W,H);
    if(loaded(skyArt.image)) {
      const width=F*2*pi, offset=((((yaw/(2*pi))-.42)%1)+1)%1*width;
      for(let u=C+offset-Math.ceil((C+offset)/width)*width;u<W;u+=width)
        g.drawImage(skyArt.image,u,horizon-.25*width,width,width/2);
    }
    if(dusk>0){
      const band=g.createLinearGradient(0,0,0,horizon);
      band.addColorStop(0,'#152b51');band.addColorStop(.54,'#466396');
      band.addColorStop(.84,'#c99c94');band.addColorStop(1,'#f6bb7e');
      g.globalAlpha=dusk*.92;g.fillStyle=band;g.fillRect(0,0,W,horizon);
      g.globalAlpha=1;
    }
    g.fillStyle='#ada68c';g.fillRect(0,horizon,W,H);
    // Align the plan to the view direction so horizontal slices can be drawn
    // directly, avoiding a per-pixel JS loop or any pixel readback.
    aligned.fillStyle='#c6b397';aligned.fillRect(0,0,1200,600);
    aligned.setTransform(-fz,-fx,fx,-fz,600,600);
    aligned.drawImage(plan.canvas,(originX-cx)*pp-1024,(originZ-cz)*pp-1024);
    aligned.resetTransform();
    precise.setTransform(-fz,-fx,fx,-fz,384,384);
    precise.drawImage(near.canvas,(nearX-cx)*finePP-672,(nearZ-cz)*finePP-672);
    precise.resetTransform();
    const nearLimit=Math.min(8.95,8.95*F/C);
    for(let y=Math.floor(horizon);y<H;){
      const v=Math.max(1,y-horizon), d=F*eye/v;
      const h=v<42?1:2;
      if(d<60){
        const fine=d<nearLimit, ppm=fine?finePP:pp, mid=fine?384:600;
        const span=W*d*ppm/F,dh=Math.max(.7,d*ppm*h/v);
        g.drawImage(fine?precise.canvas:aligned.canvas,mid-span/2,mid-d*ppm,span,dh,0,y,W,h);
        // Feather the change in texture density instead of a visible seam.
        if(fine && d>nearLimit-1.8){
          g.globalAlpha=1-(nearLimit-d)/1.8;
          const extent=W*d*pp/F;
          g.drawImage(aligned.canvas,600-extent/2,600-d*pp,extent,Math.max(.7,d*pp*h/v),0,y,W,h);
          g.globalAlpha=1;
        }
      }
      y+=h;
    }
    const mist=g.createLinearGradient(0,horizon-H*.28,0,horizon+H*.13);
    const haze='rgb('+Math.round(225-55*dusk)+','+Math.round(215-68*dusk)+','+Math.round(194-47*dusk)+')';
    mist.addColorStop(0,'#fff9df00');mist.addColorStop(.673,haze);mist.addColorStop(.75,haze);
    mist.addColorStop(1,'#fff0d200');g.fillStyle=mist;g.fillRect(0,horizon-H*.28,W,H*.41);

    const inView=(x,z)=>[(z-cz)*fx-(x-cx)*fz,(x-cx)*fx+(z-cz)*fz];
    const queue=[];
    function enqueue(type,x,z,size,info=null){
      const [u,d]=inView(x,z);
      if(d<.45 || d>445 || Math.abs(u)>d*C/F+size) return;
      queue.push({type,x:C+u*F/d,y:horizon+eye*F/d,scale:F/d,size,d,info});
    }
    for(const thing of nearby)enqueue(thing.type,thing.x,thing.z,thing.size,thing.info);
    if(trial && course[checkpoint])enqueue('checkpoint',...course[checkpoint],5);
    // Scenic traffic stays on the two carriageways, leaving the pedestrian
    // plaza and the entire timed course clear. No collision boxes on scenery.
    function traffic(x,z,dx,dz){
      const vx=x-cx,vz=z-cz,len=Math.hypot(vx,vz);
      if(len<1.6||len>250)return;
      enqueue('auto',x,z,2,[(dx*vx+dz*vz)/len,(dz*vx-dx*vz)/len]);
    }
    if(!trial){
      // Opposing streams, left-hand travel. End each run at a junction.
      for(let i=0;i<20;i++){
        const dir=i%2?1:-1;
        const phase=(i*91.3+time*(dir===1?7.5:6.6)+792)%1518;
        const d=dir===1?178+phase:1696-phase;
        traffic(...vista(d,dir*3.35),-dir*ax,-dir*azm);
      }
    }
    if(inner && Math.abs(cx-666)<420 && Math.abs(cz+2129)<420){
      for(let i=0;i<8;i++){
        const u=((time*.52+i*(inner.pts.length-1)/8)%(inner.pts.length-1)),j=Math.floor(u);
        const [a,b]=inner.pts[j],[x,z]=inner.pts[j+1],dx=x-a,dz=z-b;
        const len=Math.hypot(dx,dz)||1;
        traffic(a+dx*(u-j),b+dz*(u-j),dx/len,dz/len);
      }
    }
    // Project clipped wall edges. Window rows are interpolated in perspective,
    // so close facades retain depth as the rider turns around a corner.
    function wall(a,b,h,colour,windows,art=null,arcade=null,seed=0) {
      let [u,d]=inView(...a), [v,e]=inView(...b);
      if(Math.max(d,e)<.4 || Math.min(d,e)>450)return;
      let from=0,to=1;
      if(d<.4){from=(.4-d)/(e-d);u+=(v-u)*from;d=.4;}
      if(e<.4){to=(d-.4)/(d-e);v=u+(v-u)*to;e=.4;}
      const l=C+u*F/d,r=C+v*F/e;
      if(Math.max(l,r)<0||Math.min(l,r)>W||Math.abs(l-r)<.4)return;
      queue.push({type:'wall',d:(d+e)/2,info:{l,r,k:F/d,j:F/e,h,colour,windows,art,from,to,arcade,seed}});
    }
    for(const b of walls){
      const pts=b.p, i=b.i, cp=arcadeBlocks.has(b);
      const height=i===undefined?13:Math.max(2.5,bh[i]/10);
      for(let n=0;n<pts.length;n++){
        const a=pts[n],p=pts[(n+1)%pts.length];
        const ux=p[0]-a[0],uz=p[1]-a[1];
        const len=Math.hypot(ux,uz);
        if(len<.3 || (cz-a[1])*ux-(cx-a[0])*uz<=0)continue;
        const light=(ux*.97-uz*.23)/len;
        const shade=.74+.29*Math.max(0,light);
        const warm=cp?[244,237,217]:[bcol[3*i],bcol[3*i+1],bcol[3*i+2]];
        const colour='rgb('+warm.map(c=>Math.round((cp?c:c*.57+108)*shade)).join(',')+')';
        const bays=Math.min(42,cp?Math.round(len/3.6):Math.floor(len/3.3));
        wall(a,p,height,colour,bays,null,cp&&bays?arcades[lamps>.38?1:0][light<0?1:0]:null,n*3);
      }
    }
    // Connect the front and rear spandrels with a shaded barrel vault.
    // Without this span the sky shows through the gap above the opening.
    const depth=inView(...lm.india_gate)[1];
    if(depth>9 && depth<450){
      const strips=[];
      for(let k=0;k<=32;k++){
        const a=k*pi/32,offset=5.05*Math.cos(a),height=19.65+5.05*Math.sin(a);
        strips.push([-1,1].map(s=>{
          const [u,d]=inView(...vista(7.2*s,offset));
          return [C+u*F/Math.max(.4,d),horizon+(eye-height)*F/Math.max(.4,d)];
        }));
      }
      queue.push({type:'vault',d:depth,info:strips});
    }
    for(const s of [-1,1]){
      wall(vista(s*7.2,-s*16),vista(s*7.2,s*16),42,null,0,loaded(gateArt)?gateArt:face.canvas);
      // The central opening can be ridden through in both directions.
      for(const offset of [5.05,15]){
        wall(vista(7.18,s*offset),vista(-7.18,s*offset),28,
          offset===15?(s>0?'#e2aa72':'#b87e4f'):'#835335',0);
      }
    }
    function drawWall({l,r,k,j,h,colour,windows,art,from,to,arcade,seed},depth){
      if(art) {
        const steps=Math.min(144,Math.max(1,Math.ceil(Math.abs(k-j)*21)));
        for(let i=0;i<steps;i++){
          const a=i/steps,b=(i+1)/steps;
          const ratio=t=>t*k/((1-t)*j+t*k);
          const left=l+(r-l)*ratio(a),right=l+(r-l)*ratio(b);
          const size=k+(j-k)*ratio((a+b)/2);
          const sx=(from+(to-from)*a)*art.width;
          if(Math.max(left,right)<0||Math.min(left,right)>W)continue;
          g.drawImage(art,sx,0,art.width*(to-from)/steps,art.height,Math.min(left,right),horizon+(eye-h)*size,
            Math.abs(right-left)+.48,h*size);
        }
        return;
      }
      // Subdivide only when perspective changes visibly across a bay.
      // Clipping does not rescale the original spacing of the columns.
      const project=t=>t*k/((1-t)*j+t*k);
      if(arcade && depth<185 && Math.abs(l-r)>7){
        const pieces=Math.min(16,Math.max(1,Math.ceil(Math.abs(k-j)*h/(windows*2))));
        const count=windows*pieces;
        for(let i=Math.floor(from*count);i<Math.ceil(to*count);i++){
          const a=Math.max(from,i/count),b=Math.min(to,(i+1)/count);
          const left=l+(r-l)*project((a-from)/(to-from));
          const right=l+(r-l)*project((b-from)/(to-from));
          if(Math.max(left,right)<0||Math.min(left,right)>W)continue;
          const scale=k+(j-k)*project(((a+b)/2-from)/(to-from));
          const bay=Math.floor(i/pieces), image=arcade[(bay+seed)%arcade.length];
          const sx=image.width*(a*windows-bay);
          g.drawImage(image,sx,0,(b-a)*windows*image.width,image.height,
            Math.min(left,right),horizon+(eye-h)*scale,Math.abs(right-left)+.7,h*scale);
        }
        return;
      }
      function patch(a,b,base,top,fill){
        const x=l+(r-l)*a,y=l+(r-l)*b;
        const s=k+(j-k)*a,t=k+(j-k)*b;
        g.beginPath();g.moveTo(x,horizon+(eye-base)*s);g.lineTo(y,horizon+(eye-base)*t);
        g.lineTo(y,horizon+(eye-top)*t);g.lineTo(x,horizon+(eye-top)*s);
        g.closePath();g.fillStyle=fill;g.fill();
      }
      patch(0,1,0,h,colour);
      patch(0,1,h-.29,h,'#fff4d8ab');
      patch(0,1,0,.7,'#32262a30');
      if(!windows && h===28) {
        for(let i=1;i<28;i++)patch(0,1,i,i+.024,'#663b284a');
        patch(0,1,3,3.35,'#eee0b74f');
        patch(0,1,13.4,13.66,'#46231258');
      }
      if(windows && Math.abs(l-r)>4 && depth<320) {
        const detail=depth<95 && Math.abs(l-r)>35;
        if(detail){
          patch(0,1,h-.57,h-.29,'#54382e70');
          patch(0,1,.1,.23,'#edd6a6');
        }
        const n=Math.min(windows,Math.ceil(Math.abs(l-r)/3)), levels=Math.min(18,Math.floor(h/3.2));
        for(let col=0;col<n;col++){
          const t=(col+.21)/n,v=(col+.8)/n;
          if(t>=to || v<=from)continue;
          const a=project(Math.max(0,(t-from)/(to-from))),b=project(Math.min(1,(v-from)/(to-from)));
          if(Math.max(l+(r-l)*a,l+(r-l)*b)<0 || Math.min(l+(r-l)*a,l+(r-l)*b)>W)continue;
          for(let m=0;m<levels;m++){
            const base=.84+3.2*m;
            if((base-eye)*Math.min(k,j)>horizon)break;
            const lit=(col*11+m*7+seed)%17<lamps*9;
            patch(a,b,base,base+1.89,lit?((col+m)%2?'#ffd88b':'#edb264'):depth>160?'#706e63':(col+m)%3===1?'#4c5353':'#32424c');
            if(!detail)continue;
            patch(a,b,base+1.25,base+1.62,'#d6f3fe50');
            patch(a,b,base-.13,base,'#f5e0ba');
            patch(a,b,base+1.68,base+1.99,'#241e227d');
            patch(a,b,base+1.99,base+2.11,'#ffedc9');
            if(Math.abs(l-r)*(b-a)>12){
              patch(a+(b-a)*.47,a+(b-a)*.533,base,base+1.82,'#d1bb9a');
              if(m===0 && h>8){
                const canopy=col%3===0?'#884637':col%3===1?'#376056':'#a77939';
                patch(a,b,base+1.39,base+1.91,canopy);
                patch(a,b,base+1.39,base+1.47,'#e5bb83');
              }
            }
          }
        }
      }
    }
    queue.sort((a,b)=>b.d-a.d);
    const circle=(x,y,r,col)=>{
      g.beginPath();g.arc(x,y,r,0,2*pi);g.fillStyle=col;g.fill();
    };
    const rect=(x,y,w,h,col)=>{g.fillStyle=col;g.fillRect(x,y,w,h);};
    for(const obj of queue){
      const {type,x,y,scale,size,info,d}=obj;
      g.globalAlpha=Math.max(.12,Math.min(1,1.14-d/420));
      if(type==='vault'){
        g.globalAlpha=1;
        g.fillStyle='#8c5c3d';g.beginPath();
        for(const p of info)g.lineTo(...p[0]);
        for(let j=info.length-1;j>=0;j--)g.lineTo(...info[j][1]);
        g.closePath();g.fill();
        for(const amount of [.2,.4,.6,.8]){
          g.beginPath();g.strokeStyle='#ba8253';g.lineWidth=Math.max(.2,.15*F/d);
          for(const [a,b] of info)g.lineTo(a[0]+(b[0]-a[0])*amount,a[1]+(b[1]-a[1])*amount);
          g.stroke();
        }
        continue;
      }
      if(type==='wall'){
        if(info.art)g.globalAlpha=1;
        drawWall(info,d);continue;
      }
      if(type==='tree'){
        if(d<distance)g.globalAlpha*=Math.max(.1,(d-1)/distance);
        const h=size*scale,w=h*1.28;
        if(h>32){
          g.drawImage(soft.canvas,x-h*.115,y-h*.014,h*.23,h*.03);
        }
        if(loaded(tree))g.drawImage(canopy(h),x-w/2,y-h*.98,w,h);
        else {rect(x-.16*scale,y-h*.7,.32*scale,h*.7,'#56321f');circle(x,y-h*.65,h*.42,'#485f3d');}
        continue;
      }
      g.save();g.translate(x,y);g.scale(scale,scale);
      if(type==='lamp'||type==='pot'||type==='flag'){
        g.fillStyle='#39221866';g.beginPath();g.ellipse(0,0,.47,.103,0,0,2*pi);g.fill();
      }
      if(type==='auto'){
        drawAuto(...info,lamps);
      } else if(type==='lamp'){
        const metal='#263030';
        if(lamps>0 && scale>2) {
          g.save();g.globalAlpha*=lamps;
          g.drawImage(glow.canvas,-2.35,-6.89,4.7,4.7);
          g.globalAlpha*=.45;
          g.drawImage(glow.canvas,-2.5,-.32,5,.64);
          g.restore();
        }
        rect(-.068,-4.31,.136,4.31,metal);
        rect(-.22,-.77,.44,.77,metal);
        rect(-.16,-1.04,.32,.25,'#343637');
        rect(-.19,-.92,.38,.087,'#cf9848');
        rect(-.27,-4.94,.54,.75,metal);
        rect(-.226,-4.89,.452,.606,lamps>.22?'#fff9c8':'#d2c9b4');
        rect(-.023,-4.93,.046,.67,metal);
        rect(-.339,-4.99,.678,.11,metal);
        g.fillStyle=metal;g.beginPath();g.moveTo(-.31,-4.97);g.lineTo(0,-5.23);g.lineTo(.31,-4.97);g.fill();
        circle(0,-5.26,.068,'#e3a341');
        rect(.01,-4.25,.027,3.37,'#d3a36d');
      } else if(type==='pot'){
        const terra=g.createLinearGradient(-.22,0,.22,0);
        terra.addColorStop(0,'#72311f');terra.addColorStop(.73,'#d67437');terra.addColorStop(1,'#7c341f');
        rect(-.2,-.4,.4,.4,terra);rect(-.29,-.46,.58,.11,'#d76733');
        circle(0,-.55,.27,'#507632');
        for(let i=0;i<6;i++)circle(Math.sin(i*5)*.2,-.65+.1*Math.cos(i*5),.072,i%2?'#f7b322':'#f6641c');
      } else if(type==='flag'||type==='nationalFlag'){
        if(type==='nationalFlag'){
          // Same 63 m tapered mast and flag dimensions as the WebGL scene.
          rect(-2.3,-1,4.6,1,'#756755');
          g.fillStyle='#788080';g.beginPath();g.moveTo(-.57,0);g.lineTo(-.19,-63);
          g.lineTo(.19,-63);g.lineTo(.57,0);g.fill();
          rect(.024,-63,.15,63,'#eee9d9');
          g.translate(0,-63+8.72*9.144);g.scale(9.144,9.144);
        }else{
          rect(-.063,-8.72,.126,8.72,'#765536');rect(.015,-8.72,.035,8.72,'#ffda91');
        }
        circle(0,-8.72,.101,'#dda845');
        const wave=u=>-8.58+.18*u*Math.sin(time*3.8-u*6.28)+u*.16;
        for(let j=0;j<3;j++){
          g.beginPath();
          for(let m=0;m<=18;m++)g.lineTo(m/6,wave(m/18)+j*2/3);
          for(let m=18;m>=0;m--)g.lineTo(m/6,wave(m/18)+(j+1)*2/3+.008);
          g.fillStyle=['#ff8f26','#fffff4','#138335'][j];g.fill();
        }
        const v=wave(.5)+1;
        circle(1.5,v,.31,'#0d2471');circle(1.5,v,.279,'#fffff4');circle(1.5,v,.06,'#0d2471');
        g.lineWidth=.012;g.strokeStyle='#0d2471';g.beginPath();
        for(let i=0;i<24;i++){const a=i*pi/12;g.moveTo(1.5,v);g.lineTo(1.5+.28*Math.cos(a),v+.28*Math.sin(a));}
        g.stroke();
      } else if(type==='checkpoint'){
        const last=checkpoint===course.length-1;
        const glow=last?'#0dc59c':'#ff7b27';
        for(const s of [-1,1]){
          rect(4.5*s-.15,-5,.3,5,glow);
          rect(4.5*s-.04,-4.9,.08,4.82,'#fff4c4');
          for(let i=0;i<4;i++)rect(4.5*s-.17,-i*.37-.19,.34,.13,'#122029');
        }
        rect(-4.65,-5.58,9.3,.93,glow);
        rect(-4.65,-4.75,9.3,.1,'#ffe6cb');
        g.fillStyle='#192623';g.font='bold .68px sans-serif';g.textAlign='center';
        g.fillText(last?'FINISH':'GATE   '+(checkpoint+1),0,-4.89);
      } else if(type==='dome'||type==='canopy'){
        const podium=info?info.roof:0;
        const r=info?info.r:7;
        const spring=info?podium+2:12.75;
        const h=info?info.h:5;
        if(!info){
          for(let i=-2;i<=2;i++)rect(i*2.62-.45,-11,.89,11,'#a86746');
          rect(-7.2,-1.1,14.4,1.1,'#ba704d');
        }
        rect(-r,-spring,r*2,2,'#c4794b');
        rect(-r*1.1,-spring+.4,r*2.2,.45,'#fad699');
        const grad=g.createLinearGradient(-r,0,r,0);
        grad.addColorStop(0,'#97573c');grad.addColorStop(.66,'#f7ce99');grad.addColorStop(1,'#d08b51');
        g.fillStyle=grad;g.beginPath();g.ellipse(0,-spring,r,h,0,pi,2*pi);g.fill();
        rect(-.18,-spring-h-2,.36,2.3,'#915a3c');
      }
      g.restore();
    }
    g.globalAlpha=1;
    if(!onboard){
      const riderY=horizon+F*eye/distance;
      drawRider2D(g,C,riderY,F*1.78/distance,dt);
    }
  };
}
