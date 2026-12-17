const $ = selector => document.querySelector(selector);
const api = window.kivox;
const defaults = {theme:'Тёмное',wall:'Тихий перевал',glass:'Жидкое',engine:'Яндекс',x:1,y:1};
let prefs = {...defaults};
try { Object.assign(prefs,JSON.parse(localStorage.getItem('kivox.appearance'))); } catch {}
let activeTab, lastWall, drag;
const controls = $('#preferences').elements;
function appearance() {
  document.body.classList.toggle('light',prefs.theme==='Светлое');
  document.body.classList.toggle('matte',prefs.glass==='Матовое');
  $('#caption').textContent=prefs.wall;
  for(const key of Object.keys(defaults)) controls[key].value=prefs[key];
  $('#searchEngine').value=prefs.engine;
  const clock=$('#clock');
  clock.style.setProperty('--sx',prefs.x);
  clock.style.setProperty('--sy',prefs.y);
  clock.style.marginBlock=(Math.max(0,prefs.y-1)*3.1)+'em';
  if(lastWall!==prefs.wall){paintLandscape(prefs.wall);lastWall=prefs.wall;}
}
function save(changes) {
  Object.assign(prefs,changes);
  localStorage.setItem('kivox.appearance',JSON.stringify(prefs));
  appearance();
}
function stretch(x,y) {save({x:Math.min(1.45,Math.max(.7,x)),y:Math.min(1.65,Math.max(.65,y))});}
const handle=$('#stretch');
handle.onpointerdown=e=>{drag=[e.clientX,e.clientY,prefs.x,prefs.y];handle.setPointerCapture(e.pointerId);};
handle.onpointermove=e=>{if(drag)stretch(drag[2]+(e.clientX-drag[0])/145,drag[3]+(e.clientY-drag[1])/90);};
handle.onlostpointercapture=()=>drag=null;
handle.onkeydown=e=>{
  const d={ArrowLeft:[-.05,0],ArrowRight:[.05,0],ArrowDown:[0,.05],ArrowUp:[0,-.05]}[e.key];
  if(d){e.preventDefault();stretch(prefs.x+d[0],prefs.y+d[1]);}
};
$('#preferences').oninput=e=>{
  const {name,value,type}=e.target;save({[name]:type==='range'?Number(value):value});
};
$('#searchEngine').onchange=e=>save({engine:e.target.value});
function openSettings(){api.action('overlay',true);$('dialog').showModal();}
$('#custom').onclick=$('#settings').onclick=openSettings;
$('#dismiss').onclick=()=>$('dialog').close();
$('dialog').onclose=()=>api.action('overlay',false);
function visit(text,searchOnly=false){api.action('visit',{text,engine:prefs.engine,searchOnly});}
$('#urlform').onsubmit=e=>{e.preventDefault();visit($('#url').value);$('#url').blur();};
$('#search').onsubmit=e=>{e.preventDefault();visit($('#query').value,true);$('#query').value='';};
for(const btn of document.querySelectorAll('[data-site]'))btn.onclick=()=>visit(btn.dataset.site);
for(const name of ['new','back','forward','reload','home'])$('#'+name).onclick=()=>api.action(name);
$('#retry').onclick=()=>api.action('reload');
api.onAddress(()=>{$('#url').focus();$('#url').select();});
api.onTabs(tabs=>{
  const active=tabs.find(t=>t.active);if(!active)return;
  if(document.activeElement!==$('#url')||activeTab!==active.id)$('#url').value=active.url;
  activeTab=active.id; $('#back').disabled=!active.back;$('#forward').disabled=!active.forward;
  $('#failure').hidden=!active.error;$('#failure p').textContent=active.error||'';
  const list=$('#tabs');list.replaceChildren();
  for(const tab of tabs){
    const row=document.createElement('div');row.className='tab'+(tab.active?' active':'');
    const label=document.createElement('button');label.textContent=tab.title;label.title=tab.title;
    label.onclick=()=>api.action('select',tab.id);
    const close=document.createElement('button');close.textContent='×';close.title='Закрыть вкладку';
    close.onclick=()=>api.action('close',tab.id);row.append(label,close);list.append(row);
    if(tab.active)row.scrollIntoView({block:'nearest',inline:'nearest'});
  }
});
function tick(){
  const now=new Date();
  $('time').textContent=now.toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'});
  $('#date').textContent=now.toLocaleDateString('ru',{weekday:'long',day:'numeric',month:'long'});
}
appearance();tick();setInterval(tick,1000);
new ResizeObserver(()=>paintLandscape(prefs.wall)).observe($('main'));
api.action('state');
