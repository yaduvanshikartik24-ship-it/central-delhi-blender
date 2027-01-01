// Low-power chase view. Bake the rider's jersey, arms and helmet once.
// The crank, joints, pedals and separate near wheel move in local coordinates.
function drawRider2D(g, x, y, height, dt) {
  if (!(height > 0)) return;
  const rider = drawRider2D.cache ??= { phase: -.7, roll: 0, time: 0, paths: new Map() };
  const tau = 2*Math.PI, speed = state.v, effort = Math.min(1,Math.abs(speed)/7);
  rider.phase = (rider.phase - Math.sign(speed)*Math.min(11, Math.abs(speed)*1.08)*dt)%tau;
  rider.roll = (rider.roll + speed*dt/.344)%tau;
  rider.time += dt;
  const cream = '#fff6d9', ink = '#10212a', teal = '#078981', saffron = '#ff821a';
  const side = [-1,1], sin = Math.sin(rider.phase), cos = Math.cos(rider.phase);
  let c = g;
  function shape(fill, d) {
    c.fillStyle = fill;
    if (!rider.paths.has(d)) rider.paths.set(d,new Path2D(d));
    c.fill(rider.paths.get(d));
  }
  function line(color, width, x1, y1, x2, y2) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath(); c.moveTo(x1,y1); c.lineTo(x2,y2); c.stroke();
  }
  function oval(fill, x, y, w, h) {
    c.fillStyle = fill;
    c.beginPath(); c.ellipse(x,y,w,h,0,0,tau); c.fill();
  }
  function ramp(left,right,...colors) {
    const grad = c.createLinearGradient(left,0,right,0);
    colors.forEach((color,i)=>grad.addColorStop(i/(colors.length-1),color));
    return grad;
  }
  if (!rider.body) {
    const body = document.createElement('canvas');
    body.width = 256; body.height = 336;
    c = body.getContext('2d');
    c.scale(2,2); c.translate(64,0); c.lineCap='round';
    // Drops, gloved hands, bare forearms and banded raglan sleeves.
    line('#172c34',5,-44,124,44,124);
    for (const s of side) {
      c.save(); c.scale(s,1);
      shape(ink,'M 37 117 C 44 115 48 117 49 123 Q 50 130 46 131 L 45 139 Q 43 142 39 138 L 40 128 Z');
      line('#617580',1.9,47,129,46,137);
      shape(ramp(33,53,'#582719','#ae5331','#cd7140','#f59b60'),
        'M 35 83 L 49 78 C 54 92 56 98 53 106 L 47 121 L 38 120 L 42 101 Z');
      shape('#02373d','M 37 114 L 50 117 L 46 128 L 37 127 Z');
      line(teal,2,40,116,48,118);
      shape(ramp(30,54,'#a3360d','#e9510c','#ff8f1e','#ffcb67'),
        'M 21 47 Q 42 47 46 57 L 53 82 Q 46 89 34 89 L 26 72 Z');
      shape('#004046','M 33 80 Q 45 80 51 75 L 54 84 Q 47 89 34 90 Z');
      shape(cream,'M 33 77 Q 44 77 51 72 L 52 75 Q 45 80 33 80 Z');
      c.restore();
    }
    shape(ramp(-37,37,'#ab3704','#ff7414','#ff9a20','#ff8011','#dc550a'),
      'M -11 38 Q -18 43 -32 49 C -47 59 -31 79 -30 92 L -31 126 Q 0 118 31 126 L 30 92 C 31 79 47 59 32 49 Q 18 43 11 38 Z');
    for (const s of side) {
      c.save(); c.scale(s,1);
      shape('#ffd762','M 9 43 Q 29 45 37 54 L 34 54 Q 29 49 9 46 Z');
      shape('#bd400c','M 34 67 L 27 91 L 27 113 L 31 119 L 31 93 Z');
      shape('#db4e0e','M 27 94 L 12 100 L 27 98 L 26 102 L 4 107 L 28 105 Z');
      c.restore();
    }
    shape('#ffd049','M -31 107 Q 0 98 31 107 L 31 113 Q 0 106 -31 113 Z');
    shape(cream,'M -31 112 Q 0 105 31 112 L 31 119 Q 0 112 -31 119 Z');
    shape('#043d42','M -31 117 Q 0 110 31 117 L 33 130 Q 0 119 -33 130 Z');
    shape('#00555a','M -16 42 Q 0 49 16 42 L 13 38 L -13 38 Z');
    c.fillStyle='#c84614'; c.fillRect(-21,59,43,30);
    c.fillStyle=cream; c.fillRect(-21,58,42,29);
    c.fillStyle='#003a41'; c.fillRect(-21,58,42,8);
    c.textAlign='center'; c.fillStyle=cream; c.font='bold 5.5px sans-serif';
    c.fillText('RIDE DELHI',0,64,37);
    c.fillStyle=ink; c.font='italic 900 22px sans-serif'; c.fillText('01',-1,85,34);
    // Vent channels and reflective trim on the helmet.
    shape(ramp(-14,14,'#8b3e1d','#c46c3a','#844022'),
      'M -13 28 L 13 28 L 12 42 Q 0 47 -12 42 Z');
    oval('#342423',0,26,16,12);
    for (const s of side) {
      oval('#bd6439',s*16,29,3,5);
      line(ink,2,18*s,23,14*s,36);
    }
    shape(ink,'M -23 22 L 23 22 L 18 31 Q 0 35 -18 31 Z');
    shape(ramp(-24,24,'#c8bcaa',cream,'#fffef3','#f3e2c1','#b1b6ad'),
      'M -23 25 C -26 9 -16 0 0 0 C 16 0 26 9 23 25 Q 0 31 -23 25 Z');
    for (const s of side) {
      c.save(); c.scale(s,1);
      shape('#004851','M 6 1 Q 14 4 13 21 L 9 23 Q 10 9 6 1');
      shape('#057171','M 14 5 Q 21 10 20 20 L 17 22 Z');
      c.restore();
    }
    shape(saffron,'M -2 0 L 2 0 L 3 22 L 0 25 L -3 22 Z');
    c = g;
    rider.body = body;
  }

  g.save();
  g.translate(x,y); g.scale(height/360,height/360); g.lineCap='round';
  oval('rgba(20,22,28,.17)',0,-20,48,20);
  oval('rgba(12,16,19,.26)',0,-5,19,5);
  // Tilt about the tyre contact patch, keeping the shadow on the road.
  g.rotate(-state.lean); g.translate(0,-360);
  const sway = effort*2.4*sin;
  const bob = effort*1.8*Math.cos(2*rider.phase)+.52*Math.sin(rider.time*2.8);
  line(ink,7,0,125,0,271);
  for (const s of side) {
    line(ink,4,4*s,127,11*s,214);
    line(teal,5,3*s,191,10*s,241);
    const ankle = 236-31*s*sin-10*s*cos;
    line('#142932',6,0,248,17*s,ankle+12);
    line('#7c9193',2,1,247,17*s,ankle+11);
    const knee = 177-19*s*sin-13*s*cos;
    g.save(); g.scale(s,1);
    line(ink,6,16,ankle+12,35,ankle+12);
    // The calf compresses in projection as the recovering heel rises.
    g.save(); g.translate(25,knee); g.scale(1,(ankle-knee)/60);
    shape(ramp(-12,11,'#773623','#cd6c3c','#e59056','#a24924'),
      'M -10 0 C -13 24 -6 30 -5 47 L 6 47 C 5 26 16 15 10 0 Z');
    shape(ramp(-9,9,'#a39983',cream,'#fffcf5','#bbb9a9'),
      'M -9 26 Q 0 29 9 26 L 7 61 L -6 61 Z');
    line(saffron,4,-7,30,7,30);
    line('#005e62',3,-7,34,7,34);
    g.restore();
    g.save(); g.translate(25,ankle); g.rotate(.12*s*cos);
    oval(ink,0,11,12,6);
    shape(cream,'M -10 10 Q -11 -4 0 -5 Q 11 -4 10 10 Q 0 14 -10 10 Z');
    oval(saffron,0,5,8,6);
    line('#ffcc55',1.8,-4,3,4,3);
    g.restore();
    line(ramp(14,36,'#893e22','#cf7340','#d87943','#973f20'),20,22,151,25,knee+2);
    const seam = knee-5;
    g.save(); g.translate(23,142); g.scale(1,(seam-142)/41);
    shape(ramp(-16,15,'#071318','#1b2e37','#364755','#15272f'),
      'M -13 -6 L 11 -7 Q 15 8 13 43 Q 1 46 -10 43 Z');
    line(teal,6,-8,41,11,41);
    line(cream,2,-9,37,11,37);
    g.restore(); g.restore();
  }

  for (const s of side) {
    line(ink,5,0,170,12*s,282);
    line(teal,4,2*s,172,12*s,281);
    line('#63d1bb',1,2*s,172,12*s,281);
    line('#15242b',4,0,239,12*s,282);
  }
  // The rear tyre occludes the crank. The hub stays fixed as the tread rolls.
  line('#829391',7,-12,282,12,282);
  for (const s of side) oval('#182832',s*11,282,4,4);
  shape(ramp(-6,6,'#16171b','#303941','#141921','#020c14'),
    'M 0 208 Q 9 208 5 319 L 4 355 Q 0 365 -4 355 L -5 319 Q -9 208 0 208');
  for (let i=0;i<18;++i) {
    const a = rider.roll + i*tau/18;
    if (Math.cos(a)>0) line('#485057',1.15,-3,283+72*Math.sin(a),3,285+72*Math.sin(a));
  }
  oval(ink,0,172,18,7);
  oval('#8b1221',0,180,9,4.6);
  oval('#ff443e',0,179,7.7,3.3);
  line('#ffe3b9',1.6,-4,178,4,178);
  g.translate(sway,bob);
  shape(ramp(-36,36,'#12222b','#2a404d','#192933','#324553','#10232d'),
    'M -30 118 C -44 140 -37 163 -15 166 Q 0 169 15 166 C 37 163 44 140 30 118 Z');
  g.drawImage(rider.body,-64,0,128,168);
  g.restore();
}
