/** Replay the frozen holdout through the real offline UI and read back its PDF.
 * node tests/handwriting-ablation-ui.mjs --report tests/handwriting-ablation-report.json --variant grid-final
 * Supply --root for an extracted toolkit, --out for a persistent verification report.
 */
import assert from 'node:assert/strict';
const luid=process.env.PDF4AGENT_GPU_LUID;
if(luid&&!/^[0-9]+,[0-9]+$/.test(luid))throw Error('Invalid GPU adapter LUID');
const gpuArgs=luid?['--use-adapter-luid='+luid]:[];

import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {chromium} from 'playwright';
const repo=fileURLToPath(new URL('../',import.meta.url));
const args=process.argv.slice(2);
function opt(key,defaultValue) {
  const i=args.indexOf('--'+key);
  if(i<0)return defaultValue;
  assert.ok(args[i+1] && !args[i+1].startsWith('--'));
  return args[i+1];
}
const root=path.resolve(opt('root',repo));
const corpusFile=path.resolve(opt('corpus',path.join(repo,'output/handwriting-corpus/corpus.json')));
const report=JSON.parse(await readFile(path.resolve(opt('report',path.join(repo,'tests/handwriting-ablation-report.json'))),'utf8'));
const variant=opt('variant',null);
assert.ok(variant,'Pass --variant to identify the frozen automatic model configuration');
const corpus=JSON.parse(await readFile(corpusFile,'utf8'));
const held=corpus.samples.filter(s=>s.split==='holdout');
const comparisons=new Map(report.runs.filter(r=>r.mode==='glm' && r.crop==='auto' && r.scale===1.5 && r.variant===variant).map(r=>[r.sample,r]));
assert.ok(held.length && held.every(s=>comparisons.has(s.id)),'Missing measured holdout pages');
const directory=path.join(repo,'output/playwright/handwriting-corpus-ui');
await mkdir(directory,{recursive:true});
const input=await PDFDocument.create();
for(const sample of held) {
  const source=await PDFDocument.load(await readFile(path.resolve(path.dirname(corpusFile),sample.pdf)));
  const [p]=await input.copyPages(source,[0]);input.addPage(p);
}
const scan=path.join(directory,'holdout.pdf'), result=path.join(directory,'searchable.pdf');
await writeFile(scan,await input.save());
const browser=await chromium.launch({args:gpuArgs,channel:process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const verification={browser:browser.version(),entry:'file:',webRequests:[],scriptErrors:[],variant,workerSHA256:createHash('sha256').update(await readFile(path.join(root,'js/glm-worker.js'))).digest('hex'),pages:[]};
try {
  const context=await browser.newContext({offline:true,serviceWorkers:'block',locale:'zh-TW'});
  await context.route(/^https?:\/\//,route=>{verification.webRequests.push(route.request().url());return route.abort();});
  const page=await context.newPage();
  page.on('pageerror',e=>verification.scriptErrors.push(e.message));
  await page.goto(pathToFileURL(path.join(root,'index.html')).href);
  assert.equal(await page.evaluate(()=>navigator.onLine),false);
  await page.locator('[data-tool="ocr"][data-bricks-mounted]').click();
  await page.locator('#workspace').waitFor();
  await page.locator('#fileInput').setInputFiles(scan);
  const selection=await page.locator('#handwritingModel').count() ? [['ocrMode','handwriting'],['handwritingModel','glm']] : [['ocrMode','glm']];
  for(const [name,value] of [...selection,['scale','1.5']]){
    await page.locator('#select-'+name).click();
    await page.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
  }
  await page.locator('#glmPack').setInputFiles(path.resolve(opt('pack',path.join(repo,'dist/Pdf4Agent-glm-ocr.zip'))));
  await page.locator('#ocrStartBtn').click();
  await page.waitForFunction(()=>document.querySelector('[data-save="0"]') || document.querySelector('#status.error'),undefined,{timeout:600000});
  assert.equal(await page.locator('#status.error').count(),0,await page.locator('#status').textContent());
  const previews=[];
  for(const [i,sample] of held.entries()){
    if(i)await page.locator('#previewNextBtn').click();
    const expected=comparisons.get(sample.id).lines.map(line=>line.text).join('\n');
    const preview=page.locator('#resultPreviewText');
    await page.waitForFunction(text=>document.querySelector('#resultPreviewText').textContent===text,expected,{timeout:6000});
    previews.push(await preview.textContent());
  }
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-save="0"]').click()]);
  await download.saveAs(result);
  const check=spawnSync(process.env.PYTHON||'python',['-X','utf8','-c',`
import fitz,json,sys
with fitz.open(sys.argv[1]) as a, fitz.open(sys.argv[2]) as b:
    assert len(a)==len(b)
    pages=[]
    for x,y in zip(a,b):
        assert x.rect==y.rect and x.get_pixmap(matrix=fitz.Matrix(1.5,1.5)).samples==y.get_pixmap(matrix=fitz.Matrix(1.5,1.5)).samples
        pages.append(y.get_text())
    print(json.dumps(pages))
`,scan,result],{encoding:'utf8',windowsHide:true});
  assert.equal(check.status,0,check.stderr);
  const extracted=JSON.parse(check.stdout);
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc=await getDocument({data:new Uint8Array(await readFile(result)),isEvalSupported:false}).promise;
  const compact=text=>text.normalize('NFC').replace(/\s/gu,'');
  try {
    for(const [i,s] of held.entries()){
      const p=await doc.getPage(i+1);
      const content=await p.getTextContent();
      const target=compact(previews[i]);
      assert.equal(compact(content.items.map(item=>item.str||'').join('')),target,s.id+' PDF.js');
      assert.equal(compact(extracted[i]),target,s.id+' MuPDF');
      verification.pages.push({sample:s.id,previewMatchesWorker:true,bothReadersMatch:true,unchangedPixels:true});
    }
  } finally {await doc.destroy();}
  assert.deepEqual(verification.webRequests,[]);
  assert.deepEqual(verification.scriptErrors,[]);
  verification.pass=true;
  await writeFile(path.resolve(opt('out',path.join(directory,'report.json'))),JSON.stringify(verification,null,2)+'\n');
  console.log('PASS '+held.length+' holdout pages through offline index.html; both PDF readers and image pixels match.');
} finally {await browser.close();}
