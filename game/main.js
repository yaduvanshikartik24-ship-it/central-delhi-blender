import {createGame,step,upgrade,target} from './survival.js';
import {projection,webgl,software} from './view.js';
import {loadHands} from './hands.js';
import {paint} from './effects.js';
import {soundscape} from './sound.js';

const $=id=>document.getElementById(id);
const by=selector=>document.querySelector(selector);
const ui=Object.fromEntries(Array.from(document.querySelectorAll('[id]'),el=>[el.id,el]));
const g=ui.effects.getContext('2d'),audio=soundscape();
const read=(key,fallback)=>{try{return localStorage.getItem('dead-signal/'+key)??fallback}catch{return fallback}};
function save(key,value){try{localStorage.setItem('dead-signal/'+key,value)}catch{/* Storage is optional. */}}
function write(el,text){if(el.textContent!==text)el.textContent=text}
const modes=Array.from(ui.mode.children);
const qualities=[720,1080,1440,2160];
let quality=Number(read('resolution',1080)),muted=read('mute','0')==='1',mode='normal';
if(!qualities.includes(quality))quality=1080;
let s=null,draw=null,engine='Loading',running=false,closing=null,recovering=false;
let w,h,frame,last,lag,silence,high=0,recorded=0;
const keys=new Set(),held=new Set(),pad=ui.pad,thumb=pad.firstElementChild;
let pointer=null,stick=null,turn=0,lift=0,x=.5,y=.5,once={};

function difficulty(value){
  mode=modes.some(b=>b.dataset.mode===value)?value:'normal';
  for(const b of modes)b.setAttribute('aria-pressed',String(mode===b.dataset.mode));
  save('mode',mode);
  high=Number(read('best/'+mode,0))||0;recorded=high;
  write(ui.record,'Best  '+high.toLocaleString('en-US'));
}
modes.forEach(b=>b.onclick=()=>difficulty(b.dataset.mode));
difficulty(read('mode','normal'));
const killsText=()=>s.kills+(s.kills===1?' kill':' kills');
function saveBest(){
  if(s&&s.score>high){high=s.score;save('best/'+mode,high)}
}

function dimensions(q){
  const a=innerWidth||1,b=innerHeight||1;
  const k=Math.min(q/Math.min(a,b),Math.min(q*2.45,4096)/Math.max(a,b));
  return [Math.round(k*a),Math.round(k*b)];
}
function size(){
  [w,h]=dimensions(quality);
  if(ui.effects.width!==w||ui.effects.height!==h){ui.effects.width=w;ui.effects.height=h}
  write(ui.quality,quality===2160?'4K':quality+'p');
  ui.quality.title=engine+' · '+w+' × '+h;
}
addEventListener('resize',size);
size();

function setAudio(value){
  muted=value;audio.mute(value);save('mute',value?1:0);
  by('#audio use').setAttribute('href',value?'#quiet':'#volume');
  ui.audio.setAttribute('aria-label',value?'Enable sound':'Mute sound');
  ui.audio.title=ui.audio.getAttribute('aria-label')+' (M)';
}
setAudio(muted);
ui.audio.onclick=()=>setAudio(!muted);
if(!document.fullscreenEnabled)ui.full.hidden=true;
ui.full.onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{ui.full.hidden=true}
};

// Menus share one focus trap. Closing a sub-menu during a run always returns
// to a paused frame, never to unannounced combat.
function dismiss(){
  closing=null;
  if(ui.dialog.open)ui.dialog.close();
}
function panel(label,title,brief,options,cancel){
  closing=cancel;
  write(ui.overline,label);write(ui.title,title);
  ui.brief.innerHTML=brief;ui.options.replaceChildren();
  for(const [name,action,detail,style] of options){
    const b=document.createElement('button');b.textContent=name;
    if(detail){const sub=document.createElement('small');sub.textContent=detail;b.append(sub)}
    b.className=style||'';b.onclick=action;
    ui.options.append(b);
  }
  if(!ui.dialog.open)ui.dialog.showModal();
  ui.dialog.scrollTop=0;
  (by('#options .primary')||ui.options.firstElementChild).focus({preventScroll:true});
}
ui.dialog.oncancel=e=>{e.preventDefault();closing?.()};
const back=()=>s?pauseMenu():dismiss();
function guide(){
  panel('Field manual','How to play',
    '<p>Kill every zombie in five waves. Dodge incoming strikes and defend the last radio post.</p>'+
    '<p><b>Move</b> with WASD, the arrow keys or the left stick.</p>'+
    '<p><b>Point and hold</b> the mouse or touch a zombie to shoot. Aim for the head. Hold Space or Fire for help targeting nearby zombies.</p>'+
    '<p><b>Q</b> switches weapons. <b>R</b> reloads. Empty magazines reload automatically.</p>'+
    '<p><b>E</b> sends an electric pulse through nearby enemies. Supplies come to you. Choose an upgrade after each wave.</p>'+
    '<p><b>Esc / P</b> pauses. <b>M</b> toggles sound. <b>F</b> toggles fullscreen where available.</p>',
    [['Got it',back,null,'primary']],back);
}
ui.how.onclick=guide;
ui.credits.onclick=()=>panel('New Delhi · Sector 07','Credits',
  '<p>Dead Signal is an original game set in the Central Delhi Blender project.</p>'+
  '<p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> · ODbL</p>'+
  '<p>City workflow inspired by Gizmo Labs. Three.js rendering, Poly Haven assets and Barlow Condensed typography.</p>'+
  '<p><a href="https://github.com/yaduvanshikartik24-ship-it/central-delhi-blender/blob/main/CREDITS.md" target="_blank" rel="noopener">All credits and licenses ↗</a></p>',
  [['Back',dismiss,null,'primary']],dismiss);
function graphics(){
  if(running)stop();
  const options=qualities.map(q=>{
    const [a,b]=dimensions(q);
    return [(q===2160?'4K':q+'p')+'   ·   '+a+' × '+b+(q===quality?'   ✓':''),
      ()=>{quality=q;save('resolution',q);size();back()},null,q===quality?'primary':''];
  });
  panel('Display · '+engine,'Resolution','Choose the game resolution. Lower settings can improve frame rate.',
    [...options,['Back',back,null,'back']],back);
}
ui.quality.onclick=graphics;
function pauseMenu(){
  panel('Wave '+s.wave+' of 5 · '+killsText(),'Paused','',
    [['Resume',resume,null,'primary'],['How to play',guide],['Graphics · '+quality+'p',graphics],['Restart run',start],['Main menu',home,null,'back']],resume);
}
function pause(){if(running){stop();pauseMenu()}}
ui.pause.onclick=pause;

function between(){
  running=false;clearInput();saveBest();
  // Allow the last impact and wave sound to play out.
  silence=setTimeout(()=>audio.pause(),900);
  if(s.phase==='upgrade'){
    panel('Wave '+s.wave+' cleared','Choose an upgrade','Your magazines are full. Pick one upgrade to start wave '+(s.wave+1)+'.',
      [...s.choices.map(c=>[c.name,()=>{if(upgrade(s,c.key))resume()},c.description]),['End run',home,null,'back']],null);
    return;
  }
  const win=s.phase==='won';
  panel(win?'All five waves cleared':'Wave '+s.wave+' of 5',win?'Delhi survives':'Signal lost',
    '<p>'+(win?'Help arrived at dawn. You held the avenue.':'The infected overran the radio post.')+'</p>'+
    '<p><b>'+s.score.toLocaleString('en-US')+' points</b>'+(s.score>recorded?' · New best':'')+'</p>'+
    '<p>'+killsText()+' · '+s.headshots+(s.headshots===1?' headshot':' headshots')+' · '+s.bestCombo+' best streak</p>',
    [[win?'Play again':'Try again',start,null,'primary'],['Main menu',home]],home);
}

// Keep pointer actions independent. A finger can strafe while another holds
// Fire. Single clicks survive frames that arrive before the next physics tick.
function clearPad(){stick=null;turn=lift=0;thumb.style.transform='none'}
function clearInput(){keys.clear();held.clear();pointer=null;once={};clearPad()}
function aim(e){
  x=Math.min(1,Math.max(0,e.clientX/innerWidth));y=Math.min(1,Math.max(0,e.clientY/innerHeight));
}
ui.effects.onpointerdown=e=>{
  if(!running||e.button!==0||pointer!==null)return;
  e.preventDefault();ui.effects.setPointerCapture(e.pointerId);
  pointer=e.pointerId;aim(e);once.manual=true;
};
ui.effects.onpointermove=e=>{
  if(running&&(e.pointerId===pointer||(e.pointerType==='mouse'&&pointer===null)))aim(e);
};
ui.effects.oncontextmenu=e=>e.preventDefault();
ui.fire.onpointerdown=e=>{
  if(!running)return;
  e.preventDefault();ui.fire.setPointerCapture(e.pointerId);
  held.add(e.pointerId);once.auto=true;
};
function movePad(e){
  if(e.pointerId!==stick)return;
  const b=pad.getBoundingClientRect();
  const dx=e.clientX-b.left-b.width/2,dy=e.clientY-b.top-b.height/2;
  const r=b.width*.32,k=Math.max(r,Math.hypot(dx,dy));
  turn=dx/k;lift=-dy/k;
  thumb.style.transform='translate('+turn*r+'px,'+(-lift*r)+'px)';
}
pad.onpointerdown=e=>{
  if(!running||stick!==null)return;
  pad.setPointerCapture(e.pointerId);stick=e.pointerId;movePad(e);
};
pad.onpointermove=movePad;
function release(e){
  if(e.pointerId===stick)clearPad();
  if(e.pointerId===pointer)pointer=null;
  held.delete(e.pointerId);
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])addEventListener(type,release);
for(const [id,kind] of [['swap','change'],['reload','reload'],['special','special']]){
  $(id).onclick=()=>{if(running)once[kind]=true};
}
const actions={KeyQ:'change',KeyE:'special',KeyR:'reload'};
addEventListener('keydown',e=>{
  if(e.ctrlKey||e.altKey||e.metaKey)return;
  const k=e.code;
  if(!e.repeat&&k==='KeyM')setAudio(!muted);
  if(!e.repeat&&k==='KeyF'&&!ui.full.hidden)ui.full.click();
  if(ui.dialog.open){
    if(k==='KeyP'&&!e.repeat&&closing===resume)resume();
    // Do not let held Space accept an upgrade or restart on death.
    if(k==='Space'&&e.repeat)e.preventDefault();
    return;
  }
  if(!running)return;
  if(k==='Escape'||k==='KeyP'){
    e.preventDefault();if(!e.repeat)pause();return;
  }
  if(['Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(k))e.preventDefault();
  keys.add(k);
  if(!e.repeat&&actions[k])once[actions[k]]=true;
  if(!e.repeat&&k==='Space')once.auto=true;
});
addEventListener('keyup',e=>keys.delete(e.code));
addEventListener('blur',pause);
document.addEventListener('visibilitychange',()=>{if(document.hidden)pause()});
const heldKey=(a,b)=>Number(keys.has(a)||keys.has(b));
function controls(v){
  const manual=pointer!==null||once.manual;
  const assist=!manual&&(keys.has('Space')||held.size>0||once.auto);
  return {
    turn:turn+heldKey('KeyD','ArrowRight')-heldKey('KeyA','ArrowLeft'),
    lift:lift+heldKey('KeyW','ArrowUp')-heldKey('KeyS','ArrowDown'),
    fire:!!(manual||assist),assist:!!assist,
    aimX:assist?0:(x-.5)*w/v.f,aimY:assist?0:(.5-y)*h/v.f,
    reload:once.reload,change:once.change,special:once.special
  };
}

const label=Object.fromEntries(['score b','wave span','wave small','wave em','health b','health em','ammo span','ammo b','ammo small','swap span','reload span','special span'].map(k=>[k,by('#'+k)]));
function bar(el,n){const t='scaleX('+n+')';if(el.style.transform!==t)el.style.transform=t}
function hud(){
  write(label['score b'],String(s.score).padStart(6,'0'));
  write(ui.kills,killsText()+(s.combo>1?(innerWidth<=620?'\n':'  ·  ')+s.combo+' streak':''));
  write(label['wave span'],'Wave '+s.wave);
  write(label['wave small'],s.remaining+' left');
  bar(label['wave em'],1-s.remaining/s.waveTotal);
  write(label['health b'],String(s.player.hp));
  ui.health.classList.toggle('low',s.player.hp<=s.player.maxHp*.3);
  bar(label['health em'],s.player.hp/s.player.maxHp);
  write(label['ammo span'],s.weapon);
  write(label['ammo b'],String(s.ammo));write(label['ammo small'],'/ '+s.mag);
  write(label['swap span'],s.weapon==='shotgun'?'Carbine':'Shotgun');
  write(label['special span'],s.special>0?Math.ceil(s.special)+'s':'Pulse');
  write(label['reload span'],s.reload?s.reload.toFixed(1)+'s':'Reload');
  write(ui.callout,s.messageUntil>s.time&&!s.message.startsWith('Wave')?s.message:'');
  const touch=matchMedia('(pointer:coarse),(max-width:950px)').matches;
  write(ui.hint,s.reload?'RELOADING  '+s.reload.toFixed(1)+'s':s.time<6&&!s.kills?
    (touch?'Tap a zombie or hold FIRE':'Aim and hold click  ·  Hold SPACE for assist'):
    s.time>7&&s.time<11&&!s.special?(touch?'Tap PULSE to push back the horde':'Press E to push back the horde'):'');
}

addEventListener('pagehide',saveBest);
function home(){
  stop();dismiss();s=null;
  ui.home.hidden=false;ui.world.hidden=ui.hud.hidden=ui.pause.hidden=true;
  document.body.classList.remove('playing');difficulty(mode);
}
function start(){
  if(!draw||recovering)return;
  stop();s=createGame(mode);x=y=.5;
  ui.home.hidden=true;ui.world.hidden=ui.hud.hidden=ui.pause.hidden=false;
  document.body.classList.add('playing');resume();
}
ui.launch.onclick=start;
function stop(){
  running=false;cancelAnimationFrame(frame);clearTimeout(silence);
  audio.pause();clearInput();saveBest();
}
function resume(){
  if(recovering||!s||s.phase!=='play')return;
  dismiss();document.activeElement?.blur();clearInput();clearTimeout(silence);audio.wake();
  last=0;lag=0;running=true;frame=requestAnimationFrame(tick);
}
function tick(now){
  if(!running)return;
  if(last)lag+=Math.min((now-last)/1000,.2);
  last=now;
  const v=projection(w,h,s.player);
  let input=controls(v);
  while(lag>=1/60&&s.phase==='play'){
    step(s,input);
    once={};lag-=1/60;input=controls(v);
  }
  const events=s.events.splice(0);
  const fire=Math.max(s.fire/(s.weapon==='carbine'?.076:.115),events.some(e=>e.kind==='gun')?.25:0);
  const assisted=input.assist&&target(s,input);
  const point=assisted?v.project(assisted.x,assisted.h*.64,assisted.z):
    input.assist?{x:w/2,y:h/2}:{x:w*x,y:h*y};
  try{draw(s,v,fire)}
  catch(error){
    if(engine==='WebGL 2'){recover(error);return}
    fail(error);return;
  }
  paint(g,s,v,fire,point.x,point.y,events);
  hud();audio.update(s,events);
  if(s.phase==='play')frame=requestAnimationFrame(tick);
  else between();
}

function fail(error){
  console.error(error);stop();recovering=false;
  panel('Loading failed','Signal interrupted','One or more game assets could not load. Reconnect and try again.',
    [['Try again',()=>location.reload(),null,'primary']],null);
}
async function fallback(){
  const canvas=document.createElement('canvas');canvas.id='scene';
  ui.scene.replaceWith(canvas);ui.scene=canvas;
  draw=await software(canvas);engine='Canvas';size();
}
async function recover(error){
  if(recovering||engine!=='WebGL 2')return;
  console.warn('Switching to Canvas',error);
  recovering=true;const active=running;stop();
  try{
    await fallback();recovering=false;
    if(active&&s?.phase==='play')pauseMenu();
    else if(active&&s)between();
  }catch(e){fail(e)}
}
async function init(){
  try{
    const gl=ui.scene.getContext('webgl2',{antialias:true,powerPreference:'high-performance'});
    if(!gl)await fallback();
    else{
      draw=await webgl(ui.scene,gl);engine='WebGL 2';
      ui.scene.addEventListener('webglcontextlost',e=>{e.preventDefault();recover(e)});
    }
  }catch(e){console.warn('Using Canvas',e);await fallback()}
  size();
}
Promise.all([init(),loadHands()]).then(()=>{
  write(by('#launch span'),'Start run');ui.launch.disabled=false;
}).catch(fail);
