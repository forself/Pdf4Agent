/* Reconstruct the two development-only crop alternatives tested against v1.8.0.
   Extract the old release and pass its js/glm-worker.js as the first argument.
   Supply an ignored output directory as the second argument. */
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';

const [baseline, destination] = process.argv.slice(2);
if (!baseline || !destination) throw Error('Usage: node tests/handwriting-crop-alternatives.mjs path/to/v1.8.0/js/glm-worker.js output/candidates');
const original = await readFile(baseline);
const digest = value => createHash('sha256').update(value).digest('hex');
if (digest(original) !== '4bab9890e0822ef5bbce7480422cfc1e8eeb923abf776d3c9e411db68cbb1457') {
  throw Error('Expected the original v1.8.0 GLM worker');
}
const source = original.toString();
const start = source.indexOf('    const margin='), end = source.indexOf('    const rgba=', start);
await mkdir(destination, {recursive:true});
const alternatives = [
  ['grid', '1', '43c3ddafa9a62b5cd452fb35192f9cf4f645dab024728f4d5c196f0d30804dd5'],
  ['grid84', '(patch * 3) / h', '75f3d8f7bc6349dc3ebff9a8770b8fdbf073153a8e23ae7f1121ff59664a87ca']
];
for (const [name, scale, expected] of alternatives) {
  // The model rounds dimensions to merged patch boundaries. Place ink on an
  // aligned white canvas to preserve its aspect ratio. Its minimum area is
  // 12,544 / (2 temporal patches * 28²) = 8 merged patches.
  const replacement = `    const patch = processor.image_processor.patch_size * processor.image_processor.merge_size;
    const margin=Math.max(3,Math.ceil(h*0.2));
    const scale=Math.min(${scale}, 1260/(w+margin*2),224/(h+margin*2));
    const cols=Math.max(1,Math.ceil((w+2*margin)*scale/patch)),rows=Math.max(1,Math.ceil((h+2*margin)*scale/patch));
    const width=Math.max(cols,Math.ceil(8/rows))*patch, height=rows*patch;
    const crop=new OffscreenCanvas(width,height),ctx=crop.getContext('2d',{willReadFrequently:true});
    ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
    ctx.drawImage(canvas,x,y,w,h,(width-w*scale)/2,(height-h*scale)/2,w*scale,h*scale);
`;
  const variant = source.slice(0,start) + replacement + source.slice(end);
  if (digest(variant)!==expected) throw Error('Unexpected candidate bytes for '+name);
  await writeFile(path.join(destination,name+'.js'),variant);
  console.log(name, expected);
}
