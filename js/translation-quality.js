// Browser-only review of editable blocks. Never mutate a page or infer a
// correction. Findings use zero-based offsets into the current preview.
const clean=text=>(text||'').normalize('NFKC').replace(/[‐‑−]/gu,'-').replace(/\s+/gu,' ').trim();
function key(text) {
  let end=text.length;
  while(end&&'.。!?！？'.includes(text[end-1]))end--;
  return text.slice(0,end).toLowerCase().trim();
}
const excerpt=text=>text.length<=72?text:text.slice(0,70).replace(/[\uD800-\uDBFF]$/u,'')+'…';
function decimal(raw) {
  // Keep precision beyond Number.MAX_SAFE_INTEGER. Trim by indexing so an
  // unusually long decimal ending in a nonzero digit still takes linear time.
  const s=raw.replace(/,/g,'').replace(/^\+/,'').replace(/^(-?)0+(?=\d)/,'$1');
  if(!s.includes('.'))return s;
  let end=s.length;
  while(s[end-1]==='0')end--;
  return s.slice(0,s[end-1]==='.'?end-1:end);
}
const value=String.raw`[+-]?\d+(?:,\d{3})*(?:\.\d+)?`;
const prefix=String.raw`(?<![A-Za-z0-9.])`;
const months=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'];
const month='(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)';
const yearFirst=/(?<!\d)(\d{4}) *(?:[./-]|年) *(\d{1,2}) *(?:[./-]|月) *(\d{1,2})(?!\d)日?/gu;
const yearLast=/(?<!\d)(\d{1,2}) *[/-] *(\d{1,2}) *[/-] *(\d{4})(?!\d)/gu;
const monthFirst=new RegExp('\\b'+month+'\\.? (\\d{1,2})(?:st|nd|rd|th)?,? (\\d{4})(?!\\d)','giu');
const dayFirst=new RegExp('\\b(\\d{1,2}) '+month+'\\.? (\\d{4})(?!\\d)','giu');
const currencies={
  TWD:'新臺幣|新台幣|臺幣|台幣|TWD|NT\\$|NTD',USD:'美元|美金|米ドル|USD|US\\$|\\$',
  JPY:'日圓|日円|日元|日幣|円|JPY|¥',EUR:'歐元|欧元|ユーロ|EUR|€',
  GBP:'英鎊|GBP|£',CNY:'人民幣|人民币|CNY|RMB',HKD:'港幣|港元|HKD|HK\\$'
};
const currency=Object.entries(currencies).map(([name,symbols])=>[name,new RegExp('^(?:'+symbols+')$','iu')]);
const currencyNames='('+Object.values(currencies).join('|')+')';
const beforeMoney=new RegExp('(?<![a-z])'+currencyNames+' *('+value+')(?:元|圓|円)?','giu');
const afterMoney=new RegExp(prefix+'('+value+') *('+Object.values(currencies).join('|')+'|元|圓)(?![a-z])','giu');
const percent=new RegExp(prefix+'('+value+') *(?:%|percent(?:age)?\\b|パーセント)','giu');
const units={
  mm:'毫米|公釐|ミリメートル|millimet(?:er|re)s?',cm:'公分|厘米|センチメートル|centimet(?:er|re)s?',
  km:'公里|千米|キロメートル|kilomet(?:er|re)s?',m:'公尺|米|メートル|met(?:er|re)s?',
  kg:'公斤|千克|キログラム|kilograms?',g:'公克|克|グラム|grams?',mg:'毫克|ミリグラム|milligrams?',
  ml:'毫升|公撮|ミリリットル|millilit(?:er|re)s?',l:'公升|升|リットル|lit(?:er|re)s?',
  v:'伏特|伏|ボルト|volts?',w:'瓦特|瓦|ワット|watts?',a:'安培|アンペア|amps?',
  '°c':'度C|度c|° *c', '°f':'度F|度f|° *f', hz:'赫茲|ヘルツ|hertz',
  h:'小時|小时|時間|hours?',min:'分鐘|分钟|分間|minutes?',s:'秒鐘|秒間|秒|seconds?'
};
const abbreviations='mm2|cm2|m2|mm3|cm3|m3|km/h|m/s|km|mm|cm|kg|mg|ml|l|v|w|a|g|m|h|min|s|ms|hz|khz|mhz|ghz|mv|ma|kw|mw|kwh|kpa|pa|rpm|tb|gb|mb|kb|°c|°f';
const unitWords=Object.entries(units).map(([name,aliases])=>[name,new RegExp('^(?:'+aliases+')$','iu')]);
const measured=new RegExp(prefix+'('+value+') *('+abbreviations+'|'+Object.values(units).join('|')+')(?![a-z0-9])','giu');
const model=/(?<![a-z0-9])([a-z][a-z0-9]{0,39}(?:[-_][a-z0-9]{1,30}){0,5})(?![a-z0-9])/giu;
const rawNumber=new RegExp(prefix+value,'g');
const monthIndex=m=>months.indexOf(m.slice(0,3).toLowerCase())+1;

function tokens(text) {
  const sets={},measurements=[];
  const add=(code,s)=>{
    (sets[code]??=[]).push(s);
    return ' ';
  };
  const date=(all,y,m,d)=>m<1||m>12||d<1||d>31?all:add('date',y+'-'+Number(m)+'-'+Number(d));
  function money(n,c) {
    const name=currency.find(([,regex])=>regex.test(c))?.[0]||'元';
    return add('amount',name+' '+decimal(n));
  }
  // Consume the most specific categories first. A changed model or date
  // must not also generate an unrelated warning about raw numbers.
  text=text.replace(yearFirst,date)
    .replace(yearLast,(s,a,b,y)=>Number(a)>12?date(s,y,b,a):date(s,y,a,b))
    .replace(monthFirst,(s,m,d,y)=>date(s,y,monthIndex(m),d))
    .replace(dayFirst,(s,d,m,y)=>date(s,y,monthIndex(m),d))
    .replace(beforeMoney,(_,c,n)=>money(n,c))
    .replace(afterMoney,(_,n,c)=>money(n,c))
    .replace(percent,(_,n)=>add('percent',decimal(n)+'%'))
    .replace(/百分之 *([+-]?\d+(?:\.\d+)?)/gu,(_,n)=>add('percent',decimal(n)+'%'))
    .replace(model,s=>/\d/.test(s)?add('model',s.toUpperCase()):s)
    .replace(measured,(_,n,u)=>{
      // Keep case-sensitive SI prefixes distinct where it changes the scale.
      const unit=({MW:'MW',MV:'MV',MA:'MA',mW:'mw',mV:'mv',mA:'ma'})[u]||
        unitWords.find(([,regex])=>regex.test(u))?.[0]||u.toLowerCase();
      measurements.push(decimal(n)+' '+unit);
      add('number',decimal(n));
      return add('unit',unit);
    }).replace(rawNumber,n=>add('number',decimal(n)));
  return {sets,measurements,words:text};
}

function different(a,b) {
  // Match a multiset, so reordered phrases pass but missing repetitions fail.
  const count=new Map();
  for(const item of b)count.set(item,(count.get(item)||0)+1);
  const extra=[];
  for(const item of a) {
    const n=count.get(item);
    if(n)count.set(item,n-1);
    else extra.push(item);
  }
  return extra;
}

function compare(leftTokens,rightTokens,warn) {
  const from=leftTokens.sets,to=rightTokens.sets;
  let checkPairs=true;
  for(const code of new Set([...Object.keys(from),...Object.keys(to)])) {
    const a=from[code]||[],b=to[code]||[];
    const left=different(a,b),right=different(b,a);
    if(left.length||right.length) {
      warn(code,left.slice(0,4).join(', '),right.slice(0,4).join(', '));
      if(code==='number'||code==='unit')checkPairs=false;
    }
  }
  // Both multisets can agree even if a unit moved to another value.
  if(checkPairs&&leftTokens.measurements.length) {
    const a=leftTokens.measurements,b=rightTokens.measurements;
    const left=different(a,b);
    if(left.length)warn('unit',left.slice(0,4).join(', '),different(b,a).slice(0,4).join(', '));
  }
}

const negative={
  en:/\b(?:not|no|never|neither|nor|without|cannot|forbidden|prohibited|mustn['’]t)\b|n['’]t\b/iu,
  'zh-Hant':/不|禁止|勿|切忌|無(?!線)|未(?!來)|別再|別讓|別把|沒|嚴禁|避免|毋/u,
  ja:/禁止|ない|なかっ|ません|ずに|ならぬ|不可|しない|なし|できず|厳禁|無効|不要|未完|避け/u
};
function untranslated(a,b,source,target) {
  if(!b)return true;
  if(key(a)!==key(b))return false;
  if(source==='en')return /[a-z]{3}|[a-z]+ [a-z]/i.test(a)&&!(/^[A-Z]{2,6}$/.test(a));
  // Short Han-only names are often identical in Chinese and Japanese.
  return target==='en'?/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]/u.test(a):
    /[\p{sc=Hiragana}\p{sc=Katakana}]/u.test(a)||/\p{sc=Han}{8}/u.test(a);
}
function repeated(text) {
  const phrase=text.toLowerCase().replace(/[\s。.!！?？,，;；、]+/gu,'');
  if(phrase.length<6||!/\p{L}/u.test(phrase))return false;
  // Exact double/triple output is a common translation failure. Avoid any
  // unbounded regular expression that backtracks over the whole document.
  for(const n of [2,3])if(phrase.length%n===0&&phrase.slice(0,phrase.length/n).repeat(n)===phrase)return true;
  return false;
}

const right=r=>r.x+r.width;
const top=r=>r.y+r.height;
const valid=r=>r&&r.width>0&&r.height>0&&Number.isFinite(right(r)+top(r));
const intersects=(a,b)=>a.x<right(b)&&b.x<right(a)&&a.y<top(b)&&b.y<top(a);
function overlaps(a,b) {
  if(!valid(a)||!valid(b)||!intersects(a,b))return false;
  const w=Math.min(right(a),right(b))-Math.max(a.x,b.x);
  const h=Math.min(top(a),top(b))-Math.max(a.y,b.y);
  return w*h>.08*Math.min(a.width*a.height,b.width*b.height);
}
function outside(b,view) {
  return view&&valid(b)&&(b.x<view[0]-.001||b.y<view[1]-.001||right(b)>view[2]+.001||top(b)>view[3]+.001);
}

// Index rendered glyphs and images separately per page. Each query needs
// one obstructing object, regardless of the number of intersecting pixels.
function tree(entries) {
  if(!entries.length)return null;
  let x=Infinity,y=Infinity,r=-Infinity,t=-Infinity;
  for(const {box} of entries) {
    x=Math.min(x,box.x);y=Math.min(y,box.y);
    r=Math.max(r,right(box));t=Math.max(t,top(box));
  }
  const node={x,y,width:r-x,height:t-y};
  if(entries.length<=8)return {...node,entries};
  const axis=node.width>node.height?'x':'y';
  entries.sort((a,b)=>a.box[axis]-b.box[axis]);
  const mid=entries.length>>1;
  return {...node,left:tree(entries.slice(0,mid)),right:tree(entries.slice(mid))};
}
function obstruction(node,item,budget) {
  if(!node||!intersects(node,item.box)||--budget.remaining<0)return;
  if(!node.entries)return obstruction(node.left,item,budget)||obstruction(node.right,item,budget);
  return node.entries.find(other=>other!==item&&overlaps(item.box,other.box)&&!overlaps(item.original,other.original));
}
function layout(p,boxes,add) {
  const entries=[];
  for(const [index,block] of p.blocks.entries()) {
    const box=boxes[index];
    if(valid(box))entries.push({box,original:block,index});
  }
  if(!entries.length)return;
  const area=p.view?(p.view[2]-p.view[0])*(p.view[3]-p.view[1]):Infinity;
  const images=tree((p.images||[]).filter(r=>valid(r)&&r.width*r.height<area*.8).map(box=>({box,original:box})));
  const text=tree(entries.slice());
  // Overprinted or malformed pages can contain thousands of coincident
  // objects. Limit work even when every source box already overlapped.
  for(const item of entries) {
    const {original,index,box}=item;
    if(original.keep||!box.changed)continue;
    const budget={remaining:256};
    const hit=obstruction(text,item,budget);
    const label=original.translation||original.source||'';
    // Prefer the block that intruded into a neighbour's original location.
    if(hit&&(!overlaps(original,hit.box)||overlaps(box,hit.original)))
      add(index,'overlap',label,hit.original.keep?hit.original.source:hit.original.translation||hit.original.source||'');
    if(obstruction(images,item,{remaining:256}))add(index,'image',label,'');
  }
}

export function checkTranslation(pages,report,{source,target}={}) {
  const issues=[],terms=new Map();
  function push(page,index,code,from,to) {
    issues.push({page,index,code,from:excerpt(from),to:excerpt(to)});
  }
  for(const [page,p] of pages.entries()) {
    const boxes=report?.pages?.[page]?.boxes||[];
    for(const [index,block] of p.blocks.entries()) {
      if(block.keep)continue;
      const a=clean(block.source),b=clean(block.translation),box=boxes[index];
      const warn=(code,from=a,to=b)=>push(page,index,code,from,to);
      if(Number.isFinite(block.confidence)&&block.confidence<85&&!block.ocrReviewed)
        warn('ocr',a,Math.round(block.confidence)+'/100');
      if(!b) {
        if(a)warn('missing');
        continue;
      }
      if((box?.changed===false&&a!==b)||outside(box,p.view))warn('fit');
      if(!a)continue;
      let words=a;
      if(/\d/.test(a)||/\d/.test(b)) {
        const left=tokens(a),right=tokens(b);
        words=left.words;
        compare(left,right,warn);
      }
      if(untranslated(a,b,source,target)&&/\p{L}/u.test(words))warn('missing');
      if(negative[source]?.test(a)&&!negative[target]?.test(b))warn('negation');
      if(repeated(b)&&!repeated(a))warn('duplicate');
      const id=key(a);
      if(!id||id.length>160||!/\p{L}/u.test(words))continue;
      const term=terms.get(id)||{rows:[],variants:new Map()};
      const variant=key(b);
      const stats=term.variants.get(variant)||{count:0,label:b};
      stats.count++;
      term.variants.set(variant,stats);
      term.rows.push({page,index,variant,b});
      terms.set(id,term);
    }
    if(boxes.length)layout(p,boxes,(...args)=>push(page,...args));
  }
  // Compare complete repeated phrases. Pick the modal translation, resolving
  // ties in reading order so the reference stays deterministic across runs.
  for(const {rows,variants} of terms.values()) {
    if(variants.size<2)continue;
    let best;
    for(const stats of variants.values())if(!best||stats.count>best.count)best=stats;
    for(const {page,index,variant,b} of rows)if(variants.get(variant)!==best)
      push(page,index,'term',best.label,b);
  }
  return issues.sort((a,b)=>a.page-b.page||a.index-b.index);
}
