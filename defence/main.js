import {createGame,step,swap} from './sim.js';
import {follow,mapLayer} from './city.js';
import {makeCanvas} from './canvas.js';
import {display} from './hud.js';
import {soundscape} from './sound.js';

const $=id=>document.getElementById(id);
const sound=soundscape(),keys=new Set(),touch=matchMedia('(pointer:coarse)').matches;
const dialog=$('dialog'),overlay=$('overlay');
let game,render,paint,city,last=0,lag=0,difficulty='normal',muted=false,paused=false;
let frameBudget=1152000,slow=0;
let canvas=$('view'),usingGL=false,stickId=null,fireId=null,turn=0,lift=0,ability=false;
const playing=()=>game?.phase==='play'&&!paused;
const stored=(key,def='')=>{try{return localStorage.getItem('shield.'+key)??def}catch{return def}};
const save=(key,val)=>{try{localStorage.setItem('shield.'+key,String(val))}catch{}};
const best=()=>Number(stored(difficulty,'0'))||0;
function choose(d) {
  difficulty=d;save('level',d);
  document.querySelectorAll('[data-d]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.d===d)));
  $('record').textContent=best()?'Best '+best().toLocaleString():'';
}
document.querySelectorAll('[data-d]').forEach(b=>b.onclick=()=>choose(b.dataset.d));
choose(['easy','normal','hard'].includes(stored('level'))?stored('level'):'normal');

function clearControls(){
  keys.clear();turn=lift=0;ability=false;stickId=fireId=null;
  $('stick').firstElementChild.style.transform='';
}
function panel(name,copy,buttons,kicker='Delhi Shield'){
  clearControls();
  $('category').textContent=kicker;$('title').textContent=name;
  $('brief').innerHTML=copy;$('options').replaceChildren();
  buttons.forEach(([label,fn],i)=>{
    const button=document.createElement('button');
    button.textContent=label;
    if(!i)button.className='gold';
    button.onclick=()=>{dialog.close();fn()};
    $('options').appendChild(button);
  });
  dialog.showModal();dialog.scrollTop=0;
}

function help(){
  const controls=touch||innerWidth<871?
    '<p>Drag the left stick to steer or move. Hold <b>Fire</b> to shoot. Tap <b>Air</b> or <b>Ground</b> to switch roles. Tap the gold button for your special ability.</p>':
    '<div class="row">Steer and climb or walk <b>W A S D</b></div><div class="row">Boost or sprint <b>Shift</b></div><div class="row">Hold to fire <b>Space / Click</b></div><div class="row">Switch roles <b>Q</b></div><div class="row">Special ability <b>E</b></div><div class="row">Pause <b>Esc / P</b></div>';
  panel('How to play', '<p>Keep the city shield above zero for three waves. Your Indian wingman and soldiers cover you. The teammate you leave behind keeps fighting.</p>'+controls+
    '<p><b>Release the stick or keys</b> to follow a target automatically. Gold brackets indicate a lock. The number beside the switch button shows threats on the other front.</p>'+
    '<p><b>Sky Pulse</b> strikes nearby jets. <b>Rally</b> pushes back infantry and restores shield power. Your fighter and soldier return after three seconds if knocked out.</p>',
    [[game?'Back':'Got it',()=>{if(game)pause()}]]);
}
function credits(){
  panel('Credits','<p>Delhi Shield is an original fictional arcade scenario. Its teams, equipment and events are imagined for play.</p>'+
    '<p>Map data © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> under ODbL. Map prepared from Geofabrik. City built with Blender, rendered with Three.js and Canvas. Textures from Poly Haven. Barlow by the Barlow Project Authors.</p>'+
    '<p>Original models and sound effects created for this game. The menu uses an AI-generated illustration.</p>'+
    '<a target="_blank" rel="noopener" href="https://github.com/yaduvanshikartik24-ship-it/central-delhi-blender/blob/main/CREDITS.md">Full credits &amp; licences ↗</a>',[['Back',()=>{}]]);
}
$('help').onclick=help;$('credits').onclick=credits;
function ui(on){
  $('home').hidden=on;$('status').hidden=$('pause').hidden=$('world').hidden=!on;
  document.body.classList.toggle('playing',on);
}
function home(){
  game=null;paused=false;clearControls();ui(false);sound.pause();choose(difficulty);
}
function start(){
  game=createGame(difficulty);paused=false;clearControls();ui(true);sound.wake();
  last=performance.now();lag=0;resize();document.activeElement?.blur();
  draw();last=performance.now();
}
function resume(){
  paused=false;clearControls();last=performance.now();sound.wake();document.activeElement?.blur();
}
function pause(){
  if(!game||game.phase!=='play')return;
  paused=true;sound.pause();
  panel('Paused','<p>Wave '+game.wave+' of 3 &nbsp; · &nbsp; '+game.score.toLocaleString()+' points &nbsp; · &nbsp; '+Math.ceil(game.shield)+'% shield</p>',
    [['Resume',resume],['How to play',help],['Restart mission',start],['Main menu',home]],usingGL?'3D · WebGL 2':'3D · Software');
}
function finish(){
  const win=game.phase==='won',record=best()<game.score;
  if(record)save(difficulty,game.score);
  const elapsed=Math.floor(game.time);
  const rows=[['Score',game.score.toLocaleString()],['Best streak','×'+game.bestCombo],['Aircraft stopped',game.airKills],['Infantry stopped',game.groundKills],['Shield remaining',Math.ceil(game.shield)+'%'],['Mission time',Math.floor(elapsed/60)+'m '+elapsed%60+'s']];
  panel(win?'Delhi secured':'Shield offline',
    (win?'<p>All three waves repelled. Both squads are back on patrol.</p>':'<p>Wave '+game.wave+' broke through. Switch roles with '+(touch?'the role button':'Q')+' and use Rally to repair the shield.</p>')+
    rows.map(([a,b])=>'<div class="row">'+a+'<b>'+b+'</b></div>').join(''),
    [[win?'Play again':'Retry mission',start],['Main menu',home]],record?'New personal best':'Mission report');
  const done=game;setTimeout(()=>{if(game===done)sound.pause()},800);
}
dialog.addEventListener('cancel',e=>{
  e.preventDefault();
  if(!game){dialog.close();return}
  if(game.phase!=='play'){dialog.close();home();return}
  dialog.close();resume();
});
$('launch').onclick=start;$('pause').onclick=pause;
function mute(val){
  muted=val;sound.mute(val);save('muted',val?1:0);
  $('audio').querySelector('use').setAttribute('href',muted?'#mute':'#sound');
  $('audio').setAttribute('aria-label',muted?'Enable sound':'Mute sound');
}
$('audio').onclick=()=>{mute(!muted);if(!muted&&playing())sound.wake()};
mute(stored('muted')==='1');
if(!document.fullscreenEnabled)$('expandBtn').hidden=true;
$('expandBtn').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{}
};
function switchRole(){if(playing()){swap(game);ability=false}}
$('swap').onclick=switchRole;
$('ability').onclick=()=>{if(playing())ability=true};
document.addEventListener('keydown',e=>{
  if(dialog.open||e.altKey||e.ctrlKey||e.metaKey)return;
  if(e.code==='KeyM'&&!e.repeat)$('audio').click();
  if(e.code==='KeyF'&&!e.repeat)$('expandBtn').click();
  if(!playing())return;
  if(['Space','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Escape'].includes(e.code))e.preventDefault();
  keys.add(e.code);
  if(e.repeat)return;
  if(e.code==='KeyQ')switchRole();
  if(e.code==='KeyE')ability=true;
  if(e.code==='Escape'||e.code==='KeyP')pause();
});
document.addEventListener('keyup',e=>keys.delete(e.code));
window.addEventListener('blur',()=>{if(playing())pause()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing())pause()});
const stick=$('stick');
function steer(e){
  if(e.pointerId!==stickId)return;
  const r=stick.getBoundingClientRect(),x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2;
  const scale=Math.max(29,Math.hypot(x,y));
  turn=x/scale;lift=-y/scale;
  stick.firstElementChild.style.transform='translate('+turn*29+'px,'+-lift*29+'px)';
}
stick.onpointerdown=e=>{if(playing()){stickId=e.pointerId;stick.setPointerCapture(stickId);steer(e)}};
stick.onpointermove=steer;
stick.onlostpointercapture=e=>{if(e.pointerId===stickId){turn=lift=0;stickId=null;stick.firstElementChild.style.transform=''}};
for(const el of [overlay,$('fire')]){
  el.onpointerdown=e=>{if(playing()&&e.button===0){fireId=e.pointerId;el.setPointerCapture(fireId)}};
  el.onlostpointercapture=e=>{if(e.pointerId===fireId)fireId=null};
  el.oncontextmenu=e=>e.preventDefault();
}
const held=(a,b)=>Number(keys.has(a)||keys.has(b));
function input(){
  return {turn:turn+held('KeyD','ArrowRight')-held('KeyA','ArrowLeft'),
    lift:lift+held('KeyW','ArrowUp')-held('KeyS','ArrowDown'),
    boost:!!held('ShiftLeft','ShiftRight')||Math.hypot(turn,lift)>.97,
    fire:keys.has('Space')||fireId!==null,special:ability||keys.has('KeyE')};
}
function resize(){
  const pixels=innerWidth*innerHeight;
  const ratio=Math.min(devicePixelRatio||1,Math.sqrt((usingGL?(touch?2073600:3840000):frameBudget)/pixels));
  const sharp=Math.min(2,devicePixelRatio||1,Math.sqrt(4700000/pixels));
  for(const [c,r] of [[canvas,ratio],[overlay,sharp]]){
    c.width=Math.max(1,Math.round(innerWidth*r));c.height=Math.max(1,Math.round(innerHeight*r));
  }
  if(game&&render)draw();
}
window.addEventListener('resize',resize);
function draw(){
  try{render(game,follow(game,canvas.width,canvas.height))}
  catch(error){
    if(!usingGL)throw error;
    console.warn('3D context failed, switching to Canvas.',error);software();return;
  }
  paint(game,follow(game,innerWidth,innerHeight));
}
function frame(now){
  if(playing()){
    const delta=(now-last)*.001;
    // Keep touch input responsive on software-only browsers by scaling
    // just the world buffer. Labels and sights keep their native resolution.
    if(!usingGL&&frameBudget>500000&&delta>0&&delta<.45){
      slow=Math.max(0,slow+(delta>.061?1:-1));
      if(slow>=16){
        frameBudget=Math.floor(frameBudget*.62);
        const ratio=Math.sqrt(frameBudget/(innerWidth*innerHeight));
        if(ratio<1){canvas.width=Math.round(innerWidth*ratio);canvas.height=Math.round(innerHeight*ratio)}
        slow=0;
      }
    }
    lag+=Math.max(0,Math.min(.22,delta));last=now;
    while(lag>=1/60&&game.phase==='play'){
      step(game,input(),1/60);lag-=1/60;ability=false;
    }
    sound.update(game,game.events.splice(0));draw();
    if(game.phase!=='play')finish();
  }
  requestAnimationFrame(frame);
}
function software(){
  usingGL=false;
  const replacement=document.createElement('canvas');replacement.id='view';
  canvas.replaceWith(replacement);canvas=replacement;
  render=makeCanvas(canvas,city.map);resize();
}
async function prepare(){
  home();
  city=mapLayer(window.DELHI);
  paint=display(overlay,city.map);
  const gl=canvas.getContext('webgl2',{antialias:true,powerPreference:'high-performance'});
  if(gl){
    try{
      const {makeWorld}=await import('./world.js');
      render=makeWorld(canvas,gl,city);usingGL=true;
      canvas.addEventListener('webglcontextlost',e=>{
        e.preventDefault();
        if(usingGL){if(playing())pause();software()}
      },{once:true});
    }catch(e){console.warn('WebGL unavailable, using Canvas.',e);software()}
  }else software();
  resize();
  $('launch').querySelector('span').textContent='Start mission';$('launch').disabled=false;
  requestAnimationFrame(frame);
}
prepare().catch(e=>{
  console.error(e);$('notice').textContent='City data could not load. Check your connection and reload.';
});
