// Delhi Shield • reactive Web Audio effects. No samples or remote requests.
// Create the context only inside a user gesture. The simulation can continue
// without audio on unsupported browsers or while the OS suspends the context.
export function soundscape() {
  let ctx, output, bus, air, noise, muted=false, activated=false, unavailable=false;
  let previous, lastTime=0, stride=0, foot=1;
  const voices=new Set(), last=new Map(), firing=new Map();
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const smooth=(param,value,t=.05)=>param.setTargetAtTime(value,ctx.currentTime,t);

  function wake() {
    activated=true;
    if(muted||unavailable)return;
    try {
      if(!ctx){
        const Audio=globalThis.AudioContext || globalThis.webkitAudioContext;
        if(!Audio){unavailable=true;return;}
        ctx=new Audio();
        output=ctx.createGain();
        output.gain.value=0;
        const compressor=ctx.createDynamicsCompressor();
        compressor.threshold.value=-16;
        compressor.knee.value=10;
        compressor.ratio.value=7;
        compressor.attack.value=.003;
        compressor.release.value=.18;
        compressor.connect(output);
        output.connect(ctx.destination);
        bus=compressor;

        // Filter independent noise channels instead of looping an engine note.
        // Each source reads a different stretch of the same stereo buffer.
        noise=ctx.createBuffer(2,Math.round(ctx.sampleRate*3.71),ctx.sampleRate);
        for(let ch=0;ch<2;ch++){
          const data=noise.getChannelData(ch);
          for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;
        }
      }
      if(ctx.state!=='running')ctx.resume()?.catch(()=>{});
    }catch{
      unavailable=true;
      ctx?.close?.()?.catch(()=>{});
    }
  }

  function pause() {
    if(!ctx||unavailable)return;
    const now=ctx.currentTime;
    output.gain.cancelScheduledValues(now);
    output.gain.setTargetAtTime(0,now,.008);
    // Stop the loops too, leaving the menu quiet and idle on mobile.
    for(const source of voices){
      try{source.stop(now+.045);}catch{/* already ended */}
    }
    voices.clear();
    air=null;previous=null;stride=0;
    firing.clear();last.clear();
  }
  function mute(value) {
    muted=!!value;
    if(muted)pause();
    else if(activated)wake();
  }
  function play(source,node,gain,pan,at,until){
    let end=gain;
    if(pan!==null&&ctx.createStereoPanner){
      end=ctx.createStereoPanner();end.pan.value=clamp(pan,-1,1);
      gain.connect(end);
    }
    node.connect(gain);
    end.connect(bus);
    voices.add(source);
    source.onended=()=>{
      voices.delete(source);
      source.disconnect();
      if(node!==source)node.disconnect();
      gain.disconnect();
      if(end!==gain)end.disconnect();
    };
    if(source.buffer)source.start(at,Math.random()*(noise.duration-1.6));
    else source.start(at);
    if(until)source.stop(until);
    return end.pan;
  }
  function filtered(type,hz,q){
    const source=ctx.createBufferSource(), filter=ctx.createBiquadFilter();
    source.buffer=noise;
    filter.type=type;
    filter.frequency.value=hz;
    filter.Q.value=q;
    source.connect(filter);
    return [source,filter];
  }
  function bed(type,hz,q,pan=null){
    const [source,filter]=filtered(type,hz,q);
    source.loop=true;
    const gain=ctx.createGain();
    gain.gain.value=0;
    const balance=play(source,filter,gain,pan,ctx.currentTime);
    return (level,freq,stereo=0)=>{
      smooth(gain.gain,level,.075);
      smooth(filter.frequency,freq,.085);
      if(balance)smooth(balance,stereo);
    };
  }
  function startBeds(){
    air={
      rumble:bed('lowpass',200,.65),
      turbine:bed('bandpass',960,8),
      rush:bed('bandpass',1100,.85,0),
      pass:bed('bandpass',400,1.1,0),
      doppler:bed('bandpass',1100,11,0)
    };
    output.gain.cancelScheduledValues(ctx.currentTime);
    smooth(output.gain,.64,.024);
  }
  // Short transients use exponential envelopes and an explicit end time.
  // A single large frame must never schedule an unbounded bank of voices.
  function pulse(type,from,to,level,duration,pan=0,delay=0,attack=.004) {
    if(voices.size>=44||level<=0)return;
    const at=ctx.currentTime+delay, end=at+duration;
    const gain=ctx.createGain();
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(level,at+attack);
    gain.gain.exponentialRampToValueAtTime(.0001,end);
    let source,node;
    if(type==='sine'||type==='triangle'){
      source=node=ctx.createOscillator();
      source.type=type;
    }else{
      [source,node]=filtered(type,from,type==='lowpass'?.9:1.25);
    }
    node.frequency.setValueAtTime(from,at);
    node.frequency.exponentialRampToValueAtTime(to,end);
    play(source,node,gain,pan,at,end+.008);
  }
  function due(name,seconds){
    const now=ctx.currentTime;
    if(now-(last.get(name)??-Infinity)<seconds)return false;
    last.set(name,now);
    return true;
  }
  function blast(gain,pan){
    pulse('lowpass',3900,135,.92*gain,.56,pan);
    pulse('sine',128,28,.36*gain,.43,pan,.012);
    pulse('lowpass',650,60,1.38*gain,1.34,pan*.7,.048,.055);
    pulse('bandpass',1550,140,.38*gain,.53,-pan,.145,.018);
  }
  function update(s,events=[]) {
    if(!activated||muted||unavailable||!ctx||ctx.state!=='running')return;
    if(previous && previous!==s)pause();
    if(!air)startBeds();
    const dt=previous?clamp(s.time-lastTime,0,.15):0;
    lastTime=s.time;previous=s;
    const flying=s.mode==='air', listener=flying?s.jet:s.soldier;
    const power=flying&&listener.hp>0?clamp(listener.speed/155):0;
    const speed=flying?0:listener.speed;
    const rightX=Math.cos(listener.a),rightZ=Math.sin(listener.a);
    const panOf=v=>{
      const x=v.x-listener.x,z=v.z-listener.z;
      return clamp((rightX*x+rightZ*z)/Math.max(1,Math.hypot(x,z)),-1,1);
    };
    air.rumble(.075+power*.72,100+power*228);
    air.turbine(.095*power,480+power*1020);
    air.rush(.025+.12*power*power+.004*speed,440+power*1300,-listener.bank*.55);

    // The nearest passing aircraft sweeps across the stereo field. Its
    // filtered exhaust rises on approach and drops as it moves away.
    let nearest=null, distance=720;
    for(const u of s.units){
      if(u===listener||u.hp<=0)continue;
      const d=Math.hypot(u.x-listener.x,u.y-listener.y,u.z-listener.z);
      if(u.kind==='jet'&&(!flying||u.team==='pk')&&d<distance){
        nearest=u;distance=d;
      }
      if(u.fire>0 && (firing.get(u.id)||0)<=0 && d<(flying?600:90) && due('remote',.13)){
        const gain=flying?.1:.16;
        pulse('bandpass',1900,260,gain/(1+d/(flying?225:40)),.22,panOf(u));
      }
      firing.set(u.id,u.fire);
    }
    let shift=1,pan=0;
    if(nearest){
      const vx=Math.sin(nearest.a)*nearest.speed-Math.sin(listener.a)*listener.speed;
      const vz=-Math.cos(nearest.a)*nearest.speed+Math.cos(listener.a)*listener.speed;
      const closing=((listener.x-nearest.x)*vx+(listener.z-nearest.z)*vz)/Math.max(1,distance);
      shift=clamp(1+closing/380,.57,1.55);
      pan=panOf(nearest);
    }
    const proximity=(1-distance/720)**2;
    air.pass(.98*proximity,390*shift,pan);
    air.doppler(.15*proximity,1320*shift,pan);

    if(!flying&&listener.hp>0&&speed>.45){
      stride+=speed*dt;
      if(stride>.94){
        stride%=.94;foot*=-1;
        pulse('lowpass',570,83,.35,.19,foot*.21);
        pulse('bandpass',2400,710,.067,.14,foot*.26,.018);
      }
    }else stride=0;

    // Collapse repeated simulation ticks into a single perceptible effect.
    const queued=new Set(events);
    if(queued.has('gun')&&due('gun',.066)){
      const shift=.92+Math.random()*.16, side=Math.random()*.27-.135;
      pulse('bandpass',flying?3000:4700,520,.45,.145,side);
      pulse('triangle',shift*(flying?670:1050),105,.124,.095,side);
      pulse('sine',flying?162:235,51,.18,.128,side);
      pulse('lowpass',1750,200,.18,.24,-side,.045);
    }
    if(queued.has('hit')&&!queued.has('down')&&due('hit',.105)){
      pulse('bandpass',5900,1050,.24,.105);
      pulse('sine',1840,720,.055,.072);
    }
    if(queued.has('down')&&due('down',.14)){
      const flash=s.fx.find(e=>e.kind==='blast'&&e.age<.25);
      blast(flash?.size>10?.94:.68,flash?panOf(flash):0);
    }
    if(queued.has('hurt')&&due('hurt',.21)){
      pulse('triangle',430,56,.185,.29);
      pulse('bandpass',2700,180,.42,.32);
      pulse('sine',120,44,.23,.24);
    }
    if(queued.has('special')&&due('special',.45)){
      pulse('bandpass',290,5100,.42,.48,-.26,0,.165);
      pulse('sine',90,920,.112,.28,0,0,.15);
      pulse('lowpass',3900,65,.73,.66,.22,.18);
      pulse('sine',190,30,.31,.59,0,.19);
    }
    if(queued.has('swap')&&due('swap',.095)){
      const side=flying?1:-1;
      pulse('bandpass',2600,270,.29,.32,-side*.66);
      pulse('bandpass',260,1900,.25,.26,side*.63,.04,.07);
    }
    if(queued.has('wave')||queued.has('respawn')){
      pulse('bandpass',390,2900,.19,.43,.32,0,.12);
      pulse('lowpass',1450,315,.31,.37,-.21,.13);
    }
    if(queued.has('loss'))blast(1,0);
    if(queued.has('win')){
      pulse('bandpass',250,3300,.28,.63,-.42,0,.25);
      pulse('lowpass',3800,180,.39,1.28,.42,.21,.07);
    }
  }
  return {wake,mute,update,pause};
}
