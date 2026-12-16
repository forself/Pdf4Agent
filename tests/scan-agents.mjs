// Real loopback browser API + stdio MCP. All inputs are drawn here and no model is mocked.
// Run with node tests/scan-agents.mjs. The temporary workspace is under ignored output/.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BrowserEngine} from '../mcp/browser.mjs';
import {MCPClient} from './mcp-client.mjs';
import {fixtures} from './scan-fixture.mjs';

const output=fileURLToPath(new URL('../output/',import.meta.url));
await mkdir(output,{recursive:true});
const workspace=await mkdtemp(path.join(output,'scan-agents-'));
const driver=new BrowserEngine({timeout:60000});
const client=new MCPClient(workspace);
const corners=[0.21,0.09,0.80,0.09,0.92,0.93,0.08,0.93];
const expected=[840,Math.round(Math.hypot(130,924))];

// Read back the final PDFs with PDF.js, including the pixels at both marker
// positions, a patch of paper, and a count of intermediate and non-gray pixels.
async function rasterize() {
  const pdfjs=await import('/vendor/pdfjs/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
  const doc=await pdfjs.getDocument({data:window.scanResult.bytes.slice(),isEvalSupported:false}).promise;
  const pages=[];
  try {
    for (let i=1; i<=doc.numPages; i++) {
      const page=await doc.getPage(i);
      const viewport=page.getViewport({scale:4/3});
      const canvas=document.createElement('canvas');
      const w=canvas.width=Math.round(viewport.width), h=canvas.height=Math.round(viewport.height);
      const ctx=canvas.getContext('2d',{willReadFrequently:true});
      await page.render({viewport,canvasContext:ctx}).promise;
      const {data}=ctx.getImageData(0,0,w,h);
      const sample=(x,y)=>{
        const p=(Math.floor(y*h)*w+Math.floor(x*w))*4;
        return Array.from(data.subarray(p,p+3));
      };
      let coloured=0,mid=0,dark=0;
      for(let j=0; j<data.length; j+=4) {
        if(data[j]!==data[j+1] || data[j]!==data[j+2]) coloured++;
        if(data[j]>5 && data[j]<250) mid++;
        if(data[j]<120) dark++;
      }
      pages.push({size:[w,h],coloured,mid,dark,stamp:sample(.17,.16),footer:sample(.84,.85),
        paper:sample(.35,.89),rotatedStamp:sample(.84,.17),rotatedFooter:sample(.15,.84)});
    }
    return pages;
  } finally {
    delete window.scanResult;
    await doc.destroy();
  }
}

try {
  await driver.ready();
  const catalog=await driver.evaluate('window.pdf4agent.getCatalog()');
  const web=catalog.tools.find(t=>t.id==='scan').inputSchema.properties.options;
  const listed=await client.request('tools/list').promise;
  const mcp=listed.result.tools.find(t=>t.name==='pdf4agent.scan').inputSchema.properties.options;
  for(const key of ['autoCrop','corners','rotation','filter']) {
    assert.ok(web.properties[key]);
    assert.deepEqual(mcp.properties[key],web.properties[key]);
  }
  const encoded=await driver.evaluate('('+fixtures.toString()+')()');
  const photos=encoded.map((s,i)=>({name:i?'blank.png':'desk.png',mime:'image/png',bytes:Buffer.from(s,'base64')}));
  for (const file of photos) await writeFile(path.join(workspace,file.name),file.bytes);
  for (const transport of ['browser','mcp']) {
    async function run(options,count=1) {
      const files=photos.slice(0,count);
      const settings={paper:'original',margin:0,...options};
      if(transport==='browser') return driver.execute({tool:'scan',files,options:settings});
      const args={inputs:files.map(f=>({path:f.name})),options:settings};
      const packet=await client.request('tools/call',{name:'pdf4agent.scan',arguments:args}).promise;
      if (packet.error) throw Object.assign(new Error(packet.error.message),{code:packet.error.code});
      const result=packet.result.structuredContent;
      if (packet.result.isError) throw Object.assign(new Error(result.error.message),{code:result.error.code});
      for(const meta of result.outputs) {
        meta.bytes=await readFile(path.join(workspace,meta.path));
        assert.equal(meta.bytes.length,meta.size);
        assert.equal(createHash('sha256').update(meta.bytes).digest('hex'),meta.sha256);
      }
      return result;
    }
    async function scan(options,count=1) {
      const result=await run(options,count);
      assert.equal(result.outputs.length,1);
      const {bytes}=result.outputs[0];
      assert.equal(Buffer.from(bytes).subarray(0,5).toString(),'%PDF-');
      await driver.upload({name:'scan.pdf',bytes},'window.scanResult');
      const pages=await driver.evaluate('('+rasterize.toString()+')()');
      assert.equal(pages.length,count);
      return {pages,warnings:result.warnings};
    }

    const auto=await scan({autoCrop:true,filter:'enhance'},2);
    const [crop,blank]=auto.pages;
    assert.equal(auto.warnings.length,1,JSON.stringify(auto));
    assert.match(auto.warnings[0],/Page 2.*full frame/i);
    assert.deepEqual(blank.size,[360,280]);
    assert.equal(blank.dark,0);
    assert.ok(crop.size.every((n,i)=>Math.abs(n-expected[i])<50),JSON.stringify(crop));
    assert.ok(crop.stamp[0]>crop.stamp[1]+90 && crop.footer[2]>crop.footer[0]+45,JSON.stringify(crop));
    assert.ok(crop.paper.every(c=>c>249),JSON.stringify(crop));
    assert.ok(crop.dark>18000);
    console.log('PASS',transport,'auto crop + enhance',crop.size,'and blank-page fallback',blank.size);

    const manual=await scan({corners,filter:'gray',rotation:90});
    const [rotated]=manual.pages;
    assert.deepEqual(manual.warnings,[]);
    assert.deepEqual(rotated.size,[expected[1],expected[0]]);
    assert.equal(rotated.coloured,0);
    assert.ok(Math.abs(rotated.rotatedStamp[0]-82)<5,JSON.stringify(rotated));
    assert.ok(Math.abs(rotated.rotatedFooter[0]-34)<5);
    assert.ok(rotated.mid>rotated.size[0]*rotated.size[1]*0.9);
    const [binary]=(await scan({corners,filter:'bw'})).pages;
    assert.deepEqual(binary.size,expected);
    assert.equal(binary.coloured,0);
    assert.equal(binary.mid,0);
    assert.ok(binary.dark>30000 && binary.dark<250000);
    assert.deepEqual(binary.stamp,[0,0,0]);
    assert.deepEqual(binary.paper,[255,255,255]);
    console.log('PASS',transport,'manual perspective + clockwise grayscale',rotated.size,'+ binary',binary.size);

    const invalid=[{corners:[0,0]},{corners:[-0.1,...corners.slice(1)]},
      {corners:[0,0,1,1,1,0,0,1]},{corners,autoCrop:true},{filter:'unknown'},{rotation:45}];
    for(const options of invalid) {
      await assert.rejects(run(options),err=>err.code==='VALIDATION_ERROR'||(transport==='mcp'&&err.code===-32602));
    }
    console.log('PASS',transport,invalid.length,'invalid options rejected');
  }
  // Edge starts component extension targets even with --disable-extensions.
  // These browser-internal URLs are blocked by the same CDP policy as external
  // requests. Record them separately and fail on every other blocked URL.
  assert.deepEqual(driver.blocked.filter(url=>!url.startsWith('chrome-extension://')),[]);
  console.log('PASS no browser API network blocks. Blocked extension URLs:',driver.blocked.length);
  assert.deepEqual(client.invalid,[]);
  for (const file of photos) assert.deepEqual(await readFile(path.join(workspace,file.name)),file.bytes);
} finally { await Promise.all([driver.close(),client.close()]); }
