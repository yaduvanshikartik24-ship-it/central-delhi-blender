// Original arcade miniatures. One cached vertex-colour mesh per rigid part.
// Aircraft and figures face -Z. Distances are in metres, and Y points up.
export function createModels(T) {
  const tau = Math.PI * 2, sides = [-1, 1];
  const vec = p => new T.Vector3(...p);
  const clamp = x => Math.max(0, Math.min(1, x));
  const paint = new T.MeshStandardMaterial({vertexColors:true, roughness:.48, metalness:.27});
  const cloth = new T.MeshStandardMaterial({vertexColors:true, roughness:.8, metalness:.025});
  const lit = new T.MeshBasicMaterial({vertexColors:true, toneMapped:false});
  const flare = new T.MeshBasicMaterial({
    vertexColors:true, blending:T.AdditiveBlending, transparent:true,
    depthWrite:false, toneMapped:false, side:T.DoubleSide
  });
  const charcoal = 0x19232c, black = 0x0e1720, steel = 0x677885, silver = 0xb4c4ca;
  const white = 0xf0f4e9, orange = 0xff721b, green = 0x139654, yellow = 0xffbf39;

  // Geometry is built only once per livery. Clones share buffers and materials.
  function batch() {
    const pos = [], norm = [], rgb = [], ids = [];
    function add(g, color, at = [0,0,0], rotation) {
      if (rotation?.isQuaternion) g.applyQuaternion(rotation);
      else if (rotation) g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...rotation)));
      g.translate(...at);
      const off = pos.length / 3, col = new T.Color(color);
      const {position:p, normal:n} = g.attributes;
      for (let i=0; i<p.count; ++i) {
        pos.push(p.getX(i), p.getY(i), p.getZ(i));
        norm.push(n.getX(i), n.getY(i), n.getZ(i));
        rgb.push(col.r, col.g, col.b);
      }
      if (g.index) for (const id of g.index.array) ids.push(off + id);
      else for (let i=0; i<p.count; ++i) ids.push(off+i);
      g.dispose();
    }
    function box(color, at, dims, rot) {
      add(new T.BoxGeometry(...dims), color, at, rot);
    }
    function oval(color, at, dims, rot) {
      add(new T.SphereGeometry(1, 12, 8).scale(...dims), color, at, rot);
    }
    function rod(color, from, to, r, endR = r, count = 10) {
      const a=vec(from), b=vec(to), d=b.clone().sub(a);
      const q = new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.clone().normalize());
      add(new T.CylinderGeometry(endR,r,d.length(),count), color, a.lerp(b,.5).toArray(), q);
    }
    function wire(color, line, r, count = 14) {
      add(new T.TubeGeometry(new T.CatmullRomCurve3(line.map(vec)),count,r,5,false),color);
    }
    // The winding of a mirrored wing or fin depends on its side.
    function panel(color, points, outward) {
      const start = pos.length / 3, col = new T.Color(color);
      const a = vec(points[0]), u = vec(points[1]).sub(a), w = vec(points[2]).sub(a);
      const n = u.cross(w).normalize();
      const reverse = outward && n.dot(vec(outward)) < 0;
      if (reverse) n.negate();
      for (const p of points) {
        pos.push(...p); norm.push(n.x,n.y,n.z); rgb.push(col.r,col.g,col.b);
      }
      for (let k=1; k<points.length-1; k++) {
        if (reverse) ids.push(start, start+k+1, start+k);
        else ids.push(start, start+k, start+k+1);
      }
    }
    // Cross-sections [z, centre Y, half-width, half-height, optional centre X].
    function shell(color, sections, power=1, count=24) {
      const p = [], idx = [];
      const rounded = x => Math.sign(x)*Math.pow(Math.abs(x),power);
      for (let i=0; i<sections.length; i++) {
        const [z,y,rx,ry,x=0] = sections[i];
        for (let j=0; j<count; j++) {
          const a = j*tau/count;
          p.push(x+rx*rounded(Math.cos(a)), y+ry*rounded(Math.sin(a)), z);
          if (!i) continue;
          const l = (i-1)*count+j, r = (i-1)*count+(j+1)%count;
          idx.push(l,r,l+count,r,r+count,l+count);
        }
      }
      const last = (sections.length-1)*count;
      for (let i=1; i<count-1; i++) idx.push(0,i+1,i,last,last+i,last+i+1);
      const g = new T.BufferGeometry();
      g.setAttribute('position',new T.Float32BufferAttribute(p,3));
      g.setIndex(idx);
      g.computeVertexNormals();
      add(g,color);
    }
    function mesh(parent, name, material = paint) {
      const g = new T.BufferGeometry();
      for (const [attr,data] of [['position',pos],['normal',norm],['color',rgb]]) {
        g.setAttribute(attr,new T.Float32BufferAttribute(data,3));
      }
      g.setIndex(ids);
      const m = new T.Mesh(g,material);
      m.name = name;
      m.castShadow = m.receiveShadow = !material.isMeshBasicMaterial;
      parent.add(m);
      return m;
    }
    return {add,box,oval,rod,wire,panel,shell,mesh};
  }

  function makeGroup(parent, name, at=[0,0,0]) {
    const g = new T.Group();
    g.name = name;
    g.position.set(...at);
    if (parent) parent.add(g);
    return g;
  }

  function emblem(b, indian, at, radius) {
    const [x,y,z] = at;
    let h = y;
    function disk(color,r,dx=0,dz=0) {
      h += .003;
      b.add(new T.CircleGeometry(r*radius,40),color,
            [x+dx*radius,h,z+dz*radius],[-Math.PI/2,0,0]);
    }
    disk(charcoal,1.04);
    if (indian) {
      disk(orange,1); disk(white,.695); disk(green,.385);
    } else {
      disk(white,1); disk(0x076340,.9); disk(white,.604);
      disk(0x076340,.55,.177,-.143);
      for (let i=0;i<5;i++) {
        const a = i*tau/5;
        b.panel(white, [0,2,3].map(j=>[x+radius*(.205+.275*Math.sin(a+j*tau/5)),h+.003,
                                          z-radius*(.14+.275*Math.cos(a+j*tau/5))]), [0,1,0]);
      }
    }
  }

  function jet(indian) {
    const root = makeGroup(null, indian ? 'Kestrel' : 'Osprey');
    const b=batch(), lights=batch(), flash=batch(), plume=batch();
    const hull = indian ? 0x9baebc : 0x707f7e, deck = indian ? 0x547087 : 0x425b5a;
    const wing = indian ? 0xb5c6d0 : 0x91a297, trim = indian ? 0x263f58 : 0x153f34;
    const stripe = indian ? orange : 0x0c8859, second = indian ? green : 0x005137;
    const accent = indian ? 0xffb33f : 0xe1fff0;
    const up=[0,1,0], down=[0,-1,0];
    // A blended wing body with a faceted radome and raised spine.
    b.shell(0x33465b,[[-8.06,-.14,.025,.025],[-7.68,-.105,.21,.18],
      [-7.05,-.052,.445,.395],[-6.34,-.014,.635,.537]]);
    b.shell(hull,[[-6.36,-.014,.632,.537],[-5.65,-.01,.755,.616],
      [-4.3,0,.93,.762],[-2.35,.02,1.15,.835],[-1.36,.016,1.49,.84],
      [.76,.058,1.77,.755],[3,.066,1.66,.62],[5.4,.01,1.53,.47],
      [6.05,-.072,1.05,.415],[6.79,-.14,.25,.194],[7.86,-.14,.11,.093]],.77);
    b.shell(deck,[[-1.75,.63,.61,.36],[-.26,.66,.63,.31],[1.6,.60,.53,.246],
      [3.6,.55,.37,.167],[5.67,.39,.15,.06],[6.41,.24,.04,.027]]);
    b.shell(charcoal,[[-5.81,.51,.185,.05],[-5.21,.64,.59,.32],[-4.05,.69,.696,.39],
      [-2.65,.79,.646,.371],[-1.39,.835,.44,.12]],.8);
    b.shell(0x174961,[[-5.65,.62,.12,.03],[-5.15,.73,.488,.375],[-4.25,.825,.598,.666],
      [-3.35,.83,.61,.643],[-2.46,.836,.56,.402],[-1.6,.89,.352,.09]]);
    for (const s of sides) {
      // Sky glints and dark seals around the tinted canopy.
      b.wire(0x6eb2bf,[[s*.26,1.0,-5.23],[s*.42,1.30,-4.24],
                         [s*.43,1.245,-3.11],[s*.33,1.07,-2.24]],.029);
      b.wire(black,[[s*.17,.635,-5.67],[s*.61,.765,-4.68],[s*.66,.81,-3.31],
                    [s*.57,.866,-2.17],[s*.37,.89,-1.58]],.045);
    }
    for (const [z,x,h,y] of [[-4.67,.57,.563,.802],[-2.58,.58,.48,.836]]) {
      b.wire(trim,Array.from({length:13},(_,i)=>[x*Math.cos(i*Math.PI/12),
        y+h*Math.sin(i*Math.PI/12),z]),.05);
    }
    // Keep all markings on a single swept plane for each lifting surface.
    for (const s of sides) {
      function foil(points, y, thickness, color) {
        const top = points.map(([x,z])=>[s*x,y(x),z]);
        const bottom=points.map(([x,z])=>[s*x,y(x)-thickness,z]);
        b.panel(color,top,up);
        b.panel(deck,bottom,down);
        for (let i=0;i<top.length;i++) {
          const j=(i+1)%top.length;
          const [x,z]=points[i], [xx,zz]=points[j];
          b.panel(i===0?wing:trim,[top[i],bottom[i],bottom[j],top[j]],[s*(zz-z),0,x-xx]);
        }
        return (color,coords,rise=.012)=>b.panel(color,coords.map(([x,z])=>[s*x,y(x)+rise,z]),up);
      }
      const surface=x=>.34-.044*x;
      const patch=foil([[.838,-3.946],[5.88,1.73],[5.94,3.12],[4.82,3.64],[1.16,4.36]],
                       surface,.139,wing);
      patch(deck,[[1.18,-3.52],[2.15,-2.435],[2.94,4.0],[1.18,4.32]]);
      patch(trim,[[1.21,-3.49],[5.89,1.8],[5.89,2.12],[1.21,-3.15]],.024);
      patch(trim,[[1.2,3.26],[5.91,2.62],[5.94,3.12],[4.82,3.64],[1.2,4.34]],.02);
      patch(hull,[[2.49,3.23],[4.65,2.92],[4.65,3.59],[2.55,4.01]],.033);
      patch(stripe,[[4.83,.586],[5.88,1.76],[5.93,3.09],[4.92,3.54]],.034);
      patch(white,[[4.55,.294],[4.85,.636],[4.95,3.55],[4.65,3.61]],.041);
      patch(second,[[4.32,.028],[4.56,.304],[4.66,3.61],[4.4,3.675]],.042);
      // Thin seams under the roundel and control surfaces.
      for (const [x0,x1,z0,z1] of [[1.74,5.2,2.78,2.315],[2.02,3.61,-2.12,-.44],
                                    [2.17,3.71,-1.68,-.11],[2.69,2.76,2.73,3.95]]) {
        patch(deck,[[x0,z0],[x1,z1],[x1+.013,z1+.023],[x0+.013,z0+.023]],.025);
      }
      // Flat insignia, raised just enough to avoid intersection with wing slope.
      emblem(b,indian,[s*3.62,surface(3.62)+.069,1.527],.584);
      const stabilizer=foil([[1.05,4.31],[3.28,6.35],[3.19,6.83],[1.07,6.64]],
                             x=>.122-.09*x,.125,hull);
      stabilizer(trim,[[1.19,5.95],[3.26,6.51],[3.18,6.825],[1.17,6.61]]);
      stabilizer(stripe,[[2.76,5.895],[3.28,6.354],[3.19,6.83],[2.7,6.78]],.023);
      // Dorsal carbon strips and maintenance panels along the engine shoulders.
      b.wire(deck,[[s*.727,.661,-2],[s*.937,.724,-.1],[s*.958,.707,1.18],
                  [s*.899,.695,2.73],[s*.88,.657,4.12],[s*.871,.599,5.35]],.024);
      for (let i=0; i<6; i++) {
        const z=-.51+.147*i;
        b.box(charcoal,[s*.897,.766,z],[.316,.025,.072],[0,-s*.33,-s*.169]);
      }
      for (let i=0;i<5;i++) {
        const z=4.431+.172*i;
        b.box(trim,[s*.767,.64-(z-4.431)*.052,z],[.36,.026,.066],[.068,s*.25,0]);
      }
      b.rod(stripe,[s*.397,.751,1.403],[s*.227,.584,4.02],.039,.019);
      b.rod(white,[s*.383,.741,1.413],[s*.206,.583,4.02],.024,.016);
      // Wingtip rails, high visibility strips, navigation lights.
      b.rod(trim,[s*5.91,.056,1.18],[s*5.91,.056,3.45],.079,.084,10);
      b.rod(white,[s*5.91,.056,1.39],[s*5.91,.056,1.68],.089);
      lights.oval(s<0?0xff3028:0x35ffb1,[s*5.91,.056,3.46],[.094,.097,.132]);
      // Forward intake, nacelle fairing and turbine case.
      const x=s*.822, y=-.124;
      b.shell(hull,[[-2.83,-.266,.353,.363,s*1.05],[-2.25,-.224,.54,.51,s*1.046],
        [-1.23,-.213,.692,.592,s*.96],[.67,-.09,.824,.695,s*.885],
        [3.19,-.064,.844,.757,x],[5.66,-.084,.794,.696,x],[6.18,y,.717,.67,x]],.83);
      b.box(black,[s*1.06,-.264,-2.85],[.64,.568,.083],[0,0,s*.12]);
      b.rod(steel,[s*1.378,.052,-2.89],[s*1.378,.052,-2.18],.096,.132);
      b.rod(black,[s*1.378,.052,-2.954],[s*1.378,.052,-2.875],.072);
      flash.rod(0xffac32,[s*1.378,.052,-2.96],[s*1.378,.052,-4.11],.154,.01,7);
      flash.oval(0xfff1bc,[s*1.378,.052,-3.076],[.14,.14,.23]);
      for (let k=0;k<7;k++) {
        const z=1.27+.186*k;
        b.box(trim,[s*1.498,.366,z],[.27,.044,.09],[0,-s*.29,s*-.31]);
      }
      for (let k=0;k<3;k++) {
        b.box(steel,[s*.59,.674,3.18+.8*k],[.044,.045,.53],[.124,0,0]);
      }
      for (const [lo,hi,r,rr,c] of [[5.98,6.35,.719,.714,steel],[6.35,6.54,.72,.726,charcoal],
          [6.54,6.72,.738,.724,silver],[6.72,7.06,.724,.718,steel],
          [7.06,7.59,.707,.633,black],[7.59,7.62,.611,.606,charcoal]]) {
        b.rod(c,[x,y,lo],[x,y,hi],r,rr,32);
      }
      for (let i=0;i<20;i++) {
        const a=i*tau/20;
        const pt=(offset,r,z)=>[x+Math.cos(a+offset)*r,y+Math.sin(a+offset)*r,z];
        b.panel(i%2?steel:0x87929c,[pt(-.143,.727,6.95),pt(.143,.727,6.95),
                pt(.135,.643,7.635),pt(-.135,.643,7.635)],[Math.cos(a),Math.sin(a),.2]);
      }
      for (const [r,z,color] of [[.565,7.632,0xff6638],[.519,7.64,0x632445],
          [.447,7.645,0xff9131],[.353,7.651,0xffda94],[.214,7.656,0xfffbea]]) {
        lights.add(new T.CircleGeometry(r,32),color,[x,y,z]);
      }
      // The paired gas plumes share an origin at the nozzle plane.
      for (const [r,len,col] of [[.536,1.67,0x893147],[.41,1.24,0xee6326],
                                   [.30,.94,0xffc26e],[.21,.73,0xffead4]]) {
        plume.rod(col,[x,y,0],[x,y,len],r,.012,18);
      }
      // Canted stabilizers with painted roots, rudders, and team bands.
      const fin=(h,z,d)=>[s*(1.119+.27*h+d),h,z];
      const blade=[[.24,2.42],[2.79,4.82],[2.68,6.21],[.25,6.53]];
      const shape=(color,p,d,normal)=>b.panel(color,p.map(([h,z])=>fin(h,z,d)),normal);
      for (const side of sides) {
        const normal = [s*side,-.27*side,0];
        shape(trim,blade,.062*side,normal);
        shape(hull,[[.52,2.96],[2.61,4.93],[2.48,5.89],[.52,6.11]],.072*side,normal);
        for (const [low,high,color] of [[2.27,2.62,stripe],[2.05,2.27,white],[1.83,2.05,second]]) {
          shape(color,[[low,2.454+.94*low],[high,2.454+.94*high],[high,6.181],[low,6.181]],
                .084*side,normal);
        }
        for(let i=0;i<3;i++) {
          const z=4.81+i*.27;
          shape(trim,[[.94,z],[1.45,z+.1],[1.45,z+.23],[.94,z+.13]],.083*side,normal);
        }
      }
      for(let i=0;i<4;i++) {
        const [h0,z0]=blade[i], [h1,z1]=blade[(i+1)%4];
        b.panel(i===1?accent:trim,[fin(h0,z0,.062),fin(h0,z0,-.062),
          fin(h1,z1,-.062),fin(h1,z1,.062)],[0,h1===h0?1:z1-z0,h0-h1]);
      }
      lights.oval(0xff473d,fin(2.71,6.16,0),[.069,.068,.091]);
    }
    b.mesh(root,'Airframe');
    lights.mesh(root,'Position lights and turbine cores',lit);
    const flame=plume.mesh(root,'Thrust',flare);
    // Fade to transparent at the tips, keeping the exhaust bright from behind.
    const a=flame.geometry.attributes;
    const rgba=new Float32Array(a.position.count*4);
    for (let i=0;i<a.position.count;i++) {
      rgba.set([a.color.getX(i),a.color.getY(i),a.color.getZ(i),
                a.position.getZ(i)<.1 ? .52 : 0],i*4);
    }
    flame.geometry.setAttribute('color',new T.BufferAttribute(rgba,4));
    flame.position.z=7.665;
    flash.mesh(root,'Fire',flare).visible=false;
    return root;
  }

  function soldier(indian) {
    const root=makeGroup(null,'Scout'), hips=makeGroup(root,'Hips',[0,.89,0]);
    const torso=makeGroup(hips,'Torso');
    const fatigues=indian?0x75774d:0x4b6759, light=indian?0x9b9769:0x658374;
    const dark=indian?0x434b33:0x2e473f, armor=indian?0x343c30:0x263832;
    const team=indian?orange:0x0b9a62, brass=0xc2a675, skin=0x9d6745;
    const b=batch(), muzzle=batch();
    // Leg segments are in joint space, so knees and boots travel with hips.
    for (const s of sides) {
      const thigh=batch(), shin=batch();
      thigh.rod(fatigues,[0,-.39,0],[0,.018,0],.086,.106);
      thigh.oval(fatigues,[0,-.041,0],[.109,.12,.115]);
      thigh.rod(dark,[0,-.168,0],[0,-.131,0],.106,.104);
      thigh.box(dark,[s*.088,-.228,.015],[.048,.169,.126]);
      thigh.box(light,[s*.1,-.169,.016],[.049,.047,.13]);
      thigh.box(armor,[s*.123,-.196,.016],[.012,.038,.029]);
      const leg=thigh.mesh(hips,s<0?'Left thigh':'Right thigh',cloth);
      leg.position.set(s*.106,0,0);
      shin.oval(dark,[0,-.016,.005],[.086,.102,.094]);
      shin.rod(fatigues,[0,-.369,.025],[0,-.019,0],.071,.09);
      shin.oval(armor,[0,-.005,-.07],[.076,.091,.044]);
      shin.oval(dark,[0,-.003,-.096],[.058,.072,.019]);
      for (const h of [-.074,-.243,-.304]) {
        shin.rod(dark,[0,h,.014],[0,h+.024,.014],.086,.086);
      }
      shin.rod(charcoal,[0,-.431,.025],[0,-.298,.025],.08,.079);
      shin.box(black,[0,-.467,-.038],[.154,.055,.293]);
      shin.oval(0x302d29,[0,-.417,-.045],[.079,.068,.141]);
      shin.box(0x3a3830,[0,-.402,.039],[.148,.122,.137]);
      for(let i=0;i<3;i++) shin.box(steel,[0,-.355+.007*i,-.087+.019*i],[.08,.011,.009]);
      const calf=shin.mesh(leg,s<0?'Left shin':'Right shin',cloth);
      calf.position.y=-.395;
    }
    const hip=batch();
    hip.oval(fatigues,[0,.001,0],[.211,.115,.144]);
    hip.box(0x2e3026,[0,.076,0],[.434,.085,.288]);
    hip.box(brass,[0,.073,-.153],[.076,.044,.018]);
    for (const s of sides) hip.box(dark,[s*.183,.044,.133],[.092,.123,.08]);
    hip.mesh(hips,'Web belt',cloth);
    // Torso is local to the pelvis. The upper body pivots independently.
    b.rod(fatigues,[0,.083,.003],[0,.504,-.026],.158,.213,12);
    b.oval(fatigues,[0,.472,-.027],[.262,.122,.15]);
    b.box(armor,[0,.33,-.006],[.391,.409,.286],[.065,0,0]);
    b.box(dark,[0,.337,-.166],[.31,.307,.071],[.08,0,0]);
    b.box(dark,[0,.344,.143],[.315,.383,.117]);
    b.box(armor,[0,.317,.209],[.285,.295,.068]);
    for (let i=0;i<3;i++) {
      b.box(fatigues,[0,.195+.043*i,.246],[.244,.016,.012]);
      b.box(fatigues,[(i-1)*.099,.212,-.218],[.089,.174,.066]);
      b.box(light,[(i-1)*.099,.267,-.256],[.088,.051,.018]);
    }
    // Team markings remain visible from over-the-shoulder cameras.
    b.box(black,[0,.38,.247],[.226,.124,.012]);
    for (let j=0;j<3;j++) b.box([team,white,indian?green:team][j],
      [0,.413-j*.034,.258],[.193,.033,.012]);
    if (indian) b.rod(0x213566,[0,.379,.264],[0,.379,.27],.014);
    else b.box(white,[.079,.38,.27],[.032,.1,.008]);
    b.box(black,[-.163,.414,.155],[.081,.177,.09]);
    b.rod(black,[-.166,.48,.153],[-.198,.768,.184],.008,.004,6);
    b.box(team,[-.165,.429,.21],[.053,.014,.008]);
    for (const s of sides) {
      b.wire(dark,[[s*.145,.242,.189],[s*.146,.53,.104],[s*.151,.573,-.055],[s*.147,.406,-.175]],.034);
      b.box(light,[s*.127,.457,.189],[.05,.079,.032]);
      b.oval(fatigues,[s*.226,.469,-.038],[.107,.123,.117]);
    }
    // Helmet, chin guard, wrapped goggles and comms set.
    b.rod(skin,[0,.47,-.034],[0,.652,-.069],.079);
    b.oval(skin,[.013,.678,-.079],[.11,.143,.111]);
    b.oval(charcoal,[.013,.643,-.115],[.116,.099,.095]);
    b.oval(black,[.013,.708,-.145],[.123,.059,.085]);
    b.oval(0x426778,[.013,.716,-.163],[.109,.036,.073]);
    b.box(0xb9e0dd,[.018,.73,-.233],[.112,.009,.009]);
    b.oval(armor,[.01,.76,-.068],[.156,.122,.157]);
    b.oval(fatigues,[.01,.791,-.07],[.155,.118,.151]);
    b.box(dark,[.008,.764,-.184],[.245,.031,.108]);
    b.box(black,[.01,.756,.08],[.163,.06,.039]);
    b.box(team,[.01,.761,.102],[.118,.021,.009]);
    for (const s of sides) {
      b.box(dark,[.01+s*.072,.859,-.056],[.025,.044,.17]);
      b.oval(black,[.01+s*.133,.692,-.047],[.042,.078,.052]);
      b.oval(dark,[.01+s*.152,.695,-.047],[.036,.064,.047]);
    }
    b.wire(charcoal,[[-.149,.687,-.055],[-.126,.61,-.147],[-.037,.627,-.207]],.008);
    // Bent elbows hold a compact fictional blaster against the shoulder.
    for (const s of sides) {
      const shoulder=[s*.235,.48,-.037];
      const elbow=s>0?[.316,.267,.034]:[-.19,.249,-.246];
      const hand=s>0?[.181,.385,-.284]:[.17,.439,-.557];
      b.rod(fatigues,shoulder,elbow,.094,.079);
      b.oval(armor,elbow,[.083,.076,.085]);
      b.rod(light,elbow,hand,.073,.045);
      b.rod(team,vec(shoulder).lerp(vec(elbow),.26).toArray(),
            vec(shoulder).lerp(vec(elbow),.48).toArray(),.096,.093);
      b.oval(charcoal,hand,[.06,.064,.071]);
    }
    b.box(black,[.188,.496,-.359],[.088,.112,.403]);
    b.box(steel,[.188,.522,-.396],[.094,.037,.281]);
    b.box(charcoal,[.188,.489,-.152],[.074,.108,.17]);
    b.box(black,[.188,.378,-.376],[.066,.169,.084],[.14,0,0]);
    b.box(dark,[.188,.498,-.596],[.075,.089,.185]);
    b.rod(black,[.188,.515,-.62],[.188,.515,-.872],.027,.024,8);
    b.rod(steel,[.188,.515,-.805],[.188,.515,-.865],.039,.038,8);
    b.box(black,[.188,.585,-.331],[.065,.073,.081]);
    b.box(0x2f9fb1,[.188,.59,-.288],[.043,.04,.008]);
    b.mesh(torso,'Field kit',cloth);
    muzzle.rod(0xff8226,[.188,.515,-.865],[.188,.515,-1.19],.067,.003,7);
    muzzle.oval(0xffedbb,[.188,.515,-.94],[.063,.067,.103]);
    muzzle.mesh(torso,'Fire',flare).visible=false;
    return root;
  }

  function relay() {
    const pad=makeGroup(null,'Relay pad'), b=batch(), l=batch();
    b.rod(charcoal,[0,-.09,0],[0,.093,0],2,1.93,12);
    b.rod(steel,[0,.094,0],[0,.157,0],1.87,1.81,12);
    b.rod(black,[0,.156,0],[0,.175,0],1.66,1.66,48);
    b.rod(0x325463,[0,.174,0],[0,.187,0],1.48,1.44,24);
    for (let i=0;i<12;i++) {
      const a=i*tau/12, x=Math.sin(a), z=Math.cos(a);
      const at=(r,h)=>[r*x,h,r*z];
      b.box(charcoal,at(1.767,.161),[.51,.1,.215],[0,a,0]);
      l.box(i%3?0x33d9e4:yellow,at(1.768,.215),[.355,.011,.077],[0,a,0]);
      b.box(steel,at(.954,.196),[.024,.019,.98],[0,a,0]);
      if (i%3===0) {
        b.rod(steel,at(1.81,.104),at(1.81,.43),.101,.061,8);
        l.oval(0x7dffff,at(1.81,.446),[.084,.07,.084]);
      }
    }
    for (const r of [.438,1.164,1.518]) {
      l.add(new T.TorusGeometry(r,.019,5,48),0x43eafa,[0,.215,0],[Math.PI/2,0,0]);
    }
    b.rod(charcoal,[0,.186,0],[0,.217,0],.399,.378,6);
    l.rod(0xb7ffff,[0,.217,0],[0,.221,0],.196,.196,6);
    b.mesh(pad,'Deck');
    l.mesh(pad,'Landing lights',lit);
    return pad;
  }

  const templates=new Map(), motions=new WeakMap();
  function make(unit) {
    const flying=unit.kind==='jet', indian=unit.team==='in';
    const key=unit.kind+'-'+unit.team;
    if (!templates.has(key)) templates.set(key, flying?jet(indian):soldier(indian));
    const model=templates.get(key).clone();
    const get=name=>model.getObjectByName(name);
    const moving={flash:get('Fire'), thrust:get('Thrust')};
    if (!flying) {
      moving.hips=get('Hips');
      moving.torso=get('Torso');
      moving.legs=[get('Left thigh'),get('Right thigh')];
      moving.knees=[get('Left shin'),get('Right shin')];
      moving.phase=((unit.x||0)*.361+(unit.z||0)*.139)%tau;
      moving.last=null;
    }
    motions.set(model,moving);
    return model;
  }
  function animate(group, unit, time) {
    const m=motions.get(group);
    if (!m) return;
    const speed=Math.abs(unit.speed||0), firing=unit.fire>0;
    m.flash.visible=firing;
    if (m.thrust) {
      const throttle = clamp(speed/140);
      m.thrust.scale.z=(.19+throttle*1.21)*(1+.056*Math.sin(time*54)+.035*Math.sin(time*87));
      return;
    }
    // Integrate cadence so changing pace never makes a leg jump in phase.
    const dt=m.last===null?0:Math.max(0,Math.min(.12,time-m.last));
    m.last=time;
    const step=clamp(speed/3.8);
    m.phase=(m.phase+dt*(3.2+step*8.1)*clamp(speed/.5))%tau;
    let support=0;
    m.torso.rotation.x=-.04-.117*step+.009*Math.sin(time*2.9);
    m.torso.rotation.y=.078*step*Math.sin(m.phase);
    m.torso.position.z=firing ? .032 : 0;
    for(let i=0;i<2;i++) {
      const phase=m.phase+i*Math.PI;
      const bend=.085+step*(.134+.738*Math.max(0,Math.cos(phase)));
      m.legs[i].rotation.x=bend*.46+step*.56*Math.sin(phase);
      m.knees[i].rotation.x=-bend;
      // Keep the low point of the supporting boot on the ground.
      const thigh=m.legs[i].rotation.x, foot=thigh-bend;
      const sole=.395*Math.cos(thigh)+.4945*Math.cos(foot)
        +Math.max(-.1845*Math.sin(foot),.1085*Math.sin(foot));
      support=Math.max(support,sole);
    }
    m.hips.position.y=support;
  }
  function base() {
    if(!templates.has('relay')) templates.set('relay',relay());
    return templates.get('relay').clone();
  }
  return {make,animate,base};
}
