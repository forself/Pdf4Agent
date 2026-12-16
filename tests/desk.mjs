// Verify the app-specific responsive layout on real Bricks controls.
import assert from 'node:assert/strict';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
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
 await page.goto(pathToFileURL(path.join(go,'index.html')).href);
 await page.locator('#privacyBar[data-level=normal]').waitFor();
 assert.equal(await page.locator('#toolGrid [data-bricks-mounted=FeatureCard]').count(),31);
 assert.equal(await page.locator('#toolGrid .tool-mark canvas').count(),31);
 for(const locale of ['zh-TW','en','ja']) {
   if(locale!=='zh-TW'){
     await page.locator('#language-select').focus();
     await page.keyboard.press('Enter');
     await page.keyboard.press('ArrowDown');
     await page.keyboard.press('Enter');
     assert.equal(await page.locator('html').getAttribute('lang'),locale);
   }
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
         const controls=[...document.querySelectorAll('#mast button,#language-select,#deskNav button,#studioLaunch button,#toolSearch')];
         return {overflow:document.documentElement.scrollWidth>innerWidth,
           small:controls.filter(el=>el.offsetWidth && (el.offsetHeight<44||el.offsetWidth<44)).map(el=>el.id||el.dataset.flow),
           icons:document.querySelectorAll('#studioLaunch canvas.flow-picture').length,
           outside:rect('#themeBtn').right>innerWidth || rect('#themeBtn').left<rect('#language-select').right-1 ||
                   rect('.brand').right>rect('.mast-actions').left+1,
           noSvg:!document.querySelector('svg')};
       });
       assert.deepEqual(info,{overflow:false,small:[],icons:1,outside:false,noSvg:true},JSON.stringify({width,locale,theme,info}));
       if(locale==='zh-TW'||(theme==='light' && [320,1024].includes(width)))await page.screenshot({path:path.join(shots,channel+'-'+locale+'-'+width+'-'+theme+'.png'),animations:'disabled'});
     }
   }
   console.log('PASS',locale,'6 widths x 2 themes, touch targets and no overflow');
 }
 await page.keyboard.press('/');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'toolSearch');
 await page.keyboard.type('pdf-docx');
 await page.waitForFunction(()=>document.querySelectorAll('[data-tool]').length===1);
 await page.keyboard.press('Enter');
 await page.locator('#workspace:not(.hidden)').waitFor();
 await page.click('#backBtn');await page.click('#resetFilter');
 assert.equal(await page.locator('[data-tool]').count(),31);
 await page.locator('[data-category=convert]').tap();
 assert.equal(await page.locator('[data-tool]').count(),6);
 await page.click('#homeBtn');
 await page.fill('#toolSearch','zz-unknown');
 await page.locator('#emptySearch').waitFor();
 await page.keyboard.press('Escape');
 await page.waitForFunction(()=>document.querySelectorAll('[data-tool]').length===31);
 assert.deepEqual(errors,[]);assert.deepEqual(network,[]);
 assert.deepEqual(await page.evaluate(()=>Pdf4AgentMonitor.snapshot()),{supported:true,events:[],scripts:0,connections:0});
 console.log('PASS keyboard navigation, localized search, empty and reset, category switch, local only.');
} finally {await browser.close();}
