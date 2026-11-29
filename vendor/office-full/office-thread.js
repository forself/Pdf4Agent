/* Application integration, based on allotropia/zetajs convertpdf (MIT). */
'use strict';
Module.zetajs.then(zetajs=>{
  const css=zetajs.uno.com.sun.star,context=zetajs.getUnoComponentContext();
  const desktop=css.frame.Desktop.create(context),port=zetajs.mainPort;
  const property=(Name,Value)=>new css.beans.PropertyValue({Name,Value});
  const short=value=>new zetajs.Any(zetajs.type.short,value);
  // Abort password, link-update and format dialogs rather than blocking an
  // invisible frame. Never execute document macros or refresh external links.
  const interactions=zetajs.unoObject([css.task.XInteractionHandler],{handle(request){
    for(const item of request.getContinuations()){
      const abort=item.queryInterface(zetajs.type.interface(css.task.XInteractionAbort));
      if(abort){abort.select();break;}
    }
  }});
  port.onmessage=event=>{
    const request=event.data;if(request.cmd!=='convert')return;
    let document;
    try{
      const filters={docx:'writer_pdf_Export',xlsx:'calc_pdf_Export',pptx:'impress_pdf_Export'};
      if(!filters[request.format])throw Error('Unsupported format');
      document=desktop.loadComponentFromURL('file://'+request.from,'_blank',0,[property('Hidden',true),property('ReadOnly',true),property('UpdateDocMode',short(css.document.UpdateDocMode.NO_UPDATE)),property('MacroExecutionMode',short(css.document.MacroExecMode.NEVER_EXECUTE)),property('InteractionHandler',interactions)]);
      if(!document)throw Error('Document load failed');
      // The provider build's default tagged export contains malformed structure
      // trees for some documents. Export ordinary PDF explicitly; do not imply
      // PDF/UA conformance. Public filter options are documented by LibreOffice.
      const filterData=new zetajs.Any(zetajs.type.sequence(zetajs.type.struct(css.beans.PropertyValue)),[property('UseTaggedPDF',false),property('PDFUACompliance',false)]);
      document.storeToURL('file://'+request.to,[property('Overwrite',true),property('FilterName',filters[request.format]),property('FilterData',filterData)]);
      port.postMessage({cmd:'converted'});
    }catch(error){
      // Do not expose document text, arguments or passwords through logs.
      try{zetajs.catchUnoException(error);}catch(_){}
      port.postMessage({cmd:'error'});
    }finally{
      if(document)try{const close=document.queryInterface(zetajs.type.interface(css.util.XCloseable));if(close)close.close(true);else document.dispose();}catch(_){try{document.dispose();}catch(_){} }
    }
  };
  port.postMessage({cmd:'ready'});
});
