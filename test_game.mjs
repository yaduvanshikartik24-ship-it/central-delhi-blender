// Run from any directory with node test_game.mjs. No WebGL or browser required.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGame,step,target,upgrade} from './game/survival.js';
import {projection} from './game/view.js';
import {infectedRow,infectedFrame} from './game/infected.js';

// A projected head must still be a headshot after a resize or a sidestep.
// Exercise both phone orientations as well as 16:9 and ultra-wide monitors.
for(const [w,h] of [[1920,1080],[3840,2160],[2560,1080],[390,844],[844,390]]){
  const s=createGame();
  s.player.x=1.25;
  const v=projection(w,h,s.player);
  for(const z of s.zombies){
    const p=v.project(z.x,z.h*.9,z.z);
    const input={aimX:(p.x-w*.5)/v.f,aimY:(h*.5-p.y)/v.f};
    assert.equal(target(s,input),z);
  }
  const p=v.project(s.zombies[0].x,s.zombies[0].h*.9,s.zombies[0].z);
  step(s,{aimX:(p.x-w*.5)/v.f,aimY:(h*.5-p.y)/v.f,fire:true});
  assert.equal(s.headshots,1);
}
for(const kind of ['walker','runner','brute','boss']){
  const z={kind,id:4};
  assert.ok(infectedRow(z)>=0&&infectedRow(z)<6);
  const frames=new Set(Array.from({length:240},(_,i)=>infectedFrame(z,i/60)));
  assert.deepEqual(frames,new Set([0,1,2,3,4,5,6,7]));
}
for(const path of ['index.html','defence/index.html']){
  const html=readFileSync(new URL(path,import.meta.url),'utf8');
  const destination=html.match(/content="0;url=([^"]+)"/)[1];
  assert.equal(new URL(destination,new URL(path,import.meta.url)).href,new URL('game/',import.meta.url).href);
}
console.log('Projection, sprite animation and both entry points passed');
const dt=1/60;
function tick(s,n=1,input={}) {
  for(let i=0;i<n;i++)step(s,input,dt);
}
function aim(s,z,height=.9) {
  const d=s.player.z-z.z;
  return {aimX:(z.x-s.player.x)/d,aimY:(z.h*height-1.6)/d,fire:true};
}
function firstShot(height) {
  const s=createGame();
  const z=s.zombies[1],input=aim(s,z,height);
  assert.equal(target(s,input),z);
  step(s,input,dt);
  assert.equal(s.ammo,s.mag-1);
  assert.equal(s.shots.length,1);
  assert.equal(s.shots[0].heavy,false);
  assert.ok(s.hitFlash>0 && s.fire>0 && z.hit>0);
  assert.equal(s.critical,height===.9);
  assert.equal(s.headshots,Number(s.critical));
  return z.maxHp-z.hp;
}
assert.equal(firstShot(.9),2*firstShot(.56));
{
  const s=createGame(),input={fire:true,aimX:.86,aimY:.28};
  assert.equal(target(s,input),null);
  step(s,input,dt);
  assert.ok(!s.hitFlash && s.ammo===s.mag-1);
  input.assist=true;
  assert.equal(target(s,input),s.zombies[0]);
  tick(s,7,input);
  assert.ok(s.hitFlash && !s.critical);
  step(s,{reload:true},dt);
  assert.equal(s.reload,s.reloadMax);
  tick(s,92,{fire:true});
  assert.ok(s.reload>0);
  tick(s);
  assert.equal(s.ammo,s.mag);
  step(s,{change:true},dt);
  assert.equal(s.weapon,'shotgun');
  tick(s,14);
  step(s,aim(s,s.zombies[0]),dt);
  assert.equal(s.shots.length,7);
  assert.ok(s.shots.every(b=>b.heavy));
  assert.equal(s.ammo,s.mag-1);
  assert.equal(s.kills,1);
  step(s,{change:true},dt);
  assert.equal(s.weapon,'carbine');
  assert.equal(s.ammo,s.mag);
  step(s,{change:true},dt);
  assert.equal(s.ammo,s.mag-1);
  tick(s,220);
  assert.equal(s.combo,0);
  assert.equal(s.bestCombo,1);
  assert.equal(s.shots.length,0);
}
{
  const s=createGame();
  const z=s.zombies[0],before=z.z;
  step(s,{special:true},dt);
  assert.equal(s.pulse,0);
  assert.ok(z.stun>0 && z.z<before && z.hp<z.maxHp);
  tick(s,42,{special:true});
  assert.equal(s.pulse,-1);
  assert.equal(s.events.filter(e=>e.kind==='special').length,1);
  tick(s,100,{turn:1,lift:1});
  assert.equal(s.player.x,4.4);
  assert.equal(s.player.z,-4);
  tick(s,180,{turn:-1,lift:-1});
  assert.equal(s.player.x,-4.4);
  assert.equal(s.player.z,4);
}

{
  const still=createGame(),dodge=createGame();
  for(let n=0;n<900 && !still.zombies.some(z=>z.windup>0);n++){
    tick(still);tick(dodge);
  }
  tick(still,20);tick(dodge,20,{turn:1});
  assert.ok(still.player.hp<still.player.maxHp);
  assert.equal(dodge.player.hp,dodge.player.maxHp);
}

function run(difficulty,strategy,build=['power','focus','power','power']) {
  const s=createGame(difficulty),counts={},items=new Set(),types=new Set();
  let upgrades=0,expected=0;
  for(let frame=0;frame<60*300;frame++){
    if(s.phase==='upgrade'){
      assert.equal(s.remaining,0);
      assert.equal(s.choices.length,3);
      assert.equal(new Set(s.choices.map(c=>c.key)).size,3);
      assert.ok(s.choices.every(c=>c.name && c.description));
      assert.equal(upgrade(s,'unknown'),false);
      const pausedAt=s.time;
      tick(s,4,{fire:true});
      assert.equal(s.time,pausedAt);
      const prevWave=s.wave,key=build[upgrades++];
      assert.equal(upgrade(s,key),true);
      assert.equal(upgrade(s,key),false);
      assert.equal(s.wave,prevWave+1);
      assert.equal(s.phase,'play');
      assert.equal(s.remaining,s.waveTotal);
      assert.equal(s.ammo,s.mag);
      assert.equal(s.special,0);
      if(key==='armour')assert.equal(s.player.hp,s.player.maxHp);
      if(key==='magazine')assert.equal(s.mag,26+8*s.extended);
    }
    const p=s.player;
    const active=s.zombies.filter(z=>!z.dead).sort((a,b)=>(p.z-a.z)/a.speed-(p.z-b.z)/b.speed);
    assert.equal(s.remaining,active.length+s.queue.length);
    for(const z of active){
      types.add(z.kind);
      assert.ok(z.z<p.z && Math.abs(z.x)<7.5 && Number.isFinite(z.a));
      assert.ok(z.hp>0 && z.hp<=z.maxHp);
    }
    const nearest=active[0];
    const input=strategy==='assist'
      ? {fire:true,assist:true,special:nearest && p.z-nearest.z<11}
      : strategy==='manual' && nearest ? aim(s,nearest) : {};
    step(s,input,dt);
    for(const e of s.events){
      counts[e.kind]=(counts[e.kind]||0)+1;
      assert.ok([e.x,e.y,e.z].every(Number.isFinite));
      if(e.kind==='pickup')items.add(e.item);
      if(e.kind==='wave')expected+=s.waveTotal;
    }
    s.events.length=0;
    assert.ok(s.ammo>=0 && s.ammo<=s.mag);
    assert.ok(p.hp>=0 && p.hp<=p.maxHp);
    if(s.phase==='won'||s.phase==='lost')break;
  }
  const idle=strategy==='idle';
  assert.equal(s.phase,idle?'lost':'won');
  assert.equal(target(s,{assist:true}),null);
  assert.equal(counts[idle?'loss':'win'],1);
  if(idle){
    assert.equal(s.player.hp,0);
    assert.equal(s.kills,0);
    assert.ok(counts.hurt>0);
  }else{
    assert.equal(upgrades,4);
    assert.equal(counts.wave,5);
    assert.equal(counts.boss,1);
    assert.equal(counts.upgrade,4);
    assert.equal(counts.down,expected);
    assert.equal(s.kills,expected);
    assert.equal(s.remaining,0);
    assert.equal(types.size,4);
    assert.deepEqual(items,new Set(['health','charge','ammo']));
    assert.ok(s.bestCombo>1 && s.score>0);
    if(strategy==='manual')assert.ok(s.headshots>=s.kills);
    if(strategy==='assist')assert.ok(counts.special>0 && counts.reload>0 && counts.ready>0);
  }
  const end=JSON.stringify(s);
  tick(s,60,{fire:true,special:true,turn:1});
  assert.equal(JSON.stringify(s),end);
  console.log(difficulty,strategy,s.phase,s.time.toFixed(1)+'s',s.kills+' kills',s.score+' points');
  return s;
}
for(const difficulty of ['easy','normal','hard']){
  run(difficulty,'idle');
  run(difficulty,'manual');
  run(difficulty,'assist');
}
const alternate=run('normal','manual',['magazine','haste','armour','tesla']);
assert.equal(alternate.player.maxHp,125);
assert.equal(alternate.mag,34);
assert.ok(alternate.reloadMax<1.55 && alternate.specialMax<13 && alternate.pulsePower>1);
console.log('All survival checks passed');
