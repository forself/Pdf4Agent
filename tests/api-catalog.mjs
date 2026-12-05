import assert from 'node:assert/strict';
import {getCatalog,normalizeOptions} from '../api/catalog.js';
import {toolDefinitions,toolSchemas} from '../js/tool-config.js';
const catalog=getCatalog();
assert.equal(catalog.tools.length,31);
assert.deepEqual(catalog.tools.map(t=>t.id),toolDefinitions.map(t=>t.id));
for(const tool of catalog.tools){
  for(const field of toolSchemas[tool.id]||[])if(field.name)assert.ok(tool.optionsSchema.properties[field.name],`${tool.id}.${field.name}`);
  assert.equal(tool.inputSchema.properties.tool.const,tool.id);
  assert.ok(tool.fileConstraints.maxFileBytes>0);
}
assert.equal(normalizeOptions('watermark').text,'FOR REFERENCE');
assert.equal(normalizeOptions('pdf-images').scale,1.5);
assert.equal(normalizeOptions('forms').flatten,false);
assert.equal(catalog.tools.find(tool=>tool.id==='ocr').modeRequirements.glm.maxModelBytes,1024*1048576);
assert.throws(()=>normalizeOptions('ocr',{ocrMode:'glm'}),{code:'VALIDATION_ERROR'});
assert.equal(normalizeOptions('ocr',{ocrMode:'glm',glmPack:{name:'pack.zip',bytes:new Blob(['zip'])}}).ocrMode,'glm');
assert.throws(()=>normalizeOptions('reorder'),{code:'VALIDATION_ERROR'});
assert.throws(()=>normalizeOptions('edit',{kind:'image'}),{code:'VALIDATION_ERROR'});
assert.throws(()=>normalizeOptions('sign'),{code:'VALIDATION_ERROR'});
assert.throws(()=>normalizeOptions('encrypt',{password:'a',confirmPassword:'b'}),{code:'VALIDATION_ERROR'});
assert.throws(()=>normalizeOptions('rotate',{rotation:360}),{code:'VALIDATION_ERROR'});
assert.throws(()=>normalizeOptions('pdf-docx',{range:123}),{code:'VALIDATION_ERROR'});
assert.throws(()=>normalizeOptions('merge',JSON.parse('{"__proto__":{"polluted":true}}')),{code:'VALIDATION_ERROR'});
assert.equal({}.polluted,undefined);
assert.throws(()=>normalizeOptions('docx-pdf'),{code:'VALIDATION_ERROR'});
assert.equal(normalizeOptions('docx-pdf',{officeMode:'light'}).officeMode,'light');
console.log('PASS API catalog: 31 tool IDs, all shared UI fields, typed defaults, conditional requirements and unknown/prototype option rejection.');
