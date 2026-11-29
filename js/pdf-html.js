/* Local, deliberately restricted HTML snapshots. No URL fetching or HTML scripts. */
(function(global){
 'use strict';
 const base=document.currentScript.src;
 let renderer;
 function loadRenderer(){return renderer||(renderer=new Promise((resolve,reject)=>{if(global.html2canvas){resolve(global.html2canvas);return;}const script=document.createElement('script');script.src=new URL('../lib/ui_components/vendor/html2canvas/html2canvas.min.js',base).href;script.onload=()=>resolve(global.html2canvas);script.onerror=()=>{renderer=null;reject(new Error('無法載入本機 HTML 轉換引擎。'));};document.head.append(script);}));}
 function abort(signal){if(signal?.aborted)throw new DOMException('','AbortError');}
 const allowed=new Set('P DIV SPAN H1 H2 H3 H4 H5 H6 UL OL LI TABLE THEAD TBODY TFOOT TR TH TD BR HR STRONG B EM I U S BLOCKQUOTE PRE CODE IMG'.split(' '));
 const forbidden=new Set('HEAD TITLE META BASE SCRIPT STYLE LINK IFRAME OBJECT EMBED FORM INPUT BUTTON TEXTAREA SELECT SVG MATH AUDIO VIDEO SOURCE NOSCRIPT TEMPLATE'.split(' '));
 function safeContent(source,target){
  for(const child of source.childNodes){
   if(child.nodeType===Node.TEXT_NODE){target.append(document.createTextNode(child.textContent));continue;}
   if(child.nodeType!==Node.ELEMENT_NODE||forbidden.has(child.tagName))continue;
   if(!allowed.has(child.tagName)){safeContent(child,target);continue;}
   const el=document.createElement(child.tagName.toLowerCase());
   if(child.tagName==='IMG'){
    const src=child.getAttribute('src')||'';
    if(!/^data:image\/(?:png|jpeg);base64,[A-Za-z0-9+/=\s]+$/i.test(src)||src.length>28*1048576)continue;
    el.src=src;el.alt=child.getAttribute('alt')||'';
   }
   if(['TH','TD'].includes(child.tagName))for(const key of ['colspan','rowspan']){const value=Number(child.getAttribute(key));if(Number.isInteger(value)&&value>0&&value<=100)el.setAttribute(key,String(value));}
   safeContent(child,el);target.append(el);
  }
 }
 async function process({files,options={},signal,onProgress}){
  if(files.length!==1)throw new Error('請選取一份 HTML。');abort(signal);
  if(files[0].bytes.length>5*1048576)throw new Error('HTML 檔案請小於 5 MB。');
  // Parse in a detached, inert document so imported event attributes are never
  // compiled under the live page's CSP. Only the allowlisted rebuilt nodes
  // below enter the active document.
  const inert=document.implementation.createHTMLDocument('');
  const template=inert.createElement('template');template.innerHTML=new TextDecoder().decode(files[0].bytes);
  const host=document.createElement('div');host.className='html-print-sheet';safeContent(template.content,host);
  if(!host.textContent.trim()&&!host.querySelector('img'))throw new Error('HTML 沒有可轉換的安全內容。');
  document.body.append(host);
  try{
   await document.fonts.ready;await Promise.all(Array.from(host.querySelectorAll('img'),image=>image.decode()));abort(signal);
   if(host.scrollHeight>48000||host.scrollWidth*host.scrollHeight>48000000)throw new Error('HTML 內容過大，請分成較小的檔案。');
   onProgress?.({current:1,total:3});const render=await loadRenderer();abort(signal);
   const canvas=await render(host,{backgroundColor:'#ffffff',scale:1,logging:false,useCORS:false,allowTaint:false});abort(signal);
   const pdf=await PDFLib.PDFDocument.create(),pageHeight=Math.round(canvas.width*841.89/595.28);
   for(let y=0;y<canvas.height;y+=pageHeight){
    abort(signal);const part=document.createElement('canvas');part.width=canvas.width;part.height=Math.min(pageHeight,canvas.height-y);
    part.getContext('2d').drawImage(canvas,0,y,part.width,part.height,0,0,part.width,part.height);
    const image=await pdf.embedPng(part.toDataURL('image/png')),page=pdf.addPage([595.28,841.89]);const height=part.height*595.28/part.width;
    page.drawImage(image,{x:0,y:841.89-height,width:595.28,height});part.width=part.height=0;
   }
   canvas.width=canvas.height=0;onProgress?.({current:3,total:3});
   const name=String(options.outputName||files[0].name.replace(/\.[^.]+$/,'')).replace(/\.pdf$/i,'')+'.pdf';
   return[{name,bytes:await pdf.save(),mime:'application/pdf'}];
  }finally{host.remove();}
 }
 global.PDFHTML=Object.freeze({process});
})(window);
