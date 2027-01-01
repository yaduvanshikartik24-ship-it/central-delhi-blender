// The infected face local +Z. Each character is a single articulated skin
// and a small unlit mesh for the eyes. No imported geometry or textures.
const tau = Math.PI*2, sides = [-1,1];
const clamp = x=>Math.max(0,Math.min(1,x));
export const infectedRow = z=>({runner:3,brute:4,boss:5}[z.kind] ?? z.id%3);
const cadence = z=>[.84,.88,.78,1.64,.72,.64][infectedRow(z)];
const phase = (z,t)=>tau*(cadence(z)*t+.614*z.id);
export const infectedFrame = (z,t)=>Math.floor(8*phase(z,t)/tau)&7;

export function createInfected(T) {
  const cache=[], states=new WeakMap();
  // Grime, salt stains, and fine weave in joint space, fixed to the surface.
  function weathering(){
    const size=256, pixels=new Uint8Array(size*size*4);
    let seed=372;
    function noise(n){
      const v=Array.from({length:n*n},()=>(seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
      return (x,y)=>{
        const u=x*n/size,w=y*n/size,i=u|0,j=w|0,s=u-i,t=w-j;
        const at=(a,b)=>v[(a%n)+(b%n)*n];
        return (1-t)*((1-s)*at(i,j)+s*at(i+1,j))+t*((1-s)*at(i,j+1)+s*at(i+1,j+1));
      };
    }
    const broad=noise(11),flecks=noise(46),fine=noise(104);
    for(let y=0;y<size;y++)for(let x=0;x<size;x++){
      const a=broad(x,y),b=flecks(x,y),c=fine(x,y);
      const stain=clamp(3*(a*.57+b*.29+c*.14-.45));
      const lit=clamp(.86+.24*c-.55*stain-.28*(b<.15));
      const i=4*(x+size*y);
      pixels[i]=255*lit;pixels[i+1]=255*lit*(1-.29*stain);
      pixels[i+2]=255*lit*(1-.25*stain);pixels[i+3]=255;
    }
    const map=new T.DataTexture(pixels,size,size);
    map.wrapS=map.wrapT=T.RepeatWrapping;
    map.magFilter=T.LinearFilter;map.minFilter=T.LinearMipmapLinearFilter;
    map.generateMipmaps=true;map.needsUpdate=true;
    return map;
  }
  const skin = new T.MeshStandardMaterial({
    vertexColors:true,roughness:.84,side:T.DoubleSide,map:weathering()
  });
  const hurt = skin.clone(); hurt.emissive.setHex(0x80270b);
  const shine = new T.MeshBasicMaterial({vertexColors:true,toneMapped:false});
  const vec=p=>new T.Vector3(...p);
  const black=0x170f16, tooth=0xc4b797, gold=0xe89641;

  function template(row){
    const runner=row===3, brute=row===4, boss=row===5, heavy=brute||boss;
    const [cloth,pants,flesh,hair]=[
      [0x66817e,0x403b36,0xa3aa8b,0x262121],
      [0x995343,0x47444b,0x928f79,0x201b1b],
      [0xb8ad93,0x39404a,0xb3ae93,0x53504c],
      [0x583a52,0x272c39,0xa9acab,0x171622],
      [0xb47731,0x404345,0x8c907d,0x302c25],
      [0x393843,0x302c33,0x9d9289,0x3a3137]
    ][row];
    const width=[1,.96,1.03,.84,1.29,1.46][row];
    const bulk=heavy?1.34:runner?.88:1;
    const dark=(c,s=.55)=>new T.Color(c).multiplyScalar(s);
    const bruised=dark(flesh,.43), seam=dark(cloth,.45);
    const poses=[];
    let seed=row*9147+461;
    const rand=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
    function bone(name,parent,x=0,y=0,z=0){
      poses.push([name,parent,x,y,z]);
      return poses.length-1;
    }
    const pelvis=bone('pelvis',-1);
    const spine=bone('spine',pelvis);
    const head=bone('head',spine,0,.653,.11);
    const jaw=bone('jaw',head,0,-.046,.035);
    const pos=[],idx=[],rgb=[],joints=[],uv=[];
    let joint=pelvis;
    function vertex(p,c,s=1){
      const tint=new T.Color(c).multiplyScalar(s);
      pos.push(...p);rgb.push(tint.r,tint.g,tint.b);
      joints.push(joint,0,0,0);
      uv.push(1.6*p[0]+.68*p[2]+.12*joint,1.52*p[1]+.57*p[2]+.57*row);
    }
    function add(g,c,at,rot){
      if(rot)g.applyQuaternion(new T.Quaternion().setFromEuler(new T.Euler(...rot)));
      const a=g.attributes.position,off=pos.length/3;
      for(let i=0;i<a.count;i++)
        vertex([at[0]+a.getX(i),at[1]+a.getY(i),at[2]+a.getZ(i)],c,.84+rand()*.27);
      for(const i of g.index.array)idx.push(off+i);
      g.dispose();
    }
    const oval=(c,at,r,rot,n=8)=>add(new T.SphereGeometry(1,n,6).scale(...r),c,at,rot);
    function strand(c,p,q,r=.007,end=.002){
      const a=vec(p),b=vec(q),d=b.clone().sub(a);
      const g=new T.CylinderGeometry(end,r,d.length(),5);
      g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),d.normalize()));
      add(g,c,a.lerp(b,.5).toArray());
    }
    // Closed, tapered, irregular sections. Rows ascend from hem to collar.
    // A fifth component offsets X and a sixth grades the ambient shadow.
    function loft(c,rows,sx=1,noise=0,fray=0,n=14){
      const offset=pos.length/3;
      rows.forEach(([y,w,d,z=0,x=0,light=1],k)=>{
        for(let i=0;i<n;i++){
          const a=tau*i/n, f=1+noise*(rand()-.5);
          const rag=k===0?fray*rand()**2:0;
          vertex([(x+Math.sin(a)*w*f)*sx,y-rag, z+Math.cos(a)*d*f],c,
                 light*(.78+.3*rand())*(rag>.03?.65:1));
          if(!k)continue;
          const j=offset+(k-1)*n+i,m=offset+(k-1)*n+(i+1)%n;
          idx.push(j,m,j+n,m,m+n,j+n);
        }
      });
      const t=offset+(rows.length-1)*n;
      for(let i=1;i<n-1;i++)idx.push(offset,offset+i+1,offset+i,t,t+i,t+i+1);
    }
    // Hips, worn jeans and creased boots.
    oval(pants,[0,-.023,0],[.185*width,.132,.131]);
    for(const s of sides){
      joint=bone('thigh'+s,pelvis,s*.094*width,0,0);
      loft(pants,[[-.44,.066,.069,0,0,.5],[-.393,.078,.077],[-.361,.074,.08,.008],
        [-.338,.087,.088],[-.31,.076,.087],[-.23,.082,.098],[-.135,.093,.115],
        [-.07,.099,.11],[.018,.087,.089]],bulk,.11);
      strand(dark(pants),[s*.09*bulk,-.09,.043],[s*.07*bulk,-.39,.043],.006);
      joint=bone('shin'+s,joint,0,-.43,0);
      loft(pants,[[-.418,.071,.07],[-.389,.079,.083],[-.36,.06,.069],
        [-.33,.076,.074],[-.313,.064,.07],[-.19,.069,.086,-.012],
        [-.123,.08,.094,-.017],[-.08,.068,.078],[-.052,.081,.086,.005],
        [-.021,.067,.076],[.035,.078,.079]],bulk,.15,.027);
      if(s===1||runner)oval(s===1?bruised:seam,[0,-.022,.075],[.043,.024,.01],[0,0,.2]);
      const shoe=row===2?0x47382e:0x262328;
      loft(shoe,[[-.5,.069,.142,.051],[-.468,.07,.147,.053],
        [-.435,.065,.129,.044],[-.403,.057,.094,.019],[-.36,.055,.062]],bulk);
      loft(0x15151b,[[-.509,.069,.144,.05],[-.484,.073,.147,.05]],bulk);
      for(let i=0;i<3;i++)strand(0x645d50,[-.037,-.44+i*.011,.168-i*.019],
        [.035,-.435+i*.011,.169-i*.019],.004,.004);
    }

    joint=spine;
    loft(cloth,[[.031,.191,.132,0,0,.68],[.103,.179,.136],[.14,.165,.12],
      [.16,.178,.126,-.01],[.21,.167,.121,-.022],[.28,.184,.131,-.022],
      [.375,.213,.152,-.011],[.47,.229,.14],[.53,.211,.114,.006],
      [.568,.16,.105,.008],[.589,.081,.075,.014]],width,.105,boss?.4:.18,32);
    // Slumped collar, lapels, scraps, buttons and streaked seams.
    loft(bruised,[[.48,.096,.072,.04],[.596,.068,.078,.084],[.692,.066,.06,.125]]);
    for(const s of sides){
      strand(seam,[s*.119*width,.568,.074],[s*.037,.41,.15],.048,.014);
      strand(dark(cloth,1.4),[s*.105*width,.566,.122],[s*.028,.4,.155],.013,.002);
      strand(flesh,[s*.059,.648,.145],[s*.033,.53,.139],.012,.003);
      strand(seam,[s*.15*width,.26,.066],[s*.055,.22,.101],.01);
    }
    // Rolled edges and frayed tears below the belt.
    for(const s of sides){
      for(let j=0;j<4;j++){
        const x=s*(.055+.034*j)*width, z=.126-.017*j;
        const end=[x+s*(rand()-.7)*.054,-.044-rand()*(boss?.29:.131),z+.027];
        const w=.019+rand()*.011;
        if((j+s+row)%3===0)continue;
        const off=pos.length/3;
        vertex([x-w,.09,z+s*.015],cloth,.84);
        vertex([x+w,.085,z-s*.015],cloth);
        vertex([end[0]+.008,end[1],end[2]],cloth,.42);
        vertex([end[0]-.016,end[1]+.036,end[2]-.015],cloth,.7);
        idx.push(off,off+3,off+1,off+3,off+2,off+1);
        strand(seam,end,[end[0]+s*.012,end[1]-.024,end[2]-.008],.002,.001);
      }
    }
    for(let i=0;i<4;i++){
      const x=-.056-.015*i,y=.295+.01*i,z=.111-i*.003;
      strand(dark(cloth,.19),[x,y,z],[x-.032,y-.043,z-.007],.008,.002);
      strand(dark(cloth,1.47),[x+.008,y,z],[x-.029,y-.041,z-.004],.004,.001);
    }
    if(row!==3){
      for(let i=0;i<5;i++){
        const z=[.135,.122,.11,.119,.148][i];
        strand(seam,[0,.078+.067*i,z],[0,.14+.067*i,i===2?z+.014:z],.01,.006);
        oval(0x817561,[.004,.091+.067*i,z+.008],[.009,.009,.005]);
      }
      for(let i=0;i<4;i++)strand(seam,[.077+i*.021,.423,.138-i*.007],
        [.064+i*.022,.363,.143-i*.008],.008,.001);
    }
    if(runner||row===1){
      const scarf=runner?0x953e35:0x502d30;
      loft(scarf,[[.518,.102,.086,.053],[.56,.136,.101,.058],[.594,.109,.077,.072]],1,.12,.04);
      strand(scarf,[-.086,.56,.126],[-.138,.36,.122],.033,.012);
      strand(dark(scarf),[-.096,.56,.136],[-.165,.434,.131],.026,.007);
    }
    if(brute||runner)for(const s of sides){
      strand(black,[s*.182*width,.514,.108],[s*.113*width,.064,.118],.035,.023);
      strand(brute?0xdcc887:0x8c737a,[s*.182*width,.514,.132],[s*.113*width,.064,.137],.012,.007);
    }
    if(boss){
      // A fan of irregular, amber-tipped fungal growths.
      for(let i=-8;i<=8;i++){
        const u=Math.abs(i)/8,h=.125+rand()*.118;
        const p=[i*.035,.52-u*.04,-.071],q=[i*.048,.59+h-.13*u,-.149];
        const m=[q[0]*.89+.036*rand(),q[1]-.081,-.084];
        const tip=[q[0]+.066*(rand()-.5),q[1]+.03*rand(),q[2]+.076];
        strand(0x514441,p,m,.069,.036);
        strand(0x82523c,m,tip,.037,.016);
        oval(0xbc6930,tip,[.023,.028,.022],[0,0,rand()]);
        const twig=[m[0]-.036,m[1]+.046+rand()*.04,m[2]+.023];
        strand(0x61463c,m,twig,.022,.003);
        oval(0xe9ab5c,twig,[.01,.017,.014]);
      }
      for(const s of sides)for(let i=0;i<4;i++)
        strand(gold,[s*.044,.447-.052*i,.158-i*.016],
          [s*(.149-.014*i),.495-.057*i,.119-i*.015],.007,.015);
    }

    for(const s of sides){
      joint=bone('arm'+s,spine,s*.213*width,.469,0);
      const sleeve=runner?-.095:row===2?-.31:-.19;
      loft(flesh,[[-.324,.049,.05],[-.27,.051,.057],[-.216,.06,.07],
        [-.145,.07,.081],[-.049,.066,.079]],bulk,.08);
      loft(cloth,[[sleeve,.078,.086,0,0,.57],[sleeve+.036,.086,.091],
        [-.035,.095,.101],[.027,.088,.092],[.079,.051,.071],[.092,.025,.033]],bulk,.109,.075);
      joint=bone('elbow'+s,joint,0,-.30,0);
      loft(flesh,[[-.293,.036,.029],[-.253,.034,.036],[-.20,.04,.042],
        [-.114,.054,.059],[-.068,.055,.062],[.007,.05,.054],[.027,.032,.039]],bulk,.074);
      strand(bruised,[.028*s,-.061,.053],[0,-.231,.039],.005,.001);
      if(s<0&&row!==1)loft(seam,[[-.243,.043,.042],[-.199,.047,.05]],bulk,.075,.009);
      if(heavy)for(let j=0;j<3;j++){
        const y=-.059-.034*j;
        const tip=[s*(.129-.016*j),y+.054,-.057];
        strand(boss?0xa4512b:bruised,[s*.052,y,.004],tip,.03,.001);
      }
      // Tapered hand, crooked thumb, individual hooked fingers.
      oval(flesh,[0,-.33,0],[.052*bulk,.079,.031]);
      strand(flesh,[-s*.033,-.317,.012],[-s*.082,-.378,-.026],.021,.01);
      for(let j=0;j<4;j++){
        const x=(j-1.5)*.023*bulk, y=-.433+.01*Math.abs(j-1.2);
        strand(flesh,[x,-.367,.003],[x*1.34,y,-.012],.014*bulk,.012*bulk);
        strand(bruised,[x*1.34,y,-.012],[x*1.47,y-.027,-.062],.012*bulk,.004);
      }
    }

    joint=head;
    // A recessed orbital plane lets the brow and cheekbones catch rim light.
    loft(flesh,[[-.092,.056,.061,.027],[-.061,.067,.074,.021],
      [-.037,.083,.093,.01],[0,.084,.089],[.031,.09,.108],
      [.072,.088,.105,-.002],[.111,.072,.085,-.003],[.137,.037,.04]],1,.054,0,20);
    for(const s of sides){
      oval(bruised,[s*.085,-.012,-.003],[.019,.037,.022]);
      oval(0x332a31,[s*.038,.002,.085],[.044,.029,.019],[0,s*.29,s*.24]);
      oval(dark(flesh,.73),[s*.039,.028,.093],[.046,.015,.016],[0,s*.24,s*.26]);
      oval(flesh,[s*.055,-.028,.076],[.029,.017,.021],[0,s*.49,-s*.19]);
      strand(bruised,[s*.052,-.019,.094],[s*.043,-.071,.096],.004,.001);
      strand(bruised,[s*.02,.031,.104],[s*.053,.076,.092],.003,.001);
      oval(black,[s*.011,-.042,.118],[.009,.007,.006]);
    }
    strand(flesh,[0,.024,.094],[0,-.039,.112],.012,.018);
    oval(black,[0,-.087,.092],[.047,.054,.016]);
    for(let i=-3;i<=3;i++){
      const x=i*.011,z=.112-i*i*.001;
      strand(tooth,[x,-.063,z],[x,-.07-.009*rand(),z],.0057,.004);
    }
    if(row===0){
      for(let i=0;i<13;i++){
        const x=(rand()-.5)*.151;
        strand(hair,[x,.102,.058],[x-.052,.127+.048*rand(),.01],.018,.003);
      }
    }
    if(row===1||runner){
      for(let i=0;i<18;i++){
        const s=i%2?1:-1, x=(.079+rand()*.026)*s;
        const y=rand()*.14-.186;
        strand(hair,[x,.074,-.021],[x*1.31,y,-.008-.05*rand()],.019,.004);
      }
    }
    if(row!==4){
      oval(hair,[0,.092,-.014],[.098,.059,.115]);
      oval(hair,[0,.035,-.064],[.094,.104,.078]);
      for(let i=0;i<26;i++){
        const a=rand()*tau,x=Math.sin(a),z=Math.cos(a);
        const d=(row===1||runner)&&z<.36?.29:.063;
        strand(hair,[x*.077,.109,z*.086-.013],
          [x*.103+.014,.072-d*rand(),z*.113-.015],.023,.002);
      }
    }
    joint=jaw;
    oval(bruised,[0,-.065,.041],[.057,.027,.058]);
    for(const s of sides)strand(bruised,[s*.061,.02,.007],[s*.038,-.07,.066],.019,.017);
    for(let i=-3;i<=3;i++)
      strand(tooth,[i*.01,-.055,.091-i*i*.001],[i*.01,-.042,.088-i*i*.001],.005,.003);
    const geo=new T.BufferGeometry(),weights=new Float32Array(joints.length);
    for(let i=0;i<weights.length;i+=4)weights[i]=1;
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geo.setAttribute('position',new T.Float32BufferAttribute(pos,3));
    geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3));
    geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
    geo.setAttribute('skinWeight',new T.BufferAttribute(weights,4));
    geo.setIndex(idx);geo.computeVertexNormals();
    const eyes=new T.BufferGeometry(),p=[],col=[],index=[];
    for(const s of sides)for(const [r,c,z] of [[.019,0xff7406,.105],[.012,0xffefae,.111]]){
      const g=new T.SphereGeometry(1,10,6).scale(r,r*.64,.007)
        .rotateZ(s*.23).translate(s*.037,.002,z);
      const off=p.length/3;
      for(const id of g.index.array)index.push(id+off);
      p.push(...g.attributes.position.array);
      for(let i=0;i<g.attributes.position.count;i++)col.push(...new T.Color(c).toArray());
      g.dispose();
    }
    eyes.setAttribute('position',new T.Float32BufferAttribute(p,3));
    eyes.setAttribute('color',new T.Float32BufferAttribute(col,3));eyes.setIndex(index);
    return {geo,poses,eyes};
  }

  function make(z){
    const row=infectedRow(z);
    const {geo,poses,eyes}=cache[row]??=template(row);
    const group=new T.Group(),mesh=new T.SkinnedMesh(geo,skin),parts={};
    group.add(mesh);
    mesh.name='Infected '+z.kind;
    mesh.castShadow=mesh.receiveShadow=true;
    const bones=[];
    for(const [name,parent,x,y,d] of poses){
      const bone=new T.Bone();
      (parent<0?mesh:bones[parent]).add(bone);
      bone.name=name;bone.position.set(x,y,d);
      parts[name]=bone;bones.push(bone);
    }
    // Positions are already joint-local; the bind-pose inverses are identities.
    mesh.bind(new T.Skeleton(bones,bones.map(()=>new T.Matrix4())),new T.Matrix4());
    mesh.boundingSphere=new T.Sphere(new T.Vector3(0,.85,0),1.62);
    const gaze=new T.Mesh(eyes,shine);parts.head.add(gaze);
    mesh.scale.setScalar((z.h||1.84)/[1.737,1.71,1.71,1.586,1.702,1.77][row]);
    states.set(group,{mesh,parts,gaze,row});
    animate(group,z,z.age||0);
    return group;
  }

  function animate(group,z,t){
    const {mesh,parts:p,gaze,row}=states.get(group);
    const runner=row===3,heavy=row>=4;
    const beat=phase(z,t-(z.dead||0)),wave=Math.sin(beat),cos=Math.cos(beat);
    const hit=clamp((z.hit||0)/.15),stun=clamp((z.stun||0)*6);
    const death=clamp((z.dead||0)/.75),collapse=1-(1-death)**2;
    const gait=clamp((z.speed??1)*1.4)*(1-stun)*(1-collapse);
    const impact=row===5?1.22:.87;
    const lunge=z.attack>0?clamp(1-Math.abs(z.attack-impact)*4.5):0;
    const twitch=Math.sin(beat*3.5+row);
    const lean=(runner?.53:heavy?.27:.21)+.048*cos+.21*lunge-.33*hit;
    const stagger=z.id%2?1:-1;
    mesh.material=hit>.46?hurt:skin;
    gaze.visible=death<.3;
    p.spine.rotation.set(lean+.25*stun-.26*collapse,-wave*.16*gait+stagger*lunge*.25,
      .072*cos+stagger*(.03+hit*.18));
    p.head.rotation.set(-lean*.74+.065*twitch+.14*hit-.25*collapse,
      .13*wave,.085*stagger+.107*Math.sin(beat*1.5)+hit*.22);
    p.jaw.rotation.x=.07+.09*cos+.32*lunge+.17*hit;
    const fall=collapse*collapse*(3-2*collapse), roll=-1.575*fall;
    let support=0;
    for(const s of sides){
      const move=s*wave*gait, swing=s*cos*gait;
      const trailing=Math.max(0,swing);
      const knee=.134+(runner?1.29:.68)*trailing+.12*gait+.3*collapse;
      const thigh=(runner?.74:heavy?.37:.46)*move-.54*knee;
      const femur=thigh-.13*collapse+roll,foot=femur+knee;
      support=Math.max(support,.43*Math.cos(femur)+.509*Math.cos(foot)+
                       Math.max(.193*Math.sin(foot),-.094*Math.sin(foot)));
      p['thigh'+s].rotation.set(thigh-.13*collapse,.102*s,s*(.077+collapse*.18));
      p['shin'+s].rotation.x=knee;
      const reaching=s===stagger?1:0;
      const pitch=runner?-.37-move*.86:heavy?-.49-move*.54:-.49-.34*reaching-.28*move;
      const strike=clamp(lunge+.14*hit);
      p['arm'+s].rotation.set((pitch-lean)*(1-strike)-1.71*strike+.73*collapse,
        s*(.03-.19*strike),s*(.206+.113*cos+.19*collapse));
      p['elbow'+s].rotation.set(-(runner?.85:.36+.13*twitch)*(1-strike)-.124,
        -s*.065,s*(.08+.12*swing));
    }
    // Let the pelvis fall back, then settle the shoulders onto the road.
    p.pelvis.position.set(.034*wave*gait+stagger*fall*.14,
      Math.max(support,.202*fall),-.83*Math.sin(-roll));
    p.pelvis.rotation.set(roll,.15*wave*gait,stagger*.082*fall);
  }
  function dispose(group){
    states.get(group)?.mesh.skeleton.dispose();
    states.delete(group);
  }
  return {make,animate,dispose};
}
