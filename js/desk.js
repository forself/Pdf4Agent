import {themeValue} from './bricks-ui.js';
import {icon,paintIcons} from './tool-icons.js';
import {toolDefinitions} from './tool-config.js';

const el=id=>document.getElementById(id);
const shortList=['merge','split','compress','ocr','images','pdf-docx'];
export const visibleTools=[...toolDefinitions].sort((a,b)=>
  (shortList.includes(a.id)?shortList.indexOf(a.id):shortList.length)-
  (shortList.includes(b.id)?shortList.indexOf(b.id):shortList.length));

export function drawTool(component,tool) {
  const card=component.element;
  card.dataset.group=tool.category;
  const mark=document.createElement('span');
  mark.className='tool-mark';
  mark.append(icon(tool.id));
  card.prepend(mark);
  card.append(icon('chevron'));
}

export function refreshDesk(category,query,count) {
  el('toolCount').textContent=String(count);
  el('resetFilter').hidden=!query && category==='all';
  el('homeView').classList.toggle('focused-tools',!!query || category!=='all');
  for(const node of document.querySelectorAll('#deskNav button')) {
    const name=node.dataset.category||'all';
    const current=name===category;
    node.classList.toggle('active',current);
    node.setAttribute('aria-pressed',String(current));
    if (!node.querySelector('canvas')) {
      node.prepend(icon(({edit:'edit-nav',images:'images-nav'})[name]||name));
      const number=document.createElement('span');
      number.className='desk-total';number.setAttribute('aria-hidden','true');
      number.textContent=String(visibleTools.filter(t=>name==='all'||t.category===name).length);
      node.append(number);
    }
  }
  paintIcons(el('deskNav'));paintIcons(el('toolGrid'));
}

// A lightweight drawing of the file-to-workflow path. It never contains a user document.
function pipeline() {
  const canvas=document.createElement('canvas');
  canvas.setAttribute('aria-hidden','true');
  canvas.dataset.theme=document.documentElement.dataset.theme||'';
  canvas.className='flow-picture';canvas.width=1020;canvas.height=456;
  const c=canvas.getContext('2d');
  if(!c)return canvas;
  c.scale(2.4,2.4);
  const round=(x,y,w,h,r,color)=>{c.fillStyle=color;c.beginPath();c.roundRect(x,y,w,h,r);c.fill();};
  const shade=()=>{c.shadowColor=themeValue('bg-overlay-soft');c.shadowBlur=34;c.shadowOffsetY=19;};
  const turn=(x,y,a,draw)=>{c.save();c.translate(x,y);c.rotate(a);draw();c.restore();};
  c.lineCap='round';c.lineJoin='round';
  c.save();
  c.strokeStyle=themeValue('teal-200');c.lineWidth=1.4;c.setLineDash([3,6]);c.beginPath();
  c.moveTo(-20,160);c.bezierCurveTo(62,169,9,21,125,56);c.bezierCurveTo(302,110,246,190,362,112);c.quadraticCurveTo(395,79,444,86);c.stroke();c.restore();
  turn(211,93,.25,()=>{shade();round(-42,-67,111,132,9,themeValue('teal-300'));});
  turn(152,94,-.33,()=>{shade();round(-51,-60,105,128,9,themeValue('teal-200'));});
  turn(183,94,-.09,()=>{
    c.save();shade();c.fillStyle=themeValue('paper');c.beginPath();c.moveTo(-46,-68);c.lineTo(30,-68);c.lineTo(55,-43);
    c.lineTo(55,59);c.arcTo(55,68,46,68,9);c.lineTo(-46,68);c.arcTo(-55,68,-55,59,9);
    c.lineTo(-55,-59);c.arcTo(-55,-68,-46,-68,9);c.fill();c.restore();
    c.beginPath();c.moveTo(30,-68);c.lineTo(30,-51);c.quadraticCurveTo(30,-43,38,-43);c.lineTo(55,-43);c.fillStyle=themeValue('teal-100');c.fill();
    round(-67,-48,55,27,5,themeValue('red-600'));c.fillStyle=themeValue('paper');c.font='bold '+themeValue('font-size-lg')+' '+themeValue('font-family');c.fillText('PDF',-55,-29);
    round(-39,-7,48,6,3,themeValue('teal-800'));
    for (const [i,w] of [78,77,54].entries())round(-39,9+i*10,w,4,2,themeValue('blue-grey-100'));
    for (const [i,h] of [10,18,14,23,32].entries())round(-38+i*12,55-h,8,h,1.7,i===4?themeValue('teal-700'):themeValue('teal-300'));
  });
  turn(259,130,0,()=>{
    c.save();shade();round(-26,-26,52,52,26,themeValue('green-100'));c.restore();
    c.strokeStyle=themeValue('teal-900');c.lineWidth=4;c.beginPath();c.moveTo(-10,1);c.lineTo(-3,8);c.lineTo(11,-8);c.stroke();
  });
  turn(330,51,.11,()=>{
    c.save();shade();round(-21,-21,42,42,11,themeValue('teal-50'));c.restore();
    c.lineWidth=2.2;c.strokeStyle=themeValue('teal-800');c.beginPath();c.moveTo(-9,-8);c.lineTo(-9,3);c.quadraticCurveTo(-9,8,-3,8);c.lineTo(7,8);
    c.moveTo(-9,-1);c.lineTo(-4,-1);c.quadraticCurveTo(0,-1,0,-6);c.lineTo(0,-8);c.lineTo(8,-8);c.stroke();
    for(const [x,y] of [[-9,-8],[8,8],[8,-8]])round(x-3,y-3,6,6,2,themeValue('teal-800'));
  });
  for (const [x,y] of [[89,153],[280,28],[365,123],[54,70]])round(x,y,6,6,3,themeValue('teal-100'));
  return canvas;
}

function addGraphics() {
  const action=el('themeBtn');
  const theme=document.documentElement.dataset.theme;
  for (const [node,name] of [[action,theme==='dark'?'theme-light':'theme-dark'],[el('helpBtn'),'help'],
    [el('packageBtn'),'download'],[document.querySelector('.agent-docs'),'code'],
    [document.querySelector('.desk-find'),'search'],[el('privacyOpen'),'privacy']]) {
    if (node && !node.querySelector('.desk-icon'))node.prepend(icon(name));
  }
  const studio=el('studioLaunch');
  const drawing=studio.querySelector('.flow-picture');
  if (drawing && drawing.dataset.theme!==theme) drawing.replaceWith(pipeline());
  if (!drawing) {
    studio.append(pipeline());
    for(const [id,name] of [['new','workflow'],['forms','fields'],['terms','dictionary']]){
      studio.querySelector('[data-flow="'+id+'"]')?.prepend(icon(name));
    }
  }
  paintIcons();
}
export function initDesk() {
  addGraphics();
  window.addEventListener('app-language-changed',addGraphics);
  new MutationObserver(addGraphics).observe(el('themeBtn').parentElement,{childList:true});
  document.addEventListener('keydown',event=>{
    if(event.altKey||event.ctrlKey||event.metaKey||event.isComposing||document.querySelector('dialog[open]')||el('homeView').classList.contains('hidden'))return;
    if(event.key==='/'&&!event.target.closest('input,textarea,select,[contenteditable]')) {
      event.preventDefault();el('toolSearch').focus();el('toolSearch').select();
    }else if(event.key==='Escape' && event.target===el('toolSearch') && el('toolSearch').value) {
      event.preventDefault();el('toolSearch').value='';el('toolSearch').dispatchEvent(new Event('input',{bubbles:true}));
    }else if(event.key==='Enter' && event.target===el('toolSearch') && el('toolGrid').childElementCount===1){
      event.preventDefault();el('toolGrid').firstElementChild.click();
    }
  });
}
