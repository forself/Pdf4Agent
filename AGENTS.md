# Pdf4Agent for agents

Pdf4Agent runs document conversions in a browser. A hosted copy serves static files. It has no upload endpoint. For the local human-facing UI, extract the ZIP and open `index.html` directly in a desktop browser. No server or Node.js is needed for that entry point. Use HTTP(S) for the browser client API and Node.js for stdio MCP.

## Browser integration

1. Read [api/catalog.json](api/catalog.json) to discover tool IDs, file counts, option schemas and limits. The same catalog is available at the `api/catalog.json` path of any installation.
2. Import [api/client.js](api/client.js) from that installation and follow the [client example](api/README.md). Supply file bytes, names and options. The selected PDF engine runs in the installation's browser frame.
3. Read each output's name, MIME type and bytes. A split or image export can produce multiple outputs. Return all outputs the user requested. Surface conversion warnings, especially for scanned pages and reconstructed Office layouts.

## Offline translation

Read `translate` in `getCatalog().operations`. Pass one PDF and the matching original translation ZIP as `options.translationPack`. With MCP use `pdf4agent.translate` and workspace-relative paths. Set different `source` and `target` values from `zh-Hant`, `en` and `ja`. Request `format:"json"` when reviewing Chinese ↔ Japanese to see each page's English `pivot`. Check OCR and skipped-page warnings. Review names, amounts and dates against the original. The default output is a reflowed bilingual PDF. For a translation-only PDF or TXT set `bilingual:false`. JSON always contains the source.

For in-place translation of a PDF, set `layout:"preserve"` and `format:"pdf"`. Review the warnings for retained or unreadable regions. This mode ignores `bilingual`. Scanned areas retain the original image under the translation. Do not represent this output as redacted or guaranteed to be free of source text.

## Local MCP client

Configure the stdio command as `node` with the absolute path to `mcp/server.mjs`, followed by `--workspace` and the absolute path to an existing input/output directory. The bridge uses an installed Chrome, Edge or Chromium. The ZIP includes its JavaScript dependencies. See [MCP setup](mcp/README.md).

Discover tools with `tools/list`. The following are example arguments to `tools/call` for a file named `invoice.pdf` at the workspace root.

```json
{"name":"pdf4agent.inspect","arguments":{"input":"invoice.pdf"}}
```

```json
{"name":"pdf4agent.pdf-docx","arguments":{"inputs":[{"path":"invoice.pdf"}],"options":{"outputName":"invoice-editable"}}}
```

Use workspace-relative paths. The tool returns the paths of newly created files. For a scanned input, request OCR through the relevant options in the tool schema. For an Office input, select the `light` mode to convert locally. A regular MCP client does not need a public website or a separately started local web server.

For PP handwriting, the default `options.smartCorrection` is `true`. Set it to `false` when preserving raw recognition or processing Simplified Chinese. To compare results, run OCR twice on the original scan and use `extract-text` on each output. Verify proper nouns before relying on corrections.

For horizontal handwriting, pass `ocrMode: "handwriting"` with `handwritingPack` to use PP-OCRv6, the default handwriting model. At its default `scale: 3`, PP deskews and removes thin table rules. Set `scale: 1.5` for the faster 108 dpi path. To select GLM-OCR, pass `ocrMode: "glm"` with `glmPack`. The GLM download is about 740 MiB and works best with WebGPU. The ocrDevice option accepts auto, gpu or cpu, including in workflows. For translation use backend with the same values. WebGPU failure falls back to CPU. Supply the ZIP as a local File/Blob in the browser API or a workspace-relative file in MCP. Allow extra time for verification, model loading and recognition. [Browser API example](api/README.md) · [MCP example](mcp/README.md)

## Scanning photos

Use `scan` for photographed documents. Supply PNG or JPEG inputs in page order. The API never opens the camera. Pass `autoCrop:true` for local DocAligner or provide a clockwise normalized `corners` array of eight numbers starting at top left. Review the crop, especially dates and marks near the page edge. Without a confident detection the full photo is kept and a warning is returned. The optional `filter` is `original`, `enhance`, `gray` or `bw`. The optional `rotation` is 0, 90, 180 or 270 degrees clockwise. Each option applies to all inputs. When the pages need different settings, process separately and merge. Run OCR on the resulting PDF if requested.

For curved boundaries, pass `corners` and `edges` together. The latter gives normalized x/y at the middle of the top, right, bottom and left edges in order. Both are shared across the job. For optional neural correction, supply the unmodified Pdf4Agent-uvdoc.zip as `uvdocPack` with a name and bytes for the API, or a workspace path for MCP. Set `unwarpStrength` between 0 and 1. This operation is per photo. Inspect small print, tables and page edges before deciding whether to retain it. These tools cannot reconstruct hidden text.

For a video of someone turning pages, pass that one file to `scan`, or to `video-pages` first when pages must be chosen. Report the per-page warnings. If the result is `VIDEO_UNSUPPORTED`, ask for an H.264 MP4.

## Interactive steps and vision

The web's interactive tools exist as staged operations. Read first, then send changes: `read-blocks` and `edit-blocks`, `ocr` with `reviewCorrections` and `ocr-review`, `translation-project` and `translation-edit`, `analyze-images` before `scan` or `images`, `library-update` and `library-query`. See the [table](mcp/README.md).

If you can see images, call `pdf4agent.vision-check` once and pass its `visionToken` with later calls. If you cannot, never call `view` or guess positions. A `VISION_REQUIRED` or `VISION_UNAVAILABLE` error is final for that call. Use the alternative named in the message. Set `coordinatesFrom:"user"` only for numbers the person gave you.

## Batch operation

Discover `workflow` in `getCatalog().operations` alongside the 41 individual tools. Use `run({tool:"workflow",files,options:{plan}})` or MCP `pdf4agent.workflow` with `inputs` and `options.plan`. Read [the plan example](api/examples/workflow.json) and [workflow guide](WORKFLOWS.md). Return the ZIP, report failed files and check warnings. Never assume that every source succeeded just because the ZIP exists. Never assume access to browser dictionary settings. Attach a dictionary file to a PP workflow only when the user chooses to provide one.

## Shared UI and releases

Use the public components in [Bricks4Agent](BRICKS4AGENT.md). Add missing behavior in Bricks4Agent first, test and commit it there, then export the pinned source through `scripts/vendor-bricks.mjs`. Keep application layout in CSS and use theme tokens. Run `npm run verify:ui` before publishing. Validate the UI on a cold file origin and again via `node tests/file-ui.mjs --url <static-installation>/`. The catalog and the UI must expose the same tool IDs.

## Frontend review

For changes to the toolbox interface use [Taste Skill](https://github.com/Leonxlnx/taste-skill/tree/952435f63acece7d2fcb4b4d3c1786c1c43603e0/skills/taste-skill) (`design-taste-frontend`) when available. Apply its hierarchy, language, focus, touch and alignment checks to the live Bricks4Agent interface. Keep the working tools accessible in normal and sensitive mode. Inspect the actual localized controls at desktop, tablet and phone widths. Run `npm run test:privacy` on a current build. Keep the skill in the development environment, separate from published scripts and offline assets.

## Distribution

The website, local UI, client, MCP server, source, license texts and test fixtures ship in [Pdf4Agent.zip](https://forself.github.io/Pdf4Agent/downloads/Pdf4Agent.zip). The homepage can rebuild this ZIP from its own release manifest. Open the bundled `README.md` for local startup and rebuilding instructions.
