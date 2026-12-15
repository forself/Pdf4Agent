import assert from 'node:assert/strict';
import {getCatalog,normalizeOptions} from '../api/catalog.js';
import {toolDefinitions,toolSchemas} from '../js/tool-config.js';
import {readBytes} from '../api/runtime.js';
for (const n of [1, 2, 3, 256, 65537]) {
  const original = Uint8Array.from({length:n}, (_, i) => i & 255);
  const encoded = Buffer.from(original).toString('base64');
  assert.deepEqual(await readBytes(encoded,n),original);
  await assert.rejects(readBytes(encoded,n-1),{code:'RESOURCE_LIMIT'});
}
for (const input of ['A','A===','Zm 8','data:application/pdf;base64,AA==']) {
  await assert.rejects(readBytes(input),{code:'VALIDATION_ERROR'});
}
const catalog=getCatalog();
assert.equal(catalog.tools.length,31);
assert.deepEqual(catalog.tools.map(t=>t.id),toolDefinitions.map(t=>t.id));
for(const tool of catalog.tools){
  for(const field of toolSchemas[tool.id]||[])if(field.name && !field.uiOnly)assert.ok(tool.optionsSchema.properties[field.name],`${tool.id}.${field.name}`);
  assert.equal(tool.inputSchema.properties.tool.const,tool.id);
  assert.ok(tool.fileConstraints.maxFileBytes>0);
}
assert.equal(normalizeOptions('watermark').text,'FOR REFERENCE');
assert.equal(normalizeOptions('pdf-images').scale,1.5);
assert.equal(normalizeOptions('forms').flatten,false);
assert.equal(normalizeOptions('compress').compressionMode,'raster');
assert.equal(normalizeOptions('compress',{compressionMode:'lossless'}).compressionMode,'lossless');
assert.throws(()=>normalizeOptions('compress',{compressionMode:'invalid'}),{code:'VALIDATION_ERROR'});
assert.equal(catalog.tools.find(tool=>tool.id==='ocr').modeRequirements.glm.maxModelBytes,1024*1048576);
assert.equal(normalizeOptions('ocr').ocrMode,'print');
assert.equal(normalizeOptions('ocr').scale,1.5);
assert.deepEqual(catalog.tools.find(tool=>tool.id==='ocr').optionsSchema.properties.scale.enum,[1,1.5,2,3]);
for(const scale of [1,1.5,2,3])assert.equal(normalizeOptions('ocr',{scale}).scale,scale);
assert.throws(()=>normalizeOptions('ocr',{ocrMode:'handwriting'}),/handwritingPack/);
assert.equal(normalizeOptions('ocr',{ocrMode:'handwriting',handwritingPack:{name:'pp.zip',bytes:new Uint8Array([1])}}).ocrMode,'handwriting');
const pp={ocrMode:'handwriting',handwritingPack:{name:'pp.zip',bytes:new Uint8Array([1])}};
assert.equal(normalizeOptions('ocr',pp).scale,3);
for(const scale of [1,1.5,2,3])assert.equal(normalizeOptions('ocr',{...pp,scale}).scale,scale);
assert.throws(()=>normalizeOptions('ocr',{ocrMode:'glm'}),{code:'VALIDATION_ERROR'});
assert.equal(normalizeOptions('ocr',{ocrMode:'glm',glmPack:{name:'pack.zip',bytes:new Blob(['zip'])}}).ocrMode,'glm');
assert.equal(normalizeOptions('ocr',{ocrMode:'glm',glmPack:{name:'pack.zip',bytes:new Blob(['zip'])}}).scale,1.5);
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
