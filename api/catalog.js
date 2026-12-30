/** API schemas derive option names/defaults from the same data used by the UI. */
import { toolDefinitions, toolSchemas, outputNameField } from '../js/tool-config.js';
import { defaultOcrScales } from '../js/advanced-config.js';
import {workflowSchema} from './workflow-schema.js';
import { catalogs } from '../js/i18n/catalogs.js';
import { TIERS, catalogRequirements } from './tiers.js';
import { visionLevel } from './ops/sight.js';
import { agentOperations, bookSpread, videoTypes, translationBackend } from './ops/schema.js';

export const PROTOCOL_VERSION = 1;
export const API_VERSION = '1.0.0';
export const LIMITS = Object.freeze({ maxFiles: 100, maxGlmPackBytes: 1024 * 1048576, maxTranslationPackBytes: 256 * 1048576, maxFileBytes: 100 * 1048576, maxTotalBytes: 200 * 1048576, maxAttachmentBytes: 20 * 1048576, maxVideoBytes: 4096 * 1048576, maxLibraryBytes: 192 * 1048576, maxOutputBytes: 256 * 1048576, maxConcurrentJobs: 1 });
const copy = value => JSON.parse(JSON.stringify(value));
const metadata = {
  merge: ['Merge PDF', 'Combine PDFs in input order; each input may specify its own 1-based page range.'],
  split: ['Split PDF', 'Produce one PDF per page, per fixed-size group, or per specified range.'],
  images: ['Images to PDF', 'Combine PNG/JPEG files into a PDF. Optionally use imageCuts to split each image into pages before applying the paper and fitting settings.'],
  'pdf-images': ['PDF to images', 'Render selected PDF pages into separate PNG/JPEG files.'],
  extract: ['Extract PDF pages', 'Copy selected pages into a new PDF.'],
  reorder: ['Reorder PDF pages', 'Copy PDF pages in the order of the required zero-based indices array.'],
  delete: ['Delete PDF pages', 'Remove the specified pages; deleting every page is rejected.'],
  rotate: ['Rotate PDF pages', 'Rotate selected pages relative to their current rotation.'],
  watermark: ['Add watermark', 'Overlay text or a supplied PNG/JPEG image on selected PDF pages.'],
  'page-numbers': ['Add page numbers', 'Add page numbers; {page} and {total} are available in the format string, and {page:6} / {total:6} zero-pad to that many digits for Bates numbering.'],
  encrypt: ['Encrypt PDF', 'Protect a PDF with an AES-256 opening password and optional print/change/copy permissions; passwords remain in memory. Permissions are advisory: they depend on the reader honoring them.'],
  decrypt: ['Decrypt PDF', 'Remove PDF encryption using the supplied original password.'],
  compress: ['Compress PDF', 'Recompress images and keep text, forms, links and vectors. The original is returned when nothing gets smaller. Set compressMode to raster to rebuild pages as JPEG images, which loses them.'],
  crop: ['Crop PDF view', 'Change displayed crop margins in PDF points; this does not erase hidden page content.'],
  edit: ['Overlay PDF content', 'Place text, an image or a rectangle at a displayed-page percentage position.'],
  sign: ['Place signature image', 'Place a supplied signature image; this is a visual signature, not a certificate signature.'],
  redact: ['Redaction that keeps the text layer', 'Remove the text, image pixels and vector marks inside rectangles, plus annotations and fields that touch them and every attachment, XFA form and script. The rest of the page stays searchable. Pages that cannot be edited glyph by glyph become images; the result metadata lists them.'],
  'redact-raster': ['Permanent raster redaction', 'Cover a rectangle, then rebuild the page without the original objects or text layer.'],
  repair: ['Repair PDF', 'Use local QPDF WASM to repair readable structural damage.'],
  optimize: ['Lossless PDF optimization', 'Recompress streams, generate object streams and drop unused resources with local QPDF WASM. Image quality and text are unchanged. If the result is not smaller, the original bytes are returned with a warning. linearize=true writes a fast-web-view file.'],
  metadata: ['Edit document info', 'Change or clear Title, Author, Subject, Keywords, Creator and Producer. Existing XMP is rewritten to match; clearing removes Info and every XMP packet (ending any PDF/A claim). report holds the values before and after.'],
  sanitize: ['Remove hidden content', 'Remove JavaScript, open/launch/submit and similar actions, media annotations, attachments, XFA and metadata; links and annotations optionally. The output is re-opened and checked; if a script remains, no file is produced.'],
  bookmarks: ['Edit bookmarks', 'Replace the outline from one line ("1:Cover; 2:Chapter 1; >3:1.1", each > one level deeper) or a bookmarks array, or remove all bookmarks.'],
  attachments: ['PDF attachments', 'Extract every embedded file (document attachments and file-attachment annotations) as separate outputs, remove them all, or add one file from attachmentFile. Files are copied, never opened.'],
  layout: ['N-up and booklet', 'Place 2–16 pages per sheet, or impose a saddle-stitch booklet padded to a multiple of 4 pages. Annotations and form fields are not carried to the new sheets.'],
  resize: ['Change page size', 'Scale every page to a standard paper size as vectors; annotations and links move with the content.'],
  'blank-pages': ['Remove blank pages', 'Delete pages with no text, no dark vector marks and few dark image pixels. report.removedPages lists them; removing every page is refused.'],
  pdfa: ['Convert to PDF/A-2b', 'Fix common issues (scripts, attachments, annotation flags, missing output intent, replaceable non-embedded standard fonts, XMP) and write PDF/A-2b. The output is re-read and self-checked; unfixable problems fail with PDFA_UNSUPPORTED. Formal validation (veraPDF) is not run.'],
  compare: ['Compare two PDFs', 'Produce a visual difference report PDF for exactly two PDFs.'],
  'extract-text': ['Extract PDF text', 'Export the selected text-layer content as UTF-8 text.'],
  'pdf-markdown': ['PDF to Markdown', 'Export inferred text structure as UTF-8 Markdown.'],
  forms: ['Fill PDF forms', 'Fill supported AcroForm fields by name and optionally flatten the widgets. Use inspectPdf to discover fields.'],
  ocr: ['Searchable PDF OCR', 'Create a searchable scan locally. Printed OCR uses the bundled language models. For horizontal handwriting, use handwriting (PP-OCRv6, the default handwriting model) and its offline ZIP. To use GLM-OCR Q4 instead, select glm and supply its separate ZIP. GLM prefers WebGPU and can run slowly on the CPU. Choose ocrDevice auto, gpu (preferred) or cpu. Allow substantially more time for downloading and recognition.'],
  html: ['Local HTML to PDF', 'Render restricted local HTML. Scripts, external links, styles and remote resources are omitted.'],
  scan: ['Photos or a video to PDF', 'Combine photos with optional local edge detection, perspective correction, rotation and shadow removal. Alternatively pass one video (MP4, MOV or WebM, up to 24 minutes) of someone turning pages: each steady page becomes one PDF page and is cropped to the paper automatically. report.video lists the time and warnings of every page. No camera permission required.'],
  'docx-pdf': ['Word to PDF', 'Convert DOCX using explicit light or full mode. Full mode has additional isolation, cache and network requirements.'],
  'xlsx-pdf': ['Excel to PDF', 'Convert XLSX sheets using explicit light or full mode. Light mode uses cached formula results.'],
  'pptx-pdf': ['PowerPoint to PDF', 'Convert PPTX using explicit light or full mode. Inspect the PDF for layout differences.'],
  'pdf-docx': ['PDF to editable Word', 'Reconstruct a PDF as an editable DOCX with flowing paragraphs, native tables, pictures, colours, columns, headings and lists. Structure is inferred from positions, so review tables without borders.'],
  'pdf-xlsx': ['PDF to editable Excel', 'Rebuild tables as XLSX cells with merged cells, borders and shading. Amounts, percentages and dates are stored as numbers with their format; leading-zero identifiers and formula-like text stay text.'],
  'pdf-pptx': ['PDF to editable PowerPoint', 'Create real editable text boxes. A verified text-free graphic layer may be retained; scans are text-only after optional OCR.'],
};
const mimeByInput = {
  pdf: ['application/pdf'], 'pdf-pair': ['application/pdf'], images: ['image/png', 'image/jpeg'], html: ['text/html'],
  docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'], xlsx: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'], pptx: ['application/vnd.openxmlformats-officedocument.presentationml.presentation'],
};
const binary = { description: 'Browser: Uint8Array, ArrayBuffer or Blob. JSON: standard base64 string. No URL fetching is performed.', anyOf: [{ type: 'string', contentEncoding: 'base64' }, { type: 'object', description: 'Browser binary object (not a JSON object containing numeric keys).' }] };
const fileDefinition = { type: 'object', additionalProperties: false, required: ['name', 'bytes'], properties: { name: { type: 'string', minLength: 1, maxLength: 255 }, bytes: binary, mime: { type: 'string', maxLength: 150 }, type: { type: 'string', maxLength: 150 }, range: { type: 'string', maxLength: 4096, description: 'Optional 1-based page range for this merge input, e.g. 1-3,5.' } } };
const indices = { type: 'array', minItems: 1, maxItems: 100000, uniqueItems: true, items: { type: 'integer', minimum: 0, maximum: 10000000 }, description: 'Zero-based source page indices, in output order. Actual document bounds are checked by the engine.' };
const fieldValue = { anyOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }, { type: 'array', maxItems: 1000, items: { type: 'string' } }] };
function lookup(key) { return String(key || '').split('.').reduce((value, part) => value?.[part], catalogs.en); }
function typed(value) { if (value === 'true') return true; if (value === 'false') return false; if (typeof value === 'string' && /^-?(?:\d+\.?\d*|\.\d+)$/.test(value)) return Number(value); return value; }
function fieldSchema(field) {
  const result = { title: field.name, 'x-ui-label-key': field.labelKey };
  if (field.hintKey) result['x-ui-hint-key'] = field.hintKey;
  if (field.component === 'File') {
    if (field.name === 'glmPack') return { ...result, type:'object', additionalProperties:false, required:['name','bytes'], properties:{name:copy(fileDefinition.properties.name), bytes:{type:'object',description:'A browser File or Blob from the separate model ZIP.'}}, description:'GLM-OCR model ZIP as a File/Blob, with a dedicated 1 GiB limit. Required in glm mode. The runtime verifies every chunk against the release manifest.' };
    if (field.name === 'handwritingPack') return { ...result, type: 'object', additionalProperties: false, required: ['name', 'bytes'], properties: { name: copy(fileDefinition.properties.name), bytes: copy(binary), mime: copy(fileDefinition.properties.mime) }, description: 'The unmodified Pdf4Agent handwriting ZIP for this version, supplied as local bytes. Required for handwriting OCR. Maximum 64 MiB.' };
    return { ...result, ...copy(fileDefinition), description: 'A local PNG/JPEG attachment, supplied as bytes. Maximum 20 MiB.' };
  }
  if (field.component === 'NumberInput') Object.assign(result, { type: 'integer', minimum: field.min, maximum: field.max });
  else if (field.component === 'Checkbox') result.type = 'boolean';
  else if (field.component === 'Dropdown') { const values = field.items.map(item => typed(item.value)); Object.assign(result, { type: typeof values[0], enum: values }); }
  else Object.assign(result, { type: 'string', maxLength: field.maxLength || 4096 });
  if (field.type === 'password') { result.writeOnly = true; result.description = 'Never logged or persisted. The QPDF engine also checks the 127-byte UTF-8 limit.'; }
  if ('value' in field) { const value = field.component === 'Dropdown' ? typed(field.value) : field.value; if (!result.enum || result.enum.includes(value)) result.default = value; }
  else if (field.defaultKey) result.default = lookup(field.defaultKey) || '';
  if (field.name === 'range') result.description = '1-based pages, e.g. 1-3,5. Empty means every page. Duplicate/out-of-bounds pages are rejected.';
  if (['x', 'y', 'width', 'height'].includes(field.name)) result.description = 'Percentage of the displayed page, using its top-left origin (not PDF bottom-left coordinates).';
  if (['left', 'right', 'top', 'bottom', 'margin', 'size', 'fontSize'].includes(field.name)) result['x-unit'] = 'PDF points';
  return result;
}
function optionsFor(tool) {
  const fields = [...(toolSchemas[tool.id] || []), outputNameField].filter(field => field.name && !field.uiOnly), properties = {}, required = [], allOf = [];
  for (const field of fields) {
    properties[field.name] = fieldSchema(field);
    const visibleWhen = tool.id === 'edit' && field.name === 'editImage' ? { kind: 'image' } : field.visibleWhen;
    const needed = field.required && field.name !== 'confirmPassword' || field.component === 'File';
    if (needed && visibleWhen) allOf.push({ if: { properties: Object.fromEntries(Object.entries(visibleWhen).map(([name, value]) => [name, { const: typed(value) }])), required: Object.keys(visibleWhen) }, then: { required: [field.name] } });
    else if (needed) required.push(field.name);
  }
  properties.locale = { type: 'string', enum: ['en', 'zh-TW', 'ja'], default: 'en', description: 'Progress/error language. API defaults to English; UI language is independent.' };
  if (['extract', 'delete', 'reorder', 'rotate', 'pdf-images', 'watermark', 'page-numbers'].includes(tool.id)) properties.indices = copy(indices);
  if (tool.id === 'reorder') required.push('indices');
  if (tool.id === 'encrypt') properties.confirmPassword.description = 'Optional API confirmation. If supplied, it must equal password.';
  if (tool.id === 'forms') properties.formValues = { type: 'object', additionalProperties: fieldValue, maxProperties: 10000, default: {}, description: 'Actual AcroForm field names -> values. Discover supported names, choices and types with inspectPdf.' };
  if (tool.id === 'edit') { properties.opacity = { type: 'number', minimum: 0.01, maximum: 1, default: 1 }; properties.color = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', default: '#1a1a2e' }; allOf.push({ if: { properties: { kind: { const: 'text' } }, required: ['kind'] }, then: { required: ['text'] } }); }
  if (tool.id === 'redact') properties.rectangles = { type: 'array', minItems: 1, maxItems: 1000, description: 'Optional list of boxes in the same percentage units as x/y/width/height. Each box applies to its page, or to every page in range when page is omitted. When given, x/y/width/height are ignored.', items: { type: 'object', additionalProperties: false, required: ['x', 'y', 'width', 'height'], properties: { page: { type: 'integer', minimum: 1, description: '1-based page number.' }, x: { type: 'number', minimum: 0, maximum: 100 }, y: { type: 'number', minimum: 0, maximum: 100 }, width: { type: 'number', exclusiveMinimum: 0, maximum: 100 }, height: { type: 'number', exclusiveMinimum: 0, maximum: 100 } } } };
  if (tool.id === 'sign') properties.opacity = { type: 'number', minimum: 0.01, maximum: 1, default: 1 };
  if (tool.id === 'attachments') properties.attachmentFile.description = 'Any file type, supplied as bytes, to embed as an attachment (maximum 20 MiB). Required when attachmentMode is add. It is stored as-is and never opened.';
  if (tool.id === 'bookmarks') {
    const node = { type: 'object', additionalProperties: false, required: ['title', 'page'], properties: { title: { type: 'string', minLength: 1, maxLength: 500 }, page: { type: 'integer', minimum: 1 }, level: { type: 'integer', minimum: 1, maximum: 16, description: 'Optional explicit depth; defaults to the nesting depth.' }, children: { type: 'array', maxItems: 5000, items: { type: 'object' } } } };
    properties.bookmarks = { type: 'array', minItems: 1, maxItems: 5000, items: node, description: 'Optional tree of bookmarks (title, 1-based page, children). When given, outline is ignored.' };
  }
  if (tool.id === 'ocr') {
    properties.smartCorrection.description = 'PP handwriting only. Prefer following characters when reranking Chinese candidates and convert to Traditional Chinese. Set false to retain raw OCR, including original character forms.';
    properties.reviewCorrections = {type:'boolean',default:false,description:'PP handwriting with smartCorrection only. Also return the clean scan and ocr-review.json, which lists every line and automatic correction. Continue with ocr-review.'};
    properties.dictionaryFile = {type:'object',additionalProperties:false,required:['name','bytes'],properties:{name:copy(fileDefinition.properties.name),bytes:copy(binary),mime:copy(fileDefinition.properties.mime)},description:'Personal dictionary JSON for PP handwriting with smartCorrection, maximum 1 MiB. Create it with handwriting-dictionary or export it on the web.'};
    // A single JSON Schema default would mislead callers that fill defaults before sending a job.
    delete properties.scale.default;
    properties.scale['x-default-by-ocrMode'] = {...defaultOcrScales};
    properties.scale.description = 'Render scale (72 DPI per unit). When omitted, PP handwriting uses 216 DPI with deskew and rule removal; printed OCR and GLM use 108 DPI. Lower scales use the original PP scan.';
  }
  if (tool.id === 'compare') { properties.scale = { type: 'number', minimum: 0.25, maximum: 3, default: 1 }; properties.threshold = { type: 'integer', minimum: 0, maximum: 255, default: 24 }; }
  if (tool.id === 'images') {
    const axis = description => ({
      type: 'array', maxItems: 99, uniqueItems: true, items: {type:'number',exclusiveMinimum:0,exclusiveMaximum:1}, description
    });
    properties.imageCuts = {
      type: 'array', minItems: 1, maxItems: LIMITS.maxFiles,
      description: 'One entry in input order per image. Use null to keep an image whole. Each grid yields at most 100 pages. Positions must increase and round to distinct interior pixels in the oriented image.',
      items: { anyOf: [{type:'null'}, {
        type: 'object', additionalProperties: false,
        properties: {
          x: axis('Vertical lines as fractions of the width from the left. Use [] for none.'),
          y: axis('Horizontal lines as fractions of the height from the top. Use [] for none.'),
          order: {type:'string', enum:['ltr','rtl','column','column-rtl'], default:'ltr',
            description:'Rows from top to bottom, reading left to right (ltr) or right to left (rtl). For columns, read down each column starting on the left (column) or right (column-rtl).'}
        }
      }] }
    };
  }
  if (tool.id === 'scan') {
    properties.autoCrop = {type:'boolean',default:false,description:'Use local DocAligner to detect each page. No detection keeps the entire photo and emits a warning. For a video this is on unless you set it to false or supply corners.'};
    properties.corners = {type:'array',minItems:8,maxItems:8,items:{type:'number',minimum:0,maximum:1},description:'Normalized x,y pairs for TL, TR, BR, BL (one crop for all photos). Mutually exclusive with autoCrop.'};
    properties.edges = {type:'array',minItems:8,maxItems:8,items:{type:'number',minimum:0,maximum:1},description:'Fixed curved boundaries. Supply normalized x,y at the top, right, bottom and left edge midpoints, in that order. Requires corners.'};
    properties.uvdocPack = {type:'object',additionalProperties:false,required:['name','bytes'],properties:{name:copy(fileDefinition.properties.name),bytes:copy(binary),mime:copy(fileDefinition.properties.mime)},description:'Optional verified Pdf4Agent-uvdoc.zip. Flatten each page inside the selected boundary locally.'};
    properties.unwarpStrength = {type:'number',minimum:0,maximum:1,description:'UVDoc strength from 0 to 1. Requires uvdocPack. Defaults to 1 when the model is supplied.'};
    properties.filter = {type:'string',enum:['original','enhance','gray','bw'],default:'original',description:'Image filter. Enhance brightens the paper and reduces shadows.'};
    properties.rotation = {type:'integer',enum:[0,90,180,270],default:0,description:'Clockwise degrees after perspective correction.'};
    properties.bookSpread = copy(bookSpread);
    const {autoCrop,corners,edges,unwarpStrength,filter,rotation} = properties;
    const own = ({default:_, ...schema}) => copy(schema);
    properties.pages = {type:'array',minItems:1,maxItems:LIMITS.maxFiles,description:'Different settings per photo, one entry in input order. Use null to keep the shared settings. Fields that you leave out also keep the shared value. Not for a video: get its pages with video-pages first.',
      items:{anyOf:[{type:'null'},{type:'object',additionalProperties:false,properties:{autoCrop:own(autoCrop),corners:own(corners),edges:own(edges),unwarpStrength:own(unwarpStrength),filter:own(filter),rotation:own(rotation)}}]}};
  }
  if (tool.id === 'pdf-pptx') properties.preserveGraphics = { type: 'boolean', default: true, description: 'Keep a verified text-free image/vector background where safe. Unsafe/scan backgrounds fall back to editable text with warnings.' };
  const schema = { type: 'object', additionalProperties: false, properties, ...(required.length ? { required } : {}), ...(allOf.length ? { allOf } : {}) };
  return schema;
}
function outputTypes(tool) { if (tool === 'attachments') return ['application/pdf', 'application/octet-stream']; if (tool === 'pdf-images') return ['image/png', 'image/jpeg']; if (tool === 'extract-text') return ['text/plain']; if (tool === 'pdf-markdown') return ['text/markdown']; if (tool === 'pdf-docx') return [mimeByInput.docx[0]]; if (tool === 'pdf-xlsx') return [mimeByInput.xlsx[0]]; if (tool === 'pdf-pptx') return [mimeByInput.pptx[0]]; return ['application/pdf']; }
function translationOperation() {
  const languages = ['zh-Hant', 'en', 'ja'];
  const optionsSchema = {
    type: 'object', additionalProperties: false, required: ['source', 'target', 'translationPack'],
    properties: {
      source: { type: 'string', enum: languages },
      target: { type: 'string', enum: languages },
      backend: translationBackend,
      translationPack: {
        type: 'object', additionalProperties: false, required: ['name', 'bytes'],
        properties: { name: copy(fileDefinition.properties.name), bytes: { type: 'object', description: 'A local File or Blob containing Pdf4Agent-translation.zip (maximum 256 MiB).' } }
      },
      ocr: { type: 'boolean', default: true, description: 'Use local OCR for pages without usable text.' },
      layout: {
        type: 'string', enum: ['reflow', 'preserve'], default: 'reflow',
        description: 'Choose preserve for PDF only to replace text in place where possible. Keep original blocks when recognition or fitting fails. Check warnings and review the result.'
      },
      bilingual: { type: 'boolean', default: true, description: 'Include the source in reflowed PDF or TXT. Ignored for preserved layouts. JSON always retains the source and any English intermediate text.' },
      format: { type: 'string', enum: ['pdf', 'txt', 'json'], default: 'pdf' }
    },
    if: { required: ['layout'], properties: { layout: { const: 'preserve' } } },
    then: { properties: { format: { const: 'pdf' } } },
    oneOf: languages.map(source => ({ properties: { source: { const: source }, target: { enum: languages.filter(target => target !== source) } } }))
  };
  const files = { type: 'array', minItems: 1, maxItems: 1, items: { $ref: '#/$defs/file' } };
  return {
    id: 'translate', title: 'Translate a PDF offline', engine: 'translate',
    description: 'Translate one PDF (up to 200 pages and 500,000 characters) between Traditional Chinese, English and Japanese. Chinese to Japanese and Japanese to Chinese use English as an intermediate language. PDF output reflows text by default. Choose layout="preserve" to retain the original pages, images and tables where possible.',
    inputTypes: ['application/pdf'], outputTypes: ['application/pdf', 'text/plain', 'application/json'],
    fileConstraints: { minFiles: 1, maxFiles: 1, maxFileBytes: LIMITS.maxFileBytes, maxTotalBytes: LIMITS.maxTotalBytes },
    optionsSchema,
    inputSchema: { type: 'object', additionalProperties: false, required: ['tool', 'files', 'options'],
      properties: { tool: { const: 'translate' }, files, options: optionsSchema }, $defs: { file: copy(fileDefinition) } }
  };
}
export function getCatalog() {
  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema', name: 'Pdf4Agent', apiVersion: API_VERSION, protocolVersion: PROTOCOL_VERSION, binaryTransport: 'transferable-arraybuffer', limits: LIMITS,
    methods: ['listTools', 'getCatalog', 'run', 'inspectPdf', 'capabilities', 'cancel'],
    source: { definitions: 'js/tool-config.js', options: ['js/tool-config.js', 'js/advanced-config.js', 'js/office-export-config.js'], generator: 'api/build-catalog.mjs' },
    tiers: Object.fromEntries(Object.entries(TIERS).map(([tier, modules]) => [tier, [...modules]])),
    operations: [workflowSchema(LIMITS,copy(fileDefinition),optionsFor(toolDefinitions.find(t=>t.id==='ocr'))), translationOperation()].map(operation => ({...operation, requires: catalogRequirements(operation.id).requires, ...(visionLevel(operation.id) ? {vision: visionLevel(operation.id)} : {})})).concat(agentOperations(LIMITS,copy(fileDefinition))),
    tools: toolDefinitions.map(tool => {
      const [title, description] = metadata[tool.id] || [tool.id, tool.id], optionsSchema = optionsFor(tool), maxFiles = tool.input === 'pdf-pair' ? 2 : tool.multiple ? LIMITS.maxFiles : 1, minFiles = tool.input === 'pdf-pair' ? 2 : 1;
      const files = { type: 'array', minItems: minFiles, maxItems: maxFiles, items: { $ref: '#/$defs/file' } };
      const needs = catalogRequirements(tool.id);
      return { id: tool.id, title, description, engine: tool.engine, requires: needs.requires, inputTypes: tool.id === 'scan' ? [...mimeByInput.images, ...videoTypes] : mimeByInput[tool.input] || ['application/pdf'], outputTypes: outputTypes(tool.id), fileConstraints: { minFiles, maxFiles, maxFileBytes: tool.id === 'html' ? 5 * 1048576 : tool.input === 'images' ? LIMITS.maxAttachmentBytes : LIMITS.maxFileBytes, maxTotalBytes: LIMITS.maxTotalBytes }, optionsSchema,
        inputSchema: { type: 'object', additionalProperties: false, required: ['tool', 'files'], properties: { tool: { const: tool.id }, files, options: optionsSchema }, $defs: { file: copy(fileDefinition) } },
        ...(tool.id === 'ocr' ? {modeRequirements:{
          print:{network:false}, handwriting:{network:false,attachment:'handwritingPack',webGPUOptional:true,requires:needs.modeModules.handwriting},
          glm:{network:false,attachment:'glmPack',webGPUOptional:true,maxModelBytes:LIMITS.maxGlmPackBytes,requires:needs.modeModules.glm}
        }} : {}),
        ...(tool.engine === 'office' ? { modeRequirements: { light: { network: false }, full: { explicitNetworkOptIn: true, crossOriginIsolated: true, completeRuntimeCacheForOffline: true, initialRuntimeBytesApprox: 263000000 } } } : {}),
        ...(tool.id === 'compress' || tool.id === 'redact-raster' ? { rasterizesPages: true } : {}),
        ...(tool.id === 'scan' ? { acceptsVideo: true } : {}),
        ...(visionLevel(tool.id) ? { vision: visionLevel(tool.id) } : {}),
        ...(needs.optionModules ? { optionRequirements: needs.optionModules } : {}),
      };
    })
  };
}
export const CATALOG = getCatalog();
export function getTool(id) { return CATALOG.tools.find(tool => tool.id === id) || CATALOG.operations.find(operation=>operation.id===id); }
function validationError(message, path) { const error = new Error(message); error.code = 'VALIDATION_ERROR'; error.details = { path }; return error; }
function plain(value) { return value !== null && typeof value === 'object' && !Array.isArray(value) && Object.prototype.toString.call(value) === '[object Object]'; }
function validate(value, schema, path) {
  if (schema.anyOf) { if (!schema.anyOf.some(candidate => { try { validate(value, candidate, path); return true; } catch (_) { return false; } })) throw validationError('Invalid value at ' + path, path); return; }
  if (schema.const !== undefined && value !== schema.const) throw validationError('Unexpected value at ' + path, path);
  if (schema.enum && !schema.enum.includes(value)) throw validationError('Unsupported value at ' + path, path);
  if (schema.type === 'string') { if (typeof value !== 'string' || schema.maxLength && value.length > schema.maxLength || schema.minLength && value.length < schema.minLength || schema.pattern && !new RegExp(schema.pattern).test(value)) throw validationError('Expected bounded text at ' + path, path); }
  else if (schema.type === 'number' || schema.type === 'integer') { if (typeof value !== 'number' || !Number.isFinite(value) || schema.type === 'integer' && !Number.isInteger(value) || schema.minimum !== undefined && value < schema.minimum || schema.maximum !== undefined && value > schema.maximum || schema.exclusiveMinimum !== undefined && value <= schema.exclusiveMinimum || schema.exclusiveMaximum !== undefined && value >= schema.exclusiveMaximum) throw validationError('Expected a number within declared bounds at ' + path, path); }
  else if (schema.type === 'boolean') { if (typeof value !== 'boolean') throw validationError('Expected boolean at ' + path, path); }
  else if (schema.type === 'null') { if (value !== null) throw validationError('Expected null at ' + path, path); }
  else if (schema.type === 'array') { if (!Array.isArray(value) || schema.minItems && value.length < schema.minItems || schema.maxItems && value.length > schema.maxItems || schema.uniqueItems && new Set(value).size !== value.length) throw validationError('Invalid array at ' + path, path); for (let index = 0; index < value.length; index++) validate(value[index], schema.items, path + '[' + index + ']'); }
  else if (schema.type === 'object') {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw validationError('Expected an object at ' + path, path);
    if (!plain(value) && schema.properties) throw validationError('Expected an object at ' + path, path);
    if (!plain(value) && schema.additionalProperties) throw validationError('Expected an object at ' + path, path);
    if (!plain(value) && !schema.properties && !schema.additionalProperties) return;
    if (schema.maxProperties && Object.keys(value).length > schema.maxProperties) throw validationError('Too many fields at ' + path, path);
    for (const [key, item] of Object.entries(value)) { const property = schema.properties && Object.hasOwn(schema.properties,key) ? schema.properties[key] : undefined; if (property) validate(item, property, path + '.' + key); else if (schema.additionalProperties === false) throw validationError('Unknown option ' + key, path + '.' + key); else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') validate(item, schema.additionalProperties, path + '.' + key); }
    for (const key of schema.required || []) if (!Object.hasOwn(value, key) || value[key] === '') throw validationError('Missing required option ' + key, path + '.' + key);
    for (const rule of schema.allOf || []) if ((rule.if.required || []).every(key => Object.hasOwn(value, key)) && Object.entries(rule.if.properties || {}).every(([key, condition]) => value[key] === condition.const)) for (const key of rule.then.required || []) if (!Object.hasOwn(value, key) || value[key] === '' || value[key] === null) throw validationError('Missing required option ' + key, path + '.' + key);
  }
}
export function normalizeOptions(id, input = {}) {
  const tool = getTool(id); if (!tool) { const error = new Error('Unknown PDF tool: ' + id); error.code = 'UNKNOWN_TOOL'; throw error; }
  if (!plain(input)) throw validationError('options must be an object', 'options');
  const result = Object.fromEntries(Object.entries(tool.optionsSchema.properties).filter(([, value]) => 'default' in value).map(([key, value]) => [key, copy(value.default)]));
  for (const [key, value] of Object.entries(input)) Object.defineProperty(result, key, { value, enumerable: true, configurable: true, writable: true });
  if (id==='scan') {
    if (input.autoCrop && input.corners) throw validationError('Choose fixed corners or autoCrop.', 'options.corners');
    if (input.edges && !input.corners) throw validationError('Curved edges require fixed corners.', 'options.edges');
    if (input.unwarpStrength!==undefined && !input.uvdocPack) throw validationError('UVDoc strength requires uvdocPack.', 'options.unwarpStrength');
    (Array.isArray(input.pages) ? input.pages : []).forEach((page, i) => {
      const at = 'options.pages[' + i + ']';
      if (page?.autoCrop && page.corners) throw validationError('Choose fixed corners or autoCrop.', at + '.corners');
      if (page?.edges && !page.corners && !input.corners) throw validationError('Curved edges require fixed corners.', at + '.edges');
      if (page?.unwarpStrength !== undefined && !input.uvdocPack) throw validationError('UVDoc strength requires uvdocPack.', at + '.unwarpStrength');
    });
  }
  if (id === 'ocr') for (const key of ['reviewCorrections','dictionaryFile']) {
    if (input[key] && (result.ocrMode !== 'handwriting' || !result.smartCorrection)) throw validationError(key + ' requires ocrMode="handwriting" with smartCorrection.', 'options.' + key);
  }
  if (id === 'ocr' && !Object.hasOwn(input,'scale')) result.scale = defaultOcrScales[result.ocrMode];
  validate(result, tool.optionsSchema, 'options');
  if (id === 'images' && result.imageCuts) result.imageCuts.forEach((cuts, i) => {
    if (!cuts) return;
    const path = 'options.imageCuts[' + i + ']';
    if (((cuts.x?.length ?? 0) + 1) * ((cuts.y?.length ?? 0) + 1) > 100) throw validationError('An image can produce at most 100 pages.', path);
    for (const axis of ['x','y']) {
      if (cuts[axis]?.some((v,j) => j && v <= cuts[axis][j-1])) throw validationError('Cut positions must be strictly increasing.', path + '.' + axis);
    }
  });
  if (id === 'translate' && result.source === result.target) throw validationError('Choose different source and target languages.', 'options.target');
  if (id === 'translate' && result.layout === 'preserve' && result.format !== 'pdf') throw validationError('Preserved layout requires PDF output.', 'options.format');
  if (id === 'encrypt' && input.confirmPassword !== undefined && result.password !== input.confirmPassword) throw validationError('Password confirmation does not match', 'options.confirmPassword');
  return result;
}
