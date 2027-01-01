// Screen effects shared by both renderers. All animation follows game time,
// including precipitation, so pausing or replaying a frame keeps it still.
import {drawHands,muzzle} from './hands.js';

const {sin,cos,PI}=Math, tau=2*PI;
const clamp=(v,lo=0,hi=1)=>Math.max(lo,Math.min(hi,v));
const fract=v=>v-Math.floor(v);
const ember='#ff582c',ice='#67eafa',white='#fff9eb',ink='#06121be6';
const colors={health:'#80ffae',ammo:'#ffbf57',charge:ice};
const caches=new WeakMap();
const seeds=(()=>{
  let n=78224;
  const rand=()=>((n=Math.imul(1664525,n)+1013904223>>>0)/4294967296);
  return Array.from({length:520},()=>[rand(),rand(),rand(),rand()]);
})();

function disc(g,x,y,r,color){
  g.beginPath();g.arc(x,y,r,0,tau);
  g.fillStyle=color;g.fill();
}
function glow(g,x,y,r,color){
  const gradient=g.createRadialGradient(x,y,0,x,y,r);
  gradient.addColorStop(0,color+'ac');
  gradient.addColorStop(.23,color+'44');
  gradient.addColorStop(1,color+'00');
  g.fillStyle=gradient;g.fillRect(x-r,y-r,2*r,2*r);
}
function stroke(g,color,width){
  g.lineWidth=width;g.strokeStyle=color;g.stroke();
}
function note(g,text,x,y,size,color){
  g.font='italic 700 '+Math.round(size)+'px Barlow, sans-serif';
  g.textAlign='center';g.textBaseline='middle';
  g.strokeStyle='#050b11d6';g.lineWidth=Math.max(2,size*.16);
  g.strokeText(text,x,y);g.fillStyle=color;g.fillText(text,x,y);
}
function remember(s,events){
  let fx=caches.get(s);
  if(!fx||fx.time>s.time||fx.wave!==s.wave){
    fx={wave:s.wave,live:[],bars:new Map(),seen:new WeakSet()};
    caches.set(s,fx);
  }
  fx.time=s.time;
  for(const e of events){
    if(fx.seen.has(e))continue;
    fx.seen.add(e);
    if(e.kind==='hit')fx.bars.set(e.id,s.time);
    if(e.kind==='down')fx.kill=s.time;
    if(e.kind==='hit'||e.kind==='down'||e.kind==='pickup')fx.live.push({e,born:s.time});
  }
  while(fx.live.length&&s.time-fx.live[0].born>.88)fx.live.shift();
  return fx;
}

function weather(g,s,v,u){
  const {w,h,project}=v,t=s.time;
  // The three sources coincide with the emergency flares on the 3D road.
  g.save();
  for(const [x,z] of [[5.9,-18],[-5.85,-27],[3.6,-46]]){
    const p=project(x,.94,z),k=p.k;
    if(p.x<-5*k||p.x>w+5*k)continue;
    const phase=t+z;
    g.globalAlpha=.72+.13*sin(phase*27)+.09*sin(phase*13.1);
    glow(g,p.x,p.y,k*2.5,'#ff5a14');
    glow(g,p.x,p.y,.65*k,'#ffb140');
    disc(g,p.x,p.y,.069*k,'#fff9b0');
    // Staggered flecks drift out of the plume and cool as they rise.
    for(let i=0;i<26;i++){
      const [a,b,c,d]=seeds[i-z];
      const age=fract(a+t*(.38+b*.41));
      const dx=age*(c*1.8-1.22)+.106*sin(phase*4+11*d);
      const dy=age*(1.43+d*2.95);
      const length=(.038+.084*b)*k;
      const ax=p.x+dx*k,ay=p.y-dy*k;
      g.globalAlpha=clamp((1-age)*1.48);
      g.beginPath();g.moveTo(ax,ay);g.lineTo(ax+length*(c-.2),ay+length);
      stroke(g,i%4?'#ffad4d':'#fff8a8',Math.max(.7,u*(.68+d*.85)));
    }
  }
  // Individual impacts on the wet ground. Most are deliberately small.
  for(let i=0;i<56;i++){
    const [a,b,c,d]=seeds[172+i];
    const age=fract(t*(.94+c*.57)+d);
    if(age>.53)continue;
    const p=project((a-.5)*14,.013,-1.5-19*b);
    if(p.y>h||p.x<-8||p.x>w+8)continue;
    const r=(.018+.127*age)*p.k;
    g.globalAlpha=.32*(1-age/.53);
    g.beginPath();g.ellipse(p.x,p.y,r,r*.214,0,0,tau);
    stroke(g,'#caf1f9',Math.max(.62,u*.67));
  }
  // A single stroke per depth instead of a separate draw per raindrop.
  const density=clamp(w/h,.55,2.4);
  for(let layer=0;layer<3;layer++){
    const count=Math.round([124,51,16][layer]*density);
    const len=[.009,.022,.044][layer]*h;
    const speed=[.72,1.36,2.18][layer];
    g.beginPath();
    for(let i=0;i<count;i++){
      const [a,b,c,d]=seeds[i+layer*164];
      const q=t*speed*(.73+.53*c);
      const x=fract(a-q*.093-s.player.x*(.012+.014*layer))*w;
      const y=fract(b+q)*(h+len*1.7)-len*1.5;
      const l=len*(.53+d);
      g.moveTo(x,y);g.lineTo(x-l*(.135+.042*c),y+l);
    }
    g.globalAlpha=[.157,.207,.146][layer];
    stroke(g,'#c4ebff',Math.max(.59,u*(.61+layer*.309)));
  }
  g.restore();
}

function supplies(g,s,v,u){
  for(const item of s.pickups){
    const p=v.project(item.x,item.y,item.z);
    const size=clamp(p.k*.223,11*u,22*u);
    if(p.x< -size*2||p.x>v.w+2*size||p.y>v.h+size)continue;
    const color=colors[item.kind];
    g.save();
    g.globalAlpha=clamp(item.age*8+.25);
    g.translate(p.x,p.y);g.scale(size,size);
    glow(g,0,0,2.56,color);
    g.beginPath();
    for(let i=0;i<6;i++)g.lineTo(sin(i*PI/3),-cos(i*PI/3));
    g.closePath();
    g.fillStyle='#081820ed';g.fill();
    stroke(g,'#00111b',.22);stroke(g,color,.101);
    g.fillStyle=color;
    if(item.kind==='health'){
      g.fillRect(-.47,-.147,.94,.294);g.fillRect(-.147,-.47,.294,.94);
    }else if(item.kind==='ammo'){
      for(let j=-1;j<=1;j++){
        const x=j*.287;
        g.beginPath();g.moveTo(x-.095,.228);g.lineTo(x-.095,-.25);
        g.lineTo(x,-.46);g.lineTo(x+.095,-.25);g.lineTo(x+.095,.228);
        g.fill();g.fillRect(x-.111,.29,.222,.106);
      }
    }else{
      g.beginPath();g.moveTo(.211,-.607);g.lineTo(-.411,.064);
      g.lineTo(-.063,.064);g.lineTo(-.193,.584);
      g.lineTo(.439,-.124);g.lineTo(.058,-.124);g.fill();
    }
    g.restore();
  }
}

function shockwave(g,s,v,u){
  if(s.pulse<0||s.pulse>.65)return;
  const t=s.pulse/.65,r=.75+20*t*(1.67-.67*t);
  const {w,h,f}=v;
  g.save();
  g.fillStyle='#39cdfa';
  g.globalAlpha=.154*(1-t)**4;
  g.fillRect(0,0,w,h);
  // Intersect each view ray with the expanding circle on the pavement.
  // The arc bends with the horizontal field of view on portrait displays.
  for(let ring=0;ring<3;ring++){
    const radius=r-ring*.81;
    if(radius<.6)continue;
    g.globalAlpha=(1-t)**.67*(ring?.43:.91);
    g.beginPath();
    for(let i=0;i<=96;i++){
      const dx=(i/96-.5)*w;
      const z=Math.hypot(f,dx)/radius;
      const y=h*.5+z*(1.56+.029*sin(i*316.31+t*88));
      g.lineTo(w*.5+dx,y);
    }
    stroke(g,'#13cbff40',u*(ring?7:23));
    stroke(g,'#4cd6ffb7',u*(ring?2:6));
    stroke(g,'#e0fcff',u*(ring?1:2.3));
  }
  g.restore();
}
function actorEffects(g,s,v,u,fx){
  for(const z of s.zombies){
    if(z.dead)continue;
    const p=v.project(z.x,z.h,z.z),size=p.k*z.h;
    if(p.x< -size*.5||p.x>v.w+size*.5)continue;
    if(z.stun>0){
      const frame=Math.floor(s.time*15);
      g.save();g.globalAlpha=clamp(z.stun*4);
      for(let side=-1;side<=1;side+=2){
        g.beginPath();
        for(let i=0;i<=10;i++){
          const n=seeds[(z.id*81+i*33+frame*5)%512];
          const x=p.x+size*side*(.094+n[0]*.173);
          const y=p.y+size*(i*.084+.057+n[1]*.065);
          g.lineTo(x,y);
        }
        stroke(g,'#27cdff4d',4.8*u);stroke(g,'#a5f7ff',1.16*u);
      }
      g.restore();
    }
    const boss=z.kind==='boss';
    if(!boss&&z.kind!=='brute')continue;
    const age=s.time-(fx.bars.get(z.id)??-10);
    if(z.hp>=z.maxHp||age>2.35)continue;
    const w=clamp(size*.41,boss?72*u:42*u,boss?129*u:80*u);
    const x=p.x-w/2,y=Math.max(24*u,p.y-16*u),h=(boss?5:3.4)*u;
    g.save();g.globalAlpha=clamp((2.35-age)*3);
    g.fillStyle='#080f16ef';g.fillRect(x-2*u,y-2*u,w+4*u,h+4*u);
    g.fillStyle=age<.072?white:ember;g.fillRect(x,y,w*clamp(z.hp/z.maxHp),h);
    if(boss){
      g.fillStyle=ink;
      for(let i=1;i<5;i++)g.fillRect(x+w*i/5,y,u,h);
    }
    g.restore();
  }
}

function tracers(g,s,v,u,opts){
  if(!s.shots.length)return;
  const start=muzzle(opts);
  g.save();
  for(const shot of s.shots){
    const end=v.project(shot.x,shot.y,shot.z);
    const life=clamp(shot.life/.065);
    const dx=start.x-end.x,dy=start.y-end.y;
    g.globalAlpha=life*(shot.heavy?.56:.89);
    g.beginPath();g.moveTo(start.x,start.y);g.lineTo(end.x,end.y);
    stroke(g,'#ff8b3940',u*(shot.heavy?2.8:4.3));
    const core=g.createLinearGradient(start.x,start.y,end.x,end.y);
    core.addColorStop(0,'#ffa13b28');core.addColorStop(.78,'#ffd780');
    core.addColorStop(1,'#ffffef');
    g.beginPath();g.moveTo(end.x+dx*life,end.y+dy*life);g.lineTo(end.x,end.y);
    stroke(g,core,u*(shot.heavy?.91:1.46));
  }
  g.restore();
}

function edges(g,s,v){
  const {w,h}=v,t=s.time;
  const low=clamp((.34-s.player.hp/s.player.maxHp)*3);
  const pain=clamp(s.hurtFlash/.35);
  const red=clamp(pain+low*(.48+.21*sin(t*7.6)));
  g.save();
  g.translate(w/2,h/2);g.scale(w/2,h/2);
  const rim=g.createRadialGradient(0,0,.5,0,0,1.41);
  rim.addColorStop(0,'#00051000');
  rim.addColorStop(.56,'rgba(1,8,15,.084)');
  rim.addColorStop(1,'#00071077');
  g.fillStyle=rim;g.fillRect(-1,-1,2,2);
  if(red>0){
    g.globalAlpha=red;
    const shade=g.createRadialGradient(0,0,.25,0,0,1.27);
    shade.addColorStop(0,'#ae080000');shade.addColorStop(.55,'#d8181329');
    shade.addColorStop(.8,'#dd18167a');shade.addColorStop(1,'#a50b06cb');
    g.fillStyle=shade;g.fillRect(-1,-1,2,2);
  }
  g.restore();
}
function rewards(g,s,v,fx,u,aimX,aimY){
  // Stack nearby awards without allowing a multi-kill to fill the screen.
  const occupied=[];
  for(const {e,born} of fx.live){
    const t=s.time-born,got=e.kind==='pickup',hit=e.kind==='hit';
    if(t<0||t>.84||hit&&t>.18)continue;
    const p=v.project(e.x,e.y,e.z);
    if(!got&&(e.z>=s.player.z||p.x<0||p.x>v.w))continue;
    if(hit){
      const q=t/.18;
      g.save();g.globalAlpha=(1-q)**1.3;
      g.beginPath();
      const r=u*(4+24*q);
      for(let i=0;i<8;i++){
        const angle=i*2.399+e.id,dx=cos(angle)*r,dy=sin(angle)*r;
        const a=.82+sin(i*31)*.236;
        g.moveTo(p.x+dx*a,p.y+dy*a);g.lineTo(p.x+dx*(a+.27),p.y+dy*(a+.27));
      }
      stroke(g,e.critical?'#ff854e':'#ffdf97',1.58*u);
      g.restore();continue;
    }
    if(occupied.length>=4)continue;
    const critical=e.critical;
    const x=clamp(got?v.w*.5:p.x,49*u,v.w-49*u);
    const above=p.y-e.y*p.k*(critical?.12:.695);
    let y=got?v.h*.69-43*t*u:clamp(above-22*u,v.h*.24,v.h*.76)-47*t*u;
    if(!got&&Math.abs(x-aimX)<65*u&&Math.abs(y-aimY)<44*u)
      y=Math.min(y,aimY-32*u);
    for(const q of occupied)if(Math.abs(q.x-x)<81*u&&Math.abs(q.y-y)<36*u)y=q.y-37*u;
    if(y<17*u)continue;
    occupied.push({x,y});
    g.save();g.globalAlpha=clamp((.84-t)*3.65);
    const scale=u*(1+.187*Math.exp(-14*t));
    note(g,'+'+e.value,x,y,22*scale,got?colors[e.item]:white);
    if(critical)note(g,'HEADSHOT',x,y-18*scale,13.5*scale,'#ff7146');
    g.restore();
  }
}
function crosshair(g,s,x,y,u,fire,fx){
  const heavy=s.weapon==='shotgun';
  const expand=fire*(heavy?6:3)+clamp(s.player.speed/5)*1.52;
  const gap=(heavy?9.5:5.1)+expand;
  const length=heavy?5.5:6.15;
  const killed=clamp(1-(s.time-(fx.kill??-1))/.27);
  const hit=Math.max(killed,clamp(s.hitFlash/.14));
  g.save();
  g.translate(x,y);g.scale(u,u);
  g.lineCap='round';
  g.beginPath();
  for(let i=0;i<4;i++){
    const a=i*PI*.5,dx=cos(a),dy=sin(a);
    g.moveTo(dx*gap,dy*gap);g.lineTo(dx*(gap+length),dy*(gap+length));
    if(heavy){
      g.moveTo(gap*cos(a+.37),gap*sin(a+.37));
      g.arc(0,0,gap,a+.37,a+PI/2-.37);
    }
  }
  stroke(g,'#02070bd9',3.53);stroke(g,white,1.61);
  disc(g,0,0,2.7,ink);disc(g,0,0,1.53,white);
  if(hit>0){
    g.globalAlpha=clamp(hit*2.8);
    const r=4.3+hit*(killed?5.3:2.2),d=r+(killed?8:5.9);
    g.beginPath();
    for(let i=0;i<4;i++){
      const a=i*PI/2+PI/4;
      g.moveTo(r*cos(a),r*sin(a));g.lineTo(d*cos(a),d*sin(a));
    }
    stroke(g,'#120806c4',4.1);
    stroke(g,killed?ember:s.critical?'#ffbf58':white,killed?2.81:2.05);
  }
  g.restore();
}

export function paint(g,s,v,fire=0,aimX=v.w/2,aimY=v.h/2,events=[]){
  const {w,h}=v;
  g.save();
  g.setTransform(1,0,0,1,0,0);
  g.clearRect(0,0,w,h);
  g.globalAlpha=1;g.globalCompositeOperation='source-over';
  g.lineCap='round';g.lineJoin='round';
  const fx=remember(s,events);
  const u=Math.max(.74,Math.min(h,w*1.28)/790);
  const opts={w,h,aimX,aimY,fire,weapon:s.weapon,time:s.time,speed:s.player.speed,
    reload:s.reload>0?clamp(1-s.reload/s.reloadMax):0};
  weather(g,s,v,u);
  shockwave(g,s,v,u);
  actorEffects(g,s,v,u,fx);
  supplies(g,s,v,u);
  tracers(g,s,v,u,opts);
  drawHands(g,opts);
  edges(g,s,v);
  rewards(g,s,v,fx,u,aimX,aimY);
  crosshair(g,s,aimX,aimY,u,fire,fx);
  g.restore();
}
