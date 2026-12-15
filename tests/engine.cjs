'use strict';

// Runs entirely offline. Inspect produced PDFs rather than only exercising calls.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
global.window = globalThis;
// Exercise the same UMD bytes as the offline UI without installing packages.
const library = path.join(__dirname, '../vendor/pdf-lib.min.js');
vm.runInThisContext(fs.readFileSync(library, 'utf8'), {filename:library});
const {PDFLib} = globalThis;
const filename = path.join(__dirname, '../js/pdf-tools.js');
vm.runInThisContext(fs.readFileSync(filename, 'utf8'), { filename });

const tests = [];
function test(name, run) { tests.push({ name, run }); }
function file(name, bytes, range) { return { name, bytes: new Uint8Array(bytes), type: 'application/pdf', range }; }
async function fixture(prefix, sizes) {
  const doc = await PDFLib.PDFDocument.create();
  const font = await doc.embedFont(PDFLib.StandardFonts.Helvetica);
  sizes.forEach(([w, h, rotation], i) => {
    const page = doc.addPage([w, h]);
    page.setRotation(PDFLib.degrees(rotation));
    page.drawText(prefix + (i + 1), { x: 30, y: 60, font, size: 24 });
  });
  return doc.save();
}
async function open(result) {
  assert.ok(result && result.bytes instanceof Uint8Array, 'output must contain PDF bytes');
  assert.equal(result.mime, 'application/pdf');
  assert.ok(result.name.endsWith('.pdf'));
  return PDFLib.PDFDocument.load(result.bytes);
}
function widths(doc) { return doc.getPages().map(p => Math.round(p.getWidth())); }
function rotations(doc) { return doc.getPages().map(p => ((p.getRotation().angle % 360) + 360) % 360); }
function streams(page) {
  const contents = page.node.Contents();
  const values = contents instanceof PDFLib.PDFArray ? contents.asArray() : [contents];
  return values.filter(Boolean).map(ref => {
    const value = page.doc.context.lookup(ref);
    return Buffer.from(PDFLib.decodePDFRawStream(value).decode()).toString('latin1');
  }).join('\n');
}
async function run(tool, files, options = {}, extra = {}) {
  const results = await PDFTools.process({ tool, files, options, ...extra });
  assert.ok(Array.isArray(results) && results.length, 'at least one output');
  return results;
}

(async () => {
  const a = await fixture('A', [[320, 440, 0], [430, 550, 90], [540, 660, 180]]);
  const b = await fixture('B', [[610, 720, 0], [620, 730, 0]]);
  const A = () => file('source-a.pdf', a);
  const B = () => file('source-b.pdf', b);

  test('頁碼範圍：支援空白、單頁與區間', () => {
    assert.deepEqual(PDFTools.parseRange('', 5), [0, 1, 2, 3, 4]);
    assert.deepEqual(PDFTools.parseRange(' 1-3, 5 ', 5), [0, 1, 2, 4]);
    assert.deepEqual(PDFTools.parseRange('3,1', 3), [2, 0]);
  });
  test('頁碼範圍：拒絕越界與格式錯誤', () => {
    for (const range of ['0', '4', '-1', '2-1', '1.5', 'one', '1--2']) {
      assert.throws(() => PDFTools.parseRange(range, 3), undefined, range);
    }
  });
  test('讀取資訊：頁數、尺寸與旋轉', async () => {
    const info = await PDFTools.inspectPDF(a);
    assert.equal(info.pageCount, 3);
    assert.equal(Math.round(info.pages[1].width), 430);
    assert.equal(info.pages[1].rotation, 90);
  });
  test('合併：保留每份文件指定頁面順序及內容', async () => {
    const results = await run('merge', [file('a.pdf', a, '3,1'), B()]);
    const doc = await open(results[0]);
    assert.deepEqual(widths(doc), [540, 320, 610, 620]);
    assert.ok(streams(doc.getPage(0)).includes('4133'), 'first page contains original A3 text');
    assert.ok(streams(doc.getPage(1)).includes('4131'), 'second page contains original A1 text');
  });
  test('分割：每頁各一份且內容順序正確', async () => {
    const outputs = await run('split', [A()], { splitMode: 'each' });
    assert.equal(outputs.length, 3);
    const docs = await Promise.all(outputs.map(open));
    assert.deepEqual(docs.map(d => d.getPageCount()), [1, 1, 1]);
    assert.deepEqual(docs.map(d => widths(d)[0]), [320, 430, 540]);
  });
  test('分割：每 N 頁保留尾端不足 N 頁部分', async () => {
    const outputs = await run('split', [A()], { splitMode: 'every', every: 2 });
    const docs = await Promise.all(outputs.map(open));
    assert.deepEqual(docs.map(d => d.getPageCount()), [2, 1]);
    assert.deepEqual(widths(docs[1]), [540]);
  });
  test('分割：自訂範圍產生對應文件', async () => {
    const outputs = await run('split', [A()], { splitMode: 'ranges', ranges: '1-2;3' });
    const docs = await Promise.all(outputs.map(open));
    assert.deepEqual(docs.map(widths), [[320, 430], [540]]);
  });
  test('擷取：遵循使用者指定順序', async () => {
    const [output] = await run('extract', [A()], { range: '3,1' });
    assert.deepEqual(widths(await open(output)), [540, 320]);
  });
  test('輸出檔名：保留版本號且不重複副檔名', async () => {
    const [versioned] = await run('extract', [A()], { range: '1', outputName: '報告.v1' });
    assert.equal(versioned.name, '報告.v1.pdf');
    const [extended] = await run('extract', [A()], { range: '1', outputName: '報告.v1.pdf' });
    assert.equal(extended.name, '報告.v1.pdf');
  });
  test('刪除：只刪指定頁面且保留其餘原順序', async () => {
    const [output] = await run('delete', [A()], { range: '2' });
    assert.deepEqual(widths(await open(output)), [320, 540]);
  });
  test('刪除：拒絕刪除所有頁面', async () => {
    await assert.rejects(() => run('delete', [A()], { range: '1-3' }));
  });
  test('旋轉：在原角度上旋轉且只改選取頁面', async () => {
    const [output] = await run('rotate', [A()], { range: '2', rotation: 90 });
    const doc = await open(output);
    assert.deepEqual(rotations(doc), [0, 180, 180]);
    assert.deepEqual(widths(doc), [320, 430, 540]);
  });
  test('重排：依縮圖操作順序輸出', async () => {
    const [output] = await run('reorder', [A()], { indices: [2, 0, 1] });
    assert.deepEqual(widths(await open(output)), [540, 320, 430]);
  });
  test('浮水印：新增內容且保留原頁面與原有文字', async () => {
    const [output] = await run('watermark', [A()], { text: 'DRAFT', size: 24, opacity: 0.25, angle: -35, range: '1' });
    const doc = await open(output);
    assert.equal(doc.getPageCount(), 3);
    const content = streams(doc.getPage(0));
    assert.ok(content.includes('4131'), 'original content remains');
    assert.ok(content.includes('4452414654'), 'new DRAFT text exists');
  });
  test('頁碼：產生指定格式且保留文件', async () => {
    const [output] = await run('page-numbers', [A()], { start: 5, format: '{page} / {total}', size: 11, position: 'bottom-center' });
    const doc = await open(output);
    assert.equal(doc.getPageCount(), 3);
    assert.ok(streams(doc.getPage(0)).includes('35202F2033'), 'first printed number is 5 / 3');
    assert.ok(streams(doc.getPage(2)).includes('37202F2033'), 'last printed number is 7 / 3');
  });
  test('損壞 PDF：明確拒絕而非產生空文件', async () => {
    await assert.rejects(() => run('merge', [file('broken.pdf', new Uint8Array([1, 2, 3, 4]))]));
  });
  test('取消：預先取消時停止工作', async () => {
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(() => run('merge', [A()], {}, { signal: controller.signal }), e => e.name === 'AbortError');
  });

  test('跨批次複製：51 頁共用圖片只嵌入一次，倒序擷取仍保留頁序', async () => {
    const source = await PDFLib.PDFDocument.create();
    const image = await source.embedJpg(new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures/sample.jpg'))));
    for (let i = 0; i < 51; i++) {
      source.addPage([200 + i, 300]).drawImage(image, {x:10, y:10, width:100, height:100});
    }
    const input = file('shared.pdf', await source.save());
    const indices = Array.from({length:51}, (_, i) => 50 - i);
    for (const tool of ['merge', 'extract', 'reorder', 'split']) {
      const [output] = await run(tool, [input], tool === 'merge' ? {} :
        tool === 'split' ? {splitMode:'every', every:51} : {indices});
      const doc = await open(output);
      const expected = indices.map(i => i + 200);
      assert.deepEqual(widths(doc), tool === 'merge' || tool === 'split' ? expected.reverse() : expected);
      const images = doc.context.enumerateIndirectObjects().filter(([, object]) =>
        object instanceof PDFLib.PDFRawStream && object.dict.get(PDFLib.PDFName.of('Subtype')) === PDFLib.PDFName.of('Image'));
      assert.equal(images.length, 1, tool);
      for (const page of doc.getPages()) {
        const resources = page.node.Resources().lookup(PDFLib.PDFName.of('XObject'));
        assert.equal(resources.values()[0], images[0][0]);
      }
    }
  });
  test('分割：超過累計輸出上限即停止，不產生後續檔案', async () => {
    const started = [];
    await assert.rejects(run('split', [A()], {}, {
      maxOutputBytes:1, onProgress:({current}) => started.push(current)
    }), {code:'RESOURCE_LIMIT'});
    assert.deepEqual(started, [0]);
  });
  test('來源頁面：簡寫連續頁碼後保留不連續的順序', async () => {
    const {formatPages} = await import('../js/preview-slot.js');
    assert.equal(formatPages([]), '');
    assert.equal(formatPages([4, 5, 6, 0, 2, 3]), '5-7,1,3-4');
    assert.equal(formatPages(Array.from({length:10000}, (_, i) => i)), '1-10000');
  });

  let failed = 0;
  for (const { name, run: execute } of tests) {
    try { await execute(); console.log('PASS ' + name); }
    catch (error) { failed++; console.error('FAIL ' + name + '\n' + error.stack); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} offline engine checks passed.`);
  if (failed) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });
