// Dead Signal • fixed-step, renderer-independent arcade simulation.
// Coordinates in metres, times in seconds. The camera looks down local −Z.
const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
const countDown=(t,dt)=>t<=dt+1e-9?0:t-dt;
const weapons={
  carbine:{mag:26,reload:1.55,interval:.114,power:29},
  shotgun:{mag:7,reload:1.86,interval:.66,power:141},
};
const types={
  walker:{h:1.79,hp:77,speed:1.94,damage:11,points:100},
  runner:{h:1.70,hp:61,speed:3.92,damage:9,points:130},
  brute:{h:2.17,hp:221,speed:1.54,damage:19,points:235},
  boss:{h:2.90,hp:1170,speed:1.76,damage:27,points:1200},
};
const perks={
  power:['Overdrive','18% more weapon damage'],
  magazine:['Extended mags','8 more rounds and 2 more shells'],
  armour:['Second wind','25 max health and a full heal'],
  haste:['Quick hands','Reload 28% faster'],
  tesla:['High voltage','Stronger pulse with a shorter cooldown'],
  focus:['Deadeye','50% more critical damage'],
};
const offers=[
  ['power','magazine','armour'],['haste','tesla','focus'],
  ['armour','power','haste'],['tesla','magazine','power']
];

function send(s,kind,from=s.player,extra={}) {
  s.events.push({kind,x:from.x,y:from.y??1.6,z:from.z,id:from.id??0,weapon:s.weapon,...extra});
}
function message(s,text,seconds=1.6) {
  s.message=text;
  s.messageUntil=s.time+seconds;
}
function equip(s,name) {
  s.weapon=name;
  s.mag=weapons[name].mag+s.extended*(name==='carbine'?8:2);
  s.ammo=s.loaded[name];
  s.reloadMax=weapons[name].reload*s.reloadRate;
  s.reload=0;
}
function restock(s) {
  s.loaded.carbine=weapons.carbine.mag+8*s.extended;
  s.loaded.shotgun=weapons.shotgun.mag+2*s.extended;
  equip(s,s.weapon);
}
export function createGame(difficulty='normal') {
  const level=difficulty==='hard'?1.46:difficulty==='easy'?.78:1;
  const s={
    phase:'play',difficulty,level,assistRange:level>1?12:level===1?16:35,wave:1,time:0,waveTime:0,score:0,kills:0,
    combo:0,comboTime:0,bestCombo:0,headshots:0,remaining:0,waveTotal:0,
    player:{x:0,z:1.5,hp:100,maxHp:100,speed:0,grace:0},
    zombies:[],shots:[],pickups:[],events:[],choices:[],queue:[],serial:0,
    hurtFlash:0,hitFlash:0,critical:false,fire:0,cool:0,pulse:-1,
    special:0,specialMax:13,message:'',messageUntil:0,weapon:'carbine',
    loaded:{},extended:0,power:1,reloadRate:1,pulsePower:1,criticalPower:2,
  };
  startWave(s);
  return s;
}

// A few staggered groups rush together, followed by a short opening to reload.
// All variety is deterministic, so a run can be replayed with the same inputs.
function startWave(s) {
  const n=s.wave;
  s.phase='play';s.waveTime=0;s.choices=[];
  s.remaining=s.waveTotal=13+n*6;
  s.zombies=[];s.shots=[];s.pickups=[];s.queue=[];
  s.combo=s.comboTime=s.fire=s.cool=s.hurtFlash=s.hitFlash=0;
  s.pulse=-1;s.special=0;
  s.player.hp=Math.min(s.player.maxHp,s.player.hp+12);
  s.player.speed=0;
  restock(s);
  for(let i=0;i<s.waveTotal;i++){
    const boss=n===5 && i===s.waveTotal-8;
    const brute=n>=2 && (i+3)%(10-n)===0;
    const runner=i%5===3 || (n>=3 && i%4===1);
    const kind=boss?'boss':brute?'brute':runner?'runner':'walker';
    const at=i<3?0:(i-2)*(1.55-.126*n)-(i-3)%(3+n)*(.95-.06*n);
    s.queue.push({at,kind,i});
  }
  send(s,'wave',s.player,{value:n});
  message(s,'Wave '+n+' / 5');
  spawn(s);
}
function spawn(s) {
  while(s.queue.length && s.queue[0].at<=s.waveTime){
    const {kind,i}=s.queue.shift(), spec=types[kind], boss=kind==='boss';
    const lane=boss?0:i<3?[0,-3.4,4][i]:(((i*11+7*s.wave)%19)-9)*.69;
    const distance=boss?27:i<3?[12,17,20][i]:14+((i*17+s.wave*11)%14);
    const hp=Math.round(spec.hp*s.level*(1+.109*(s.wave-1)));
    const z={id:++s.serial,kind,h:spec.h,hp,maxHp:hp,lane,
      x:lane,y:0,z:-distance,a:0,age:0,hit:0,dead:0,attack:0,windup:0,stun:0,
      speed:spec.speed*Math.sqrt(s.level)*(1+.045*(s.wave-1)+.05*Math.sin(i*53))};
    s.zombies.push(z);
    if(boss){send(s,'boss',z);message(s,'The giant has arrived',2);}
  }
}

export function upgrade(s,key) {
  if(s.phase!=='upgrade'||!s.choices.some(choice=>choice.key===key))return false;
  switch(key){
    case 'power':s.power*=1.18;break;
    case 'magazine':s.extended++;break;
    case 'armour':s.player.maxHp+=25;s.player.hp=s.player.maxHp;break;
    case 'haste':s.reloadRate*=.72;break;
    case 'tesla':s.specialMax*=.76;s.pulsePower*=1.45;break;
    case 'focus':s.criticalPower*=1.5;break;
  }
  s.wave++;
  startWave(s);
  return true;
}

// Screen-space picking uses the same perspective projection as the renderer.
// Explicit aim takes precedence. Otherwise assisted fire favours an attacker
// that will reach the player soon, without automatically awarding headshots.
function pick(s,input) {
  const p=s.player, x=input.aimX??0, y=input.aimY??0;
  const shotgun=s.weapon==='shotgun';
  let best=null, cost=Infinity;
  for(const z of s.zombies){
    if(z.dead)continue;
    const d=p.z-z.z;
    if(d<=0)continue;
    const dx=x*d-(z.x-p.x), height=1.6+y*d;
    const head=Math.hypot(dx,height-z.h*.9)<z.h*.106+.002*d;
    const miss=Math.hypot(dx,height-clamp(height,z.h*.23,z.h*.77));
    const direct=head||miss<z.h*.19+(shotgun?.037:.003)*d;
    if(!direct&&(!input.assist || d>s.assistRange))continue;
    const priority=direct?d:100+d/z.speed+Math.abs(dx)*.12;
    if(priority<cost){cost=priority;best={z,head};}
  }
  return best;
}
export function target(s,input={}) {
  return s.phase==='play'?pick(s,input)?.z??null:null;
}

function hurt(s,z,damage,critical=false) {
  if(z.dead)return;
  const y=z.h*(critical?.9:.59);
  z.hit=.15;
  z.hp=Math.max(0,z.hp-Math.round(damage));
  s.hitFlash=.14;
  s.critical=critical;
  if(critical)s.headshots++;
  send(s,'hit',z,{y,critical,value:Math.round(damage)});
  if(z.hp>0)return;
  z.dead=.001;z.attack=z.windup=0;
  s.kills++;s.remaining--;s.combo++;
  s.comboTime=3.6;
  s.bestCombo=Math.max(s.bestCombo,s.combo);
  const value=types[z.kind].points+(critical?95:0)+Math.min(s.combo-1,14)*15;
  s.score+=value;
  send(s,'down',z,{y,critical,value});
  if(s.kills%5===0 && s.remaining>0){
    const kind=['health','ammo','charge'][(s.kills/5-1)%3];
    s.pickups.push({id:++s.serial,kind,x:z.x,y:.83,z:z.z,age:0,life:12});
  }
}
function supplies(s,dt) {
  const p=s.player;
  for(const v of s.pickups){
    v.age+=dt;v.life-=dt;
    v.y=.84+.14*Math.sin(4*v.age);
    // Supplies drift to the player, even after a long-range elimination.
    v.x+=(p.x-v.x)*(1-Math.exp(-dt*(v.age>4?3:.91)));
    v.z=Math.min(p.z-.65,v.z+9*dt);
    if(v.life<=0||Math.hypot(v.x-p.x,v.z-p.z)>1.32)continue;
    v.life=0;
    if(v.kind==='health')p.hp=Math.min(p.maxHp,p.hp+19);
    if(v.kind==='charge')s.special=Math.max(0,s.special-7);
    if(v.kind==='ammo')restock(s);
    s.score+=50;
    send(s,'pickup',v,{item:v.kind,value:50});
    message(s,{health:'Medkit',charge:'Pulse charged',ammo:'Magazines filled'}[v.kind],1);
  }
  s.pickups=s.pickups.filter(v=>v.life>0);
}
function pulse(s) {
  s.special=s.specialMax;s.pulse=0;
  send(s,'special');
  for(const z of s.zombies){
    const d=Math.hypot(z.x-s.player.x,z.z-s.player.z);
    if(z.dead||d>20)continue;
    z.stun=z.kind==='boss'?.58:1.75;
    z.attack=z.windup=0;
    z.z-=z.kind==='boss'?.9:3.3;
    hurt(s,z,(d<10?113:74)*s.pulsePower);
  }
}

function reload(s) {
  if(s.reload>0||s.ammo===s.mag)return;
  s.reload=s.reloadMax;
  send(s,'reload');
}
function fire(s,input) {
  const p=s.player, heavy=s.weapon==='shotgun',spec=weapons[s.weapon];
  const aim=pick(s,input);
  s.loaded[s.weapon]=--s.ammo;
  s.cool=spec.interval;s.fire=heavy?.115:.076;
  send(s,'gun');
  const d=aim?p.z-aim.z.z:43;
  const ax=aim?(aim.z.x-p.x)/d:input.aimX??0;
  const ay=aim?(aim.z.h*(aim.head?.9:.59)-1.6)/d:input.aimY??0;
  for(let i=0;i<(heavy?7:1);i++){
    const t=i*2.4+s.time;
    const spread=i*.016;
    s.shots.push({px:p.x+.22,py:1.41,pz:p.z-.55,
      x:p.x+d*(ax+spread*Math.cos(t)),y:1.6+d*(ay+spread*Math.sin(t)),
      z:p.z-d,life:.065,heavy});
  }
  if(aim) {
    const damage=spec.power*s.power;
    // The shotgun catches groups, with the strongest impact up close.
    if(heavy)for(const other of s.zombies){
      if(other===aim.z||other.dead)continue;
      const depth=p.z-other.z;
      const width=.3+depth*.11;
      if(depth<=d+4 && depth<24 && Math.abs(other.x-p.x-ax*depth)<width){
        hurt(s,other,damage*(depth<12?.66:.37));
      }
    }
    const falloff=heavy?clamp(1.32-.03*d,.48,1.19):1;
    hurt(s,aim.z,damage*falloff*(aim.head?s.criticalPower:1),aim.head);
  }
  if(!s.ammo)reload(s);
}

function advanceZombie(s,z,dt) {
  z.age+=dt;
  z.hit=countDown(z.hit,dt);
  if(z.dead){z.dead+=dt;return;}
  z.attack=countDown(z.attack,dt);
  z.stun=countDown(z.stun,dt);
  if(z.stun>0)return;
  const p=s.player, boss=z.kind==='boss';
  const gap=p.z-z.z, reach=boss?2.62:z.kind==='brute'?2.02:1.6;
  const pace=z.speed*(boss&&z.hp<.45*z.maxHp?1.57:1);
  const angle=Math.sin(z.age*(z.kind==='runner'?4.4:1.9)+z.id*27);
  const spread=clamp((gap-reach)/19,0,1);
  const lane=clamp(z.lane+angle*.52,-6.7,6.7);
  const goal=lane*spread+p.x*(1-spread);
  const dx=clamp(goal-z.x,-pace*dt,pace*dt);
  const dz=Math.min(Math.max(0,gap-reach),pace*dt);
  z.z+=dz;
  // Funnel into the forward field of view as the player sidesteps.
  const edge=(p.z-z.z)*.54;
  z.x=clamp(z.x+dx,p.x-edge,p.x+edge);
  z.a=Math.atan2(p.x-z.x,p.z-z.z);
  const close=Math.hypot(p.x-z.x,p.z-z.z)<reach+.3;
  if(z.windup>0){
    z.windup=countDown(z.windup,dt);
    if(!z.windup&&close&&Math.abs(p.x-z.strikeX)<(boss?1.25:.85)&&p.grace<=0){
      const damage=Math.round(types[z.kind].damage*s.level);
      p.hp=Math.max(0,p.hp-damage);
      p.grace=.48;
      s.hurtFlash=.35;
      send(s,'hurt',z,{value:damage});
    }
  }else if(close && z.attack===0){
    // Commit to a strike so a well-timed sidestep can evade it.
    z.strikeX=p.x;
    z.windup=boss?.43:.32;
    z.attack=boss?1.65:1.19;
  }
}

export function step(s,input={},dt=1/60) {
  if(s.phase!=='play'||!(dt>0))return;
  const p=s.player;
  s.time+=dt;s.waveTime+=dt;
  for(const k of ['fire','cool','special','hurtFlash','hitFlash','comboTime'])s[k]=countDown(s[k],dt);
  if(!s.comboTime)s.combo=0;
  p.grace=countDown(p.grace,dt);
  if(s.pulse>=0){s.pulse+=dt;if(s.pulse>.65)s.pulse=-1;}
  for(const b of s.shots)b.life-=dt;
  s.shots=s.shots.filter(b=>b.life>0);
  spawn(s);
  const right=input.turn||0,forward=input.lift||0;
  const speed=4.8/Math.max(1,Math.hypot(right,forward));
  const near=s.zombies.reduce((limit,z)=>z.dead?limit:Math.max(limit,z.z+1.3),-4);
  const oldX=p.x,oldZ=p.z;
  p.x=clamp(oldX+right*speed*dt,-4.4,4.4);
  p.z=clamp(oldZ-forward*speed*dt,near,4);
  p.speed=Math.hypot(p.x-oldX,p.z-oldZ)/dt;
  supplies(s,dt);
  if(input.change){
    equip(s,s.weapon==='carbine'?'shotgun':'carbine');
    s.cool=.22;send(s,'change');
    if(!s.ammo)reload(s);
  }
  if(s.reload>0){
    s.reload=countDown(s.reload,dt);
    if(!s.reload){
      s.loaded[s.weapon]=s.ammo=s.mag;
      send(s,'ready');
    }
  }
  if(input.special&&s.special===0)pulse(s);
  if(input.reload)reload(s);
  if(input.fire && !s.reload && !s.cool && s.ammo>0)fire(s,input);
  for(const z of s.zombies){
    advanceZombie(s,z,dt);
    if(p.hp<=0)break;
  }
  s.zombies=s.zombies.filter(z=>z.dead<=.75);
  if(p.hp<=0) {
    s.phase='lost';
    send(s,'loss');
  }else if(!s.remaining) {
    s.score+=s.wave*250;
    if(s.wave===5){
      s.phase='won';
      send(s,'win');
    }else{
      s.phase='upgrade';
      s.choices=offers[s.wave-1].map(key=>({key,name:perks[key][0],description:perks[key][1]}));
      send(s,'upgrade');
    }
  }
}
