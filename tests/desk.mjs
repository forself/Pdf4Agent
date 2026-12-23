// Verify the app-specific responsive layout on real Bricks controls.
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {mkdir,readFile} from 'node:fs/promises';
import {toolDefinitions} from '../js/tool-config.js';
import {chromium} from 'playwright';
const repo=fileURLToPath(new URL('../',import.meta.url));
const shots=path.join(repo,'output','desk');
await mkdir(shots,{recursive:true});
const channel=process.env.PDF4AGENT_BROWSER_CHANNEL||'chrome';
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const errors=[],network=[];
try{
 const page=await browser.newPage({hasTouch:true,offline:true});
 page.setDefaultTimeout(5500);
 page.on('pageerror',e=>errors.push(e.message));
 page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.resourceType());});
 const go=process.argv[2]?path.resolve(process.argv[2]):repo;
 const catalog=JSON.parse(await readFile(path.join(go,'api','catalog.json'),'utf8'));
 const ids=catalog.tools.map(({id})=>id).sort();
 assert.ok(ids.length>0,'The API catalog must contain tools');
 assert.equal(new Set(ids).size,ids.length,'Duplicated API tool IDs');
 assert.deepEqual(toolDefinitions.map(({id})=>id).sort(),ids,'UI definitions must match the API catalog');
 const categories=[...new Set(toolDefinitions.map(({category})=>category))];
 const renderedIds=()=>page.locator('#toolGrid [data-tool]').evaluateAll(cards=>cards.map(card=>card.dataset.tool).sort());
 const entry=pathToFileURL(path.join(go,'index.html')).href;
 for(const width of [320,1440]){
   const blocked=await browser.newPage({javaScriptEnabled:false,offline:true,viewport:{width,height:844}});
   try{
     await blocked.goto(entry);
     const note=await blocked.locator('noscript').boundingBox();
     assert.ok(note&&note.x>=0&&note.x+note.width<=width&&note.y+note.height<=844,'No-script guidance must be visible');
   }finally{await blocked.close();}
 }
 await page.goto(entry);
 await page.locator('#privacyBar[data-level=normal]').waitFor();
 await page.locator('#toolGrid [data-bricks-mounted=FeatureCard]').first().waitFor();
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.matches('a.desk-skip[href="#main"]')),true);
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'main');
 assert.deepEqual(await renderedIds(),ids);
 assert.equal(await page.locator('#toolGrid [data-bricks-mounted=FeatureCard]').count(),ids.length);
 assert.equal(await page.locator('#toolGrid .tool-mark canvas').count(),ids.length);
 assert.equal(await page.locator('#toolCount').textContent(),String(ids.length));
 const goToResult=page.locator('#gotoResult[data-bricks-mounted=BasicButton]');
 assert.equal(await goToResult.getAttribute('aria-controls'),'toolGrid');
 assert.equal(await page.locator('#cacheBtn[data-bricks-mounted=BasicButton][hidden]').count(),1,'Local ZIP needs no browser cache');
 const resultLabels=new Set();
 console.log('PASS',ids.length,'catalog tools, cards and icons');
 for(const locale of ['zh-TW','en','ja']) {
   if(locale!=='zh-TW'){
     await page.locator('#language-select').focus();
     await page.keyboard.press('Enter');
     await page.keyboard.press('ArrowDown');
     await page.keyboard.press('Enter');
     assert.equal(await page.locator('html').getAttribute('lang'),locale);
   }
   const label=(await goToResult.innerText()).trim();
   assert.ok(label && label!=='work.gotoResult','Search action needs a localized label');
   resultLabels.add(label);
   for(const width of [1440,1024,820,768,390,320]){
     await page.setViewportSize({width,height:width===1440?900:844});
     for(const theme of ['light','dark']){
       if(await page.locator('html').getAttribute('data-theme')!==theme)await page.click('#themeBtn');
       // Let Bricks button sizing settle after crossing the icon-only breakpoint.
       await page.evaluate(async()=>{
         const header=document.querySelector('#mast');
         header.getBoundingClientRect();
         await Promise.allSettled(header.getAnimations({subtree:true}).map(animation=>animation.finished));
       });
       const info=await page.evaluate(()=>{
         const rect=s=>document.querySelector(s).getBoundingClientRect();
         const controls=[...document.querySelectorAll('#mast button,#language-select,#deskNav button,.quick-launch button,.view-switch button,#toolSearch,#gotoResult,.site-foot button,.site-foot a')];
         return {overflow:document.documentElement.scrollWidth>innerWidth,
           small:controls.filter(el=>el.offsetWidth && (el.offsetHeight<44||el.offsetWidth<44)).map(el=>el.id||el.dataset.flow),
           icons:document.querySelectorAll('.desk-head canvas.flow-picture').length,
           outside:rect('#toolSearch').right>rect('#gotoResult').left+1 ||
                   rect('#gotoResult').right>rect('.desk-find').right ||
                   rect('#themeBtn').right>innerWidth || rect('#themeBtn').left<rect('#language-select').right-1 ||
                   rect('.brand').right>rect('.mast-actions').left+1,
           noSvg:!document.querySelector('svg')};
       });
       assert.deepEqual(info,{overflow:false,small:[],icons:2,outside:false,noSvg:true},JSON.stringify({width,locale,theme,info}));
       const grid=page.locator('#toolGrid');
       assert.ok(await grid.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length>=2));
       await page.tap('#viewList');
       assert.equal(await grid.evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
       assert.equal(await page.getAttribute('#viewList','aria-pressed'),'true');
       assert.ok(await grid.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
       await page.tap('#viewGrid');
       await page.evaluate(()=>window.scrollTo(0,0));
       if(locale==='zh-TW'||(theme==='light' && [320,1024].includes(width)))await page.screenshot({path:path.join(shots,channel+'-'+locale+'-'+width+'-'+theme+'.png'),animations:'disabled'});
     }
   }
   await goToResult.tap();
   assert.equal(await page.locator('#toolGrid [data-tool]').first().evaluate(el=>document.activeElement===el),true,
     'Touching the result action should focus the first matching tool');
   console.log('PASS',locale,'6 widths x 2 themes, touch targets and no overflow');
 }
 assert.equal(resultLabels.size,3,'Each language must translate the search action');
 await page.keyboard.press('Control+k');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'toolSearch');
 assert.ok(await page.locator('#toolSearch').evaluate(input=>{
   const style=getComputedStyle(input.closest('#searchControl'));
   return style.outlineStyle==='solid' && parseFloat(style.outlineWidth)>=2 && style.outlineColor!=='rgba(0, 0, 0, 0)';
 }),'Visible keyboard search focus');
 const tail=page.locator('#toolGrid [data-tool]').last();
 const last=await tail.getAttribute('data-tool');
 await tail.tap();await page.tap('#backBtn');
 assert.equal(await page.evaluate(()=>document.activeElement.dataset.tool),last);
 assert.ok(await tail.evaluate(el=>el.getBoundingClientRect().top<innerHeight));
 await page.keyboard.press('/');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'toolSearch');
 await page.keyboard.type('pdf-docx');
 await page.waitForFunction(()=>document.querySelectorAll('[data-tool]').length===1);
 await goToResult.tap();
 await page.locator('#workspace:not(.hidden)').waitFor();
 const selectedTool=await page.locator('#workTitle').innerText();
 assert.ok(selectedTool);
 await page.tap('#backBtn');
 await page.locator('#toolSearch').focus();
 await page.keyboard.press('Enter');
 await page.locator('#workspace:not(.hidden)').waitFor();
 assert.equal(await page.locator('#workTitle').innerText(),selectedTool,'Touch and Enter must open the same tool');
 await page.click('#backBtn');await page.click('#resetFilter');
 assert.deepEqual(await renderedIds(),ids);
 for(const category of categories){
   await page.locator('#deskNav [data-category="'+category+'"]').tap();
   const expected=toolDefinitions.filter(tool=>tool.category===category).map(({id})=>id).sort();
   assert.deepEqual(await renderedIds(),expected,'Visible cards in '+category);
   assert.equal(await page.locator('#toolCount').textContent(),String(expected.length));
 }
 await page.click('#homeBtn');
 await page.fill('#toolSearch','zz-unknown');
 await page.locator('#emptySearch').waitFor();
 await goToResult.tap();
 assert.equal(await page.locator('#toolSearch').evaluate(input=>document.activeElement===input &&
   input.selectionStart===0 && input.selectionEnd===input.value.length),true,'Select an unmatched query for correction');
 await page.keyboard.press('Escape');
 await page.waitForFunction(count=>document.querySelectorAll('#toolGrid [data-tool]').length===count,ids.length);
 assert.deepEqual(await renderedIds(),ids);
 if(await page.locator('#translateOpen').isVisible()){
   await page.fill('#toolSearch','translation');
   await page.locator('#translateOpen.search-match').waitFor();
   await goToResult.tap();
   await page.locator('#translationDialog[open]').waitFor();
   await page.locator('#translationDialog [data-mt="close"]').tap();
   await page.locator('#translationDialog[open]').waitFor({state:'hidden'});
   await page.tap('#resetFilter');
 }
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
 assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),{supported:true,events:[],scripts:0,connections:0});
 console.log('PASS keyboard navigation, localized search, empty and reset, category switch, local only.');
} finally {await browser.close();}
