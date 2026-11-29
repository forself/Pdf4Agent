async(page)=>{
  const findings=[];
  let phase='';
  page.on('console',message=>{if(message.type()==='error'&&message.text().includes('Content Security Policy'))findings.push({phase,message:message.text().slice(0,180)});});
  for(const mode of ['template','inert-template','dom-parser','safe-setHTML']){
    phase=mode;
    const result=await page.evaluate(mode=>{
      const source='<img src="data:image/png,invalid" onerror="window.__unsafeImportedHtml=true"><div onclick="window.__unsafeImportedHtml=true">text</div>';
      if(mode==='template'){const element=document.createElement('template');element.innerHTML=source;return 'parsed';}
      if(mode==='inert-template'){const inert=document.implementation.createHTMLDocument(''),element=inert.createElement('template');element.innerHTML=source;return 'parsed';}
      if(mode==='dom-parser'){new DOMParser().parseFromString(source,'text/html');return 'parsed';}
      const element=document.createElement('div');if(typeof element.setHTML!=='function')return 'not-supported';element.setHTML(source);return 'sanitized';
    },mode);
    await page.waitForTimeout(100);
    findings.push({phase,result});
  }
  return {findings,executed:await page.evaluate(()=>window.__unsafeImportedHtml===true)};
}
