// Run with node test_game.mjs (Node 18+). No network or npm install.
// Exercise the actual simulation and geometry. The stubs skip pixel rendering,
// image decoding, browser layout and GPU shader compilation.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const read = name => readFileSync(new URL('./game/'+name, import.meta.url), 'utf8');
// The vendored build is an ES module even on Node versions treating .js as CJS.
const moduleText = read('vendor/three.module.min.js') + '\n//# sourceURL=three.module.min.js';
const three = await import('data:text/javascript;base64,'+Buffer.from(moduleText).toString('base64'));
const noop = () => {};
class Renderer {
  shadowMap = {};
  capabilities = {getMaxAnisotropy: () => 4};
  setPixelRatio() {}
  setSize() {}
  render(scene, camera) {
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    assert(camera.projectionMatrix.elements.every(Number.isFinite));
    assert(camera.matrixWorld.elements.every(Number.isFinite));
  }
}
class MockImage {
  complete = true;
  width = 1024;
  naturalWidth = 1024;
  height = 512;
}
class Textures {
  load() { return new three.Texture(new MockImage()); }
}

function context(canvas) {
  const gradient = () => ({addColorStop:noop});
  return new Proxy({
    canvas, createRadialGradient:gradient, createLinearGradient:gradient,
    measureText: t => ({width:t.length*10}),
    createPattern: () => ({setTransform:noop}),
    drawImage: (img,...args) => assert(img && args.every(Number.isFinite),'Invalid image placement'),
    getImageData: (x,y,w,h) => ({data:new Uint8ClampedArray(w*h*4),width:w,height:h}),
  }, {get:(o,k) => o[k] ?? noop});
}

function simulation(webgl) {
  const events = {}, ids = new Map(), storage = new Map();
  function element() {
    return {
      children:[], style:{}, classList:{add:noop,remove:noop,toggle:noop},
      width:400, height:400, focus:noop, setAttribute:noop, open:false,
      setPointerCapture:noop, querySelector:element,
      getContext(kind){return kind==='webgl2' ? (webgl ? {} : null) : context(this);},
      appendChild(child){this.children.push(child);},
      showModal(){this.open=true;}, close(){this.open=false;},
      set innerHTML(value){
        this.html=value; this.children=[];
        for (const [,id] of value.matchAll(/id="([^"]+)"/g)) ids.set(id,element());
      },
    };
  }
  const body = element();
  body.innerHTML = read('template.html');
  const $ = id => {
    assert(ids.has(id),'Missing element #'+id);
    return ids.get(id);
  };
  const sandbox = {
    THREE:{...three,WebGLRenderer:Renderer,TextureLoader:Textures},
    console, performance, atob, location:{hash:''}, requestAnimationFrame:noop,
    innerWidth:1280,innerHeight:720,devicePixelRatio:1,
    Image:MockImage, Path2D:class {}, DOMMatrix:class { scale(){return this;} },
    matchMedia:()=>({matches:false}),
    localStorage:{setItem:(k,v)=>storage.set(k,v), getItem:k=>storage.get(k)??null},
    addEventListener:(name,fn)=>{events[name]=fn;},
    document:{createElement:element,body,getElementById:$,querySelectorAll:()=>[],addEventListener:noop}
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('data.js'),ctx,{filename:'game/data.js'});
  const source = ['inner-circle.js', 'light.js', 'architecture.js', 'rider.js','streets.js','rider2d.js','software.js','game.js'].map(read).join('\n');
  vm.runInContext('"use strict";\n'+source,ctx,{filename:'game-sources.js'});
  const game = vm.runInContext(`({
    scene, state, D, buildings, groves, roads, footprints, bike, gate, get course(){return course}, panel, get daylight(){return daylight},
    architecture,nearestStreet,bridgeGrid,onBridge,insideAny,waterPolys,
    drawFrame, advance, blocked, buildStep, get built(){return built},
    get trial(){return trial}, get checkpoint(){return checkpoint}, get elapsed(){return elapsed}
  })`,ctx);
  for (let i=0; i<1000 && !game.built; ++i) game.buildStep();
  assert(game.built,'City build did not complete');
  assert(game.D.nb > 0 && game.footprints.length > 0 && game.roads.length > 0);
  const key = (code,down=true) => events[down?'keydown':'keyup']({code,preventDefault:noop});
  return {game,$,key,storage};
}

function checkScene(scene) {
  const seen = new Set();
  let meshes=0, vertices=0;
  scene.updateMatrixWorld();
  scene.traverse(obj=>{
    assert(obj.matrixWorld.elements.every(Number.isFinite),'Invalid matrix on '+obj.name);
    if (!obj.isMesh) return;
    meshes++;
    for (const attr of [obj.instanceMatrix,obj.instanceColor]) {
      if (attr) assert(attr.array.every(Number.isFinite),'Invalid instance data');
    }
    const geo = obj.geometry;
    if(seen.has(geo)) return;
    seen.add(geo);
    const count = geo.attributes.position.count;
    vertices += count;
    for (const [name,attr] of Object.entries(geo.attributes)) {
      assert.equal(attr.count,count,'Wrong attribute length for '+name);
      assert(attr.array.every(Number.isFinite),'Invalid '+name+' for geometry '+geo.id);
    }
    if(geo.index) assert(geo.index.array.every(i=>i<count),'Out-of-range vertex index');
    geo.computeBoundingSphere();
    assert(Number.isFinite(geo.boundingSphere.radius));
  });
  assert(meshes>0 && vertices>0);
  console.log('Checked',meshes,'meshes and',vertices,'vertices');
}

function run(webgl) {
  const {game:g,$,key,storage} = simulation(webgl);
  const {state} = g;
  console.log(webgl?'Three.js':'Software',g.D.nb,'buildings and',g.roads.length,'roads');
  $('free').onclick();
  const spawn = state.pos.clone();
  key('Escape'); assert(g.panel.open,'Escape should pause the game');
  $('close').onclick(); assert(!g.panel.open);
  const a=g.architecture;
  assert.equal(a.flags.length,g.D.nb);
  assert.equal(a.roofIds.length,a.flags.filter(f=>f&1).length);
  assert(a.roofIds.every(i=>i<g.D.nb && (a.flags[i]&1)));
  assert(g.nearestStreet(596.5,-2232.5),'Inner Circle is missing');
  let crossing=false;
  for(const group of g.bridgeGrid.values()) {
    for(const s of group){
      const x=s.x+s.dx/2,z=s.z+s.dz/2;
      if(g.insideAny(g.waterPolys,x,z) && !g.blocked(x,z)){
        assert(g.onBridge(x,z)); crossing=true; break;
      }
    }
    if(crossing)break;
  }
  assert(crossing,'No mapped water crossing was usable');
  assert(g.waterPolys.some(({p})=>{
    const x=p.reduce((sum,q)=>sum+q[0],0)/p.length, z=p.reduce((sum,q)=>sum+q[1],0)/p.length;
    return g.insideAny(g.waterPolys,x,z)&&!g.onBridge(x,z)&&g.blocked(x,z);
  }),'Unbridged open water must stop riders');
  console.log(a.roofIds.length,'pitched roofs and',a.bridges.size,'elevated roads');
  if(webgl){
    const mast=g.scene.getObjectByName('Central Park · National flagpole · OSM 3686760511');
    assert(mast,'Missing mapped flagpole');
    const position=mast.getWorldPosition(new three.Vector3());
    assert(Math.hypot(position.x-635.8411,position.z+2048.3711)<.1);
    const bays=g.scene.getObjectByName('Connaught Place · curved colonnades');
    assert(bays && bays.count>0,'Missing colonnades');
    assert(g.scene.getObjectByName('Rooftop water tanks')?.count>0);
    console.log('Verified',bays.count,'colonnade bays and flagpole location');
  }
  key('KeyW');
  for(let i=0;i<90;i++) g.advance(1/90);
  key('KeyW',false);
  assert(state.pos.distanceTo(spawn)>1,'Free ride did not move');
  key('KeyX');
  assert(state.pos.distanceTo(spawn)<.01 && state.v===0,'Reset failed');
  for(const name of ['India Gate','Connaught Place','Central Park','Red Fort','Raisina Hill']){
    key('KeyM');
    assert(g.panel.open);
    const button = $('destinations').children.find(b=>b.textContent===name);
    assert(button,'Missing destination '+name);
    const before = state.pos.clone();
    button.onclick();
    assert(!g.panel.open && !g.blocked(state.pos.x,state.pos.z),name+' spawn is blocked');
    if (name!=='India Gate') assert(state.pos.distanceTo(before)>80,name+' jump failed');
    g.drawFrame(.016);
  }
  if(webgl) {
    assert(g.buildings.length && g.groves.length);
    key('KeyR'); assert.equal(state.mode,'fly'); g.drawFrame(.016);
    key('KeyF'); assert.equal(state.mode,'ride');
    key('KeyC'); key('KeyC'); g.drawFrame(.016); assert(!g.bike.visible);
  }
  $('graphics').onclick();assert(g.panel.open);
  $('sky0').onclick();g.drawFrame(.04);assert.equal(g.daylight,0);
  $('q2').onclick();$('q1').onclick();
  $('sky1').onclick();assert.equal(g.daylight,1);
  $('apply').onclick();assert(!g.panel.open);
  $('trial').onclick();$('courses').children.find(b=>b.id==='sprint').onclick();
  assert(g.trial && g.gate.visible && g.elapsed===0 && g.checkpoint===0);
  assert.equal(g.course.length,7);
  key('KeyW');
  // Run at the fixed physics step. Render one state per gate to limit CI work.
  for (let i=0;i<90*140 && g.trial;i++) {
    const previous=g.checkpoint;
    g.advance(1/90);
    if (g.checkpoint!==previous) {
      assert.equal(g.checkpoint,previous+1);
      g.drawFrame(.016);
    }
  }
  key('KeyW',false);
  assert.equal(g.checkpoint,g.course.length,'Trial stalled at '+state.pos.toArray());
  assert(!g.trial && !g.gate.visible && g.panel.open && state.v===0);
  assert(g.elapsed>0 && g.elapsed<140 && storage.size===1);
  assert(Math.abs(state.metres-1141)<2,'Unexpected course length');
  console.log('All gates cleared with W in',g.elapsed.toFixed(2),'seconds');
  $('close').onclick();
  $('trial').onclick();$('courses').children.find(b=>b.id==='circuit').onclick();
  assert(g.trial && g.course.length===18);
  // Follow the tangent by steering with the same A/D keys used by players.
  key('KeyW');
  for(let i=0;i<90*125 && g.trial;i++){
    const [x,z]=g.course[g.checkpoint];
    const angle=Math.atan2(state.pos.z-z,x-state.pos.x)-state.heading;
    const err=Math.atan2(Math.sin(angle),Math.cos(angle));
    key('KeyA',err>.045);key('KeyD',err<-.045);
    const prev=g.checkpoint;
    g.advance(1/90);
    if(g.checkpoint!==prev)g.drawFrame(.016);
  }
  assert(!g.trial && g.checkpoint===18 && storage.size===2,'Circuit did not finish at '+g.checkpoint);
  assert(state.metres>755&&state.metres<811);
  console.log('Inner Circle passed in',g.elapsed.toFixed(2),'seconds over',state.metres.toFixed(1),'metres');
  if(webgl) checkScene(g.scene);
}

run(true);
run(false);
