/** Exercise the actual privacy bar, Bricks buttons and lock, without using real documents. */
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile,writeFile,copyFile,mkdtemp,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const repo=fileURLToPath(new URL('../', import.meta.url));
const {values}=parseArgs({options:{root:{type:'string',default:repo},record:{type:'boolean'},channel:{type:'string'}}});
const cwd=path.resolve(values.root);
const {version}=JSON.parse(await readFile(path.join(cwd,'package.json')));
const entry=pathToFileURL(path.join(cwd,'index.html')).href;
const tmp=await mkdtemp(path.join(tmpdir(),'p4a-private-'));
const folder=path.join(tmp,'release');
const report={version,baselineSHA256:createHash('sha256').update(await readFile(path.join(cwd,'js/privacy-hashes.js'))).digest('hex'),cases:[],pass:false};
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
const ready=async p=>p.waitForFunction(()=>!!globalThis.pdfToolboxDiagnostics);
const snapshot=async p=>p.evaluate(()=>Pdf4AgentMonitor.snapshot());
async function clean(p){
  assert.deepEqual(await snapshot(p),{supported:true,events:[],connections:0,scripts:0});
}
async function open(p) {
  const button=p.locator('#privacyOpen[data-bricks-mounted="BasicButton"]');
  await button.click();
  await p.locator('#privacyDialog[open]').waitFor();
  assert.equal(await p.locator('#privacyDialog').evaluate(d=>d.scrollWidth<=d.clientWidth && document.documentElement.scrollWidth<=innerWidth),true);
}
async function verify(p,dir,state='verified'){
  if (dir) {
    const picker=p.waitForEvent('filechooser');
    await p.click('#privacyCheck');
    await (await picker).setFiles(dir);
  } else await p.click('#privacyCheck');
  await p.waitForFunction(state=>document.querySelector('#privacyResult').dataset.state===state,state,{timeout:60000}).catch(async e=>{
    throw Error((await p.locator('#privacyDialog').innerText()).slice(0,550)+' '+e.message);
  });
}
async function network(p,offline){
  await p.context().setOffline(offline);
  await p.waitForFunction(o=>navigator.onLine!==o,offline);
}
async function inject(p){
  await p.evaluate(()=>{
    const s=document.createElement('script');
    s.type='application/json'; s.textContent='{"test":"SYNTHETIC_STRING"}';
    document.head.append(s);s.remove();
  });
  await p.waitForFunction(()=>Pdf4AgentMonitor.snapshot().scripts>0);
  assert.equal(await p.locator('#privacyBar').getAttribute('data-level'),'warn');
}
async function unexpected(p){
  await p.evaluate(()=>fetch('https://privacy-test.invalid/no-document?q=SYNTHETIC_STRING').catch(()=>{}));
  await p.waitForFunction(()=>Pdf4AgentMonitor.snapshot().connections>0);
  assert.ok(!(JSON.stringify(await snapshot(p))+await p.locator('#privacyHistory').textContent()).match(/SYNTHETIC_STRING|privacy-test|no-document/i));
}
try {
  const [message]=await once(server.stdout,'data');
  const url=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0]+'/';
  for(const channel of values.channel?[values.channel]:['chrome','msedge']) {
    const b=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
    const errors=[],external=[],checks=[];
    const log=id=>{checks.push(id);console.log('PASS',channel,id);};
    const row={channel,checks,external,errors};
    async function newPage(options={}) {
      const ctx=await b.newContext({locale:'zh-TW',...options});
      ctx.on('request',r=>{if(/^https?:/.test(r.url())&&!r.url().startsWith(url))external.push(r.resourceType());});
      const p=await ctx.newPage();p.setDefaultTimeout(10000);
      p.on('pageerror',e=>{console.error('pageerror',e.stack?.slice(0,480));errors.push(e.name);});
      return p;
    }
    try {
      const p=await newPage();
      await p.goto(url);
      await ready(p);
      await open(p);
      assert.equal(await p.locator('#privacyNetwork').innerText(),'連線中');
      assert.equal(await p.locator('#privacyMode').innerText(),'下載離線 ZIP');
      await p.waitForFunction(()=>navigator.serviceWorker.controller!==null,null,{timeout:60000});
      await clean(p);
      for (const [width,height] of [[1440,900],[1024,768],[820,1180],[768,1024],[390,844],[320,720]]) {
        await p.setViewportSize({width,height});
        assert.ok(await p.locator('#privacyDialog').evaluate(el=>
          el.scrollWidth<=el.clientWidth && document.documentElement.scrollWidth<=innerWidth &&
          [...el.querySelectorAll('button')].filter(b=>b.offsetWidth).every(b=>b.offsetHeight>=44)));
      }
      await p.setViewportSize({width:1280,height:960});
      log('website');
      await p.click('#privacyCheck');
      await p.locator('#privacyResult[data-state="checking"]').waitFor();
      await p.click('#privacyCheck');
      await p.locator('#privacyResult[data-state="pending"]').waitFor();
      log('cancel');
      await verify(p);
      row.hostedFiles=Number((await p.locator('#privacyResult').textContent()).match(/\d+/)[0]);
      assert.ok(row.hostedFiles>100);
      await clean(p);
      log('websiteIntegrity');
      await network(p,true);
      await p.reload();
      await ready(p);await open(p);
      assert.equal(await p.locator('#privacyNetwork').innerText(),'已離線');
      assert.equal(await p.locator('#privacyMode').innerText(),'下載離線 ZIP');
      await verify(p);
      await clean(p);
      log('cachedOfflineIntegrity');
      await p.context().close();

      const online=await newPage({serviceWorkers:'block'});
      await online.route(url+'js/entry.js',async route=>{
        const res=await route.fetch();
        const src=await res.text();
        await route.fulfill({response:res,body:src.replace('file:', 'FILE:')});
      });
      await online.goto(url);await ready(online);await open(online);
      await verify(online,null,'failed');
      assert.match(await online.locator('#privacyIssues').innerText(),/js\/entry.js/);
      log('modifiedWebAsset');
      await inject(online);await unexpected(online);
      assert.ok(await online.locator('#privacyAlert').isVisible());
      assert.equal(await online.locator('#privacyHistory').getAttribute('hidden'),null);
      assert.ok(await online.locator('#privacyHistory summary').evaluate(el=>el.offsetHeight>=44));
      await online.locator('#privacyHistory summary').focus();
      await online.keyboard.press('Enter');
      assert.ok(await online.isVisible('#privacyHistory ol'));
      log('webScriptAndRequest');
      await online.context().close();

      const f=await newPage({viewport:{width:320,height:720},hasTouch:true});
      await f.goto(entry);await ready(f);await open(f);await clean(f);
      assert.equal(await f.isDisabled('#privacyMode'),true);
      assert.equal(await f.locator('#privacyContext').innerText(),'本機檔案');
      await network(f,true);
      await f.locator('#privacyMode:enabled').waitFor();
      log('localOnlineGate');
      await f.locator('#privacyClose').tap();
      for (const [locale,button] of [['en','Privacy check'],['ja','プライバシー'],['zh-TW','隱私檢查']]){
        await f.locator('#language-select').tap();
        await f.locator('.dropdown__menu:visible .dropdown__option[data-value="'+locale+'"]').tap();
        assert.equal(await f.locator('#privacyOpen').innerText(),button);
        await open(f);await f.locator('#privacyClose').tap();
      }
      log('phoneLocales');
      await f.setViewportSize({width:390,height:844});
      await open(f);
      const paths=await f.evaluate(()=>Pdf4AgentIntegrity.paths);
      row.localFiles=paths.length;
      for (const name of paths) {
        const dest=path.join(folder,name);
        await mkdir(path.dirname(dest),{recursive:true});
        await copyFile(path.join(cwd,name),dest);
      }
      const changed=path.join(folder,'js/entry.js');
      const bytes=await readFile(changed);bytes[0]^=1;await writeFile(changed,bytes);
      await verify(f,folder,'failed');
      assert.equal(await f.isDisabled('#privacyMode'),true);
      assert.match(await f.locator('#privacyIssues').innerText(),/js\/entry.js/);
      log('modifiedLocalAsset');
      await copyFile(path.join(cwd,'js/entry.js'),changed);
      await verify(f,values.root!==repo?cwd:folder);
      await clean(f);
      log('folderIntegrity');
      await f.locator('#privacyMode').tap();
      await f.waitForURL(entry+'?sensitive=1');await ready(f);
      await f.locator('html[data-privacy-gate="open"]').waitFor();
      assert.ok(await f.locator('#privacyBar[data-level=sensitive]').isVisible());
      assert.ok(await f.locator('#packageBtn').isHidden());
      assert.equal(await f.getAttribute('#fileInput','autocomplete'),'off');
      assert.equal(await f.evaluate(()=>document.documentElement.spellcheck),false);
      const nav=await f.evaluate(()=>{
        const link=document.createElement('a');
        link.href='https://privacy-test.invalid/';
        document.body.append(link);
        const cancelled=!link.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}));
        link.remove();
        return cancelled;
      });
      assert.ok(nav);
      log('enterAndBlockLinks');
      await f.locator('[data-flow="new"]').tap();
      await f.locator('#flowDialog[open]').waitFor();
      await network(f,false);
      await f.locator('#privacyDialog[open]').waitFor();
      await f.keyboard.press('Escape');
      assert.equal(await f.isVisible('#privacyDialog'),true);
      assert.equal(await f.isVisible('#flowDialog'),false);
      await f.locator('#flowFiles').setInputFiles(path.join(cwd,'tests/fixtures/workflow.pdf'));
      assert.equal(await f.locator('#flowFiles').evaluate(el=>el.files.length),0);
      await network(f,true);
      await f.locator('#privacyDialog').waitFor({state:'hidden'});
      assert.ok(await f.isVisible('#flowDialog'));
      await f.locator('[data-flow="close"]').tap();
      await clean(f);
      log('reconnectLock');
      await unexpected(f);
      await f.locator('#privacyDialog[open]').waitFor();
      assert.equal(await f.isVisible('#privacyClose'),false);
      await f.locator('#privacyMode').tap();
      await f.waitForURL(entry);await ready(f);await clean(f);
      log('requestLockAndExit');
      await f.goto(entry+'?sensitive=1');await ready(f);
      await inject(f);
      await f.locator('#privacyDialog[open]').waitFor();
      assert.equal(await f.isVisible('#privacyClose'),false);
      assert.equal(await f.isVisible('#homeView'),false);
      log('scriptLock');
      await f.context().close();
      assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
      row.pass=true;
      report.cases.push(row);
    } finally {await b.close();}
  }
  report.pass=true;
  if (values.record) {
    assert.equal(report.cases.length,2);
    await writeFile(path.join(repo,'tests/privacy-report.json'),JSON.stringify(report,null,2)+'\n');
  }
} finally {
  server.kill();
  await rm(tmp,{recursive:true,force:true});
}
