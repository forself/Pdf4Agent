import {mountComponent} from './bricks-ui.js';
export function button(host,id,text,onClick,{disabled=false,primary=false,aria=text}={}) {
  const item=mountComponent('BasicButton',host,{
    type:'custom',variant:'plain',showIcon:false,customLabel:text,disabled,onClick
  }).element;
  item.dataset.flow=id;
  item.title=aria;
  item.setAttribute('aria-label',aria);
  item.classList.add('flow-btn');
  if(primary)item.classList.add('flow-primary');
  return item;
}
