// Real loopback browser API + stdio MCP. All inputs are drawn here and no model is mocked.
// Run with node tests/scan-agents.mjs [--uvdoc]. The optional model must already
// be in dist/Pdf4Agent-uvdoc.zip. Temporary workspaces are under ignored output/.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {BrowserEngine} from '../mcp/browser.mjs';
import {MCPClient} from './mcp-client.mjs';
import {fixtures} from './scan-fixture.mjs';

const useModel=process.argv.includes('--uvdoc');
const output=fileURLToPath(new URL('../output/',import.meta.url));
await mkdir(output,{recursive:true});
const workspace=await mkdtemp(path.join(output,'scan-agents-'));
const driver=new BrowserEngine({timeout:60000});
const client=new MCPClient(workspace);
const corners=[0.21,0.09,0.80,0.09,0.92,0.93,0.08,0.93];
const expected=[840,Math.round(Math.hypot(130,924))];

// A known 84px sinusoidal bow. The red rule provides an independent real
// pixel measurement in the PDF, without reading the inferred correction grid.
function curvedNote() {
  const paper=document.createElement('canvas'), photo=document.createElement('canvas');
  paper.width=photo.width=1000;
  paper.height=photo.height=1450;
  const flat=paper.getContext('2d'), ctx=photo.getContext('2d');
  flat.fillStyle='#faf8ee';
  flat.fillRect(0,0,1000,1450);
  flat.fillStyle='#222';
  flat.font='bold 48px serif';
  flat.fillText('REFERENCE DOCUMENT  01',90,140);
  flat.font='24px serif';
  for (let i=0;i<33;i++) flat.fillText('The curved image grid should be straight after geometric restoration '+(i+1),90,200+34*i);
  flat.fillStyle='#b21f29';
  flat.fillRect(80,166,830,6);
  flat.fillStyle='#999';
  flat.fillRect(80,1340,830,3);
  ctx.fillStyle='#654';
  ctx.fillRect(0,0,1000,1450);
  for(let x=0; x<1000; x++) {
    ctx.drawImage(paper,x,0,1,1450,x,84*Math.sin(Math.PI*x/999),1,1366);
  }
  return photo.toDataURL().split(',')[1];
}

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
      let deviation,hash;
      if (w===1000 && (h===1450 || h===1366)) {
        const positions=[];
        for(let x=150; x<850; x++) {
          let sum=0, mass=0;
          for(let y=0; y<400; y++) {
            const i=(y*w+x)*4, weight=Math.max(0,data[i]-data[i+1]-50);
            sum+=y*weight;
            mass+=weight;
          }
          if (!mass) throw Error('Missing guide at column '+x);
          positions.push(sum/mass);
        }
        const mean=positions.reduce((s,y)=>s+y,0)/positions.length;
        deviation=Math.sqrt(positions.reduce((s,y)=>s+(y-mean)**2,0)/positions.length);
        hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)));
      }
      pages.push({size:[w,h],coloured,mid,dark,deviation,hash,stamp:sample(.17,.16),footer:sample(.84,.85),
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
  assert.deepEqual(web.properties.uvdocPack.required,['name','bytes']);
  assert.deepEqual(mcp.properties.uvdocPack.required,['path']);
  for(const key of ['autoCrop','corners','edges','rotation','filter','unwarpStrength']) {
    assert.ok(web.properties[key]);
    assert.deepEqual(mcp.properties[key],web.properties[key]);
  }
  const encoded=await driver.evaluate('('+fixtures.toString()+')()');
  encoded.push(await driver.evaluate('('+curvedNote.toString()+')()'));
  const photos=encoded.map((s,i)=>({name:['desk.png','blank.png','curved.png'][i],mime:'image/png',bytes:Buffer.from(s,'base64')}));
  const [desk,blankPhoto,curved]=photos;
  const corrupt={name:'invalid.zip',bytes:Buffer.from('Invalid UVDoc')};
  const model=useModel ? {name:'Pdf4Agent-uvdoc.zip',
    bytes:await readFile(new URL('../dist/Pdf4Agent-uvdoc.zip',import.meta.url))} : null;
  for (const file of [...photos,corrupt,model].filter(Boolean)) await writeFile(path.join(workspace,file.name),file.bytes);
  for (const transport of ['browser','mcp']) {
    async function run(options,files=[desk]) {
      const settings={paper:'original',margin:0,...options};
      if(transport==='browser') return driver.execute({tool:'scan',files,options:settings});
      if (settings.uvdocPack) settings.uvdocPack={path:settings.uvdocPack.name};
      // These corners are known from drawing the photo, not from looking at it.
      const args={inputs:files.map(f=>({path:f.name})),options:settings,...(settings.corners||settings.edges?{coordinatesFrom:'user'}:{})};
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
    async function scan(options,files=[desk]) {
      const result=await run(options,files);
      assert.equal(result.outputs.length,1);
      const {bytes}=result.outputs[0];
      assert.equal(Buffer.from(bytes).subarray(0,5).toString(),'%PDF-');
      await driver.upload({name:'scan.pdf',bytes},'window.scanResult');
      const pages=await driver.evaluate('('+rasterize.toString()+')()');
      assert.equal(pages.length,files.length);
      return {pages,warnings:result.warnings};
    }

    const auto=await scan({autoCrop:true,filter:'enhance'},[desk,blankPhoto]);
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

    const height=1366/1450;
    const region=[0,0,1,0,1,height,0,height];
    const edges=[.5,84/1450,1,height/2,.5,1,0,height/2];
    const [original]=(await scan({},[curved])).pages;
    const [straightened]=(await scan({corners:region,edges},[curved])).pages;
    assert.deepEqual(original.size,[1000,1450]);
    assert.deepEqual(straightened.size,[1000,1366]);
    assert.ok(original.deviation>12 && straightened.deviation<2.5);
    console.log('PASS',transport,'manual edges, guide deviation (px)',original.deviation,'to',straightened.deviation);

    if(model) {
      const [zero]=(await scan({uvdocPack:model,unwarpStrength:0},[curved])).pages;
      assert.deepEqual(zero.size,original.size);
      assert.deepEqual(zero.hash,original.hash);
      const [neural]=(await scan({uvdocPack:model,unwarpStrength:1},[curved])).pages;
      assert.deepEqual(neural.size,original.size);
      assert.ok(neural.deviation<original.deviation,'UVDoc rule deviation '+neural.deviation);
      assert.ok(neural.dark>20000);
      console.log('PASS',transport,'UVDoc at 0% and 100%, guide deviation (px)',zero.deviation,'to',neural.deviation);
    }
    const invalid=[{edges},{corners:region,edges:edges.slice(0,7)},
      {corners:region,edges:[.5,.8,1,.5,.5,.1,0,.5]},
      {unwarpStrength:0.5},{uvdocPack:corrupt},{uvdocPack:corrupt,unwarpStrength:1.01},
      {corners:[0,0]},{corners:[-0.1,...corners.slice(1)]},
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
