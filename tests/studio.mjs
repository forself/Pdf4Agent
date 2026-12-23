/** Test the extracted offline page, with no file:// origin relaxation.
 * node tests/studio.mjs [--root folder] [--record] [--handwriting]
 */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
import JSZip from 'jszip';

process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const root=process.argv.includes('--root')?path.resolve(process.argv[process.argv.indexOf('--root')+1]):process.cwd();
const withPP=process.argv.includes('--handwriting');
const output='output/playwright/studio';
await mkdir(output,{recursive:true});
const version=JSON.parse(await readFile(path.join(root,'package.json'))).version;
const report={version,protocol:'file:',offline:true,cases:[],pass:false};
const scan='tests/fixtures/sample-two-pages.pdf',form='tests/fixtures/advanced-form.pdf';
for(const [channel,width] of [['chrome',1360],['msedge',390]]) {
  const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
  const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width,height:860},hasTouch:width<500,locale:'zh-TW'});
  const p=await ctx.newPage();
  p.setDefaultTimeout(12000);
  const errors=[],network=[],checks=[];
  p.on('pageerror',e=>errors.push(e.message));
  await ctx.route(/^https?:/,route=>{network.push(route.request().url());return route.abort();});
  const f=id=>p.locator('[data-flow="'+id+'"]'), row=type=>p.locator('[data-step="'+type+'"]');
  const choose=async(locator,value)=>{
    await locator.click();
    await p.locator('.dropdown__menu:visible [data-value="'+value+'"]').click();
  };
  const snapshot=async(name)=>{
    await p.screenshot({path:output+'/'+channel+'-'+name+'.png'});
    const widths=await p.evaluate(()=>Array.from(document.querySelectorAll('#flowDialog[open],.flow-scroll,.flow-nav,.flow-detail,.flow-foot,.flow-head')).map(el=>[el.className,el.scrollWidth-el.clientWidth]));
    assert.ok(widths.every(([,extra])=>extra<=2),JSON.stringify(widths));
  };
  const save=async button=>{
    const [file]=await Promise.all([p.waitForEvent('download'),button.click()]);
    return readFile(await file.path());
  };
  const upload=async(data)=>p.locator('#planInput').setInputFiles({name:'plan.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  async function close(){
    await f('close').click();await p.locator('#flowDialog > *').first().waitFor({state:'detached'});
  }
  async function run(){
    await f('run').click();
    await p.waitForFunction(()=>document.querySelector('.flow-log article')||document.querySelector('#flowStatus.flow-error'),null,{timeout:90000});
    assert.ok(await f('download').count(),await p.locator('#flowStatus').innerText());
    return JSZip.loadAsync(await save(f('download').first()),{checkCRC32:true});
  }
  try {
    await p.goto(pathToFileURL(path.join(root,'index.html')).href);
    await f('new').waitFor();
    assert.equal(await p.evaluate(()=>navigator.onLine),false);
    assert.equal(await f('new').getAttribute('data-bricks-mounted'),'BasicButton');
    if(width<500)await f('new').tap();else await f('new').click();
    await p.locator('#flowDialog[open]').waitFor();
    await p.locator('#flowFiles').setInputFiles([scan,'tests/fixtures/broken.pdf']);
    await snapshot('batch');
    await row('folder').locator('[data-flow="up"]').click();
    assert.equal(await p.locator('[data-step]').nth(1).getAttribute('data-step'),'folder');
    if(width>500)await row('folder').dragTo(row('rename'));
    else await row('folder').locator('[data-flow="down"]').tap();
    assert.equal(await p.locator('[data-step]').nth(1).getAttribute('data-step'),'rename');
    await row('rename').locator('[data-flow=step]').click();
    await f('pattern').fill('case-{index}-{part}');
    for (const lang of ['en','ja','zh-TW']){
      await choose(f('locale'),lang);
      assert.equal(await f('pattern').inputValue(),'case-{index}-{part}');
      await snapshot('settings-'+lang);
    }
    const plan=JSON.parse(await save(f('save')));
    assert.equal(plan.steps[1].pattern,'case-{index}-{part}');
    assert.deepEqual(Object.keys(plan).sort(),['steps','version']);
    checks.push('Bricks4Agent controls, step ordering, three languages and portable plan');
    await upload({...plan,steps:[{type:'rename',pattern:'../bad'}]});
    await p.locator('#flowStatus.flow-error').waitFor();
    assert.deepEqual(JSON.parse(await save(f('save'))),plan);
    await upload(plan);
    await p.locator('#flowStatus:not(.flow-error)').waitFor();
    const zip=await run();
    for(const n of [1,2])assert.ok(zip.file('sample-two-pages/case-1-'+n+'.pdf'));
    await p.locator('[data-preview="split"] summary').click();
    await p.locator('[data-preview="split"] img').waitFor();
    await snapshot('result');
    await f('retry').click();
    await p.locator('.flow-log article').nth(1).waitFor();
    assert.equal(await f('download').count(),1);
    assert.deepEqual(await save(f('download')),await save(f('download')));
    checks.push('rejected unsafe plan, PDF preview, partial result and failed-only retry');
    await f('reset').click();
    await f('add-ocr').click();
    assert.equal(await p.locator('[data-step]').first().getAttribute('data-step'),'ocr');
    await p.locator('#flowFiles').setInputFiles('tests/fixtures/advanced-scan.pdf');
    await f('run').click();
    await f('cancel').click();
    await f('run').waitFor();
    assert.equal(await f('download').count(),0);
    assert.match(await p.locator('#flowStatus').innerText(),/已取消/);
    // Reproduce the worker shutdown race without depending on how quickly
    // Playwright clicks Cancel relative to the browser's PNG encoder.
    await p.evaluate(()=>{
      const encode=HTMLCanvasElement.prototype.toBlob;
      HTMLCanvasElement.prototype.toBlob=function(...args){
        const result=encode.apply(this,args);
        const cancel=document.querySelector('#flowDialog [data-flow="cancel"]');
        if(cancel){
          HTMLCanvasElement.prototype.toBlob=encode;
          queueMicrotask(()=>cancel.click());
        }
        return result;
      };
    });
    await f('run').click();
    await f('run').waitFor({timeout:90000});
    assert.equal(await f('download').count(),0);
    assert.match(await p.locator('#flowStatus').innerText(),/已取消/);
    checks.push('OCR cancellation during startup and canvas encoding');
    await f('reset').click();
    await upload(JSON.parse(await readFile(path.join(root,'api/examples/workflow.json'),'utf8')));
    await row('extract').waitFor();
    await p.locator('#flowFiles').setInputFiles(path.join(root,'tests/fixtures/workflow.pdf'));
    const example=await run();
    assert.ok(example.file('Invoices/A704-1.pdf') && example.file('Other/R108-2.pdf'));
    assert.deepEqual(JSON.parse(await example.file('data.json').async('string')),[{ID:'A704'},{ID:'R108'}]);
    checks.push('shipped two-page example, label-based naming and routing');
    await close();
    await f('forms').click();
    await p.locator('#flowFiles').setInputFiles(form);
    const data=await run();
    assert.equal(JSON.parse(await data.file('data.json').async('string'))[0].FullName,'Original Name');
    assert.ok((await data.file('data.csv').async('string')).includes('Design'));
    assert.ok((await JSZip.loadAsync(await data.file('data.xlsx').async('uint8array'))).file('xl/workbook.xml'));
    await snapshot('table');
    checks.push('AcroForm JSON, CSV and XLSX downloads');
    await f('reset').click();
    await p.locator('#flowFiles').setInputFiles(scan);
    await choose(p.locator('[data-field-control=mode]'),'regions');
    const board=p.locator('.field-board');
    await board.waitFor();
    await board.scrollIntoViewIfNeeded();
    const rect=await board.boundingBox();
    await p.mouse.move(rect.x+3,rect.y+3);
    await p.mouse.down();
    await p.mouse.move(rect.x+rect.width-3,Math.min(718,rect.y+rect.height-3),{steps:10});
    await p.mouse.up();
    await p.locator('[data-field-control=name]').fill('pageText');
    await p.locator('[data-field-control=name]').press('Tab');
    await snapshot('region');
    const spec=JSON.parse(await save(f('save')));
    assert.equal(spec.steps[0].template.fields[0].name,'pageText');
    assert.equal(spec.steps[0].template.fields[0].page,1);
    const region=await run();
    assert.match(JSON.parse(await region.file('data.json').async('string'))[0].pageText,/B1|610/);
    checks.push('draw and use a page-region template');
    await f('reset').click();
    const profile={kind:'pdf4agent-profile',version:1,plan:{version:1,steps:[{type:'ocr',ocrMode:'handwriting'},{type:'rename',pattern:'{firstLine}'}]},
      dictionary:{kind:'pdf4agent-personal-dictionary',version:1,entries:[{from:'社',to:'師',left:'設',right:'',count:2}]}};
    p.once('dialog',d=>d.accept());
    await upload(profile);
    await f('mode').waitFor();
    assert.ok(!JSON.stringify(JSON.parse(await save(f('save')))).includes('師'));
    p.once('dialog',d=>d.accept());
    const saved=JSON.parse(await save(f('profile')));
    assert.deepEqual(saved.dictionary,profile.dictionary);
    checks.push('profile backup, confirmed replacement and separate plan privacy');
    await close();
    await f('terms').click();
    assert.equal(await p.locator('#personalEnabled').isChecked(),false);
    await p.locator('.checkbox:has(#personalEnabled)').click();
    await p.locator('#personalFrom').waitFor();
    await p.locator('#personalDictionaryClose').click();
    if(withPP){
      await f('forms').click();
      await p.locator('#flowFiles').setInputFiles('output/handwriting-corpus/pangchisang-sector.pdf');
      await p.locator('#flowPack').setInputFiles('dist/Pdf4Agent-handwriting.zip');
      const learned=await run();
      assert.ok(learned.file('設師.pdf'),Object.keys(learned.files).join(', '));
      checks.push('workflow respects an opted-in persistent PP rule');
    }
    assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
    report.cases.push({channel,width,checks,errors,network,pass:true});
    console.log('PASS',channel,checks.length);
  }catch(e){
    await p.screenshot({path:output+'/'+channel+'-failure.png'});
    console.error(errors,await p.locator('#flowDialog').innerText().catch(()=>''));throw e;
  }finally{await browser.close();}
}
report.pass=true;
await writeFile((process.argv.includes('--record')?'tests':output)+'/studio-report.json',JSON.stringify(report,null,2)+'\n');
