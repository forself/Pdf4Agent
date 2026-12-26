export function invalid(message,path) {
  return Object.assign(Error(message),{code:'VALIDATION_ERROR',...(path?{details:{path}}:{})});
}
export const round=n=>Math.round(n*100)/100;
/** 1-based page numbers from "1-3,5". Empty means every page. */
export function parsePages(text,total) {
  if (!text?.trim()) return Array.from({length:total},(_,i)=>i+1);
  const pages=new Set();
  for (const part of text.split(',')) {
    const match=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/), first=Number(match?.[1]), last=Number(match?.[2]??match?.[1]);
    if (!match || first<1 || last<first || last>total) throw invalid('Use pages such as 1-3,5. The document has '+total+' page(s).','options.pages');
    for (let n=first;n<=last;n++) pages.add(n);
  }
  return [...pages];
}
export const json=(name,value)=>({name,mime:'application/json',bytes:new TextEncoder().encode(JSON.stringify(value,null,2))});
export function parseJSON(file,what) {
  try {return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(file.bytes));}
  catch {throw invalid(what+' is not valid UTF-8 JSON.');}
}
