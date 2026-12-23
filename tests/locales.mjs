import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { catalogs, supportedLanguages } from '../js/i18n/catalogs.js';
import { toolDefinitions, toolSchemas, outputNameField } from '../js/tool-config.js';

function flatten(object,prefix='',result={}){
  for(const[key,value]of Object.entries(object)){
    const path=prefix?prefix+'.'+key:key;
    if(typeof value==='string')result[path]=value;
    else flatten(value,path,result);
  }
  return result;
}
const flat=Object.fromEntries(supportedLanguages.map(({value})=>[value,flatten(catalogs[value])]));
for (const filename of ['knowledge-copy.js','translation-copy.js','scan-book-copy.js','scan-copy.js','privacy-copy.js', 'advanced-copy.js', 'office-copy.js', 'office-export-copy.js']) {
  const source=await readFile(new URL('../js/'+filename,import.meta.url),'utf8');
  vm.runInNewContext(source.replace(/^import[^\n]+\n/gm,''),{registerMessages:(language,namespace,messages)=>Object.assign(flat[language],flatten(messages,namespace))});
}
const expected=Object.keys(flat['zh-TW']).sort();
const parameters=value=>Array.from(value.matchAll(/\{([A-Za-z][A-Za-z0-9_]*)\}/g),match=>match[1]).sort();
for(const {value:language}of supportedLanguages){
  assert.deepEqual(Object.keys(flat[language]).sort(),expected,`${language}: catalog key set differs`);
  for(const key of expected){
    assert.ok(flat[language][key].trim(),`${language}: empty ${key}`);
    assert.deepEqual(parameters(flat[language][key]),parameters(flat['zh-TW'][key]),`${language}: interpolation parameters differ for ${key}`);
  }
}
const references=new Set();
for(const name of ['pdf-office-export.js','office-export-writers.js','office-word-graphics.js','office-word-layout.js','office-word-writer.js']){
  const engine=await readFile(new URL('../js/'+name,import.meta.url),'utf8');
  for (const [key] of engine.matchAll(/reverse\.warnings\.\w+/g)) references.add(key);
  for (const [,code] of engine.matchAll(/['"]PDF_OFFICE_([A-Z_]+)['"]/g)) references.add('reverse.errors.'+code);
}
for(const tool of toolDefinitions){references.add(tool.titleKey);references.add(tool.descriptionKey);}
for(const field of Object.values(toolSchemas).flat().concat(outputNameField)){
  for(const name of ['labelKey','textKey','hintKey','placeholderKey','defaultKey'])if(field[name])references.add(field[name]);
  for(const item of field.items||[])references.add(item.labelKey);
}
for(const key of references)for(const {value:language}of supportedLanguages)assert.ok(flat[language][key],`${language}: undefined schema reference ${key}`);

// app-copy imports DOM integration; evaluate only its data registration in a
// sandbox to check the complete work namespace without requiring a browser.
const work={};
let copy=await readFile(new URL('../js/app-copy.js',import.meta.url),'utf8');
copy=copy.replace(/^import[^\n]+\n/gm,'').replace(/export function /g,'function ');
vm.runInNewContext(copy,{registerMessages:(language,namespace,messages)=>{assert.equal(namespace,'work');work[language]=messages;},t:key=>key});
for(const {value:language}of supportedLanguages){
  assert.deepEqual(Object.keys(work[language]).sort(),Object.keys(work['zh-TW']).sort(),`${language}: work key set differs`);
  for(const[key,value]of Object.entries(work[language])){
    assert.ok(typeof value==='string'&&value.trim(),`${language}: empty work.${key}`);
    assert.deepEqual(parameters(value),parameters(work['zh-TW'][key]),`${language}: interpolation parameters differ for work.${key}`);
  }
}
// Workspace navigation uses the same runtime registration as application copy.
const rooms={};
const roomSource=await readFile(new URL('../js/workroom.js',import.meta.url),'utf8');
vm.runInNewContext(roomSource.replace(/^import[^\n]+\n/gm,'').replace(/export function /g,'function '),{
  registerMessages(language,namespace,messages) {
    assert.equal(namespace,'room');
    rooms[language]=messages;
    for(const [key,text] of Object.entries(messages)) {
      assert.ok(typeof text==='string'&&text.trim(),language+': empty room.'+key);
      flat[language]['room.'+key]=text;
    }
  }
});
for(const {value:language} of supportedLanguages)
  assert.deepEqual(Object.keys(rooms[language]).sort(),Object.keys(rooms['zh-TW']).sort(),language+': room key set differs');
const html=await readFile(new URL('../index.html',import.meta.url),'utf8');
for(const match of html.matchAll(/data-i18n(?:-placeholder|-aria-label|-title)?="([^"]+)"/g)){
  const key=match[1];
  for(const {value:language}of supportedLanguages)assert.ok(key.startsWith('work.')?work[language][key.slice(5)]:flat[language][key],`${language}: undefined HTML reference ${key}`);
}
const app=await readFile(new URL('../js/app.js',import.meta.url),'utf8');
for(const match of app.matchAll(/\bw\(['"]([^'"]+)['"]/g))for(const {value:language}of supportedLanguages)assert.ok(match[1].includes('.')?flat[language][match[1]]:work[language][match[1]],`${language}: undefined application reference ${match[1]}`);
console.log(`PASS ${supportedLanguages.length} languages; ${expected.length} component/schema keys; ${Object.keys(work['zh-TW']).length} work keys; every HTML/schema reference resolves.`);
