import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
const suites=['all-tools-ui','advanced-ui','reverse-office-ui','office-ui'];
const requested=process.argv.slice(2);
if(requested.some(id=>!suites.includes(id)))throw Error('Unknown UI suite');
const server=spawn(process.execPath,['scripts/serve.mjs'],{cwd:root,env:{...process.env,PORT:'0'},stdio:['ignore','pipe','inherit'],windowsHide:true});
let browser;
try {
  const [message]=await once(server.stdout,'data');
  const url=message.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  browser=await chromium.launch({channel:process.env.PDF4AGENT_BROWSER_CHANNEL || 'chrome'});
  for (const suite of requested.length?requested:suites) {
    const context=await browser.newContext();
    try {
      const page=await context.newPage();
      // The independent reader checks files written by the test harness. Keep
      // this traffic out of the application, which must never fetch user PDFs.
      await page.exposeFunction('__readFixture',async relative=>{
        if (!/^\/(?:output\/playwright\/[\w.-]+\/run-[\w.-]+|tests\/fixtures)\/[^/?#\\]+(?:\?(?:artifact|read)=\d+)?$/.test(relative))
          throw Error('Unexpected fixture path');
        const target=new URL(relative,url);
        if (target.origin!==url || !/^\/(?:tests\/fixtures|output\/playwright)\//.test(target.pathname)) throw Error('Invalid test location');
        const response=await context.request.get(target.href,{maxRedirects:0});
        try {return response.ok()?(await response.body()).toString('base64'):null;}
        finally {await response.dispose();}
      });
      await page.addInitScript(()=>{
        window.__testAsset=async path=>{
          const bytes=await window.__readFixture(path);
          return new Response(bytes===null?null:Uint8Array.from(atob(bytes),c=>c.charCodeAt(0)),{status:bytes===null?404:200});
        };
      });
      await page.goto(url,{waitUntil:'domcontentloaded'});
      await page.locator('[data-bricks-mounted="FeatureCard"]').first().waitFor();
      const run=vm.runInThisContext(await readFile('tests/'+suite+'.js','utf8'),{filename:suite});
      const result=await run(page);
      const privacy=await page.evaluate(()=>Pdf4AgentMonitor.snapshot());
      console.log(JSON.stringify({suite,privacy}));
      if (!privacy.supported || privacy.scripts || privacy.connections) process.exitCode=1;
      console.log(JSON.stringify(result));
      if (!result.pass)process.exitCode=1;
    } finally {await context.close();}
  }
} finally {
  await browser?.close();
  if (server.exitCode===null && !server.signalCode) {const closed=once(server,'close');server.kill();await closed;}
}
