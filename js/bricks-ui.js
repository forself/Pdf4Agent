/** Public Bricks4Agent APIs and declarative application controls. */
import {hasModule} from './tier.js';
import { TextArea } from '../lib/ui_components/form/TextArea/TextArea.js';
import { BasicButton, FeatureCard, Notification, TextInput, NumberInput, Dropdown, Checkbox, Slider, Progress, Locale, escapeHtml, raw } from '../lib/ui_components/index.js';
import { catalogs, supportedLanguages } from './i18n/catalogs.js';
import { toolSchemas, outputNameField } from './tool-config.js';
const records=new Map(),forms=new WeakMap(),sourceKeys=new Map(),buttonSources=new WeakMap();
let notification=null,languageComponent=null,languageHost=null,progressComponent=null,language='zh-TW';
try{const saved=localStorage.getItem('pdfToolbox.language');if(supportedLanguages.some(item=>item.value===saved))language=saved;}catch{}
function indexSources(object,prefix=''){for(const[key,value]of Object.entries(object)){const path=prefix?prefix+'.'+key:key;if(typeof value==='string'&&!sourceKeys.has(value))sourceKeys.set(value,path);else if(value&&typeof value==='object')indexSources(value,path);}}
export function registerMessages(lang,namespace,messages){Locale.register(lang,namespace,messages);if(lang==='zh-TW')indexSources(messages,namespace);}
for(const[lang,namespaces]of Object.entries(catalogs))for(const[namespace,messages]of Object.entries(namespaces))registerMessages(lang,namespace,messages);
Locale.setLang(language);
export function t(key,params){const source=String(key??'');return Locale.t(sourceKeys.get(source)||source,params);}
export function getLanguage(){return language;}
export function setLanguage(value){if(!supportedLanguages.some(item=>item.value===value)||language===value)return;language=value;Locale.setLang(value);document.documentElement.lang=value==='zh-TW'?'zh-Hant':value;try{localStorage.setItem('pdfToolbox.language',value);}catch{}translateDOM(document.body);refreshLanguageControl();window.dispatchEvent(new CustomEvent('app-language-changed',{detail:{language:value}}));}
let listboxId=0;
// Searchable dropdowns already handle their keys. Add keyboard operation to the
// select-only variant via the public component state and its live options.
function connectListbox(component) {
  const {selector,menu,input}=component;
  if (!selector || !menu || input || selector.hasAttribute('tabindex')) return;
  const id='desk-listbox-'+(++listboxId);
  menu.id=id; menu.setAttribute('role','listbox');
  selector.setAttribute('role','combobox');
  selector.setAttribute('aria-controls',id);
  const item=index=>menu.querySelector('[data-index="'+index+'"]');
  const sync=()=>{
    const state=component.snapshot();
    selector.tabIndex=state.availability==='disabled'?-1:0;
    selector.setAttribute('aria-expanded',String(state.open));
    selector.setAttribute('aria-disabled',String(selector.tabIndex<0));
    selector.removeAttribute('aria-activedescendant');
    if (!state.open) return;
    for (const opt of menu.querySelectorAll('[data-index]')) {
      opt.id=id+'-'+opt.dataset.index;
      opt.setAttribute('role','option');
      opt.setAttribute('aria-selected',String(opt.dataset.value===String(component.getValue())));
      if (Number(opt.dataset.index)===state.highlightIndex && state.highlightIndex>=0) selector.setAttribute('aria-activedescendant',opt.id);
    }
  };
  const observer=new MutationObserver(sync);
  observer.observe(menu,{childList:true,attributes:true,attributeFilter:['style']});
  sync();
  selector.addEventListener('keydown',event=>{
    const state=component.snapshot(),key=event.key;
    if (state.availability==='disabled') return;
    if (key==='Tab') {component.close();return;}
    if (key==='Escape' && state.open) {event.preventDefault();component.close();return;}
    if (!['Enter',' ','ArrowDown','ArrowUp','Home','End'].includes(key))return;
    event.preventDefault();
    const choose=key==='Enter'||key===' ';
    if(choose && state.open && state.highlightIndex>=0) {
      item(state.highlightIndex)?.click();return;
    }
    if (!state.open) component.open();
    const items=component.snapshot().filteredItems;
    const indices=items.map((_,i)=>i).filter(i=>!items[i].disabled);
    if (!indices.length) return;
    let index=indices.indexOf(state.highlightIndex);
    if (choose) index=indices.findIndex(i=>items[i].value===component.getValue());
    else if (key==='Home') index=0;
    else if (key==='End') index=indices.length-1;
    else index+=key==='ArrowUp'?-1:1;
    const next=indices[Math.max(0,Math.min(index,indices.length-1))];
    component.send('SET_HIGHLIGHT',{index:next});
    item(next)?.scrollIntoView({block:'nearest'});
  });
}
function track(instance,type,element=instance.element,extra={}){
  if(type==='Dropdown')connectListbox(instance);
  records.set(element,{element,instance,type,...extra});return instance;
}
const constructors={BasicButton,FeatureCard,Notification,TextInput,NumberInput,Dropdown,Checkbox,Slider,Progress,TextArea};
export function mountComponent(name,host,options={}){const Constructor=constructors[name];if(!Constructor||typeof Constructor.prototype.mount!=='function')throw new Error('Unsupported mountable Bricks4Agent component: '+name);const instance=new Constructor(options);instance.mount(host);instance.element.dataset.bricksMounted=name;track(instance,name,instance.element,{input:instance.input||null});return instance;}
export function getComponentDiagnostics(){return Array.from(records.values()).filter(record=>record.element.isConnected).map(record=>({element:record.element,instance:record.instance,type:record.type,connected:record.element.isConnected}));}
export function destroyWithin(root){for(const[element,record]of records)if(element===root||root.contains(element)){if(typeof record.instance.destroy==='function')record.instance.destroy();else record.instance.close?.();records.delete(element);}}
export function setDisabled(element,disabled){const record=records.get(element)||Array.from(records.values()).find(record=>record.input===element);if(record&&typeof record.instance.setDisabled==='function')record.instance.setDisabled(disabled);else if(element)element.disabled=disabled;}
function buttonOptions(original,label){const classes=original.classList;return{type:classes.contains('primary')?'confirm':'custom',variant:classes.contains('primary')?'primary':classes.contains('secondary')?'secondary':'plain',fullWidth:classes.contains('primary'),showIcon:false,customLabel:label,disabled:original.disabled};}
function replaceButton(original,source){const accessible=original.cloneNode(true);accessible.querySelectorAll('[aria-hidden="true"]').forEach(element=>element.remove());const key=source?.key||original.dataset.i18n||accessible.textContent.trim(),params=source?.params;const component=new BasicButton(buttonOptions(original,t(key,params))),element=component.element;for(const attribute of original.attributes)if(!['class','style','type','data-bricks-mounted'].includes(attribute.name))element.setAttribute(attribute.name,attribute.value);element.classList.add(...original.classList);element.dataset.bricksMounted='BasicButton';element.onclick=original.onclick;element.setAttribute('aria-label',original.dataset.i18nAriaLabel?t(original.dataset.i18nAriaLabel):t(key,params));component.mount(original.parentNode);original.replaceWith(element);const old=records.get(original);if(old){old.instance.destroy();records.delete(original);}buttonSources.set(element,{key,params});track(component,'BasicButton');return element;}
export function mountButtons(root){const buttons=Array.from(root.querySelectorAll('button:not([data-bricks-mounted])'));if(root.matches?.('button:not([data-bricks-mounted])'))buttons.unshift(root);buttons.forEach(original=>replaceButton(original));}
export function setButtonLabel(element,key,params){return replaceButton(element,{key,params});}
export function setHTML(root,markup){destroyWithin(root);root.innerHTML=raw(markup).__html;translateDOM(root);mountButtons(root);mountCheckboxes(root);}
export function mountCheckboxes(root){for(const original of Array.from(root.querySelectorAll('input[type="checkbox"]:not([data-bricks-mounted])'))){const labelKey=original.dataset.i18nAriaLabel||original.getAttribute('aria-label')||'';const component=new Checkbox({label:'',checked:original.checked,disabled:original.disabled}),input=component.input;for(const attribute of original.attributes)if(!['class','style','type','checked','disabled'].includes(attribute.name))input.setAttribute(attribute.name,attribute.value);input.dataset.bricksMounted='Checkbox';input.setAttribute('aria-label',t(labelKey));component.mount(original.parentNode);original.replaceWith(component.element);track(component,'Checkbox',component.element,{input});}}
export function featureCard(root,tool,onClick){const component=new FeatureCard({title:t(tool.titleKey||tool.title),description:t(tool.descriptionKey||tool.desc),elevated:false,onClick:()=>onClick(tool.id),customData:{tool:tool.id}});component.element.classList.add('tool-card');component.element.dataset.tool=tool.id;component.element.dataset.bricksMounted='FeatureCard';component.element.setAttribute('aria-label',t(tool.titleKey||tool.title));component.setLightMode(true);component.mount(root);track(component,'FeatureCard');return component;}
export function notify(message){if(notification)notification.close();let element;notification=new Notification({message:t(message),position:'bottom-center',duration:4500,onClose:()=>{if(element)records.delete(element);}});notification.show();element=notification.element;element.setAttribute('role','status');element.setAttribute('aria-live','polite');track(notification,'Notification',element);}
export function translateDOM(root=document.body){const nodes=[];if(root.matches?.('[data-i18n],[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title]'))nodes.push(root);nodes.push(...root.querySelectorAll('[data-i18n],[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title]'));for(const element of nodes){if(element.dataset.i18n){if(records.get(element)?.type==='BasicButton'){setButtonLabel(element,element.dataset.i18n);continue;}if(!element.dataset.bricksMounted)element.textContent=t(element.dataset.i18n);}for(const[attribute,key]of[['placeholder','i18nPlaceholder'],['aria-label','i18nAriaLabel'],['title','i18nTitle']])if(element.dataset[key])element.setAttribute(attribute,t(element.dataset[key]));}}
export const localizeDOM=translateDOM;
function refreshLanguageControl(){if(!languageComponent)return;languageComponent.setValue(language);languageComponent.selector.setAttribute('aria-label',t('common.language'));}
export function mountLanguageSelector(container){if(!container)return;if(languageComponent&&languageHost===container){refreshLanguageControl();return languageComponent;}destroyWithin(container);container.replaceChildren();languageHost=container;languageComponent=new Dropdown({items:supportedLanguages,value:language,width:'100%',clearable:false,onChange:setLanguage});languageComponent.selector.id='language-select';languageComponent.selector.setAttribute('aria-label',t('common.language'));languageComponent.element.dataset.bricksMounted='Dropdown';languageComponent.mount(container);track(languageComponent,'Dropdown');return languageComponent;}
function numericDraft(record){const raw=record.input.value.trim();return /^[+-]?\d+$/.test(raw)?Number(raw):raw;}
function validNumericDraft(record){const raw=record.input.value.trim(),value=numericDraft(record);return raw!==''&&/^[+-]?\d+$/.test(raw)&&Number.isFinite(value)&&Number.isInteger(value)&&value>=record.schema.min&&value<=record.schema.max;}
function valueOf(record){if(record.schema.component==='File')return record.input.files?.[0]||record.file||null;if(record.schema.component==='Dropdown')return record.input.value;if(record.schema.component==='NumberInput')return numericDraft(record);return record.instance.getValue();}
export function readToolOptions(container){const form=forms.get(container);if(!form)return{};const result=Object.fromEntries(form.fields.map(record=>[record.schema.name,valueOf(record)]));if(result.watermarkImage)result.imageFile=result.watermarkImage;return result;}
function applyConditions(container){const form=forms.get(container);if(!form)return;const values=readToolOptions(container);for(const record of form.fields){const condition=record.schema.visibleWhen;record.hidden=!!condition&&!Object.entries(condition).every(([key,value])=>String(values[key])===String(value));record.host.classList.toggle('hidden',record.hidden);const disabled=form.disabled||record.hidden;if(record.disabled!==disabled){record.disabled=disabled;record.input.disabled=disabled;record.instance?.setDisabled(disabled);}}}
function emitChange(container,event){applyConditions(container);forms.get(container)?.onChange?.(readToolOptions(container),event);}
export function renderToolOptions(container,tool,{values={},onChange,extraFields=[]}={}){
 const previous=forms.get(container);if(previous){container.removeEventListener('input',previous.handler);container.removeEventListener('change',previous.handler);}destroyWithin(container);container.replaceChildren();
 const form={fields:[],disabled:false,onChange,handler:event=>emitChange(container,event)};forms.set(container,form);
 for(const field of [...(toolSchemas[tool]||[]),...extraFields,outputNameField]){
  let definition=field.ui?{...field,...field.ui}:field;
  if(tool==='ocr'&&definition.name==='ocrMode'&&!hasModule('packs'))definition={...definition,items:definition.items.filter(item=>item.value==='print'),value:'print'};
  if(definition.component==='Text'){const help=document.createElement('p');help.className='help';help.textContent=definition.text??t(definition.textKey);container.append(help);continue;}
  const host=document.createElement('div');host.className='tool-field field';host.dataset.field=definition.name;container.append(host);
  const value=Object.prototype.hasOwnProperty.call(values,definition.name)?values[definition.name]:definition.defaultKey?t(definition.defaultKey):definition.value??'',label=definition.label??t(definition.labelKey),hint=definition.hintKey?t(definition.hintKey):'';
  const record={schema:definition,host,instance:null,input:null,hidden:false,file:null,disabled:false};
  if(definition.component==='File'){
   const labelElement=document.createElement('label');labelElement.textContent=label;labelElement.htmlFor=definition.name;host.append(labelElement);
   const input=document.createElement('input');input.type='file';input.accept=definition.accept;input.name=input.id=definition.name;input.setAttribute('aria-label',label);host.append(input);record.input=input;record.file=value instanceof File?value:null;
   if(definition.warningKey){
    const warning=document.createElement('p');warning.className='model-warning';warning.id=definition.name+'-warning';
    warning.textContent=t(definition.warningKey);host.insertBefore(warning,input);input.setAttribute('aria-describedby',warning.id);
   }
   if(definition.download&&!globalThis.Pdf4AgentPrivacy?.sensitive){const link=document.createElement('a');link.className='field-download';link.href=definition.download.href;link.textContent=t(definition.download.labelKey);link.target='_blank';link.rel='noopener';if(definition.warningKey)link.setAttribute('aria-describedby',definition.name+'-warning');host.append(link);}
   if(record.file){
    // A locale change rebuilds this field. Restore the browser's displayed choice too.
    try{const selected=new DataTransfer();selected.items.add(record.file);input.files=selected.files;}catch{}
    if(!input.files.length){
     const filename=document.createElement('span');filename.className='help';filename.dataset.userContent='';filename.textContent=record.file.name;host.append(filename);
     input.addEventListener('change',()=>filename.remove(),{once:true});
    }
   }
   input.addEventListener('change',()=>{record.file=input.files[0]||null;});
  }else if(definition.component==='Checkbox'){
   const component=new Checkbox({label,checked:value});
   component.input.id=component.input.name=definition.name;
   component.element.dataset.bricksMounted='Checkbox';
   component.mount(host);
   record.input=component.input;
   record.instance=component;
   track(component,'Checkbox',component.element,{input:component.input});
  }else if(definition.component==='Dropdown'){
   const labelElement=document.createElement('label');labelElement.id='label-'+definition.name;labelElement.textContent=label;host.append(labelElement);
   const component=new Dropdown({items:definition.items.map(item=>({value:item.value,label:item.label??t(item.labelKey)})),value:String(value),clearable:false,width:'100%',onChange:next=>{record.input.value=String(next??'');record.input.dispatchEvent(new Event('change',{bubbles:true}));}});
   component.selector.id='select-'+definition.name;component.selector.setAttribute('aria-label',label);component.selector.setAttribute('aria-labelledby',labelElement.id);component.mount(host);
   const input=document.createElement('input');input.type='hidden';input.name=input.id=definition.name;input.value=String(value);host.append(input);record.input=input;record.instance=component;track(component,'Dropdown',component.element,{input});
  }else{
   const options={label,value,placeholder:definition.placeholderKey?t(definition.placeholderKey):definition.placeholder||'',disabled:false,width:'100%'};
   const component=definition.component==='NumberInput'?new NumberInput({...options,min:definition.min,max:definition.max,step:definition.step,precision:0,preserveInvalidDraft:true,showButtons:true,onChange:()=>record.input.dispatchEvent(new Event('change',{bubbles:true}))}):new TextInput({...options,type:definition.type||'text',required:!!definition.required,hint,maxLength:definition.maxLength,autocomplete:definition.autocomplete,enableSecurity:false});
   component.input.id=component.input.name=definition.name;component.input.setAttribute('aria-label',label);component.input.dataset.bricksMounted=definition.component;if(definition.required)component.input.required=true;if(definition.component==='NumberInput')component.input.inputMode='numeric';
   const labelElement=component.element.querySelector('label');if(labelElement)labelElement.htmlFor=definition.name;component.element.dataset.bricksMounted=definition.component;component.mount(host);record.instance=component;record.input=component.input;track(component,definition.component,component.element,{input:record.input});
   if(definition.component==='NumberInput'){
    // NumberInput commits on blur/Enter. Bridge valid drafts through its public
    // setter so live PDF previews see exactly the number currently displayed.
    component.input.value=String(value??'');
    component.input.addEventListener('input',()=>{if(validNumericDraft(record))component.setValue(numericDraft(record));});
   }
  }
  if(hint&&definition.component!=='TextInput'){const help=document.createElement('p');help.className='help';help.textContent=hint;host.append(help);}form.fields.push(record);
 }
 container.addEventListener('input',form.handler);container.addEventListener('change',form.handler);applyConditions(container);return form;
}
export function setFormDisabled(container,disabled){const form=forms.get(container);if(form){form.disabled=disabled;applyConditions(container);}}
export function validateToolOptions(container){const form=forms.get(container);if(!form)return true;let valid=true;for(const record of form.fields){record.instance?.clearError?.();if(record.hidden)continue;const value=valueOf(record);let error='';if(record.schema.required&&(value===null||String(value).length===0))error=t('common.required');if(record.schema.component==='NumberInput'){const number=Number(value);if(value===null||value===''||typeof value==='string'||!Number.isFinite(number))error=t('common.number');else if(number<record.schema.min||number>record.schema.max)error=t('common.bounds',{min:record.schema.min,max:record.schema.max});else if(!Number.isInteger(number))error=t('common.integer');}if(error){record.instance?.setError?.(error);valid=false;}}return valid;}
export function setControlValue(name,value,root=document){const entry=Array.from(records.values()).find(record=>record.input?.name===name&&(root===document||root.contains(record.element)));if(entry){entry.instance.setValue(value);if(entry.input.type==='hidden')entry.input.value=String(value??'');return;}const input=root.querySelector(`[name="${CSS.escape(name)}"]`);if(input)input.value=value??'';}
export function mountProgress(container){if(!container)return;destroyWithin(container);container.replaceChildren();progressComponent=new Progress({value:0,max:100,showText:false});progressComponent.mount(container);track(progressComponent,'Progress');return progressComponent;}
export function setProgress(value){progressComponent?.setValue(Number(value)||0);}
export function initializeUI(){document.documentElement.lang=language==='zh-TW'?'zh-Hant':language;translateDOM(document.body);mountButtons(document.body);mountLanguageSelector(document.getElementById('languageControl'));window.addEventListener('pagehide',event=>{if(event.persisted)return;destroyWithin(document.body);Notification.closeAll();notification=null;});}
export { escapeHtml, Locale, supportedLanguages };
