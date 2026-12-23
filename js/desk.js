import {themeValue} from './bricks-ui.js';
import {icon,paintIcons} from './tool-icons.js';
import {toolDefinitions} from './tool-config.js';

const el=id=>document.getElementById(id);
const shortList=['merge','split','compress','ocr','images','pdf-docx'];
export const visibleTools=[...toolDefinitions].sort((a,b)=>
  (shortList.includes(a.id)?shortList.indexOf(a.id):shortList.length)-
  (shortList.includes(b.id)?shortList.indexOf(b.id):shortList.length));

export function toolGraphics(tool) {
  const leading=document.createElement('span');
  leading.className='tool-mark';
  leading.append(icon(tool.id));
  return {leading,trailing:icon('chevron')};
}

export function refreshDesk(category,query,count) {
  el('toolCount').textContent=String(count);
  el('resetFilter').hidden=!query && category==='all';
  for(const node of document.querySelectorAll('#deskNav button')) {
    const name=node.dataset.category||'all';
    const current=name===category;
    node.classList.toggle('active',current);
    node.setAttribute('aria-pressed',String(current));
    if (!node.querySelector('canvas')) {
      node.prepend(icon(({edit:'edit-nav',images:'images-nav'})[name]||name));
    }
  }
  paintIcons(el('deskNav'));paintIcons(el('toolGrid'));
}

// Original paper studies. The artwork has no access to document or preview data.
function illustration(side) {
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.className='flow-picture '+side;
  canvas.width=960;canvas.height=702;
  const c=canvas.getContext('2d');
  if(!c)return canvas;
  const ink=themeValue;
  c.scale(3,3);
  c.lineCap=c.lineJoin='round';
  function turn(x,y,rotation,draw){
    c.save();c.translate(x,y);c.rotate(rotation);draw();c.restore();
  }
  function shade(draw,blur=34,y=21) {
    c.save();c.shadowColor=ink('blue-grey-200');c.shadowBlur=blur;c.shadowOffsetY=y;draw();c.restore();
  }
  function round(x,y,w,h,r,fill) {
    c.beginPath();c.roundRect(x,y,w,h,r);c.fillStyle=fill;c.fill();
  }
  function wash(a,b) {
    const g=c.createLinearGradient(-34,-48,32,77);
    g.addColorStop(0,ink(a));g.addColorStop(1,ink(b));return g;
  }
  function path(d,color,w=0) {
    if(w){c.strokeStyle=color;c.lineWidth=w;c.stroke(new Path2D(d));}
    else{c.fillStyle=color;c.fill(new Path2D(d));}
  }
  function page() {
    shade(()=>path('M-45-70H25L56-39V59Q56 70 45 70H-45Q-56 70-56 59V-59Q-56-70-45-70',wash('paper','grey-50')));
    path('M25-70V-49Q25-39 35-39H56Z',wash('blue-50','blue-grey-200'));
  }
  function textRows(widths,y,color) {
    widths.forEach((width,i)=>round(-36,y+i*11,width,4,2,ink(color)));
  }
  function spark(x,y,r,tone) {
    turn(x,y,.09,()=>{c.scale(r,r);path('M0-1Q.1-.1 1 0Q.1.1 0 1Q-.1.1-1 0Q-.1-.1 0-1',ink(tone));});
  }
  c.save();c.setLineDash([3,6]);
  path(side==='left'?'M-5 167Q80 159 64 102C47 58-3 104 83 134S253 200 326 72':
    'M0 138C77 197 267 163 286 87S203 102 328 126',ink('blue-200'),1.6);
  c.restore();
  if(side==='left') {
    turn(129,117,-.31,()=>{
      shade(()=>round(-52,-67,104,134,10,wash('blue-300','indigo-700')));
      textRows([55,59,42],-43,'blue-100');
    });
    turn(173,112,.12,()=>{
      page();
      round(-36,-44,38,6,3,ink('indigo-500'));
      textRows([72,65,42],-21,'blue-grey-100');
      textRows([70,56,73,41],19,'blue-grey-100');
    });
    turn(124,144,-.11,()=>{
      shade(()=>round(-43,-21,86,42,9,wash('red-400','red-700')),20,10);
      c.fillStyle=ink('paper');c.font='800 '+ink('font-size-3xl')+' '+ink('font-family');
      c.textAlign='center';c.fillText('PDF',0,9);
    });
    spark(65,57,11,'blue-400');spark(84,45,5,'blue-200');spark(252,176,8,'red-300');
  } else {
    turn(135,105,-.16,()=>{
      page();
      round(-36,-46,42,7,3,ink('blue-700'));
      textRows([72,64,48],-24,'blue-grey-100');
      for(const [i,h] of [13,20,33,24,40].entries())round(-36+i*15,52-h,10,h,3,ink(i===4?'indigo-500':'blue-200'));
    });
    turn(192,134,.21,()=>{
      shade(()=>round(-56,-46,112,92,11,ink('paper')));
      round(-49,-39,98,78,6,wash('blue-100','cyan-50'));
      round(13,-28,19,19,10,ink('amber-400'));
      path('M-49 5L-28-15Q-24-19-20-15L25 38H-43Q-49 38-49 32Z',wash('teal-300','green-600'));
      path('M-42 39L8-5Q14-11 20-5L49 18V32Q49 39 43 39Z',wash('green-300','teal-700'));
    });
    turn(111,135,.1,()=>{
      c.save();c.globalAlpha=.6;round(-29,-29,58,58,29,ink('blue-50'));c.restore();
      path('M-22 21L-48 48',ink('indigo-900'),13);
      path('M-28 28L-48 48',ink('blue-700'),14);
      path('M-31 0a31 31 0 1 0 62 0a31 31 0 1 0-62 0',wash('blue-400','indigo-700'),7);
      path('M-19-6Q-16-16-6-19',ink('paper'),4);
    });
    spark(232,49,12,'amber-500');spark(247,35,5,'orange-300');spark(40,76,7,'blue-400');
  }
  return canvas;
}

function addGraphics(){
  const dark=document.documentElement.dataset.theme==='dark';
  const control=(id,name)=>[el(id),name];
  for(const [node,name] of [
    control('themeBtn',dark?'theme-light':'theme-dark'),control('helpBtn','help'),
    control('packageBtn','download'),[document.querySelector('.agent-docs'),'code'],
    [document.querySelector('.desk-find'),'search'],control('privacyOpen','privacy'),
    control('viewGrid','all'),control('viewList','list'),control('translateOpen','translate'),control('knowledgeOpen','bookmarks'),
    ...[['new','workflow'],['forms','fields'],['terms','dictionary']].map(([id,iconName])=>
      [el('studioLaunch').querySelector('[data-flow="'+id+'"]'),iconName])
  ]) {
    if (!node) continue;
    if (!node.querySelector('.desk-icon')) node.prepend(icon(name));
    if(node.hasAttribute('aria-label'))node.title=node.getAttribute('aria-label');
  }
  paintIcons();
}

function gotoResult(){
  const first=el('toolGrid').firstElementChild;
  const target=el('toolGrid').childElementCount===1?first:document.querySelector('.quick-launch .search-match');
  if(target)return target.click();
  if(!first){el('toolSearch').focus();el('toolSearch').select();return;}
  first.focus({preventScroll:true});
  first.scrollIntoView({block:'center'});
}
export function initDesk() {
  el('gotoResult').onclick=gotoResult;
  const head=document.querySelector('.desk-head');
  head.prepend(illustration('left'),illustration('right'));
  if(/mac/i.test(navigator.platform))head.querySelector('kbd').textContent='⌘ K';
  for(const id of ['viewList','viewGrid']){
    el(id).onclick=()=>{
      el('toolGrid').classList.toggle('as-list',id==='viewList');
      for(const button of document.querySelectorAll('.view-switch button'))button.setAttribute('aria-pressed',String(button.id===id));
      paintIcons(document.querySelector('.view-switch'));
    };
  }
  addGraphics();
  window.addEventListener('app-language-changed',addGraphics);
  const observer=new MutationObserver(addGraphics);
  for(const host of [el('themeBtn').parentElement,el('studioLaunch')])observer.observe(host,{childList:true});
  document.addEventListener('keydown',event=>{
    if(event.altKey||event.isComposing||document.querySelector('dialog[open]')||el('homeView').classList.contains('hidden'))return;
    if(((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='k')||
      (event.key==='/'&&!event.target.closest('input,textarea,select,[contenteditable]'))) {
      event.preventDefault();el('toolSearch').focus();el('toolSearch').select();
    }else if(event.key==='Escape' && event.target===el('toolSearch') && el('toolSearch').value){
      event.preventDefault();el('toolSearch').value='';el('toolSearch').dispatchEvent(new Event('input',{bubbles:true}));
    }else if(event.key==='Enter' && event.target===el('toolSearch')){
      event.preventDefault();gotoResult();
    }
  });
}
