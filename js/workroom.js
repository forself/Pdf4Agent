import {registerMessages,setDisabled} from './bricks-ui.js';
import {icon,paintIcons} from './tool-icons.js';

registerMessages('zh-TW','room',{
  navigate:'工作區快速導覽',files:'檔案',preview:'預覽',settings:'設定',results:'下載區',
  drop:'或將檔案拖放到這裡'
});
registerMessages('en','room',{
  navigate:'Jump to a workspace section',files:'Files',preview:'Preview',settings:'Settings',results:'Results',
  drop:'or drop files here'
});
registerMessages('ja','room',{
  navigate:'作業エリア内の移動',files:'ファイル',preview:'プレビュー',settings:'設定',results:'出力',
  drop:'またはここにファイルをドロップ'
});

export function initWorkroom(currentTool) {
  const room=document.getElementById('workspace');
  const find=selector=>room.querySelector(selector);
  const title=find('#workTitle'), picker=find('#fileInput'), target=find('#dropzone');

  // Both the button and the surrounding drop area open the same FileInput.
  // Ignore the second, bubbling click dispatched by the input itself.
  target.addEventListener('click',event=>{
    if(event.target!==picker && !picker.disabled)picker.click();
  });
  function syncPicker(){
    target.setAttribute('aria-disabled',String(picker.disabled));
    setDisabled(find('#uploadTitle'),picker.disabled);
  }
  new MutationObserver(syncPicker).observe(picker,{attributes:true,attributeFilter:['disabled']});
  syncPicker();

  const preview=find('#resultPreview');
  preview.setAttribute('role','region');
  preview.setAttribute('aria-labelledby','previewTitle');
  preview.tabIndex=0;
  find('#fileSummary').setAttribute('role','status');
  title.tabIndex=-1;
  const mark=find('.upload-icon');
  function refreshArtwork(){
    const id=currentTool()?.id;
    if(id && mark.firstElementChild?.dataset.icon!==id)mark.replaceChildren(icon(id));
    const back=find('#backBtn');
    if(!back.querySelector('canvas'))back.prepend(icon('back'));
    paintIcons(room);
  }
  // The scanner toggles classes during editing. Move focus only on entry.
  let wasHidden=room.classList.contains('hidden');
  new MutationObserver(()=>{
    const hidden=room.classList.contains('hidden');
    if(wasHidden && !hidden){
      refreshArtwork();
      title.focus({preventScroll:true});
      find('.settings-area').scrollTop=0;
    }
    wasHidden=hidden;
  }).observe(room,{attributes:true,attributeFilter:['class']});
  window.addEventListener('app-language-changed',refreshArtwork);

  // Keep the sections in document order. Jump to the corresponding heading
  // even after a locale change replaces the underlying BasicButton nodes.
  find('.settings-panel').id='workOptions';
  const jump=find('.work-jump');
  const sections=Array.from(jump.querySelectorAll('[aria-controls]'),
    button=>document.getElementById(button.getAttribute('aria-controls')));
  function markLocation(){
    if(!jump.offsetHeight)return;
    // A short final section cannot reach the top of the viewport.
    const atEnd=scrollY+innerHeight>=document.scrollingElement.scrollHeight-1;
    const line=atEnd?innerHeight:Math.max(innerHeight/3,jump.getBoundingClientRect().bottom);
    const current=sections.findLast(section=>section.offsetHeight && section.getBoundingClientRect().top<=line) || sections[0];
    const active=jump.querySelector('[aria-current]');
    const button=jump.querySelector('[aria-controls="'+current.id+'"]');
    if(button===active)return;
    active?.removeAttribute('aria-current');
    button.setAttribute('aria-current','location');
  }
  // Only listen while the compact navigator is in use.
  new ResizeObserver(()=>{
    if(jump.offsetHeight){
      window.addEventListener('scroll',markLocation,{passive:true});
      markLocation();
    }else window.removeEventListener('scroll',markLocation);
  }).observe(room);
  jump.addEventListener('click',event=>{
    const button=event.target.closest('[aria-controls]');
    if(!button)return;
    const section=document.getElementById(button.getAttribute('aria-controls'));
    const heading=section.querySelector('h2');
    heading.tabIndex=-1;
    section.scrollIntoView({block:'start',behavior:'instant'});
    heading.focus({preventScroll:true});
    markLocation();
    // On touch, a previous smooth scroll may finish one frame after the tap.
    requestAnimationFrame(()=>{
      if(document.activeElement===heading && heading.getBoundingClientRect().top<jump.getBoundingClientRect().bottom){
        section.scrollIntoView({block:'start',behavior:'instant'});
      }
    });
  });
}
