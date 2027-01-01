// Daylight and the last light after sunset. Work in linear RGB, including
// the emissive windows. The sun direction is inherited from the map build.
function rideLighting(){
  const sunlit=new T.Color('#ffe0b6'),afterglow=new T.Color('#ffc886');
  const noon=new T.Color('#eedfca'),dusk=new T.Color('#857a94');
  const upper=new T.Color('#e0edff'), nightUpper=new T.Color('#a6bff6');
  const bounce=new T.Color('#dfc7aa'),nightBounce=new T.Color('#7c6589');
  const leaves=new T.Color('#ffffff'),nightLeaves=new T.Color('#475974');
  const blue=new T.Color('#1e324e'),water=new T.Color('#538497');
  const moonDirection=new T.Vector3(.83,.242,-.24).normalize();
  sky.material.uniforms.strength={value:1};
  sky.material.uniforms.moon={value:moonDirection};
  sky.material.vertexShader=`
    varying vec2 v;
    varying vec3 eyeRay;
    void main(){
      v=uv;
      eyeRay=mat3(modelMatrix)*position;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`;
  sky.material.fragmentShader=`
    varying vec2 v;
    varying vec3 eyeRay;
    uniform sampler2D panorama;
    uniform vec3 haze,moon;
    uniform float strength;
    void main(){
      vec3 ray=normalize(eyeRay);
      float y=max(0.,ray.y);
      vec3 tex=texture2D(panorama,vec2(v.x,clamp(.5+(v.y-.5)*1.34,.02,.997))).rgb;
      vec3 day=mix(haze,tex*1.28,smoothstep(-.01,.39,y));
      vec3 blue=mix(vec3(.103,.173,.347),vec3(.002,.006,.036),pow(y,.55));
      float cloud=dot(tex,vec3(.2126,.7152,.0722));
      blue*=.73+.63*cloud;
      float distanceToMoon=distance(ray,moon);
      blue+=vec3(.42,.50,.66)*exp(-distanceToMoon*18.);
      blue+=vec3(.96,.91,.72)*(1.-smoothstep(.018,.0195,distanceToMoon));
      float west=pow(max(-ray.x,0.),4.);
      blue+=vec3(.90,.24,.048)*exp(-8.*y)*(.15+.85*west)*(1.17-cloud*.5);
      blue=mix(haze,blue,smoothstep(0.,.16,y));
      gl_FragColor=vec4(mix(blue,day,strength),1.);
      #include <colorspace_fragment>
    }`;
  const halo=document.createElement('canvas');halo.width=halo.height=128;
  const ctx=halo.getContext('2d'),glow=ctx.createRadialGradient(64,64,0,64,64,64);
  glow.addColorStop(0,'#ffecdb');glow.addColorStop(.16,'#ff4f36c0');
  glow.addColorStop(.4,'#f5241840');glow.addColorStop(1,'#d9171200');
  ctx.fillStyle=glow;ctx.fillRect(0,0,128,128);
  const tail=new T.Sprite(new T.SpriteMaterial({map:new T.CanvasTexture(halo),transparent:true,
    blending:T.AdditiveBlending,depthWrite:false,toneMapped:false}));
  tail.position.set(-.526,.844,0);tail.scale.set(.26,.26,1);
  bike.add(tail);
  const beam=new T.SpotLight(0xffefca,0,23,.42,.8,1.6);
  beam.position.set(.61,.94,0);
  beam.target.position.set(6.5,0,0);
  // Spill from the bike lamp is centred on the rider in first-person too.
  const mount=new T.Group();
  mount.add(beam,beam.target);
  scene.add(mount);
  return (v)=>{
    mount.position.copy(state.pos);mount.rotation.y=state.heading;
    beam.intensity=state.mode==='ride'?68*(1-v):0;
    tail.material.opacity=.18+.82*(1-v);
    HAZE.copy(dusk).lerp(noon,v);scene.fog.color.copy(HAZE);
    sky.material.uniforms.strength.value=v;
    sun.color.copy(afterglow).lerp(sunlit,v);sun.intensity=.34+3.18*v;
    ambient.color.copy(nightUpper).lerp(upper,v);
    ambient.groundColor.copy(nightBounce).lerp(bounce,v);
    ambient.intensity=1.04+.42*v;
    waterMat.color.copy(blue).lerp(water,v);
    if(groves.length)groves[0].material.color.copy(nightLeaves).lerp(leaves,v);
    for(const mat of facadeMats)mat.emissiveIntensity=1.32*(1-v);
    renderer.toneMappingExposure=1.02+.08*v;
  };
}
