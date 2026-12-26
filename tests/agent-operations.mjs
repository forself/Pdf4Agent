// Real stdio MCP and browser: the operations that replace the web's interactive
// steps, and the gate for calls that need vision. Run one part or all of them:
// node tests/agent-operations.mjs [video|sight|files|packs]
// Packs need dist/Pdf4Agent-translation.zip and dist/Pdf4Agent-handwriting.zip.
import assert from 'node:assert/strict';
import {copyFile,mkdir,mkdtemp,readFile,rm,stat,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BrowserEngine} from '../mcp/browser.mjs';
import {VisionGate} from '../mcp/vision.mjs';
import {MCPClient} from './mcp-client.mjs';
import {printedSheets,printLost} from './scan-print-fixture.mjs';
import {videoFixture} from './scan-video-fixture.mjs';

const parts=process.argv.slice(2), wants=name=>!parts.length || parts.includes(name);
const root=fileURLToPath(new URL('../',import.meta.url)), fixtures=path.join(root,'tests/fixtures');
await mkdir(path.join(root,'output'),{recursive:true});
const workspace=await mkdtemp(path.join(root,'output','agent-operations-'));
const client=new MCPClient(workspace);
const put=(name,data)=>writeFile(path.join(workspace,name),data);
const text=async output=>readFile(path.join(workspace,output.path),'utf8');
const call=async(tool,inputs,options,more)=>(await client.call(tool,{inputs:inputs.map(path=>({path})),...(options?{options}:{}),...more})).structuredContent;
const good=async(...args)=>{const result=await call(...args);assert.equal(result.ok,true,args[0]+': '+JSON.stringify(result.error));return result;};
const bad=async(code,...args)=>{const {ok,error}=await call(...args);assert.equal(ok,false,args[0]+' must fail');assert.equal(error.code,code,JSON.stringify(error));return error;};
const pageCount=async file=>(await client.call('inspect',{input:file})).structuredContent.pageCount;
// Two seconds of a sheet lying still, as a camera would record it.
async function filmSheet(png) {
  const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d'), chunks=[], recorder=new MediaRecorder(canvas.captureStream(15),{mimeType:'video/webm;codecs=vp8',videoBitsPerSecond:12000000});
  recorder.ondataavailable=e=>chunks.push(e.data);
  const stopped=new Promise(done=>recorder.onstop=done);
  recorder.start();
  for (let i=0; i<30; i++) {ctx.drawImage(image,0,0);ctx.fillStyle=i%2?'#000':'#111';ctx.fillRect(0,0,2,2);await new Promise(done=>setTimeout(done,67));}
  recorder.stop();await stopped;
  const bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());
  let binary='';for (let i=0; i<bytes.length; i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(binary);
}
let passed=0;
async function test(name,work) {const start=Date.now();await work();passed++;console.log('PASS '+name+' ('+((Date.now()-start)/1000).toFixed(1)+' s)');}

try {
  for (const name of ['sample-three-pages.pdf','reverse-office-source.pdf','advanced-scan.pdf','sample.png','advanced-signature.png']) await copyFile(path.join(fixtures,name),path.join(workspace,name));

  if (wants('video')) {
    const driver=new BrowserEngine({timeout:60000});
    try {
      await driver.ready();
      const {result}=await driver.cdp.send('Runtime.evaluate',{expression:'('+videoFixture+')()',awaitPromise:true,returnByValue:true},driver.session,90000);
      await put('pages.webm',Buffer.from(result.value,'base64'));
    } finally {await driver.dispose();}
    await test('scan turns a video into one page per sheet, in order and readable',async()=>{
      const {outputs:[pdf],warnings}=await good('scan',['pages.webm']);
      assert.equal(await pageCount(pdf.path),3);
      const {pages,duration}=pdf.report.video;
      assert.equal(duration,8.5);
      assert.deepEqual(pages.map(p=>p.page),[1,2,3]);
      assert.ok(pages[0].time<pages[1].time && pages[1].time<pages[2].time);
      assert.ok(warnings.some(w=>/Page 3 .*restored/.test(w)),'the page under the hand is reported');
      const {outputs:[read]}=await good('ocr',[pdf.path],{language:'eng',scale:2});
      const {outputs:[plain]}=await good('extract-text',[read.path]);
      const sheets=(await text(plain)).split('\f');
      for (const [i,code] of ['2158','3612','7843'].entries()) assert.ok(sheets[i].includes(code),'page '+(i+1)+' shows '+code);
    });
    await test('video-pages returns alternatives, exact moments, halves and hand scores',async()=>{
      const all=await good('video-pages',['pages.webm'],{frames:'all',handCheck:true});
      assert.equal(all.video.pages,3);
      assert.ok(all.outputs.length>6 && all.outputs.every(o=>o.mime==='image/jpeg' && o.page.handScore>=0 && o.page.handScore<=1));
      const split=await good('video-pages',['pages.webm'],{times:[1,4.5],bookSpread:{rtl:true}});
      assert.deepEqual(split.outputs.map(o=>[o.page.time,o.page.half]),[[1,1],[1,2],[4.5,1],[4.5,2]]);
      const pdf=await good('scan',all.outputs.filter(o=>!o.page.choice).map(o=>o.path),{pages:[{autoCrop:true},{rotation:90},null]});
      assert.equal(await pageCount(pdf.outputs[0].path),3);
    });
    await test('video errors say what to do',async()=>{
      await bad('VALIDATION_ERROR','video-pages',['pages.webm'],{times:[99]});
      await bad('VALIDATION_ERROR','scan',['pages.webm','sample.png']);
      await bad('VALIDATION_ERROR','scan',['pages.webm'],{pages:[null]});
      await put('broken.mp4',Buffer.concat([Buffer.from([0,0,0,24]),Buffer.from('ftypisom'),Buffer.alloc(400)]));
      assert.match((await bad('VIDEO_UNSUPPORTED','scan',['broken.mp4'])).message,/H\.264 MP4/);
    });
  }

  if (wants('sight')) {
    await test('the tool list marks what needs vision',async()=>{
      const {tools}=(await client.request('tools/list').promise).result;
      const marks=Object.fromEntries(tools.filter(t=>t._meta).map(t=>[t.name.slice(10),t._meta['io.github.forself/pdf4agent-vision']]));
      assert.deepEqual(marks,{view:'required',scan:'conditional',images:'conditional',edit:'conditional',sign:'conditional',redact:'conditional','redact-raster':'conditional','edit-blocks':'conditional','translation-edit':'conditional',workflow:'conditional'});
      for (const tool of tools.filter(t=>t._meta)) assert.match(tool.description,/vision/);
    });
    const corners=[.1,.1,.9,.1,.9,.9,.1,.9];
    let sheets;
    const driver=new BrowserEngine({timeout:60000});
    try {
      await driver.ready();
      sheets=await driver.evaluate('('+printedSheets+')()');
      for (const {name,png} of sheets) await put(name+'.png',Buffer.from(png,'base64'));
      const {png}=sheets.find(s=>s.name==='numbers at the right');
      const {result}=await driver.cdp.send('Runtime.evaluate',{expression:'('+filmSheet+')('+JSON.stringify(png)+')',awaitPromise:true,returnByValue:true},driver.session,60000);
      await put('printed.webm',Buffer.from(result.value,'base64'));
    } finally {await driver.dispose();}
    await test('automatic crops keep every line whole, or keep the photo and say so',async()=>{
      const {data:{images}}=await good('analyze-images',sheets.map(s=>s.name+'.png'),{detect:'paper'});
      const result=await good('scan',sheets.map(s=>s.name+'.png'),{autoCrop:true,paper:'original',margin:0});
      for (const [i,{name,ink,outline}] of sheets.entries()) {
        const flat=images[i].corners, warned=result.warnings.some(w=>w.startsWith('Page '+(i+1)+':'));
        assert.equal(warned,!flat,name+': a photo that stays whole is reported, a crop is not');
        if (!flat) {assert.ok(['heading band','white on white','whole page'].includes(name),name+' was not found');continue;}
        const found=[0,2,4,6].map(k=>flat.slice(k,k+2));
        assert.equal(printLost(found,ink),0,name+' lost print');
        const error=Math.max(...found.flatMap((p,j)=>p.map((v,k)=>Math.abs(v-outline[j][k]))));
        assert.ok(error<.02,name+' is off by '+error);
      }
      const read=async inputs=>{
        const {outputs:[pdf]}=await good('scan',inputs,{autoCrop:true});
        const {outputs:[seen]}=await good('ocr',[pdf.path],{language:'eng',scale:2});
        const {outputs:[plain]}=await good('extract-text',[seen.path]);
        return (await text(plain)).split('\f');
      };
      const [lines,numbers]=await read(['serif 26.png','numbers at the right.png']);
      for (const n of [1,11,21]) assert.match(lines,new RegExp('line '+n+'\\b'));
      for (const n of [1090,1468,1846]) assert.ok(numbers.includes(n),numbers);
      const [filmed]=await read(['printed.webm']);
      for (const n of [1090,1468,1846]) assert.ok(filmed.includes(n),filmed);
    });
    await test('a caller without vision is refused before any work, and told what to use',async()=>{
      for (const args of [['view',['sample-three-pages.pdf']],['scan',['sample.png'],{corners}],['images',['sample.png'],{imageCuts:[{y:[.5]}]}]]) {
        const start=Date.now(), error=await bad('VISION_REQUIRED',...args);
        assert.equal(error.retryable,false);
        assert.match(error.message,/Without vision, use /);
        assert.ok(Date.now()-start<200,'refused without starting the browser');
      }
      const error=await bad('VISION_REQUIRED','redact',['advanced-scan.pdf'],{x:10,y:10,width:20,height:5});
      assert.match(error.message,/no text layer/);
      await bad('VISION_REQUIRED','edit-blocks',['advanced-scan.pdf'],{edits:[{page:1,action:'delete',area:{x:10,y:10,width:50,height:20}}]});
      await bad('VISION_REQUIRED','view',['sample.png'],undefined,{visionToken:'made-up'});
    });
    await test('work that needs no eyes stays open',async()=>{
      await good('redact',['sample-three-pages.pdf'],{x:10,y:10,width:20,height:5,range:'1'});
      await good('sign',['sample-three-pages.pdf'],{signatureImage:{path:'advanced-signature.png'}});
      await good('scan',['sample.png'],{autoCrop:true});
      await good('scan',['sample.png'],{corners},{coordinatesFrom:'user'});
      await good('redact',['advanced-scan.pdf'],{x:10,y:10,width:20,height:5},{coordinatesFrom:'user'});
      const {data:{images:[photo]}}=await good('analyze-images',['serif 26.png']);
      assert.equal(photo.corners?.length,8,'the paper is found');
      await good('scan',['serif 26.png'],{corners:photo.corners});
      await bad('VISION_REQUIRED','scan',['serif 26.png'],{corners:photo.corners.map(v=>v+.01)});
    });
    await test('three wrong answers close the picture test for good',async()=>{
      const check=args=>client.call('vision-check',args);
      for (let left=2;left>=0;left--) {
        const first=await check({});
        const {challenge,triesLeft,question}=first.structuredContent;
        assert.equal(triesLeft,left);
        assert.deepEqual(first.content.map(c=>c.type),['text','image']);
        assert.ok(!/[A-Z0-9]{5}/.test(question),'the code is not in the text');
        const reply=(await check({challenge,answer:'00000'})).structuredContent.error;
        assert.equal(reply.code,left?'VISION_FAILED':'VISION_UNAVAILABLE');
      }
      for (let i=0;i<3;i++) {
        const {error}=(await check({})).structuredContent;
        assert.deepEqual([error.code,error.retryable],['VISION_UNAVAILABLE',false]);
      }
      const error=await bad('VISION_UNAVAILABLE','view',['sample.png']);
      assert.ok(!error.ifYouCanSeeImages);
      await good('extract-text',['sample-three-pages.pdf']);
    });
    await test('the right answer opens the tools, once per picture and only for its holder',async()=>{
      let drawn;
      const engine={ready:async()=>{},evaluate:async code=>{drawn=JSON.parse(code.slice(code.lastIndexOf(')(')+2,-1));return 'png';}}, gate=new VisionGate(), {signal}=new AbortController();
      const colours={red:'#b3261e',green:'#1b6e3c',blue:'#1f4fa3',orange:'#a85800'};
      const solve=({value})=>({challenge:value.challenge,answer:drawn.find(b=>b.fill===colours[value.question.match(/the (\w+) box/)[1]]).text.toLowerCase()});
      const reply=solve(await gate.open(engine,signal)), {visionToken}=gate.answer(reply);
      const view={id:'view',vision:'required'};
      assert.equal(gate.check(view,{visionToken}),true);
      assert.throws(()=>gate.check(view,{}),{code:'VISION_REQUIRED'});
      assert.throws(()=>gate.answer(reply),{code:'VISION_FAILED'},'a picture works once');
      for (let i=0;i<3;i++) await gate.open(engine,signal);
      await assert.rejects(gate.open(engine,signal),{code:'VISION_UNAVAILABLE'},'unanswered pictures count');
      assert.equal(gate.check(view,{visionToken}),true,'an agent that passed keeps its access');
    });
  }

  if (wants('files')) {
    await test('blocks can be read, replaced and deleted',async()=>{
      const {data}=await good('read-blocks',['reverse-office-source.pdf'],{pages:'1'});
      const title=data.pages[0].blocks.find(b=>b.text==='R1 ORIGINAL PAGE'), other=data.pages[0].blocks.find(b=>b.text==='日本語');
      const {outputs:[edited]}=await good('edit-blocks',['reverse-office-source.pdf','sample.png'],{edits:[
        {page:1,action:'text',id:title.id,text:'新的標題'},{page:1,action:'image',id:other.id,image:2}]});
      assert.deepEqual(edited.report.flattenedPages,[]);
      const {data:after}=await good('read-blocks',[edited.path],{pages:'1'}), blocks=after.pages[0].blocks;
      assert.ok(blocks.some(b=>b.text==='新的標題') && !blocks.some(b=>['R1 ORIGINAL PAGE','日本語'].includes(b.text)));
      assert.ok(blocks.some(b=>b.kind==='image'));
      await bad('VALIDATION_ERROR','edit-blocks',['sample-three-pages.pdf'],{edits:[{page:1,action:'delete',id:'t999'}]});
    });
    await test('a library file is searchable, protected and portable',async()=>{
      await put('lease.md','# 租賃契約\n承租人可於 30 天前通知提前解約，違約金為一個月租金。押金 20,000 元。');
      const first=await good('library-update',['lease.md','sample-three-pages.pdf','advanced-scan.pdf'],{newPassword:'secret',learn:[{from:'合约',to:'合約'}]});
      assert.equal(first.data.added.length,2);
      assert.ok(first.warnings.some(w=>/advanced-scan\.pdf has no text/.test(w)));
      const lib=first.outputs[0].path, query=options=>good('library-query',[lib],{password:'secret',...options});
      await bad('VALIDATION_ERROR','library-query',[lib],{action:'list'});
      assert.equal((await query({action:'search',query:'提前終止'})).data.results[0].title,'lease.md');
      assert.match((await query({action:'passages',query:'押金多少？'})).data.passages[0].snippet,/20,000/);
      assert.equal((await query({action:'correct',query:'合约內容'})).data.text,'合約內容');
      const pdf=first.data.documents.find(d=>d.type==='application/pdf');
      const {outputs:[copy]}=await query({action:'export',document:pdf.id});
      assert.deepEqual(await readFile(path.join(workspace,copy.path)),await readFile(path.join(fixtures,'sample-three-pages.pdf')));
      const second=await good('library-update',[lib],{password:'secret',newPassword:'',remove:[pdf.id]});
      assert.equal((await good('library-query',[second.outputs[0].path],{action:'list'})).data.documents.length,1);
    });
    await test('an agent can translate a text itself, with checks, terms and memories',async()=>{
      await put('note.txt','The contract ends on 31 March 2026.\fPlease sign the form.');
      const {outputs:[project],data}=await good('translation-project',['note.txt'],{source:'en',target:'zh-Hant',password:'p4'});
      assert.deepEqual(data.items.map(i=>[i.source,i.translation]),[['The contract ends on 31 March 2026.',''],['Please sign the form.','']]);
      await bad('VALIDATION_ERROR','translation-edit',[project.path],{password:'wrong'});
      const edits=[{page:1,translation:'合約於 2026 年 3 月 30 日結束。'},{page:2,translation:'請在表單上簽名。',remember:true}];
      const wrong=await good('translation-edit',[project.path],{password:'p4',edits,check:true,export:'pdf'});
      assert.ok(wrong.data.issues.some(i=>i.code==='date' && i.page===1),'the wrong date is found');
      assert.equal(await pageCount(wrong.outputs[1].path),2);
      const right=await good('translation-edit',[wrong.outputs[0].path],{password:'p4',edits:[{page:1,translation:'合約於 2026 年 3 月 31 日結束。'}],terms:[{source:'form',target:'表格',previous:'表單'}],includeEdited:true,check:true,export:'txt'});
      assert.deepEqual(right.data.issues,[]);
      assert.match(await text(right.outputs[1]),/3 月 31 日[\s\S]*請在表格上簽名/);
      const {outputs:[library]}=await good('translation-edit',[wrong.outputs[0].path],{password:'p4',export:'library'});
      const again=await good('translation-project',['note.txt',library.path],{source:'en',target:'zh-Hant'});
      assert.equal(again.data.items[1].translation,'請在表單上簽名。');
    });
    await test('the handwriting dictionary works without a pack',async()=>{
      const {outputs:[file]}=await good('handwriting-dictionary',[],{add:[{from:'己經',to:'已經'},{from:'末',to:'未',right:'來'}]});
      const {data}=await good('handwriting-dictionary',[file.path],{remove:[{from:'己經',to:'已經'}]});
      assert.deepEqual(data.entries,[{from:'末',to:'未',left:'',right:'來',count:1}]);
    });
  }

  if (wants('packs')) {
    const available=[];
    for (const name of ['translation','handwriting']) if (await stat(path.join(root,'dist/Pdf4Agent-'+name+'.zip')).catch(()=>null)) {available.push(name);await copyFile(path.join(root,'dist/Pdf4Agent-'+name+'.zip'),path.join(workspace,name+'.zip'));}
    else console.log('SKIP '+name+': dist/Pdf4Agent-'+name+'.zip is not here');
    if (available.includes('translation')) await test('a preserved PDF project is translated, moved, extended and exported',async()=>{
      const translationPack={path:'translation.zip'};
      const {outputs:[project],data}=await good('translation-project',['reverse-office-source.pdf'],{source:'en',target:'zh-Hant',layout:'preserve',translationPack});
      assert.ok(data.translated && data.items.some(i=>/[一-鿿]/.test(i.translation)));
      const result=await good('translation-edit',[project.path],{edits:[{page:1,block:1,translation:'原始頁面',placement:{right:20,down:6,size:18}}],export:'pdf'});
      const {data:blocks}=await good('read-blocks',[result.outputs[1].path],{pages:'1'});
      const moved=blocks.pages[0].blocks.find(b=>b.text==='原始頁面');
      assert.ok(moved && Math.abs(moved.x-60)<3,'moved 20 points to the right: '+JSON.stringify(moved));
      const again=await good('translation-edit',[project.path],{edits:[{page:2,block:1,source:'Price list'}],translate:true,translationPack});
      assert.match(again.data.items[0].translation,/價/);
    });
    if (available.includes('handwriting')) await test('handwriting corrections can be reviewed and taught',async()=>{
      const pack={ocrMode:'handwriting',handwritingPack:{path:'handwriting.zip'}};
      const {outputs:[,scan,review]}=await good('ocr',['advanced-scan.pdf'],{...pack,reviewCorrections:true});
      const line=review.report.pages[0].lines[0].text, next='X'+Array.from(line).slice(1).join('');
      const {outputs:[pdf,notes],data}=await good('ocr-review',[scan.path,review.path],{lines:[{page:1,line:1,text:next}]});
      assert.ok(data.text[0].startsWith(next));
      const {outputs:[plain]}=await good('extract-text',[pdf.path]);
      assert.match(await text(plain),/^XFFLINE/m);
      const undone=await good('ocr-review',[scan.path,notes.path],{revert:[notes.report.pages[0].lines[0].corrections[0].id]});
      assert.ok(undone.data.text[0].startsWith(line));
      const {outputs:[dictionary]}=await good('handwriting-dictionary',[],{add:data.dictionaryTerms.map(({from,to})=>({from,to}))});
      const taught=await good('ocr',['advanced-scan.pdf'],{...pack,dictionaryFile:{path:dictionary.path},reviewCorrections:true});
      assert.ok(taught.outputs[0].size>0);
      await bad('VALIDATION_ERROR','ocr',['advanced-scan.pdf'],{reviewCorrections:true});
    });
  }
  assert.equal(client.stderr,'');
  console.log('PASS '+passed+' agent operation checks');
} finally {
  await client.close();
  await rm(workspace,{recursive:true,force:true,maxRetries:5,retryDelay:200});
}
