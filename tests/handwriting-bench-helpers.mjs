function normalized(text) { return Array.from(text.normalize('NFC').replace(/\s/gu,'')); }
function editDistance(ref,hyp) {
  const a=normalized(ref), b=normalized(hyp); let row=b.map((_,i)=>i+1);
  row.unshift(0);
  for(const c of a) {
    const next=[row[0]+1];
    for(let i=0;i<b.length;i++) next.push(Math.min(row[i]+Number(c!==b[i]),row[i+1]+1,next[i]+1));
    row=next;
  }
  return row.at(-1);
}

async function openBrowserBench(page,{mode,source,pin}) {
  await page.evaluate(async ({mode,source,pin})=>{
    const report=()=>{}, t=s=>s;
    const pack=document.querySelector('#ablation-file').files[0];
    let parts, arrays;
    if(mode==='glm') {
      const files=await globalThis.Pdf4AgentGlmPack.read(pack,undefined,t,report);
      parts={files};arrays=Object.values(files);
    } else {
      const data=await pack.arrayBuffer();
      const hex=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),x=>x.toString(16).padStart(2,'0')).join('');
      if(hex!==pin.sha256)throw Error('Wrong PP model ZIP');
      const archive=await JSZip.loadAsync(data), partsByName={};
      for(const [name,file] of Object.entries(pin.files))partsByName[name]=await archive.file(file).async('uint8array');
      const {ortJS,wasmLoader,wasmBinary,...models}=partsByName;
      parts={runtime:{ortJS,wasmLoader,wasmBinary},models};arrays=Object.values(partsByName);
    }
    const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
    const worker=new Worker(url);
    function send(message, transfers) {
      return new Promise((resolve,reject)=>{
        let detectedBoxes;
        worker.onerror=e=>reject(Error(e.message));
        worker.onmessage=({data})=>{
          if(data.type==='benchDetected')detectedBoxes=data.boxes;
          else if(data.type==='ready'||data.type==='result')resolve({...data,detectedBoxes});
          else if(data.type==='error')reject(Error(data.message));
        };
        worker.postMessage(message,transfers);
      });
    }
    await send({type:'init',gpu:mode==='glm',...parts},Array.from(new Set(arrays.map(v=>v.buffer))));
    globalThis.diagnostic={send,stop(){worker.terminate();URL.revokeObjectURL(url);}};
  },{mode,source,pin});
}

export {normalized,editDistance,openBrowserBench};
