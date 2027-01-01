// Procedural night ambience and positional effects. All voices use local Web Audio.
// The context is created on first interaction and suspended devices can keep playing.
export function soundscape() {
  let ctx, output, bus, air, noise, muted=false, activated=false, unavailable=false;
  let previous, lastTime=0, stride=0, foot=1, nextHowl=0, nextDrop=0, nextGrowl=0;
  const voices=new Set(), last=new Map();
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
    last.clear();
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
    if(source.buffer)source.start(at,Math.random()*(noise.duration-2.15));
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
      rain:bed('bandpass',3850,.72),
      wind:bed('bandpass',330,.84,0),
      distant:bed('lowpass',95,.9)
    };
    nextHowl=ctx.currentTime+4;
    nextGrowl=ctx.currentTime+.65;
    nextDrop=ctx.currentTime+.2;
    output.gain.cancelScheduledValues(ctx.currentTime);
    smooth(output.gain,.66,.024);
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
  // Irregular glottal oscillation through a changing throat resonance.
  // Sweep the noise component separately so the breath outlasts the voice.
  function snarl(pan,level,deep=false,distant=false){
    if(voices.size>39)return;
    const at=ctx.currentTime, length=distant?1.95:deep?1.16:.58+Math.random()*.23;
    const pitch=(deep?47:distant?145:76)*(.9+Math.random()*.2);
    const source=ctx.createOscillator(), vowel=ctx.createBiquadFilter(), gain=ctx.createGain();
    source.type=distant?'triangle':'sawtooth';
    vowel.type='bandpass';
    vowel.Q.value=distant?1.7:3.3;
    source.connect(vowel);
    const attack=distant?.43:.11;
    gain.gain.setValueAtTime(0,at);
    gain.gain.linearRampToValueAtTime(level,at+attack);
    gain.gain.linearRampToValueAtTime(level*.55,at+length*.62);
    gain.gain.exponentialRampToValueAtTime(.0001,at+length);
    for(let i=0;i<=36;i++){
      const t=i/36, rise=Math.sin(Math.PI*t**.67);
      const rough=(Math.random()-.5)*(distant?.035:.26);
      source.frequency.linearRampToValueAtTime(pitch*(.75+rise*(distant?.94:.58)+rough),at+length*t);
      vowel.frequency.linearRampToValueAtTime((deep?230:390)*(1+.86*rise-.33*t),at+length*t);
    }
    play(source,vowel,gain,pan,at,at+length+.01);
    pulse('bandpass',deep?640:1270,175,level*1.7,length,pan,.035,attack);
    pulse('lowpass',750,130,level*.82,length*.77,pan*.68,length*.24,.09);
  }
  function gun(heavy){
    const pitch=.92+Math.random()*.17, side=.09+Math.random()*.1;
    pulse('bandpass',pitch*(heavy?3100:4900),530,heavy?.69:.5,heavy?.26:.13,side,0,.001);
    pulse('sine',pitch*(heavy?138:235),heavy?32:57,heavy?.37:.21,heavy?.34:.13,side);
    pulse('lowpass',heavy?3800:1820,155,heavy?.64:.32,heavy?.52:.23,side,.008);
    // Late, softer reflections from the two sides of the avenue.
    pulse('bandpass',1560,265,heavy?.28:.13,heavy?.66:.34,-.67,.067,.018);
    pulse('lowpass',1170,145,heavy?.29:.13,heavy?.78:.34,.62,.132,.032);
    if(heavy){
      pulse('bandpass',2300,480,.24,.2,.32,.32,.019);
      pulse('bandpass',6200,1200,.31,.105,.36,.46);
    }
  }
  function clack(pan,delay=0){
    pulse('bandpass',5200,1560,.22,.086,pan,delay);
    pulse('triangle',1170,380,.07,.075,pan,delay+.014);
    pulse('lowpass',1700,450,.22,.093,pan,delay+.056);
  }

  function update(s,events=[]) {
    if(!activated||muted||unavailable||!ctx||ctx.state!=='running')return;
    if(previous && previous!==s)pause();
    if(!air)startBeds();
    const dt=previous?clamp(s.time-lastTime,0,.15):0;
    lastTime=s.time;previous=s;
    const p=s.player, now=ctx.currentTime;
    const panOf=v=>clamp((v.x-p.x)*1.75/Math.max(1,Math.hypot(v.x-p.x,v.z-p.z)),-1,1);
    const danger=clamp(1-p.hp/(p.maxHp*.48));
    let nearest=null,distance=40;
    for(const z of s.zombies){
      if(z.dead)continue;
      const d=Math.hypot(z.x-p.x,z.z-p.z);
      if(d<distance){distance=d;nearest=z;}
    }
    const proximity=clamp(1-distance/23);
    air.rain(.031+.005*Math.sin(now*.94),3540+Math.sin(now)*280);
    air.wind(.057+.018*Math.sin(now*1.3),360+106*Math.sin(now*.86),.37*Math.sin(now*.74));
    air.distant(.3+proximity*.2+danger*.11,100+35*Math.sin(now*.8));
    if(now>=nextDrop){
      const side=Math.random()*1.8-.9;
      pulse('bandpass',3800+2600*Math.random(),900,.035,.067,side);
      nextDrop=now+.08+.52*Math.random();
    }
    if(now>=nextHowl){
      snarl(Math.random()*1.62-.81,.063,false,true);
      nextHowl=now+7+6*Math.random();
    }
    if(nearest && now>=nextGrowl){
      snarl(panOf(nearest),.065+.29*proximity,nearest.kind==='brute'||nearest.kind==='boss');
      nextGrowl=now+.83+(1-proximity)*1.45+Math.random()*.82;
    }
    if(danger>0 && p.hp>0 && due('beat',.92-.44*danger)){
      pulse('sine',113,42,.29*danger,.21);
      pulse('sine',94,40,.22*danger,.23,0,.16);
    }
    if(p.hp>0&&p.speed>.42){
      stride+=p.speed*dt;
      if(stride>1.25){
        stride%=1.25;foot*=-1;
        pulse('lowpass',565,88,.4,.21,foot*.22);
        pulse('bandpass',2850,780,.088,.18,foot*.26,.016);
        pulse('bandpass',3960,920,.058,.13,foot*.43,.078);
      }
    }else stride=0;

    // A single frame may contain several simulation ticks or a multi-hit blast.
    // Keep the clearest hit cue while bounding simultaneous voices.
    const queued=new Map();
    for(const event of events){
      if(!queued.get(event.kind)?.critical)queued.set(event.kind,event);
    }
    const shot=queued.get('gun'),hit=queued.get('hit'),down=queued.get('down');
    if(shot&&due('gun',.065))gun(shot.weapon==='shotgun');
    if(hit&&due('impact',.074)){
      const side=panOf(hit);
      pulse('bandpass',2250,230,.24,.16,side,.035);
      if(hit.critical){
        pulse('triangle',2400,1280,.085,.075,side,.038);
        pulse('bandpass',7160,3000,.23,.12,-side,.048);
      }
    }
    if(down&&due('down',.14)){
      const side=panOf(down);
      pulse('lowpass',1700,130,.43,.26,side,.064);
      pulse('sine',168,38,.22,.25,side,.091);
      pulse('bandpass',1800,350,.18,.28,side,.2);
    }
    if(queued.has('hurt')&&due('hurt',.2)){
      const side=panOf(queued.get('hurt'));
      pulse('bandpass',370,2700,.39,.16,side,0,.065);
      pulse('lowpass',3200,260,.65,.31,side,.058);
      pulse('sine',143,38,.32,.25,0,.072);
    }
    if(queued.has('special')&&due('special',.45)){
      pulse('bandpass',290,5100,.42,.48,-.26,0,.165);
      pulse('sine',90,920,.112,.28,0,0,.15);
      pulse('lowpass',3900,65,.73,.66,.22,.18);
      pulse('sine',190,30,.31,.59,0,.19);
      for(let i=0;i<5;i++)pulse('bandpass',7500,630,.28,.084,i%2?.72:-.72,.088+i*.065);
    }
    if(queued.has('reload')){
      clack(.29);
      pulse('bandpass',875,3900,.155,.33,.37,.28,.086);
    }
    if(queued.has('ready')||queued.has('change')){
      pulse('bandpass',320,2500,.24,.21,.22,0,.076);
      clack(-.18,.085);
    }
    if(queued.has('pickup')){
      const item=queued.get('pickup').item;
      if(item==='ammo')clack(.12);
      else if(item==='health')pulse('bandpass',3220,340,.17,.54,-.18,0,.075);
      else pulse('bandpass',270,5600,.25,.46,.18,0,.13);
      pulse('sine',600,1430,.072,.16,0,.02);
    }
    if(queued.has('wave')||queued.has('boss')){
      const boss=queued.has('boss');
      snarl(boss?0:-.51,boss?.53:.15,true);
      pulse('lowpass',490,53,boss?.94:.42,1.68,.26,0,.15);
      pulse('sine',96,28,boss?.35:.16,1.18,0,.067);
    }
    if(queued.has('loss')){
      pulse('sine',95,26,.39,1.54);
      pulse('lowpass',1500,84,.74,1.57,0,0,.044);
    }
    if(queued.has('win')||queued.has('upgrade')){
      pulse('bandpass',250,3300,.28,.63,-.42,0,.25);
      pulse('lowpass',3800,180,.39,1.28,.42,.21,.07);
    }
  }
  return {wake,mute,update,pause};
}
