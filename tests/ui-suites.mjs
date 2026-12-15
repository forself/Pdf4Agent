import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import vm from 'node:vm';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const suites=['all-tools-ui','advanced-ui','reverse-office-ui','office-ui','offline-ui','workflow-ui','workflow-file'];
const requested=process.argv.slice(2);
if(requested.some(id=>!suites.includes(id)))throw Error('Unknown UI suite');
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit'],windowsHide:true});
let browser;
try {
  const [message]=await once(server.stdout,'data');
  const url=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
  for (const suite of requested.length?requested:suites) {
    const disk=suite==='workflow-file';
    const context=await browser.newContext(disk ? {offline:true,serviceWorkers:'block',viewport:{width:390,height:844}} : {});
    try {
      const page=await context.newPage();
      const light = suite==='office-ui' && process.env.PDF4AGENT_OFFLINE_ONLY==='1';
      await page.goto(disk ? pathToFileURL('index.html').href : light ? url+'/?testModes=light' : url,{waitUntil:'domcontentloaded'});
      await page.locator('[data-bricks-mounted="FeatureCard"]').first().waitFor();
      const run=vm.runInThisContext(await readFile('tests/'+(disk?'workflow-ui':suite)+'.js','utf8'),{filename:suite});
      const result=await run(page);
      console.log(JSON.stringify(result));
      if (!result.pass)process.exitCode=1;
    } finally {await context.close();}
  }
} finally {
  await browser?.close();
  if (server.exitCode===null && !server.signalCode) {const closed=once(server,'close');server.kill();await closed;}
}
