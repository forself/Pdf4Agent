import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = relative => readFile(path.join(root, relative));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = JSON.parse(await read('licenses/glm-pack.json'));
const entries = new Map(manifest.assets.map(entry => [entry.path, entry]));

function requireAsset(name) {
  const entry = entries.get(name);
  if (!entry) throw Error('Missing GLM asset ' + name);
  return entry;
}

async function verifyNotices() {
  if (entries.size !== manifest.assets.length) throw Error('Duplicate GLM asset');
  for (const entry of entries.values()) {
    if (!/^https:\/\//.test(entry.url) || !/^[a-f0-9]{64}$/.test(entry.sha256) || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0) {
      throw Error('Invalid provenance for ' + entry.path);
    }
    if (entry.path.startsWith('model/') && !entry.url.includes('/resolve/' + manifest.onnxConversion + '/')) {
      throw Error('Unpinned GLM model ' + entry.path);
    }
    if (entry.path.startsWith('licenses/') && !entry.local) throw Error('Untracked original notice ' + entry.path);
    if (entry.local) {
      const original = await read(entry.local);
      if (entry.bytes !== original.length || digest(original) !== entry.sha256) throw Error('Changed original ' + entry.local);
    }
  }
  for (const name of ['GLM-OCR-model-card.md', 'GLM-OCR-ONNX-model-card.md', 'model-MIT-permission.txt',
    'transformers-LICENSE.txt', 'tokenizers-LICENSE.txt', 'jinja-LICENSE.txt', 'esbuild-LICENSE.txt',
    'ONNXRuntime-LICENSE.txt', 'ONNXRuntime-ThirdPartyNotices.txt', 'Dawn-LICENSE.txt', 'Emdawnwebgpu-Cpp-LICENSE.txt',
    'protobuf-LICENSE.txt', 'abseil-LICENSE.txt', 'Emscripten-LICENSE.txt', 'musl-COPYRIGHT.txt',
    'libcxx-LICENSE.txt', 'libcxxabi-LICENSE.txt', 'libunwind-LICENSE.txt', 'compiler-rt-LICENSE.txt', 'nlohmann-json-MIT.txt']) {
    requireAsset('licenses/' + name);
  }
  for (const file of ['GLM-OCR-model-card.md', 'GLM-OCR-ONNX-model-card.md']) {
    if (!(await read(requireAsset('licenses/' + file).local)).toString().match(/^license: mit$/im)) throw Error('Model grant changed');
  }
  const eigen = requireAsset('sources/Eigen-source.zip');
  const old = JSON.parse(await read('licenses/handwriting-pack.json')).assets.find(a => a.path === eigen.path);
  if (old.sha256 !== eigen.sha256 || !eigen.url.includes(old.version)) throw Error('Expected corresponding upstream Eigen source');
  for (const name of ['include/onnxruntime/core/platform/Barrier.h', 'include/onnxruntime/core/platform/EigenNonBlockingThreadPool.h',
    'cmake/deps.txt', 'cmake/external/eigen.cmake', 'cmake/vcpkg-ports/eigen3/portfile.cmake', 'tools/ci_build/build_args.py',
    'cmake/onnxruntime_providers_webgpu.cmake', 'cmake/external/onnxruntime_external_deps.cmake']) {
    if (!requireAsset('sources/onnxruntime/' + name).url.includes('/' + manifest.onnxRuntime + '/')) throw Error('Unpinned ORT source ' + name);
  }
  for (const name of ['date/date.h', 'nlohmann/json.hpp', 'Dawn-WebGPU-header.h']) requireAsset('sources/' + name);
  for (const name of ['transformers.min.js', 'ort-wasm-simd-threaded.asyncify.mjs', 'ort-wasm-simd-threaded.asyncify.wasm']) requireAsset('runtime/' + name);
  for (const graph of ['embed_tokens', 'decoder_model_merged', 'vision_encoder']) {
    for (const ext of ['.onnx', '.onnx_data']) requireAsset('model/onnx/' + graph + '_q4' + ext);
  }
  for (const lang of ['en', 'zh-TW']) {
    const guide = (await read('licenses/glm-pack/README.' + lang + '.md')).toString();
    for (const term of ['Pdf4Agent-glm-ocr.zip', 'WebGPU', 'MIT', 'Apache-2.0', 'MPL-2.0', 'sources/Eigen-source.zip', old.version, manifest.onnxRuntime]) {
      if (!guide.includes(term)) throw Error('Missing information in GLM pack guide ' + lang + ': ' + term);
    }
  }
  console.log('PASS bilingual GLM-OCR licenses, original declarations, runtime notices and corresponding-source manifest.');
}

await verifyNotices();
const args = process.argv.slice(2);
if (!(args.length === 1 && args[0] === '--verify-notices')) {
  if (!['--build', '--verify'].includes(args[0])) throw Error('Use --build, --verify [--zip PATH], or --verify-notices');
  for (const python of (process.platform === 'win32' ? ['python', 'py'] : ['python3', 'python'])) {
    const command = python === 'py' ? ['-3'] : [];
    const result = spawnSync(python, [...command, 'scripts/glm-archive.py', ...args], {cwd: root, stdio: 'inherit'});
    if (result.error?.code === 'ENOENT') continue;
    if (result.error || result.status !== 0) process.exit(result.status || 1);
    process.exit(0);
  }
  throw Error('Python 3 is required to build or verify release archives');
}
