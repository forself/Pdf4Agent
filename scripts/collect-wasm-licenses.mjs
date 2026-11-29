import {mkdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const items=[
 ['zlib','21767c654d31d2dccdde4330529775c6c5fd5389','Zlib','https://raw.githubusercontent.com/madler/zlib/21767c654d31d2dccdde4330529775c6c5fd5389/README'],
 ['libjpeg-turbo','7aa2a898c564041a24b09d0a6e780aaa632d08d3','BSD-3-Clause AND IJG AND Zlib','https://raw.githubusercontent.com/ImageMagick/jpeg-turbo/7aa2a898c564041a24b09d0a6e780aaa632d08d3/LICENSE.md'],
 ['libjpeg-IJG','7aa2a898c564041a24b09d0a6e780aaa632d08d3','IJG','https://raw.githubusercontent.com/ImageMagick/jpeg-turbo/7aa2a898c564041a24b09d0a6e780aaa632d08d3/README.ijg'],
 ['Emscripten','3.1.74','MIT OR NCSA','https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.74/LICENSE'],
 ['musl-libc','Emscripten-3.1.74','MIT (see individual notices)','https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.74/system/lib/libc/musl/COPYRIGHT'],
 ['libcxx','Emscripten-3.1.74','Apache-2.0 WITH LLVM-exception','https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.74/system/lib/libcxx/LICENSE.TXT'],
 ['compiler-rt','Emscripten-3.1.74','Apache-2.0 WITH LLVM-exception','https://raw.githubusercontent.com/emscripten-core/emscripten/3.1.74/system/lib/compiler-rt/LICENSE.TXT'],
];
await mkdir(path.join(root,'vendor/licenses/wasm'),{recursive:true});await mkdir(path.join(root,'licenses'),{recursive:true});
const inventory=[];
for(const[name,version,license,source]of items){const response=await fetch(source);if(!response.ok)throw Error('Missing upstream license '+source+' '+response.status);const notice='vendor/licenses/wasm/'+name+'.txt';await writeFile(path.join(root,notice),await response.text());inventory.push({name,version,license,source,notices:[notice]});}
for(const file of ['Dockerfile','build.sh','patches/jpeg-turbo.patch']){const url='https://raw.githubusercontent.com/neslinesli93/qpdf-wasm/a9a7f0aafa4ce373517fcdb3999e6311e76490c0/'+file;const response=await fetch(url);if(!response.ok)throw Error(url);await writeFile(path.join(root,'vendor/licenses/wasm',file.replaceAll('/','__')+'.txt'),await response.text());}
await writeFile(path.join(root,'licenses/wasm-dependencies.json'),JSON.stringify({schemaVersion:1,buildEvidence:'@neslinesli93/qpdf-wasm 0.3.1 commit a9a7f0aafa4ce373517fcdb3999e6311e76490c0 Dockerfile/build.sh',packages:inventory},null,2)+'\n');
console.log('Collected QPDF WASM linked libraries and toolchain notices.');
