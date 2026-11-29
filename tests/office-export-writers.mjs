import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import JSZip from 'jszip';
import {write,inferPage,spreadsheetValue} from '../js/office-export-writers.js';
globalThis.JSZip=JSZip;
const directory=path.resolve('output/playwright/office-export-writers');await fs.mkdir(directory,{recursive:true});
const reports=[];
const rightAligned={width:600,height:800,items:[
 {text:'Description',x:30,y:30,width:75,height:12,fontSize:12},{text:'Amount',x:220,y:30,width:60,height:12,fontSize:12},
 {text:'Small',x:30,y:60,width:40,height:12,fontSize:12},{text:'2',x:275,y:60,width:5,height:12,fontSize:12},
 {text:'Large',x:30,y:90,width:45,height:12,fontSize:12},{text:'12345.67',x:245,y:90,width:35,height:12,fontSize:12},
 {text:'Code',x:30,y:120,width:40,height:12,fontSize:12},{text:'00123',x:255,y:120,width:25,height:12,fontSize:12}
]};
const inferred=inferPage(rightAligned);
assert.equal(inferred.columns.length,2,'right-aligned numeric column must not split by differing left edges');
assert.deepEqual(inferred.cells.filter(cell=>cell.column===1).map(cell=>cell.text),['Amount','2','12345.67','00123']);
assert.deepEqual(inferred.cells.filter(cell=>cell.column===0).map(cell=>cell.text),['Description','Small','Large','Code']);
assert.equal(new Set(inferred.cells.map(cell=>cell.row+':'+cell.column)).size,inferred.cells.length);
reports.push({name:'right-aligned numeric column and separate text column',pass:true,columns:inferred.columns});
const indented=inferPage({width:600,height:800,items:[
 {text:'TABLE TITLE',x:40,y:20,width:120,height:18,fontSize:18},
 ...[50,80,110].flatMap((y,index)=>[{text:index?'ALPHA':'ITEM',x:50,y,width:50,height:12,fontSize:12},{text:index?'2':'QTY',x:280,y,width:30,height:12,fontSize:12},{text:index?'12.50':'PRICE',x:420,y,width:40,height:12,fontSize:12}]),
 {text:'TOTAL',x:40,y:150,width:50,height:12,fontSize:12},{text:'25.00',x:420,y:150,width:40,height:12,fontSize:12}
]});
assert.equal(indented.columns.length,3,'nearby title/total must share first real detail column');assert.equal(indented.cells.find(cell=>cell.text==='TABLE TITLE').column,0);assert.equal(indented.cells.find(cell=>cell.text==='ITEM').column,0);assert.equal(indented.cells.find(cell=>cell.text==='TOTAL').column,0);
reports.push({name:'nearby title and total do not create empty leading column',pass:true,columns:indented.columns});
for(const literal of ['00123','=SUM(A1:A2)','9007199254740993','1234567890123456','_x0041_'])assert.equal(spreadsheetValue(literal).type,'inlineStr',literal);
assert.deepEqual(spreadsheetValue('12.50'),{type:'n',value:12.5,formatCode:'0.00'});assert.equal(spreadsheetValue('2').value,2);
reports.push({name:'safe values, identifiers, formulas and decimal formatting',pass:true});
await assert.rejects(write('docx',{pages:[{width:1585,height:600,items:[{text:'too wide'}]}]}),{code:'PDF_OFFICE_PAGE_SIZE'});
await assert.rejects(write('xlsx',{pages:[{width:600,height:800,tables:[{rows:[['A'.repeat(32768)]]}]}]}),{code:'PDF_OFFICE_SHEET_LIMIT'});
await write('docx',{pages:[{width:1584,height:600,items:[{text:'legal maximum'}]}]});
await write('xlsx',{pages:[{width:600,height:800,tables:[{rows:[['A'.repeat(32767)]]}]}]});
reports.push({name:'Word page and Excel cell hard limits reject unsafe output',pass:true});
const stress={width:600,height:60000,items:Array.from({length:20000},(_,index)=>({text:'ROW '+index,x:30,y:index*3,width:30,height:2,fontSize:2}))};
const began=performance.now(),stressResult=inferPage(stress),milliseconds=Math.round(performance.now()-began);assert.equal(stressResult.rows.length,20000);assert.equal(stressResult.columns.length,1);assert.ok(milliseconds<5000,'bounded inference took '+milliseconds+'ms');
reports.push({name:'20,000 distinct rows without quadratic search',pass:true,milliseconds});
const image=new Uint8Array(await fs.readFile('tests/fixtures/sample.png'));
const special='繁體中文 < > & " quotes \' € ￥ 😀';
const model={metadata:{title:'Editable <PDF> & Office',author:'Local test'},pages:[
 {number:3,width:400,height:600,items:[{text:'R3 '+special,x:25,y:30,width:350,height:16,fontSize:16,bold:true},{text:'00123',x:30,y:85,width:40,height:12,fontSize:12},{text:'=SUM(A1:A2)',x:140,y:85,width:90,height:12,fontSize:12},{text:'9007199254740993',x:280,y:85,width:100,height:12,fontSize:12},{text:'_x0041_',x:30,y:115,width:60,height:12,fontSize:12},{text:'_x005F_x0041_',x:140,y:115,width:100,height:12,fontSize:12},{text:'12.50',x:280,y:115,width:40,height:12,fontSize:12}],images:[{bytes:image,mime:'image/png',x:250,y:160,width:80,height:100,isBackground:true}]},
 {number:1,width:800,height:400,items:[{text:'R1 SECOND SELECTED PAGE',x:30,y:30,width:300,height:20,fontSize:20},{text:'Rotated 90',x:500,y:100,width:100,height:16,fontSize:16,rotation:90}],images:[]}
]};
const original=structuredClone(model);
for(const format of ['docx','xlsx','pptx']){
 const source=format==='pptx'?structuredClone(model):model;if(format==='pptx'){source.pages[0].items[0].color='FFFFFF';source.pages[0].images[0]={...source.pages[0].images[0],x:0,y:0,width:400,height:600};}
 const result=await write(format,source,{});assert.equal(result.extension,format);assert.equal(result.bytes[0],80);assert.equal(result.bytes[1],75);const zip=await JSZip.loadAsync(result.bytes);assert.ok(zip.file('[Content_Types].xml'));await fs.writeFile(path.join(directory,'writer.'+format),result.bytes);reports.push({name:format+' standard editable package',pass:true,bytes:result.bytes.length,warningKeys:result.warningKeys});
}
assert.deepEqual(model,original,'writers must not mutate source model or image bytes');
const cancelled=new AbortController();cancelled.abort();await assert.rejects(write('docx',model,{signal:cancelled.signal}),{name:'AbortError'});
const active=new AbortController();await assert.rejects(write('pptx',model,{signal:active.signal,onProgress:()=>active.abort()}),{name:'AbortError'});reports.push({name:'preflight and active cancellation',pass:true});
const table=await write({format:'xlsx',pages:[{number:9,width:600,height:800,tables:[{rows:[['Text',true,12.5],['00123','=2+2','9007199254740993']]}]}]});await fs.writeFile(path.join(directory,'explicit-table.xlsx'),table.bytes);
const python=String.raw`
import sys,zipfile,posixpath,re,json,xml.etree.ElementTree as E
from pathlib import Path
root=Path(sys.argv[1]);reports=[]
NS={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main','s':'http://schemas.openxmlformats.org/spreadsheetml/2006/main','p':'http://schemas.openxmlformats.org/presentationml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
REL='http://schemas.openxmlformats.org/package/2006/relationships'
def decode(text):return re.sub(r'_x([0-9A-Fa-f]{4})_',lambda m:chr(int(m.group(1),16)),text or '')
for file in sorted(root.glob('*.???x')):
 with zipfile.ZipFile(file) as z:
  names=set(z.namelist());xml={name:E.fromstring(z.read(name)) for name in names if name.endswith(('.xml','.rels'))}
  for name,tree in xml.items():
   if name.endswith('.rels'):
    owner=posixpath.dirname(posixpath.dirname(name))
    for rel in tree:
     if rel.get('TargetMode')=='External':continue
     target=posixpath.normpath(posixpath.join(owner,rel.get('Target')))
     assert target in names,(name,target)
  for override in xml['[Content_Types].xml']:
   if override.tag.endswith('Override'):assert override.get('PartName').lstrip('/') in names
  if file.suffix=='.docx':
   doc=xml['word/document.xml'];text=''.join(doc.itertext());assert '繁體中文 < > & " quotes' in text and text.index('R3 ')<text.index('R1 SECOND')
   sections=doc.findall('.//w:sectPr',NS);assert len(sections)==2
   assert [(s.find('w:pgSz',NS).get('{'+NS['w']+'}w'),s.find('w:pgSz',NS).get('{'+NS['w']+'}h')) for s in sections]==[('8000','12000'),('16000','8000')]
   assert doc.find('.//w:drawing',NS) is not None
  elif file.suffix=='.xlsx':
   cells=[]
   for name,tree in xml.items():
    if name.startswith('xl/worksheets/sheet') and name.endswith('.xml'):
     refs=[]
     for cell in tree.findall('.//s:c',NS):
      refs.append(cell.get('r'));assert cell.find('s:f',NS) is None
      value=decode(''.join(cell.find('s:is',NS).itertext())) if cell.get('t')=='inlineStr' else cell.findtext('s:v',namespaces=NS)
      cells.append((cell.get('t'),value))
     assert len(refs)==len(set(refs)),refs
   for value in ['00123','=SUM(A1:A2)' if file.name.startswith('writer') else '=2+2','9007199254740993']:assert ('inlineStr',value) in cells,(value,cells)
   if file.name.startswith('writer'):
    assert ('inlineStr','_x0041_') in cells and ('inlineStr','_x005F_x0041_') in cells,cells
    assert ('n','12.5') in cells
    formats=[n.get('formatCode') for n in xml['xl/styles.xml'].findall('s:numFmts/s:numFmt',NS)];assert '0.00' in formats
    assert [s.get('name') for s in xml['xl/workbook.xml'].findall('s:sheets/s:sheet',NS)]==['Page 3','Page 1']
  else:
   first=xml['ppt/slides/slide1.xml'];texts=[n.text for n in first.findall('.//a:t',NS)];assert texts[0].startswith('R3 繁體中文')
   children=list(first.find('p:cSld/p:spTree',NS));assert next(i for i,n in enumerate(children) if n.tag.endswith('pic'))<next(i for i,n in enumerate(children) if n.tag.endswith('sp'))
   assert first.find('.//a:srgbClr',NS).get('val')=='FFFFFF'
   assert xml['ppt/slides/slide2.xml'].find('.//a:xfrm[@rot="5400000"]',NS) is not None
  reports.append({'file':file.name,'xmlParts':len(xml),'pass':True})
print(json.dumps(reports,ensure_ascii=False))
`;
const independent=JSON.parse(execFileSync('python',['-c',python,directory],{encoding:'utf8',env:{...process.env,PYTHONUTF8:'1'}}));reports.push({name:'independent XML, relationships, editable semantics and Xstring round-trip',pass:true,files:independent});
const report={suite:'editable-ooxml-writers',recordedAt:new Date().toISOString(),pass:true,checks:reports.length,reports};
await fs.writeFile(path.join(directory,'verification.json'),JSON.stringify(report,null,2)+'\n');await fs.writeFile('tests/office-export-writers-verification-report.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));
