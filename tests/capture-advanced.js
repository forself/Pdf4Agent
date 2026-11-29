async(page)=>{
 await page.waitForFunction(()=>window.__ADVANCED_DONE__===true);
 const report=await page.evaluate(()=>({suite:'advanced-pdf-engine',recordedAt:new Date().toISOString(),done:window.__ADVANCED_DONE__,checks:window.__ADVANCED_RESULTS__,pass:window.__ADVANCED_RESULTS__.length===17&&window.__ADVANCED_RESULTS__.every(item=>item.pass)}));
 const event=page.waitForEvent('download');await page.evaluate(value=>{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));link.download='advanced-engine-report.json';link.click();},report);
 await(await event).saveAs('tests/advanced-engine-verification-report.json');
 const manifest=await page.evaluate(()=>window.__ADVANCED_ARTIFACTS__.map(({name,tool,case:caseName,mime})=>({name,tool,case:caseName,mime})));
 for(let index=0;index<manifest.length;index++){
  const download=page.waitForEvent('download');await page.evaluate(index=>{const result=window.__ADVANCED_ARTIFACTS__[index],link=document.createElement('a');link.href=URL.createObjectURL(new Blob([result.bytes],{type:result.mime}));link.download=result.name;link.click();},index);
  await(await download).saveAs('output/playwright/advanced-native/'+manifest[index].name);
 }
 const listing=page.waitForEvent('download');await page.evaluate(value=>{const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}));link.download='manifest.json';link.click();},manifest);await(await listing).saveAs('output/playwright/advanced-native/manifest.json');
 await page.screenshot({path:'output/playwright/advanced-engine-final.png',fullPage:true,animations:'disabled'});
 return {pass:report.pass,count:report.checks.length,checks:report.checks};
}
