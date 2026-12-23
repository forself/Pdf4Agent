// Use the production camera editor and read back the downloaded PDF. No mocks or real documents.
import {chromium} from 'playwright';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createHash} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {mkdir,readFile} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const repo=fileURLToPath(new URL('../',import.meta.url));
const channel=process.argv[2]||'chrome';
const root=path.resolve(process.argv[3]||repo);
const pack=path.resolve(process.argv[4]||path.join(repo,'dist/Pdf4Agent-uvdoc.zip'));
const out=path.join(repo,'output/boundary-'+channel);
await mkdir(out,{recursive:true});

function fixture() {
  const page=document.createElement('canvas'), photo=document.createElement('canvas');
  const w=1000,h=1450;
  page.width=photo.width=w;page.height=1350;photo.height=h;
  const paper=page.getContext('2d'), desk=photo.getContext('2d');
  desk.fillStyle='#654';desk.fillRect(0,0,w,h);
  paper.fillStyle='#faf8ed';paper.fillRect(0,0,w,page.height);
  paper.fillStyle='#252924';
  paper.font='bold 46px serif';paper.fillText('A WALK IN THE WOODS',92,112);
  paper.font='24px serif';
  for (let j=0;j<32;j++) {
    const text=['The footpath followed the stream until the last stone bridge came into view.',
      'She opened the map and traced the route past the old mill to the lake.',
      'Above the trees a narrow trail climbed toward a clearing on the hillside.'];
    paper.fillText(text[j%3],90,180+34*j+(j>14?54:0));
  }
  paper.fillStyle='#007baa';paper.fillRect(85,687,830,8);
  paper.fillStyle='#252924';paper.fillText('42',484,1318);
  for (let i=0;i<w;i++) {
    const u=i/(w-1);
    desk.drawImage(page,i,0,1,1350,i,Math.round(80*4*u*(1-u)),1,1350);
  }
  return photo.toDataURL().split(',')[1];
}

async function measure(pdf) {
  let c=document.querySelector('#scanSurface');
  if (pdf) {
    const bytes=Uint8Array.from(atob(pdf),x=>x.charCodeAt(0));
    const image=new Image();image.src=(await PDFTools.thumbnail(bytes,0,1.6)).url;await image.decode();
    c=document.createElement('canvas');c.width=image.naturalWidth;c.height=image.naturalHeight;
    c.getContext('2d').drawImage(image,0,0);
  }
  const {width:w,height:h}=c;
  const data=c.getContext('2d').getImageData(0,0,w,h).data;
  const ys=[];
  for (let x=Math.round(.2*w);x<.8*w;x+=4) {
    let ysum=0,n=0;
    for (let y=Math.floor(h*.25);y<h*.75;y++) {
      const pos=4*(x+y*w);
      if (data[pos+2]-data[pos]>80 && data[pos+1]-data[pos]>55) { ysum+=y; n++; }
    }
    if (n) ys.push(ysum/n);
  }
  if(ys.length<w*.09) throw Error('Missing cyan rule');
  const mean=ys.reduce((a,b)=>a+b,0)/ys.length;
  return Math.sqrt(ys.reduce((a,b)=>a+(b-mean)**2,0)/ys.length)/h*1000;
}

async function test(url,width,height) {
  const local=url.startsWith('file:');
  const p=await browser.newPage({offline:local,serviceWorkers:'block',hasTouch:true,viewport:{width,height}});
  const issues=[];
  p.setDefaultTimeout(24000);
  p.on('pageerror',e=>issues.push(e.message));
  p.on('request',r=>{if(/^https?:/.test(r.url()) && (local || !r.url().startsWith(url+'/') || r.method()!=='GET')) issues.push(r.url());});
  const handle=i=>p.locator('[data-handle="'+i+'"]');
  const btn=k=>p.locator('[data-boundary="'+k+'"]');
  const scan=k=>p.locator('[data-scan="'+k+'"]');
  const positions=()=>p.locator('[data-handle]').evaluateAll(bs=>bs.filter(b=>!b.hidden).map(b=>[parseFloat(b.style.left),parseFloat(b.style.top)]));
  const ready=async()=>{
    await p.waitForFunction(()=>!document.querySelector('#runBtn').disabled && document.querySelector('#cancelBtn').classList.contains('hidden'));
    await p.locator('#scanSheet').waitFor();
  };
  async function move(i,x,y) {
    // Tapping the curve control scrolls the toolbar into view. Raw mouse
    // coordinates do not auto-scroll to a handle below the phone viewport.
    const surface=p.locator('#scanSheet');
    await surface.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    const box=await handle(i).boundingBox(),sheet=await surface.boundingBox();
    const start=[box.x+box.width/2,box.y+box.height/2];
    assert.ok(await handle(i).evaluate((el,[cx,cy])=>el.contains(document.elementFromPoint(cx,cy)),start),
      'Scan handle '+i+' must be visible and unobstructed at '+start.join(', '));
    await p.mouse.move(...start);
    await p.mouse.down(); await p.mouse.move(sheet.x+x*sheet.width,sheet.y+y*sheet.height,{steps:7}); await p.mouse.up();
  }
  async function save() {
    await ready();
    const before=await p.evaluate(()=>pdfToolboxDiagnostics());
    await p.tap('#runBtn');
    const [d]=await Promise.all([p.waitForEvent('download'),p.tap('[data-save="0"]')]);
    const data=await readFile(await d.path());
    if(before.previewResults.length)assert.equal(createHash('sha256').update(data).digest('hex'),before.previewResults[0].sha256);
    return await p.evaluate(measure,data.toString('base64'));
  }
  const snap=async name=>{
    await p.locator('#scanBoundary').evaluate(n=>n.scrollIntoView({block:'start'}));
    await p.waitForTimeout(100);
    await p.screenshot({path:path.join(out,width+'-'+name+'.png')});
  };
  try{
    await p.goto(url);await p.tap('[data-tool=scan]');
    await p.locator('#workspace').waitFor();
    const photo={name:'bent.png',mimeType:'image/png',buffer:Buffer.from(await p.evaluate(fixture),'base64')};
    await p.tap('label[for=scanAutoInput]');
    await p.setInputFiles('#fileInput',photo);
    await ready();
    await scan('processed').tap();await p.locator('#scanSheet').waitFor();
    const raw=await p.evaluate(measure);
    await scan('raw').tap(); await snap('before');
    await move(2,1,1350/1450);await move(3,0,1350/1450);
    await btn('bend').tap();
    await move(4,.5,80/1450);await move(6,.5,1430/1450);
    await ready();await snap('handles');
    const geometry=await positions();
    assert.equal(geometry.length,8);
    assert.ok(geometry[4][1]>4 && geometry[6][1]>97,JSON.stringify(geometry));
    await btn('lock').tap();assert.ok(await handle(0).isDisabled());assert.ok(await scan('full').isDisabled());
    await scan('processed').tap(); await snap('manual');
    const manual=await p.evaluate(measure),manualPdf=await save();
    console.log('Manual curve',channel,width,{raw,manual,manualPdf});
    assert.ok(raw>4 && manual<1.2 && manualPdf<1.2);
    await scan('raw').tap();
    const [chooser]=await Promise.all([p.waitForEvent('filechooser'),scan('retake').tap()]);
    await chooser.setFiles(photo);await ready();
    assert.deepEqual(await positions(),geometry);
    assert.ok(await handle(2).isDisabled());
    await p.setInputFiles('#fileInput',photo);await ready();
    assert.equal((await positions()).length,4);
    await p.locator('#scanStrip button').first().tap();
    await btn('batch').tap();await ready();
    await p.setInputFiles('#fileInput',photo);await ready();
    for(const b of await p.locator('#scanStrip button').all()) {
      await b.tap();await p.locator('#scanSheet').waitFor();
      assert.deepEqual(await positions(),geometry);
      assert.ok(await scan('detect').isDisabled());
    }
    await scan('earlier').tap();await ready();
    await btn('restore').tap();await ready();
    assert.ok(await handle(0).isEnabled());
    await p.locator('#scanStrip button').last().tap();await p.locator('#scanSheet').waitFor();
    assert.equal((await positions()).length,4);
    await p.locator('#scanStrip button').first().tap();await p.locator('#scanSheet').waitFor();
    assert.ok(await handle(0).isDisabled());assert.deepEqual(await positions(),geometry);
    await p.tap('#clearBtn');
    await p.setInputFiles('#fileInput',photo);await ready();
    assert.equal((await positions()).length,4);
    await btn('lock').tap();await btn('ai').tap();
    assert.equal(await p.locator('#uvDownload').isVisible(),!local);
    await p.setInputFiles('#uvPack',{name:'bad.zip',mimeType:'application/zip',buffer:Buffer.from('wrong')});
    await p.waitForFunction(()=>document.querySelector('#uvStatus').textContent.includes('驗證失敗'));
    await p.setInputFiles('#uvPack',pack);
    await btn('uvCancel').tap();await ready();
    assert.equal(await p.locator('#uvLevels').isVisible(),false);
    if(await btn('loadUV').isVisible())await p.setInputFiles('#uvPack',pack);
    else await btn('uvRun').tap();
    await p.locator('#uvLevels').waitFor();await ready();await snap('uvdoc');
    const ai=await p.evaluate(measure),aiPdf=await save();
    console.log('AI curve',channel,width,{raw,ai,aiPdf});
    assert.ok(ai<raw && aiPdf<raw);
    await p.tap('[data-level="0.5"]'); await ready();
    const half=await p.evaluate(measure);
    assert.ok(half<raw && half>ai);
    await btn('uvCompare').tap();await ready();
    assert.ok(Math.abs(await p.evaluate(measure)-raw)<.001);
    await btn('uvResume').tap();await ready();
    assert.ok(Math.abs(await p.evaluate(measure)-half)<.001);
    await btn('uvUndo').tap();await ready();
    assert.ok(Math.abs(await p.evaluate(measure)-raw)<.001);
    await scan('raw').tap();assert.ok(await handle(0).isDisabled());
    await btn('unlock').tap(); assert.ok(await handle(0).isEnabled());
    assert.deepEqual(issues,[]);
    assert.deepEqual(await p.evaluate(()=>Pdf4AgentMonitor.snapshot().events),[]);
    console.log('PASS',channel,local?'offline sensitive':'HTTP','lock, retake, reorder, restore, clear, pack rejection, cancel, strength, undo');
  } catch(e) {
    await p.screenshot({path:path.join(out,width+'-failure.png')});
    console.error('Status',await p.locator('#uvStatus').textContent({timeout:1000}).catch(()=>''),issues);
    throw e;
  } finally {await p.close();}
}
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},windowsHide:true,stdio:['ignore','pipe','inherit']});
try {
  const [data]=await once(server.stdout,'data');
  await test(pathToFileURL(path.join(root,'index.html')).href+'?sensitive=1',390,844);
  await test(data.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0],1440,1024);
} finally {server.kill();await browser.close();}
