// node test_defence.mjs — run the campaign with the same controller inputs
// used by the browser, without accessing a canvas, network or GPU.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source = readFileSync(new URL('./defence/sim.js',import.meta.url));
const {createGame,step,swap,target} = await import('data:text/javascript;base64,'+source.toString('base64'));
const dt = 1/60;
const tick = (s,buttons,frames) => {
  for(let i=0;i<frames;i++) step(s,buttons,dt);
};
const hero = s=>s.mode==='air'?s.jet:s.soldier;
const finite = (o,props) => {
  for(const key of props) assert(Number.isFinite(o[key]),'Invalid '+key+' on '+(o.kind||'tracer'));
};
function validate(s){
  assert(s.shield>=0&&s.shield<=100);
  assert(s.wave>=1&&s.wave<=3);
  const ids=new Set();
  for(const u of s.units){
    assert(!ids.has(u.id));ids.add(u.id);
    finite(u,['x','y','z','a','bank','pitch','hp','maxHp','speed','fire','cool','special','specialMax']);
    assert(u.hp>=0&&u.hp<=u.maxHp);
    assert(u.special>=0&&u.special<=u.specialMax);
    if(u.kind==='soldier'){
      assert.equal(u.y,0);
      assert(Math.abs(u.z-46-.0529*(u.x-s.base.x))<=5.2,'Soldier left the avenue');
    }else assert(u.y>=70&&u.y<=430,'Aircraft left its altitude envelope');
  }
  const v=target(s);
  if(v){
    assert.equal(v.team,'pk');
    assert.equal(v.kind,hero(s).kind);
    assert(v.hp>0 && ids.has(v.id));
  } else assert(!s.locked);
  for(const b of s.shots)finite(b,['x','y','z','px','py','pz']);
  for(const e of s.fx) {
    finite(e,['x','y','z','age','life','size']);
    assert(e.age>=0&&e.age<e.life&&e.size>0);
  }
  assert(s.shots.length<125&&s.fx.length<125,'Live effects accumulated');
}

// Validate formation, steering conventions, team fire and independent charges.
{
  const s=createGame();
  assert.equal(s.mode,'air');
  assert.equal(s.phase,'play');
  assert.equal(s.shield,100);
  assert(s.locked && target(s).kind==='jet');
  const friends=s.units.filter(u=>u.team==='in');
  const squad=friends.filter(u=>u.kind==='soldier'&&u!==s.soldier);
  const wing=friends.find(u=>u.kind==='jet'&&u!==s.jet);
  assert.equal(friends.length,5);
  assert.equal(squad.length,2);
  assert(squad.every(u=>u.x-s.soldier.x>=5&&u.x-s.soldier.x<=9));
  assert((squad[0].z-46)*(squad[1].z-46)<0);
  assert(wing.x>s.jet.x+50 && Math.abs(wing.z-s.jet.z)>18);
  tick(s,{},20);
  assert(s.shots.some(b=>b.team==='in'&&b.heavy),'Wingman did not assist');
  const start=s.jet.a;
  tick(s,{turn:1,lift:1,boost:true},24);
  assert(s.jet.a>start && s.jet.y>208 && s.jet.bank>0 && s.jet.speed>100);
  step(s,{special:true},dt);
  assert.equal(s.jet.special,s.jet.specialMax);
  swap(s);
  assert.equal(s.mode,'ground');
  assert.equal(target(s).kind,'soldier');
  const x=s.soldier.x,z=s.soldier.z;
  tick(s,{turn:1,lift:1,boost:true,special:true},28);
  assert(s.soldier.x>x&&s.soldier.z>z);
  assert(s.soldier.special>0&&s.jet.special>0);
  assert.equal(s.events.filter(e=>e==='special').length,2,'Holding special bypassed cooldown');
  assert(squad.every(u=>u.x>x+7));
  validate(s);
}

function campaign(level,active){
  const s=createGame(level), waves=new Set(), seen=new Set();
  // Keep firing and alternate every seven seconds. No scripted hits,
  // invincibility, altered positions or simulated outcomes.
  for(let i=0;i<60*240&&s.phase==='play';i++){
    if(active && i>0 && i%420===0)swap(s);
    step(s,{fire:active,special:active && i%120===0},dt);
    waves.add(s.wave);
    for(const event of s.events)seen.add(event);
    s.events.length=0;
    if(i%15===0)validate(s);
  }
  assert.equal(s.phase,active?'won':'lost');
  assert(seen.has(active?'win':'loss'));
  if(active){
    assert.deepEqual([...waves],[1,2,3]);
    assert(s.shield>0&&s.score>0&&s.bestCombo>1);
    assert(s.airKills>0 && s.groundKills>0 && s.remaining===0);
    for(const e of ['wave','swap','special','gun','hit','down'])assert(seen.has(e),e);
  }else{
    assert.equal(s.shield,0);
    assert(seen.has('hurt') && seen.has('respawn'));
  }
  const result=[s.phase,s.time,s.shield,s.score,s.mode];
  swap(s);tick(s,{fire:true,special:true},60);
  assert.deepEqual([s.phase,s.time,s.shield,s.score,s.mode],result,'Terminal state changed');
  assert.equal(target(s),null);
  console.log(level,s.phase,'in',s.time.toFixed(1)+'s,',s.score,'points, shield',Math.round(s.shield));
  return result;
}
for(const level of ['easy','normal','hard']){
  campaign(level,false);
  const win=campaign(level,true);
  if(level==='normal')assert.deepEqual(campaign(level,true),win,'Replay diverged');
}
