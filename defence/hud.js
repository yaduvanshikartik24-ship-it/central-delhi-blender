// The two renderers share sight projection, VFX, contact markers and radar.
import {target} from './sim.js';
const tau=Math.PI*2;
const clamp=(a,b,c)=>Math.max(b,Math.min(c,a));
const aqua='#83fff5',orange='#ffb651',red='#ff7250',ink='#061828da';
const $=id=>document.getElementById(id);
function text(el,value){if(el.textContent!==value)el.textContent=value}
function bar(id,value){
  const n=clamp(Math.ceil(value),0,100);
  text($(id).querySelector('b'),n+'%');
  const el=$(id).querySelector('i');
  if(el.style.width===n+'%')return;
  el.style.width=n+'%';el.style.backgroundColor=n<30?'#ff7250':'';
}

export function display(canvas,map){
  const ctx=canvas.getContext('2d'),trails=new Map();
  const overview=document.createElement('canvas');
  overview.width=overview.height=1024;
  overview.getContext('2d').drawImage(map,0,0,1024,1024);
  let before=0;
  const label=(str,x,y,col,fs=12)=>{
    ctx.font='bold '+fs+'px system-ui,sans-serif';
    ctx.fillStyle=col;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(str,x,y);
  };
  function line(x,y,u,v,color,w=1.4){
    ctx.strokeStyle=color;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  function disc(x,y,r,color,fill=true,lw=1.25){
    ctx.beginPath();ctx.arc(x,y,r,0,tau);
    if(fill){ctx.fillStyle=color;ctx.fill()}else{ctx.strokeStyle=color;ctx.lineWidth=lw;ctx.stroke()}
  }
  function glow(x,y,r,c,mid,end){
    const g=ctx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,c);g.addColorStop(.37,mid);g.addColorStop(1,end);
    ctx.fillStyle=g;ctx.fillRect(x-r,y-r,r*2,r*2);
  }
  function radar(s,v,u,touch){
    const air=s.mode==='air';
    if(touch&&!air&&v.h<520)return;
    const r=touch?Math.min(47,v.w*.118):Math.min(84,v.w*.068),scale=r/(air?1750:112);
    const x=v.w-r-(touch?15:28),y=touch?72+r:v.h-45-r;
    ctx.save();ctx.translate(x,y);
    disc(0,0,r,ink);ctx.clip();
    ctx.save();ctx.rotate(-v.a);ctx.scale(scale,scale);
    ctx.globalAlpha=.32;ctx.drawImage(overview,-u.x-6200,-u.z-6200,12400,12400);
    ctx.globalAlpha=1;
    for(const e of [s.base,...s.units]){
      if(e===u||e.hp<=0||(e.kind&&e.kind!==u.kind))continue;
      const dx=e.x-u.x,dz=e.z-u.z;
      if(e===s.base){
        ctx.strokeStyle=aqua;ctx.lineWidth=1.5/scale;ctx.strokeRect(dx-4/scale,dz-4/scale,8/scale,8/scale);
      }else disc(dx,dz,(e.team==='in'?2.1:3.6)/scale,e.team==='in'?aqua:red);
    }
    ctx.restore();
    const tint='#c8ebff55';
    disc(0,0,r*.55,tint,false);
    line(0,0,r*.5,-r*.86,tint);line(0,0,-r*.5,-r*.86,tint);
    const a=s.time*1.55;
    line(0,0,r*Math.cos(a),r*Math.sin(a),'#bcfff873',1.2);
    ctx.fillStyle='white';ctx.beginPath();ctx.moveTo(0,-7);ctx.lineTo(5,6);ctx.lineTo(0,3);ctx.lineTo(-5,6);ctx.fill();
    ctx.restore();disc(x,y,r,'#ccf0fcad',false);
  }
  function effects(s,v){
    const {project:p,w,h,f}=v;
    if(s.time<before)trails.clear();
    before=s.time;
    for(const [u,path] of trails){
      if(!s.units.includes(u))trails.delete(u);
      else if(path.length>45)path.shift();
    }
    for(const u of s.units){
      if(u.kind!=='jet'||u.hp<=0)continue;
      if(!trails.has(u))trails.set(u,[]);
      const path=trails.get(u);
      if(!path.length||s.time-path.at(-1).t>.045){
        path.push({x:u.x,y:u.y,z:u.z,t:s.time});
      }
      if(s.mode!=='air'||u===s.jet)continue;
      let prev;
      for(const q of path){
        const a=p(q.x,q.y,q.z);
        if(prev&&a.z>2&&prev.z>2){
          ctx.globalAlpha=.55*clamp(1-(s.time-q.t)/2,0,1);
          line(prev.x,prev.y,a.x,a.y,'#fff9e7',clamp(1+f*1.7/a.z,1,9));
        }
        prev=a;
      }
      ctx.globalAlpha=1;
    }
    ctx.lineCap='round';
    for(const b of s.shots){
      const a=p(b.px,b.py,b.pz),e=p(b.x,b.y,b.z);
      if(Math.min(a.z,e.z)<.45)continue;
      const c=b.team==='in'?(b.heavy?aqua:'#ffca5f'):'#ff5133';
      line(a.x,a.y,e.x,e.y,c+'70',b.heavy?8:4);
      line(a.x,a.y,e.x,e.y,c,b.heavy?4:2);
      line(a.x,a.y,e.x,e.y,'#ffffe4',1.2);
      if(b.heavy)glow(e.x,e.y,14,'#ffffeb',c+'b0',c+'00');
    }
    for(const e of s.fx){
      const a=p(e.x,e.y,e.z),t=e.age/e.life;
      if(a.z<.2)continue;
      const k=clamp(e.size*f/a.z,4,h*.42),r=k*(.22+Math.sqrt(t));
      if(a.x<-r*2||a.x>w+r*2||a.y<-r*2||a.y>h+r*2)continue;
      ctx.globalAlpha=1-t;
      if(e.kind==='shield'){
        disc(a.x,a.y,r,'#69eeff',false,3);disc(a.x,a.y,r*.94,'#adffff',false);
      }else if(e.kind==='smoke'){
        glow(a.x,a.y-t*k,r,'#343544c9','#514e5075','#60555000');
      }else{
        if(e.kind==='blast')for(let i=0;i<8;i++){
          const x=a.x+k*t*Math.sin(i*17),y=a.y+k*t*(Math.cos(i*47)-.45);
          glow(x,y,r*.68,'#4b4445de','#634c44bc','#76584300');
        }
        glow(a.x,a.y,r*1.38,'#fffff1','#ff892cce','#ff422300');
        for(let i=0;i<15;i++){
          const dx=Math.sin(i*53)*r,dy=Math.cos(i*53)*r;
          line(a.x+dx*.57,a.y+dy*.57,a.x+dx,a.y+dy,'#ffec9d',2);
        }
      }
      ctx.globalAlpha=1;
    }
    if(s.hurtFlash>0){
      const fade=ctx.createRadialGradient(w/2,h/2,h*.22,w/2,h/2,Math.max(h,w)*.61);
      fade.addColorStop(0,'#fa260000');fade.addColorStop(1,'#ff3402cd');ctx.globalAlpha=s.hurtFlash*3.8;
      ctx.fillStyle=fade;ctx.fillRect(0,0,w,h);ctx.globalAlpha=1;
    }
  }
  function draw(s,v){
    const {w,h,f,project:p}=v;
    const air=s.mode==='air',u=air?s.jet:s.soldier,foe=target(s),touch=w<=870||matchMedia('(pointer:coarse)').matches;
    ctx.setTransform(canvas.width/w,0,0,canvas.height/h,0,0);
    ctx.clearRect(0,0,w,h);
    effects(s,v);
    ctx.save();ctx.shadowColor='#021627d9';ctx.shadowBlur=4;
    for(const e of s.units){
      if(e===u||e.hp<=0||e.kind!==u.kind)continue;
      const ally=e.team==='in',jet=e.kind==='jet';
      const m=p(e.x,e.y+(jet?0:1.1),e.z),main=e===foe;
      const col=ally?aqua:main&&s.locked?'#ffdf79':red;
      const x=m.x,y=m.y;
      if(m.z<.8||x<24||x>w-24||y<45||y>h-25){
        if(!main)continue;
        const theta=Math.atan2(e.x-u.x,u.z-e.z)-u.a;
        const sign=Math.sign(Math.sin(theta))||1;
        const X=w*.5+sign*w*.38,Y=h*.46;
        ctx.save();ctx.translate(X,Y);ctx.scale(sign,1);
        line(-8,-10,5,0,col,4);line(-8,10,5,0,col,4);ctx.restore();
        label('TURN',X,Y+23,'white',11);
        continue;
      }
      const size=clamp((jet?7:1.08)*f/m.z,main?15:8,h*.25);
      if(main){
        const distance=Math.round(Math.hypot(e.x-u.x,e.y-u.y,e.z-u.z));
        for(const sx of [-1,1])for(const sy of [-1,1]){
          const X=x+sx*size,Y=y+sy*size,k=Math.min(11,size*.45);
          line(X,Y,X-sx*k,Y,col,2);line(X,Y,X,Y-sy*k,col,2);
        }
        const L=Math.max(56,size);
        ctx.fillStyle=ink;ctx.fillRect(x-L/2,y-size-8,L,4);
        ctx.fillStyle=col;ctx.fillRect(x-L/2,y-size-8,L*e.hp/e.maxHp,4);
        label((s.locked?'LOCK  ':'PK  ')+distance+' m',x,y-size-20,col,12);
        if(s.hitFlash>0)for(const i of [-1,1])for(const j of [-1,1])line(x+5*i,y+5*j,x+9*i,y+9*j,'white',2);
      }else{
        const rise=(jet?size*.48:size)+10;
        line(x-4,y-rise,x,y-rise+3,col,2);line(x+4,y-rise,x,y-rise+3,col,2);
      }
    }
    if(!foe&&u.hp>0){
      const x=w/2,y=air?v.horizon:h*.48;
      disc(x,y,11,'#ffffffa1',false);disc(x,y,1.8,'#ffffffbd');
    }
    if(s.combo>1&&s.comboTime>0)label('×'+s.combo+'   STREAK',w*.5,h*.295,orange,15);
    if(!touch&&air){
      const x=w*.125,y=h*.53;
      for(const sign of [-1,1]){
        const z=sign===-1?x:w-x;
        for(let k=-4;k<=4;k++)if(k)line(z-6,y+k*11,z+(k%2===0?9:3),y+k*11,'#ddffffac',1.3);
        ctx.fillStyle=ink;ctx.fillRect(z-36,y-9,72,18);
        label(sign<0?Math.round(u.speed*3.6)+' KM/H':Math.round(u.y)+' M',z,y,aqua,12);
      }
    }
    ctx.restore();radar(s,v,u,touch);
    bar('shield',s.shield);bar('unit',100*u.hp/u.maxHp);
    text($('unit').querySelector('small'),air?'Fighter':'Infantry');
    text($('wave').querySelector('small'),'Wave '+s.wave+' / 3');
    text($('score'),String(s.score).padStart(6,'0'));
    const enemies=s.units.filter(e=>e.team==='pk'&&e.hp>0),other=enemies.filter(e=>e.kind!==u.kind).length;
    const jets=enemies.filter(e=>e.kind==='jet').length;
    text($('contacts'),jets+' Air  ·  '+(enemies.length-jets)+' Ground');
    text($('keys').querySelector('b'),air?'Fly':'Move');
    const ability=air?'Sky pulse':'Rally';
    text($('ability').querySelector('span'),u.special>0?ability+' '+Math.ceil(u.special)+'s':ability);
    $('ability').classList.toggle('ready',!u.special);
    text($('swap').querySelector('span'),(air?'Ground':'Air')+(other?' · '+other:''));
    let msg=s.messageUntil>s.time?s.message:'';
    if(s.intermission)msg='Wave clear  ·  Next wave in '+Math.ceil(s.intermission);
    else if(u.respawn)msg='Returning in '+Math.ceil(u.respawn)+'s  ·  Switch roles';
    else if(!msg&&!foe&&other)msg=touch?'Switch to '+(air?'ground':'air'):'Press Q  ·  '+(air?'Ground':'Air')+' support needed';
    else if(!msg&&s.time<7&&s.score===0)msg=touch?'Hold fire when locked':'Hold space to fire';
    text($('radio'),msg);
  }
  return draw;
}
