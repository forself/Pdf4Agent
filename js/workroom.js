import {destroyWithin,mountComponent,t} from './bricks-ui.js';

// Keep the native picker and the existing keyboard/drag handlers on its label.
export function initWorkroom() {
  const room=document.getElementById('workspace');
  const find=selector=>room.querySelector(selector);
  const title=find('#workTitle'), picker=find('#fileInput'), target=find('#dropzone');
  target.setAttribute('aria-labelledby','uploadTitle');
  target.setAttribute('aria-describedby','fileHint');
  picker.tabIndex=-1;
  const syncPicker=()=>target.setAttribute('aria-disabled',String(picker.disabled));
  new MutationObserver(syncPicker).observe(picker,{attributes:true,attributeFilter:['disabled']});
  syncPicker();

  const preview=find('#resultPreview');
  preview.setAttribute('role','region');
  preview.setAttribute('aria-labelledby','previewTitle');
  preview.tabIndex=0;
  find('#fileSummary').setAttribute('role','status');
  title.tabIndex=-1;
  new MutationObserver(()=>{
    if(!room.classList.contains('hidden'))title.focus({preventScroll:true});
  }).observe(room,{attributes:true,attributeFilter:['class']});

  // On narrow screens the source-page grid can be many screens tall.
  const settings=find('.settings-panel'), heading=settings.querySelector('h2');
  heading.tabIndex=-1;
  settings.id='workOptions';
  const shortcut=document.createElement('div');
  shortcut.className='work-shortcut';
  find('.upload-panel').append(shortcut);
  function renderShortcut(){
    destroyWithin(shortcut);
    const control=mountComponent('BasicButton',shortcut,{
      type:'custom',variant:'plain',showIcon:false,customLabel:t('work.options'),
      onClick:()=>{
        settings.scrollIntoView({block:'start',behavior:'instant'});
        heading.focus({preventScroll:true});
      }
    });
    control.element.setAttribute('aria-controls',settings.id);
  }
  renderShortcut();
  window.addEventListener('app-language-changed',renderShortcut);
}
