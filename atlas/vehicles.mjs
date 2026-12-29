const size=76, sprites=new Map();
const ink='#10283c', glass='#17425d', pearl='#fff9e9', ice='#b0d1db', red='#f35139', gold='#ffb531';

function paint(ctx,mode){
 const path=(d,fill,stroke,width=1)=>{
  const p=new Path2D(d);
  if(fill){ctx.fillStyle=fill;ctx.fill(p);}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke(p);}
 };
 const rect=(x,y,w,h,r,fill)=>{
  ctx.beginPath();ctx.roundRect(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();
 };
 const sides=draw=>{
  ctx.save();draw();ctx.scale(1,-1);draw();ctx.restore();
 };
 const metal=radius=>{
  const g=ctx.createLinearGradient(0,-radius,0,radius);
  g.addColorStop(0,'#e1f3fc');g.addColorStop(.28,'#fffefa');g.addColorStop(.54,pearl);
  g.addColorStop(.88,'#b4d2df');g.addColorStop(1,'#7f9eae');
  return g;
 };
 ctx.lineJoin='round';ctx.lineCap='round';
 if(mode==='plane'){
  sides(()=>{
   path('M7 -2L-6 -20L-9 -22L-11 -22L-4 -5L-6 -2Z',metal(22),ink,1.3);
   path('M1 -4L-8 -19L-5 -11L-3 -4Z','#a6c3d6');
   path('M-6 -20L-9 -22L-11 -22L-10 -19Z',red);
   path('M-14 -1L-20 -9L-23 -9L-20 -1Z',ice,ink,1.3);
   path('M-20 -9L-23 -9L-22 -6L-18 -6Z',red);
   rect(-2,-12,8,4,1.7,ink);
   rect(-1.6,-11.6,7,3.2,1.2,pearl);
   rect(3.5,-11.6,1.7,3.2,.7,'#1685a2');
  });
  path('M-22 0 Q-17 -3.2 -9 -3.6 L14 -3.6 C20 -3.6 24 -1.6 24 0 S20 3.6 14 3.6 L-9 3.6 Q-17 3.2 -22 0Z',metal(4),ink,1.2);
  path('M16 -2.6Q19.5 0 16 2.6L18.6 2Q21 0 18.6 -2Z',glass);
  path('M-22 0L-15 -2.3L-9 0L-15 2.3Z',red);
  rect(-22,-.6,10,1.2,.5,pearl);
  for(let x=2;x<14;x+=2.5)rect(x,1.5,1.25,1.1,.4,glass);
 }else if(mode==='ferry'){
  sides(()=>{
   path('M15 -6Q-3 -12 -36 -15L-20 -11L-30 -10L0 -8Z','#abfbff78');
   path('M6 -8Q-4 -12 -25 -13',null,'#e6ffffbe',1);
  });
  path('M-18 -9H6Q16 -8 23 0Q16 8 6 9H-18Q-22 0 -18 -9Z',metal(9),ink,1.5);
  path('M-17 -7H6L18 0L6 7H-17Z','#137d97');
  path('M11 -4L18 0L11 4Z',pearl);
  rect(-15,-6,25,12,4,pearl);
  rect(-13,-4.5,20,9,3,glass);
  rect(-11,-3.5,14,7,1.5,ice);
  rect(-9,-3,6,6,1,red);
  rect(-8,-2,2,4,1,ink);
  rect(0,-3.5,2,7,.6,pearl);
  sides(()=>rect(-16,-9,16,1.7,.7,gold));
 }else if(['highspeed','emu','shinkansen','metro','train'].includes(mode)){
  const fast=mode==='highspeed'||mode==='emu'||mode==='shinkansen';
  const stripe={highspeed:red,emu:'#3865bb',shinkansen:'#137abd',train:'#188777',metro:gold}[mode];
  const nose=mode==='shinkansen'?24:fast?22:20;
  rect(-18,-5,22,10,2,ink);
  rect(-22,-7,14,14,2.4,ink);
  rect(-21,-6,12,12,1.6,metal(6));
  path(fast?'M-6 -6.5H7Q14 -6.5 '+nose+' -1.7V1.7Q14 6.5 7 6.5H-6Z':
   'M-6 -7H15Q20 -7 20 -3V3Q20 7 15 7H-6Z',metal(7),ink,1.5);
  sides(()=>{
   rect(-21,-5.7,12,1.8,.5,stripe);
   rect(-5.4,-5.7,fast?13:19,1.8,.5,stripe);
   if(fast)path('M7 -5.7Q13 -5.2 19 -1.7L7 -3.9Z',stripe);
   for(let x=-4;x<6;x+=3.8)rect(x,-3.7,2.5,1.4,.4,glass);
   for(let x=-20;x<-10;x+=3.8)rect(x,-3.7,2.5,1.4,.4,glass);
   rect(nose-4,fast?-2.3:-5,2.5,1.6,.6,gold);
  });
  path(fast?'M7 -3.8Q15 -3 15 0T7 3.8Z':'M12 -4.8H15Q18 0 15 4.8H12Z',glass,pearl,.6);
  if(!fast){
   rect(-17,-2,6,4,.8,'#7896a7');
   rect(-2,-2,8,4,.8,'#7896a7');
   for(let i=0;i<3;i++)rect(i*2,-1.7,.8,3.4,.2,ice);
  }
 }else if(mode==='bus'){
  rect(-21,-9,42,18,4,ink);rect(-20,-8,40,16,3,metal(8));
  rect(-18,-7,34,14,2,'#1479aa');
  rect(-15,-5,25,10,1,pearl);rect(-13,-3,9,6,1,ice);
  rect(13,-6,5,12,2,glass);
  sides(()=>{rect(17,-10,2,4,1,ink);rect(-20,-6,3,3,1,red);});
 }else if(mode==='car'){
  sides(()=>{
   rect(-14,-9,7,4,1.7,ink);rect(7,-9,7,4,1.7,ink);
   rect(4,-11,3,5,1.4,pearl);
  });
  path('M-16 -8H12Q19 -8 19 -3V3Q19 8 12 8H-16Q-19 8 -19 4V-4Q-19 -8 -16 -8Z',metal(8),ink,1.3);
  path('M-14 -6L6 -6Q13 0 6 6H-14Q-16 0 -14 -6Z',glass);
  rect(-9,-4.5,12,9,2,pearl);
  rect(-7,-3.5,8,7,1.4,'#249ab3');
  sides(()=>{
   rect(-18,-6,3,4,1,red);rect(15,-6,3,3,1,gold);
   path('M4 -5L7 -4L9 -1Z','#8cdbe2');
  });
 }else if(mode==='walk'){
  for(const sign of [-1,1]){
   ctx.save();ctx.translate(sign*6,sign*5);ctx.scale(1,sign);ctx.rotate(.2);
   path('M-3 -3Q0 -5 5 -4C13 -2 9 5 4 5L-3 3Z',pearl,ink);
   path('M-5 -3V3Q-11 5 -11 0T-5 -3Z',gold,ink);ctx.restore();
  }
 }else{
  rect(-7,-7,14,14,7,ink);rect(-5,-5,10,10,5,gold);rect(-2,-2,4,4,2,pearl);
 }
}

function sprite(mode){
 const scale=3;
 const image=document.createElement('canvas');
 image.width=image.height=size*scale;
 const paintLayer=image.cloneNode();
 const surface=paintLayer.getContext('2d');
 surface.scale(scale,scale);
 surface.translate(size/2,size/2);
 paint(surface,mode);
 const layer=image.getContext('2d');
 layer.shadowColor='rgba(0,8,24,.75)';
 layer.shadowBlur=scale*4;
 layer.shadowOffsetY=scale*2;
 layer.drawImage(paintLayer,0,0);
 return image;
}

export function drawVehicle(ctx,mode,x,y,angle,factor=1){
 if(!sprites.has(mode))sprites.set(mode,sprite(mode));
 ctx.save();
 ctx.translate(x,y);
 ctx.rotate(angle);
 ctx.scale(factor,factor);
 ctx.drawImage(sprites.get(mode),-size/2,-size/2,size,size);
 ctx.restore();
}
