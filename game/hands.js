// First-person artwork rendered by tools/render-hands.mjs. Both layers are
// registered in the same 1248 × 864 illustration space irrespective of DPR.
let models;
function illustrations(){
  if(!models)models=['carbine','shotgun'].map(name=>{
    const img=new Image();
    img.src=new URL('./art/'+name+'.webp',import.meta.url).href;
    return img;
  });
  return models;
}
export async function loadHands(){
  await Promise.all(illustrations().map(img=>img.decode?img.decode():new Promise((ok,fail)=>{
    if(img.complete&&img.naturalWidth)ok();
    else {img.onload=ok;img.onerror=fail;}
  })));
}
if(typeof Image!=='undefined')illustrations();

const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(v,hi));
const {sin,cos,PI}=Math;
function pose(opts){
  const {w,h,weapon,time:t=0,speed=0,aimX=w*.5,aimY=h*.5}=opts;
  const heavy=weapon===1||weapon==='shotgun';
  const shot=clamp(opts.fire||0),load=clamp(opts.reload||0);
  const span=Math.min(h,w*1.13);
  const dx=clamp((aimX-w*.5)/span,-.45,.45);
  const dy=clamp((aimY-h*.5)/span,-.35,.35);
  const run=clamp(speed/5),step=t*9.75;
  const dip=sin(PI*load)**.85;
  const seat=sin(PI*clamp((load-.62)*5));
  const kick=shot**.8*(heavy?1.65:1);
  // Anchor at the projected tip. The near end pivots in response to aim,
  // while the reticle stays unobscured even on portrait phones.
  const sway=.0034*sin(t*1.65)+.0103*run*sin(step);
  const bounce=.0027*cos(t*2.25)+.0044*run*cos(2*step);
  const x=w*.5+span*(.133+dx*.52+sway+.022*kick+.084*dip);
  const y=h-span*(.354-dy*.164-bounce+.018*kick-.188*dip+.029*seat);
  const angle=clamp(.46*dx-.48*dy,-.133,.133)
    +.012*run*sin(step+.2)+.052*kick-.31*dip+.084*seat;
  const scale=span/1080*(.99+.043*kick+.082*dip);
  return {x,y,heavy,angle,scale,shot,span,t,ox:heavy?398:401,oy:heavy?193:203};
}
export function muzzle(opts){
  const {x,y}=pose(opts);
  return {x,y};
}
function bloom(g,x,y,r,core,mid){
  const fill=g.createRadialGradient(x,y,0,x,y,r);
  fill.addColorStop(0,core);
  fill.addColorStop(.25,mid);
  fill.addColorStop(1,'rgba(255,95,10,0)');
  g.fillStyle=fill;
  g.fillRect(x-r,y-r,r*2,r*2);
}
function flash(g,p,opts){
  const {x,y,heavy,t,span,shot}=p;
  const r=span*(heavy?.146:.099)*(.37+.63*shot);
  const dir=Math.atan2((opts.aimY??opts.h*.5)-y,(opts.aimX??opts.w*.5)-x);
  const phase=Math.floor(t*50);
  g.save();
  g.translate(x,y);g.rotate(dir);g.scale(r,r);
  g.globalCompositeOperation='lighter';
  g.globalAlpha=shot**.83;
  bloom(g,.16,0,2.26,'#fff29c','#fe661e77');
  for(let i=0;i<17;i++){
    const a=i*2.399+phase*2.11;
    const d=.53+.92*Math.abs(sin(i*96.7+phase*.53));
    const x=cos(a)*d+.34,y=sin(a)*d;
    g.lineWidth=.006+(i%3)*.004;
    g.strokeStyle=i%4?'#ff9d31':'#fff4bc';
    g.beginPath();g.moveTo(x,y);g.lineTo(x+cos(a)*.093,y+sin(a)*.093);g.stroke();
  }
  const spikes=(s,col)=>{
    g.fillStyle=col;
    g.beginPath();
    for(let i=0;i<28;i++){
      const a=i*PI/14;
      const d=(i%2?.105+.064*sin(i+phase):.28+.479*Math.abs(sin(i*23+phase)))*s;
      const tip=i===0?1.27*s:cos(a)*d;
      g.lineTo(tip,sin(a)*d*.85);
    }
    g.closePath();g.fill();
  };
  spikes(1,'#f65a19ca');
  spikes(.74,'#ffc25c');
  spikes(.5,'#fffde9');
  g.restore();
}
export function drawHands(g,opts){
  const p=pose(opts);
  const {x,y,heavy,scale,angle,ox,oy,shot,t}=p;
  const art=illustrations()[heavy?1:0];
  ejections(g,p);
  if(shot>0)flash(g,p,opts);
  if(art.complete&&art.naturalWidth){
    g.save();g.translate(x,y);g.rotate(angle);g.scale(scale,scale);
    g.translate(-ox,-oy);
    g.drawImage(art,0,0,1248,864);
    g.globalCompositeOperation='lighter';
    if(!heavy){
      bloom(g,541,187,19,'#ff7d25ce','#ff7a2535');
      bloom(g,543,237,31,'#76eeff56','#68e9fc23');
    }else{
      bloom(g,553,281,18,'#ff6e2088','#ff621533');
      bloom(g,427,187,12,'#ff6d297a','#ff731540');
    }
    g.globalAlpha=.73+.18*sin(t*2.6);
    bloom(g,321,394,34,'#58faff48','#39dbf013');
    if(shot>0){
      g.globalAlpha=shot;
      bloom(g,ox,oy,heavy?226:156,'#fffae1','#fb802698');
      bloom(g,471,309,245,'#ea692647','#ff85252d');
    }
    g.restore();
  }
  return {x,y};
}

// Brief local particles run on simulation time, so that a pause freezes the
// same frame. Store at most a few recent flashes on each independent surface.
const trails=new WeakMap();
function ejections(g,p){
  let state=trails.get(g);
  if(!state||state.lastTime>p.t){
    state={last:0,lastTime:p.t,events:[]};
    trails.set(g,state);
  }
  if(p.shot>state.last+.03){
    state.events.push(p);
    if(state.events.length>5)state.events.shift();
  }
  state.last=p.shot;
  state.lastTime=p.t;
  while(state.events.length&&state.events[0].t<p.t-.63)state.events.shift();
  for(const q of state.events){
    const age=p.t-q.t;
    const drift=sin(q.t*29.77);
    if(age>.05&&age<.37){
      // Residual vapour falls away as the plume expands.
      const k=(age-.05)/.32;
      g.save();
      g.globalAlpha=.22*sin(k*PI);
      g.globalCompositeOperation='screen';
      const r=(.017+.051*k)*q.span;
      const x=q.x-q.span*k*.077,y=q.y-q.span*k*.137;
      const fill=g.createRadialGradient(x,y,0,x,y,r);
      fill.addColorStop(0,'#c3c4c8');
      fill.addColorStop(1,'#abb4bf00');
      g.fillStyle=fill;g.fillRect(x-r,y-r,r*2,r*2);
      g.restore();
    }
    const e=age-(q.heavy?.21:.013);
    if(e<0||e>.42)continue;
    // A tumble with perspective growth and a fading glint on the rim.
    const x=q.x+q.span*(.181+e*(.98+drift*.12));
    const y=q.y+q.span*(.155-e*(1.28+.2*drift)+4.26*e*e);
    const size=q.span*(q.heavy?.052:.031)*(1+e*1.9);
    g.save();
    g.globalAlpha=clamp((.42-e)*14);
    g.translate(x,y);g.rotate(e*27+drift);
    g.scale(size*(.72+.28*cos(e*41)),size);
    const gold=g.createLinearGradient(0,-.165,0,.165);
    ['#79442a','#fff7cc','#d79a53','#8a5632','#402919'].forEach((v,i)=>gold.addColorStop(i/4,v));
    const body=g.createLinearGradient(0,-.165,0,.165);
    ['#4f191b','#ed7c54','#b43620','#3b1520'].forEach((v,i)=>body.addColorStop(i/3,v));
    g.fillStyle=q.heavy?body:gold;
    g.fillRect(-.45,-.16,.92,.32);
    g.fillStyle=gold;g.fillRect(-.49,-.168,.221,.336);g.fillRect(-.51,-.193,.05,.386);
    g.fillStyle='#342826';
    g.beginPath();g.ellipse(.47,0,.055,.148,0,0,PI*2);g.fill();
    g.restore();
  }
}
