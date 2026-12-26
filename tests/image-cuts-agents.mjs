// Exercise the browser API and stdio MCP with real PNG/JPEG bytes.
// node tests/image-cuts-agents.mjs
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {PDFDocument} from 'pdf-lib';
import {normalizeOptions} from '../api/catalog.js';
import {BrowserEngine} from '../mcp/browser.mjs';
import {MCPClient} from './mcp-client.mjs';

const output=fileURLToPath(new URL('../output/',import.meta.url));
await mkdir(output,{recursive:true});
const workspace=await mkdtemp(path.join(output,'image-cuts-'));
const driver=new BrowserEngine({timeout:60000});
const client=new MCPClient(workspace);

// Unequal width and height in all four regions make page order independently
// observable in the PDF MediaBoxes without access to the renderer's state.
function fixture(){
  const canvas=document.createElement('canvas');
  canvas.width=160;canvas.height=120;
  const ctx=canvas.getContext('2d');
  for(const [x,y,color] of [[0,0,'red'],[40,0,'green'],[0,72,'blue'],[40,72,'black']]){
    ctx.fillStyle=color;ctx.fillRect(x,y,160,120);
  }
  const spread=canvas.toDataURL().split(',')[1];
  canvas.width=90;canvas.height=200;
  ctx.fillStyle='yellow';ctx.fillRect(0,0,90,200);
  return [spread,canvas.toDataURL('image/jpeg').split(',')[1]];
}

try{
  await driver.ready();
  const catalog=await driver.evaluate('window.pdf4agent.getCatalog()');
  const listed=(await client.request('tools/list').promise).result.tools;
  const schema=catalog.tools.find(t=>t.id==='images').optionsSchema.properties.imageCuts;
  assert.ok(schema);
  assert.deepEqual(listed.find(t=>t.name==='pdf4agent.images').inputSchema.properties.options.properties.imageCuts,schema);
  assert.deepEqual([...catalog.tools,...catalog.operations].filter(t=>t.optionsSchema.properties.imageCuts).map(t=>t.id),['images']);
  assert.deepEqual(listed.filter(t=>t.inputSchema.properties.options?.properties.imageCuts).map(t=>t.name),['pdf4agent.images']);
  assert.throws(()=>normalizeOptions('images',{imageCuts:new Array(1)}),{code:'VALIDATION_ERROR'});
  assert.throws(()=>normalizeOptions('images',{imageCuts:[{x:[NaN]}]}),{code:'VALIDATION_ERROR'});
  assert.throws(()=>normalizeOptions('scan',{imageCuts:[{}]}),{code:'VALIDATION_ERROR'});

  const png=await driver.evaluate('('+fixture.toString()+')()');
  const files=png.map((value,i)=>({name:i?'cover.jpg':'spread.png',bytes:Buffer.from(value,'base64')}));
  const inputs=files.map(file=>({path:file.name}));
  for(const file of files)await writeFile(path.join(workspace,file.name),file.bytes);
  const [tl,tr,bl,br,cover]=[[30,54],[90,54],[30,36],[90,36],[67.5,150]];
  const grid={x:[.25],y:[.6]};
  for(const transport of ['browser','mcp']){
    async function run(imageCuts){
      const options={paper:'original',margin:0};
      if(imageCuts!==undefined)options.imageCuts=imageCuts;
      if(transport==='browser'){
        const result=await driver.execute({tool:'images',files,options});
        assert.equal(result.outputs.length,1);
        return result.outputs[0].bytes;
      }
      const packet=await client.request('tools/call',{name:'pdf4agent.images',arguments:{inputs,options,...(imageCuts?{coordinatesFrom:'user'}:{})}}).promise;
      if(packet.error)throw Object.assign(new Error(packet.error.message),{code:packet.error.code});
      const result=packet.result.structuredContent;
      if(packet.result.isError)throw Object.assign(new Error(result.error.message),{code:result.error.code});
      assert.equal(result.outputs.length,1);
      return readFile(path.join(workspace,result.outputs[0].path));
    }
    async function verify(cuts,expected){
      const doc=await PDFDocument.load(await run(cuts));
      assert.deepEqual(doc.getPages().map(page=>[page.getWidth(),page.getHeight()]),expected);
    }
    await verify(undefined,[[120,90],cover]);
    await verify([grid,null],[tl,tr,bl,br,cover]);
    await verify([{...grid,order:'rtl'},{}],[tr,tl,br,bl,cover]);
    await verify([{...grid,order:'column'},null],[tl,bl,tr,br,cover]);
    await verify([{...grid,order:'column-rtl'},null],[tr,br,tl,bl,cover]);
    await verify([{x:[.25,.75]},{y:[.4]}],[[30,90],[60,90],[30,90],[67.5,60],[67.5,90]]);
    console.log('PASS',transport,'images default, mixed PNG/JPEG, all four reading orders, single-axis lines and per-file grids');
    const invalid=[[],[null],[null,null,null],...[
      {x:[0]},{y:[1]},{x:[.7,.2]},{x:[.3,.3]},{x:['0.2']},{y:[.001]},{x:[.25,.251]},
      {x:[.5],order:'reverse'},{extra:1},{x:Array.from({length:50},(_,i)=>(i+1)/51),y:[.5]}
    ].map(item=>[item,null])];
    for(const cuts of invalid)await assert.rejects(run(cuts),err=>err.code==='VALIDATION_ERROR'||(transport==='mcp'&&err.code===-32602));
    console.log('PASS',transport,invalid.length,'invalid grids rejected, including rounded pixel collisions');
  }
  for(const file of files)assert.deepEqual(await readFile(path.join(workspace,file.name)),file.bytes);
  assert.deepEqual(driver.blocked.filter(url=>!url.startsWith('chrome-extension://')),[]);
  assert.deepEqual(client.invalid,[]);
}finally{
  await Promise.all([driver.close(),client.close()]);
}
