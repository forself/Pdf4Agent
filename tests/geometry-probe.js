async (page) => page.evaluate(async()=>{
  const source=new Uint8Array(await(await fetch('/tests/fixtures/sample-three-pages.pdf')).arrayBuffer());
  const pdfjs=await import('/vendor/pdfjs/pdf.mjs');pdfjs.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
  const results=[];
  for(const tool of ['watermark','page-numbers']){
    const options=tool==='watermark'?{text:'VISIBLE TEST',angle:0,size:22,position:'top',opacity:.5}:{start:7,format:'P{page}/{total}',position:'bottom-right'};
    const[output]=await PDFTools.process({tool,files:[{name:'probe.pdf',bytes:source,type:'application/pdf'}],options});
    const task=pdfjs.getDocument({data:output.bytes.slice(),isEvalSupported:false});const doc=await task.promise;
    try{for(let i=1;i<=doc.numPages;i++){const p=await doc.getPage(i),v=p.getViewport({scale:1}),content=await p.getTextContent();for(const item of content.items.filter(item=>item.str.includes('VISIBLE TEST')||/^P\d+\//.test(item.str))){const transform=pdfjs.Util.transform(v.transform,item.transform);results.push({tool,page:i,width:v.width,height:v.height,text:item.str,x:transform[4],y:transform[5],inside:transform[4]>=0&&transform[4]<=v.width&&transform[5]>=0&&transform[5]<=v.height});}}}finally{await doc.destroy();}
  }
  return results;
})
