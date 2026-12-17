// Three original panoramic illustrations drawn at the window's native resolution.
const panoramas = {
  'Тихий перевал': ['#679895','#e5c494','#ffdf9e','#90aaa0','#5f8781','#456e67','#315953','#19433c','#112f30'],
  'Медный каньон': ['#ba806d','#f6c995','#ffe1a0','#cd9880','#b77e66','#98644d','#794b3f','#543b33','#352d2c'],
  'Ночной фьорд': ['#20365d','#9c91ae','#f5e1c4','#79859f','#586d91','#485c7b','#354f6a','#263b55','#182a41']
};
function paintLandscape(name) {
  const c=document.querySelector('canvas'), ctx=c.getContext('2d');
  const w=c.clientWidth,h=c.clientHeight,ratio=Math.min(devicePixelRatio,2);
  if (!w || !h) return;
  c.width=w*ratio;c.height=h*ratio;ctx.scale(ratio,ratio);
  const p=panoramas[name]||panoramas['Тихий перевал'];
  let seed=1347;
  const random=()=>((seed=(1664525*seed+1013904223)>>>0)/4294967296);
  const sky=ctx.createLinearGradient(0,0,0,h*.82);
  sky.addColorStop(0,p[0]);sky.addColorStop(1,p[1]);ctx.fillStyle=sky;ctx.fillRect(0,0,w,h);
  const sunX=w*.74,sunY=h*.23,r=Math.min(w,h)*.081;
  const glow=ctx.createRadialGradient(sunX,sunY,r,sunX,sunY,r*3.4);
  glow.addColorStop(0,p[2]+'66');glow.addColorStop(1,p[2]+'00');
  ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
  ctx.fillStyle=p[2];ctx.beginPath();ctx.arc(sunX,sunY,r,0,Math.PI*2);ctx.fill();
  for(let i=0;i<34;i++){
    const x=random()*w,y=random()*h*.46;ctx.fillStyle='#ffefd714';
    ctx.fillRect(x,y,random()*w*.18+8,.7+random()*1.5);
  }
  const rocky=name==='Медный каньон';
  for(let layer=0;layer<6;layer++){
    const phase=layer*1.79+.22, points=[];
    function height(t){
      const basin=Math.sin(t*Math.PI)*(.13+.013*layer);
      let ridge=.09*Math.sin(t*7+phase)+.055*Math.sin(t*13.4+phase*2)+
        .024*Math.sin(t*28+phase)+.009*Math.sin(t*63+phase);
      if(rocky) ridge=Math.round(ridge*56)/56;
      return h*(.30+layer*.088+basin+ridge);
    }
    for(let x=-4;x<=w+4;x+=3) points.push([x,height(x/w)]);
    ctx.fillStyle=p[layer+3];ctx.beginPath();ctx.moveTo(-4,h);
    for(const [x,y] of points)ctx.lineTo(x,y);
    ctx.lineTo(w+5,h);ctx.closePath();ctx.fill();
    if(!rocky && layer>=3){
      const count=Math.floor(w/(6-layer*.6));
      for(let j=0;j<count;j++){
        const x=random()*w,y=height(x/w)+1,th=(2+random()*5)*(layer-1)*h/700;
        ctx.beginPath();ctx.moveTo(x,y-th);ctx.lineTo(x+th*.22,y+3);
        ctx.lineTo(x-th*.23,y+3);ctx.fill();
      }
    }
    for(let j=0;j<7;j++){
      ctx.strokeStyle='#f8eaca10';ctx.lineWidth=.8;ctx.beginPath();
      for(const [x,y] of points)ctx.lineTo(x,y+12+j*4+8*Math.sin(x/w*11+phase+j*.1));
      ctx.stroke();
    }
  }
  for(let i=0;i<w*h/74;i++){
    ctx.fillStyle=i%2?'#ffffff0d':'#081e2312';ctx.fillRect(random()*w,random()*h,1.2,1.2);
  }
}
