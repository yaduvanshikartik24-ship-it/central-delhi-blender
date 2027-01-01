// Ride Delhi • procedural bicycle, articulated rider and course furniture.
// Bake static pieces into one draw per moving part, preserving smooth normals.
function rideParts() {
  const p = [], n = [], c = [], ids = [], v = (a) => new T.Vector3(...a);
  function add(g, color, at = [0,0,0], angle = 0) {
    if (typeof angle === 'number') g.rotateZ(angle);
    else g.applyQuaternion(angle);
    g.translate(...at);
    const col = new T.Color(color), off = p.length/3, attr = g.attributes;
    for (let i=0; i<attr.position.count; ++i) {
      p.push(attr.position.getX(i),attr.position.getY(i),attr.position.getZ(i));
      n.push(attr.normal.getX(i),attr.normal.getY(i),attr.normal.getZ(i));
      c.push(col.r,col.g,col.b);
    }
    for (const id of g.index.array) ids.push(off+id);
    g.dispose();
  }
  function oval(color, at, size, angle) {
    add(new T.SphereGeometry(1,16,10).scale(...size),color,at,angle);
  }
  function box(color, at, size, angle) { add(new T.BoxGeometry(...size),color,at,angle); }
  function rod(color, a, b, r, endR = r) {
    const mid = v(a).lerp(v(b),.5), d = v(b).sub(v(a));
    add(new T.CylinderGeometry(endR,r,d.length(),10),color,mid.toArray(),
      new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize()));
  }
  function curve(color, points, r) {
    add(new T.TubeGeometry(new T.CatmullRomCurve3(points.map(v)),18,r,7,false),color);
  }
  // Elliptic sections along the body's local Y axis. [height, depth, width, forward offset]
  function loft(color, sections, at, angle) {
    const vertices = [], triangles = [], sides = 20;
    for (let i=0; i<sections.length; i++) {
      const [h,rx,rz,dx=0] = sections[i];
      for (let j=0; j<sides; j++) {
        const theta = j*2*Math.PI/sides;
        vertices.push(dx+Math.cos(theta)*rx,h,Math.sin(theta)*rz);
        if (!i) continue;
        const a = (i-1)*sides+j, b = (i-1)*sides+(j+1)%sides;
        triangles.push(a,a+sides,b, b,a+sides,b+sides);
      }
    }
    const g = new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    g.setIndex(triangles);
    g.computeVertexNormals();
    add(g,color,at,angle);
  }
  function mesh(parent, material) {
    const g = new T.BufferGeometry();
    for (const [key,a] of [['position',p],['normal',n],['color',c]]) g.setAttribute(key,new T.Float32BufferAttribute(a,3));
    g.setIndex(ids);
    const obj = new T.Mesh(g,material);
    obj.castShadow = obj.receiveShadow = true;
    parent.add(obj);
    return obj;
  }
  return { add, oval, box, rod, curve, loft, mesh };
}

function buildRider() {
  const bike = new T.Group(), tau = Math.PI*2;
  const dark = '#151e28', ink = '#192932', alloy = '#9db2b6', teal = '#007e78', petrol = '#064249';
  const orange = '#ff7414', gold = '#ffb32b', white = '#fff7df', skin = '#b46943';
  const paint = new T.MeshStandardMaterial({vertexColors:true,roughness:.38,metalness:.22});
  const cloth = new T.MeshStandardMaterial({vertexColors:true,roughness:.8});
  const fork = new T.Group();
  fork.position.set(.506,0,0);
  bike.add(fork);

  // 700c wheels with gumwalls, deep rims, spoke pairs and disc rotors.
  const w = rideParts();
  w.add(new T.TorusGeometry(.326,.018,10,60), dark);
  w.add(new T.TorusGeometry(.301,.017,8,60).scale(1,1,.75), ink);
  w.rod(alloy,[0,0,-.057],[0,0,.057],.019);
  w.add(new T.TorusGeometry(.066,.006,5,30),alloy,[0,0,-.046]);
  for (let s of [-1,1]) {
    w.add(new T.TorusGeometry(.321,.0045,6,60),'#c48b54',[0,0,s*.016]);
    w.add(new T.TorusGeometry(.311,.0028,5,60),alloy,[0,0,s*.014]);
    for (let i=0;i<3;i++) {
      const a = i*tau/3;
      w.add(new T.TorusGeometry(.299,.005,4,8,.31).rotateZ(a),white,[0,0,s*.012]);
      w.add(new T.TorusGeometry(.299,.005,4,4,.08).rotateZ(a+.36),orange,[0,0,s*.012]);
    }
  }
  for (let i=0; i<24; ++i) {
    const a = i*tau/24;
    w.rod('#627378',[0,0,i%2?.036:-.036],[.29*Math.cos(a),.29*Math.sin(a),0],.00165);
    if (i%4===0) w.rod(alloy,[0,0,-.046],[.066*Math.cos(a),.066*Math.sin(a),-.046],.0045);
  }
  const rear = w.mesh(bike,paint), front = rear.clone();
  rear.position.set(-.506,.344,0);
  front.position.y = .344;
  fork.add(front);
  const f = rideParts(), frame = rideParts();
  const bb = [-.105,.287,0], top = [-.237,.785,0], headset = [.375,.843,0], stem = [.34,.96,0];
  frame.rod(teal,bb,top,.027,.02);
  frame.rod(teal,top,headset,.018,.024);
  frame.rod(petrol,bb,[.415,.715,0],.033,.027);
  frame.rod(teal,[.415,.715,0],headset,.032);
  frame.rod(white,[.11,.464,0],[.31,.628,0],.031);
  frame.rod(orange,[.32,.637,0],[.35,.662,0],.03);
  frame.rod(ink,top,[-.28,.949,0],.016);
  frame.rod(dark,headset,stem,.017);
  frame.rod(ink,stem,[.451,.954,0],.019);
  frame.rod(ink,[.451,.954,-.20],[.451,.954,.20],.015);
  frame.oval(dark,[-.271,.951,0],[.143,.024,.068]);
  frame.oval(ink,[-.322,.925,0],[.065,.03,.048]);
  frame.oval('#ff2820',[-.38,.926,0],[.018,.019,.042]);
  for (const side of [-1,1]) {
    const z = side*.055;
    frame.rod(teal,[-.506,.344,z],[-.105,.287,z*.72],.012,.018);
    frame.rod(teal,[-.506,.344,z],[-.228,.756,z*.4],.011);
    f.curve(teal,[[0,.344,z],[-.043,.47,z],[-.09,.68,z*.79],[-.093,.714,0]],.018);
    f.rod(orange,[-.043,.47,z],[-.055,.52,z],.019);
    const grip = side*.203;
    frame.curve(dark,[[.45,.954,grip],[.55,.94,grip],[.574,.865,grip],[.514,.813,grip],[.427,.8,grip]],.017);
    frame.rod(ink,[.541,.932,grip],[.581,1.001,grip],.019);
    frame.rod(alloy,[.571,.955,grip],[.603,.862,grip],.006);
    frame.curve(ink,[[.535,.92,grip],[.569,.811,grip*.63],[.479,.779,grip*.28],[.395,.781,.01]],.003);
  }
  // Bottle, chain, freewheel and crank.
  frame.rod(white,[-.068,.383,0],[.053,.486,0],.037);
  frame.rod(orange,[.053,.486,0],[.078,.507,0],.036,.025);
  frame.rod(ink,[.078,.507,0],[.095,.521,0],.018);
  frame.rod(alloy,[-.506,.344,.045],[-.506,.344,.069],.053,.031);
  frame.rod(alloy,[-.506,.395,.065],[-.105,.383,.065],.004);
  frame.rod(alloy,[-.506,.293,.065],[-.105,.191,.065],.004);
  frame.mesh(bike,paint);
  f.mesh(fork,paint);
  const drive = rideParts();
  drive.add(new T.TorusGeometry(.091,.007,6,36),ink,[0,0,.065]);
  for (let i=0;i<5;i++) drive.rod(ink,[0,0,.065],[.09*Math.cos(i*tau/5),.09*Math.sin(i*tau/5),.065],.009);
  for (const side of [-1,1]) drive.rod(ink,[0,0,side*.078],[side*.171,0,side*.078],.015,.012);
  const crank = drive.mesh(bike,paint);
  crank.position.set(...bb);

  // Back panel and sleeves are tailored to the rider's bent posture.
  const body = rideParts(), hip = [-.24,1.018,0], tilt = -.733;
  body.oval(ink,[-.257,1.045,0],[.134,.11,.155],-.2);
  body.loft(orange,[[.068,.112,.138],[.122,.127,.155,-.008],[.222,.11,.135,-.02],
    [.325,.11,.157,-.02],[.433,.131,.178,-.014],[.505,.119,.186,-.008],[.55,.1,.16],
    [.578,.069,.091],[.591,.001,.001]],hip,tilt);
  body.loft(petrol,[[.091,.13,.159,-.008],[.125,.13,.159,-.009],[.15,.125,.155,-.012]],hip,tilt);
  body.loft(white,[[.15,.125,.155,-.012],[.166,.122,.152,-.014]],hip,tilt);
  body.loft(gold,[[.167,.122,.152,-.014],[.188,.119,.148,-.017]],hip,tilt);
  body.rod(skin,[.116,1.405,0],[.274,1.543,0],.071,.061);
  body.rod(petrol,[.143,1.435,0],[.169,1.456,0],.081,.078);
  body.oval(skin,[.302,1.557,0],[.102,.13,.088],-.22);
  body.oval(skin,[.339,1.488,0],[.061,.06,.065],-.31);
  body.oval('#813e2b',[.397,1.486,0],[.004,.003,.023]);
  body.oval('#9d5032',[.397,1.532,0],[.023,.027,.016]);
  body.oval('#272224',[.252,1.563,0],[.091,.094,.09]);
  body.oval('#123842',[.366,1.565,0],[.057,.036,.104],-.13);
  body.oval(white,[.287,1.647,0],[.162,.091,.118],-.10);
  body.oval(ink,[.283,1.608,0],[.16,.045,.117],-.10);
  body.oval(orange,[.259,1.686,0],[.139,.056,.028],.12);
  for (const s of [-1,1]) {
    body.oval(skin,[.28,1.539,s*.089],[.02,.032,.012]);
    body.curve(ink,[[.374,1.592,s*.082],[.323,1.509,s*.073],[.329,1.432,s*.036]],.005);
    body.rod(ink,[.222,1.602,s*.09],[.323,1.509,s*.073],.006);
    body.oval(petrol,[.257,1.69,s*.052],[.12,.043,.019],.105);
    body.oval(teal,[.267,1.661,s*.093],[.102,.03,.012],.11);
    const z = s*.169, shoulder = [.118,1.397,z], cuff = [.205,1.211,s*.205];
    const elbow = [.261,1.122,s*.218], hand = [.544,.975,s*.203];
    body.oval(orange,shoulder,[.088,.086,.076]);
    body.rod(orange,shoulder,cuff,.079,.059);
    body.rod(white,[.18,1.265,s*.195],[.188,1.247,s*.198],.068,.065);
    body.rod(petrol,[.188,1.247,s*.198],cuff,.065,.062);
    body.rod(skin,cuff,elbow,.055,.042);
    body.oval(skin,elbow,[.044,.045,.044]);
    body.rod(skin,elbow,[.325,1.089,s*.215],.043,.052);
    body.rod(skin,[.325,1.089,s*.215],hand,.052,.029);
    body.rod(ink,[.491,1.003,s*.206],hand,.037,.04);
    body.oval(petrol,hand,[.057,.041,.038],-.39);
    body.oval(skin,[.572,.95,s*.204],[.027,.032,.029]);
  }
  const jersey = body.mesh(bike,cloth);
  const label = document.createElement('canvas');
  label.width = 256; label.height = 160;
  const g = label.getContext('2d');
  g.fillStyle = white; g.fillRect(0,0,256,160);
  g.fillStyle = petrol; g.fillRect(0,0,256,38);
  g.textAlign = 'center'; g.fillStyle = white; g.font = 'bold 27px sans-serif'; g.fillText('RIDE DELHI',128,29);
  g.fillStyle = petrol; g.font = 'italic 900 122px sans-serif'; g.fillText('01',128,144);
  const bibMap = new T.CanvasTexture(label);
  bibMap.colorSpace = T.SRGBColorSpace;
  // Wrap the race number around the curved jersey.
  const badge = new T.PlaneGeometry(.194,.123,12,5);
  const v = badge.attributes.position;
  for (let i=0; i<v.count; ++i) {
    const y = v.getY(i)+.37, z = v.getX(i);
    const u = Math.max(0,(y-.325)/.108);
    const radius = .157+.021*u;
    v.setXYZ(i,-.024+.006*u-(.11+.021*u)*Math.sqrt(1-(z/radius)**2),y,z);
  }
  badge.computeVertexNormals();
  const bib = new T.Mesh(badge,new T.MeshStandardMaterial({map:bibMap}));
  bib.position.set(...hip);
  bib.rotation.z = tilt;
  jersey.add(bib);

  // Two rigid segments per leg, with a forward-bending analytical knee.
  const legs = [-1,1].map(side => {
    const thigh = rideParts(), shin = rideParts(), foot = rideParts();
    thigh.loft(ink,[[-.318,.061,.059],[-.258,.075,.068],[-.154,.091,.081,.007],[-.065,.10,.087],
      [.006,.096,.077],[.07,.057,.052],[.083,.001,.001]]);
    thigh.loft(teal,[[-.313,.064,.061],[-.28,.072,.068]]);
    thigh.loft(white,[[-.28,.072,.068],[-.267,.074,.069]]);
    thigh.loft(skin,[[-.434,.052,.048],[-.39,.056,.052],[-.304,.06,.056]]);
    shin.oval(skin,[0,0,0],[.057,.055,.052]);
    shin.loft(skin,[[-.409,.034,.034],[-.299,.037,.036],[-.196,.052,.048,-.011],
      [-.114,.063,.056,-.013],[-.063,.059,.05,-.009],[0,.05,.046]]);
    shin.loft(white,[[-.425,.038,.036],[-.334,.038,.04],[-.262,.047,.041,-.006],[-.2,.055,.051,-.011]]);
    shin.loft(orange,[[-.241,.051,.046,-.007],[-.222,.054,.049,-.009]]);
    shin.loft(petrol,[[-.222,.054,.049,-.009],[-.2,.057,.053,-.011]]);
    foot.box(ink,[0,0,-side*.012],[.073,.02,.109]);
    foot.oval(ink,[-.033,.022,0],[.14,.02,.053]);
    foot.oval(white,[-.033,.045,0],[.137,.035,.052]);
    foot.oval(white,[-.093,.068,0],[.076,.051,.049]);
    foot.oval(orange,[-.145,.057,0],[.033,.036,.049]);
    foot.rod(teal,[-.067,.083,-.037],[-.067,.083,.037],.008);
    foot.rod(teal,[-.035,.075,-.041],[-.035,.075,.041],.008);
    return {side,thigh:thigh.mesh(bike,cloth),shin:shin.mesh(bike,cloth),foot:foot.mesh(bike,cloth)};
  });
  // A contact patch under each wheel remains grounded even when shadows are disabled.
  const patch = document.createElement('canvas'); patch.width=128; patch.height=64;
  const ctx = patch.getContext('2d'); ctx.scale(64,32);
  const fade = ctx.createRadialGradient(1,1,0,1,1,1);
  fade.addColorStop(0,'#000c'); fade.addColorStop(.42,'#0005'); fade.addColorStop(1,'#0000');
  ctx.fillStyle = fade; ctx.fillRect(0,0,2,2);
  const shade = new T.Mesh(new T.PlaneGeometry(1,1),
    new T.MeshBasicMaterial({map:new T.CanvasTexture(patch), transparent:true, depthWrite:false}));
  shade.rotation.x = -Math.PI/2;
  shade.position.y=.006; shade.scale.set(2.15,.72,1); shade.material.opacity=.55;
  const contact = new T.Group();
  bike.add(contact);
  contact.add(shade);
  for (const x of [-.506,.506]) {
    const pad = shade.clone();
    pad.position.x=x; pad.position.y=.008; pad.scale.set(.51,.235,1);
    pad.material = shade.material.clone(); pad.material.opacity=1;
    contact.add(pad);
  }
  let phase = -.7, wheelAngle = 0, time = 0;
  bike.userData.ride = (dt, speed, steer = 0) => {
    time += dt;
    contact.rotation.x = -bike.rotation.x;
    wheelAngle = (wheelAngle-speed*dt/.344)%tau;
    phase = (phase-Math.sign(speed)*Math.min(11,Math.abs(speed)*1.08)*dt)%tau;
    front.rotation.z = rear.rotation.z = wheelAngle;
    crank.rotation.z = phase;
    fork.rotation.y += (steer*.23/(1+Math.abs(speed)*.2)-fork.rotation.y)*(1-Math.exp(-12*dt));
    const effort = Math.min(1,Math.abs(speed)/6);
    jersey.position.set(0,.003*Math.sin(time*2.1)+.005*effort*Math.cos(phase*2),.009*effort*Math.sin(phase));
    for (const {side,thigh,shin,foot} of legs) {
      const hx=hip[0], hy=hip[1], z=side*.123;
      const px=bb[0]+side*.171*Math.cos(phase), py=bb[1]+side*.171*Math.sin(phase);
      const pitch = -.13-.125*side*Math.cos(phase);
      foot.position.set(px,py,z);
      foot.rotation.z = pitch;
      const dx=px-.088*Math.cos(pitch)-.103*Math.sin(pitch)-hx;
      const dy=py-.088*Math.sin(pitch)+.103*Math.cos(pitch)-hy;
      const d=Math.hypot(dx,dy), a=.426, b=.408;
      const l=(a*a-b*b+d*d)/(2*d), h=Math.sqrt(Math.max(0,a*a-l*l));
      const kx=(dx*l-dy*h)/d, ky=(dy*l+dx*h)/d;
      thigh.position.set(hx,hy,z);
      thigh.rotation.z=Math.atan2(kx,-ky);
      shin.position.set(hx+kx,hy+ky,z);
      shin.rotation.z=Math.atan2(dx-kx,ky-dy);
    }
  };
  bike.userData.ride(0,0);
  return bike;
}

// Arch is centred over the timing line and legible from either direction.
// Both panels are generated once, so the final sprint only swaps textures.
function buildGate() {
  const gate = new T.Group(), arch = rideParts();
  const orange = '#ff7016', teal = '#003d43', white = '#fff7dd';
  const flat = new T.MeshBasicMaterial({vertexColors:true,toneMapped:false});
  const board = (finish) => {
    const canvas = document.createElement('canvas');
    canvas.width = 2048; canvas.height = 192;
    const g = canvas.getContext('2d');
    g.fillStyle = finish ? teal : orange;
    g.fillRect(0,0,2048,192);
    g.fillStyle = white;
    g.font = 'italic 900 136px sans-serif';
    g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillText(finish ? 'FINISH' : 'CHECKPOINT',1024,106,1150);
    for (const side of [1,-1]) {
      g.save();
      g.translate(1024,0); g.scale(side,1);
      if (finish) {
        for (let i=0;i<10;i++) for (let j=0;j<4;j++) {
          g.fillStyle = (i+j)%2===0 ? white : orange;
          g.fillRect(544+i*48,j*48,48,48);
        }
      } else {
        for (let i=0;i<4;i++) {
          g.fillStyle = i===0 ? white : teal;
          g.beginPath();
          g.moveTo(604,96); g.lineTo(672,0); g.lineTo(737,0);
          g.lineTo(669,96); g.lineTo(737,192); g.lineTo(672,192); g.fill();
          g.translate(106,0);
        }
      }
      g.restore();
    }
    const t = new T.CanvasTexture(canvas);
    t.colorSpace = T.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const regular = board(false), last = board(true);
  const sign = new T.MeshBasicMaterial({map:regular,toneMapped:false,polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-2});
  const pulse = new T.MeshBasicMaterial({vertexColors:true,toneMapped:false});
  const arrows = rideParts();
  for (const s of [-1,1]) {
    const x = s*4.85;
    arch.box(teal,[x,2.2,0],[.59,4.4,.55]);
    arch.box(teal,[x,.145,0],[.7,.29,.90]);
    arch.box(orange,[x,2.42,0],[.47,4.2,.59]);
    arch.box(white,[x,3.87,0],[.49,.095,.61]);
    arch.box(white,[x,3.68,0],[.49,.047,.61]);
    arch.box(orange,[s*4.38,4.06,0],[.28,1.22,.4],s*Math.PI/4);
    for (const face of [-1,1]) {
      for (let i=0;i<4;i++) {
        const y = .86+i*.72;
        arrows.box(white,[x-s*.035,y-.13,.305*face],[.116,.38,.018],.78*s);
        arrows.box(white,[x-s*.035,y+.13,.305*face],[.116,.38,.018],-.78*s);
      }
    }
    const panel = new T.Mesh(new T.PlaneGeometry(10.24,.96),sign);
    panel.position.set(0,4.76,s*.311);
    if (s===-1) panel.rotation.y=Math.PI;
    gate.add(panel);
    arch.box(orange,[0,.065,.38*s],[9.19,.012,.07]);
  }
  arch.box(teal,[0,4.76,0],[10.31,1.06,.61]);
  for (let i=0;i<30;i++) {
    for (let j=0;j<2;j++) arch.box((i+j)%2 ? teal : white,[(i-14.5)*.306,.066,(j-.5)*.3],[.306,.01,.30]);
  }
  arch.mesh(gate,flat);
  const indicators = arrows.mesh(gate,pulse);
  indicators.castShadow=false;
  let t = 0;
  gate.userData.animate = (dt, isFinish) => {
    t += dt;
    sign.map = isFinish ? last : regular;
    indicators.position.y = .068*Math.sin(t*4);
    pulse.color.setScalar(.8+.2*Math.sin(t*4));
  };
  return gate;
}
