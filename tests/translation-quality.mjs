// Run with node tests/translation-quality.mjs. No model or browser required.
import assert from 'node:assert/strict';
import {checkTranslation} from '../js/translation-quality.js';

const route={source:'en',target:'zh-Hant'};
const block=(source,translation,extra)=>({source,translation,...extra});
const page=(...blocks)=>({blocks,view:[0,0,540,400]});
const box=(x,y,width=60,height=18,changed=true)=>({x,y,width,height,changed});
function check(pages,boxes=[],options=route){
  return checkTranslation(pages,{pages:boxes.map(boxes=>({boxes}))},options);
}
const codes=rows=>rows.map(r=>r.code).sort();
function expect(label,expected,rows) {
  assert.deepEqual(codes(rows),expected.slice().sort(),label+' '+JSON.stringify(rows).slice(0,500));
  for(const {page,index,from,to} of rows) {
    assert.ok(Number.isInteger(page)&&Number.isInteger(index)&&page>=0&&index>=0);
    assert.ok(from.length<=72&&to.length<=72);
  }
  console.log('PASS',label);
}
const one=(a,b,options=route)=>check([page(block(a,b))],[],options);

expect('number',['number'],one('Width 150 mm','寬 15 毫米'));
expect('amount',['amount'],one('Charge NT$ 1,200.35','費用 1,200.35 美元'));
expect('percent',['percent'],one('Discount 50 percent','折扣 15%'));
expect('model',['model'],one('Model AB-320','型號 AB-230'));
expect('date',['date'],one('June 12, 2026','2026年6月13日'));
expect('unit',['unit'],one('Maximum 30°C','最高 30°F'));
expect('negation',['negation'],one("Don't turn it on.",'開啟電源。'));
expect('missing',['missing'],one('The library is closed.','The library is closed.'));
expect('duplicate',['duplicate'],one('Open the door.','請開門。請開門。'));
expect('OCR below threshold',['ocr'],check([page(block('Calendar','日曆',{confidence:84.9}))]));
expect('fit fallback',['fit'],check([page(block('Calendar','日曆'))],[[box(10,10,80,18,false)]]));
expect('off-page',['fit'],check([page(block('Calendar','日曆'))],[[box(530,300)]]));
const switchBlock=t=>block('Power switch',t);
const terms=check([page(switchBlock('電源開關')),page(block('City','城市'),switchBlock('電源按鈕'))]);
expect('term across pages',['term'],terms);
assert.deepEqual(terms,[{page:1,index:1,code:'term',from:'電源開關',to:'電源按鈕'}]);
const majority=check([page(switchBlock('開關'),switchBlock('電源鍵'),switchBlock('電源鍵'))]);
assert.equal(majority[0].index,0);
const a=block('Monday','星期一',box(12,20)),b=block('Sunday','星期日',{...box(100,20),keep:true});
const table=page(a,b);
table.images=[box(10,100,200,100),box(0,0,540,400)];
const collision=check([table],[[box(90,20),box(100,20,60,18,false)]]);
expect('overlap with retained label',['overlap'],collision);
assert.equal(collision[0].index,0);
expect('image',['image'],check([table],[[box(40,130),box(100,20,60,18,false)]]));
expect('ignore scan background and tiny overlaps',[],check([table],[[box(42,20),box(100,20)]]));
expect('ignore same original overlap',[],check([{...table,blocks:[{...a,x:55},b]}],[[box(55,20),box(100,20)]]));
expect('ignore original image under caption',[],check([{...table,blocks:[{...a,y:141}]}],[[box(40,130)]]));
expect('explicit keep, reviewed OCR and confidence boundary',[],check([page(
  block('Keep AB-321','',{keep:true,confidence:2}),block('Calendar','日曆',{confidence:76,ocrReviewed:true}),
  block('City','城市',{confidence:85})
)]));
expect('empty translation',['missing'],one('Please pay 1,000 dollars.',''));
expect('numbers missing repetitions',['number'],one('10, 20, 20','20、10'));
expect('Chinese negation',['negation'],one('禁止進入','Enter.',{source:'zh-Hant',target:'en'}));
expect('Japanese negation',['negation'],one('開けないでください。','Please open.',{source:'ja',target:'en'}));
expect('multilingual negation preserved',[],one('Do not enter.','立入禁止',{source:'en',target:'ja'}));
expect('same Han name',[],one('東京','東京',{source:'ja',target:'zh-Hant'}));
expect('unchanged product ID',[],one('AB-320','AB-320'));
expect('case, currency, fullwidth, date, units, decimal and order',[],one(
  'Model AB-320. Mass 2.500 kg, 220 V. NT$ 1,250.00 at 15% on 2026/12/26.',
  '日期 ２０２６年１２月２６日，優惠百分之１５，金額新臺幣1250元。型號 ab-320。電壓 220伏特，重量 2.5 公斤。'));
expect('Japanese currency, month and unit aliases',[],one('12 June 2026, JPY 8,000 for 50 mm.',
  '2026年6月12日、50ミリメートルで8,000円。',{source:'en',target:'ja'}));
expect('fallback and untranslated are distinct',['missing'],check([page(block('Open the door','Open the door'))],[[box(18,20,70,12,false)]]));
expect('multiple independent issues',['negation','model','unit','percent','amount','date','number'],one(
  'Do not set AB-123 to 15 mm, 30%, USD 70 on 2026-03-01. Count 100',
  'AB-132 設定 15 cm，35%，USD 80，日期 2026-02-03。數量 200'));
const untrusted=Object.freeze([Object.freeze(page(Object.freeze(block('<img src=x onerror=alert(1)> 20','數字 25'))))]);
assert.deepEqual(check(untrusted),check(untrusted));

expect('unit value pairing',['unit'],one('20 mm, 40 kg','20 公斤，40 毫米'));
expect('SI case',['unit'],one('30 mW','30 MW'));
expect('large integer precision',['number'],one('Total 9223372036854775807','總計 9223372036854775808'));
expect('factual correction',[],one(
  'Do not set AB-123 to 15 mm, 30%, USD 70 on 2026-03-01. Count 100',
  '請勿將 AB-123 設為 15 mm，30%，USD 70，日期 2026-03-01。數量 100'));
const shift=check([page(a,{...b,keep:false})],[[box(100,20),box(100,20,42,14)]]);
expect('point to moved block only',['overlap'],shift);
assert.equal(shift[0].index,0);
expect('bounded long strings',['number'],one('Price 0.'+'0'.repeat(200000)+'1'+'!'.repeat(200000)+'x','價格0.1'));
const start=performance.now();
const pages=Array.from({length:200},()=>page(...Array.from({length:125},(_,i)=>
  block('Rated power 200 W','額定功率 200 瓦',box(i%5*100,Math.floor(i/5)*15,65,11)))));
expect('25,000 editable blocks',[],check(pages,pages.map(p=>p.blocks)));
console.log('Review time',Math.round(performance.now()-start),'ms');
