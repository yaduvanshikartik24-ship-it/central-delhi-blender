// Fictional arcade defence. Deterministic fixed-step simulation independent of
// graphics, input devices and frame rate. All positions in local scene metres.
const defenceSim = (() => {
  const PI = Math.PI, east = PI/2 + Math.atan(.0529);
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const delta = (a,b) => Math.atan2(Math.sin(b-a),Math.cos(b-a));
  const heading = (u,v) => Math.atan2(v.x-u.x,u.z-v.z);
  const planar = (u,v) => Math.hypot(v.x-u.x,v.z-u.z);
  const range = (u,v) => Math.hypot(v.x-u.x,v.y-u.y,v.z-u.z);
  const road = (s,x) => 46+(x-s.base.x)*.0529;
  const hero = s => s.mode==='air' ? s.jet : s.soldier;
  const raised = u => u.y+(u.kind==='soldier'?1.27:0);
  function say(s,message,seconds=2) {
    s.message=message;
    s.messageUntil=s.time+seconds;
  }
  function fx(s,u,kind,life,size) {
    s.fx.push({x:u.x,y:raised(u),z:u.z,kind,age:0,life,size});
  }
  function unit(s,kind,team,hp) {
    const u={id:s.serial++, kind,team,x:0,y:0,z:0,a:0,bank:0,pitch:0,
      hp,maxHp:hp,lastHit:-5,speed:0,fire:0,cool:0,special:0,specialMax:kind==='jet'?12:15,
      respawn:0,grace:0,offset:0,age:0,attack:0,smoke:0};
    s.units.push(u);
    return u;
  }
  function launch(s,u) {
    const jet=u.kind==='jet';
    u.x=s.base.x-(jet?395:11);
    u.z=road(s,u.x)+(jet?0:1.5);
    u.y=jet?208:0;
    u.hp=u.maxHp;
    u.speed=jet?88:0;
    u.bank=u.pitch=u.cool=u.fire=u.respawn=u.age=0;
    u.offset=jet?0:1.5;
    u.a=east;
    u.grace=3;
  }

  // Interleaved flights and patrols keep both roles busy. Reserve units
  // join over time instead of all arriving at a single point.
  function wave(s,n) {
    s.wave=n;
    s.waveTime=0;
    s.intermission=0;
    const queue=[];
    for (let i=0;i<3+2*n;i++) {
      queue.push({jet:true,at:i*(7.2-.45*n),i});
    }
    for (let i=0;i<4+4*n;i++) {
      queue.push({jet:false,at:i*(4.2-.32*n),i});
    }
    // Paired arrivals break up single-target patrols. These start staggered
    // in depth so the wing is visible through turns, even in a narrow view.
    for (let j=0;j<n;j++) {
      queue.push({jet:true,at:j*(7.2-.45*n)*2,i:10+j});
      queue.push({jet:false,at:j*(4.2-.32*n)*3,i:19+j});
    }
    s.queue=queue.sort((a,b)=>a.at-b.at);
    s.remaining=s.queue.length;
    s.events.push('wave');
    say(s,'Wave '+n+' / 3',2);
    deploy(s);
  }
  function deploy(s) {
    const x0=s.base.x, n=s.wave;
    while(s.queue.length && s.queue[0].at<=s.waveTime) {
      const {jet,i}=s.queue.shift();
      const hp=(jet?72+13*n:43+8*n)*s.level;
      const u=unit(s,jet?'jet':'soldier','pk',hp);
      if(jet){
        u.x=x0+(i===0?145:i>=10?335:690+(i*197)%320);
        u.z=road(s,u.x)+(i===0?9:i>=10?145:Math.sin(i*4.1)*420);
        u.y=i===0?210:i>=10?242:170+(i*67+n*23)%129;
        u.speed=(64+n*6)*Math.sqrt(s.level);
        u.a=heading(u,s.base);
        u.pitch=0;
        u.run=0;
        u.offset=u.y;
      }else{
        u.x=x0+(i===0?37:i>=19?49:46+(i*31)%32);
        u.offset=((i+2*n)%5-2)*1.93;
        u.z=road(s,u.x)+u.offset;
        u.a=east-PI;
        u.stop=x0+6+(i*7)%14;
      }
      u.cool=.5+(i%4)*.27;
    }
  }
  function createGame(difficulty='normal'){
    const level=difficulty==='easy'?.78:difficulty==='hard'?1.2:1;
    const s={
      difficulty,level,mode:'air',phase:'play',time:0,score:0,shield:100,
      wave:1,combo:0,comboTime:0,bestCombo:0,kills:0,serial:1,units:[],shots:[],
      fx:[],events:[],base:{x:1110,y:0,z:38},message:'',messageUntil:0,
      locked:false,remaining:0,intermission:0,queue:[],waveTime:0,
      hitFlash:0,hurtFlash:0,airKills:0,groundKills:0
    };
    s.jet=unit(s,'jet','in',100);
    s.soldier=unit(s,'soldier','in',100);
    launch(s,s.jet);launch(s,s.soldier);
    for(const side of [0,-1,1]){
      const escort=unit(s,side?'soldier':'jet','in',100);
      escort.support=true;
      escort.side=side;
      escort.cool=side===0?.28:side===1?.7:.15;
      support(s,escort,0);
    }
    wave(s,1);
    refresh(s);
    return s;
  }

  function inSight(s,u,v) {
    if(!v || u.hp<=0 || v.hp<=0)return false;
    const d=planar(u,v), jet=u.kind==='jet';
    if(d>(jet?1070:130))return false;
    const angle=Math.abs(delta(u.a,heading(u,v)));
    if(!jet)return angle<1.15;
    const pitch=Math.atan2(v.y-u.y,d);
    const near=clamp(1-d/350,0,1);
    const assist=s.level<1?.14:0;
    return angle<.32+near*.48+assist && Math.abs(pitch-u.pitch)<.22+near*.43+assist;
  }
  function select(s,u) {
    let best=null, value=Infinity;
    for(const v of s.units) {
      if(v.team!=='pk'||v.hp<=0||v.kind!==u.kind)continue;
      // Prefer an available shot over constantly reversing to chase a flyby.
      const penalty=inSight(s,u,v)?0:740;
      const cost=range(u,v)+.25*planar(v,s.base)+penalty;
      if(cost<value){best=v;value=cost;}
    }
    return best;
  }
  function target(s) {
    return s.phase==='play'?select(s,hero(s)):null;
  }
  function refresh(s) {
    const u=hero(s),v=target(s);
    s.locked=inSight(s,u,v);
    s.remaining=s.queue.length;
    for(const unit of s.units)if(unit.team==='pk'&&unit.hp>0)s.remaining++;
  }
  function swap(s) {
    if(s.phase!=='play')return;
    s.mode=s.mode==='air'?'ground':'air';
    s.events.push('swap');
    say(s,s.mode==='air'?'Air patrol':'Ground patrol',1.2);
    refresh(s);
  }

  function scoreHit(s,u,player) {
    s.kills++;
    if(u.kind==='jet')s.airKills++;else s.groundKills++;
    if(player) {
      s.combo++;
      s.bestCombo=Math.max(s.bestCombo,s.combo);
      s.comboTime=6;
      s.score+=(u.kind==='jet'?300:150)+Math.min(10,s.combo-1)*35;
    } else s.score+=u.kind==='jet'?90:45;
    fx(s,u,'blast',.8,u.kind==='jet'?26:2.2);
    s.events.push('down');
  }
  function impact(s,v,damage,player) {
    if(v===s.base) {
      if(s.shield<=0)return;
      s.shield=Math.max(0,s.shield-damage);
      s.hurtFlash=.25;
      s.events.push('hurt');
      fx(s,v,'shield',.7,9);
      return;
    }
    if(v.hp<=0 || v.grace>0)return;
    const jet=v.kind==='jet';
    v.hp=Math.max(0,v.hp-damage);
    fx(s,v,'spark',.26,jet?5.6:.45);
    if(v.team==='pk') {
      if(player)v.lastHit=s.time;
      if(player){s.events.push('hit');s.hitFlash=.12;s.score+=5;}
      if(v.hp===0)scoreHit(s,v,s.time-v.lastHit<1.5);
    }else{
      if(v===hero(s)){s.events.push('hurt');s.hurtFlash=.2;}
      if(v.hp===0){
        v.respawn=3;
        v.fire=v.speed=0;
        fx(s,v,'blast',.7,jet?19:2.3);
        if(v===hero(s)){
          s.combo=s.comboTime=0;
          say(s,'Returning in 3s · swap to your teammate',3);
        }
      }
    }
  }
  // Tracers resolve at their visual impact. References remain valid if the
  // player swaps views in flight. A missed shot continues then expires.
  function shoot(s,u,v,damage,player=false,heavy=false) {
    const jet=u.kind==='jet';
    const muzzle=jet?9:.75, drift=jet?1340:240;
    const dx=Math.sin(u.a)*Math.cos(u.pitch),dy=Math.sin(u.pitch),dz=-Math.cos(u.a)*Math.cos(u.pitch);
    const x=u.x+muzzle*dx,y=raised(u)+muzzle*dy,z=u.z+muzzle*dz;
    s.shots.push({x,y,z,px:u.x,py:raised(u),pz:u.z,team:u.team,heavy,
      vx:dx*drift,vy:dy*drift,vz:dz*drift,speed:drift,life:jet?1.6:.82,
      dest:v,damage,player});
    u.fire=jet?.075:.09;
  }
  function projectiles(s,dt){
    let alive=0;
    for(const b of s.shots){
      b.life-=dt;
      if(b.life<=0)continue;
      b.px=b.x;b.py=b.y;b.pz=b.z;
      const v=b.dest;
      if(v&&(v===s.base||v.hp>0)){
        const x=v.x-b.x,y=raised(v)-b.y+(v===s.base?2:0),z=v.z-b.z;
        const d=Math.hypot(x,y,z);
        if(d<=b.speed*dt){
          impact(s,v,b.damage,b.player);
          continue;
        }
        const rate=b.speed/d;
        b.vx=x*rate;b.vy=y*rate;b.vz=z*rate;
      }else b.dest=null;
      b.x+=dt*b.vx;b.y+=dt*b.vy;b.z+=dt*b.vz;
      if(b.y>=0)s.shots[alive++]=b;
    }
    s.shots.length=alive;
  }
  function ability(s,u) {
    if(u.special>0)return;
    const jet=u.kind==='jet',targets=s.units.filter(v=>
      v.team==='pk'&&v.kind===u.kind&&v.hp>0&&range(u,v)<(jet?1800:145));
    if(!targets.length&&(jet||s.shield>=100))return;
    u.special=u.specialMax;
    s.events.push('special');
    fx(s,u,'shield',.85,jet?64:8);
    for(const v of targets)shoot(s,u,v,jet?106:56,true,true);
    if(!jet){
      s.shield=Math.min(100,s.shield+7);
      fx(s,s.base,'shield',1,12);
    }
    say(s,jet?'Sky Pulse':'Rally · relay reinforced',1.25);
  }

  function pilot(s,u,v,turn,lift,boost,dt) {
    // No-input guidance becomes a holding orbit while the next wave arrives.
    const dx=u.x-s.base.x,dz=u.z-s.base.z;
    const orbit=Math.atan2(dx,-dz)+PI/2+Math.atan((Math.hypot(dx,dz)-460)/220);
    const desired=v?heading(u,v):orbit;
    const edge=Math.max(Math.abs(u.x),Math.abs(u.z))>3190;
    const desiredYaw=edge?heading(u,s.base):desired;
    const steer=!edge&&turn ? turn : clamp(delta(u.a,desiredYaw)*1.75,-1,1);
    const climbing=v?Math.atan2(v.y-u.y,Math.max(85,planar(u,v))):(222-u.y)*.008;
    const pitch=clamp(lift?lift*.54:climbing,-.54,.54);
    u.pitch+=(pitch-u.pitch)*(1-Math.exp(-4*dt));
    u.bank+=(steer*.95-u.bank)*(1-Math.exp(-5*dt));
    u.a=delta(0,u.a+steer*dt*(boost?1.18:1.54));
    const speed=boost?155:v&&planar(u,v)<300?65:89;
    u.speed+=(speed-u.speed)*(1-Math.exp(-2.8*dt));
    u.y=clamp(u.y+Math.sin(u.pitch)*u.speed*dt,120,380);
    const d=Math.cos(u.pitch)*u.speed*dt;
    u.x=clamp(u.x+Math.sin(u.a)*d,-3500,3500);
    u.z=clamp(u.z-Math.cos(u.a)*d,-3500,3500);
  }
  function playerUnit(s,u,input,dt) {
    const selected=u===hero(s), jet=u.kind==='jet',v=select(s,u);
    const turn=selected?clamp(input.turn||0,-1,1):0;
    const lift=selected?clamp(input.lift||0,-1,1):0;
    const boost=selected&&input.boost;
    if(jet)pilot(s,u,v,turn,lift,boost,dt);
    else{
      const speed=(boost?8:4.8)/Math.max(1,Math.hypot(turn,lift));
      const beforeX=u.x,beforeZ=u.z;
      u.x=clamp(u.x+lift*speed*dt,s.base.x-24,s.base.x-3);
      u.offset=clamp(u.offset+turn*speed*dt,-4.65,4.65);
      u.z=road(s,u.x)+u.offset;
      u.speed=Math.hypot(u.x-beforeX,u.z-beforeZ)/dt;
      const aim=v?clamp(delta(east,heading(u,v)),-.64,.64):0;
      u.a+=(east+aim-u.a)*(1-Math.exp(-9*dt));
    }
    if(selected&&input.special)ability(s,u);
    if(u.cool>0)return;
    const hit=inSight(s,u,v);
    if(selected?input.fire:hit){
      u.cool=selected?(jet?.115:.155):(jet?.61:1.08);
      shoot(s,u,hit?v:null,selected?(jet?15:11):(jet?10:7),selected);
      if(selected)s.events.push('gun');
    }
  }

  // Escorts are part of the visible formation. Their occasional fire
  // contributes only a small fraction of the two playable heroes' damage.
  function support(s,u,dt){
    const jet=u.kind==='jet';
    if(jet){
      const lead=s.jet;
      if(lead.hp<=0){
        u.x+=Math.sin(u.a)*dt*60;u.z-=Math.cos(u.a)*dt*60;
        return;
      }
      const dx=Math.sin(lead.a),dz=-Math.cos(lead.a);
      const ahead=66+3*Math.sin(s.time*.9), left=26+2*Math.cos(s.time*.7);
      u.x=lead.x+dx*ahead+dz*left;
      u.z=lead.z+dz*ahead-dx*left;
      u.y=lead.y+8+Math.sin(lead.pitch)*ahead+1.3*Math.sin(s.time*1.8);
      u.a=lead.a;u.bank=lead.bank*.86;u.pitch=lead.pitch;u.speed=lead.speed;
    }else{
      const t=s.time,side=u.side;
      // Stay clear of the central reticle with a stagger on either side.
      const reach=side===1?8:9;
      const advance=Math.min(reach,t*2.7);
      const patrol=Math.max(0,t-reach/2.7);
      u.x=s.base.x-4+side+advance-1.2*(1-Math.cos(patrol*.65));
      u.speed=advance<reach?2.7:.78*Math.abs(Math.sin(patrol*.65));
      u.z=road(s,u.x)+side*(4.65+.3*Math.sin(t*1.25));
      u.a=east;
    }
    if(u.cool>0)return;
    const v=select(s,u);
    if(!inSight(s,u,v))return;
    u.cool=jet?4.1:2.2+u.side*.16;
    shoot(s,u,v,jet?6:1.5,false,jet);
  }

  function attacker(s,u,dt) {
    const jet=u.kind==='jet',opp=jet?s.jet:s.soldier;
    if(jet){
      // Make a pass over the relay, bank away and loop for another pass.
      const returning=u.run>0;
      const aim=returning?u.exit:heading(u,s.base);
      const rate=clamp(delta(u.a,aim)*2,-1.25,1.25);
      u.a=delta(0,u.a+rate*dt);
      u.bank+=(rate*.74-u.bank)*(1-Math.exp(-4*dt));
      u.pitch=Math.sin(u.age*.74)*.12;
      u.y=u.offset+12*Math.sin(u.age*.74);
      u.x+=Math.sin(u.a)*u.speed*dt;
      u.z-=Math.cos(u.a)*u.speed*dt;
      if(returning)u.run=Math.max(0,u.run-dt);
      else if(planar(u,s.base)<85){
        shoot(s,u,s.base,(5+s.wave*1.4)*s.level,false,true);
        u.exit=u.a;
        u.run=4.8;
      }
    }else{
      u.speed=u.x>u.stop?(4.7+.34*s.wave)*Math.sqrt(s.level):0;
      u.x=Math.max(u.stop,u.x-u.speed*dt);
      u.z=road(s,u.x)+u.offset+.44*Math.sin(u.age*1.9+u.id);
      u.a=heading(u,u.speed===0?s.base:opp);
      if(u.speed===0&&u.attack<=0){
        shoot(s,u,s.base,(2.2+.42*s.wave)*s.level,false,true);
        u.attack=2.35;
      }
    }
    if(opp.hp>0 && opp.grace<=0 && u.cool<=0 && range(u,opp)<(jet?650:65)){
      u.cool=jet?1.25:1.65;
      // Motion helps dodge enemy bolts. Choices depend on the simulation,
      // not wall-clock random values, so a replay reproduces the encounter.
      const moving=jet?Math.abs(opp.bank)>.45||opp.speed>112:opp.speed>2;
      const connects=!moving||Math.floor(u.age*5+u.id)%3===0;
      shoot(s,u,connects?opp:null,(jet?8:5.5)*s.level);
    }
  }

  function step(s,input={},dt=1/60) {
    if(s.phase!=='play'||!(dt>0))return;
    s.time+=dt;s.waveTime+=dt;
    s.hitFlash=Math.max(0,s.hitFlash-dt);
    s.hurtFlash=Math.max(0,s.hurtFlash-dt);
    s.comboTime=Math.max(0,s.comboTime-dt);
    if(!s.comboTime)s.combo=0;
    if(s.intermission>0){
      s.intermission=Math.max(0,s.intermission-dt);
      if(!s.intermission)wave(s,s.wave+1);
    }
    deploy(s);
    const keep=[];
    for(const e of s.fx)if((e.age+=dt)<e.life)keep.push(e);
    s.fx=keep;
    for(const u of s.units){
      u.age+=dt;
      for(const t of ['cool','special','fire','grace','attack','smoke'])u[t]=Math.max(0,u[t]-dt);
      if(u.hp<=0){
        if(u.team==='in'&&(u.respawn=Math.max(0,u.respawn-dt))===0){
          launch(s,u);s.events.push('respawn');
        }
        continue;
      }
      if(u.support)support(s,u,dt);
      else if(u.team==='in')playerUnit(s,u,input,dt);
      else attacker(s,u,dt);
      if(u.kind==='jet'&&u.hp<u.maxHp*.36&&!u.smoke){
        fx(s,u,'smoke',1,6);u.smoke=.12;
      }
    }
    if(s.time>=s.messageUntil && s.time>=(s.hintAt||0)){
      const ground=s.mode==='air';
      if(s.units.some(u=>u.team==='pk' && u.kind===(ground?'soldier':'jet') &&
          planar(u,s.base)<(ground?25:230))){
        say(s,ground?'Ground squad needs you · swap':'Air patrol needs you · swap',2);
        s.hintAt=s.time+6;
      }
    }
    projectiles(s,dt);
    s.units=s.units.filter(u=>u.team==='in'||u.hp>0);
    refresh(s);
    if(s.shield<=0){
      s.phase='lost';s.events.push('loss');
      say(s,'Relay offline',6);
    }else if(!s.remaining && !s.intermission){
      if(s.wave===3){
        s.phase='won';s.events.push('win');
        s.score+=Math.round(s.shield)*10;
        say(s,'Relay secured',6);
      }else{
        s.intermission=4;
        s.shield=Math.min(100,s.shield+5);
        s.jet.hp=s.jet.hp>0?Math.min(100,s.jet.hp+24):0;
        s.soldier.hp=s.soldier.hp>0?Math.min(100,s.soldier.hp+24):0;
        say(s,'Wave clear · shield reinforced',3);
      }
    }
  }
  return {createGame,step,swap,target};
})();

export function createGame(difficulty='normal') { return defenceSim.createGame(difficulty); }
export function step(s,input,dt) { defenceSim.step(s,input,dt); }
export function swap(s) { defenceSim.swap(s); }
export function target(s) { return defenceSim.target(s); }
