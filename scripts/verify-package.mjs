import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import JSZip from 'jszip';
import {descriptor, readDescriptor} from '../js/release-archive.js';
import {excludedOfficeRuntime} from './office-distribution.mjs';
const root=fileURLToPath(new URL('../',import.meta.url));
const packaged=await readFile(path.join(root,'dist/Pdf4Agent.zip'));
const archive=await JSZip.loadAsync(packaged);
const bytes=async file=>{if(!archive.file(file))throw Error('ZIP missing '+file);return archive.file(file).async('nodebuffer');};
const json=async file=>JSON.parse((await bytes(file)).toString());
const hash=value=>createHash('sha256').update(value).digest('hex');
const snapshot=await json('lib/SNAPSHOT.json');let componentFiles=0;
for(const [library,manifest]of Object.entries(snapshot.content.libraries))for(const entry of manifest.entries){const name='lib/'+library+'/'+entry.path,content=await bytes(name);if(hash(content)!==entry.sha256)throw Error('ZIP component mismatch: '+name);componentFiles++;}
const legal=await json('licenses/license-files.json');for(const entry of legal.entries)if(hash(await bytes(entry.path))!==entry.sha256)throw Error('ZIP license mismatch: '+entry.path);
const offline=await json('offline-manifest.json'),digest=createHash('sha256');
const descriptorBytes=await bytes(descriptor), release=await readDescriptor(descriptorBytes);
if(!descriptorBytes.equals(await readFile(path.join(root,descriptor))))throw Error('Release descriptor differs from workspace');
if(Object.keys(archive.files).length!==release.files.length+1)throw Error('Unexpected ZIP members');
for(const entry of release.files){const data=await bytes(entry.path);if(entry.bytes!==data.length||entry.sha256!==hash(data)||!data.equals(await readFile(path.join(root,entry.path))))throw Error('Release content mismatch: '+entry.path);}
if(!packaged.equals(await readFile(path.join(root,'downloads/Pdf4Agent.zip'))))throw Error('Static download differs');
if(!(await readFile(path.join(root,'downloads/Pdf4Agent.zip.sha256'),'utf8')).startsWith(hash(packaged)+'  Pdf4Agent.zip'))throw Error('Static download checksum differs');
for(const file of offline.files){digest.update(file);digest.update(await bytes(file));}
if(digest.digest('hex').slice(0,20)!==offline.version)throw Error('Offline resource bytes do not match the ZIP manifest.');
const reports=['verification','advanced-verification','ocr-verification','offline-verification','office-verification','office-independent','advanced-engine-verification','advanced-native-verification','forms-verification','forms-independent','reverse-office-verification','reverse-office-independent','reverse-office-desktop','pdf-office-export-engine','office-export-writers-verification'];
for(const name of reports){
 const file='tests/'+name+'-report.json';
 const report=await json(file);if(report.pass!==true)throw Error('ZIP includes failed or missing verification: '+file);
}
const reverseUI=await json('tests/reverse-office-verification-report.json');
const ui=await json('tests/release-ui-report.json');
if(ui.version!==release.version||!ui.pass||Object.values(ui.suites).some(s=>[...s.cases,...s.checks].some(c=>c.pass!==true)))throw Error('Failed release UI verification');
const api=await json('tests/api-verification-report.json'),catalog=await json('api/catalog.json');
if(!api.pass||api.tools.length!==catalog.tools.length||catalog.tools.some(t=>!api.tools.some(r=>r.id===t.id&&r.pass)))throw Error('Static API output coverage differs from the catalog');
const crossOrigin=await json('tests/api-cross-origin-report.json');
if(!crossOrigin.pass || !crossOrigin.checks.length || crossOrigin.checks.some(c=>c.pass!==true))throw Error('Failed cross-origin API integration report');
const mcp=await json('tests/mcp-verification-report.json');
if(!mcp.passed||mcp.failed!==0||mcp.cases.some(c=>c.status!=='PASS'))throw Error('Failed MCP integration report');
for(const file of ['LICENSE','AGENTS.md','api/README.md','mcp/README.md','mcp/server.mjs','api/client.js','api/catalog.json','licenses/PUBLICATION-AUDIT.md'])await bytes(file);
const desktop=await json('tests/reverse-office-desktop-report.json');
for(const format of ['docx','xlsx','pptx']){
 const checked=reverseUI.cases.find(item=>item.format===format&&item.scenario==='all');
 const opened=desktop.cases.find(item=>item.format===format);
 if(!checked?.pass||!opened?.pass||checked.details.sha256!==opened.inputSha256)throw Error('Desktop test does not match the browser download: '+format);
}
for(const name of Object.keys(archive.files))if(/(^|\/)(node_modules|\.git|obsolete-android)(\/|$)/.test(name)||excludedOfficeRuntime(name))throw Error('Unexpected development/private content in ZIP: '+name);
for(const file of ['index.html','sw.js','README.md','VALIDATION.md','CAPABILITIES.md','THIRD_PARTY_NOTICES.md','b4a.lock.json'])await bytes(file);
console.log('PASS ZIP round-trip: '+release.files.length+' release files, '+componentFiles+' Bricks4Agent files, '+legal.entries.length+' legal files, '+offline.files.length+' offline resources, '+api.tools.length+' API outputs and '+mcp.passed+' MCP checks.');
