# Pdf4Agent browser API

瀏覽器、靜態網站與網頁代理可呼叫這個 API，以本機檔案位元組執行31種工具並取得結果。跨站可直接匯入 `https://forself.github.io/Pdf4Agent/api/client.js`；本機專案則從首頁相對路徑 `./api/client.js` 匯入。受嚴格 CSP 限制的父頁可將單一 client.js 複製至自己網站，並將 hostUrl 指向正式站的 `https://forself.github.io/Pdf4Agent/api/host.html`。處理在該 iframe 本機完成，文件不會上傳；完整選項請讀 catalog.json。

31 local document tools share their option names, presets and defaults with the UI. The public API accepts document **bytes**, returns real output bytes, and does not open a download dialog or send documents to a service. A JSON catalog is available at [`catalog.json`](./catalog.json); its `tools[].inputSchema` and `optionsSchema` describe input types, constraints, conditional requirements and defaults. `apiVersion` is `1.0.0`; MessageChannel `protocolVersion` is `1`.

## Batch workflows / 批次工作流程

The `workflow` operation is in `(await client.getCatalog()).operations`. The 31 individual tools keep their existing identifiers. Use the same version 1 JSON as the visual editor. Load a trusted plan as a JSON object and pass files separately. The [sample plan](examples/workflow.json) works with the [sample PDF](../tests/fixtures/workflow.pdf).

```js
const plan = JSON.parse(await selectedPlanFile.text());
const {outputs, entries, warnings, errors} = await client.run({
  tool: 'workflow', files: selectedPDFs.map(file => ({name:file.name, bytes:file})),
  options: {plan, locale:'zh-TW'}
}, {onProgress: ({ratio,phase}) => console.log(phase,ratio)});
```

`outputs[0]` contains the ZIP. `entries` lists its paths. Check `errors` for failed source indices (zero-based) even on partial success. If all inputs fail, the call rejects. PP and GLM steps take their respective `handwritingPack` or `glmPack` descriptors in options alongside the plan. Neither plans nor API jobs access personal dictionary storage. For a PP workflow with smart correction enabled, you can attach an explicitly selected dictionary JSON as `options.dictionaryFile = {name: rules.name, bytes: rules}`. The 1 MiB file applies only to this call. A complete profile is not a dictionary file.

操作步驟、表單欄位與限制詳見[中英文指南](../WORKFLOWS.md)。部分失敗時仍會傳回成功項目的 ZIP，請檢查 `errors` 與 `warnings`。只傳入流程設定，另以本機檔案提供文件與模型。禁止在流程中嵌入程式碼或外部路徑。

## Offline translation / 離線翻譯

從 `(await client.getCatalog()).operations` 取得 `translate` 規格。請選一份 PDF 及此版本的獨立 `Pdf4Agent-translation.zip`，直接傳入瀏覽器的 File 或 Blob。模型上限 256 MiB，與文件額度分開計算。PDF 上限 64 MiB、200 頁、50 萬字元。

Choose different `source` and `target` values from `zh-Hant`, `en` and `ja`. All six directions run locally. Chinese ↔ Japanese translates through English. Check the intermediate translation in JSON, especially for names and numbers. Supply one PDF (64 MiB, 200 pages and 500,000 characters maximum) and the matching model ZIP as a File or Blob (separate 256 MiB limit).

```js
// pdfFile and modelZip are from file inputs.
const { outputs, warnings } = await client.run({
  tool: 'translate',
  files: [{ name: pdfFile.name, bytes: pdfFile }],
  options: {
    source: 'zh-Hant', target: 'ja', format: 'json',
    translationPack: { name: modelZip.name, bytes: modelZip }
  }
}, { onProgress: ({phase, ratio}) => console.log(phase, ratio) });
const { pages } = JSON.parse(new TextDecoder().decode(outputs[0].bytes));
```

預設 `ocr: true` 僅辨識沒有文字的頁面。`layout: 'reflow'` 是預設排版方式，`format: 'pdf'` 會建立雙語文件。重新排版的 PDF 或 `txt` 可設 `bilingual: false` 只輸出譯文。中日互譯會先翻成英文，請核對人名與數字。`json` 固定保留每頁原文、譯文、OCR 狀態與中轉英文（若有）。

By default, OCR runs on pages without text and `layout: 'reflow'` produces a bilingual PDF. Set `ocr: false` to skip OCR or `bilingual: false` to omit the source from reflowed PDF and TXT. JSON always includes `page`, `source`, `ocr`, `translation` and, for Chinese ↔ Japanese, `pivot`. Check `warnings` for skipped pages or a two-stage translation.

### Preserve the PDF layout / 保留 PDF 原版面

```js
const translated = await client.run({
  tool: 'translate',
  files: [{ name: pdfFile.name, bytes: pdfFile }],
  options: {
    source: 'en', target: 'zh-Hant', format: 'pdf', layout: 'preserve',
    translationPack: { name: modelZip.name, bytes: modelZip }
  }
});
const pdf = new Blob([translated.outputs[0].bytes], { type: 'application/pdf' });
console.log(translated.warnings);
```

選用 `preserve` 時，程式會在原頁面替換可辨識且放得下的文字，盡量保留圖片、表格與原有位置。辨識失敗或譯文放不下的區塊保留原文。此模式僅接受 PDF 輸出，忽略 `bilingual`，請檢查 `warnings` 並逐頁校閱。原文可能仍存在於掃描圖片或其他 PDF 物件中，請勿將此模式用於敏感資訊遮蔽。

With `preserve`, the translator replaces text on the original pages where possible, retaining images and table structure. Blocks that cannot be read or fitted keep their original content. This mode requires PDF output and ignores `bilingual`. Check `warnings` and review the pages. Original content can remain in scanned images or other PDF objects. Do not rely on translation for redaction.

## Same-origin or cross-origin client

Serve the project over HTTP(S) to use the cross-origin JavaScript API. The standalone tool UI can open directly from `index.html` using its bundled file-mode engines. Keep `api/`, `js/`, `vendor/`, `fonts/`, `lib/` and `css/` at their original relative paths; copying only `api/` is insufficient.

```js
import { Pdf4AgentClient } from 'https://forself.github.io/Pdf4Agent/api/client.js';

const pdf = new Pdf4AgentClient({
  allowNetwork: false,             // default: bundled local engines only
});
await pdf.ready();
const tools = await pdf.listTools();
const catalog = await pdf.getCatalog();

const controller = new AbortController();
const result = await pdf.run({
  tool: 'merge',
  files: [
    { name: 'first.pdf', bytes: new Uint8Array(firstBuffer), range: '3,1' },
    { name: 'second.pdf', bytes: secondFile }, // bytes may be a File/Blob
  ],
  options: { outputName: 'combined', locale: 'zh-TW' },
}, {
  signal: controller.signal,
  onProgress: ({ ratio, message }) => console.log(ratio, message),
  timeoutMs: 300000,
});

const output = result.outputs[0];
// output: { name, mime, bytes: Uint8Array, ...optionalMetadata }
const blob = new Blob([output.bytes], { type: output.mime });
console.log(result.warnings, result.warningKeys);
// Explicitly create a download/share/upload flow in your own application.
pdf.dispose();
```

For a locally served project, replace the import above with `import { Pdf4AgentClient } from './api/client.js'` when your module is beside index.html. The default host URL is relative to client.js, so it works under both a domain root and a Pages project subdirectory.

The client is one standalone module with no imports. A parent site whose `script-src` forbids the PDF host can copy `client.js` onto its own origin and import that copy. Set `hostUrl:'https://forself.github.io/Pdf4Agent/api/host.html'` explicitly in that case. Allow the PDF host in the parent's `frame-src`; its workers, fonts, WASM and engines then load inside the host origin under the host's own CSP. The parent does **not** need `worker-src`, `connect-src` or `script-src` access to that other origin. A transparent, noninteractive iframe retains layout and intersects the viewport: Chromium suspends animation-frame rendering in offscreen cross-origin frames, which would stall PDF.js/OCR. Avoid CSS that hides all iframes with `display:none !important` or moves this processor frame offscreen.

The handshake verifies the exact parent window, HTTP(S) origin, protocol version and unpredictable nonce. All subsequent jobs use a dedicated MessagePort. There is no public wildcard command listener. Operators can restrict embedding origins in `host-policy.js`; the default accepts HTTP(S) parents. That policy is controlled by the host deployment, never by a request option.

## Direct same-origin runtime

```js
import { createRuntime } from './api/runtime.js';
const runtime = createRuntime({ allowNetwork: false });
const result = await runtime.run({ tool: 'extract', files, options: { range: '1-3' } });
runtime.dispose();
```

The direct runtime loads workers and scripts in the calling document. Its CSP must allow the bundled script/worker/WASM/font resources. Use the iframe client when you cannot grant that access in a parent page. `api/runner.html` exposes `window.pdf4agent`, `window.Pdf4AgentClient` and `window.pdf4agentReady` for a headless browser agent. Await `window.pdf4agent.ready()` before calling it.

## Bytes, page selection and attachments

`bytes` accepts `Uint8Array`, `ArrayBuffer`, another typed-array view, `Blob`/`File`, or a **standard base64 string**. JSON clients use base64; plain number arrays, paths, HTTP URLs and `data:` URLs are rejected. A file descriptor is `{name, bytes, mime?}`. MIME is inferred from signatures/extensions; misleading input still must pass the actual engine parser. The client copies transferable buffers so the caller's original array remains attached. Output bytes belong to the caller.

For horizontal handwritten scans, `ocrMode: 'handwriting'` selects PP-OCRv6, the default handwriting model in the web interface. Pass the separate `Pdf4Agent-handwriting.zip` as a local file descriptor. The ZIP counts toward the 100 MiB per-file and 200 MiB combined input limits. Keep it as a ZIP. The engine verifies its contents and runs in the browser. Omitting `ocrMode` selects printed OCR with the bundled models.

PP defaults to `smartCorrection: true`. It favors the following character and converts Simplified Chinese variants to Traditional Chinese. Set `options.smartCorrection` to `false` for raw recognition. Print and GLM ignore this option. The API returns the final searchable PDF. Use the web interface to review individual suggestions.

Omit `scale` to use the selected model’s default. PP uses `3` (216 dpi) with deskew and table-line removal. Printed OCR and GLM use `1.5` (108 dpi). You can specify `1`, `1.5`, `2` or `3`. Lower scales preserve the original PP scan lines. For a scan exceeding 16 million rendered pixels per page or 120 million per document, retry at a lower scale or split the PDF.

```js
const result = await client.run({
  tool: 'ocr',
  files: [{ name: pdfFile.name, bytes: pdfFile }],
  options: {
    ocrMode: 'handwriting',
    handwritingPack: { name: modelZip.name, bytes: modelZip }
  }
});
const output = result.outputs[0];
const text = await client.run({
  tool: 'extract-text', files: [{ name: output.name, bytes: output.bytes }]
});
console.log(new TextDecoder().decode(text.outputs[0].bytes));
```

繁中橫排手寫掃描使用 `ocrMode: 'handwriting'`，即網頁的預設手寫模型 PP-OCRv6，並以 `handwritingPack` 傳入獨立模型 ZIP。省略 `ocrMode` 時使用印刷文字辨識。輸出的 PDF 保留可搜尋文字，可接續用 `extract-text` 取得 UTF-8 文字。繁體字可能被辨識為簡體，請校對辨識結果。

PP 預設啟用繁中智慧校正，優先參考後一字並轉換部分簡體字。若要取得原始辨識文字，請將 `options.smartCorrection` 設為布林值 `false`。印刷稿與 GLM 忽略此選項。

省略 `scale` 時，PP 使用 3 倍（216 dpi）並校正傾斜、去除表格線；GLM 與印刷文字使用 1.5 倍（108 dpi）。可指定 `1`、`1.5`、`2`、`3`。PP 在較低解析度保留原掃描線條。每頁上限為 1,600 萬像素、整份文件為 1.2 億像素。超出時可調低解析度或分割 PDF。

Page ranges are **1-based**, such as `1-3,5`; an empty range means every page. Duplicate and out-of-bounds selections are rejected. `merge` accepts `files[].range` to choose different pages from each input. `reorder` requires `options.indices`, a **zero-based** array such as `[2,0,1]`. Its array order becomes the output order. `extract`, `delete`, `rotate`, `pdf-images`, `watermark` and `page-numbers` also accept explicit `indices`. Use either ranges or indices consistently; explicit indices take precedence in the core engine.

For image watermarking, signature placement and image overlays, pass a local descriptor through the same field names as the UI:

```js
await pdf.run({
  tool: 'watermark', files: [{ name: 'source.pdf', bytes: source }],
  options: {
    watermarkType: 'image', watermarkImage: { name: 'mark.png', bytes: image },
    opacity: 0.25, position: 'center',
  },
});
// edit: { kind:'image', editImage:{name,bytes}, x:10,y:10,width:40,height:15 }
// sign: { signatureImage:{name,bytes}, x:10,y:10,width:40,height:15 }
```

Overlay `x/y/width/height` are percentages of the displayed page, measured from its top-left corner. Crop margins and font sizes use PDF points. Numeric options are actual numbers and boolean options are actual booleans; UI dropdown string values are converted in the catalog defaults. Unknown option names are rejected. Consult each tool's schema for supported presets rather than sending an arbitrary scale or quality.

## Discover and fill forms

```js
const info = await pdf.inspectPdf({name:'form.pdf',bytes}, {includeForms:true});
console.log(info.pageCount, info.pages, info.forms);
const result = await pdf.run({
  tool:'forms', files:[{name:'form.pdf',bytes}],
  options:{formValues:{FullName:'Example',Accepted:true,Department:'Engineering'},flatten:true},
});
```

The inspector returns page dimensions/rotations and, when requested, supported field names, types, current values and choices. Supply real field names and valid choices from that result. Flattening removes editable widgets while preserving their visible values.

## Tool groups and limits

| Group | Tool IDs |
|---|---|
| Pages/security | `merge`, `split`, `extract`, `reorder`, `delete`, `rotate`, `watermark`, `page-numbers`, `encrypt`, `decrypt`, `repair`, `optimize`, `sanitize`, `layout`, `resize`, `blank-pages` |
| Document | `metadata`, `bookmarks`, `attachments`, `pdfa` |
| Images/HTML/OCR | `images`, `pdf-images`, `scan`, `html`, `ocr` |
| Content | `compress`, `crop`, `edit`, `sign`, `redact`, `redact-raster`, `compare`, `extract-text`, `pdf-markdown`, `forms` |
| Office → PDF | `docx-pdf`, `xlsx-pdf`, `pptx-pdf` |
| PDF → editable Office | `pdf-docx`, `pdf-xlsx`, `pdf-pptx` |

Global bounds are 100 inputs, 100 MiB per document, 200 MiB combined input and 256 MiB combined output. Images/attachments are capped at 20 MiB; HTML at 5 MiB. Individual engines impose additional page/pixel/ZIP/shape limits. `compare` requires exactly two PDFs; most tools require exactly one input. One runtime/client executes one document job at a time; parallel jobs receive `BUSY`. Use a queue or separate clients with awareness of memory costs.

`getCatalog().operations` also lists staged calls for agents: `video-pages`, `view`, `analyze-images`, `read-blocks`, `edit-blocks`, `ocr-review`, `handwriting-dictionary`, `translation-project`, `translation-edit`, `library-update` and `library-query`. Some return their answer in `result.data` and no files. `scan` and `video-pages` accept one video File or Blob up to 4 GiB. It crosses by reference and does not count toward the input limits. Pass `vision:false` in the request when the caller cannot see: positions on a PDF page without any text are then refused with `VISION_REQUIRED`. The [MCP guide](../mcp/README.md) describes each step.

`compress` recompresses images only and keeps text, forms, links and vectors. Its `report` gives the sizes and the number of images, and the original bytes come back when nothing shrinks. `compressMode:'raster'` and `redact-raster` rebuild raster pages and lose the original text/forms/vectors. Printed `ocr` keeps the source page and its picture when the page has no text and no annotations. `redact` removes the text, image pixels and vector marks inside the boxes and keeps the rest of the page as real text; it also removes annotations and fields that touch a box and every attachment, XFA form and script. It accepts `rectangles: [{page?, x, y, width, height}]` in the same percentage units. Pages it cannot edit glyph by glyph (Type3 or vertical fonts, inline images or form XObjects under a box) become images, which needs a browser canvas. The output fails closed: if a self-check finds removed text still stored anywhere in the file, no file is produced. The result's `redaction` report lists removed text, pages turned into images and residual risks (font subsets and glyph spacing can still hint at the length of removed text). `optimize` is lossless (QPDF stream recompression, object streams, unused-resource removal, optional `linearize`) and returns the original bytes with a warning when nothing shrinks. `encrypt` permissions (`allowPrint`, `allowModify`, `allowCopy`) depend on the reader honoring them. `sanitize` fails closed if a script survives. `pdfa` writes PDF/A-2b after fixing what it can and self-checking; it is not a veraPDF validation and fails with `PDFA_UNSUPPORTED` when a problem cannot be fixed (for example non-embedded non-standard fonts or encryption). `layout` and `resize` do not carry form fields to new sheets. `crop` changes the view box and does not erase hidden content. `sign` places a visual image rather than a cryptographic signature. Local HTML omits scripts, remote resources and unsupported styling. Office reconstruction is approximate; warning keys describe reflow, inferred grids, skipped pages or other limitations. PDF → Office writes actual editable XML text/cells/shapes, not a full-page bitmap disguised as editable content. With `ocrMode:'off'`, pages without text are skipped; all-empty selections are rejected. `ocrMode:'auto'` recognizes those pages locally with `language:'eng'|'chi_tra'|'jpn'`. Recognition accuracy depends on the scan.

When a resource is being loaded, an `onProgress` event includes a localized `message` and `resource.phase`. A measurable step also includes `resource.loaded`, `resource.total`, and a `unit` of `bytes`, `items`, or `percent`. These values describe the current resource stage. During startup or verification the total can be unknown. The outer `ratio` tracks the operation overall.

API progress/errors default to English independently of the UI. `options.locale` accepts `en`, `zh-TW` or `ja`. Outputs may expose `warningKeys`, `warnings`, `skippedPages`, `ocrPages`, `sourcePages` and `editablePages`; preserve these when presenting a result. Binary identity and filenames are preserved except the engine's normal safe filename handling.

### GLM-OCR model file

Pass the release ZIP as a browser `File` or `Blob`. The host verifies it in slices. Only this model attachment has a separate 1 GiB allowance. Source PDFs and all other attachments keep their ordinary limits. A fast computer with sufficient memory is recommended. GLM uses WebGPU where possible and can retry on CPU. `capabilities().webGpuApi` reports whether the API exists. In OCR and OCR workflow steps choose ocrDevice from auto, gpu or cpu. For translation choose backend with the same values. Automatic translation uses CPU. The gpu option requests hybrid inference with CPU fallback. Health checks do not enable external services. The download and recognition can take substantially longer than the small handwriting model.

```js
await client.run({
  tool: 'ocr',
  files: [{name: scan.name, bytes: scan}],
  options: {ocrMode: 'glm', glmPack: {name: modelZip.name, bytes: modelZip}}
}, {onProgress: event => console.log(event.resource || event.message)});
```

`scan` and `modelZip` are user-selected files. For the smaller model use `ocrMode: 'handwriting'` with `handwritingPack`. Inspect the recognition against the original, especially cursive and Traditional/Simplified variants.

## Offline and full Office mode

All 31 tools can use bundled local engines. Office → PDF requires an explicit `officeMode:'light'|'full'`. **Light** mode is bundled and uses supported OOXML features/cached formula results. API/runner pages do not register a service worker; an ordinary browser fetch still requires an HTTP server or previously provisioned deployment cache. The local MCP adapter serves all assets itself and blocks external network access. Static deployments can use the site's normal offline cache separately.

**Full** Office mode additionally requires client/runtime `allowNetwork:true`, host policy permission, `crossOriginIsolated`, `SharedArrayBuffer`, the host's same-origin worker/WASM permissions and a first provider download of approximately 263 MB from the explicitly allowed provider. A remote embedded iframe cannot manufacture cross-origin isolation for an ordinary non-isolated parent. Configure top-level COOP/COEP and iframe permissions, or open the application directly for this mode. `capabilities()` reports `crossOriginIsolated`, `sharedArrayBuffer`, `allowNetwork` and `fullOfficeEnabled`. Successful first provisioning permits use of the complete provider cache; incomplete caches require re-provisioning. Documents remain local. The default offline-only policy rejects full mode **before** its provider is invoked.

## Product tiers / 產品層級

`api/deployment-profile.js` sets this copy's tier; change it with `node scripts/set-tier.mjs <1-5>`. Tier 1 offers the core tools, tier 2 adds the optional model packs (handwriting and GLM OCR, UVDoc, `translate`), tier 3 adds `workflow`. Tiers 4 and 5 are reserved for the server modules. `capabilities()` reports `tier` and `modules`; `getCatalog()` and `listTools()` list only what the tier offers, without pack-only modes or pack fields. `api/catalog.json` stays complete and marks each entry with `requires`, OCR modes with `modeRequirements.<mode>.requires` and scan with `optionRequirements`. A request outside the tier fails with `TIER_UNAVAILABLE` before any engine loads.

## Cancellation, lifetime and errors

Abort the per-call `AbortController`, or call `client.cancel()` for active document operations. Cancellation rejects with `name:'AbortError'`, `code:'ABORTED'` after the host job settles/cleans up; reuse the same client for the next call. The default job deadline is five minutes. A timed-out operation rejects with `code:'TIMEOUT'`. If a parser does not cooperate within the ten-second cancellation grace, the client destroys its iframe to release workers and creates a new one for the next request. JavaScript cannot interrupt synchronous work until the browser event loop can run; synchronous engine limits remain important. `dispose()` removes the iframe, closes the port and rejects pending requests.

Errors provide `code`, `message` and optional `details`. Stable API codes include `VALIDATION_ERROR`, `UNKNOWN_TOOL`, `RESOURCE_LIMIT`, `BUSY`, `NETWORK_DISABLED`, `ISOLATION_REQUIRED`, `ENGINE_UNAVAILABLE`, `HOST_LOAD_FAILED`, `INVALID_ORIGIN`, `PROTOCOL_ERROR`, `DISPOSED`, `ABORTED` and `TIMEOUT`. Engine errors use `ENGINE_ERROR` and preserve a specific code as `details.engineCode` when available. Initialization failures commonly mean a denied `frame-src`, wrong host path or incompatible deployment headers. Neither progress nor API diagnostics include input bytes/passwords.

## Reproducible checks

```sh
node api/build-catalog.mjs --check
node tests/api-catalog.mjs
node tests/api-browser.mjs
node tests/api-cross-origin.mjs
```

The last two commands launch an installed Edge/Chrome/Chromium with a fresh profile and temporary local HTTP ports, then clean up. Set `PDF4AGENT_BROWSER` to its executable if needed. No browser/dependency download is performed by those tests. The browser suite runs all 31 engines through the public iframe API, independently parses PDF text/geometry, renders pixels, inspects actual OOXML ZIP/XML, checks buffer ownership, cancellation/reuse and external-request denial. The cross-origin suite uses a parent with `worker-src 'none'` and `style-src 'none'` and verifies real QPDF/OCR/HTML work inside the host. Reports are written to `tests/api-verification-report.json` and `tests/api-cross-origin-report.json`.

After changing shared UI schemas, run `node api/build-catalog.mjs` to regenerate the machine-readable catalog. The catalog check prevents stale declarations from being distributed.

## Split images into pages / 一張圖片拆成多頁

```js
const result = await client.run({
  tool: 'images',
  files: [spread, cover].map(file => ({name:file.name, bytes:file})),
  options: {paper:'original', margin:0, imageCuts:[{x:[0.5], y:[0.4], order:'rtl'}, null]}
});
```

The first image yields four pages, starting at the top right, then top left, bottom right and bottom left. The second stays whole. Include one entry per file. Omit `imageCuts` to keep all images whole. The page limit is 100 per image. Vertical lines use `x` fractions measured from the left and horizontal lines use `y` fractions measured from the top, after orientation. Omit unused axes. Positions must increase strictly between 0 and 1 and fall on distinct interior pixels. For rows use `ltr` (default) or `rtl`. To read down columns use `column` from the left or `column-rtl` from the right.

第一張圖先在寬度 50% 和高度 40% 處分割，依序輸出右上、左上、右下、左下四頁。第二張圖用 `null` 保留整張，合計五頁。請依檔案順序逐張設定，單張最多 100 頁。`x` 從左量、`y` 從上量，比例須介於 0 和 1 之間且由小到大。未使用的方向可省略。

## Scan flat documents / 平面文件掃描

```js
const result = await client.run({
  tool: 'scan',
  files: [front, back].map(file => ({name:file.name, bytes:file})),
  options: {autoCrop: true, filter: 'enhance', paper: 'A4', margin: 12}
});
```

Supply photos in order. The default preserves the previous photo conversion. Enable local detection with `autoCrop` or pass one four-corner crop as `corners: [0.15,0.10, 0.9,0.1, 0.95,0.9, 0.07,0.9]` using normalized x/y pairs clockwise from the top left. The two options are mutually exclusive. Choose `filter` from `original`, `enhance`, `gray` and `bw`. A clockwise `rotation` of 0, 90, 180 or 270 follows cropping. Review the resulting pages and warnings. Missed or doubtful edges, such as print beyond the detected outline, retain the full frame and add a warning. All inputs use the same options. The caller supplies PNG or JPEG files and does not need camera access.

依序提供照片。開啟 `autoCrop` 會在本機逐頁偵測，找不到紙邊或沒把握時（例如偵測範圍外還有文字）會保留全圖並回傳警告。可改用 `corners` 指定左上、右上、右下、左下四點的 x、y 比例，所有照片共用同一組設定。請檢查結果是否誤裁。

### Curved edges and UVDoc / 曲邊及 AI 攤平

```js
const pages = await client.run({
  tool:'scan',
  files: photos.map(f=>({name:f.name,bytes:f})),
  options:{
    corners:[0,0, 1,0, 1,0.94, 0,0.94],
    edges:[0.5,0.05, 1,0.47, 0.5,0.99, 0,0.47],
    paper:'A4'
  }
});
```

For a fixed camera, corners and curved midpoints are shared across photos. Supply the four midpoints as normalized x/y pairs in top, right, bottom, left order. Use the midpoint itself, not the Bézier control point. Crossed or folded boundaries are rejected. To add the optional UVDoc step, pass `uvdocPack:{name:pack.name,bytes:pack}` where pack is the original model ZIP File, and optionally `unwarpStrength:0.75`. A value of 0 skips AI correction and 1 is the default with the pack. The ZIP counts toward the combined input limit.

固定機位可以用同一組四角和曲邊處理整批照片。邊界中點順序為上、右、下、左，各使用一組 x、y 比例。提供模型包後才會執行 UVDoc，攤平強度為 0 到 1。請核對頁緣與細字。
