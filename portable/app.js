/*! Pdf4Agent file edition. Component and engine notices: ../THIRD_PARTY_NOTICES.md
Bundler helper code: esbuild
MIT License

Copyright (c) 2020 Evan Wallace

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

*/
(() => {
  var __defProp = Object.defineProperty;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __esm = (fn, res, err) => function() {
    if (err) throw err[0];
    try {
      return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
    } catch (e) {
      throw err = [e], e;
    }
  };
  var __export = (target, all) => {
    for (var name in all)
      __defProp(target, name, { get: all[name], enumerable: !0 });
  };

  // js/release-archive.js
  async function sha256(bytes2) {
    let digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes2));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }
  async function readDescriptor(bytes2) {
    let info = JSON.parse(decoder.decode(bytes2));
    if (info.product !== "Pdf4Agent" || info.format !== 1 || !Array.isArray(info.files) || !info.files.length) throw Error("Invalid release manifest");
    let seen = /* @__PURE__ */ new Set([descriptor]);
    for (let entry of info.files) {
      if (typeof entry.path != "string" || /[\\:%?#\x00-\x1f]/.test(entry.path) || entry.path.split("/").some((segment) => !segment || [".", "..", ".git", "node_modules"].includes(segment)) || seen.has(entry.path) || !Number.isSafeInteger(entry.bytes) || entry.bytes < 0 || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw Error("Invalid release file");
      seen.add(entry.path);
    }
    return info;
  }
  async function makeArchive(JSZip2, manifestBytes, loadFile, onProgress = () => {
  }) {
    let manifest = await readDescriptor(manifestBytes), zip = new JSZip2(), options = { date: timestamp, createFolders: !1 }, fileCount = manifest.files.length, lastPercent = -1;
    function report(value) {
      let percent = Math.floor(value);
      percent !== lastPercent && (lastPercent = percent, onProgress(percent));
    }
    for (let start = 0; start < fileCount; start += 12) {
      let group2 = manifest.files.slice(start, start + 12), files = await Promise.all(group2.map(async (entry) => {
        let data = await loadFile(entry.path);
        if (data.byteLength !== entry.bytes || await sha256(data) !== entry.sha256) throw Error("Integrity mismatch: " + entry.path);
        return data;
      }));
      group2.forEach((entry, i) => zip.file(entry.path, files[i], options)), report((start + group2.length) / fileCount * 60);
    }
    return zip.file(descriptor, manifestBytes, options), zip.generateAsync({ type: "uint8array", compression: "DEFLATE", compressionOptions: { level: 6 } }, (meta) => report(60 + meta.percent * 0.4));
  }
  var decoder, timestamp, descriptor, init_release_archive = __esm({
    "js/release-archive.js"() {
      decoder = new TextDecoder("utf-8", { fatal: !0 }), timestamp = /* @__PURE__ */ new Date("2000-01-01T00:00:00Z"), descriptor = "release-manifest.json";
    }
  });

  // js/self-package.js
  var self_package_exports = {};
  __export(self_package_exports, {
    buildOfflineBundle: () => buildOfflineBundle,
    downloadOfflineBundle: () => downloadOfflineBundle
  });
  function chooseReleaseDirectory() {
    return new Promise((resolve, reject) => {
      let picker = document.createElement("input");
      picker.type = "file", picker.webkitdirectory = !0, picker.hidden = !0;
      let finish = (callback, value) => {
        picker.remove(), callback(value);
      };
      picker.oncancel = () => finish(reject, new DOMException("Directory selection cancelled", "AbortError")), picker.onchange = () => {
        let files = /* @__PURE__ */ new Map();
        for (let file of picker.files) {
          let relative = file.webkitRelativePath;
          files.set(relative.slice(relative.indexOf("/") + 1), file);
        }
        finish(resolve, files);
      }, document.body.append(picker), picker.click();
    });
  }
  async function buildFromDirectory(onProgress) {
    let files = await chooseReleaseDirectory();
    async function read(path) {
      let file = files.get(path);
      if (!file) throw Error("Missing release file: " + path);
      return new Uint8Array(await file.arrayBuffer());
    }
    let archive = await makeArchive(JSZip, await read(descriptor), read, onProgress);
    return new Blob([archive], { type: "application/zip" });
  }
  async function getBytes(url) {
    let response = await fetch(url, { cache: "no-store" });
    if (!response.ok) throw Error("Cannot read " + url.pathname + " (" + response.status + ")");
    return new Uint8Array(await response.arrayBuffer());
  }
  async function buildOfflineBundle(onProgress) {
    if (location.protocol === "file:") return buildFromDirectory(onProgress);
    let cache = await globalThis.caches?.open(cacheName).catch(() => null), manifestURL = new URL(descriptor, base), bytes2;
    try {
      bytes2 = await getBytes(manifestURL);
    } catch (error) {
      let previous = await cache?.match(manifestURL);
      if (!previous) throw error;
      bytes2 = new Uint8Array(await previous.arrayBuffer());
    }
    await readDescriptor(bytes2);
    let revision = await sha256(bytes2), key = new URL("downloads/Pdf4Agent.zip", base);
    key.searchParams.set("release", revision);
    let saved = await cache?.match(key);
    if (saved) return saved.blob();
    let seed;
    try {
      let candidate = await JSZip.loadAsync(await getBytes(key)), embedded = candidate.file(descriptor);
      embedded && await sha256(await embedded.async("uint8array")) === revision && (seed = candidate);
    } catch {
    }
    let result = await makeArchive(JSZip, bytes2, async (path) => {
      if (seed) return seed.file(path).async("uint8array");
      let url = new URL(path.split("/").map(encodeURIComponent).join("/"), base);
      return url.searchParams.set("release", revision), getBytes(url);
    }, onProgress), blob = new Blob([result], { type: "application/zip" });
    if (cache)
      try {
        await cache.put(key, new Response(blob)), await cache.put(manifestURL, new Response(bytes2));
        for (let request of await cache.keys())
          request.url !== key.href && request.url !== manifestURL.href && await cache.delete(request);
      } catch {
      }
    return blob;
  }
  async function downloadOfflineBundle(onProgress) {
    let blob = await buildOfflineBundle(onProgress), link = document.createElement("a");
    link.href = URL.createObjectURL(blob), link.download = "Pdf4Agent.zip", document.body.append(link), link.click(), link.remove(), setTimeout(() => URL.revokeObjectURL(link.href), 6e4);
  }
  var base, cacheName, init_self_package = __esm({
    "js/self-package.js"() {
      init_release_archive();
      base = location.protocol === "file:" ? new URL("./", document.baseURI) : new URL("../", new URL("js/self-package.js", document.baseURI).href), cacheName = "Pdf4Agent-distribution-" + base.href;
    }
  });

  // js/office-export-writers.js
  var office_export_writers_exports = {};
  __export(office_export_writers_exports, {
    default: () => office_export_writers_default,
    inferPage: () => inferPage,
    spreadsheetValue: () => spreadsheetValue,
    write: () => write
  });
  function fail(code, message) {
    let error = new Error(message);
    throw error.code = code, error;
  }
  function check(signal) {
    if (signal?.aborted) throw new DOMException("Export cancelled.", "AbortError");
  }
  function clean(value) {
    return Array.from(String(value ?? ""), (character) => {
      let n2 = character.codePointAt(0);
      return n2 >= 55296 && n2 <= 57343 ? "�" : character;
    }).join("").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
  }
  function escape(value) {
    return clean(value).replace(
      /[&<>"']/g,
      (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]
    );
  }
  function spreadsheetText(value) {
    return escape(
      clean(value).replace(/_(?=x[0-9a-f]{4}_)/gi, "_x005F_").replace(/\r/g, "_x000D_")
    );
  }
  function number2(value, fallback = 0) {
    let n2 = Number(value);
    return Number.isFinite(n2) ? n2 : fallback;
  }
  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }
  function integer(value) {
    return Math.round(number2(value));
  }
  function color(value, fallback = "000000") {
    let text2 = String(value || "").replace(/^#/, "");
    return /^[0-9a-f]{6}$/i.test(text2) ? text2.toUpperCase() : fallback;
  }
  function font(value, fallback = "Arial") {
    let name = clean(value || "").trim();
    return !name || /^(?:g_d\d+_f\d+|sans-serif|serif|monospace)$/i.test(name) ? fallback : name.slice(0, 120);
  }
  function byteArray(value) {
    if (value instanceof Uint8Array) return value;
    if (value instanceof ArrayBuffer) return new Uint8Array(value);
    if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    fail("PDF_OFFICE_IMAGE_DATA", "Invalid image data.");
  }
  function relationships(entries) {
    return XML + '<Relationships xmlns="' + REL + '">' + entries.map(
      (entry) => '<Relationship Id="' + escape(entry.id) + '" Type="' + escape(entry.type) + '" Target="' + escape(entry.target) + '"/>'
    ).join("") + "</Relationships>";
  }
  function normalizeItem(item) {
    let text2 = clean(item?.text ?? item?.str ?? ""), size = clamp(number2(item?.fontSize, number2(item?.height, 11)), 1, 400);
    return {
      ...item,
      text: text2,
      x: number2(item?.x),
      y: number2(item?.y),
      width: Math.max(
        0,
        number2(
          item?.width,
          Array.from(text2).reduce((sum, char) => sum + (char.codePointAt(0) > 255 ? 1 : 0.55), 0) * size
        )
      ),
      height: Math.max(1, number2(item?.height, size)),
      fontSize: size,
      fontFamily: font(item?.fontFamily),
      bold: !!item?.bold,
      italic: !!item?.italic,
      color: color(item?.color),
      rotation: number2(item?.rotation)
    };
  }
  function pageItems(page) {
    let supplied = page.items?.length ? page.items : (page.lines?.length ? page.lines : page.paragraphs || []).flatMap(
      (line) => line.items || line.runs || [typeof line == "string" ? { text: line } : line]
    );
    return supplied.length > 5e4 && fail("PDF_OFFICE_PAGE_TOO_COMPLEX", "Too many text items on one page."), supplied.map(normalizeItem).filter((item) => item.text.trim());
  }
  function inferPage(page) {
    let items = pageItems(page).map(
      (item) => item.visualBounds && Math.abs(item.rotation % 180) > 0.01 ? { ...item, ...item.visualBounds } : item
    ).sort((a, b) => a.y + a.height - (b.y + b.height) || a.x - b.x), rows = [];
    for (let item of items) {
      let row = rows.at(-1);
      row && Math.abs(row.baseline - (item.y + item.height)) > Math.max(2, Math.min(row.height, item.height) * 0.35) && (row = null), row || (row = { y: item.y, height: item.height, baseline: item.y + item.height, items: [] }, rows.push(row)), row.items.push(item), row.y = Math.min(row.y, item.y), row.height = Math.max(row.height, item.height);
    }
    rows.sort((a, b) => a.y - b.y);
    for (let row of rows) {
      row.items.sort((a, b) => a.x - b.x), row.cells = [];
      for (let item of row.items) {
        let previous = row.cells.at(-1), gap = previous ? item.x - (previous.x + previous.width) : 1 / 0;
        if (previous && gap <= Math.max(5, item.fontSize * 0.7) && gap >= -Math.max(2, item.fontSize * 0.3)) {
          let separator = gap > Math.max(1, item.fontSize * 0.12) && !/[\s]$/.test(previous.text) && !/^\s/.test(item.text) ? " " : "";
          previous.text += separator + item.text, previous.width = Math.max(previous.width, item.x + item.width - previous.x), previous.items.push(item);
        } else row.cells.push({ ...item, items: [item] });
      }
      row.text = row.cells.map((cell) => cell.text).join("	"), row.x = row.items[0]?.x || 0, row.width = row.items.length ? Math.max(...row.items.map((item) => item.x + item.width)) - row.x : 0;
    }
    let all = rows.flatMap(
      (row, rowIndex) => row.cells.map((cell, index) => ({ ...cell, row: rowIndex, firstInRow: index === 0 }))
    ), clusters = [];
    for (let cell of [...all].sort((a, b) => a.x - b.x)) {
      let cluster = clusters.at(-1);
      (!cluster || cell.x - cluster.x > 6) && (cluster = { id: clusters.length, parent: clusters.length, x: cell.x, rows: /* @__PURE__ */ new Set() }, clusters.push(cluster)), cell.cluster = cluster.id, cluster.rows.add(cell.row);
    }
    let root = (id) => {
      let current = id;
      for (; clusters[current].parent !== current; ) current = clusters[current].parent;
      for (; clusters[id].parent !== id; ) {
        let next = clusters[id].parent;
        clusters[id].parent = current, id = next;
      }
      return current;
    };
    function unite(a, b) {
      if (a = root(a), b = root(b), a === b) return !0;
      let first2 = clusters[a], second = clusters[b];
      first2.rows.size < second.rows.size && ([first2, second] = [second, first2]);
      for (let row of second.rows) if (first2.rows.has(row)) return !1;
      second.parent = first2.id, first2.x = Math.min(first2.x, second.x);
      for (let row of second.rows) first2.rows.add(row);
      return !0;
    }
    let firstColumns = /* @__PURE__ */ new Map(), anchor;
    for (let cell of all)
      if (cell.firstInRow && rows[cell.row].cells.length >= 2) {
        let entry = firstColumns.get(cell.cluster) || { id: cell.cluster, x: cell.x, count: 0, maxCells: 0 };
        entry.count++, entry.maxCells = Math.max(entry.maxCells, rows[cell.row].cells.length), firstColumns.set(cell.cluster, entry);
      }
    for (let entry of firstColumns.values())
      (!anchor || entry.count > anchor.count || entry.count === anchor.count && entry.maxCells > anchor.maxCells) && (anchor = entry);
    if (anchor)
      for (let cell of all)
        cell.firstInRow && cell.x < anchor.x && anchor.x - cell.x <= Math.max(8, Math.min(14, cell.fontSize)) && unite(anchor.id, cell.cluster);
    let numeric = all.filter((cell) => /^\s*[-+]?[$€£¥]?\s*\(?\d[\d,.]*\)?%?\s*$/.test(cell.text)).sort((a, b) => a.x + a.width - (b.x + b.width)), rightGroups = [];
    for (let cell of numeric) {
      let right = cell.x + cell.width, group2 = rightGroups.at(-1);
      (!group2 || right - group2.right > 6) && (group2 = { right, cells: [] }, rightGroups.push(group2)), group2.cells.push(cell);
    }
    let usable = [];
    for (let group2 of rightGroups) {
      if (group2.cells.length < 2 || Math.max(...group2.cells.map((cell) => cell.x)) - Math.min(...group2.cells.map((cell) => cell.x)) <= 6 || new Set(group2.cells.map((cell) => cell.row)).size !== group2.cells.length)
        continue;
      let id = group2.cells[0].cluster, valid = !0;
      for (let cell of group2.cells.slice(1))
        if (!unite(id, cell.cluster)) {
          valid = !1;
          break;
        }
      if (valid) {
        group2.root = root(id), group2.left = Math.min(...group2.cells.map((cell) => cell.x)), usable.push(group2);
        for (let cell of group2.cells) cell.align = "right";
      }
    }
    for (let cell of all) {
      let low = 0, high = usable.length, right = cell.x + cell.width;
      for (; low < high; ) {
        let middle = low + high >> 1;
        usable[middle].right < right ? low = middle + 1 : high = middle;
      }
      for (let index = Math.max(0, low - 1); index <= Math.min(usable.length - 1, low + 1); index++) {
        let group2 = usable[index];
        if (right <= group2.right + 6 && cell.x >= group2.left - Math.max(6, Math.min(80, Math.max(cell.fontSize * 3, group2.right - group2.left))) && cell.x <= group2.right && unite(group2.root, cell.cluster))
          break;
      }
    }
    let roots = [...new Set(clusters.map((cluster) => root(cluster.id)))].sort(
      (a, b) => clusters[a].x - clusters[b].x
    ), columns = roots.map((id) => clusters[id].x), indices = new Map(roots.map((id, index) => [id, index])), cellMap = /* @__PURE__ */ new Map();
    for (let cell of all) {
      let column = indices.get(root(cell.cluster)), key = cell.row + ":" + column, existing = cellMap.get(key);
      existing ? (existing.text !== cell.text && (existing.text += `
` + cell.text), existing.width = Math.max(existing.width, cell.x + cell.width - existing.x)) : cellMap.set(key, { ...cell, column });
    }
    let cells = [...cellMap.values()].sort((a, b) => a.row - b.row || a.column - b.column), rightEdges = columns.map((x) => x);
    for (let cell of cells) rightEdges[cell.column] = Math.max(rightEdges[cell.column], cell.x + cell.width);
    let columnWidths = columns.map((x, index) => Math.max(20, (columns[index + 1] ?? rightEdges[index]) - x));
    return {
      items,
      lines: rows,
      paragraphs: rows.map((row) => ({ ...row, runs: row.items })),
      rows,
      columns,
      columnWidths,
      cells
    };
  }
  function normalizePages(pages) {
    return (!Array.isArray(pages) || !pages.length) && fail("PDF_OFFICE_NO_PAGES", "No selected pages to export."), pages.map((page, index) => {
      let width = number2(page.width), height = number2(page.height);
      return (width <= 0 || height <= 0 || width > 72e3 || height > 72e3) && fail("PDF_OFFICE_PAGE_SIZE", "Invalid source page size."), {
        ...page,
        number: page.number ?? index + 1,
        width,
        height,
        items: pageItems(page),
        images: [
          ...page.images || [],
          ...page.fallbackImage ? [{ ...page.fallbackImage, x: 0, y: 0, width, height, isBackground: !0 }] : []
        ]
      };
    });
  }
  function picture(state3, image2) {
    let bytes2 = byteArray(image2.bytes ?? image2.data), extension, mime;
    bytes2[0] === 137 && bytes2[1] === 80 && bytes2[2] === 78 && bytes2[3] === 71 ? (extension = "png", mime = "image/png") : bytes2[0] === 255 && bytes2[1] === 216 ? (extension = "jpeg", mime = "image/jpeg") : fail("PDF_OFFICE_IMAGE_FORMAT", "Only PNG and JPEG images can be embedded.");
    let id = state3.media.length + 1, name = "image" + id + "." + extension, record = {
      ...image2,
      bytes: bytes2,
      id,
      name,
      extension,
      mime,
      x: Math.max(0, number2(image2.x)),
      y: Math.max(0, number2(image2.y)),
      width: Math.max(0.1, number2(image2.width, 100)),
      height: Math.max(0.1, number2(image2.height, 100))
    };
    return state3.media.push(record), record;
  }
  function common2(zip, kind, state3, metadata, pages) {
    let root = kind === "docx" ? "word/document.xml" : kind === "xlsx" ? "xl/workbook.xml" : "ppt/presentation.xml";
    zip.file(
      "_rels/.rels",
      relationships([
        { id: "rId1", type: NS.r + "/officeDocument", target: root },
        {
          id: "rId2",
          type: "http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties",
          target: "docProps/core.xml"
        },
        { id: "rId3", type: NS.r + "/extended-properties", target: "docProps/app.xml" }
      ])
    );
    let timestamp2 = (/* @__PURE__ */ new Date()).toISOString(), title = escape(metadata.title || "PDF export"), author = escape(metadata.author || "PDF Toolbox");
    zip.file(
      "docProps/core.xml",
      XML + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' + title + "</dc:title><dc:creator>" + author + "</dc:creator><cp:lastModifiedBy>" + author + '</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">' + timestamp2 + '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' + timestamp2 + "</dcterms:modified></cp:coreProperties>"
    ), zip.file(
      "docProps/app.xml",
      XML + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>PDF Toolbox</Application><AppVersion>1.0</AppVersion>' + (kind === "pptx" ? "<Slides>" + pages.length + "</Slides>" : kind === "docx" ? "<Pages>" + pages.length + "</Pages>" : "") + "</Properties>"
    ), state3.overrides.push(
      { part: "/docProps/core.xml", type: "application/vnd.openxmlformats-package.core-properties+xml" },
      { part: "/docProps/app.xml", type: "application/vnd.openxmlformats-officedocument.extended-properties+xml" }
    );
  }
  function contentTypes(state3) {
    let defaults = [
      ["rels", "application/vnd.openxmlformats-package.relationships+xml"],
      ["xml", "application/xml"],
      ...Array.from(new Map(state3.media.map((image2) => [image2.extension, image2.mime])).entries())
    ];
    return XML + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' + defaults.map(([extension, type]) => '<Default Extension="' + extension + '" ContentType="' + type + '"/>').join("") + state3.overrides.map((entry) => '<Override PartName="' + entry.part + '" ContentType="' + entry.type + '"/>').join("") + "</Types>";
  }
  function progress(context, current, total) {
    check(context.signal), context.onProgress?.({ current, total, phase: "writing" }), check(context.signal);
  }
  async function tick(context) {
    await new Promise((resolve) => setTimeout(resolve, 0)), check(context.signal);
  }
  function wordRun(item, text2) {
    let size = integer(item.fontSize * 2), properties = '<w:rPr><w:rFonts w:ascii="' + escape(item.fontFamily) + '" w:hAnsi="' + escape(item.fontFamily) + '" w:eastAsia="Noto Sans TC"/>' + (item.bold ? "<w:b/>" : "") + (item.italic ? "<w:i/>" : "") + '<w:color w:val="' + color(item.color) + '"/><w:sz w:val="' + size + '"/><w:szCs w:val="' + size + '"/></w:rPr>';
    return String(text2 ?? item.text).split(/(\n|\t)/).map(
      (part) => "<w:r>" + properties + (part === `
` ? "<w:br/>" : part === "	" ? "<w:tab/>" : '<w:t xml:space="preserve">' + escape(part) + "</w:t>") + "</w:r>"
    ).join("");
  }
  function section(page, last) {
    return "<w:sectPr>" + (last ? "" : '<w:type w:val="nextPage"/>') + '<w:pgSz w:w="' + integer(page.width * 20) + '" w:h="' + integer(page.height * 20) + '"' + (page.width > page.height ? ' w:orient="landscape"' : "") + '/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>';
  }
  function wordPicture(image2, relation) {
    let cx = integer(image2.width * EMU), cy = integer(image2.height * EMU);
    return '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="' + image2.id + '" name="Image ' + image2.id + '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="' + image2.name + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + relation + '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  }
  async function docx(zip, pages, state3, context) {
    pages.some((page) => page.width > 1584 || page.height > 1584) && fail("PDF_OFFICE_PAGE_SIZE", "Word pages cannot exceed 31,680 twips (1,584 pt) on either side.");
    let rels = [
      { id: "rIdStyles", type: NS.r + "/styles", target: "styles.xml" },
      { id: "rIdSettings", type: NS.r + "/settings", target: "settings.xml" }
    ], body = [];
    for (let index = 0; index < pages.length; index++) {
      let page = pages[index], inferred = inferPage(page), blocks = (page.paragraphs?.length ? page.paragraphs : page.lines?.length ? page.lines : inferred.paragraphs).map((paragraph) => {
        let value = typeof paragraph == "string" ? { text: paragraph } : paragraph, runs = (value.runs || value.items || [value]).map(normalizeItem);
        return { ...value, y: number2(value.y), x: number2(value.x), height: number2(value.height, 12), runs };
      });
      for (let input of page.images) {
        let image2 = picture(state3, input), relation = "rIdImage" + image2.id;
        rels.push({ id: relation, type: NS.r + "/image", target: "media/" + image2.name }), blocks.push({ ...image2, drawing: wordPicture(image2, relation) });
      }
      blocks.sort((a, b) => a.y - b.y || a.x - b.x), blocks.length || blocks.push({ x: 0, y: 0, height: 1, runs: [] });
      let bottom = 0;
      blocks.forEach((block, blockIndex) => {
        let before = Math.max(0, block.y - bottom), indent = Math.max(0, block.x), runs = block.runs || [], tabs = runs.slice(1).filter((item, i) => item.x > runs[i].x + runs[i].width + Math.max(5, item.fontSize * 0.7)).map((item) => '<w:tab w:val="left" w:pos="' + integer(item.x * 20) + '"/>').join(""), text2 = "";
        for (let run2 = 0; run2 < runs.length; run2++) {
          let item = runs[run2], previous = runs[run2 - 1];
          if (previous) {
            let gap = item.x - (previous.x + previous.width);
            gap > Math.max(5, item.fontSize * 0.7) ? text2 += wordRun(item, "	") : gap > Math.max(1, item.fontSize * 0.12) && !/[\s]$/.test(previous.text) && !/^\s/.test(item.text) && (text2 += wordRun(item, " "));
          }
          text2 += wordRun(item);
        }
        let end = blockIndex === blocks.length - 1 && index < pages.length - 1 ? section(page, !1) : "";
        body.push(
          "<w:p><w:pPr>" + (tabs ? "<w:tabs>" + tabs + "</w:tabs>" : "") + '<w:spacing w:before="' + integer(before * 20) + '" w:after="0"/><w:ind w:left="' + integer(indent * 20) + '"/>' + end + "</w:pPr>" + (block.drawing || text2) + "</w:p>"
        ), bottom = Math.max(bottom, block.y + block.height);
      }), progress(context, index + 1, pages.length + 1), await tick(context);
    }
    zip.file(
      "word/document.xml",
      XML + '<w:document xmlns:w="' + NS.w + '" xmlns:r="' + NS.r + '" xmlns:a="' + NS.a + '" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>' + body.join("") + section(pages.at(-1), !0) + "</w:body></w:document>"
    ), zip.file("word/_rels/document.xml.rels", relationships(rels)), zip.file(
      "word/styles.xml",
      XML + '<w:styles xmlns:w="' + NS.w + '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Noto Sans TC"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>'
    ), zip.file(
      "word/settings.xml",
      XML + '<w:settings xmlns:w="' + NS.w + '"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/></w:settings>'
    ), state3.overrides.push(
      {
        part: "/word/document.xml",
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"
      },
      {
        part: "/word/styles.xml",
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"
      },
      {
        part: "/word/settings.xml",
        type: "application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"
      }
    ), state3.warningKeys.add("reverse.warnings.docxReflow");
  }
  function columnName(index) {
    let value = index + 1, text2 = "";
    for (; value > 0; )
      value--, text2 = String.fromCharCode(65 + value % 26) + text2, value = Math.floor(value / 26);
    return text2;
  }
  function spreadsheetValue(value) {
    if (typeof value == "boolean") return { type: "b", value: value ? 1 : 0 };
    if (typeof value == "number" && Number.isFinite(value))
      return Number.isInteger(value) && !Number.isSafeInteger(value) ? { type: "inlineStr", value: String(value) } : { type: "n", value };
    let text2 = clean(value), trimmed = text2.trim();
    if (/^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) && trimmed.replace(/[-.]/g, "").length <= 15 && !/^-?0\d/.test(trimmed)) {
      let n2 = Number(trimmed);
      if (Number.isFinite(n2) && (!Number.isInteger(n2) || Number.isSafeInteger(n2))) {
        let digits = trimmed.split(".")[1]?.length;
        return { type: "n", value: n2, ...digits ? { formatCode: "0." + "0".repeat(digits) } : {} };
      }
    }
    return { type: "inlineStr", value: text2 };
  }
  function spreadsheetCells(page) {
    if (!page.tables?.length) return inferPage(page);
    let cells = [], rows = [], columns = [], offset = 0;
    for (let table of page.tables) {
      for (let [rowIndex, row] of (table.rows || []).entries()) {
        let values = Array.isArray(row) ? row : row.cells || [];
        rows.push({ y: number2(row.y, offset + rowIndex), height: number2(row.height, 16) }), values.forEach((value, column) => {
          let cell = value && typeof value == "object" ? value : { value };
          cells.push({
            ...normalizeItem(cell),
            ...cell,
            row: offset + rowIndex,
            column,
            value: Object.hasOwn(cell, "value") ? cell.value : cell.text ?? "",
            x: number2(cell.x, column * 80)
          }), columns[column] == null && (columns[column] = number2(cell.x, column * 80));
        });
      }
      offset += table.rows?.length || 0;
    }
    return {
      rows,
      columns,
      columnWidths: columns.map(
        (x, index) => columns[index + 1] == null ? 80 : Math.max(20, columns[index + 1] - x)
      ),
      cells
    };
  }
  function sheetPicture(image2, relation) {
    let cx = integer(image2.width * EMU), cy = integer(image2.height * EMU);
    return "<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>" + integer(image2.x * EMU) + "</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>" + integer(image2.y * EMU) + '</xdr:rowOff></xdr:from><xdr:ext cx="' + cx + '" cy="' + cy + '"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' + image2.id + '" name="' + image2.name + '"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="' + relation + '"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>';
  }
  async function xlsx(zip, pages, state3, context) {
    let workbookRels = [], sheets = [], styleRecords = [
      { fontFamily: "Arial", fontSize: 11, bold: !1, italic: !1, color: "000000", numberFormat: "General" }
    ], styleMap = /* @__PURE__ */ new Map();
    function styleFor(cell, value) {
      let style = {
        fontFamily: font(cell.fontFamily),
        fontSize: clamp(number2(cell.fontSize, 11), 1, 400),
        bold: !!cell.bold,
        italic: !!cell.italic,
        color: color(cell.color),
        horizontal: cell.align || (value.type === "n" ? "right" : "left"),
        numberFormat: value.type === "n" && (cell.numberFormat || value.formatCode) || "General"
      }, key = JSON.stringify(style);
      return styleMap.has(key) || (styleMap.set(key, styleRecords.length), styleRecords.push(style)), styleMap.get(key);
    }
    let usedNames = /* @__PURE__ */ new Set();
    for (let index = 0; index < pages.length; index++) {
      let page = pages[index], grid = spreadsheetCells(page), sheetId = index + 1;
      page.tables?.length || state3.warningKeys.add("reverse.warnings.xlsxGridInferred"), (grid.rows.length > 1048576 || grid.columns.length > 16384) && fail("PDF_OFFICE_SHEET_LIMIT", "Spreadsheet dimensions exceed Excel limits.");
      let name = clean(page.sheetName || "Page " + page.number).replace(/[\[\]:*?/\\\r\n\t]/g, " ").replace(/^'+|'+$/g, "").slice(0, 31) || "Sheet", base2 = name, suffix = 2;
      for (; usedNames.has(name.toLowerCase()); ) name = base2.slice(0, 27) + " (" + suffix++ + ")";
      usedNames.add(name.toLowerCase()), sheets.push('<sheet name="' + escape(name) + '" sheetId="' + sheetId + '" r:id="rIdSheet' + sheetId + '"/>'), workbookRels.push({
        id: "rIdSheet" + sheetId,
        type: NS.r + "/worksheet",
        target: "worksheets/sheet" + sheetId + ".xml"
      });
      let rows = Array.from({ length: grid.rows.length }, () => []), heights = grid.rows.map((row) => number2(row.height, 16) * 1.2);
      for (let cell of grid.cells) {
        let reference = columnName(cell.column) + (cell.row + 1), value = spreadsheetValue(Object.hasOwn(cell, "value") ? cell.value : cell.text);
        value.type === "inlineStr" && value.value.length > 32767 && fail("PDF_OFFICE_SHEET_LIMIT", "Excel cells cannot contain more than 32,767 characters.");
        let style = styleFor(cell, value);
        rows[cell.row].push(
          '<c r="' + reference + '" s="' + style + '" t="' + value.type + '">' + (value.type === "inlineStr" ? '<is><t xml:space="preserve">' + spreadsheetText(value.value) + "</t></is>" : "<v>" + value.value + "</v>") + "</c>"
        );
        let width = grid.columnWidths?.[cell.column] || 80;
        heights[cell.row] = Math.max(
          heights[cell.row],
          clamp(number2(cell.fontSize, 11) * 1.3, 5, 409) * Math.max(String(value.value).split(`
`).length, Math.ceil(number2(cell.width) / width))
        );
      }
      let data = rows.map(
        (cells, row) => '<row r="' + (row + 1) + '" ht="' + clamp(heights[row], 5, 409) + '" customHeight="1">' + cells.join("") + "</row>"
      ).join(""), cols = grid.columns.map((x, column) => {
        let span = grid.columnWidths?.[column] || (grid.columns[column + 1] ?? page.width) - x;
        return '<col min="' + (column + 1) + '" max="' + (column + 1) + '" width="' + clamp(span / 5.25, 4, 255).toFixed(3) + '" customWidth="1"/>';
      }).join(""), drawing = "";
      if (page.images.length) {
        let pictures = [], imageRels = [];
        for (let input of page.images) {
          let image2 = picture(state3, input), relation = "rIdImage" + image2.id;
          imageRels.push({ id: relation, type: NS.r + "/image", target: "../media/" + image2.name }), pictures.push(sheetPicture(image2, relation));
        }
        zip.file(
          "xl/drawings/drawing" + sheetId + ".xml",
          XML + '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '">' + pictures.join("") + "</xdr:wsDr>"
        ), zip.file("xl/drawings/_rels/drawing" + sheetId + ".xml.rels", relationships(imageRels)), zip.file(
          "xl/worksheets/_rels/sheet" + sheetId + ".xml.rels",
          relationships([
            { id: "rIdDrawing", type: NS.r + "/drawing", target: "../drawings/drawing" + sheetId + ".xml" }
          ])
        ), state3.overrides.push({
          part: "/xl/drawings/drawing" + sheetId + ".xml",
          type: "application/vnd.openxmlformats-officedocument.drawing+xml"
        }), drawing = '<drawing r:id="rIdDrawing"/>';
      }
      let dimension = grid.cells.length ? "A1:" + columnName(Math.max(0, grid.columns.length - 1)) + Math.max(1, grid.rows.length) : "A1";
      zip.file(
        "xl/worksheets/sheet" + sheetId + ".xml",
        XML + '<worksheet xmlns="' + NS.s + '" xmlns:r="' + NS.r + '"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="' + dimension + '"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/>' + (cols ? "<cols>" + cols + "</cols>" : "") + "<sheetData>" + data + '</sheetData><pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0" footer="0"/><pageSetup paperSize="0" paperWidth="' + page.width + 'pt" paperHeight="' + page.height + 'pt" orientation="' + (page.width > page.height ? "landscape" : "portrait") + '" fitToWidth="1" fitToHeight="1"/>' + drawing + "</worksheet>"
      ), state3.overrides.push({
        part: "/xl/worksheets/sheet" + sheetId + ".xml",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"
      }), progress(context, index + 1, pages.length + 1), await tick(context);
    }
    workbookRels.push({ id: "rIdStyles", type: NS.r + "/styles", target: "styles.xml" }), zip.file(
      "xl/workbook.xml",
      XML + '<workbook xmlns="' + NS.s + '" xmlns:r="' + NS.r + '"><bookViews><workbookView/></bookViews><sheets>' + sheets.join("") + '</sheets><calcPr calcId="0"/></workbook>'
    ), zip.file("xl/_rels/workbook.xml.rels", relationships(workbookRels));
    let fonts = styleRecords.map(
      (style) => '<font><sz val="' + style.fontSize + '"/><color rgb="FF' + style.color + '"/><name val="' + escape(style.fontFamily) + '"/>' + (style.bold ? "<b/>" : "") + (style.italic ? "<i/>" : "") + "</font>"
    ).join(""), formats3 = /* @__PURE__ */ new Map();
    for (let style of styleRecords)
      style.numberFormat !== "General" && !formats3.has(style.numberFormat) && formats3.set(style.numberFormat, 164 + formats3.size);
    let numFormats = formats3.size ? '<numFmts count="' + formats3.size + '">' + [...formats3].map(([code, id]) => '<numFmt numFmtId="' + id + '" formatCode="' + escape(code) + '"/>').join("") + "</numFmts>" : "", xfs = styleRecords.map(
      (style, index) => '<xf numFmtId="' + (formats3.get(style.numberFormat) || 0) + '" fontId="' + index + '" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"' + (style.numberFormat !== "General" ? ' applyNumberFormat="1"' : "") + '><alignment horizontal="' + (style.horizontal || "left") + '" vertical="top" wrapText="1"/></xf>'
    ).join("");
    zip.file(
      "xl/styles.xml",
      XML + '<styleSheet xmlns="' + NS.s + '">' + numFormats + '<fonts count="' + styleRecords.length + '">' + fonts + '</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' + styleRecords.length + '">' + xfs + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>'
    ), state3.overrides.push(
      {
        part: "/xl/workbook.xml",
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"
      },
      { part: "/xl/styles.xml", type: "application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml" }
    );
  }
  function transform(item, fit) {
    return {
      x: integer(fit.x + item.x * fit.scale * EMU),
      y: integer(fit.y + item.y * fit.scale * EMU),
      cx: Math.max(1, integer(item.width * fit.scale * EMU)),
      cy: Math.max(1, integer(item.height * fit.scale * EMU))
    };
  }
  function pptxPicture(image2, relation, id, fit) {
    let box2 = transform(image2, fit);
    return '<p:pic><p:nvPicPr><p:cNvPr id="' + id + '" name="' + image2.name + '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' + relation + '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' + box2.x + '" y="' + box2.y + '"/><a:ext cx="' + box2.cx + '" cy="' + box2.cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>';
  }
  function pptxText(item, id, fit) {
    let box2 = transform(
      {
        ...item,
        width: Math.max(item.width, item.fontSize * 0.5) + item.fontSize * 0.2,
        height: Math.max(item.height, item.fontSize * 1.3)
      },
      fit
    ), size = integer(clamp(item.fontSize * fit.scale, 1, 400) * 100), properties = ' lang="zh-TW" sz="' + size + '"' + (item.bold ? ' b="1"' : "") + (item.italic ? ' i="1"' : ""), style = '<a:solidFill><a:srgbClr val="' + item.color + '"/></a:solidFill><a:latin typeface="' + escape(item.fontFamily) + '"/><a:ea typeface="Noto Sans TC"/><a:cs typeface="' + escape(item.fontFamily) + '"/>', paragraphs = item.text.split(`
`).map(
      (line) => '<a:p><a:pPr marL="0" indent="0"/><a:r><a:rPr' + properties + ">" + style + '</a:rPr><a:t xml:space="preserve">' + escape(line) + "</a:t></a:r><a:endParaRPr" + properties + "/></a:p>"
    ).join("");
    return '<p:sp><p:nvSpPr><p:cNvPr id="' + id + '" name="Text ' + id + '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm' + (item.rotation ? ' rot="' + integer(item.rotation * 6e4) + '"' : "") + '><a:off x="' + box2.x + '" y="' + box2.y + '"/><a:ext cx="' + box2.cx + '" cy="' + box2.cy + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:spAutoFit/></a:bodyPr><a:lstStyle/>' + paragraphs + "</p:txBody></p:sp>";
  }
  function theme() {
    let fills = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3), lines = [9525, 25400, 38100].map(
      (width) => '<a:ln w="' + width + '"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>'
    ).join(""), fontSet = '<a:latin typeface="Arial"/><a:ea typeface="Noto Sans TC"/><a:cs typeface="Arial"/>';
    return XML + '<a:theme xmlns:a="' + NS.a + '" name="PDF export"><a:themeElements><a:clrScheme name="PDF"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2>' + ["4F81BD", "C0504D", "9BBB59", "8064A2", "4BACC6", "F79646"].map(
      (value, index) => "<a:accent" + (index + 1) + '><a:srgbClr val="' + value + '"/></a:accent' + (index + 1) + ">"
    ).join("") + '<a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="PDF"><a:majorFont>' + fontSet + "</a:majorFont><a:minorFont>" + fontSet + '</a:minorFont></a:fontScheme><a:fmtScheme name="PDF"><a:fillStyleLst>' + fills + "</a:fillStyleLst><a:lnStyleLst>" + lines + "</a:lnStyleLst><a:effectStyleLst>" + "<a:effectStyle><a:effectLst/></a:effectStyle>".repeat(3) + "</a:effectStyleLst><a:bgFillStyleLst>" + fills + "</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>";
  }
  async function pptx(zip, pages, state3, context) {
    let width = clamp(integer(pages[0].width * EMU), 914400, 51206400), height = clamp(integer(pages[0].height * EMU), 914400, 51206400), slides = [], relations = [{ id: "rIdMaster", type: NS.r + "/slideMaster", target: "slideMasters/slideMaster1.xml" }];
    for (let index = 0; index < pages.length; index++) {
      let page = pages[index], scale = Math.min(width / (page.width * EMU), height / (page.height * EMU)), fit = { scale, x: (width - page.width * scale * EMU) / 2, y: (height - page.height * scale * EMU) / 2 }, objects = [], rels = [{ id: "rIdLayout", type: NS.r + "/slideLayout", target: "../slideLayouts/slideLayout1.xml" }], objectId = 2;
      (Math.abs(page.width - pages[0].width) > 0.01 || Math.abs(page.height - pages[0].height) > 0.01 || Math.abs(scale - 1) > 1e-3) && state3.warningKeys.add("reverse.warnings.pptxPageSizeScaled");
      for (let input of [...page.images].sort(
        (a, b) => +!!b.isBackground - +!!a.isBackground
      )) {
        let image2 = picture(state3, input), relation = "rIdImage" + image2.id;
        rels.push({ id: relation, type: NS.r + "/image", target: "../media/" + image2.name }), objects.push(pptxPicture(image2, relation, objectId++, fit));
      }
      for (let item of page.items) objects.push(pptxText(item, objectId++, fit));
      let id = index + 1;
      slides.push('<p:sldId id="' + (255 + id) + '" r:id="rIdSlide' + id + '"/>'), relations.push({ id: "rIdSlide" + id, type: NS.r + "/slide", target: "slides/slide" + id + ".xml" }), zip.file(
        "ppt/slides/slide" + id + ".xml",
        XML + '<p:sld xmlns:p="' + NS.p + '" xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '"><p:cSld name="Page ' + escape(page.number) + '"><p:spTree>' + group + objects.join("") + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"
      ), zip.file("ppt/slides/_rels/slide" + id + ".xml.rels", relationships(rels)), state3.overrides.push({
        part: "/ppt/slides/slide" + id + ".xml",
        type: "application/vnd.openxmlformats-officedocument.presentationml.slide+xml"
      }), progress(context, index + 1, pages.length + 1), await tick(context);
    }
    zip.file(
      "ppt/presentation.xml",
      XML + '<p:presentation xmlns:p="' + NS.p + '" xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst><p:sldIdLst>' + slides.join("") + '</p:sldIdLst><p:sldSz cx="' + width + '" cy="' + height + '" type="custom"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>'
    ), zip.file("ppt/_rels/presentation.xml.rels", relationships(relations)), zip.file(
      "ppt/slideMasters/slideMaster1.xml",
      XML + '<p:sldMaster xmlns:p="' + NS.p + '" xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '"><p:cSld><p:spTree>' + group + '</p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rIdLayout"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>'
    ), zip.file(
      "ppt/slideMasters/_rels/slideMaster1.xml.rels",
      relationships([
        { id: "rIdLayout", type: NS.r + "/slideLayout", target: "../slideLayouts/slideLayout1.xml" },
        { id: "rIdTheme", type: NS.r + "/theme", target: "../theme/theme1.xml" }
      ])
    ), zip.file(
      "ppt/slideLayouts/slideLayout1.xml",
      XML + '<p:sldLayout xmlns:p="' + NS.p + '" xmlns:a="' + NS.a + '" xmlns:r="' + NS.r + '" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>' + group + "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>"
    ), zip.file(
      "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
      relationships([{ id: "rIdMaster", type: NS.r + "/slideMaster", target: "../slideMasters/slideMaster1.xml" }])
    ), zip.file("ppt/theme/theme1.xml", theme()), state3.overrides.push(
      {
        part: "/ppt/presentation.xml",
        type: "application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"
      },
      {
        part: "/ppt/slideMasters/slideMaster1.xml",
        type: "application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"
      },
      {
        part: "/ppt/slideLayouts/slideLayout1.xml",
        type: "application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"
      },
      { part: "/ppt/theme/theme1.xml", type: "application/vnd.openxmlformats-officedocument.theme+xml" }
    );
  }
  function generate(zip, context) {
    return new Promise((resolve, reject) => {
      let chunks = [], size = 0, settled = !1, stream = zip.generateInternalStream({
        type: "uint8array",
        compression: "DEFLATE",
        compressionOptions: { level: 6 }
      }), cleanup = () => context.signal?.removeEventListener("abort", abort), abort = () => {
        settled || (settled = !0, stream.pause(), cleanup(), reject(new DOMException("Export cancelled.", "AbortError")));
      };
      if (context.signal?.addEventListener("abort", abort, { once: !0 }), context.signal?.aborted) {
        abort();
        return;
      }
      stream.on("data", (chunk) => {
        settled || (chunks.push(chunk), size += chunk.length);
      }).on("error", (error) => {
        settled || (settled = !0, cleanup(), reject(error));
      }).on("end", () => {
        if (settled) return;
        settled = !0, cleanup();
        let output = new Uint8Array(size), offset = 0;
        for (let chunk of chunks)
          output.set(chunk, offset), offset += chunk.length;
        resolve(output);
      }).resume();
    });
  }
  async function write(format, model = {}, config = {}) {
    if (format && typeof format == "object") {
      let request = format;
      format = request.format, model = request, config = request;
    }
    MIME[format] || fail("PDF_OFFICE_FORMAT", "Unsupported editable Office format."), globalThis.JSZip || fail("PDF_OFFICE_ZIP_UNAVAILABLE", "The offline ZIP library has not loaded.");
    let context = { options: config.options || {}, signal: config.signal, onProgress: config.onProgress };
    check(context.signal);
    let pages = normalizePages(model.pages), zip = new globalThis.JSZip(), state3 = { media: [], overrides: [], warningKeys: new Set(model.warningKeys || []) };
    common2(zip, format, state3, { ...model.metadata || {}, ...model.title ? { title: model.title } : {} }, pages), pages.some((page) => !page.items.length && page.images.length) && state3.warningKeys.add("reverse.warnings.imagePages"), await { docx, xlsx, pptx }[format](zip, pages, state3, context);
    let directory = format === "docx" ? "word" : format === "xlsx" ? "xl" : "ppt";
    for (let image2 of state3.media) zip.file(directory + "/media/" + image2.name, image2.bytes);
    zip.file("[Content_Types].xml", contentTypes(state3)), check(context.signal);
    let bytes2 = await generate(zip, context);
    return check(context.signal), progress(context, pages.length + 1, pages.length + 1), {
      bytes: bytes2,
      mime: MIME[format],
      extension: format,
      warnings: [...model.warnings || []],
      warningKeys: [...state3.warningKeys]
    };
  }
  var NS, EMU, XML, MIME, REL, group, API, office_export_writers_default, init_office_export_writers = __esm({
    "js/office-export-writers.js"() {
      NS = {
        r: "http://schemas.openxmlformats.org/officeDocument/2006/relationships",
        a: "http://schemas.openxmlformats.org/drawingml/2006/main",
        p: "http://schemas.openxmlformats.org/presentationml/2006/main",
        w: "http://schemas.openxmlformats.org/wordprocessingml/2006/main",
        s: "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
      }, EMU = 12700, XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>', MIME = {
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation"
      }, REL = "http://schemas.openxmlformats.org/package/2006/relationships";
      group = '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
      API = Object.freeze({ write, inferPage, spreadsheetValue });
      typeof globalThis < "u" && (globalThis.PDFOfficeExportWriters = API, globalThis.PDFOfficeWriters = API);
      office_export_writers_default = API;
    }
  });

  // js/pdf-office-export.js
  var pdf_office_export_exports = {};
  __export(pdf_office_export_exports, {
    default: () => pdf_office_export_default,
    extractDocument: () => extractDocument,
    process: () => process
  });
  function fail2(code, params = {}) {
    let error = new Error(code);
    return error.code = code, error.params = params, error;
  }
  function ensure(value, code, params) {
    if (!value) throw fail2(code, params);
  }
  function check2(signal) {
    if (signal?.aborted) {
      let error = fail2("PDF_OFFICE_CANCELLED");
      throw error.name = "AbortError", error;
    }
  }
  function bytes(value) {
    return value instanceof Uint8Array ? value : value instanceof ArrayBuffer ? new Uint8Array(value) : ArrayBuffer.isView(value) ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength) : null;
  }
  function clean2(value) {
    return Array.from(String(value ?? "")).filter((character) => {
      let code = character.codePointAt(0);
      return code === 9 || code === 10 || code === 13 || code >= 32 && code <= 1114111 && !(code >= 55296 && code <= 57343) && (code & 65535) < 65534;
    }).join("");
  }
  function translation(locale) {
    let code = String(locale || "zh-TW"), dictionary = textMessages[code] || textMessages[code.startsWith("en") ? "en" : code.startsWith("ja") ? "ja" : "zh-TW"];
    return (key, values = {}) => dictionary[key].replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? ""));
  }
  function notify2(context, fraction, phase, values = {}, resource) {
    check2(context.signal), context.onProgress?.({
      current: Math.max(0, Math.min(1, fraction)),
      total: 1,
      phase,
      message: context.t(phase, values),
      formatMessage: (locale) => translation(locale)(phase, values),
      resource
    });
  }
  async function yieldControl(signal) {
    await new Promise((resolve) => setTimeout(resolve, 0)), check2(signal);
  }
  async function abortable(promise, signal) {
    if (!signal) return promise;
    check2(signal);
    let listener;
    try {
      return await Promise.race([
        promise,
        new Promise((_, reject) => {
          listener = () => {
            let error = fail2("PDF_OFFICE_CANCELLED");
            error.name = "AbortError", reject(error);
          }, signal.addEventListener("abort", listener, { once: !0 });
        })
      ]);
    } finally {
      listener && signal.removeEventListener("abort", listener);
    }
  }
  async function libraries() {
    return globalThis.Pdf4AgentFileEngines ? globalThis.Pdf4AgentFileEngines.pdfjs() : (pdfjsPromise || (pdfjsPromise = import(asset("vendor/pdfjs/pdf.mjs")).then((library) => (library.GlobalWorkerOptions.workerSrc = asset("vendor/pdfjs/pdf.worker.mjs"), library)).catch((error) => {
      throw pdfjsPromise = null, error;
    })), pdfjsPromise);
  }
  async function writers() {
    return writersPromise || (writersPromise = Promise.resolve().then(() => (init_office_export_writers(), office_export_writers_exports)).then((module) => module.default || module).catch((error) => {
      throw writersPromise = null, error;
    })), writersPromise;
  }
  async function ocrEngine() {
    return globalThis.PDFOCR?.process ? globalThis.PDFOCR : (ocrPromise || (ocrPromise = new Promise((resolve, reject) => {
      let script = document.createElement("script");
      script.src = new URL("./pdf-ocr.js", new URL("js/pdf-office-export.js", document.baseURI).href).href, script.onload = () => globalThis.PDFOCR?.process ? resolve(globalThis.PDFOCR) : reject(fail2("PDF_OFFICE_OCR_UNAVAILABLE")), script.onerror = () => {
        script.remove(), reject(fail2("PDF_OFFICE_OCR_UNAVAILABLE"));
      }, document.head.append(script);
    }).catch((error) => {
      throw ocrPromise = null, error;
    })), ocrPromise);
  }
  async function openPDF(data, context) {
    let library = await abortable(libraries(), context.signal);
    check2(context.signal);
    let task = library.getDocument({
      data: data.slice(),
      isEvalSupported: !1,
      cMapUrl: asset("vendor/pdfjs/cmaps/"),
      cMapPacked: !0,
      standardFontDataUrl: asset("vendor/pdfjs/standard_fonts/"),
      wasmUrl: asset("vendor/pdfjs/wasm/"),
      ...globalThis.Pdf4AgentFileEngines?.pdfOptions
    }), stop = () => task.destroy().catch(() => {
    });
    context.signal?.addEventListener("abort", stop, { once: !0 });
    try {
      return { pdf: await abortable(task.promise, context.signal), task, stop, library };
    } catch (error) {
      throw context.signal?.removeEventListener("abort", stop), await task.destroy().catch(() => {
      }), check2(context.signal), error.name === "PasswordException" || /password|encrypt/i.test(error.name || "") ? fail2("PDF_OFFICE_PASSWORD") : fail2("PDF_OFFICE_INVALID_INPUT");
    }
  }
  async function closePDF(opened, context) {
    opened && (context.signal?.removeEventListener("abort", opened.stop), await opened.pdf.destroy().catch(() => {
    }));
  }
  function matrix(left, right) {
    return [
      left[0] * right[0] + left[2] * right[1],
      left[1] * right[0] + left[3] * right[1],
      left[0] * right[2] + left[2] * right[3],
      left[1] * right[2] + left[3] * right[3],
      left[0] * right[4] + left[2] * right[5] + left[4],
      left[1] * right[4] + left[3] * right[5] + left[5]
    ];
  }
  function point(transform2, x, y) {
    return [transform2[0] * x + transform2[2] * y + transform2[4], transform2[1] * x + transform2[3] * y + transform2[5]];
  }
  async function textPage(pdf, index, sourceNumber, context) {
    check2(context.signal);
    let page = await pdf.getPage(index + 1), viewport = page.getViewport({ scale: 1 });
    ensure(
      viewport.width > 0 && viewport.height > 0 && viewport.width <= 14400 && viewport.height <= 14400,
      "PDF_OFFICE_LIMIT"
    );
    let content = await abortable(page.getTextContent({ includeMarkedContent: !1 }), context.signal), items = [];
    for (let item of content.items) {
      if (typeof item.str != "string" || !item.str.trim()) continue;
      let value = clean2(item.str);
      if (!value.trim() || (context.itemCount++, context.textCount += value.length, ensure(context.itemCount <= 2e5 && context.textCount <= 2e6, "PDF_OFFICE_LIMIT"), !Array.isArray(item.transform) || item.transform.length !== 6 || !item.transform.every(Number.isFinite)))
        continue;
      let transform2 = matrix(viewport.transform, item.transform), height = Math.max(1, Math.hypot(transform2[2], transform2[3]) || Math.abs(item.height) || 10), style = content.styles[item.fontName] || {}, ascent = Number.isFinite(style.ascent) ? Math.max(0.4, Math.min(1.4, style.ascent)) : 0.8, viewportScale = Math.hypot(viewport.transform[0], viewport.transform[1]), width = Math.max(0.1, Math.abs(Number(item.width) || 0) * viewportScale), rotation = Math.atan2(transform2[1], transform2[0]) * 180 / Math.PI, family = String(style.fontFamily || "Arial"), top = [transform2[4] + transform2[2] * ascent, transform2[5] + transform2[3] * ascent], advance = [Math.cos(rotation * Math.PI / 180) * width, Math.sin(rotation * Math.PI / 180) * width], down = [-transform2[2], -transform2[3]], corners = [
        top,
        [top[0] + advance[0], top[1] + advance[1]],
        [top[0] + down[0], top[1] + down[1]],
        [top[0] + advance[0] + down[0], top[1] + advance[1] + down[1]]
      ], xs = corners.map((value2) => value2[0]), ys = corners.map((value2) => value2[1]), left = Math.min(...xs), y = Math.min(...ys), boxWidth = Math.max(0.1, Math.max(...xs) - left), boxHeight = Math.max(1, Math.max(...ys) - y);
      if (![left, y, boxWidth, boxHeight].every(Number.isFinite)) continue;
      Math.abs(rotation) > 1 && context.warningKeys.add("reverse.warnings.rotatedText");
      let centerX = left + boxWidth / 2, centerY = y + boxHeight / 2;
      items.push({
        text: value,
        x: centerX - width / 2,
        y: centerY - height / 2,
        width,
        height,
        visualBounds: { x: left, y, width: boxWidth, height: boxHeight },
        fontSize: Math.min(200, height),
        fontFamily: family.replace(/^[A-Z]{6}\+/, ""),
        bold: /bold|black|heavy/i.test(family + " " + item.fontName),
        italic: /italic|oblique/i.test(family + " " + item.fontName),
        color: "000000",
        rotation,
        hasEOL: !!item.hasEOL,
        dir: item.dir || "ltr",
        baseline: [transform2[4], transform2[5]],
        naturalWidth: width,
        fontHeight: height
      });
    }
    return page.cleanup(), {
      number: sourceNumber,
      sourceIndex: index,
      width: viewport.width,
      height: viewport.height,
      items,
      images: [],
      ocrApplied: !1
    };
  }
  function graphicsSafety(operators, viewport, OPS) {
    let transform2 = [1, 0, 0, 1, 0, 0], scan = !1, clipText = !1, ambiguousImages = !1, hasGraphics = !1, hasImages = !1, invisibleText = !1, stack = [], images = /* @__PURE__ */ new Set([
      OPS.paintImageXObject,
      OPS.paintInlineImageXObject,
      OPS.paintImageMaskXObject,
      OPS.paintSolidColorImageMask
    ]);
    for (let index = 0; index < operators.fnArray.length; index++) {
      let fn = operators.fnArray[index], args = operators.argsArray[index] || [];
      if ((images.has(fn) || [
        OPS.paintImageXObjectRepeat,
        OPS.paintInlineImageXObjectGroup,
        OPS.paintImageMaskXObjectGroup,
        OPS.paintImageMaskXObjectRepeat
      ].includes(fn)) && (hasImages = !0), (images.has(fn) || [
        OPS.constructPath,
        OPS.shadingFill,
        OPS.paintImageXObjectRepeat,
        OPS.paintInlineImageXObjectGroup,
        OPS.paintImageMaskXObjectGroup,
        OPS.paintImageMaskXObjectRepeat
      ].includes(fn)) && (hasGraphics = !0), fn === OPS.save ? stack.push(transform2.slice()) : fn === OPS.restore ? transform2 = stack.pop() || [1, 0, 0, 1, 0, 0] : fn === OPS.transform && args.length === 6 ? transform2 = matrix(transform2, args) : fn === OPS.paintFormXObjectBegin ? (stack.push(transform2.slice()), Array.isArray(args[0]) && args[0].length === 6 && (transform2 = matrix(transform2, args[0]))) : fn === OPS.paintFormXObjectEnd ? transform2 = stack.pop() || [1, 0, 0, 1, 0, 0] : [
        OPS.paintImageXObjectRepeat,
        OPS.paintInlineImageXObjectGroup,
        OPS.paintImageMaskXObjectGroup,
        OPS.paintImageMaskXObjectRepeat
      ].includes(fn) ? ambiguousImages = !0 : fn === OPS.setTextRenderingMode && (Number(args[0]) >= 4 && (clipText = !0), Number(args[0]) === 3 && (invisibleText = !0)), images.has(fn)) {
        let combined = matrix(viewport.transform, transform2), corners = [point(combined, 0, 0), point(combined, 1, 0), point(combined, 0, 1), point(combined, 1, 1)], xs = corners.map((value) => value[0]), ys = corners.map((value) => value[1]), width = Math.max(0, Math.min(viewport.width, Math.max(...xs)) - Math.max(0, Math.min(...xs))), height = Math.max(0, Math.min(viewport.height, Math.max(...ys)) - Math.max(0, Math.min(...ys)));
        width * height / (viewport.width * viewport.height) >= 0.75 && (scan = !0);
      }
    }
    return { scan: scan || invisibleText && hasImages, clipText, ambiguousImages, hasGraphics };
  }
  async function renderPage(page, canvas, viewport, context, options = {}) {
    let task = page.render({
      canvas,
      viewport,
      intent: "display",
      annotationMode: context.library.AnnotationMode.DISABLE,
      background: "#ffffff",
      ...options
    }), stop = () => task.cancel();
    context.signal?.addEventListener("abort", stop, { once: !0 });
    try {
      await abortable(task.promise, context.signal), check2(context.signal);
    } finally {
      context.signal?.removeEventListener("abort", stop);
    }
  }
  function backgroundTextColor(canvas, item, scale) {
    let context = canvas.getContext("2d", { willReadFrequently: !0 }), values = [], box2 = item.visualBounds || item;
    for (let dx of [0.15, 0.5, 0.85])
      for (let dy of [0.15, 0.5, 0.85]) {
        let x = Math.max(0, Math.min(canvas.width - 1, Math.floor((box2.x + box2.width * dx) * scale))), y = Math.max(0, Math.min(canvas.height - 1, Math.floor((box2.y + box2.height * dy) * scale))), pixel = context.getImageData(x, y, 1, 1).data;
        values.push((0.2126 * pixel[0] + 0.7152 * pixel[1] + 0.0722 * pixel[2]) / 255);
      }
    return values.sort((a, b) => a - b), values[4] < 0.46 ? "FFFFFF" : "000000";
  }
  async function graphicBackground(pdf, model, context) {
    if (model.ocrApplied) {
      context.warningKeys.add("reverse.warnings.scanTextOnly");
      return;
    }
    let page = await pdf.getPage(model.sourceIndex + 1), viewport = page.getViewport({ scale: 1 }), OPS = context.library.OPS, canvas;
    try {
      let operators = await abortable(
        page.getOperatorList({ intent: "display", annotationMode: context.library.AnnotationMode.DISABLE }),
        context.signal
      ), safety = graphicsSafety(operators, viewport, OPS);
      if (!safety.hasGraphics) return;
      if (safety.scan) {
        context.warningKeys.add("reverse.warnings.scanTextOnly");
        return;
      }
      if (safety.clipText || safety.ambiguousImages) {
        context.warningKeys.add("reverse.warnings.graphicsTextOnly");
        return;
      }
      let scale = Math.min(1.5, Math.sqrt(16e6 / (model.width * model.height))), rendered = page.getViewport({ scale }), pixels = Math.ceil(rendered.width) * Math.ceil(rendered.height);
      if (context.pixels += pixels, ensure(context.pixels <= 12e7, "PDF_OFFICE_LIMIT"), canvas = document.createElement("canvas"), canvas.width = Math.ceil(rendered.width), canvas.height = Math.ceil(rendered.height), await renderPage(page, canvas, rendered, context, { recordOperations: !0 }), !page.recordedBBoxes || page.recordedBBoxes.length !== operators.fnArray.length) {
        context.warningKeys.add("reverse.warnings.graphicsTextOnly");
        return;
      }
      let textOperators = /* @__PURE__ */ new Set([
        OPS.showText,
        OPS.showSpacedText,
        OPS.nextLineShowText,
        OPS.nextLineSetSpacingShowText
      ]);
      canvas.getContext("2d").clearRect(0, 0, canvas.width, canvas.height), await renderPage(page, canvas, rendered, context, {
        operationsFilter: (index) => !textOperators.has(operators.fnArray[index])
      });
      for (let item of model.items) item.color = backgroundTextColor(canvas, item, scale);
      let blob = await abortable(
        new Promise(
          (resolve, reject) => canvas.toBlob(
            (value) => value ? resolve(value) : reject(fail2("PDF_OFFICE_WRITE_FAILED")),
            "image/png"
          )
        ),
        context.signal
      ), data = new Uint8Array(await blob.arrayBuffer());
      context.imageBytes += data.length, ensure(context.imageBytes <= 67108864, "PDF_OFFICE_LIMIT"), model.images.push({
        bytes: data,
        mime: "image/png",
        x: 0,
        y: 0,
        width: model.width,
        height: model.height,
        isBackground: !0
      }), context.warningKeys.add("reverse.warnings.graphicsBackground");
    } finally {
      canvas && (canvas.width = canvas.height = 1), page.cleanup();
    }
  }
  async function recognizeMissing(data, pages, missing, context) {
    let recognized;
    try {
      ensure(globalThis.PDFLib?.PDFDocument, "PDF_OFFICE_OCR_UNAVAILABLE"), notify2(context, 0.45, "ocrLoader", {}, { phase: "office-ocr" });
      let engine = await abortable(ocrEngine(), context.signal), original = await globalThis.PDFLib.PDFDocument.load(data.slice()), subset = await globalThis.PDFLib.PDFDocument.create();
      for (let page of await subset.copyPages(
        original,
        missing.map((index) => pages[index].sourceIndex)
      ))
        subset.addPage(page);
      let outputs = await engine.process({
        tool: "ocr",
        files: [{ name: "selected-scans.pdf", bytes: await subset.save() }],
        options: {
          language: context.options.language || "eng",
          locale: context.options.locale,
          scale: context.options.scale || 1.5,
          layout: context.options.layout || "auto"
        },
        signal: context.signal,
        onProgress: (value) => {
          let fraction = Number(value.current) / Number(value.total || 1), overall = 0.45 + Math.max(0, Math.min(1, fraction)) * 0.25;
          value.resource ? (check2(context.signal), context.onProgress?.({ ...value, current: overall, total: 1, phase: "ocr" })) : notify2(context, overall, "ocr");
        }
      });
      ensure(outputs.length === 1 && bytes(outputs[0].bytes), "PDF_OFFICE_OCR_FAILED"), recognized = await openPDF(outputs[0].bytes, context), ensure(recognized.pdf.numPages === missing.length, "PDF_OFFICE_OCR_FAILED");
      for (let index = 0; index < missing.length; index++) {
        let target = missing[index], source = pages[target], extracted = await textPage(recognized.pdf, index, source.number, context);
        extracted.sourceIndex = source.sourceIndex, extracted.ocrApplied = !0, pages[target] = extracted, await yieldControl(context.signal);
      }
      context.warningKeys.add("reverse.warnings.ocrReview");
    } catch (error) {
      throw check2(context.signal), error.code === "PDF_OFFICE_OCR_UNAVAILABLE" || error.code === "PDF_OFFICE_LIMIT" ? error : fail2("PDF_OFFICE_OCR_FAILED", { language: context.options.language || "eng" });
    } finally {
      await closePDF(recognized, context);
    }
  }
  async function extractDocument({ format = "docx", file, files, options = {}, onProgress, signal } = {}) {
    let input = file || (Array.isArray(files) && files.length === 1 ? files[0] : null), data = bytes(input?.bytes);
    ensure(formats2.has(format) && data?.length && (!files || files.length === 1), "PDF_OFFICE_INVALID_INPUT"), ensure(data.length <= 67108864, "PDF_OFFICE_LIMIT");
    let ocrMode = options.ocrMode || "off";
    ensure(["off", "auto"].includes(ocrMode), "PDF_OFFICE_INVALID_INPUT");
    let context = {
      options,
      onProgress,
      signal,
      t: translation(options.locale),
      warningKeys: /* @__PURE__ */ new Set(["reverse.warnings.layout"]),
      itemCount: 0,
      textCount: 0,
      pixels: 0,
      imageBytes: 0
    }, opened;
    try {
      check2(signal), notify2(context, 0, "reader", {}, { phase: "office-reader" }), opened = await openPDF(data, context), context.library = opened.library, ensure(opened.pdf.numPages > 0 && opened.pdf.numPages <= 5e3, "PDF_OFFICE_LIMIT"), ensure(globalThis.PDFTools?.parseRange, "PDF_OFFICE_INVALID_INPUT");
      let indices;
      try {
        indices = globalThis.PDFTools.parseRange(options.range, opened.pdf.numPages);
      } catch {
        throw fail2("PDF_OFFICE_RANGE");
      }
      ensure(indices.length > 0 && indices.length <= 200, "PDF_OFFICE_LIMIT");
      let pages = [];
      for (let index = 0; index < indices.length; index++)
        notify2(context, 0.02 + 0.4 * index / indices.length, "reading", {
          current: index + 1,
          total: indices.length
        }), pages.push(await textPage(opened.pdf, indices[index], indices[index] + 1, context)), await yieldControl(signal);
      let missing = pages.flatMap((page, index) => page.items.length ? [] : [index]);
      missing.length && ocrMode === "auto" && await recognizeMissing(data, pages, missing, context);
      let skippedPages = pages.filter((page) => !page.items.length).map((page) => page.number), editable = pages.filter((page) => page.items.length);
      if (ensure(editable.length, "PDF_OFFICE_NO_TEXT", { pages: skippedPages.join(",") }), skippedPages.length && context.warningKeys.add("reverse.warnings.skippedPages"), format === "pptx" && options.preserveGraphics !== !1 && options.preserveGraphics !== "false")
        for (let index = 0; index < editable.length; index++)
          notify2(context, 0.7 + 0.12 * index / editable.length, "graphics"), await graphicBackground(opened.pdf, editable[index], context), await yieldControl(signal);
      else format !== "pptx" && context.warningKeys.add("reverse.warnings.graphicsOmitted");
      let info = {};
      try {
        info = (await opened.pdf.getMetadata()).info || {};
      } catch {
      }
      let metadata = {
        title: clean2(info.Title || input.name || "Document").slice(0, 500),
        author: clean2(info.Author || "").slice(0, 200),
        sourceName: clean2(input.name || "document.pdf"),
        sourcePages: opened.pdf.numPages,
        selectedPages: indices.map((index) => index + 1),
        ocrPages: editable.filter((page) => page.ocrApplied).map((page) => page.number)
      };
      return {
        pages: editable,
        metadata,
        title: metadata.title,
        skippedPages,
        warningKeys: Array.from(context.warningKeys)
      };
    } catch (error) {
      throw check2(signal), error.code?.startsWith("PDF_OFFICE_") ? error : fail2("PDF_OFFICE_INVALID_INPUT");
    } finally {
      await closePDF(opened, context);
    }
  }
  async function process({ tool, format, file, files, options = {}, onProgress, signal } = {}) {
    let selectedFormat = format || { "pdf-docx": "docx", "pdf-xlsx": "xlsx", "pdf-pptx": "pptx" }[tool];
    ensure(formats2.has(selectedFormat), "PDF_OFFICE_INVALID_INPUT"), check2(signal);
    let model = await extractDocument({ format: selectedFormat, file, files, options, onProgress, signal }), context = { t: translation(options.locale), signal, onProgress };
    notify2(context, 0.83, "writer", {}, { phase: "office-writer" });
    let writer, result;
    try {
      writer = await abortable(writers(), signal), ensure(typeof writer.write == "function", "PDF_OFFICE_WRITE_FAILED"), notify2(context, 0.84, "writing"), result = await writer.write(selectedFormat, model, {
        options,
        signal,
        onProgress: (value) => {
          let ratio = Number(value?.current) / Number(value?.total || 1);
          notify2(context, 0.84 + Math.max(0, Math.min(1, ratio || 0)) * 0.15, "writing");
        }
      });
    } catch (error) {
      throw check2(signal), error.code?.startsWith("PDF_OFFICE_") ? error : fail2("PDF_OFFICE_WRITE_FAILED");
    }
    check2(signal);
    let output = bytes(result?.bytes);
    ensure(output?.length, "PDF_OFFICE_WRITE_FAILED");
    let input = file || files?.[0], name = (clean2(options.outputName || input?.name || "document").replace(/\.(?:pdf|docx|xlsx|pptx)$/i, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/^\.+/, "").slice(0, 120) || "document") + "." + selectedFormat, warningKeys = Array.from(/* @__PURE__ */ new Set([...model.warningKeys, ...result.warningKeys || []]));
    return notify2(context, 1, "done"), [
      {
        name,
        bytes: output,
        mime: result.mime,
        warnings: warningKeys,
        warningKeys,
        skippedPages: model.skippedPages,
        ocrPages: model.metadata.ocrPages,
        sourcePages: model.metadata.sourcePages,
        editablePages: model.pages.length
      }
    ];
  }
  var formats2, textMessages, pdfjsPromise, writersPromise, ocrPromise, asset, API2, pdf_office_export_default, init_pdf_office_export = __esm({
    "js/pdf-office-export.js"() {
      formats2 = /* @__PURE__ */ new Set(["docx", "xlsx", "pptx"]), textMessages = {
        "zh-TW": {
          reader: "正在載入 PDF 閱讀引擎…",
          writer: "正在載入 Office 文件寫入元件…",
          ocrLoader: "正在載入選取頁面的 OCR 引擎…",
          reading: "正在擷取 PDF 第 {current} / {total} 頁文字…",
          ocr: "正在辨識沒有文字層的選取頁面…",
          graphics: "正在準備投影片圖形背景…",
          writing: "正在建立可編輯的 Office 文件…",
          done: "可編輯 Office 文件已建立。"
        },
        en: {
          reader: "Loading the PDF reader…",
          writer: "Loading the Office document writer…",
          ocrLoader: "Loading the OCR engine for the selected pages…",
          reading: "Extracting PDF text: {current} / {total}…",
          ocr: "Recognizing selected pages without a text layer…",
          graphics: "Preparing slide graphics…",
          writing: "Creating the editable Office document…",
          done: "Editable Office document created."
        },
        ja: {
          reader: "PDF 読み取りエンジンを読み込み中…",
          writer: "Office 文書の書き出しモジュールを読み込み中…",
          ocrLoader: "選択したページの OCR エンジンを読み込み中…",
          reading: "PDF の文字を抽出中：{current} / {total}…",
          ocr: "文字レイヤーのない選択ページを認識中…",
          graphics: "スライドの図形背景を準備中…",
          writing: "編集可能な Office 文書を作成中…",
          done: "編集可能な Office 文書を作成しました。"
        }
      }, asset = (path) => new URL("../" + path, new URL("js/pdf-office-export.js", document.baseURI).href).href;
      API2 = Object.freeze({ process, extractDocument });
      globalThis.PDFOfficeExport = API2;
      pdf_office_export_default = API2;
    }
  });

  // js/office-export-preview.js
  var office_export_preview_exports = {};
  __export(office_export_preview_exports, {
    readOfficePreview: () => readOfficePreview
  });
  function openParts(zip) {
    let xml = async (path) => {
      let entry = zip.file(path);
      if (!entry) throw new Error("Missing generated Office part");
      let value = new DOMParser().parseFromString(await entry.async("string"), "application/xml");
      if (value.getElementsByTagName("parsererror").length) throw new Error("Invalid generated Office part");
      return value;
    };
    return { xml, relationships: async (path) => {
      let folder = path.slice(0, path.lastIndexOf("/") + 1), source = folder + "_rels/" + path.slice(folder.length) + ".rels", result = /* @__PURE__ */ new Map();
      if (zip.file(source))
        for (let rel of elements(await xml(source), "Relationship")) {
          if (rel.getAttribute("TargetMode") === "External") continue;
          let target = new URL(rel.getAttribute("Target"), "https://package.invalid/" + path);
          target.origin === "https://package.invalid" && result.set(rel.getAttribute("Id"), target.pathname.slice(1));
        }
      return result;
    }, image: async (shape, relations) => {
      let path = relations.get(first(shape, "blip")?.getAttributeNS(relNS, "embed"));
      if (!path || !/\.(?:png|jpe?g)$/i.test(path)) return null;
      let content = await zip.file(path).async("base64");
      return "data:image/" + (/\.png$/i.test(path) ? "png" : "jpeg") + ";base64," + content;
    } };
  }
  async function readWord(parts) {
    let path = "word/document.xml", doc = await parts.xml(path), relations = await parts.relationships(path), sections = [[]];
    for (let block of first(doc, "body").children)
      block.localName !== "sectPr" && (sections.at(-1).push(block), first(block, "sectPr") && sections.push([]));
    async function paragraph(block) {
      let p = tag("p"), align = wordAttribute(first(block, "jc"), "val");
      ["center", "right", "left", "both"].includes(align) && (p.style.textAlign = align === "both" ? "justify" : align);
      for (let run2 of elements(block, "r")) {
        let style = first(run2, "rPr"), parent = tag("span");
        p.append(parent);
        let size = Number(wordAttribute(first(style, "sz"), "val")) / 2;
        size > 0 && (parent.style.fontSize = size + "pt");
        let color2 = wordAttribute(first(style, "color"), "val");
        /^[a-f0-9]{6}$/i.test(color2 || "") && (parent.style.color = "#" + color2);
        for (let [value, name] of [
          ["b", "strong"],
          ["i", "em"]
        ]) {
          let property = first(style, value);
          if (property && !["0", "false", "off"].includes(wordAttribute(property, "val"))) {
            let nested = tag(name);
            parent.append(nested), parent = nested;
          }
        }
        for (let child of run2.children)
          if (child.localName === "t") parent.append(document.createTextNode(child.textContent));
          else if (child.localName === "br") parent.append(tag("br"));
          else if (child.localName === "tab") parent.append(document.createTextNode("	"));
          else if (child.localName === "drawing") {
            let url = await parts.image(child, relations);
            if (url) {
              let img = tag("img");
              img.alt = "", img.src = url, parent.append(img);
            }
          }
      }
      return p;
    }
    return {
      count: sections.length,
      async render(index) {
        let element = tag("article");
        element.className = "office-document";
        for (let block of sections[index])
          if (block.localName === "p") {
            let p = await paragraph(block);
            (p.textContent || p.querySelector("img,br")) && element.append(p);
          } else if (block.localName === "tbl") {
            let table = tag("table");
            for (let row of elements(block, "tr")) {
              let tr = table.insertRow();
              for (let cell of elements(row, "tc")) {
                let td = tr.insertCell();
                for (let line of elements(cell, "p")) td.append(await paragraph(line));
              }
            }
            element.append(table);
          }
        return { element };
      }
    };
  }
  function columnLabel(index) {
    let label2 = "";
    for (; index > 0; index = Math.floor((index - 1) / 26))
      label2 = String.fromCharCode(65 + (index - 1) % 26) + label2;
    return label2;
  }
  function excelText(value) {
    return value.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
  }
  async function readWorkbook(parts) {
    let path = "xl/workbook.xml", sheets = elements(await parts.xml(path), "sheet"), rels = await parts.relationships(path), styles = await parts.xml("xl/styles.xml"), numFormats = new Map(
      elements(styles, "numFmt").map((node2) => [node2.getAttribute("numFmtId"), node2.getAttribute("formatCode")])
    ), formats3 = elements(first(styles, "cellXfs"), "xf").map(
      (node2) => numFormats.get(node2.getAttribute("numFmtId"))
    );
    function display(cell) {
      let type = cell.getAttribute("t"), value = first(cell, "v")?.textContent || "";
      if (type === "inlineStr") return excelText(literal(cell));
      if (type === "b") return value === "1" ? "TRUE" : "FALSE";
      let decimals = /^0\.(0{1,15})$/.exec(formats3[number3(cell, "s")] || "");
      return decimals && Number.isFinite(Number(value)) ? Number(value).toFixed(decimals[1].length) : value;
    }
    return {
      count: sheets.length,
      async render(index) {
        let sheet = sheets[index], name = sheet.getAttribute("name"), part = rels.get(sheet.getAttributeNS(relNS, "id")), doc = await parts.xml(part), element = tag("div");
        element.className = "office-worksheet";
        let table = tag("table");
        table.setAttribute("aria-label", name);
        let rows = elements(first(doc, "sheetData"), "row"), lastCol = 0;
        for (let row of rows)
          for (let cell of elements(row, "c")) lastCol = Math.max(lastCol, cellColumn(cell.getAttribute("r")));
        if (lastCol) {
          let tr = table.createTHead().insertRow();
          tr.append(tag("th"));
          for (let i = 1; i <= lastCol; i++) {
            let th = tag("th");
            th.scope = "col", th.textContent = columnLabel(i), tr.append(th);
          }
          let body = table.createTBody();
          for (let row of rows) {
            let line = body.insertRow(), th = tag("th");
            th.scope = "row", th.textContent = row.getAttribute("r"), line.append(th);
            let next = 1;
            for (let cell of elements(row, "c")) {
              let col = cellColumn(cell.getAttribute("r"));
              if (col > next) {
                let gap = line.insertCell();
                gap.colSpan = col - next;
              }
              let td = line.insertCell();
              td.dataset.ref = cell.getAttribute("r"), td.textContent = display(cell), next = col + 1;
            }
          }
          element.append(table);
        }
        let drawing = first(doc, "drawing");
        if (drawing) {
          let sheetRelations = await parts.relationships(part), drawingPath = sheetRelations.get(drawing.getAttributeNS(relNS, "id")), drawings = await parts.xml(drawingPath), media = await parts.relationships(drawingPath);
          for (let picture2 of elements(drawings, "pic")) {
            let url = await parts.image(picture2, media);
            if (url) {
              let img = tag("img");
              img.alt = "", img.src = url, element.append(img);
            }
          }
        }
        return { element, name };
      }
    };
  }
  async function readPresentation(parts) {
    let path = "ppt/presentation.xml", doc = await parts.xml(path), rels = await parts.relationships(path), slides = elements(doc, "sldId"), size = first(doc, "sldSz"), width = number3(size, "cx") / emuPerPoint, height = number3(size, "cy") / emuPerPoint;
    return {
      count: slides.length,
      async render(index) {
        let path2 = rels.get(slides[index].getAttributeNS(relNS, "id")), slide = await parts.xml(path2), media = await parts.relationships(path2), element = svgTag("svg");
        element.setAttribute("viewBox", `0 0 ${width} ${height}`), element.classList.add("office-slide");
        for (let shape of first(slide, "spTree").children) {
          let xf = first(first(shape, "spPr"), "xfrm");
          if (!xf) continue;
          let origin = first(xf, "off"), extent = first(xf, "ext"), x = number3(origin, "x") / emuPerPoint, y = number3(origin, "y") / emuPerPoint, w2 = number3(extent, "cx") / emuPerPoint, h2 = number3(extent, "cy") / emuPerPoint, group2 = svgTag("g"), angle = number3(xf, "rot") / 6e4;
          if (angle && group2.setAttribute("transform", `rotate(${angle} ${x + w2 / 2} ${y + h2 / 2})`), shape.localName === "pic") {
            let url = await parts.image(shape, media);
            if (!url) continue;
            let img = svgTag("image");
            for (let [key, value] of Object.entries({
              x,
              y,
              width: w2,
              height: h2,
              href: url,
              preserveAspectRatio: "none"
            }))
              img.setAttribute(key, value);
            group2.append(img);
          } else if (shape.localName === "sp") {
            let box2 = first(shape, "txBody");
            if (!box2) continue;
            let lineTop = y;
            for (let p of elements(box2, "p")) {
              let text2 = svgTag("text");
              text2.setAttribute("x", x), text2.setAttribute("xml:space", "preserve");
              let lineSize = 0;
              for (let run2 of elements(p, "r")) {
                let style = first(run2, "rPr"), span = svgTag("tspan"), fontSize = number3(style, "sz", 1200) / 100;
                lineSize = Math.max(lineSize, fontSize), span.setAttribute("font-size", fontSize), span.setAttribute("font-family", first(style, "latin")?.getAttribute("typeface") || "sans-serif"), style?.getAttribute("b") === "1" && span.setAttribute("font-weight", "bold"), style?.getAttribute("i") === "1" && span.setAttribute("font-style", "italic");
                let color2 = first(style, "srgbClr")?.getAttribute("val");
                span.setAttribute("fill", /^[a-f0-9]{6}$/i.test(color2) ? "#" + color2 : "#171717"), span.textContent = literal(run2), text2.append(span);
              }
              text2.setAttribute("y", lineTop + lineSize), lineTop += lineSize * 1.2, group2.append(text2);
            }
          }
          group2.hasChildNodes() && element.append(group2);
        }
        return { element };
      }
    };
  }
  function readOfficePreview(result, format) {
    if (!previews.has(result)) {
      let read = { docx: readWord, xlsx: readWorkbook, pptx: readPresentation }[format];
      previews.set(
        result,
        window.JSZip.loadAsync(result.bytes).then((zip) => read(openParts(zip)))
      );
    }
    return previews.get(result);
  }
  var previews, relNS, svgNS, emuPerPoint, elements, first, tag, svgTag, number3, wordAttribute, literal, cellColumn, init_office_export_preview = __esm({
    "js/office-export-preview.js"() {
      previews = /* @__PURE__ */ new WeakMap(), relNS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", svgNS = "http://www.w3.org/2000/svg", emuPerPoint = 12700, elements = (root, name) => Array.from(root?.getElementsByTagNameNS("*", name) || []), first = (root, name) => root?.getElementsByTagNameNS("*", name)[0], tag = (name) => document.createElement(name), svgTag = (name) => document.createElementNS(svgNS, name), number3 = (node2, name, fallback = 0) => Number(node2?.getAttribute(name) ?? fallback), wordAttribute = (node2, name) => node2?.getAttributeNS("http://schemas.openxmlformats.org/wordprocessingml/2006/main", name), literal = (node2) => elements(node2, "t").map((part) => part.textContent).join("");
      cellColumn = (ref) => Array.from(ref.match(/^[A-Z]+/)[0]).reduce((n2, ch2) => n2 * 26 + ch2.charCodeAt(0) - 64, 0);
    }
  });

  // lib/ui_components/i18n/locales/zh-TW.js
  var zh_TW_default = {
    // ===== common/ =====
    /** BasicButton — 一般操作按鈕 */
    basicButton: {
      delete: "刪除",
      confirm: "確認",
      yes: "是",
      cancel: "取消",
      no: "否",
      done: "完成",
      close: "關閉",
      search: "搜尋",
      clear: "清除",
      reset: "重設",
      save: "儲存",
      apply: "套用",
      copy: "複製",
      refresh: "刷新",
      addRow: "增加一列",
      selectAll: "全選",
      deselectAll: "取消全選",
      back: "返回",
      next: "下一步",
      prev: "上一步",
      expandAll: "展開全部",
      collapseAll: "收合全部",
      // createDialogButtons 預設值
      confirmLabel: "確認",
      cancelLabel: "取消"
    },
    /** ActionButton — 流程操作按鈕 */
    actionButton: {
      add: "新增",
      delete: "刪除",
      edit: "編輯",
      detail: "詳細",
      submit: "送出",
      reject: "退回",
      archive: "歸檔",
      merge: "整合",
      verify: "檢核",
      withdraw: "撤管",
      report: "陳報",
      transfer: "審轉",
      approve: "審核",
      modify: "修改",
      confirmMessage: "確定要執行此操作嗎？",
      confirmDelete: "確定要刪除嗎？",
      confirmReject: "確定要退回嗎？"
    },
    /** AuthButton — 登入/登出 */
    authButton: {
      login: "登入",
      logout: "登出",
      confirmLogout: "確定要登出嗎？"
    },
    /** EditorButton — 編輯器工具列按鈕 */
    editorButton: {
      bold: "粗體",
      italic: "斜體",
      underline: "底線",
      strikethrough: "刪除線",
      subscript: "下標",
      superscript: "上標",
      heading1: "大標題",
      heading2: "中標題",
      heading3: "小標題",
      paragraph: "段落",
      quote: "引用",
      code: "程式碼",
      alignLeft: "靠左",
      alignCenter: "置中",
      alignRight: "靠右",
      alignJustify: "兩端對齊",
      listBullet: "項目符號",
      listNumber: "編號",
      indent: "增加縮排",
      outdent: "減少縮排",
      undo: "復原",
      redo: "重做",
      link: "連結",
      image: "圖片",
      table: "表格",
      line: "分隔線",
      pageBreak: "分頁",
      pen: "畫筆",
      eraser: "橡皮擦",
      lineTool: "直線",
      highlighter: "螢光筆",
      rect: "矩形",
      circle: "圓形",
      arrow: "箭頭",
      text: "文字",
      select: "選擇",
      measureDistance: "測距",
      measureArea: "測面積",
      coordinate: "座標",
      exportPdf: "匯出 PDF",
      exportWord: "匯出 Word",
      exportMarkdown: "匯出 Markdown",
      exportPng: "匯出 PNG",
      exportJson: "匯出 JSON",
      search: "搜尋",
      replace: "取代",
      fullscreen: "全螢幕",
      clear: "清除",
      clearAll: "清空",
      removeFormat: "清除格式",
      copy: "複製",
      paste: "貼上",
      cut: "剪下",
      toc: "目錄",
      settings: "設定",
      layers: "圖層",
      zoomIn: "放大",
      zoomOut: "縮小",
      insertDrawing: "繪圖",
      insertToc: "目錄",
      header: "頁首",
      footer: "頁尾",
      pageNumber: "頁碼",
      margin: "邊界",
      generateToc: "生成目錄"
    },
    /** Notification — 通知訊息 */
    notification: {
      success: "成功",
      error: "錯誤",
      warning: "警告",
      info: "提示"
    },
    /** SimpleDialog — 對話框 */
    dialog: {
      alert: "提示",
      confirm: "確認",
      confirmBtn: "確定",
      cancelBtn: "取消"
    },
    /** Pagination — 分頁器 */
    pagination: {
      prev: "上一頁",
      next: "下一頁",
      first: "第一頁",
      last: "最後一頁",
      totalPrefix: "共 ",
      totalSuffix: " 筆",
      perPage: " 筆/頁",
      goTo: "前往",
      page: "頁",
      jump: "跳轉"
    },
    /** TreeList — 樹狀列表(延遲載入) */
    treeList: {
      loading: "載入中...",
      loadError: "子項目載入失敗",
      retry: "重試",
      retryLabel: "重試載入「{label}」的子項目"
    },
    /** LoadingSpinner — 載入中 */
    loadingSpinner: {
      text: "載入中..."
    },
    /** Breadcrumb — 麵包屑 */
    breadcrumb: {
      home: "首頁"
    },
    /** UploadButton / DownloadButton */
    upload: {
      dragHint: "拖曳檔案至此或點擊上傳",
      uploading: "上傳中 {percent}%",
      success: "上傳成功",
      error: "上傳失敗",
      maxSize: "檔案大小超過限制 ({max})",
      maxCount: "最多上傳 {max} 個檔案",
      uploadLabel: "上傳 {label}",
      uploadAriaLabel: "上傳 {label} 檔案",
      securityPathTraversal: '安全性警告: 檔案名稱 "{name}" 包含無效字元 (路徑遍歷風險)。',
      fileTooLarge: '檔案 "{name}" 超過大小限制 (最大 {max})。',
      formatMismatch: `安全性警告: 檔案 "{name}" 的內容與預期格式不符。
請確保上傳正確的檔案類型。`,
      encodingUtf16LE: `編碼錯誤: 檔案 "{name}" 使用 UTF-16 LE 編碼。
請另存為 UTF-8 格式。`,
      encodingUtf16BE: `編碼錯誤: 檔案 "{name}" 使用 UTF-16 BE 編碼。
請另存為 UTF-8 格式。`,
      encodingInvalid: `編碼錯誤: 檔案 "{name}" 不是 UTF-8 編碼。
請確保檔案以 UTF-8 格式儲存。`
    },
    download: {
      downloading: "下載中...",
      success: "下載成功",
      error: "下載失敗",
      downloadLabel: "下載 {label}",
      downloadAriaLabel: "下載 {label} 檔案"
    },
    // ===== form/ =====
    /** DatePicker — 日期選擇器 */
    datePicker: {
      placeholder: "請選擇日期",
      weekdays: {
        sun: "日",
        mon: "一",
        tue: "二",
        wed: "三",
        thu: "四",
        fri: "五",
        sat: "六"
      },
      rocYear: "民國 {year} 年"
    },
    /** TimePicker — 時間選擇器 */
    timePicker: {
      placeholder: "請選擇時間",
      hour: "小時",
      minute: "分鐘",
      confirm: "確認"
    },
    /** Dropdown — 下拉選單 */
    dropdown: {
      placeholder: "請選擇",
      emptyText: "無符合項目"
    },
    /** MultiSelectDropdown — 多選下拉 */
    multiSelect: {
      placeholder: "請選擇",
      emptyText: "無符合項目",
      modalTitle: "選擇項目",
      expandAll: "展開全部選項",
      searchPlaceholder: "搜尋選項...",
      selectAll: "全選",
      deselectAll: "全不選",
      cancel: "取消",
      confirm: "確定",
      selectedCount: "已選 {count}{max} 項"
    },
    /** SearchForm — 搜尋表單 */
    searchForm: {
      searchText: "搜尋",
      resetText: "重設",
      expand: "展開 ▼",
      collapse: "收合 ▲",
      selectPlaceholder: "請選擇",
      datePlaceholder: "選擇日期",
      startDate: "開始日期",
      endDate: "結束日期",
      dateSeparator: "至",
      requiredError: "此欄位為必填"
    },
    // ===== layout/ =====
    /** DataTable — 資料表格 */
    textArea: {
      sizingFixedTitle: "固定 {rows} 行並顯示捲軸；點一下改為依內容自動加高",
      sizingAutoTitle: "超過 {rows} 行依內容自動加高；點一下改回固定 {rows} 行"
    },
    dataTable: {
      rowsPerPage: "每頁筆數:",
      displayRows: "共",
      noMatch: "無查詢結果",
      selectedUnit: "筆",
      searchPlaceholder: "篩選已載入結果",
      searchResultCount: "顯示 {count} / 共 {total} 筆",
      searchButtonLabel: "套用篩選",
      firstPage: "第一頁",
      prevPage: "上一頁",
      nextPage: "下一頁",
      lastPage: "最後一頁",
      serverSearchPlaceholder: "搜尋",
      serverResultCount: "共 {total} 筆",
      loading: "載入中…",
      loadError: "資料載入失敗",
      retry: "重試",
      columnToggle: "欄位",
      columnMenuLabel: "顯示欄位",
      expandColumn: "明細",
      toggleRowDetails: "列明細"
    },
    /** DynamicDetailRenderer — 定義驅動明細頁 */
    dynamicDetail: {
      action: "操作",
      actions: "操作",
      attachments: "附件",
      history: "歷程記錄",
      media: "媒體",
      subtable: "明細表",
      source: "資料來源",
      tableName: "資料表",
      tablePk: "主鍵",
      emptyTable: "尚無資料",
      emptyValue: "—"
    },
    /** BasePanel — 面板共用 */
    basePanel: {
      close: "關閉"
    },
    /** ModalPanel — 模態面板 */
    modalPanel: {
      confirmTitle: "確認",
      alertTitle: "提示",
      promptTitle: "輸入",
      confirmText: "確認",
      cancelText: "取消",
      okText: "確定"
    },
    /** Progress — 進度指示器（分段模式） */
    progress: {
      segmentSummary: "{label}：{percent}%",
      segmentSeparator: "，",
      segmentFallbackLabel: "區段 {index}",
      noSegments: "無資料",
      legendValue: "{value}（{percent}%）"
    },
    /** PhotoWall — 照片牆 */
    photoWall: {
      downloadSelected: "下載選取 ({count})",
      packing: "打包中...",
      packError: "打包失敗，請重試",
      deleteConfirmTitle: "刪除確認",
      deleteConfirmMessage: "確定要刪除這張照片嗎？",
      confirmBtn: "確定",
      cancelBtn: "取消",
      doubleConfirmTitle: "再次確認",
      doubleConfirmMessage: '請輸入 "是" 以確認刪除操作：',
      doubleConfirmPlaceholder: "是",
      doubleConfirmBtn: "確認刪除",
      doubleConfirmKeyword: "是"
    },
    /** DocumentWall — 文件牆 */
    documentWall: {
      downloadSelected: "下載選取 ({count})",
      packing: "打包中...",
      packError: "打包下載失敗",
      noDescription: "無",
      descriptionPrefix: "文件說明：",
      editBtn: "編輯",
      descBtn: "說明",
      downloadBtn: "下載",
      deleteConfirmTitle: "刪除確認",
      deleteConfirmMessage: '確定要刪除文件 "{title}" 嗎？',
      confirmBtn: "確定",
      cancelBtn: "取消",
      doubleConfirmTitle: "再次確認",
      doubleConfirmMessage: '請輸入 "是" 以確認刪除操作：',
      doubleConfirmPlaceholder: "是",
      doubleConfirmBtn: "確認刪除",
      doubleConfirmKeyword: "是"
    },
    /** InfoPanel — 資訊面板 */
    infoPanel: {
      untitledPanel: "未命名面板",
      chartPlaceholder: "圖表區域"
    },
    /** SideMenu — 側邊選單 */
    sideMenu: {
      expand: "展開選單",
      collapse: "收合選單"
    },
    /** WorkflowPanel — 流程面板（流程階段名稱為領域特定，但 UI 文字需要） */
    workflowPanel: {
      currentBadge: "目前",
      pending: "待定",
      nextStageHint: "(待處理)"
    },
    // ===== input/ =====
    /** AddressInput — 地址輸入 */
    addressInput: {
      cityLabel: "縣市",
      cityPlaceholder: "請選擇縣市",
      districtLabel: "行政區",
      districtPlaceholder: "請選擇行政區",
      detailLabel: "詳細地址",
      detailPlaceholder: "請輸入街道巷弄號碼"
    },
    /** AddressListInput — 地址列表 */
    addressListInput: {
      title: "地址列表",
      addButton: "新增地址"
    },
    /** DateTimeInput — 日期時間 */
    dateTimeInput: {
      dateLabel: "日期",
      timeLabel: "時間"
    },
    /** PersonInfoList — 人員資料 */
    personInfoList: {
      title: "個人基本資料",
      addButton: "新增人員",
      nameLabel: "姓名",
      namePlaceholder: "請輸入姓名",
      genderLabel: "性別",
      genderOptions: { male: "男", female: "女", other: "其他" },
      ageLabel: "年齡",
      idLabel: "身分證號",
      idPlaceholder: "請輸入號碼",
      otherIdLabel: "其他證號"
    },
    /** OrganizationInput — 組織單位 */
    organizationInput: {
      level1Label: "一級單位",
      level2Label: "二級單位",
      level3Label: "三級單位",
      level4Label: "四級單位",
      placeholder: "請選擇"
    },
    /** StudentInput — 學生資訊 */
    studentInput: {
      checkboxLabel: "是否為在學學生",
      statusLabel: "學籍身份",
      schoolLabel: "學校名稱",
      schoolPlaceholder: "請輸入就讀學校"
    },
    /** ListInput — 列表輸入 */
    listInput: {
      addButton: "新增項目",
      csvTemplate: "下載 CSV 範本",
      dragToSort: "拖曳排序",
      moveUp: "上移",
      moveDown: "下移",
      removeItem: "移除項目",
      selectPlaceholder: "請選擇"
    },
    /** SocialMediaList — 社群帳號 */
    socialMediaList: {
      title: "社群軟體列表",
      addButton: "新增帳號",
      placeholder: "請輸入 ID 或連結",
      other: "其他"
    },
    /** PhoneListInput — 電話列表 */
    phoneListInput: {
      title: "電話列表",
      addButton: "新增電話",
      placeholder: "請輸入電話號碼",
      types: {
        mobile: "手機",
        landline: "市話",
        company: "公司",
        fax: "傳真"
      }
    },
    /** ChainedInput — 連動輸入 */
    chainedInput: {
      placeholder: "請選擇",
      checkboxYes: "是",
      loading: "載入中...",
      noOptions: "無選項",
      loadError: "載入失敗"
    },
    // ===== viz/ =====
    /** DrawingBoard — 繪圖板 */
    drawingBoard: {
      pen: "畫筆",
      eraser: "橡皮擦",
      line: "直線",
      highlighter: "螢光筆",
      clear: "清除",
      exportPng: "匯出 PNG",
      colorLabel: "顏色：",
      thicknessLabel: "粗細：",
      opacityLabel: "透明度："
    },
    /** WebPainter — 地圖標註編輯器 */
    webPainter: {
      layerManage: "📜 圖層管理",
      layerNameLabel: "圖層名稱:",
      defaultLayerName: "圖層 {n}",
      confirmDeleteLayer: "確定刪除其餘圖層 [{name}]？圖層內標註將一併刪除。",
      uploadBg: "上傳底圖",
      deleteBtn: "刪除",
      confirmClearAll: "確定要清除所有標註？",
      fontSizeLabel: "字體大小：",
      fontFamilyLabel: "字型：",
      fontMsJhengHei: "微軟正黑體",
      fontMingLiU: "新細明體",
      textColorLabel: "文字顏色",
      strokeColorLabel: "線條顏色",
      fillColorLabel: "填充顏色",
      strokeWidthLabel: "線條粗細：",
      promptText: "請輸入文字：",
      promptPin: "請輸入打點標註文字：",
      editTextTitle: "編輯文字：",
      exportFilename: "地圖編輯-",
      exportSuccess: "✅ PNG 已匯出（含元數據）",
      metadataLabel: "📊 元數據:",
      invalidFormat: "無效的資料格式",
      unnamed: "未命名",
      defaultLayer: "預設圖層",
      loadFailed: "載入資料失敗 (Security Check Failed):",
      configFilename: "地圖配置-",
      loadPngSuccess: "✅ 已載入 PNG 與元數據",
      restoreFailed: "還原 PNG 元數據失敗，僅載入標註",
      pngNoMeta: "ℹ️ PNG 無元數據",
      loadImageFailed: "載入圖片失敗",
      readFileFailed: "讀取檔案失敗",
      parseMetaFailed: "解析元數據失敗:",
      applyCrop: "✅ 套用裁切",
      cancelCrop: "❌ 取消",
      selectTool: "選擇",
      textTool: "文字",
      pinTool: "打點",
      penTool: "畫筆",
      rectTool: "矩形",
      circleTool: "圓形",
      lineTool: "線條",
      arrowTool: "箭頭",
      clearAllBtn: "🧹 清空",
      exportPngBtn: "💾 匯出 PNG",
      saveJsonBtn: "📄 存 JSON",
      layerBtn: "📜 圖層"
    },
    /** HierarchyChart — 組織圖 */
    hierarchyChart: {
      orgSuffix: "組織"
    },
    /** RelationChart — 關係圖 */
    relationChart: {
      hoverTooltip: "顯示詳細資訊 (Hover)"
    },
    /** CanvasChart — 圖表無障礙資料表(accessibleTable) */
    canvasChart: {
      tableCaption: "圖表資料",
      empty: "無資料",
      truncated: "另有 {count} 筆資料未列出",
      category: "類別",
      series: "系列 {index}",
      name: "名稱",
      value: "數值",
      percent: "占比",
      row: "列",
      column: "欄",
      source: "來源",
      target: "目標",
      from: "起點",
      to: "終點",
      weight: "權重",
      path: "路徑",
      description: "說明",
      group: "群組",
      start: "開始",
      end: "結束",
      index: "序號",
      xValue: "X 值",
      yValue: "Y 值",
      size: "大小"
    },
    // ===== editor/ =====
    /** WebTextEditor — 文字編輯器 */
    webTextEditor: {
      placeholder: "請在此輸入內容...",
      pageBreakLine: "--- 分頁符 (列印時此處分頁) ---",
      headerArea: "頁首區",
      footerArea: "頁尾區",
      tabCommon: "常用",
      tabInsert: "插入",
      tabLayout: "版面配置",
      marginNarrow: "邊界 (窄)",
      marginNormal: "邊界 (標準)",
      marginWide: "邊界 (寬)",
      tabTools: "工具",
      insertImage: "插入圖片",
      lineSpacing: "行間距",
      lineSpacingLabel: "行距 {label}",
      promptLink: "請輸入連結網址：",
      imageOnly: "只允許上傳圖片檔案",
      defaultDrawingLayer: "預設圖層",
      clickEditDrawing: "點擊編輯圖片/繪圖",
      clickEditIllustration: "點擊編輯插圖",
      drawingMode: "🎨 繪圖板編輯模式",
      cancelBtn: "取消",
      doneBtn: "✅ 完成並更新",
      updateFailed: "更新失敗，請檢查 console",
      promptRows: "請輸入行數 (1-20)：",
      promptCols: "請輸入列數 (1-10)：",
      headerCell: "標題 {n}",
      bodyCell: "單元格",
      fontFamily: "字型",
      fontSize: "字體大小 (px)",
      bold: "粗體",
      italic: "斜體",
      underline: "底線",
      convertToLink: "轉換為連結",
      unsafeLink: "連結含有不安全的內容",
      clearFormat: "清除格式",
      editContent: "編輯內容",
      alignLeft: "靠左",
      alignCenter: "置中",
      alignRight: "靠右",
      alignFull: "全寬",
      addRow: "添加一行",
      addCol: "添加一列",
      deleteRow: "刪除一行",
      deleteCol: "刪除一列",
      deleteTable: "刪除表格",
      confirmDeleteTable: "確定刪除整個表格？",
      newCell: "新儲存格",
      newHeader: "新標題",
      keepOneRow: "至少需要保留一行",
      autoSaved: "自動存檔於 {time}",
      headerPlaceholder: "輸入頁首內容...",
      footerPlaceholder: "輸入頁尾內容...",
      pageIndicator: "第 {n} 頁",
      confirmClearAll: "確定要清空整份文件的內容嗎？此動作無法復原。",
      searchPlaceholder: "搜尋文字...",
      prevMatch: "上一個",
      nextMatch: "下一個",
      replacePlaceholder: "取代為...",
      matchCount: "{count} 個結果",
      replacedCount: "已取代 {count} 個",
      printError: "無法開啟列印視窗，請檢查瀏覽器彈出視窗設定",
      noHeadings: "文件中沒有找到任何標題 (H1-H6)",
      noHeadingsForToc: "文件中沒有找到任何標題，無法生成目錄",
      tocInserted: "目錄已插入到文件開頭",
      draftFound: "發現自動儲存的草稿 ({time})，是否恢復？"
    },
    // ===== social/ =====
    /** FeedCard — 動態卡片 */
    feedCard: {
      justNow: "剛剛",
      minutesAgo: "{n} 分鐘前",
      hoursAgo: "{n} 小時前",
      daysAgo: "{n} 天前",
      imageAlt: "圖片{n}",
      showMore: "...查看更多",
      relatedCount: "👥 {count} 位關聯人",
      viewDetail: "查看詳情 →"
    },
    /** Timeline — 時間軸 */
    timeline: {
      emptyText: "暫無活動紀錄",
      monthGroup: "{year} 年 {month} 月",
      unknownTime: "未知時間"
    },
    /** OSMMapEditor — 通用 OSM 地圖編輯器 */
    osmMapEditor: {
      toggleMap: "開啟地圖",
      mapTitle: "OpenStreetMap 地圖",
      close: "關閉",
      captureMap: "截取地圖",
      captureHint: "截取範圍",
      captureSuccess: "地圖截圖成功",
      captureFailed: "截圖失敗",
      mapNotReady: "地圖尚未載入完成",
      mapInitError: "地圖初始化失敗",
      hintDrag: "拖動地圖調整位置",
      hintZoom: "滾輪縮放",
      hintCapture: "截取框內內容",
      hintMeasure: "使用工具列測量",
      latitude: "緯度",
      longitude: "經度",
      coordDD: "DD (十進位)",
      coordDMS: "DMS (度分秒)",
      compass: "指北針 — 點擊重置方向",
      distanceHint: "點擊地圖添加測量點，雙擊結束",
      areaHint: "點擊地圖添加頂點，雙擊閉合",
      totalDistance: "總距離",
      area: "面積",
      distanceResult: "距離測量結果",
      areaResult: "面積測量結果",
      pointCount: "測量點數",
      vertexCount: "頂點數",
      needTwoPoints: "請至少點擊兩個點",
      needThreePoints: "請至少點擊三個點",
      needMorePoints: "請繼續點擊 (至少 3 點)",
      exportGeoJSON: "匯出 GeoJSON",
      importGeoJSON: "匯入 GeoJSON",
      exportSuccess: "成功匯出 {count} 個圖形",
      importSuccess: "成功匯入 {count} 個圖形",
      importFailed: "匯入失敗",
      openMapFirst: "請先開啟地圖",
      switchLayer: "切換圖層",
      meters: "公尺",
      kilometers: "公里",
      squareMeters: "平方公尺",
      hectares: "公頃",
      squareKilometers: "平方公里"
    }
  };

  // lib/ui_components/i18n/locales/en.js
  var en_default = {
    // ===== common/ =====
    /** BasicButton */
    basicButton: {
      delete: "Delete",
      confirm: "Confirm",
      yes: "Yes",
      cancel: "Cancel",
      no: "No",
      done: "Done",
      close: "Close",
      search: "Search",
      clear: "Clear",
      reset: "Reset",
      save: "Save",
      apply: "Apply",
      copy: "Copy",
      refresh: "Refresh",
      addRow: "Add Row",
      selectAll: "Select All",
      deselectAll: "Deselect All",
      back: "Back",
      next: "Next",
      prev: "Previous",
      expandAll: "Expand All",
      collapseAll: "Collapse All",
      confirmLabel: "OK",
      cancelLabel: "Cancel"
    },
    /** ActionButton */
    actionButton: {
      add: "Add",
      delete: "Delete",
      edit: "Edit",
      detail: "Detail",
      submit: "Submit",
      reject: "Reject",
      archive: "Archive",
      merge: "Merge",
      verify: "Verify",
      withdraw: "Withdraw",
      report: "Report",
      transfer: "Transfer",
      approve: "Approve",
      modify: "Modify",
      confirmMessage: "Are you sure you want to proceed?",
      confirmDelete: "Are you sure you want to delete?",
      confirmReject: "Are you sure you want to reject?"
    },
    /** AuthButton */
    authButton: {
      login: "Login",
      logout: "Logout",
      confirmLogout: "Are you sure you want to logout?"
    },
    /** EditorButton */
    editorButton: {
      bold: "Bold",
      italic: "Italic",
      underline: "Underline",
      strikethrough: "Strikethrough",
      subscript: "Subscript",
      superscript: "Superscript",
      heading1: "Heading 1",
      heading2: "Heading 2",
      heading3: "Heading 3",
      paragraph: "Paragraph",
      quote: "Quote",
      code: "Code",
      alignLeft: "Align Left",
      alignCenter: "Align Center",
      alignRight: "Align Right",
      alignJustify: "Justify",
      listBullet: "Bullet List",
      listNumber: "Numbered List",
      indent: "Indent",
      outdent: "Outdent",
      undo: "Undo",
      redo: "Redo",
      link: "Link",
      image: "Image",
      table: "Table",
      line: "Horizontal Line",
      pageBreak: "Page Break",
      pen: "Pen",
      eraser: "Eraser",
      lineTool: "Line",
      highlighter: "Highlighter",
      rect: "Rectangle",
      circle: "Circle",
      arrow: "Arrow",
      text: "Text",
      select: "Select",
      measureDistance: "Measure Distance",
      measureArea: "Measure Area",
      coordinate: "Coordinate",
      exportPdf: "Export PDF",
      exportWord: "Export Word",
      exportMarkdown: "Export Markdown",
      exportPng: "Export PNG",
      exportJson: "Export JSON",
      search: "Search",
      replace: "Replace",
      fullscreen: "Fullscreen",
      clear: "Clear",
      clearAll: "Clear All",
      removeFormat: "Remove Format",
      copy: "Copy",
      paste: "Paste",
      cut: "Cut",
      toc: "Table of Contents",
      settings: "Settings",
      layers: "Layers",
      zoomIn: "Zoom In",
      zoomOut: "Zoom Out",
      insertDrawing: "Drawing",
      insertToc: "Table of Contents",
      header: "Header",
      footer: "Footer",
      pageNumber: "Page Number",
      margin: "Margin",
      generateToc: "Generate TOC"
    },
    /** Notification */
    notification: {
      success: "Success",
      error: "Error",
      warning: "Warning",
      info: "Info"
    },
    /** SimpleDialog */
    dialog: {
      alert: "Alert",
      confirm: "Confirm",
      confirmBtn: "OK",
      cancelBtn: "Cancel"
    },
    /** Pagination */
    pagination: {
      prev: "Previous",
      next: "Next",
      first: "First Page",
      last: "Last Page",
      totalPrefix: "",
      totalSuffix: " records",
      perPage: " / page",
      goTo: "Go to",
      page: "",
      jump: "Go"
    },
    /** TreeList (lazy loading) */
    treeList: {
      loading: "Loading...",
      loadError: "Failed to load child items",
      retry: "Retry",
      retryLabel: "Retry loading child items of {label}"
    },
    /** LoadingSpinner */
    loadingSpinner: {
      text: "Loading..."
    },
    /** Breadcrumb */
    breadcrumb: {
      home: "Home"
    },
    /** Upload / Download */
    upload: {
      dragHint: "Drag files here or click to upload",
      uploading: "Uploading {percent}%",
      success: "Upload successful",
      error: "Upload failed",
      maxSize: "File size exceeds the limit ({max})",
      maxCount: "Maximum {max} files allowed",
      uploadLabel: "Upload {label}",
      uploadAriaLabel: "Upload {label} file",
      securityPathTraversal: 'Security alert: File name "{name}" contains invalid characters (path traversal risk).',
      fileTooLarge: 'File "{name}" exceeds size limit (max {max}).',
      formatMismatch: `Security alert: File "{name}" content does not match expected format.
Please ensure you upload the correct file type.`,
      encodingUtf16LE: `Encoding error: File "{name}" uses UTF-16 LE encoding.
Please save as UTF-8.`,
      encodingUtf16BE: `Encoding error: File "{name}" uses UTF-16 BE encoding.
Please save as UTF-8.`,
      encodingInvalid: `Encoding error: File "{name}" is not valid UTF-8.
Please ensure the file is saved in UTF-8 format.`
    },
    download: {
      downloading: "Downloading...",
      success: "Download successful",
      error: "Download failed",
      downloadLabel: "Download {label}",
      downloadAriaLabel: "Download {label} file"
    },
    // ===== form/ =====
    /** DatePicker */
    datePicker: {
      placeholder: "Select date",
      weekdays: {
        sun: "Sun",
        mon: "Mon",
        tue: "Tue",
        wed: "Wed",
        thu: "Thu",
        fri: "Fri",
        sat: "Sat"
      },
      rocYear: "ROC Year {year}"
    },
    /** TimePicker */
    timePicker: {
      placeholder: "Select time",
      hour: "Hour",
      minute: "Minute",
      confirm: "OK"
    },
    /** Dropdown */
    dropdown: {
      placeholder: "Select",
      emptyText: "No matching items"
    },
    /** MultiSelectDropdown */
    multiSelect: {
      placeholder: "Select",
      emptyText: "No matching items",
      modalTitle: "Select Items",
      expandAll: "Expand all options",
      searchPlaceholder: "Search options...",
      selectAll: "Select All",
      deselectAll: "Deselect All",
      cancel: "Cancel",
      confirm: "OK",
      selectedCount: "{count}{max} selected"
    },
    /** SearchForm */
    searchForm: {
      searchText: "Search",
      resetText: "Reset",
      expand: "Expand ▼",
      collapse: "Collapse ▲",
      selectPlaceholder: "Select",
      datePlaceholder: "Select date",
      startDate: "Start Date",
      endDate: "End Date",
      dateSeparator: "to",
      requiredError: "This field is required"
    },
    // ===== layout/ =====
    /** DataTable */
    textArea: {
      sizingFixedTitle: "Fixed at {rows} rows with a scrollbar; click to grow with content",
      sizingAutoTitle: "Grows with content beyond {rows} rows; click to return to {rows} fixed rows"
    },
    dataTable: {
      rowsPerPage: "Rows per page:",
      displayRows: "Total",
      noMatch: "No matching records",
      selectedUnit: "rows",
      searchPlaceholder: "Filter loaded results",
      searchResultCount: "Showing {count} of {total}",
      searchButtonLabel: "Apply filter",
      firstPage: "First Page",
      prevPage: "Previous",
      nextPage: "Next",
      lastPage: "Last Page",
      serverSearchPlaceholder: "Search",
      serverResultCount: "{total} rows",
      loading: "Loading…",
      loadError: "Failed to load data",
      retry: "Retry",
      columnToggle: "Columns",
      columnMenuLabel: "Show columns",
      expandColumn: "Details",
      toggleRowDetails: "Row details"
    },
    /** DynamicDetailRenderer */
    dynamicDetail: {
      action: "Action",
      actions: "Actions",
      attachments: "Attachments",
      history: "History",
      media: "Media",
      subtable: "Detail table",
      source: "Source",
      tableName: "Table",
      tablePk: "Primary key",
      emptyTable: "No records",
      emptyValue: "-"
    },
    /** BasePanel */
    basePanel: {
      close: "Close"
    },
    /** ModalPanel */
    modalPanel: {
      confirmTitle: "Confirm",
      alertTitle: "Alert",
      promptTitle: "Input",
      confirmText: "Confirm",
      cancelText: "Cancel",
      okText: "OK"
    },
    /** Progress (segment mode) */
    progress: {
      segmentSummary: "{label}: {percent}%",
      segmentSeparator: ", ",
      segmentFallbackLabel: "Segment {index}",
      noSegments: "No data",
      legendValue: "{value} ({percent}%)"
    },
    /** PhotoWall */
    photoWall: {
      downloadSelected: "Download Selected ({count})",
      packing: "Packing...",
      packError: "Packing failed, please retry",
      deleteConfirmTitle: "Delete Confirmation",
      deleteConfirmMessage: "Are you sure you want to delete this photo?",
      confirmBtn: "OK",
      cancelBtn: "Cancel",
      doubleConfirmTitle: "Confirm Again",
      doubleConfirmMessage: 'Type "yes" to confirm deletion:',
      doubleConfirmPlaceholder: "yes",
      doubleConfirmBtn: "Confirm Delete",
      doubleConfirmKeyword: "yes"
    },
    /** DocumentWall */
    documentWall: {
      downloadSelected: "Download Selected ({count})",
      packing: "Packing...",
      packError: "Download packing failed",
      noDescription: "None",
      descriptionPrefix: "Description: ",
      editBtn: "Edit",
      descBtn: "Description",
      downloadBtn: "Download",
      deleteConfirmTitle: "Delete Confirmation",
      deleteConfirmMessage: 'Are you sure you want to delete "{title}"?',
      confirmBtn: "OK",
      cancelBtn: "Cancel",
      doubleConfirmTitle: "Confirm Again",
      doubleConfirmMessage: 'Type "yes" to confirm deletion:',
      doubleConfirmPlaceholder: "yes",
      doubleConfirmBtn: "Confirm Delete",
      doubleConfirmKeyword: "yes"
    },
    /** InfoPanel */
    infoPanel: {
      untitledPanel: "Untitled Panel",
      chartPlaceholder: "Chart Area"
    },
    /** SideMenu */
    sideMenu: {
      expand: "Expand Menu",
      collapse: "Collapse Menu"
    },
    /** WorkflowPanel */
    workflowPanel: {
      currentBadge: "Current",
      pending: "Pending",
      nextStageHint: "(To do)"
    },
    // ===== input/ =====
    /** AddressInput */
    addressInput: {
      cityLabel: "City / County",
      cityPlaceholder: "Select city",
      districtLabel: "District",
      districtPlaceholder: "Select district",
      detailLabel: "Address",
      detailPlaceholder: "Enter street address"
    },
    /** AddressListInput */
    addressListInput: {
      title: "Address List",
      addButton: "Add Address"
    },
    /** DateTimeInput */
    dateTimeInput: {
      dateLabel: "Date",
      timeLabel: "Time"
    },
    /** PersonInfoList */
    personInfoList: {
      title: "Personal Information",
      addButton: "Add Person",
      nameLabel: "Name",
      namePlaceholder: "Enter name",
      genderLabel: "Gender",
      genderOptions: { male: "Male", female: "Female", other: "Other" },
      ageLabel: "Age",
      idLabel: "ID Number",
      idPlaceholder: "Enter ID number",
      otherIdLabel: "Other ID"
    },
    /** OrganizationInput */
    organizationInput: {
      level1Label: "Level 1",
      level2Label: "Level 2",
      level3Label: "Level 3",
      level4Label: "Level 4",
      placeholder: "Select"
    },
    /** StudentInput */
    studentInput: {
      checkboxLabel: "Currently enrolled",
      statusLabel: "Student Status",
      schoolLabel: "School Name",
      schoolPlaceholder: "Enter school name"
    },
    /** ListInput */
    listInput: {
      addButton: "Add Item",
      csvTemplate: "Download CSV Template",
      dragToSort: "Drag to reorder",
      moveUp: "Move Up",
      moveDown: "Move Down",
      removeItem: "Remove Item",
      selectPlaceholder: "Select"
    },
    /** SocialMediaList */
    socialMediaList: {
      title: "Social Media",
      addButton: "Add Account",
      placeholder: "Enter ID or link",
      other: "Other"
    },
    /** PhoneListInput */
    phoneListInput: {
      title: "Phone List",
      addButton: "Add Phone",
      placeholder: "Enter phone number",
      types: {
        mobile: "Mobile",
        landline: "Landline",
        company: "Office",
        fax: "Fax"
      }
    },
    /** ChainedInput */
    chainedInput: {
      placeholder: "Select",
      checkboxYes: "Yes",
      loading: "Loading...",
      noOptions: "No options",
      loadError: "Failed to load"
    },
    // ===== viz/ =====
    /** DrawingBoard */
    drawingBoard: {
      pen: "Pen",
      eraser: "Eraser",
      line: "Line",
      highlighter: "Highlighter",
      clear: "Clear",
      exportPng: "Export PNG",
      colorLabel: "Color:",
      thicknessLabel: "Thickness:",
      opacityLabel: "Opacity:"
    },
    /** WebPainter */
    webPainter: {
      layerManage: "📜 Layer Manager",
      layerNameLabel: "Layer name:",
      defaultLayerName: "Layer {n}",
      confirmDeleteLayer: "Delete layer [{name}]? All annotations in this layer will also be deleted.",
      uploadBg: "Upload Background",
      deleteBtn: "Delete",
      confirmClearAll: "Clear all annotations?",
      fontSizeLabel: "Font size:",
      fontFamilyLabel: "Font:",
      fontMsJhengHei: "Microsoft JhengHei",
      fontMingLiU: "MingLiU",
      textColorLabel: "Text color",
      strokeColorLabel: "Stroke color",
      fillColorLabel: "Fill color",
      strokeWidthLabel: "Stroke width:",
      promptText: "Enter text:",
      promptPin: "Enter pin annotation text:",
      editTextTitle: "Edit text:",
      exportFilename: "map-editor-",
      exportSuccess: "✅ PNG exported (with metadata)",
      metadataLabel: "📊 Metadata:",
      invalidFormat: "Invalid data format",
      unnamed: "Unnamed",
      defaultLayer: "Default Layer",
      loadFailed: "Load failed (Security Check Failed):",
      configFilename: "map-config-",
      loadPngSuccess: "✅ PNG and metadata loaded",
      restoreFailed: "Failed to restore PNG metadata, annotations only",
      pngNoMeta: "ℹ️ PNG has no metadata",
      loadImageFailed: "Failed to load image",
      readFileFailed: "Failed to read file",
      parseMetaFailed: "Failed to parse metadata:",
      applyCrop: "✅ Apply Crop",
      cancelCrop: "❌ Cancel",
      selectTool: "Select",
      textTool: "Text",
      pinTool: "Pin",
      penTool: "Pen",
      rectTool: "Rectangle",
      circleTool: "Circle",
      lineTool: "Line",
      arrowTool: "Arrow",
      clearAllBtn: "🧹 Clear All",
      exportPngBtn: "💾 Export PNG",
      saveJsonBtn: "📄 Save JSON",
      layerBtn: "📜 Layers"
    },
    /** HierarchyChart */
    hierarchyChart: {
      orgSuffix: "Organization"
    },
    /** RelationChart */
    relationChart: {
      hoverTooltip: "Show details (Hover)"
    },
    /** CanvasChart — accessible data table (accessibleTable) */
    canvasChart: {
      tableCaption: "Chart data",
      empty: "No data",
      truncated: "Rows not shown: {count}",
      category: "Category",
      series: "Series {index}",
      name: "Name",
      value: "Value",
      percent: "Percentage",
      row: "Row",
      column: "Column",
      source: "Source",
      target: "Target",
      from: "From",
      to: "To",
      weight: "Weight",
      path: "Path",
      description: "Description",
      group: "Group",
      start: "Start",
      end: "End",
      index: "Index",
      xValue: "X value",
      yValue: "Y value",
      size: "Size"
    },
    // ===== editor/ =====
    /** WebTextEditor */
    webTextEditor: {
      placeholder: "Type here...",
      pageBreakLine: "--- Page Break (printed page break here) ---",
      headerArea: "Header Area",
      footerArea: "Footer Area",
      tabCommon: "Home",
      tabInsert: "Insert",
      tabLayout: "Layout",
      marginNarrow: "Margin (Narrow)",
      marginNormal: "Margin (Normal)",
      marginWide: "Margin (Wide)",
      tabTools: "Tools",
      insertImage: "Insert Image",
      lineSpacing: "Line Spacing",
      lineSpacingLabel: "Spacing {label}",
      promptLink: "Enter link URL:",
      imageOnly: "Only image files are allowed",
      defaultDrawingLayer: "Default Layer",
      clickEditDrawing: "Click to edit image/drawing",
      clickEditIllustration: "Click to edit illustration",
      drawingMode: "🎨 Drawing Board Edit Mode",
      cancelBtn: "Cancel",
      doneBtn: "✅ Done & Update",
      updateFailed: "Update failed, check console",
      promptRows: "Enter number of rows (1-20):",
      promptCols: "Enter number of columns (1-10):",
      headerCell: "Header {n}",
      bodyCell: "Cell",
      fontFamily: "Font",
      fontSize: "Font size (px)",
      bold: "Bold",
      italic: "Italic",
      underline: "Underline",
      convertToLink: "Convert to link",
      unsafeLink: "Link contains unsafe content",
      clearFormat: "Clear Format",
      editContent: "Edit Content",
      alignLeft: "Left",
      alignCenter: "Center",
      alignRight: "Right",
      alignFull: "Full Width",
      addRow: "Add Row",
      addCol: "Add Column",
      deleteRow: "Delete Row",
      deleteCol: "Delete Column",
      deleteTable: "Delete Table",
      confirmDeleteTable: "Delete the entire table?",
      newCell: "New Cell",
      newHeader: "New Header",
      keepOneRow: "At least one row must be kept",
      autoSaved: "Auto-saved at {time}",
      headerPlaceholder: "Enter header content...",
      footerPlaceholder: "Enter footer content...",
      pageIndicator: "Page {n}",
      confirmClearAll: "Clear all document content? This action cannot be undone.",
      searchPlaceholder: "Search text...",
      prevMatch: "Previous",
      nextMatch: "Next",
      replacePlaceholder: "Replace with...",
      matchCount: "{count} results",
      replacedCount: "Replaced {count}",
      printError: "Cannot open print window, check browser popup settings",
      noHeadings: "No headings (H1-H6) found in document",
      noHeadingsForToc: "No headings found, cannot generate table of contents",
      tocInserted: "Table of contents inserted at document beginning",
      draftFound: "Auto-saved draft found ({time}), restore?"
    },
    // ===== social/ =====
    /** FeedCard */
    feedCard: {
      justNow: "Just now",
      minutesAgo: "{n} minutes ago",
      hoursAgo: "{n} hours ago",
      daysAgo: "{n} days ago",
      imageAlt: "Image {n}",
      showMore: "...Show more",
      relatedCount: "👥 {count} related people",
      viewDetail: "View details →"
    },
    /** Timeline */
    timeline: {
      emptyText: "No activity records",
      monthGroup: "{month} {year}",
      unknownTime: "Unknown time"
    },
    /** OSMMapEditor */
    osmMapEditor: {
      toggleMap: "Map",
      mapTitle: "OpenStreetMap",
      close: "Close",
      captureMap: "Capture Map",
      captureHint: "Capture Area",
      captureSuccess: "Map captured successfully",
      captureFailed: "Capture failed",
      mapNotReady: "Map not loaded yet",
      mapInitError: "Map initialization failed",
      hintDrag: "Drag to adjust position",
      hintZoom: "Scroll to zoom",
      hintCapture: "Capture frame content",
      hintMeasure: "Use toolbar to measure",
      latitude: "Lat",
      longitude: "Lng",
      coordDD: "DD (Decimal)",
      coordDMS: "DMS",
      compass: "Compass — Click to reset",
      distanceHint: "Click to add points, double-click to finish",
      areaHint: "Click to add vertices, double-click to close",
      totalDistance: "Total Distance",
      area: "Area",
      distanceResult: "Distance Result",
      areaResult: "Area Result",
      pointCount: "Points",
      vertexCount: "Vertices",
      needTwoPoints: "Need at least 2 points",
      needThreePoints: "Need at least 3 points",
      needMorePoints: "Keep clicking (min 3 points)",
      exportGeoJSON: "Export GeoJSON",
      importGeoJSON: "Import GeoJSON",
      exportSuccess: "Exported {count} features",
      importSuccess: "Imported {count} features",
      importFailed: "Import failed",
      openMapFirst: "Please open the map first",
      switchLayer: "Switch Layer",
      meters: "m",
      kilometers: "km",
      squareMeters: "m²",
      hectares: "ha",
      squareKilometers: "km²"
    }
  };

  // lib/ui_components/i18n/index.js
  var Locale = {
    /** 目前語言 */
    _lang: "zh-TW",
    /** 語系資料 { 'zh-TW': { namespace: { key: value } }, 'en': { ... } } */
    _strings: {
      "zh-TW": zh_TW_default,
      en: en_default
    },
    /**
     * 設定全域語言
     * @param {string} lang - 語言代碼，如 'zh-TW', 'en'
     */
    setLang(lang) {
      this._strings[lang] || lang === this._lang ? (this._lang = lang, typeof window < "u" && window.dispatchEvent(new CustomEvent("locale-changed", { detail: { lang } }))) : console.warn(`[Locale] 語系 "${lang}" 尚未註冊`);
    },
    /**
     * 取得目前語言
     * @returns {string}
     */
    getLang() {
      return this._lang;
    },
    /**
     * 取得所有已註冊的語言代碼
     * @returns {string[]}
     */
    getAvailableLangs() {
      return Object.keys(this._strings);
    },
    /**
     * 註冊語系包（可局部或整包）
     * @param {string} lang - 語言代碼
     * @param {string|object} nsOrStrings - 命名空間字串，或整個語系物件
     * @param {object} [strings] - 該命名空間下的字串物件（當第二參數為命名空間時）
     */
    register(lang, nsOrStrings, strings) {
      this._strings[lang] || (this._strings[lang] = {}), typeof nsOrStrings == "string" && strings ? this._strings[lang][nsOrStrings] = this._deepMerge(
        this._strings[lang][nsOrStrings] || {},
        strings
      ) : typeof nsOrStrings == "object" && (this._strings[lang] = this._deepMerge(this._strings[lang], nsOrStrings));
    },
    /**
     * 取得翻譯字串
     * @param {string} path - 點分隔路徑，如 'dropdown.placeholder'
     * @param {object} [params] - 插值參數，如 { count: 3 }
     * @param {string} [lang] - 指定語言（預設使用全域語言）
     * @returns {string}
     */
    t(path, params, lang) {
      let targetLang = lang || this._lang, keys = path.split("."), value = this._strings[targetLang];
      for (let key of keys) {
        if (value == null || typeof value != "object") {
          value = null;
          break;
        }
        value = value[key];
      }
      if (value == null && targetLang !== "zh-TW") {
        value = this._strings["zh-TW"];
        for (let key of keys) {
          if (value == null || typeof value != "object") {
            value = null;
            break;
          }
          value = value[key];
        }
      }
      return value == null ? path : typeof value != "string" ? value : params ? value.replace(
        /\{(\w+)\}/g,
        (_, k) => params[k] !== void 0 ? params[k] : `{${k}}`
      ) : value;
    },
    /**
     * 取得元件的完整字串物件（合併預設 + 使用者覆寫）
     * @param {string} namespace - 元件命名空間，如 'dropdown'
     * @param {object} [overrides] - 使用者覆寫的字串物件
     * @param {string} [lang] - 指定語言
     * @returns {object} 合併後的字串物件
     */
    getComponentStrings(namespace, overrides, lang) {
      let targetLang = lang || this._lang, base2 = this._strings[targetLang] && this._strings[targetLang][namespace] || {}, fallback = this._strings["zh-TW"] && this._strings["zh-TW"][namespace] || {}, merged = this._deepMerge(this._deepMerge({}, fallback), base2);
      return overrides && typeof overrides == "object" ? this._deepMerge(merged, overrides) : merged;
    },
    /**
     * 深層合併物件
     * @private
     */
    _deepMerge(target, source) {
      let result = Object.assign({}, target);
      for (let key of Object.keys(source))
        source[key] && typeof source[key] == "object" && !Array.isArray(source[key]) && target[key] && typeof target[key] == "object" && !Array.isArray(target[key]) ? result[key] = this._deepMerge(target[key], source[key]) : result[key] = source[key];
      return result;
    }
  }, i18n_default = Locale;

  // lib/ui_components/utils/theme-bus.js
  var subs = /* @__PURE__ */ new Set(), scheduled = !1, observer = null;
  function ensureObserver() {
    observer || typeof MutationObserver > "u" || typeof document > "u" || (observer = new MutationObserver(() => schedule()), observer.observe(document.documentElement, {
      attributes: !0,
      attributeFilter: ["data-theme", "style", "class"]
    }));
  }
  function schedule() {
    scheduled || typeof requestAnimationFrame > "u" || (scheduled = !0, requestAnimationFrame(() => {
      scheduled = !1;
      for (let fn of subs)
        try {
          fn();
        } catch (e) {
          console.error("[theme-bus] 訂閱者拋錯:", e);
        }
    }));
  }
  function onThemeChange(fn) {
    return ensureObserver(), subs.add(fn), () => subs.delete(fn);
  }
  function resolveTokens(names, el = document.documentElement) {
    let cs = getComputedStyle(el), out = {};
    for (let n2 of names) out[n2] = cs.getPropertyValue(n2).trim();
    return out;
  }
  var FALLBACK_PAINT = "#888888";

  // lib/ui_components/common/Icon/Icon.js
  var PATHS = {
    add: "M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z",
    "add-circle": "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11h-4v4h-2v-4H7v-2h4V7h2v4h4v2z",
    "remove-circle": "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm5 11H7v-2h10v2z",
    edit: "M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04c.39-.39.39-1.02 0-1.41l-2.34-2.34c-.39-.39-1.02-.39-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z",
    delete: "M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z",
    search: "M15.5 14h-.79l-.28-.27C15.41 12.59 16 11.11 16 9.5 16 5.91 13.09 3 9.5 3S3 5.91 3 9.5 5.91 16 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z",
    save: "M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7l-4-4zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3zm3-10H5V5h10v4z",
    close: "M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z",
    check: "M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z",
    "done-all": "M18 7l-1.41-1.41-6.34 6.34 1.41 1.41L18 7zm4.24-1.41L11.66 16.17 7.48 12l-1.41 1.41L11.66 19l12-12-1.42-1.41zM.41 13.41L6 19l1.41-1.41L1.83 12 .41 13.41z",
    warning: "M1 21h22L12 2 1 21zm12-3h-2v-2h2v2zm0-4h-2v-4h2v4z",
    error: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z",
    info: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z",
    download: "M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z",
    "cloud-download": "M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z",
    upload: "M9 16h6v-6h4l-7-7-7 7h4zm-4 2h14v2H5z",
    "cloud-upload": "M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM14 13v4h-4v-4H7l5-5 5 5h-3z",
    print: "M19 8H5c-1.66 0-3 1.34-3 3v6h4v4h12v-4h4v-6c0-1.66-1.34-3-3-3zm-3 11H8v-5h8v5zm3-7c-.55 0-1-.45-1-1s.45-1 1-1 1 .45 1 1-.45 1-1 1zm-1-9H6v4h12V3z",
    refresh: "M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z",
    "arrow-back": "M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z",
    "arrow-forward": "M12 4l-1.41 1.41L16.17 11H4v2h12.17l-5.58 5.59L12 20l8-8z",
    "chevron-left": "M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z",
    "chevron-right": "M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z",
    "chevron-up": "M12 8l-6 6 1.41 1.41L12 10.83l4.59 4.58L18 14z",
    "chevron-down": "M16.59 8.59L12 13.17 7.41 8.59 6 10l6 6 6-6z",
    calendar: "M17 12h-5v5h5v-5zM16 1v2H8V1H6v2H5c-1.11 0-1.99.9-1.99 2L3 19c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2h-1V1h-2zm3 18H5V8h14v11z",
    clock: "M11.99 2C6.47 2 2 6.48 2 12s4.47 10 9.99 10C17.52 22 22 17.52 22 12S17.52 2 11.99 2zM12 20c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z",
    person: "M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z",
    "account-circle": "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z",
    people: "M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z",
    file: "M6 2c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6H6zm7 7V3.5L18.5 9H13z",
    folder: "M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z",
    attachment: "M16.5 6v11.5c0 2.21-1.79 4-4 4s-4-1.79-4-4V5c0-1.38 1.12-2.5 2.5-2.5s2.5 1.12 2.5 2.5v10.5c0 .55-.45 1-1 1s-1-.45-1-1V6H10v9.5c0 1.38 1.12 2.5 2.5 2.5s2.5-1.12 2.5-2.5V5c0-2.21-1.79-4-4-4S7 2.79 7 5v12.5c0 3.04 2.46 5.5 5.5 5.5s5.5-2.46 5.5-5.5V6h-1.5z",
    "add-comment": "M22 4c0-1.1-.9-2-2-2H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h14l4 4V4zm-5 7h-4v4h-2v-4H7V9h4V5h2v4h4v2z",
    notes: "M3 18h12v-2H3v2zM3 6v2h18V6H3zm0 7h18v-2H3v2z",
    queue: "M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm-1 9h-4v4h-2v-4H9V9h4V5h2v4h4v2z",
    visibility: "M12 4.5C7 4.5 2.73 7.61 1 12c1.73 4.39 6 7.5 11 7.5s9.27-3.11 11-7.5c-1.73-4.39-6-7.5-11-7.5zM12 17c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5zm0-8c-1.66 0-3 1.34-3 3s1.34 3 3 3 3-1.34 3-3-1.34-3-3-3z",
    lock: "M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z",
    home: "M10 20v-6h4v6h5v-8h3L12 3 2 12h3v8z",
    menu: "M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z",
    "more-vert": "M12 8c1.1 0 2-.9 2-2s-.9-2-2-2-2 .9-2 2 .9 2 2 2zm0 2c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2zm0 6c-1.1 0-2 .9-2 2s.9 2 2 2 2-.9 2-2-.9-2-2-2z",
    filter: "M10 18h4v-2h-4v2zM3 6v2h18V6H3zm3 7h12v-2H6v2z",
    sort: "M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z",
    star: "M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z",
    phone: "M6.62 10.79c1.44 2.83 3.76 5.14 6.59 6.59l2.2-2.2c.27-.27.67-.36 1.02-.24 1.12.37 2.33.57 3.57.57.55 0 1 .45 1 1V20c0 .55-.45 1-1 1-9.39 0-17-7.61-17-17 0-.55.45-1 1-1h3.5c.55 0 1 .45 1 1 0 1.25.2 2.45.57 3.57.11.35.03.74-.25 1.02l-2.2 2.2z",
    chat: "M20 2H4c-1.1 0-2 .9-2 2v18l4-4h14c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zM6 9h12v2H6V9zm8 5H6v-2h8v2zm4-6H6V6h12v2z",
    "account-balance": "M4 10v7h3v-7H4zm6 0v7h3v-7h-3zM2 22h19v-3H2v3zm14-12v7h3v-7h-3zm-4.5-9L2 6v2h19V6L11.5 1z",
    "home-work": "M12 7V3H2v18h20V7H12zM6 19H4v-2h2v2zm0-4H4v-2h2v2zm0-4H4V9h2v2zm0-4H4V5h2v2zm14 12h-8V9h8v10zm-2-8h-4v2h4v-2zm0 4h-4v2h4v-2z",
    "directions-car": "M18.92 6.01A1.5 1.5 0 0017.5 5h-11c-.66 0-1.21.42-1.42 1.01L3 12v8c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-1h12v1c0 .55.45 1 1 1h1c.55 0 1-.45 1-1v-8l-2.08-5.99zM6.5 16A1.5 1.5 0 116.5 13a1.5 1.5 0 010 3zm11 0a1.5 1.5 0 111.5-1.5 1.5 1.5 0 01-1.5 1.5zM5 11l1.5-4.5h11L19 11H5z",
    mail: "M20 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm0 4l-8 5-8-5V6l8 5 8-5v2z",
    place: "M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5c-1.38 0-2.5-1.12-2.5-2.5s1.12-2.5 2.5-2.5 2.5 1.12 2.5 2.5-1.12 2.5-2.5 2.5z",
    "bar-chart": "M5 9.2h3V19H5zM10.6 5h2.8v14h-2.8zm5.6 8H19v6h-2.8z",
    settings: "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58c.18-.14.23-.41.12-.61l-1.92-3.32c-.12-.22-.37-.29-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54c-.04-.24-.24-.41-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58c-.18.14-.23.41-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z",
    logout: "M17 7l-1.41 1.41L18.17 11H8v2h10.17l-2.58 2.58L17 17l5-5zM4 5h8V3H4c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h8v-2H4V5z",
    help: "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 17h-2v-2h2v2zm2.07-7.75l-.9.92C13.45 12.9 13 13.5 13 15h-2v-.5c0-1.1.45-2.1 1.17-2.83l1.24-1.26c.37-.36.59-.86.59-1.41 0-1.1-.9-2-2-2s-2 .9-2 2H8c0-2.21 1.79-4 4-4s4 1.79 4 4c0 .88-.36 1.68-.93 2.25z",
    flag: "M14.4 6L14 4H5v17h2v-7h5.6l.4 2h7V6z",
    domain: "M12 7V3H2v18h20V7H12zM6 19H4v-2h2v2zm0-4H4v-2h2v2zm0-4H4V9h2v2zm0-4H4V5h2v2zm4 12H8v-2h2v2zm0-4H8v-2h2v2zm0-4H8V9h2v2zm0-4H8V5h2v2zm10 12h-8v-2h2v-2h-2v-2h2v-2h-2V9h8v10zm-2-8h-2v2h2v-2zm0 4h-2v2h2v-2z",
    image: "M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z",
    camera: "M12 15.2c1.77 0 3.2-1.43 3.2-3.2s-1.43-3.2-3.2-3.2-3.2 1.43-3.2 3.2 1.43 3.2 3.2 3.2zM9 2L7.17 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2h-3.17L15 2H9zm3 15c-2.76 0-5-2.24-5-5s2.24-5 5-5 5 2.24 5 5-2.24 5-5 5z",
    "zoom-in": "M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 119.5 5a4.5 4.5 0 010 9zM10 7H9v2H7v1h2v2h1v-2h2V9h-2V7z",
    "zoom-out": "M15.5 14h-.79l-.28-.27A6.471 6.471 0 0016 9.5 6.5 6.5 0 109.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0A4.5 4.5 0 119.5 5a4.5 4.5 0 010 9zM7 9h5v1H7z",
    fullscreen: "M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z",
    "check-box-outline-blank": "M19 5v14H5V5h14m0-2H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2z",
    straighten: "M3 17v4h4v-2H5v-2h2v-2H5v-2h2v-2H5V9h2V7H3v10zm18-10h-8v4h2V9h2v2h2V9h2V7z",
    "format-bold": "M15.6 10.79c.97-.67 1.65-1.77 1.65-2.79 0-2.26-1.75-4-4-4H7v14h7.04c2.09 0 3.71-1.7 3.71-3.79 0-1.52-.86-2.82-2.15-3.42zM10 6.5h3c.83 0 1.5.67 1.5 1.5S13.83 9.5 13 9.5h-3v-3zm3.5 9H10v-3h3.5c.83 0 1.5.67 1.5 1.5s-.67 1.5-1.5 1.5z",
    "format-italic": "M10 4v3h2.21l-3.42 8H6v3h8v-3h-2.21l3.42-8H18V4z",
    "format-underlined": "M12 17c3.31 0 6-2.69 6-6V3h-2.5v8c0 1.93-1.57 3.5-3.5 3.5S8.5 12.93 8.5 11V3H6v8c0 3.31 2.69 6 6 6zM5 19v2h14v-2H5z",
    "strikethrough-s": "M10 19h4v-3h-4v3zM5 4v3h5v3h4V7h5V4H5zm-2 8v2h18v-2H3z",
    subscript: "M5 4h3.5l3.5 5 3.5-5H19l-5.25 7.5L19 19h-3.5L12 14l-3.5 5H5l5.25-7.5L5 4zm15 13h4v1.5h-2.5V20H24v1.5h-4V17z",
    superscript: "M5 5h3.5l3.5 5 3.5-5H19l-5.25 7.5L19 20h-3.5L12 15l-3.5 5H5l5.25-7.5L5 5zm15-3h4v1.5h-2.5V5H24v1.5h-4V2z",
    "format-size": "M9 4v3h5v12h3V7h5V4H9zM3 9v3h3v7h3v-7h3V9H3z",
    "format-paragraph": "M9 4v16h2v-6h2v6h2V6h2V4H9zm2 2h2v6h-2V6z",
    "format-quote": "M6 17h3l2-4V7H5v6h3l-2 4zm8 0h3l2-4V7h-6v6h3l-2 4z",
    code: "M9.4 16.6L4.8 12l4.6-4.6L8 6l-6 6 6 6 1.4-1.4zm5.2 0l4.6-4.6-4.6-4.6L16 6l6 6-6 6-1.4-1.4z",
    "format-align-left": "M3 18h14v-2H3v2zm0-4h18v-2H3v2zm0-4h14V8H3v2zm0-6v2h18V4H3z",
    "format-align-center": "M7 18h10v-2H7v2zm-4-4h18v-2H3v2zm4-4h10V8H7v2zM3 4v2h18V4H3z",
    "format-align-right": "M7 18h14v-2H7v2zm-4-4h18v-2H3v2zm4-4h14V8H7v2zM3 4v2h18V4H3z",
    "format-align-justify": "M3 18h18v-2H3v2zm0-4h18v-2H3v2zm0-4h18V8H3v2zm0-6v2h18V4H3z",
    "format-list-bulleted": "M4 10.5c.83 0 1.5-.67 1.5-1.5S4.83 7.5 4 7.5 2.5 8.17 2.5 9s.67 1.5 1.5 1.5zm0-6C4.83 4.5 5.5 3.83 5.5 3S4.83 1.5 4 1.5 2.5 2.17 2.5 3 3.17 4.5 4 4.5zm0 12c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5 1.5-.67 1.5-1.5-.67-1.5-1.5-1.5zM7 19h15v-2H7v2zm0-9h15V8H7v2zm0-8v2h15V2H7z",
    "format-list-numbered": "M2 17h2v.5H3v1h1v.5H2v1.5h3.5V16H2v1zm1.5-12H5V1H2v1.5h1.5V5zM2 8.5h2.1L2 11v1h3.5v-1.5H3.4L5.5 8V7H2v1.5zM7 19h15v-2H7v2zm0-9h15V8H7v2zm0-8v2h15V2H7z",
    "table-chart": "M10 10H5v4h5v-4zm0 6H5v4h5v-4zm0-12H5v4h5V4zm2 0v4h7V4h-7zm0 10h7v-4h-7v4zm0 6h7v-4h-7v4zM3 2h18v20H3V2z",
    "horizontal-rule": "M4 11h16v2H4z",
    "insert-page-break": "M4 18h16v2H4v-2zm0-5h5v2H4v-2zm7 0h2v2h-2v-2zm4 0h5v2h-5v-2zM4 4h16v7H4V4z",
    title: "M5 4v3h5.5v12h3V7H19V4z",
    "touch-app": "M9 11.24V7.5a2.5 2.5 0 115 0v3.74a4.5 4.5 0 10-5 0zm9.84 1.63l-4.54-2.26c-.26-.13-.55-.2-.85-.2H13V7.5a1.5 1.5 0 00-3 0v8.55l-2.47-.52a1.25 1.25 0 00-1.17.38l-.66.67 4.57 4.57c.56.55 1.31.85 2.09.85h4.91c1.22 0 2.3-.74 2.75-1.88l1.37-3.43a3 3 0 00-1.55-3.82z",
    "content-copy": "M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z",
    "content-paste": "M19 4h-4.18C14.4 2.84 13.3 2 12 2s-2.4.84-2.82 2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V6c0-1.1-.9-2-2-2zm-7 0c.55 0 1 .45 1 1s-.45 1-1 1-1-.45-1-1 .45-1 1-1zm7 16H5V6h2v3h10V6h2v14z",
    "content-cut": "M9.64 7.64c.23-.5.36-1.06.36-1.64a4 4 0 10-4 4c.58 0 1.14-.13 1.64-.36L10 12l-2.36 2.36A4 4 0 106 22a4 4 0 004-4c0-.58-.13-1.14-.36-1.64L12 14l7 7h3v-1L9.64 7.64zM6 8a2 2 0 110-4 2 2 0 010 4zm0 12a2 2 0 110-4 2 2 0 010 4zm6-7a1 1 0 110-2 1 1 0 010 2zm7-10L13 9l2 2 7-7V3h-3z",
    toc: "M3 9h2V7H3v2zm0 4h2v-2H3v2zm0 4h2v-2H3v2zm4 0h14v-2H7v2zm0-4h14v-2H7v2zm0-6v2h14V7H7z",
    layers: "M12 2L1 9l11 7 9-5.73V17h2V9L12 2zm0 11.65L5.74 9.67 12 5.69l6.26 3.98L12 13.65zM3 15l9 5.73L18.74 16.44l-1.9-1.21L12 18.31l-7.1-4.52L3 15z",
    "vertical-align-top": "M8 11h3v10h2V11h3l-4-4-4 4zM5 3v2h14V3H5z",
    "vertical-align-bottom": "M16 13h-3V3h-2v10H8l4 4 4-4zM5 19v2h14v-2H5z",
    "format-clear": "M3.27 5L2 6.27l6.97 6.97L6.5 19h3l1.58-3.68L16.73 21 18 19.73 3.27 5zM6 4v2h4.85l1.55 1.55L15.11 6H18V4H6z",
    "select-all": "M3 5h2V3H3v2zm0 8h2v-2H3v2zm4 8h2v-2H7v2zM3 9h2V7H3v2zm10-6h-2v2h2V3zm6 0v2h2V3h-2zM5 21v-2H3v2h2zm-2-4h2v-2H3v2zM9 3H7v2h2V3zm2 18h2v-2h-2v2zm8-8h2v-2h-2v2zm0 8h2v-2h-2v2zm0-12h2V7h-2v2zm0 8h2v-2h-2v2zm-4 4h2v-2h-2v2zm0-16h2V3h-2v2zM7 17h10V7H7v10zm2-8h6v6H9V9z",
    "deselect-all": "M4.27 3L3 4.27 5.73 7H3v2h2V7.27l2 2V17h7.73l2 2H15v2h2v-1.27L19.27 22 20.54 20.73 4.27 3zM9 15v-3.73L12.73 15H9zM19 17h2v-2h-2v2zm0-4h2v-2h-2v2zm0-4h2V7h-2v2zm0-4v2h2V5h-2zM7 3H5v2h2V3zm4 0H9v2h2V3zm4 0h-2v2h2V3zm-4 18h2v-2h-2v2zm-4 0h2v-2H7v2zm-4 0h2v-2H3v2zm0-4h2v-2H3v2zm0-4h2v-2H3v2z",
    "add-row": "M3 3h18v14H3V3zm2 2v4h14V5H5zm0 6v4h14v-4H5zm8 8h3v-3h2v3h3v2h-3v3h-2v-3h-3v-2z",
    "sort-none": "M3 18h6v-2H3v2zM3 6v2h18V6H3zm0 7h12v-2H3v2z",
    "sort-desc": "M3 18h18v-2H3v2zm0-5h12v-2H3v2zm0-5h6V6H3v2z",
    "sort-asc": "M3 18h6v-2H3v2zm0-5h12v-2H3v2zm0-5h18V6H3v2z",
    "triangle-right": "M8 5v14l11-7z",
    "caret-right": "M9 18l6-6-6-6v12z",
    send: "M2.01 21L23 12 2.01 3 2 10l15 2-15 2z",
    "play-arrow": "M8 5v14l11-7z",
    "music-note": "M12 3v10.55A4 4 0 1014 17V7h4V3h-6z"
  }, SIZE_ALIAS = {
    sm: 16,
    md: 20,
    lg: 24,
    small: 16,
    medium: 20,
    large: 24
  };
  function normalizeSize(size) {
    if (typeof size == "number" && Number.isFinite(size) && size > 0) return size;
    if (typeof size == "string") {
      if (SIZE_ALIAS[size]) return SIZE_ALIAS[size];
      let parsed = Number.parseFloat(size);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return 20;
  }
  var CONNECTION_PROBE_TAG = "b4a-icon-connection";
  function createConnectionProbe(icon) {
    let registry = globalThis.customElements, ElementBase = globalThis.HTMLElement;
    if (!registry || !ElementBase) return null;
    try {
      registry.get(CONNECTION_PROBE_TAG) || registry.define(CONNECTION_PROBE_TAG, class extends ElementBase {
        connectedCallback() {
          this._iconInstance?._handleConnected();
        }
      });
      let probe = document.createElement(CONNECTION_PROBE_TAG);
      return probe.style.display = "none", probe.setAttribute("aria-hidden", "true"), probe._iconInstance = icon, probe;
    } catch {
      return null;
    }
  }
  var Icon = class {
    /**
     * @param {Object} options
     * @param {string} options.name - 圖示名稱(見 Icon.names())
     * @param {number} options.size - 邊長 px(預設 20)
     * @param {string} options.color - CSS 顏色(預設 currentColor,可用 var(--cl-*))
     * @param {string} options.title - 無障礙標題/tooltip
     * @param {boolean} options.spin - 是否旋轉(loading/refresh 用)
     * @param {Function} options.onClick - 點擊回呼(有給則自帶 button 語意)
     */
    constructor(options = {}) {
      this.options = {
        name: "info",
        size: 20,
        color: "currentColor",
        title: "",
        spin: !1,
        onClick: null,
        pathData: null,
        glyph: null,
        ...options
      }, this.options.size = normalizeSize(this.options.size), this.options.label && !this.options.title && (this.options.title = this.options.label), this._animation = null, this._offTheme = null, this._connectionObserver = null, this._clickHandler = null, this._keyHandler = null, this.element = this._create(), this._applySpin();
    }
    static register(name, pathData) {
      PATHS[name] = pathData;
    }
    static names() {
      return Object.keys(PATHS);
    }
    static has(name) {
      return Object.prototype.hasOwnProperty.call(PATHS, name);
    }
    _create() {
      let { name, size, color: color2, title, onClick } = this.options, wrapper = document.createElement("span");
      wrapper.className = `cl-icon cl-icon--${name}`, wrapper.style.cssText = `
            display: inline-flex;
            align-items: center;
            justify-content: center;
            line-height: 1;
            color: ${color2};
            vertical-align: middle;
        `, title && (wrapper.title = title), typeof onClick == "function" ? (wrapper.style.cursor = "pointer", wrapper.setAttribute("role", "button"), wrapper.setAttribute("tabindex", "0"), title && wrapper.setAttribute("aria-label", title), this._clickHandler = (e) => onClick(e), this._keyHandler = (e) => {
        (e.key === "Enter" || e.key === " ") && (e.preventDefault(), onClick(e));
      }, wrapper.addEventListener("click", this._clickHandler), wrapper.addEventListener("keydown", this._keyHandler)) : title || wrapper.setAttribute("aria-hidden", "true");
      let canvas = document.createElement("canvas");
      return canvas.className = "cl-icon__canvas", canvas.setAttribute("aria-hidden", "true"), canvas.style.cssText = "display:block;flex:none;", wrapper.appendChild(canvas), this._connectionProbe = createConnectionProbe(this), this._connectionProbe && wrapper.appendChild(this._connectionProbe), this._canvas = canvas, this._warnUnknown(name), this._resizeCanvas(size), wrapper;
    }
    _warnUnknown(name) {
      !this.options.pathData && !PATHS[name] && console.warn(`[Icon] Unknown icon name "${name}", fallback to "help".`);
    }
    _resizeCanvas(size) {
      if (!this._canvas) return;
      let dpr = Math.max(1, globalThis.devicePixelRatio || 1);
      this._canvas.width = Math.max(1, Math.round(size * dpr)), this._canvas.height = Math.max(1, Math.round(size * dpr)), this._canvas.style.width = `${size}px`, this._canvas.style.height = `${size}px`;
    }
    _resolveColor() {
      let tokenMatch = String(this.options.color || "currentColor").trim().match(/^var\((--[\w-]+)/);
      if (tokenMatch && typeof getComputedStyle == "function") {
        let resolved = resolveTokens([tokenMatch[1]], this.element)[tokenMatch[1]];
        if (resolved) return resolved;
      }
      return typeof getComputedStyle == "function" ? getComputedStyle(this.element).color || FALLBACK_PAINT : FALLBACK_PAINT;
    }
    _draw() {
      let canvas = this._canvas;
      if (!canvas || typeof canvas.getContext != "function" || typeof Path2D > "u") return;
      let ctx = canvas.getContext("2d");
      if (!ctx) return;
      let dpr = Math.max(1, globalThis.devicePixelRatio || 1), size = this.options.size;
      if (ctx.setTransform(1, 0, 0, 1, 0, 0), ctx.clearRect(0, 0, canvas.width, canvas.height), ctx.setTransform(dpr * size / 24, 0, 0, dpr * size / 24, 0, 0), ctx.fillStyle = this._resolveColor(), this.options.glyph) {
        let glyph = String(this.options.glyph).slice(0, 4), glyphScale = glyph.length > 2 ? 0.42 : 0.58;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0), ctx.font = `700 ${Math.max(8, Math.round(size * glyphScale))}px system-ui, sans-serif`, ctx.textAlign = "center", ctx.textBaseline = "middle", ctx.fillText(glyph, size / 2, size / 2);
        return;
      }
      ctx.fill(new Path2D(this.options.pathData || PATHS[this.options.name] || PATHS.help));
    }
    _applySpin() {
      this.options.spin && this._canvas && typeof this._canvas.animate == "function" ? this._animation = this._canvas.animate(
        [{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }],
        { duration: 1e3, iterations: 1 / 0 }
      ) : this._animation && (this._animation.cancel(), this._animation = null);
    }
    setName(name) {
      this.options.name = name, this.element.className = `cl-icon cl-icon--${name}`, this._warnUnknown(name), this._draw();
    }
    setColor(color2) {
      this.options.color = color2, this.element.style.color = color2, this._draw();
    }
    setSize(size) {
      this.options.size = normalizeSize(size), this._resizeCanvas(this.options.size), this._draw();
    }
    setSpin(spin) {
      this.options.spin = !!spin, this._applySpin();
    }
    redraw() {
      return this._draw(), this;
    }
    _redrawWhenConnected() {
      if (this.element?.isConnected) {
        this._handleConnected();
        return;
      }
      if (this._connectionProbe || this._connectionObserver || typeof MutationObserver > "u") return;
      let root = this.element?.ownerDocument?.documentElement;
      root && (this._connectionObserver = new MutationObserver(() => {
        this.element?.isConnected && this._handleConnected();
      }), this._connectionObserver.observe(root, { childList: !0, subtree: !0 }));
    }
    _handleConnected() {
      this._connectionObserver?.disconnect(), this._connectionObserver = null, this._draw();
    }
    show() {
      this.element.style.display = "inline-flex";
    }
    hide() {
      this.element.style.display = "none";
    }
    mount(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && (target.appendChild(this.element), this._resizeCanvas(this.options.size), this._redrawWhenConnected(), this._offTheme || (this._offTheme = onThemeChange(() => this._draw()))), this;
    }
    destroy() {
      this._animation && this._animation.cancel(), this._connectionObserver?.disconnect(), this._connectionProbe && (this._connectionProbe._iconInstance = null), this._offTheme?.(), this._clickHandler && this.element?.removeEventListener("click", this._clickHandler), this._keyHandler && this.element?.removeEventListener("keydown", this._keyHandler), this.element?.parentNode && this.element.remove(), this._animation = null, this._connectionObserver = null, this._connectionProbe = null, this._offTheme = null;
    }
  };

  // lib/ui_components/common/BasicButton/BasicButton.js
  var BasicButton = class _BasicButton {
    static TYPES = {
      // 基本類型（無預設樣式）
      PLAIN: "plain",
      // 完全無樣式，純文字
      CUSTOM: "custom",
      // 自訂樣式，可完全控制
      // 確認/取消類
      CONFIRM: "confirm",
      YES: "yes",
      CANCEL: "cancel",
      NO: "no",
      DONE: "done",
      CLOSE: "close",
      // 資料操作類
      SEARCH: "search",
      CLEAR: "clear",
      RESET: "reset",
      SAVE: "save",
      APPLY: "apply",
      COPY: "copy",
      REFRESH: "refresh",
      DELETE: "delete",
      // 列表操作類
      ADD_ROW: "addRow",
      SELECT_ALL: "selectAll",
      DESELECT_ALL: "deselectAll",
      // 導航類
      BACK: "back",
      NEXT: "next",
      PREV: "prev",
      // 展開收合類
      EXPAND_ALL: "expandAll",
      COLLAPSE_ALL: "collapseAll"
    };
    static ICONS = {
      plain: {
        color: "var(--cl-text)",
        label: "",
        icon: ""
      },
      custom: {
        color: "var(--cl-text)",
        label: "",
        icon: ""
      },
      delete: {
        color: "var(--cl-danger)",
        label: i18n_default.t("basicButton.delete"),
        icon: "delete"
      },
      confirm: {
        color: "var(--cl-success)",
        label: i18n_default.t("basicButton.confirm"),
        icon: "check"
      },
      yes: {
        color: "var(--cl-success)",
        label: i18n_default.t("basicButton.yes"),
        icon: "check"
      },
      cancel: {
        color: "var(--cl-grey)",
        label: i18n_default.t("basicButton.cancel"),
        icon: "close"
      },
      no: {
        color: "var(--cl-danger)",
        label: i18n_default.t("basicButton.no"),
        icon: "close"
      },
      done: {
        color: "var(--cl-primary)",
        label: i18n_default.t("basicButton.done"),
        icon: "done-all"
      },
      close: {
        color: "var(--cl-grey-dark)",
        label: i18n_default.t("basicButton.close"),
        icon: "close"
      },
      search: {
        color: "var(--cl-primary)",
        label: i18n_default.t("basicButton.search"),
        icon: "search"
      },
      clear: {
        color: "var(--cl-warning)",
        label: i18n_default.t("basicButton.clear"),
        icon: "close"
      },
      reset: {
        color: "var(--cl-purple)",
        label: i18n_default.t("basicButton.reset"),
        icon: "refresh"
      },
      save: {
        color: "var(--cl-success)",
        label: i18n_default.t("basicButton.save"),
        icon: "save"
      },
      apply: {
        color: "var(--cl-cyan)",
        label: i18n_default.t("basicButton.apply"),
        icon: "check"
      },
      copy: {
        color: "var(--cl-blue-grey)",
        label: i18n_default.t("basicButton.copy"),
        icon: "content-copy"
      },
      refresh: {
        color: "var(--cl-info)",
        label: i18n_default.t("basicButton.refresh"),
        icon: "refresh"
      },
      addRow: {
        color: "var(--cl-light-green)",
        label: i18n_default.t("basicButton.addRow"),
        icon: "add-row"
      },
      selectAll: {
        color: "var(--cl-indigo)",
        label: i18n_default.t("basicButton.selectAll"),
        icon: "select-all"
      },
      deselectAll: {
        color: "var(--cl-grey)",
        label: i18n_default.t("basicButton.deselectAll"),
        icon: "deselect-all"
      },
      back: {
        color: "var(--cl-blue-grey)",
        label: i18n_default.t("basicButton.back"),
        icon: "arrow-back"
      },
      next: {
        color: "var(--cl-primary)",
        label: i18n_default.t("basicButton.next"),
        icon: "arrow-forward"
      },
      prev: {
        color: "var(--cl-blue-grey)",
        label: i18n_default.t("basicButton.prev"),
        icon: "chevron-left"
      },
      expandAll: {
        color: "var(--cl-brown)",
        label: i18n_default.t("basicButton.expandAll"),
        icon: "chevron-down"
      },
      collapseAll: {
        color: "var(--cl-brown)",
        label: i18n_default.t("basicButton.collapseAll"),
        icon: "chevron-up"
      }
    };
    /**
     * 建立一般操作按鈕
     * @param {Object} options
     * @param {string} options.type - 按鈕類型
     * @param {Function} options.onClick - 點擊回調
     * @param {string} options.size - 尺寸 (small, medium, large)
     * @param {string} options.variant - 樣式 (primary, secondary, text, icon, plain)
     * @param {boolean} options.showIcon - 是否顯示圖示
     * @param {string} options.customLabel - 自訂標籤文字
     * @param {boolean} options.disabled - 停用狀態
     * @param {boolean} options.loading - 載入狀態
     * @param {boolean} options.fullWidth - 是否全寬
     */
    constructor(options = {}) {
      let defaultVariant = "primary";
      (options.type === "plain" || options.type === "custom") && (defaultVariant = "plain"), this.options = {
        type: "confirm",
        onClick: null,
        size: "medium",
        variant: options.variant || defaultVariant,
        // 優先使用傳入的 variant
        showIcon: !0,
        customLabel: null,
        disabled: !1,
        loading: !1,
        fullWidth: !1,
        ...options
      }, this.element = this._createElement();
    }
    _getSizeStyles() {
      let sizes = {
        small: { padding: "6px 14px", fontSize: "var(--cl-font-size-sm)", iconSize: "14px", gap: "4px" },
        medium: { padding: "8px 18px", fontSize: "var(--cl-font-size-lg)", iconSize: "16px", gap: "6px" },
        large: { padding: "12px 28px", fontSize: "var(--cl-font-size-xl)", iconSize: "20px", gap: "8px" }
      };
      return sizes[this.options.size] || sizes.medium;
    }
    _getVariantStyles(iconConfig) {
      let variants = {
        primary: {
          base: { background: iconConfig.color, color: "var(--cl-text-inverse)", border: "none" },
          hover: { filter: "brightness(0.9)" }
        },
        secondary: {
          base: { background: "var(--cl-bg)", color: iconConfig.color, border: `2px solid ${iconConfig.color}` },
          hover: { background: `${iconConfig.color}10` }
        },
        text: {
          base: { background: "transparent", color: iconConfig.color, border: "none" },
          hover: { background: `${iconConfig.color}15` }
        },
        icon: {
          base: { background: "transparent", color: iconConfig.color, border: "none", padding: "8px", borderRadius: "50%" },
          hover: { background: `${iconConfig.color}15` }
        },
        plain: {
          base: { background: "var(--cl-bg)", color: "var(--cl-text)", border: "1px solid var(--cl-border-light)" },
          hover: { background: "var(--cl-bg-secondary)", color: "var(--cl-text-dark)", border: "1px solid var(--cl-border-dark)" }
        }
      };
      return variants[this.options.variant] || variants.primary;
    }
    _createElement() {
      let { type, showIcon, customLabel, disabled, variant, fullWidth } = this.options, defaultIconConfig = _BasicButton.ICONS[type] || _BasicButton.ICONS.confirm, iconConfig = this.options.icon ? { ...defaultIconConfig, icon: this.options.icon } : defaultIconConfig, sizeStyles = this._getSizeStyles(), variantStyles = this._getVariantStyles(iconConfig), isIconOnly = variant === "icon", label2 = customLabel || iconConfig.label, button = document.createElement("button");
      button.className = `basic-btn basic-btn--${type} basic-btn--${variant}`, button.setAttribute("type", "button"), button.setAttribute("title", label2), button.setAttribute("aria-label", label2), button.disabled = disabled;
      let baseStyles = variantStyles.base;
      if (button.style.cssText = `
            display: inline-flex;
            align-items: center;
            justify-content: center;
            gap: ${sizeStyles.gap};
            padding: ${isIconOnly ? sizeStyles.iconSize : sizeStyles.padding};
            font-size: ${sizeStyles.fontSize};
            font-weight: 500;
            font-family: inherit;
            border-radius: ${isIconOnly ? "50%" : "6px"};
            cursor: pointer;
            transition: all var(--cl-transition);
            background: ${baseStyles.background};
            color: ${baseStyles.color};
            border: ${baseStyles.border || "none"};
            ${fullWidth ? "width: 100%;" : ""}
            ${disabled ? "opacity: 0.5; cursor: not-allowed;" : ""}
        `, (showIcon || isIconOnly) && iconConfig.icon) {
        let iconWrapper = document.createElement("span");
        iconWrapper.className = "basic-btn__icon", iconWrapper.style.cssText = `
                    display: inline-flex;
                    width: ${sizeStyles.iconSize};
                    height: ${sizeStyles.iconSize};
                `, this._icon = new Icon({ name: iconConfig.icon, size: Number.parseFloat(sizeStyles.iconSize) }), this._icon.mount(iconWrapper), button.appendChild(iconWrapper);
      }
      if (!isIconOnly) {
        let labelSpan = document.createElement("span");
        labelSpan.className = "basic-btn__label", labelSpan.textContent = label2, button.appendChild(labelSpan);
      }
      return button.addEventListener("mouseenter", () => {
        button.disabled || (Object.entries(variantStyles.hover).forEach(([key, value]) => {
          button.style[key] = value;
        }), button.style.transform = "translateY(-1px)", this._icon?.redraw());
      }), button.addEventListener("mouseleave", () => {
        Object.entries(variantStyles.base).forEach(([key, value]) => {
          button.style[key] = value;
        }), button.style.transform = "translateY(0)", button.style.filter = "none", this._icon?.redraw();
      }), button.addEventListener("mousedown", () => {
        button.disabled || (button.style.transform = "translateY(0) scale(0.97)");
      }), button.addEventListener("mouseup", () => {
        button.disabled || (button.style.transform = "translateY(-1px)");
      }), button.addEventListener("click", (e) => {
        button.disabled || this.options.onClick && this.options.onClick(e, { type: this.options.type });
      }), this.button = button, button;
    }
    setLoading(loading) {
      this.options.loading = loading, this.button.disabled = loading || this.options.disabled, this.button.classList.toggle("basic-btn--loading", loading);
    }
    setDisabled(disabled) {
      this.options.disabled = disabled, this.button.disabled = disabled, this.button.style.opacity = disabled ? "0.5" : "1", this.button.style.cursor = disabled ? "not-allowed" : "pointer";
    }
    mount(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && target.appendChild(this.element), this;
    }
    destroy() {
      this._icon?.destroy(), this.element?.parentNode && this.element.remove();
    }
    /**
     * 建立按鈕群組
     */
    static createGroup(buttons, groupOptions = {}) {
      let group2 = document.createElement("div"), components = [];
      group2.className = "basic-btn-group", group2.style.cssText = `
            display: inline-flex;
            gap: ${groupOptions.gap || "8px"};
            align-items: center;
        `, buttons.forEach((btnOptions) => {
        let btn = new _BasicButton({ ...groupOptions, ...btnOptions });
        components.push(btn), group2.appendChild(btn.element);
      }), Object.defineProperty(group2, "_components", {
        value: components,
        enumerable: !1
      });
      let destroyed = !1;
      return Object.defineProperty(group2, "destroy", {
        enumerable: !1,
        value: () => {
          destroyed || (destroyed = !0, components.splice(0).forEach((component) => component.destroy()), group2.remove());
        }
      }), group2;
    }
    /**
     * 快速建立對話框按鈕組
     */
    static createDialogButtons(config = {}) {
      let {
        confirmLabel = i18n_default.t("basicButton.confirmLabel"),
        cancelLabel = i18n_default.t("basicButton.cancelLabel"),
        onConfirm = () => {
        },
        onCancel = () => {
        },
        showConfirm = !0,
        showCancel = !0,
        ...options
      } = config, buttons = [];
      return showCancel && buttons.push({
        type: "cancel",
        variant: "secondary",
        customLabel: cancelLabel,
        onClick: onCancel
      }), showConfirm && buttons.push({
        type: "confirm",
        variant: "primary",
        customLabel: confirmLabel,
        onClick: onConfirm
      }), _BasicButton.createGroup(buttons, options);
    }
    /**
     * 快速建立表單操作按鈕組
     */
    static createFormButtons(config = {}) {
      let {
        onSearch = () => {
        },
        onClear = () => {
        },
        onReset = () => {
        },
        showSearch = !0,
        showClear = !0,
        showReset = !1,
        ...options
      } = config, buttons = [];
      return showReset && buttons.push({ type: "reset", variant: "text", onClick: onReset }), showClear && buttons.push({ type: "clear", variant: "secondary", onClick: onClear }), showSearch && buttons.push({ type: "search", variant: "primary", onClick: onSearch }), _BasicButton.createGroup(buttons, options);
    }
  };

  // lib/ui_components/common/FeatureCard/FeatureCard.js
  var FeatureCard = class {
    /**
     * @param {Object} options - 卡片配置
     * @param {string} options.title - 卡片標題
     * @param {string} options.description - 卡片描述
     * @param {string[]} [options.tags=[]] - 標籤陣列
     * @param {string} [options.badge=''] - 徽章文字 (如 'HOT', 'NEW', 'PRO')
     * @param {string} [options.badgeColor='var(--cl-brand-discord)'] - 徽章背景色
     * @param {string} [options.url=''] - 點擊後跳轉的 URL
     * @param {Function} [options.onClick=null] - 點擊事件回調
     * @param {boolean} [options.elevated=true] - 是否有 hover 上升效果
     * @param {Object} [options.customData={}] - 自訂資料
     */
    constructor(options = {}) {
      this.title = options.title || "未命名卡片", this.description = options.description || "", this.tags = options.tags || [], this.badge = options.badge || "", this.badgeColor = options.badgeColor || "var(--cl-brand-discord)", this.url = options.url || "", this.onClick = options.onClick || null, this.elevated = options.elevated !== void 0 ? options.elevated : !0, this.customData = options.customData || {}, this.element = null, this._containerEl = null, this._light = !1, this._hovered = !1, this._init();
    }
    /**
     * 初始化卡片元素
     * @private
     */
    _init() {
      this.element = document.createElement("div"), this.element.className = "feature-card", this.element.innerHTML = `
            <div class="feature-card__container">
                <div class="feature-card__header">
                    <h3 class="feature-card__title">
                        ${this._escapeHtml(this.title)}
                        ${this.badge ? `<span class="feature-card__badge">${this._escapeHtml(this.badge)}</span>` : ""}
                    </h3>
                </div>
                <p class="feature-card__description">${this._escapeHtml(this.description)}</p>
                ${this.tags.length > 0 ? `
                    <div class="feature-card__tags">
                        ${this.tags.map((tag2) => `<span class="feature-card__tag">${this._escapeHtml(tag2)}</span>`).join("")}
                    </div>
                ` : ""}
            </div>
        `, this._applyStyles(), this._bindEvents();
    }
    /**
     * 應用卡片樣式（元素層 CSSOM，CSP 相容）
     * @private
     */
    _applyStyles() {
      this.element.style.cssText = "display: block; text-decoration: none; color: inherit; height: 100%;";
      let container = this.element.querySelector(".feature-card__container");
      this._containerEl = container, container && (container.style.cssText = "background: var(--cl-bg-inverse-soft); border: 1px solid var(--cl-divider-inverse); border-radius: var(--cl-radius-xl); padding: 24px; transition: transform var(--cl-transition-slow), box-shadow var(--cl-transition-slow), border-color var(--cl-transition-slow), background var(--cl-transition-slow); cursor: pointer; height: 100%; display: flex; flex-direction: column;", container.addEventListener("mouseenter", () => {
        this._hovered = !0, this._applyContainerState();
      }), container.addEventListener("mouseleave", () => {
        this._hovered = !1, this._applyContainerState();
      }));
      let header = this.element.querySelector(".feature-card__header");
      header && (header.style.cssText = "margin-bottom: 12px;");
      let title = this.element.querySelector(".feature-card__title");
      title && (title.style.cssText = "font-size: 1.3rem; font-weight: 600; color: var(--cl-bg); margin: 0; display: flex; align-items: center; gap: 10px; flex-wrap: wrap;");
      let desc = this.element.querySelector(".feature-card__description");
      desc && (desc.style.cssText = "font-size: 0.95rem; color: var(--cl-purple-light); line-height: 1.6; margin: 0 0 16px 0; flex: 1;");
      let tags = this.element.querySelector(".feature-card__tags");
      tags && (tags.style.cssText = "display: flex; gap: 8px; flex-wrap: wrap;");
      let badgeEl = this.element.querySelector(".feature-card__badge");
      badgeEl && this._styleBadge(badgeEl), this.element.querySelectorAll(".feature-card__tag").forEach((tag2) => this._styleTag(tag2)), this.elevated || this.element.classList.add("feature-card--no-elevation"), this._applyThemeStyles();
    }
    /**
     * 徽章樣式（取代 innerHTML 內的 style 屬性）
     * @private
     */
    _styleBadge(badgeEl) {
      badgeEl.style.cssText = `font-size: 0.7rem; padding: 2px 8px; border-radius: var(--cl-radius-xl); color: var(--cl-bg); font-weight: 500; text-transform: uppercase; background: ${this.badgeColor};`;
    }
    /**
     * 標籤樣式（依 light/dark 主題）
     * @private
     */
    _styleTag(tagEl) {
      let bg = this._light ? "var(--cl-bg-subtle)" : "var(--cl-bg-inverse-soft-hover)", color2 = this._light ? "var(--cl-text-secondary)" : "var(--cl-bg)";
      tagEl.style.cssText = `font-size: 0.75rem; padding: 4px 10px; background: ${bg}; border-radius: var(--cl-radius-lg); color: ${color2};`;
    }
    /**
     * 依主題（light/dark）套用文字與標籤顏色
     * @private
     */
    _applyThemeStyles() {
      let light = this._light, title = this.element.querySelector(".feature-card__title");
      title && (title.style.color = light ? "var(--cl-text)" : "var(--cl-bg)");
      let desc = this.element.querySelector(".feature-card__description");
      desc && (desc.style.color = light ? "var(--cl-text-secondary)" : "var(--cl-purple-light)"), this.element.querySelectorAll(".feature-card__tag").forEach((tag2) => this._styleTag(tag2)), this._applyContainerState();
    }
    /**
     * 依 hover / 主題 / elevated 狀態套用容器樣式
     * （取代 .feature-card__container:hover 等 CSS 規則）
     * @private
     */
    _applyContainerState() {
      let c = this._containerEl;
      if (!c) return;
      let light = this._light;
      this._hovered ? (c.style.transform = this.elevated ? "translateY(-8px)" : "none", c.style.boxShadow = "var(--cl-shadow-lg)", c.style.borderColor = light ? "var(--cl-border-light)" : "var(--cl-gradient-start)", c.style.background = light ? "var(--cl-bg)" : "var(--cl-bg-inverse-soft-hover)") : (c.style.transform = "none", c.style.boxShadow = "none", c.style.borderColor = light ? "var(--cl-border-light)" : "var(--cl-divider-inverse)", c.style.background = light ? "var(--cl-bg)" : "var(--cl-bg-inverse-soft)");
    }
    /**
     * 綁定事件處理
     * @private
     */
    _bindEvents() {
      this.element.addEventListener("click", (e) => {
        e.preventDefault(), this.onClick ? this.onClick(this.customData) : this.url && (globalThis.location.href = this.url);
      }), this.element.setAttribute("role", "button"), this.element.setAttribute("tabindex", "0"), this.element.addEventListener("keydown", (e) => {
        (e.key === "Enter" || e.key === " ") && (e.preventDefault(), this.element.click());
      });
    }
    /**
     * HTML 轉義，防止 XSS
     * @private
     */
    _escapeHtml(text2) {
      let div = document.createElement("div");
      return div.textContent = text2, div.innerHTML;
    }
    /**
     * 更新卡片標題
     * @param {string} title - 新標題
     */
    setTitle(title) {
      this.title = title;
      let titleEl = this.element.querySelector(".feature-card__title");
      if (titleEl) {
        let badgeHtml = this.badge ? `<span class="feature-card__badge">${this._escapeHtml(this.badge)}</span>` : "";
        titleEl.innerHTML = `${this._escapeHtml(title)} ${badgeHtml}`;
        let badgeEl = titleEl.querySelector(".feature-card__badge");
        badgeEl && this._styleBadge(badgeEl);
      }
    }
    /**
     * 更新卡片描述
     * @param {string} description - 新描述
     */
    setDescription(description) {
      this.description = description;
      let descEl = this.element.querySelector(".feature-card__description");
      descEl && (descEl.textContent = description);
    }
    /**
     * 更新標籤
     * @param {string[]} tags - 新標籤陣列
     */
    setTags(tags) {
      this.tags = tags;
      let tagsContainer = this.element.querySelector(".feature-card__tags");
      tagsContainer && (tagsContainer.innerHTML = tags.map(
        (tag2) => `<span class="feature-card__tag">${this._escapeHtml(tag2)}</span>`
      ).join(""));
    }
    /**
     * 設置徽章
     * @param {string} badge - 徽章文字
     * @param {string} [color='var(--cl-brand-discord)'] - 徽章顏色
     */
    setBadge(badge, color2 = "var(--cl-brand-discord)") {
      this.badge = badge, this.badgeColor = color2, this.setTitle(this.title);
    }
    /**
     * 切換淺色模式
     * @param {boolean} light - 是否為淺色模式
     */
    setLightMode(light) {
      this._light = !!light, this.element.classList.toggle("feature-card--light", this._light), this._applyThemeStyles();
    }
    /**
     * 掛載到指定容器
     * @param {string|HTMLElement} target - 目標容器（選擇器或元素）
     */
    mount(target) {
      let container = typeof target == "string" ? document.querySelector(target) : target;
      container ? container.appendChild(this.element) : console.error("FeatureCard: 找不到目標容器");
    }
    /**
     * 移除卡片
     */
    destroy() {
      this.element?.remove();
    }
  };

  // lib/ui_components/utils/uid.js
  var _seq = 0;
  function nextUid(prefix = "cl") {
    return _seq += 1, `${prefix}-${_seq}`;
  }

  // lib/ui_components/common/Notification/Notification.js
  var Notification = class _Notification {
    static TYPES = {
      SUCCESS: "success",
      ERROR: "error",
      WARNING: "warning",
      INFO: "info"
    };
    static POSITIONS = {
      TOP_RIGHT: "top-right",
      TOP_LEFT: "top-left",
      TOP_CENTER: "top-center",
      BOTTOM_RIGHT: "bottom-right",
      BOTTOM_LEFT: "bottom-left",
      BOTTOM_CENTER: "bottom-center"
    };
    static _container = null;
    static _notifications = [];
    /**
     * @param {Object} options
     * @param {string} options.type - 通知類型
     * @param {string} options.title - 標題
     * @param {string} options.message - 訊息內容
     * @param {number} options.duration - 顯示時間 (ms)，0 為不自動關閉
     * @param {string} options.position - 顯示位置
     * @param {boolean} options.closable - 是否可手動關閉
     * @param {Function} options.onClose - 關閉回調
     * @param {string} options.icon - 自訂圖示
     */
    constructor(options = {}) {
      this.options = {
        type: _Notification.TYPES.INFO,
        title: "",
        message: "",
        duration: 4e3,
        position: _Notification.POSITIONS.TOP_RIGHT,
        closable: !0,
        onClose: null,
        icon: null,
        ...options
      }, this.id = this.options.id || nextUid("notification"), this.element = null, this._timeoutId = null, this._enterAnimation = null, this._exitAnimation = null, this._ensureContainer(), this._create();
    }
    /** @private 依通知類型取得強調色（CSS 變數） */
    _getAccentColor() {
      let colors = {
        success: "var(--cl-success)",
        error: "var(--cl-danger)",
        warning: "var(--cl-warning)",
        info: "var(--cl-primary)"
      };
      return colors[this.options.type] || colors.info;
    }
    _ensureContainer() {
      let { position: position2 } = this.options, containerId = `notification-container-${position2}`, container = document.getElementById(containerId);
      if (!container) {
        container = document.createElement("div"), container.id = containerId, container.className = `notification-container ${position2}`;
        let positionCss = {
          "top-right": "top: 0; right: 0;",
          "top-left": "top: 0; left: 0;",
          "top-center": "top: 0; left: 50%; transform: translateX(-50%);",
          "bottom-right": "bottom: 0; right: 0;",
          "bottom-left": "bottom: 0; left: 0;",
          "bottom-center": "bottom: 0; left: 50%; transform: translateX(-50%);"
        };
        container.style.cssText = "position: fixed; z-index: 10000; display: flex; flex-direction: column; gap: 8px; pointer-events: none; max-width: 400px; width: 100%; padding: 16px; box-sizing: border-box; " + (positionCss[position2] || positionCss["top-right"]), document.body.appendChild(container);
      }
      this._container = container;
    }
    _getIcon() {
      if (this.options.icon) return this.options.icon;
      let icons = {
        success: "✓",
        error: "✕",
        warning: "⚠",
        info: "ℹ"
      };
      return icons[this.options.type] || icons.info;
    }
    _create() {
      let { type, title, message, closable } = this.options, accent = this._getAccentColor(), item = document.createElement("div");
      item.id = this.id, item.className = `notification-item ${type}`, item.style.cssText = `pointer-events: auto; display: flex; align-items: flex-start; gap: 12px; padding: 14px 16px; background: var(--cl-bg); border-radius: var(--cl-radius-lg); box-shadow: var(--cl-shadow-md); transition: all var(--cl-transition-slow); border-left: 4px solid ${accent};`;
      let icon = document.createElement("div");
      icon.className = `notification-icon ${type}`, icon.style.cssText = `flex-shrink: 0; width: 24px; height: 24px; display: flex; align-items: center; justify-content: center; font-size: var(--cl-font-size-2xl); color: ${accent};`, icon.textContent = this._getIcon(), item.appendChild(icon);
      let content = document.createElement("div");
      if (content.className = "notification-content", content.style.cssText = "flex: 1; min-width: 0;", title) {
        let titleEl = document.createElement("div");
        titleEl.className = "notification-title", titleEl.style.cssText = "font-weight: 600; font-size: var(--cl-font-size-lg); color: var(--cl-text); margin-bottom: 4px;", titleEl.textContent = title, content.appendChild(titleEl);
      }
      if (message) {
        let messageEl = document.createElement("div");
        messageEl.className = "notification-message", messageEl.style.cssText = "font-size: var(--cl-font-size-md); color: var(--cl-text-secondary); line-height: 1.4; word-break: break-word;", messageEl.textContent = message, content.appendChild(messageEl);
      }
      if (item.appendChild(content), closable) {
        let closeBtn = document.createElement("button");
        closeBtn.className = "notification-close", closeBtn.type = "button", closeBtn.style.cssText = "flex-shrink: 0; width: 20px; height: 20px; border: none; background: transparent; cursor: pointer; padding: 0; display: flex; align-items: center; justify-content: center; color: var(--cl-text-placeholder); font-size: var(--cl-font-size-2xl); transition: color var(--cl-transition); border-radius: var(--cl-radius-sm);", closeBtn.innerHTML = "×", closeBtn.addEventListener("mouseenter", () => {
          closeBtn.style.color = "var(--cl-text)", closeBtn.style.background = "var(--cl-bg-secondary)";
        }), closeBtn.addEventListener("mouseleave", () => {
          closeBtn.style.color = "var(--cl-text-placeholder)", closeBtn.style.background = "transparent";
        }), closeBtn.addEventListener("click", () => this.close()), item.appendChild(closeBtn);
      }
      this.element = item;
    }
    show() {
      return !this.element || !this._container ? this : (this._container.appendChild(this.element), _Notification._notifications.push(this), typeof this.element.animate == "function" && (this._enterAnimation = this.element.animate(
        [
          { opacity: 0, transform: "translateX(100%)" },
          { opacity: 1, transform: "translateX(0)" }
        ],
        { duration: 300, easing: "ease-out" }
      )), this.options.duration > 0 && (this._timeoutId = setTimeout(() => this.close(), this.options.duration)), this);
    }
    close() {
      this.element && (this._timeoutId && (clearTimeout(this._timeoutId), this._timeoutId = null), this.element.classList.add("closing"), typeof this.element.animate == "function" && (this._enterAnimation?.cancel(), this._enterAnimation = null, this._exitAnimation = this.element.animate(
        [
          { opacity: 1, transform: "translateX(0)" },
          { opacity: 0, transform: "translateX(100%)" }
        ],
        { duration: 300, easing: "ease-in", fill: "forwards" }
      )), setTimeout(() => {
        this._exitAnimation?.cancel(), this._exitAnimation = null, this.element?.remove(), this.element = null;
        let index = _Notification._notifications.indexOf(this);
        index > -1 && _Notification._notifications.splice(index, 1), this.options.onClose && this.options.onClose();
      }, 300));
    }
    /**
     * 靜態方法：顯示成功通知
     */
    static success(message, options = {}) {
      return new _Notification({
        type: _Notification.TYPES.SUCCESS,
        title: i18n_default.t("notification.success"),
        message,
        ...options
      }).show();
    }
    /**
     * 靜態方法：顯示錯誤通知
     */
    static error(message, options = {}) {
      return new _Notification({
        type: _Notification.TYPES.ERROR,
        title: i18n_default.t("notification.error"),
        message,
        duration: 0,
        // 錯誤預設不自動關閉
        ...options
      }).show();
    }
    /**
     * 靜態方法：顯示警告通知
     */
    static warning(message, options = {}) {
      return new _Notification({
        type: _Notification.TYPES.WARNING,
        title: i18n_default.t("notification.warning"),
        message,
        ...options
      }).show();
    }
    /**
     * 靜態方法：顯示資訊通知
     */
    static info(message, options = {}) {
      return new _Notification({
        type: _Notification.TYPES.INFO,
        title: i18n_default.t("notification.info"),
        message,
        ...options
      }).show();
    }
    /**
     * 靜態方法：關閉所有通知
     */
    static closeAll() {
      [..._Notification._notifications].forEach((n2) => n2.close());
    }
  };

  // lib/ui_components/common/Progress/Progress.js
  var VARIANT_MAP = {
    primary: "--cl-primary",
    success: "--cl-success",
    warning: "--cl-warning",
    danger: "--cl-danger"
  }, SEGMENT_VARIANT_MAP = {
    ...VARIANT_MAP,
    info: "--cl-info",
    neutral: "--cl-grey"
  }, SEGMENT_VARIANT_CYCLE = ["primary", "success", "warning", "danger", "info", "neutral"], TOKEN_COLOR_RE = /^var\(\s*(--[A-Za-z0-9_-]+)\s*\)$/, PROGRESSBAR_VALUE_ATTRS = ["aria-valuemin", "aria-valuemax", "aria-valuenow"], toPercent = (n2) => `${Math.round(n2 * 1e4) / 1e4}%`, BAR_SIZE = { small: 4, medium: 8, large: 12 }, CIRCLE_SIZE = { small: 48, medium: 80, large: 120 }, CIRCLE_STROKE = { small: 4, medium: 6, large: 8 }, Progress = class {
    /**
     * Create a Progress instance.
     * @param {ProgressOptions} options
     */
    constructor(options = {}) {
      this.options = {
        value: 0,
        max: 100,
        variant: "primary",
        type: "bar",
        size: "medium",
        showText: !1,
        indeterminate: !1,
        segments: null,
        // 分段模式：[{ value, variant?, color?, label? }]；null＝單一數值模式
        showLegend: !1,
        // 分段模式下顯示圖例（標籤＋數值／百分比）
        ...options
      }, this.element = null, this._container = null, this._animations = [], this._canvas = null, this._ctx = null, this._offTheme = null, this._indRaf = 0, this._indAngle = 0, this._destroyed = !1, this._segments = null, this._segmentEls = [], this._legendEl = null, this._ringEl = null, this._segmentOwnsText = !1, this._create(), Array.isArray(this.options.segments) && this.setSegments(this.options.segments);
    }
    /* ------------------------------------------------------------------ */
    /*  DOM creation                                                      */
    /* ------------------------------------------------------------------ */
    /** @private Build the element tree. */
    _create() {
      this.options.type === "circle" ? this._createCircle() : this._createBar();
    }
    /** @private Create linear bar DOM (no SVG — already compliant). */
    _createBar() {
      let { variant, size, showText, indeterminate, value, max } = this.options, height = BAR_SIZE[size] || BAR_SIZE.medium, pct = this._pct(), wrapper = document.createElement("div");
      wrapper.className = "cl-progress-wrapper", wrapper.style.cssText = "display: inline-flex; align-items: center; gap: 8px; width: 100%;";
      let track2 = document.createElement("div");
      track2.className = "cl-progress-bar-track", track2.style.cssText = [
        "width: 100%;",
        "background: var(--cl-bg-subtle);",
        "border-radius: var(--cl-radius-pill);",
        "overflow: hidden;",
        "position: relative;",
        `height: ${height}px;`
      ].join(" "), track2.setAttribute("role", "progressbar"), track2.setAttribute("aria-valuemin", "0"), track2.setAttribute("aria-valuemax", String(max));
      let fill = document.createElement("div");
      fill.className = "cl-progress-bar-fill", fill.style.cssText = [
        "height: 100%;",
        "border-radius: var(--cl-radius-pill);",
        "transition: width var(--cl-transition);",
        `background: var(${VARIANT_MAP[variant] || VARIANT_MAP.primary});`
      ].join(" "), indeterminate ? (fill.classList.add("cl-progress-bar-fill--indeterminate"), fill.style.position = "absolute", fill.style.top = "0", fill.style.left = "-35%", fill.style.width = "35%", fill.style.transition = "none", track2.removeAttribute("aria-valuenow"), this._startBarIndeterminate(fill)) : (fill.style.width = `${pct}%`, track2.setAttribute("aria-valuenow", String(value))), track2.appendChild(fill), wrapper.appendChild(track2), showText && !indeterminate && wrapper.appendChild(this._createBarText(pct)), this.element = wrapper, this._fill = fill, this._track = track2, this._textEl = wrapper.querySelector(".cl-progress-text") || null;
    }
    /** @private WAAPI sweep for the indeterminate bar (CSP-safe, DOM element — no SVG). */
    _startBarIndeterminate(fill) {
      typeof fill.animate == "function" && this._animations.push(fill.animate(
        [
          { left: "-35%", width: "35%", offset: 0 },
          { left: "100%", width: "35%", offset: 0.6 },
          { left: "100%", width: "35%", offset: 1 }
        ],
        { duration: 1800, iterations: 1 / 0, easing: "ease-in-out" }
      ));
    }
    /** @private Percentage label beside the bar. */
    _createBarText(pct) {
      let text2 = document.createElement("span");
      return text2.className = "cl-progress-text", text2.textContent = `${Math.round(pct)}%`, text2.style.cssText = "font-size: var(--cl-font-size-xs); color: var(--cl-text-secondary); white-space: nowrap; font-family: var(--cl-font-family);", text2;
    }
    /** @private Create circular Canvas DOM. */
    _createCircle() {
      let { size, showText, indeterminate, value, max } = this.options, diameter = CIRCLE_SIZE[size] || CIRCLE_SIZE.medium, wrapper = document.createElement("div");
      wrapper.className = "cl-progress-circle-wrapper", wrapper.style.cssText = [
        "display: inline-flex;",
        "align-items: center;",
        "justify-content: center;",
        "position: relative;",
        `width: ${diameter}px;`,
        `height: ${diameter}px;`
      ].join(" "), wrapper.setAttribute("role", "progressbar"), wrapper.setAttribute("aria-valuemin", "0"), wrapper.setAttribute("aria-valuemax", String(max)), indeterminate || wrapper.setAttribute("aria-valuenow", String(value));
      let dpr = typeof window < "u" && window.devicePixelRatio || 1, canvas = document.createElement("canvas");
      canvas.width = Math.round(diameter * dpr), canvas.height = Math.round(diameter * dpr), canvas.style.cssText = `width: ${diameter}px; height: ${diameter}px; display: block;`, wrapper.appendChild(canvas), showText && !indeterminate && wrapper.appendChild(this._createCircleText(this._pct())), this.element = wrapper, this._canvas = canvas, this._ctx = canvas.getContext("2d"), this._textEl = wrapper.querySelector(".cl-progress-circle-text") || null, this._track = wrapper, this._fill = null, this._offTheme = onThemeChange(() => this._drawCircle()), this._drawCircle(), indeterminate && this._startIndeterminate();
    }
    /** @private Percentage label centred over the circle. */
    _createCircleText(pct) {
      let { size } = this.options, text2 = document.createElement("span");
      return text2.className = "cl-progress-circle-text", text2.textContent = `${Math.round(pct)}%`, text2.style.cssText = [
        "position: absolute;",
        "font-size: var(--cl-font-size-xs);",
        "color: var(--cl-text-secondary);",
        "font-family: var(--cl-font-family);",
        "font-weight: 600;"
      ].join(" "), size === "small" ? text2.style.fontSize = "var(--cl-font-size-2xs)" : size === "large" && (text2.style.fontSize = "var(--cl-font-size-lg)"), text2;
    }
    /* ------------------------------------------------------------------ */
    /*  Canvas circle drawing                                             */
    /* ------------------------------------------------------------------ */
    _drawCircle() {
      if (this._destroyed || !this._canvas) return;
      let { size, variant, indeterminate } = this.options, diameter = CIRCLE_SIZE[size] || CIRCLE_SIZE.medium, stroke = CIRCLE_STROKE[size] || CIRCLE_STROKE.medium, radius = (diameter - stroke) / 2, dpr = window.devicePixelRatio || 1, canvas = this._canvas, ctx = this._ctx, bw = Math.round(diameter * dpr), bh = Math.round(diameter * dpr);
      (canvas.width !== bw || canvas.height !== bh) && (canvas.width = bw, canvas.height = bh), ctx.setTransform(dpr, 0, 0, dpr, 0, 0), ctx.clearRect(0, 0, diameter, diameter);
      let cx = diameter / 2, cy = diameter / 2, varName = VARIANT_MAP[variant] || VARIANT_MAP.primary, segments = this._segments, names = [varName, "--cl-bg-subtle"];
      segments && segments.forEach((segment) => names.push(segment.token));
      let tok = resolveTokens(names, this.element), trackColor = tok["--cl-bg-subtle"] || FALLBACK_PAINT, fillColor = tok[varName] || FALLBACK_PAINT;
      if (ctx.beginPath(), ctx.arc(cx, cy, radius, 0, Math.PI * 2), ctx.strokeStyle = trackColor, ctx.lineWidth = stroke, ctx.lineCap = "butt", ctx.stroke(), segments) {
        let start = -Math.PI / 2;
        for (let segment of segments) {
          if (segment.percent <= 0) continue;
          let end = start + segment.percent / 100 * Math.PI * 2;
          ctx.beginPath(), ctx.arc(cx, cy, radius, start, end), ctx.strokeStyle = tok[segment.token] || FALLBACK_PAINT, ctx.lineWidth = stroke, ctx.lineCap = "butt", ctx.stroke(), start = end;
        }
      } else if (indeterminate) {
        let start = this._indAngle, end = start + Math.PI * 1.5;
        ctx.beginPath(), ctx.arc(cx, cy, radius, start, end), ctx.strokeStyle = fillColor, ctx.lineWidth = stroke, ctx.lineCap = "round", ctx.stroke();
      } else {
        let pct = this._pct(), startAngle = -Math.PI / 2, endAngle = startAngle + pct / 100 * Math.PI * 2;
        ctx.beginPath(), ctx.arc(cx, cy, radius, startAngle, endAngle), ctx.strokeStyle = fillColor, ctx.lineWidth = stroke, ctx.lineCap = "round", ctx.stroke();
      }
    }
    /** @private rAF loop for indeterminate circle animation. */
    _startIndeterminate() {
      let last = 0, step = (now) => {
        if (this._destroyed) return;
        let delta = last ? (now - last) / 1e3 : 0;
        last = now, this._indAngle = (this._indAngle + delta * Math.PI) % (Math.PI * 2), this._drawCircle(), this._indRaf = requestAnimationFrame(step);
      };
      this._indRaf = requestAnimationFrame(step);
    }
    /* ------------------------------------------------------------------ */
    /*  Public API                                                        */
    /* ------------------------------------------------------------------ */
    /**
     * Mount the progress element into a container.
     * @param {HTMLElement|string} container - DOM element or CSS selector
     * @returns {Progress} this
     */
    render(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && this.element && (target.appendChild(this.element), this._container = target, this._canvas && this._drawCircle()), this;
    }
    /**
     * Component-contract alias of render().
     * @param {HTMLElement|string} container - DOM element or CSS selector
     * @returns {Progress} this
     */
    mount(container) {
      return this.render(container);
    }
    /**
     * Update the current progress value.
     * In segment mode the value is only stored; it shows again after setSegments(null).
     * @param {number} value - New value (clamped between 0 and max)
     * @returns {Progress} this
     */
    setValue(value) {
      let clamped = Math.max(0, Math.min(Number(value) || 0, this.options.max));
      if (this.options.value = clamped, this._destroyed || this.options.indeterminate) return this;
      let pct = this._pct();
      return this._segments ? (this._fill && (this._fill.style.width = `${pct}%`), this) : (this.options.type === "circle" ? (this._track.setAttribute("aria-valuenow", String(clamped)), this._drawCircle()) : (this._fill.style.width = `${pct}%`, this._track.setAttribute("aria-valuenow", String(clamped))), this._textEl && (this._textEl.textContent = `${Math.round(pct)}%`), this);
    }
    /**
     * Switch the colour variant (single-value mode; segments keep their own colours).
     * @param {ProgressVariant} variant
     * @returns {Progress} this
     */
    setVariant(variant) {
      return VARIANT_MAP[variant] ? (this.options.variant = variant, this._destroyed ? this : (this.options.type === "circle" ? this._drawCircle() : this._fill.style.background = `var(${VARIANT_MAP[variant]})`, this)) : this;
    }
    /**
     * Show stacked segments. An array (even empty) switches to segment mode;
     * null or a non-array restores the single-value bar/circle exactly as before.
     * @param {ProgressSegment[]|null} segments
     * @returns {Progress} this
     */
    setSegments(segments) {
      let list = Array.isArray(segments) ? segments : null;
      if (this.options.segments = list, this._destroyed || !this.element) return this;
      if (list) {
        let entering = !this._segments;
        this._segments = this._normalizeSegments(list), entering && this._enterSegmentMode(), this._renderSegments();
      } else this._segments && (this._segments = null, this._exitSegmentMode());
      return this;
    }
    /**
     * Remove the element from the DOM and clean up references.
     */
    destroy() {
      this._destroyed = !0, this._animations.forEach((anim) => anim.cancel()), this._animations = [], cancelAnimationFrame(this._indRaf), this._indRaf = 0, this._offTheme && this._offTheme(), this._offTheme = null, this.element?.remove(), this.element = null, this._fill = null, this._track = null, this._textEl = null, this._container = null, this._canvas = null, this._ctx = null, this._segments = null, this._segmentEls = [], this._legendEl = null, this._ringEl = null;
    }
    /* ------------------------------------------------------------------ */
    /*  Segment mode                                                      */
    /* ------------------------------------------------------------------ */
    /**
     * @private
     * Clamp each value so the running total never exceeds max; resolve colour tokens.
     */
    _normalizeSegments(list) {
      let max = Number(this.options.max) > 0 ? Number(this.options.max) : 0, remaining = max;
      return list.map((entry, index) => {
        let seg = entry !== null && typeof entry == "object" ? entry : {}, raw2 = Number(seg.value), value = Math.min(Number.isFinite(raw2) && raw2 > 0 ? raw2 : 0, remaining);
        remaining -= value, remaining <= max * 1e-9 && (remaining = 0);
        let variant = Object.hasOwn(SEGMENT_VARIANT_MAP, seg.variant) ? seg.variant : SEGMENT_VARIANT_CYCLE[index % SEGMENT_VARIANT_CYCLE.length], custom = typeof seg.color == "string" ? TOKEN_COLOR_RE.exec(seg.color.trim()) : null;
        return {
          index,
          value,
          percent: max > 0 ? value / max * 100 : 0,
          token: custom ? custom[1] : SEGMENT_VARIANT_MAP[variant],
          label: seg.label == null || seg.label === "" ? null : String(seg.label)
        };
      });
    }
    /** @private Swap the single-value progressbar semantics for role="img". */
    _enterSegmentMode() {
      this._animations.forEach((anim) => anim.cancel()), this._animations = [], cancelAnimationFrame(this._indRaf), this._indRaf = 0;
      let holder = this._track;
      PROGRESSBAR_VALUE_ATTRS.forEach((name) => holder.removeAttribute(name)), this.options.type === "circle" ? (holder.removeAttribute("role"), this._canvas.setAttribute("role", "img")) : (holder.setAttribute("role", "img"), holder.classList.add("cl-progress-bar-track--segmented"), this._fill.remove());
    }
    /** @private Restore the single-value DOM, ARIA and animation. */
    _exitSegmentMode() {
      let { type, max, value, indeterminate } = this.options, holder = this._track;
      this._syncLegend(null), this._segmentOwnsText ? (this._textEl.remove(), this._textEl = null, this._segmentOwnsText = !1) : this._textEl && (this._textEl.textContent = `${Math.round(this._pct())}%`), type === "circle" ? (this._canvas.removeAttribute("role"), this._canvas.removeAttribute("aria-label"), holder.setAttribute("role", "progressbar")) : (this._segmentEls.forEach((el) => el.remove()), this._segmentEls = [], holder.classList.remove("cl-progress-bar-track--segmented"), holder.removeAttribute("aria-label"), holder.setAttribute("role", "progressbar"), holder.prepend(this._fill)), holder.setAttribute("aria-valuemin", "0"), holder.setAttribute("aria-valuemax", String(max)), indeterminate || holder.setAttribute("aria-valuenow", String(value)), type === "circle" ? (this._drawCircle(), indeterminate && this._startIndeterminate()) : indeterminate && this._startBarIndeterminate(this._fill);
    }
    /** @private Paint segments (bar DOM or circle canvas), total text, legend and aria-label. */
    _renderSegments() {
      let segments = this._segments, isCircle = this.options.type === "circle";
      if ((isCircle ? this._canvas : this._track).setAttribute("aria-label", this._segmentSummary(segments)), isCircle ? this._drawCircle() : this._renderBarSegments(segments), this.options.showText) {
        let total = segments.reduce((sum, segment) => sum + segment.percent, 0);
        this._showSegmentText(total);
      }
      this._syncLegend(segments);
    }
    /** @private Reuse one absolutely positioned fill per segment so width changes animate. */
    _renderBarSegments(segments) {
      let offset = 0;
      segments.forEach((segment, i) => {
        let el = this._segmentEls[i];
        el || (el = document.createElement("div"), el.className = "cl-progress-bar-segment", el.dataset.segmentIndex = String(i), el.style.cssText = [
          "position: absolute;",
          "top: 0;",
          "bottom: 0;",
          "transition: left var(--cl-transition), width var(--cl-transition);"
        ].join(" "), this._track.appendChild(el), this._segmentEls.push(el)), el.style.left = toPercent(offset), el.style.width = toPercent(segment.percent), el.style.background = `var(${segment.token})`, offset += segment.percent;
      }), this._segmentEls.splice(segments.length).forEach((el) => el.remove());
    }
    /** @private Total percentage label (created here when single mode had none). */
    _showSegmentText(totalPct) {
      if (!this._textEl) {
        let isCircle = this.options.type === "circle";
        this._textEl = isCircle ? this._createCircleText(totalPct) : this._createBarText(totalPct), (isCircle ? this._canvas : this._track).after(this._textEl), this._segmentOwnsText = !0;
      }
      this._textEl.textContent = `${Math.round(totalPct)}%`;
    }
    /** @private "{label}: {percent}%" per segment, joined — the accessible name of the graphic. */
    _segmentSummary(segments) {
      return segments.length === 0 ? i18n_default.t("progress.noSegments") : segments.map((segment) => i18n_default.t("progress.segmentSummary", {
        label: this._segmentLabel(segment),
        percent: Math.round(segment.percent)
      })).join(i18n_default.t("progress.segmentSeparator"));
    }
    /** @private Caller label, or the localized "Segment {n}" fallback. */
    _segmentLabel(segment) {
      return segment.label ?? i18n_default.t("progress.segmentFallbackLabel", { index: segment.index + 1 });
    }
    /** @private Create, refresh or remove the legend (segment mode + showLegend only). */
    _syncLegend(segments) {
      if (!segments || !this.options.showLegend) {
        this._legendEl && (this._legendEl.remove(), this._legendEl = null, this._setLegendLayout(!1));
        return;
      }
      if (!this._legendEl) {
        let legend = document.createElement("ul");
        legend.className = "cl-progress-legend", legend.style.cssText = [
          "display: flex;",
          "flex-wrap: wrap;",
          "gap: 4px 12px;",
          "flex: 1 0 100%;",
          "margin: 0;",
          "padding: 0;",
          "list-style: none;",
          "font-size: var(--cl-font-size-xs);",
          "color: var(--cl-text-secondary);",
          "font-family: var(--cl-font-family);"
        ].join(" "), this._setLegendLayout(!0), this.element.appendChild(legend), this._legendEl = legend;
      }
      this._legendEl.replaceChildren(...segments.map((segment) => this._createLegendItem(segment)));
    }
    /**
     * @private
     * Make room for the legend below the graphic; `on = false` restores the single-mode layout.
     */
    _setLegendLayout(on) {
      let wrapper = this.element;
      if (this.options.type !== "circle") {
        on ? (wrapper.style.setProperty("flex-wrap", "wrap"), this._track.style.setProperty("flex-grow", "1"), this._track.style.setProperty("flex-basis", "0%")) : (wrapper.style.removeProperty("flex-wrap"), this._track.style.removeProperty("flex-grow"), this._track.style.removeProperty("flex-basis"));
        return;
      }
      let diameter = CIRCLE_SIZE[this.options.size] || CIRCLE_SIZE.medium;
      if (on && !this._ringEl) {
        let ring = document.createElement("div");
        ring.className = "cl-progress-circle-ring", ring.style.cssText = [
          "display: inline-flex;",
          "align-items: center;",
          "justify-content: center;",
          "position: relative;",
          `width: ${diameter}px;`,
          `height: ${diameter}px;`
        ].join(" "), ring.append(...[this._canvas, this._textEl].filter(Boolean)), wrapper.prepend(ring), wrapper.style.setProperty("flex-direction", "column"), wrapper.style.setProperty("gap", "8px"), wrapper.style.setProperty("width", "auto"), wrapper.style.setProperty("height", "auto"), this._ringEl = ring;
      } else !on && this._ringEl && (wrapper.prepend(...this._ringEl.childNodes), this._ringEl.remove(), this._ringEl = null, wrapper.style.removeProperty("flex-direction"), wrapper.style.removeProperty("gap"), wrapper.style.setProperty("width", `${diameter}px`), wrapper.style.setProperty("height", `${diameter}px`));
    }
    /** @private One legend row: swatch (decorative) + label + "value (percent%)". */
    _createLegendItem(segment) {
      let item = document.createElement("li");
      item.className = "cl-progress-legend-item", item.dataset.segmentIndex = String(segment.index), item.style.cssText = "display: inline-flex; align-items: center; gap: 4px;";
      let swatch = document.createElement("span");
      swatch.className = "cl-progress-legend-swatch", swatch.setAttribute("aria-hidden", "true"), swatch.style.cssText = "display: inline-block; width: 8px; height: 8px; border-radius: var(--cl-radius-xs); flex: 0 0 auto;", swatch.style.background = `var(${segment.token})`;
      let label2 = document.createElement("span");
      label2.className = "cl-progress-legend-label", label2.style.color = "var(--cl-text)", label2.textContent = this._segmentLabel(segment);
      let value = document.createElement("span");
      return value.className = "cl-progress-legend-value", value.textContent = i18n_default.t("progress.legendValue", {
        value: this._formatNumber(segment.value),
        percent: Math.round(segment.percent)
      }), item.append(swatch, label2, value), item;
    }
    /** @private Locale-aware number (at most two decimals). */
    _formatNumber(value) {
      try {
        return new Intl.NumberFormat(i18n_default.getLang(), { maximumFractionDigits: 2 }).format(value);
      } catch {
        return String(Math.round(value * 100) / 100);
      }
    }
    /* ------------------------------------------------------------------ */
    /*  Internals                                                         */
    /* ------------------------------------------------------------------ */
    /**
     * @private
     * @returns {number} Percentage value (0-100)
     */
    _pct() {
      let { value, max } = this.options;
      return max <= 0 ? 0 : Math.max(0, Math.min(100, value / max * 100));
    }
  };

  // lib/ui_components/utils/security.js
  function escapeHtml(str) {
    return str == null ? "" : (typeof str != "string" && (str = String(str)), str.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;"));
  }
  function hasSqlInjectionRisk(str) {
    return typeof str != "string" ? !1 : [
      /(\s|'|")OR(\s|'|")\d+=\d+/i,
      /(\s|'|")OR(\s|'|")'(\w+)'='(\w+)'/i,
      /;\s*DROP\s+TABLE/i,
      /;\s*DELETE\s+FROM/i,
      /;\s*UPDATE\s+\w+\s+SET/i,
      /--\s/,
      /#\s/,
      /UNION\s+SELECT/i
    ].some((pattern) => pattern.test(str));
  }
  function hasPathTraversalRisk(str) {
    return typeof str != "string" ? !1 : [
      /\.\.[/\\]/,
      /%2e%2e[/\\]/i,
      /^[/\\]/,
      /^[a-zA-Z]:[/\\]/
    ].some((pattern) => pattern.test(str));
  }

  // lib/ui_components/utils/component-state.js
  function cloneState(value) {
    return typeof structuredClone == "function" ? structuredClone(value) : JSON.parse(JSON.stringify(value));
  }
  function createComponentState(initialState, transitions = {}) {
    let currentState = cloneState(initialState), listeners = /* @__PURE__ */ new Set();
    function snapshot() {
      return cloneState(currentState);
    }
    function can(event) {
      return typeof transitions[event] == "function";
    }
    function replace(nextState) {
      let previousState = snapshot();
      currentState = cloneState(nextState);
      let nextSnapshot = snapshot();
      for (let listener of listeners)
        listener(nextSnapshot, previousState, "REPLACE", null);
      return nextSnapshot;
    }
    function send(event, payload = null) {
      let transition = transitions[event];
      if (typeof transition != "function")
        throw new Error(`Unknown component state event: ${event}`);
      let previousState = snapshot(), nextState = transition(snapshot(), payload);
      if (!nextState || typeof nextState != "object")
        throw new Error(`Transition "${event}" must return a state object.`);
      currentState = cloneState(nextState);
      let nextSnapshot = snapshot();
      for (let listener of listeners)
        listener(nextSnapshot, previousState, event, payload);
      return nextSnapshot;
    }
    function subscribe(listener) {
      return listeners.add(listener), () => listeners.delete(listener);
    }
    return {
      snapshot,
      send,
      can,
      replace,
      subscribe
    };
  }

  // lib/ui_components/form/TextInput/TextInput.js
  var TextInput = class {
    constructor(options = {}) {
      this.options = {
        type: "text",
        placeholder: "",
        value: "",
        label: "",
        size: "medium",
        disabled: !1,
        readonly: !1,
        required: !1,
        error: "",
        hint: "",
        maxLength: null,
        width: "100%",
        autocomplete: null,
        enableSecurity: !0,
        onChange: null,
        onBlur: null,
        ...options
      }, this.input = null, this.message = null, this._ariaInvalid = !1, this.element = this._create(), this._state = createComponentState(this._buildInitialState(), {
        MOUNT: (state3) => ({ ...state3, lifecycle: "mounted" }),
        DESTROY: (state3) => ({ ...state3, lifecycle: "destroyed" }),
        SHOW: (state3) => ({ ...state3, visibility: "visible" }),
        HIDE: (state3) => ({ ...state3, visibility: "hidden" }),
        FOCUS: (state3) => state3.availability === "disabled" ? state3 : { ...state3, interaction: "focused" },
        BLUR: (state3) => ({ ...state3, interaction: "idle" }),
        SET_VALUE: (state3, payload) => ({
          ...state3,
          value: String(payload?.value ?? "")
        }),
        CLEAR: (state3) => ({
          ...state3,
          value: "",
          validation: this._defaultValidationState()
        }),
        SET_DISABLED: (state3, payload) => ({
          ...state3,
          availability: payload?.disabled ? "disabled" : "enabled",
          interaction: payload?.disabled ? "idle" : state3.interaction
        }),
        SET_ERROR: (state3, payload) => ({
          ...state3,
          validation: {
            status: "error",
            message: String(payload?.error ?? ""),
            display: payload?.display !== !1
          }
        }),
        CLEAR_ERROR: (state3) => ({
          ...state3,
          validation: this._defaultValidationState()
        })
      }), this._applyState();
    }
    _buildInitialState() {
      return {
        lifecycle: "created",
        visibility: "visible",
        availability: this.options.disabled ? "disabled" : "enabled",
        interaction: "idle",
        value: String(this.options.value ?? ""),
        readonly: !!this.options.readonly,
        validation: this.options.error ? { status: "error", message: this.options.error } : this._defaultValidationState()
      };
    }
    _defaultValidationState() {
      return this.options.hint ? { status: "hint", message: this.options.hint } : { status: "idle", message: "" };
    }
    _limitInputValue(value) {
      let text2 = String(value ?? ""), configured = this.options.maxLength;
      if (configured == null || configured === "") return text2;
      let limit = Number(configured);
      return Number.isInteger(limit) && limit >= 0 && text2.length > limit ? text2.slice(0, limit) : text2;
    }
    _create() {
      let {
        label: label2,
        type,
        placeholder,
        value,
        size,
        disabled,
        readonly,
        required,
        error,
        hint,
        maxLength,
        width,
        autocomplete
      } = this.options, sizeStyles = {
        small: { height: "32px", padding: "0 8px", fontSize: "var(--cl-font-size-md)" },
        medium: { height: "40px", padding: "0 12px", fontSize: "var(--cl-font-size-lg)" },
        large: { height: "48px", padding: "0 16px", fontSize: "var(--cl-font-size-xl)" }
      }[size] || { height: "40px", padding: "0 12px", fontSize: "var(--cl-font-size-lg)" }, container = document.createElement("div");
      if (container.className = "text-input-container", container.style.cssText = `
            display: flex;
            flex-direction: column;
            gap: 4px;
            width: ${width};
            max-width: 100%;
            min-width: 0;
        `, label2) {
        let labelEl = document.createElement("label");
        if (labelEl.className = "text-input__label", labelEl.innerHTML = escapeHtml(label2), required) {
          let requiredMark = document.createElement("span");
          requiredMark.style.cssText = "color: var(--cl-danger); margin-left: 2px;", requiredMark.textContent = "*", labelEl.appendChild(requiredMark);
        }
        labelEl.style.cssText = "font-size: var(--cl-font-size-md); font-weight: 500; color: var(--cl-text);", container.appendChild(labelEl);
      }
      let input = document.createElement("input");
      if (input.className = "text-input", input.type = type, input.placeholder = placeholder, input.value = value, input.disabled = disabled, input.readOnly = readonly, autocomplete && (input.autocomplete = autocomplete), maxLength && (input.maxLength = maxLength), input.style.cssText = `
            box-sizing: border-box;
            width: 100%;
            height: ${sizeStyles.height};
            padding: ${sizeStyles.padding};
            font-size: ${sizeStyles.fontSize};
            font-family: inherit;
            border: 1px solid ${error ? "var(--cl-danger)" : "var(--cl-border)"};
            border-radius: var(--cl-radius-md);
            outline: none;
            transition: all var(--cl-transition);
            background: ${disabled ? "var(--cl-bg-secondary)" : "var(--cl-bg)"};
            color: ${disabled ? "var(--cl-text-placeholder)" : "var(--cl-text)"};
        `, input.addEventListener("focus", () => {
        this.send("FOCUS");
      }), input.addEventListener("blur", () => {
        this.send("BLUR"), this.options.enableSecurity && this._validateSecurity(input.value), this.options.onBlur && this.options.onBlur(input.value);
      }), input.addEventListener("input", () => {
        let limitedValue = this._limitInputValue(input.value);
        limitedValue !== input.value && (input.value = limitedValue), this.snapshot().validation.status === "error" && this.send("CLEAR_ERROR"), this.send("SET_VALUE", { value: limitedValue }), this.options.onChange && this.options.onChange(limitedValue);
      }), container.appendChild(input), this.input = input, error || hint) {
        let message = document.createElement("span");
        message.className = error ? "text-input__error" : "text-input__hint", message.textContent = error || hint, message.style.cssText = `
                font-size: var(--cl-font-size-sm);
                color: ${error ? "var(--cl-danger)" : "var(--cl-text-muted)"};
            `, container.appendChild(message), this.message = message;
      }
      return container;
    }
    _syncOptionsFromState(state3) {
      this.options.value = state3.value, this.options.disabled = state3.availability === "disabled", this.options.error = state3.validation.status === "error" ? state3.validation.message : "";
    }
    _applyState() {
      let state3 = this.snapshot();
      if (this.element && (this.element.style.display = state3.visibility === "hidden" ? "none" : ""), this.input) {
        this.input.value = state3.value, this.input.disabled = state3.availability === "disabled", this.input.readOnly = state3.readonly, this.input.style.background = state3.availability === "disabled" ? "var(--cl-bg-secondary)" : "var(--cl-bg)", this.input.style.color = state3.availability === "disabled" ? "var(--cl-text-placeholder)" : "var(--cl-text)", this.input.style.cursor = state3.availability === "disabled" ? "not-allowed" : "text";
        let invalid = state3.validation.status === "error";
        invalid !== this._ariaInvalid && (invalid ? this.input.setAttribute("aria-invalid", "true") : this.input.removeAttribute("aria-invalid"), this._ariaInvalid = invalid), state3.validation.status === "error" ? (this.input.style.borderColor = "var(--cl-danger)", this.input.style.boxShadow = "0 0 0 3px rgba(var(--cl-danger-rgb), 0.1)") : state3.interaction === "focused" && state3.availability !== "disabled" ? (this.input.style.borderColor = "var(--cl-primary)", this.input.style.boxShadow = "0 0 0 3px rgba(var(--cl-primary-rgb), 0.1)") : (this.input.style.borderColor = "var(--cl-border)", this.input.style.boxShadow = "none");
      }
      let messageText = state3.validation.display === !1 ? "" : state3.validation.message;
      if (!this.message && messageText) {
        let message = document.createElement("span");
        message.className = state3.validation.status === "error" ? "text-input__error" : "text-input__hint", message.style.cssText = "font-size: var(--cl-font-size-sm);", this.element.appendChild(message), this.message = message;
      }
      this.message && (this.message.textContent = messageText, this.message.className = state3.validation.status === "error" ? "text-input__error" : "text-input__hint", this.message.style.color = state3.validation.status === "error" ? "var(--cl-danger)" : "var(--cl-text-muted)");
    }
    _validateSecurity(value) {
      if (!value) return !0;
      let sqlRisk = hasSqlInjectionRisk(value), pathRisk = hasPathTraversalRisk(value);
      return sqlRisk ? (this.setError("Security Alert: SQL Injection risk detected."), console.warn("[Security] SQL Injection pattern found:", value), !1) : pathRisk ? (this.setError("Security Alert: Path Traversal risk detected."), console.warn("[Security] Path Traversal pattern found:", value), !1) : (this.clearError(), !0);
    }
    snapshot() {
      return this._state.snapshot();
    }
    send(event, payload = null) {
      let nextState = this._state.send(event, payload);
      return this._syncOptionsFromState(nextState), this._applyState(), nextState;
    }
    getValue() {
      return this.snapshot().value;
    }
    setValue(value) {
      this.send("SET_VALUE", { value });
    }
    clear() {
      this.send("CLEAR");
    }
    setDisabled(disabled) {
      this.send("SET_DISABLED", { disabled });
    }
    /**
     * 設定錯誤。display:false 只標示錯誤狀態（紅框、aria-invalid），不在輸入框下方顯示文字，
     * 供自行顯示錯誤文字的外層使用。
     */
    setError(error, { display = !0 } = {}) {
      this.send("SET_ERROR", { error, display });
    }
    clearError() {
      this.send("CLEAR_ERROR");
    }
    show() {
      this.send("SHOW");
    }
    hide() {
      this.send("HIDE");
    }
    focus() {
      this.input?.focus?.();
    }
    mount(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && (target.appendChild(this.element), this.send("MOUNT")), this;
    }
    destroy() {
      this.send("DESTROY"), this.element?.parentNode && this.element.remove();
    }
  };

  // lib/ui_components/utils/field-error.js
  var FIELD_ERROR_CONTRACT = /* @__PURE__ */ Symbol.for("bricks4agent.fieldErrorContract"), fieldErrorSeq = 0, toList = (value) => (Array.isArray(value) ? value : [value]).filter(Boolean);
  function state(owner) {
    return owner.__fieldError || (owner.__fieldError = { targets: [], visuals: [], messageEl: null, saved: /* @__PURE__ */ new Map() }), owner.__fieldError;
  }
  function addDescribedBy(target, id) {
    let ids3 = (target.getAttribute("aria-describedby") || "").split(/\s+/).filter(Boolean);
    ids3.includes(id) || ids3.push(id), target.setAttribute("aria-describedby", ids3.join(" "));
  }
  function removeDescribedBy(target, id) {
    let ids3 = (target.getAttribute("aria-describedby") || "").split(/\s+/).filter((item) => item && item !== id);
    ids3.length ? target.setAttribute("aria-describedby", ids3.join(" ")) : target.removeAttribute("aria-describedby");
  }
  function remember(entry, element) {
    return entry.saved.has(element) || entry.saved.set(element, {
      ariaInvalid: element.getAttribute("aria-invalid"),
      outline: element.style.outline,
      outlineOffset: element.style.outlineOffset
    }), entry.saved.get(element);
  }
  function restore(entry, element, { aria = !1, visual = !1 } = {}) {
    let saved = entry.saved.get(element);
    saved && (aria && (saved.ariaInvalid === null ? element.removeAttribute("aria-invalid") : element.setAttribute("aria-invalid", saved.ariaInvalid)), visual && (element.style.outline = saved.outline, element.style.outlineOffset = saved.outlineOffset));
  }
  function unmark(entry) {
    entry.messageEl && entry.targets.forEach((target) => removeDescribedBy(target, entry.messageEl.id)), entry.targets.forEach((target) => restore(entry, target, { aria: !0 })), entry.visuals.forEach((element) => restore(entry, element, { visual: !0 })), entry.targets = [], entry.visuals = [], entry.saved.clear();
  }
  function mark(entry, targets, visuals) {
    let sameTargets = targets.length === entry.targets.length && targets.every((t2, i) => t2 === entry.targets[i]), sameVisuals = visuals.length === entry.visuals.length && visuals.every((v, i) => v === entry.visuals[i]);
    (!sameTargets || !sameVisuals) && unmark(entry), targets.forEach((target) => {
      remember(entry, target), target.setAttribute("aria-invalid", "true");
    }), visuals.forEach((element) => {
      remember(entry, element), element.style.outline = "1px solid var(--cl-danger)", element.style.outlineOffset = "-1px";
    }), entry.targets = targets, entry.visuals = visuals;
  }
  function removeMessage(entry) {
    entry.messageEl && (entry.targets.forEach((target) => removeDescribedBy(target, entry.messageEl.id)), entry.messageEl.remove(), entry.messageEl = null);
  }
  function placeMessage(entry, { container, after, fullRow }) {
    if (!entry.messageEl) {
      let el2 = document.createElement("div");
      el2.className = "b4a-field-error", el2.id = `b4a-field-error-${++fieldErrorSeq}`, el2.setAttribute("role", "alert"), el2.style.cssText = "margin-top:4px;font-size:var(--cl-font-size-sm);line-height:1.4;color:var(--cl-danger);", entry.messageEl = el2;
    }
    let el = entry.messageEl;
    if (el.style.flexBasis = fullRow ? "100%" : "", el.style.gridColumn = fullRow ? "1 / -1" : "", after) {
      let parent = after.parentNode;
      return parent ? (after.nextSibling !== el && parent.insertBefore(el, after.nextSibling), !0) : (el.remove(), !1);
    }
    return container ? ((el.parentNode !== container || container.lastChild !== el) && container.appendChild(el), !0) : (el.remove(), !1);
  }
  function setFieldError(owner, message, {
    target,
    visual,
    container,
    after,
    fullRow = !1,
    display = !0
  } = {}) {
    if (!owner) return owner;
    let text2 = message == null ? "" : String(message);
    if (!text2) return clearFieldError(owner);
    let targets = toList(target);
    if (!targets.length) return owner;
    let visuals = visual === void 0 ? targets : toList(visual), entry = state(owner);
    if (mark(entry, targets, visuals), display === !1)
      return removeMessage(entry), owner;
    let placed = placeMessage(entry, {
      container: container || targets[0].parentElement,
      after,
      fullRow
    });
    return entry.messageEl.textContent = text2, targets.forEach((t2) => placed ? addDescribedBy(t2, entry.messageEl.id) : removeDescribedBy(t2, entry.messageEl.id)), owner;
  }
  function clearFieldError(owner) {
    let entry = owner?.__fieldError;
    return entry && (removeMessage(entry), unmark(entry)), owner;
  }

  // lib/ui_components/form/NumberInput/NumberInput.js
  var NumberInput = class {
    constructor(options = {}) {
      this.options = {
        label: "",
        value: null,
        min: 0,
        max: 100,
        step: 1,
        precision: 0,
        preserveInvalidDraft: !1,
        // opt in to host validation without normalizing invalid drafts
        disabled: !1,
        showButtons: !0,
        placeholder: "",
        width: "100%",
        size: "medium",
        onChange: null,
        className: "",
        ...options
      }, this.value = this.options.value !== null ? Number.parseFloat(this.options.value) : null, this.input = null, this.wrapper = null, this.decreaseBtn = null, this.increaseBtn = null, this.element = this._create(), this._state = createComponentState(this._buildInitialState(), {
        MOUNT: (state3) => ({ ...state3, lifecycle: "mounted" }),
        DESTROY: (state3) => ({ ...state3, lifecycle: "destroyed" }),
        SHOW: (state3) => ({ ...state3, visibility: "visible" }),
        HIDE: (state3) => ({ ...state3, visibility: "hidden" }),
        FOCUS: (state3) => state3.availability === "disabled" ? state3 : { ...state3, interaction: "focused" },
        BLUR: (state3) => ({ ...state3, interaction: "idle" }),
        SET_VALUE: (state3, payload) => ({
          ...state3,
          value: payload?.value === null || payload?.value === void 0 ? null : Number.parseFloat(payload.value)
        }),
        CLEAR: (state3) => ({ ...state3, value: null }),
        SET_DISABLED: (state3, payload) => ({
          ...state3,
          availability: payload?.disabled ? "disabled" : "enabled",
          interaction: payload?.disabled ? "idle" : state3.interaction
        }),
        INCREASE: (state3) => ({
          ...state3,
          value: this._clampValue((state3.value ?? this.options.min) + this.options.step)
        }),
        DECREASE: (state3) => ({
          ...state3,
          value: this._clampValue((state3.value ?? this.options.min) - this.options.step)
        })
      }), this._applyState();
    }
    _buildInitialState() {
      return {
        lifecycle: "created",
        visibility: "visible",
        availability: this.options.disabled ? "disabled" : "enabled",
        interaction: "idle",
        value: this.value
      };
    }
    _getSizeStyles() {
      let sizes = {
        small: { height: "32px", fontSize: "var(--cl-font-size-md)", btnWidth: "28px" },
        medium: { height: "40px", fontSize: "var(--cl-font-size-lg)", btnWidth: "32px" },
        large: { height: "48px", fontSize: "var(--cl-font-size-xl)", btnWidth: "40px" }
      };
      return sizes[this.options.size] || sizes.medium;
    }
    _create() {
      let { label: label2, required, disabled, width, placeholder, showButtons, className } = this.options, sizeStyles = this._getSizeStyles(), container = document.createElement("div");
      if (container.className = `number-input-container ${className}`, container.style.cssText = `display: flex; flex-direction: column; gap: 4px; width: ${width};`, label2) {
        let labelEl = document.createElement("label");
        if (labelEl.innerHTML = escapeHtml(label2), required) {
          let requiredMark = document.createElement("span");
          requiredMark.style.cssText = "color: var(--cl-danger); margin-left: 2px;", requiredMark.textContent = "*", labelEl.appendChild(requiredMark);
        }
        labelEl.style.cssText = "font-size: var(--cl-font-size-md); font-weight: 500; color: var(--cl-text);", container.appendChild(labelEl);
      }
      let wrapper = document.createElement("div");
      if (wrapper.className = "number-input__wrapper", wrapper.style.cssText = `
            display: flex;
            align-items: stretch;
            border: 1px solid var(--cl-border);
            border-radius: var(--cl-radius-md);
            overflow: hidden;
            height: ${sizeStyles.height};
            transition: all var(--cl-transition);
            background: ${disabled ? "var(--cl-bg-secondary)" : "var(--cl-bg)"};
        `, showButtons) {
        let decreaseBtn = this._createButton("-", () => this._decrease());
        wrapper.appendChild(decreaseBtn), this.decreaseBtn = decreaseBtn;
      }
      let input = document.createElement("input");
      if (input.type = "text", input.inputMode = "numeric", input.placeholder = placeholder, input.value = this.value !== null ? this._formatValue(this.value) : "", input.disabled = disabled, input.style.cssText = `
            flex: 1;
            min-width: 0;
            border: none;
            outline: none;
            text-align: center;
            font-size: ${sizeStyles.fontSize};
            font-family: inherit;
            background: transparent;
            color: ${disabled ? "var(--cl-text-placeholder)" : "var(--cl-text)"};
        `, input.addEventListener("focus", () => this.send("FOCUS")), input.addEventListener("blur", () => {
        let nextValue = input.value;
        this.send("BLUR"), this._validateAndUpdate(nextValue);
      }), input.addEventListener("keydown", (event) => {
        this.snapshot().availability !== "disabled" && (event.key === "ArrowUp" ? (event.preventDefault?.(), this._increase()) : event.key === "ArrowDown" ? (event.preventDefault?.(), this._decrease()) : event.key === "Enter" && this._validateAndUpdate(input.value));
      }), input.addEventListener("input", () => {
        this._adjustFontSize(input.value);
      }), wrapper.appendChild(input), this.input = input, showButtons) {
        let increaseBtn = this._createButton("+", () => this._increase());
        wrapper.appendChild(increaseBtn), this.increaseBtn = increaseBtn;
      }
      return this.wrapper = wrapper, container.appendChild(wrapper), container;
    }
    _createButton(text2, onClick) {
      let sizeStyles = this._getSizeStyles(), btn = document.createElement("button");
      return btn.type = "button", btn.textContent = text2, btn.disabled = this.options.disabled, btn.style.cssText = `
            width: ${sizeStyles.btnWidth};
            border: none;
            background: var(--cl-bg-secondary);
            color: var(--cl-text-secondary);
            font-size: var(--cl-font-size-xl);
            font-weight: bold;
            cursor: ${this.options.disabled ? "not-allowed" : "pointer"};
            transition: background var(--cl-transition-fast);
            display: flex;
            align-items: center;
            justify-content: center;
            padding: 0;
            margin: 0;
        `, btn.addEventListener("mouseenter", () => {
        this.snapshot().availability !== "disabled" && (btn.style.background = "var(--cl-border-light)");
      }), btn.addEventListener("mouseleave", () => {
        btn.style.background = "var(--cl-bg-secondary)";
      }), btn.addEventListener("mousedown", (event) => {
        event.preventDefault?.();
      }), btn.addEventListener("click", (event) => {
        event.preventDefault?.(), this.snapshot().availability !== "disabled" && onClick();
      }), btn;
    }
    _formatValue(value) {
      return value == null || isNaN(value) ? "" : this.options.precision > 0 ? Number(value).toFixed(this.options.precision) : String(Math.round(value));
    }
    _adjustFontSize(valueString) {
      if (!this.input) return;
      let len = valueString.length, sizeStyles = this._getSizeStyles(), baseSize = Number.parseInt(sizeStyles.fontSize, 10);
      if (len > 12) {
        let reduction = Math.ceil((len - 12) / 2), nextSize = Math.max(8, baseSize - reduction);
        this.input.style.fontSize = `${nextSize}px`;
      } else
        this.input.style.fontSize = sizeStyles.fontSize;
    }
    _clampValue(value) {
      return Math.max(this.options.min, Math.min(this.options.max, value));
    }
    _validateAndUpdate(inputValue) {
      let previous = this.value;
      if (this.options.preserveInvalidDraft) {
        let text2 = inputValue.trim(), draft = Number(text2);
        if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text2) || !Number.isFinite(draft) || draft < this.options.min || draft > this.options.max || this.options.precision === 0 && !Number.isInteger(draft)) return;
      }
      let num = Number.parseFloat(inputValue);
      if (Number.isNaN(num))
        inputValue.trim() === "" ? this.setValue(null, { emit: previous !== null }) : this.input && (this.input.value = this._formatValue(this.value));
      else {
        let next = this._clampValue(num);
        this.setValue(next, { emit: next !== previous });
      }
    }
    _syncOptionsFromState(state3) {
      this.value = state3.value, this.options.value = state3.value, this.options.disabled = state3.availability === "disabled";
    }
    _applyState({ syncValue = !0 } = {}) {
      let state3 = this.snapshot();
      if (this.element && (this.element.style.display = state3.visibility === "hidden" ? "none" : ""), this.input) {
        let text2 = this._formatValue(state3.value);
        syncValue && (this.input.value = text2), this.input.disabled = state3.availability === "disabled", this.input.style.color = state3.availability === "disabled" ? "var(--cl-text-placeholder)" : "var(--cl-text)", this.input.style.cursor = state3.availability === "disabled" ? "not-allowed" : "text", this._adjustFontSize(syncValue ? text2 : this.input.value);
      }
      this.wrapper && (this.wrapper.style.background = state3.availability === "disabled" ? "var(--cl-bg-secondary)" : "var(--cl-bg)", state3.availability === "disabled" ? (this.wrapper.style.borderColor = "var(--cl-border)", this.wrapper.style.boxShadow = "none") : state3.interaction === "focused" ? (this.wrapper.style.borderColor = "var(--cl-primary)", this.wrapper.style.boxShadow = "0 0 0 3px rgba(var(--cl-primary-rgb), 0.1)") : (this.wrapper.style.borderColor = "var(--cl-border)", this.wrapper.style.boxShadow = "none")), [this.decreaseBtn, this.increaseBtn].filter(Boolean).forEach((btn) => {
        btn.disabled = state3.availability === "disabled", btn.style.cursor = state3.availability === "disabled" ? "not-allowed" : "pointer", btn.style.color = state3.availability === "disabled" ? "var(--cl-text-placeholder)" : "var(--cl-text-secondary)", btn.style.background = "var(--cl-bg-secondary)";
      });
    }
    snapshot() {
      return this._state.snapshot();
    }
    send(event, payload = null) {
      let nextState = this._state.send(event, payload);
      return this._syncOptionsFromState(nextState), this._applyState({ syncValue: event !== "FOCUS" && event !== "BLUR" }), nextState;
    }
    _increase() {
      this.snapshot().availability !== "disabled" && (this.send("INCREASE"), this.options.onChange && this.options.onChange(this.value));
    }
    _decrease() {
      this.snapshot().availability !== "disabled" && (this.send("DECREASE"), this.options.onChange && this.options.onChange(this.value));
    }
    getValue() {
      return this.value;
    }
    setValue(value, { emit = !1 } = {}) {
      let normalizedValue = value == null ? null : Number.parseFloat(value);
      return this.send("SET_VALUE", { value: normalizedValue }), emit && this.options.onChange && this.options.onChange(this.value), this;
    }
    clear() {
      this.send("CLEAR"), this.options.onChange && this.options.onChange(this.value);
    }
    setDisabled(disabled) {
      this.send("SET_DISABLED", { disabled });
    }
    /**
     * 標示欄位錯誤；空訊息等同 clearError()。
     * display:false 只標示錯誤狀態、不顯示文字，給自行顯示錯誤文字的外層（FormField、SearchForm）使用。
     */
    setError(message, { display = !0 } = {}) {
      return setFieldError(this, message, { target: this.input, visual: this.wrapper, container: this.element, display }), this;
    }
    /** 清除 setError 的標示與文字。 */
    clearError() {
      return clearFieldError(this), this;
    }
    get [FIELD_ERROR_CONTRACT]() {
      return !0;
    }
    show() {
      this.send("SHOW");
    }
    hide() {
      this.send("HIDE");
    }
    mount(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && (target.appendChild(this.element), this.send("MOUNT")), this;
    }
    destroy() {
      this.send("DESTROY"), this.element?.parentNode && this.element.remove();
    }
  };

  // lib/ui_components/form/Dropdown/Dropdown.js
  var Dropdown = class _Dropdown {
    static VARIANTS = {
      BASIC: "basic",
      SEARCHABLE: "searchable"
    };
    constructor(options = {}) {
      this.options = {
        variant: "basic",
        items: [],
        placeholder: i18n_default.t("dropdown.placeholder"),
        value: null,
        onChange: null,
        size: "medium",
        disabled: !1,
        clearable: !1,
        width: "100%",
        // RWD:未指定時跟隨容器寬(原固定 200px 在窄容器會溢出);呼叫端仍可傳固定寬
        menuMinWidth: null,
        emptyText: i18n_default.t("dropdown.emptyText"),
        footer: null,
        ...options
      }, this.isOpen = !1, this.selectedValue = this.options.value, this.filteredItems = [...this.options.items], this.highlightIndex = -1, this.filterQuery = "", this.input = null, this.display = null, this.arrow = null, this.menu = null, this.selector = null, this.container = null, this.element = this._createElement(), this._state = createComponentState(this._buildInitialState(), {
        MOUNT: (state3) => ({ ...state3, lifecycle: "mounted" }),
        DESTROY: (state3) => ({ ...state3, lifecycle: "destroyed", open: !1 }),
        SHOW: (state3) => ({ ...state3, visibility: "visible" }),
        HIDE: (state3) => ({ ...state3, visibility: "hidden", open: !1 }),
        OPEN: (state3) => state3.availability === "disabled" || state3.open ? state3 : {
          ...state3,
          open: !0,
          filteredItems: this.options.variant === _Dropdown.VARIANTS.SEARCHABLE ? [...this.options.items] : state3.filteredItems
        },
        CLOSE: (state3) => ({
          ...state3,
          open: !1,
          highlightIndex: -1,
          // Search text is only a filter, never a selectable value. Clearing it
          // when the menu closes restores the committed option label (or the
          // placeholder) instead of displaying an uncommitted arbitrary string.
          filterQuery: ""
        }),
        TOGGLE: (state3) => state3.open ? { ...state3, open: !1, highlightIndex: -1, filterQuery: "" } : state3.availability === "disabled" ? state3 : {
          ...state3,
          open: !0,
          filteredItems: this.options.variant === _Dropdown.VARIANTS.SEARCHABLE ? [...this.options.items] : state3.filteredItems
        },
        SET_VALUE: (state3, payload) => ({
          ...state3,
          selectedValue: payload?.value ?? null,
          filterQuery: "",
          open: !1,
          highlightIndex: -1
        }),
        CLEAR: (state3) => ({
          ...state3,
          selectedValue: null,
          filterQuery: "",
          filteredItems: [...this.options.items],
          open: !1,
          highlightIndex: -1
        }),
        SET_ITEMS: (state3, payload) => ({
          ...state3,
          filteredItems: [...payload?.items ?? []],
          highlightIndex: -1
        }),
        SET_DISABLED: (state3, payload) => ({
          ...state3,
          availability: payload?.disabled ? "disabled" : "enabled",
          open: payload?.disabled ? !1 : state3.open,
          highlightIndex: payload?.disabled ? -1 : state3.highlightIndex
        }),
        FILTER: (state3, payload) => {
          let query = String(payload?.query ?? ""), normalizedQuery = query.trim().toLocaleLowerCase(), filteredItems = normalizedQuery ? this.options.items.filter(
            (item) => String(item.label).toLocaleLowerCase().includes(normalizedQuery)
          ) : [...this.options.items];
          return {
            ...state3,
            filterQuery: query,
            filteredItems,
            open: !0,
            highlightIndex: -1
          };
        },
        SET_HIGHLIGHT: (state3, payload) => ({
          ...state3,
          highlightIndex: payload?.index ?? -1
        })
      }), this._bindEvents(), this._applyState();
    }
    _buildInitialState() {
      return {
        lifecycle: "created",
        visibility: "visible",
        availability: this.options.disabled ? "disabled" : "enabled",
        open: !1,
        selectedValue: this.options.value,
        filteredItems: [...this.options.items],
        highlightIndex: -1,
        filterQuery: ""
      };
    }
    _getSizeStyles() {
      let sizes = {
        small: { padding: "6px 10px", fontSize: "var(--cl-font-size-sm)", height: "30px" },
        medium: { padding: "8px 12px", fontSize: "var(--cl-font-size-lg)", height: "36px" },
        large: { padding: "10px 14px", fontSize: "var(--cl-font-size-xl)", height: "44px" }
      };
      return sizes[this.options.size] || sizes.medium;
    }
    _createElement() {
      let { variant, placeholder, disabled, width, menuMinWidth } = this.options, sizeStyles = this._getSizeStyles(), isSearchable = variant === _Dropdown.VARIANTS.SEARCHABLE, container = document.createElement("div");
      container.className = `dropdown dropdown--${variant}`, container.style.cssText = `
            position: relative;
            display: inline-block;
            width: ${width};
            max-width: 100%;
            min-width: 0;
            box-sizing: border-box;
            font-family: inherit;
        `;
      let selector = document.createElement("div");
      if (selector.className = "dropdown__selector", selector.style.cssText = `
            display: flex;
            align-items: center;
            gap: 8px;
            min-height: ${sizeStyles.height};
            box-sizing: border-box;
            min-width: 0;
            padding: ${sizeStyles.padding};
            background: var(--cl-bg);
            border: 1px solid var(--cl-border);
            border-radius: var(--cl-radius-md);
            cursor: ${disabled ? "not-allowed" : "pointer"};
            transition: all var(--cl-transition);
            opacity: ${disabled ? "0.6" : "1"};
        `, isSearchable) {
        let input = document.createElement("input");
        input.className = "dropdown__input", input.type = "text", input.placeholder = placeholder, input.disabled = disabled, input.style.cssText = `
                flex: 1;
                width: 0;
                min-width: 0;
                box-sizing: border-box;
                border: none;
                outline: none;
                font-size: ${sizeStyles.fontSize};
                color: var(--cl-text);
                background: transparent;
                cursor: ${disabled ? "not-allowed" : "text"};
            `, selector.appendChild(input), this.input = input;
      } else {
        let display = document.createElement("span");
        display.className = "dropdown__display", display.textContent = placeholder, display.style.cssText = `
                flex: 1;
                min-width: 0;
                font-size: ${sizeStyles.fontSize};
                color: var(--cl-text-placeholder);
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
            `, selector.appendChild(display), this.display = display;
      }
      let icons = document.createElement("div");
      icons.className = "dropdown__icons", icons.style.cssText = `
            position: static;
            transform: none;
            flex: 0 0 auto;
            display: flex;
            gap: 4px;
            align-items: center;
        `;
      let arrow = document.createElement("span");
      arrow.className = "dropdown__arrow", this._arrowIcon = new Icon({ name: "chevron-down", size: 12, color: "var(--cl-text-secondary)" }), this._arrowIcon.mount(arrow), arrow.style.cssText = "display: flex; transition: transform var(--cl-transition);", icons.appendChild(arrow), selector.appendChild(icons);
      let menu = document.createElement("div");
      return menu.className = "dropdown__menu", menu.style.cssText = `
            position: absolute;
            top: 100%;
            left: 0;
            right: 0;
            margin-top: 4px;
            background: var(--cl-bg);
            border: 1px solid var(--cl-border);
            border-radius: var(--cl-radius-md);
            box-shadow: var(--cl-shadow-md);
            max-height: 240px;
            min-width: ${menuMinWidth || "100%"};
            overflow-y: auto;
            z-index: 1000;
            display: none;
        `, container.appendChild(selector), container.appendChild(menu), this.container = container, this.selector = selector, this.menu = menu, this.arrow = arrow, container;
    }
    _syncLegacyFields(state3) {
      this.isOpen = state3.open, this.selectedValue = state3.selectedValue, this.filteredItems = [...state3.filteredItems], this.highlightIndex = state3.highlightIndex, this.filterQuery = state3.filterQuery, this.options.disabled = state3.availability === "disabled";
    }
    _applyState() {
      let state3 = this.snapshot();
      if (this._syncLegacyFields(state3), this.container && (this.container.style.display = state3.visibility === "hidden" ? "none" : "inline-block"), this.selector && (this.selector.style.cursor = state3.availability === "disabled" ? "not-allowed" : "pointer", this.selector.style.opacity = state3.availability === "disabled" ? "0.6" : "1", this.selector.style.background = state3.availability === "disabled" ? "var(--cl-bg-secondary)" : "var(--cl-bg)", this.selector.style.borderColor = state3.open ? "var(--cl-primary)" : "var(--cl-border)"), this.input) {
        this.input.disabled = state3.availability === "disabled", this.input.style.cursor = state3.availability === "disabled" ? "not-allowed" : "text";
        let selectedItem = this._findItem(state3.selectedValue);
        this.input.value = state3.filterQuery || selectedItem?.label || "";
      }
      if (this.display) {
        let selectedItem = this._findItem(state3.selectedValue);
        selectedItem ? (this.display.textContent = selectedItem.label, this.display.style.color = "var(--cl-text)") : (this.display.textContent = this.options.placeholder, this.display.style.color = "var(--cl-text-placeholder)");
      }
      this.arrow && (this.arrow.style.transform = state3.open ? "rotate(180deg)" : "rotate(0deg)"), this.menu && (this._portalMenu(state3.open), this.menu.style.display = state3.open ? "block" : "none"), this._syncGlobalListeners(state3.open && state3.lifecycle !== "destroyed"), state3.open ? (this._renderItems(), this._positionMenu()) : this.menu && (this._itemIcons?.forEach((icon) => icon.destroy()), this._itemIcons = [], this.menu.replaceChildren());
    }
    _valuesEqual(left, right) {
      return left == null || right === null || right === void 0 ? left === right : String(left) === String(right);
    }
    _findItem(value) {
      return this.options.items.find((item) => this._valuesEqual(item.value, value)) || null;
    }
    _renderItems(menu = this.menu) {
      if (!menu) return;
      let state3 = this.snapshot(), { emptyText, placeholder } = this.options;
      if (this._itemIcons?.forEach((icon) => icon.destroy()), this._itemIcons = [], menu.innerHTML = "", state3.filteredItems.length === 0) {
        let empty = document.createElement("div");
        empty.className = "dropdown__empty", empty.textContent = emptyText, empty.style.cssText = `
                padding: 12px;
                text-align: center;
                color: var(--cl-text-placeholder);
                font-size: var(--cl-font-size-md);
            `, menu.appendChild(empty), this._appendFooter(menu);
        return;
      }
      let emptyOption = document.createElement("div");
      emptyOption.className = "dropdown__option dropdown__option--empty", emptyOption.dataset.value = "", emptyOption.dataset.index = "-1";
      let isEmptySelected = state3.selectedValue === null || state3.selectedValue === "" || state3.selectedValue === void 0;
      emptyOption.style.cssText = `
            padding: 10px 12px;
            cursor: pointer;
            transition: background var(--cl-transition-fast);
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: var(--cl-font-size-lg);
            color: var(--cl-text-placeholder);
            font-style: italic;
            background: ${isEmptySelected ? "var(--cl-primary-light)" : "transparent"};
        `;
      let emptyLabel = document.createElement("span");
      emptyLabel.textContent = placeholder || "-- Select --", emptyOption.appendChild(emptyLabel), emptyOption.addEventListener("mouseenter", () => {
        isEmptySelected || (emptyOption.style.background = "var(--cl-bg-secondary)");
      }), emptyOption.addEventListener("mouseleave", () => {
        isEmptySelected || (emptyOption.style.background = "transparent");
      }), emptyOption.addEventListener("click", () => {
        state3.availability !== "disabled" && this._clearSelection();
      }), menu.appendChild(emptyOption), state3.filteredItems.forEach((item, index) => {
        let option = document.createElement("div");
        option.className = "dropdown__option", option.dataset.value = item.value, option.dataset.index = String(index);
        let isSelected = this._valuesEqual(item.value, state3.selectedValue), isDisabled = !!item.disabled, isHighlighted = index === state3.highlightIndex;
        option.style.cssText = `
                padding: 10px 12px;
                cursor: ${isDisabled ? "not-allowed" : "pointer"};
                transition: background var(--cl-transition-fast);
                display: flex;
                align-items: center;
                justify-content: space-between;
                gap: 8px;
                white-space: nowrap;
                font-size: var(--cl-font-size-lg);
                color: ${isDisabled ? "var(--cl-text-light)" : "var(--cl-text)"};
                background: ${isSelected ? "var(--cl-primary-light)" : isHighlighted ? "var(--cl-bg-secondary)" : "transparent"};
            `;
        let labelSpan = document.createElement("span");
        if (labelSpan.textContent = item.label, option.appendChild(labelSpan), isSelected) {
          let check3 = document.createElement("span"), checkIcon = new Icon({ name: "check", size: 14, color: "var(--cl-primary)" });
          checkIcon.mount(check3), this._itemIcons.push(checkIcon), option.appendChild(check3);
        }
        isDisabled || (option.addEventListener("mouseenter", () => {
          isSelected || (option.style.background = "var(--cl-bg-secondary)");
        }), option.addEventListener("mouseleave", () => {
          isSelected || (option.style.background = "transparent");
        }), option.addEventListener("click", () => {
          this._selectItem(item);
        })), menu.appendChild(option);
      }), this._appendFooter(menu);
    }
    _appendFooter(menu) {
      let footer = this.options.footer;
      if (!footer) return;
      let element = footer.element || footer;
      element instanceof Element && (element.classList.add("dropdown__footer"), menu.appendChild(element));
    }
    _clearSelection() {
      this.send("CLEAR"), this.options.onChange && this.options.onChange(null, null);
    }
    _bindEvents() {
      this.selector.addEventListener("click", () => {
        this.snapshot().availability !== "disabled" && (this.options.variant === _Dropdown.VARIANTS.SEARCHABLE && this.snapshot().open || this.toggle());
      }), this.options.variant === _Dropdown.VARIANTS.SEARCHABLE && this.input && (this.input.addEventListener("input", (event) => {
        this.snapshot().availability !== "disabled" && this._filterItems(event.target.value);
      }), this.input.addEventListener("focus", () => {
        this.snapshot().availability !== "disabled" && this.open();
      }), this.input.addEventListener("keydown", (event) => {
        this.snapshot().availability !== "disabled" && this._handleKeydown(event);
      })), this._onDocumentClick = (event) => {
        !this.container.contains(event.target) && !this.menu?.contains(event.target) && this.close();
      }, this._onViewportChange = () => {
        this.snapshot().open && this._positionMenu();
      }, this._globalListenersAttached = !1, this.selector.addEventListener("mouseenter", () => {
        this.snapshot().availability !== "disabled" && (this.selector.style.borderColor = "var(--cl-primary)");
      }), this.selector.addEventListener("mouseleave", () => {
        this.snapshot().open || (this.selector.style.borderColor = "var(--cl-border)");
      });
    }
    // 全域監聽只在選單展開期間掛載;開啟點擊 dispatch 中同步掛上(contains 守衛使其對本次點擊 no-op)。
    // 視窗縮放與捲動時重新定位浮出的清單。
    _syncGlobalListeners(open) {
      open !== this._globalListenersAttached && (this._globalListenersAttached = open, open ? (document.addEventListener("click", this._onDocumentClick), window.addEventListener("resize", this._onViewportChange), window.addEventListener("scroll", this._onViewportChange, !0)) : (document.removeEventListener("click", this._onDocumentClick), window.removeEventListener("resize", this._onViewportChange), window.removeEventListener("scroll", this._onViewportChange, !0)));
    }
    _handleKeydown(event) {
      let itemCount = this.snapshot().filteredItems.length;
      switch (event.key) {
        case "ArrowDown":
          event.preventDefault?.(), this.snapshot().open || this.open(), this.send("SET_HIGHLIGHT", {
            index: Math.min(this.snapshot().highlightIndex + 1, itemCount - 1)
          }), this._scrollToHighlight();
          break;
        case "ArrowUp":
          event.preventDefault?.(), this.send("SET_HIGHLIGHT", {
            index: Math.max(this.snapshot().highlightIndex - 1, 0)
          }), this._scrollToHighlight();
          break;
        case "Enter":
          event.preventDefault?.(), this.snapshot().highlightIndex >= 0 && this.snapshot().filteredItems[this.snapshot().highlightIndex] && this._selectItem(this.snapshot().filteredItems[this.snapshot().highlightIndex]);
          break;
        case "Escape":
          this.isOpen && event.preventDefault?.(), this.close();
          break;
      }
    }
    _scrollToHighlight() {
      (this.menu?.querySelectorAll(".dropdown__option") || [])[this.snapshot().highlightIndex]?.scrollIntoView?.({ block: "nearest" });
    }
    _filterItems(query) {
      this.send("FILTER", { query });
    }
    _selectItem(item) {
      this.input?.blur?.(), this.send("SET_VALUE", { value: item.value }), this.options.onChange && this.options.onChange(item.value, item), globalThis.queueMicrotask?.(() => this.close());
    }
    snapshot() {
      return this._state.snapshot();
    }
    send(event, payload = null) {
      let nextState = this._state.send(event, payload);
      return event === "SET_ITEMS" && (this.options.items = [...payload?.items ?? []], this._findItem(nextState.selectedValue) || this._state.replace({
        ...nextState,
        selectedValue: null,
        filteredItems: [...this.options.items]
      })), this._applyState(), this.snapshot();
    }
    open() {
      this.options.disabled || this.isOpen || this.send("OPEN");
    }
    close() {
      this.isOpen && this.send("CLOSE");
    }
    toggle() {
      this.send("TOGGLE");
    }
    getValue() {
      return this.selectedValue;
    }
    setValue(value) {
      this.send("SET_VALUE", { value });
    }
    setItems(items) {
      this.send("SET_ITEMS", { items });
    }
    setDisabled(disabled) {
      this.send("SET_DISABLED", { disabled });
    }
    /**
     * 標示欄位錯誤；空訊息等同 clearError()。
     * display:false 只標示錯誤狀態、不顯示文字，給自行顯示錯誤文字的外層（FormField、SearchForm）使用。
     */
    setError(message, { display = !0 } = {}) {
      return setFieldError(this, message, { target: this.input || this.selector, visual: this.selector, container: this.element, display }), this;
    }
    /** 清除 setError 的標示與文字。 */
    clearError() {
      return clearFieldError(this), this;
    }
    get [FIELD_ERROR_CONTRACT]() {
      return !0;
    }
    clear() {
      this.send("CLEAR");
    }
    show() {
      this.send("SHOW");
    }
    hide() {
      this.send("HIDE");
    }
    mount(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && (target.appendChild(this.element), this.send("MOUNT")), this;
    }
    destroy() {
      this.send("DESTROY"), this._arrowIcon?.destroy(), this._arrowIcon = null, this._itemIcons?.forEach((icon) => icon.destroy()), this._itemIcons = [], this._onDocumentClick && document.removeEventListener("click", this._onDocumentClick), this._onViewportChange && (window.removeEventListener("resize", this._onViewportChange), window.removeEventListener("scroll", this._onViewportChange, !0)), this.element?.parentNode && this.element.remove();
    }
    /**
     * 選項清單浮到最上層:打開時留在元件內(維持 DOM 契約),但改用 position:fixed 依選擇器
     * 座標定位,所以不受欄位寬度與上層容器 overflow/高度裁切、也不必調整上層元件高度;
     * 最小等於選擇器寬、依內容加寬(最多 560px 或視窗寬),視窗下方空間不足時翻到選擇器上方。
     * 若某個上層有 transform/filter(Modal、Drawer),fixed 的參考框是該元素,座標依其位置補償。
     */
    _portalMenu(open) {
      let menu = this.menu;
      menu && (open ? menu.dataset.floating = "fixed" : (delete menu.dataset.floating, delete menu.dataset.placement, menu.style.position = "absolute", menu.style.top = "100%", menu.style.left = "0", menu.style.right = "0", menu.style.bottom = "auto", menu.style.width = "", menu.style.minWidth = "", menu.style.maxWidth = "", menu.style.marginTop = "4px", menu.style.zIndex = "1000"));
    }
    _fixedContainingBlockOffset() {
      let ancestor = this.container?.parentElement;
      for (; ancestor && ancestor !== document.body && ancestor !== document.documentElement; ) {
        let style = window.getComputedStyle(ancestor);
        if (style.transform && style.transform !== "none" || style.perspective && style.perspective !== "none" || style.filter && style.filter !== "none" || /transform|perspective|filter/.test(style.willChange || "") || /paint|layout|strict|content/.test(style.contain || "")) {
          let rect = ancestor.getBoundingClientRect();
          return {
            top: rect.top + (parseFloat(style.borderTopWidth) || 0),
            left: rect.left + (parseFloat(style.borderLeftWidth) || 0)
          };
        }
        ancestor = ancestor.parentElement;
      }
      return { top: 0, left: 0 };
    }
    _positionMenu() {
      let menu = this.menu, anchor = this.selector;
      if (!menu || !anchor || !this.snapshot().open) return;
      let margin = 4, viewportTop = 8, viewportBottom = Math.max(viewportTop, window.innerHeight - 8), viewportRight = Math.max(0, window.innerWidth - 8), anchorRect = anchor.getBoundingClientRect();
      menu.style.position = "fixed", menu.style.right = "auto", menu.style.bottom = "auto", menu.style.marginTop = "0", menu.style.zIndex = "10050", menu.style.width = "max-content", menu.style.minWidth = `${Math.round(anchorRect.width)}px`, menu.style.maxWidth = `${Math.max(120, Math.min(560, viewportRight - 8))}px`;
      let rect = menu.getBoundingClientRect(), height = rect.height || menu.scrollHeight || 0, width = rect.width || menu.scrollWidth || anchorRect.width, spaceBelow = viewportBottom - anchorRect.bottom - margin, spaceAbove = anchorRect.top - viewportTop - margin, placeAbove = height > spaceBelow && spaceAbove > spaceBelow, top = placeAbove ? Math.max(viewportTop, anchorRect.top - margin - height) : anchorRect.bottom + margin, left = Math.max(8, Math.min(anchorRect.left, viewportRight - width)), offset = this._fixedContainingBlockOffset();
      menu.style.top = `${Math.round(top - offset.top)}px`, menu.style.left = `${Math.round(left - offset.left)}px`, menu.dataset.placement = placeAbove ? "top" : "bottom";
    }
  };

  // lib/ui_components/form/Checkbox/Checkbox.js
  var Checkbox = class _Checkbox {
    constructor(options = {}) {
      this.options = {
        label: "",
        checked: !1,
        value: !0,
        disabled: !1,
        size: "medium",
        onChange: null,
        ...options
      }, this.checked = !!this.options.checked, this.input = null, this.box = null, this.element = this._createElement(), this._state = createComponentState(this._buildInitialState(), {
        MOUNT: (state3) => ({ ...state3, lifecycle: "mounted" }),
        DESTROY: (state3) => ({ ...state3, lifecycle: "destroyed" }),
        SHOW: (state3) => ({ ...state3, visibility: "visible" }),
        HIDE: (state3) => ({ ...state3, visibility: "hidden" }),
        SET_CHECKED: (state3, payload) => ({
          ...state3,
          checked: !!payload?.checked
        }),
        TOGGLE: (state3) => ({
          ...state3,
          checked: !state3.checked
        }),
        SET_DISABLED: (state3, payload) => ({
          ...state3,
          availability: payload?.disabled ? "disabled" : "enabled"
        })
      }), this._applyState();
    }
    _buildInitialState() {
      return {
        lifecycle: "created",
        visibility: "visible",
        availability: this.options.disabled ? "disabled" : "enabled",
        checked: this.checked
      };
    }
    _getSizeStyles() {
      let sizes = {
        small: { box: "14px", font: "12px", gap: "6px" },
        medium: { box: "18px", font: "14px", gap: "8px" },
        large: { box: "22px", font: "16px", gap: "10px" }
      };
      return sizes[this.options.size] || sizes.medium;
    }
    _createElement() {
      let { label: label2, disabled } = this.options, sizeStyles = this._getSizeStyles(), container = document.createElement("label");
      container.className = "checkbox", container.style.cssText = `
            display: inline-flex;
            align-items: center;
            gap: ${sizeStyles.gap};
            cursor: ${disabled ? "not-allowed" : "pointer"};
            user-select: none;
            opacity: ${disabled ? "0.6" : "1"};
            transition: opacity var(--cl-transition-fast);
        `;
      let input = document.createElement("input");
      input.type = "checkbox", input.checked = this.checked, input.disabled = disabled, input.style.cssText = `
            position: absolute;
            opacity: 0;
            width: 0;
            height: 0;
        `, input.addEventListener("change", () => {
        this.send("SET_CHECKED", { checked: input.checked }), this.options.onChange && this.options.onChange(this.checked, this.options.value);
      });
      let box2 = document.createElement("span");
      box2.className = "checkbox__box", box2.style.cssText = `
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: ${sizeStyles.box};
            height: ${sizeStyles.box};
            border: 2px solid ${this.checked ? "var(--cl-primary)" : "var(--cl-text-light)"};
            border-radius: var(--cl-radius-sm);
            background: ${this.checked ? "var(--cl-primary)" : "var(--cl-bg)"};
            transition: all var(--cl-transition);
            box-sizing: border-box;
        `;
      let labelSpan = document.createElement("span");
      return labelSpan.className = "checkbox__label", labelSpan.textContent = label2, labelSpan.style.cssText = `
            font-size: ${sizeStyles.font};
            font-family: var(--cl-font-family);
            color: var(--cl-text);
        `, container.appendChild(input), container.appendChild(box2), container.appendChild(labelSpan), container.addEventListener("mouseenter", () => {
        this.snapshot().availability === "disabled" || this.checked || (box2.style.borderColor = "var(--cl-primary)");
      }), container.addEventListener("mouseleave", () => {
        this.checked || (box2.style.borderColor = "var(--cl-text-light)");
      }), this.input = input, this.box = box2, container;
    }
    _applyState() {
      let state3 = this.snapshot(), size = parseInt(this._getSizeStyles().box, 10);
      this.checked = state3.checked, this.options.checked = state3.checked, this.options.disabled = state3.availability === "disabled", this.element && (this.element.style.display = state3.visibility === "hidden" ? "none" : "", this.element.style.cursor = state3.availability === "disabled" ? "not-allowed" : "pointer", this.element.style.opacity = state3.availability === "disabled" ? "0.6" : "1"), this.input && (this.input.checked = state3.checked, this.input.disabled = state3.availability === "disabled"), this.box && (this.box.style.borderColor = state3.checked ? "var(--cl-primary)" : "var(--cl-text-light)", this.box.style.background = state3.checked ? "var(--cl-primary)" : "var(--cl-bg)", this._checkIcon?.destroy(), this._checkIcon = null, state3.checked && (this._checkIcon = new Icon({ name: "check", size: Math.max(10, size - 8), color: "var(--cl-text-inverse)" }), this._checkIcon.mount(this.box)));
    }
    snapshot() {
      return this._state.snapshot();
    }
    send(event, payload = null) {
      let nextState = this._state.send(event, payload);
      return this._applyState(), nextState;
    }
    isChecked() {
      return this.checked;
    }
    setChecked(checked) {
      this.send("SET_CHECKED", { checked });
    }
    getValue() {
      return this.checked;
    }
    setValue(value) {
      this.setChecked(!!value);
    }
    setDisabled(disabled) {
      this.send("SET_DISABLED", { disabled });
    }
    clear() {
      this.send("SET_CHECKED", { checked: !1 });
    }
    /**
     * 標示欄位錯誤；空訊息等同 clearError()。錯誤文字顯示在元件正下方（元件外），元件需已掛載。
     * display:false 只標示錯誤狀態、不顯示文字，給自行顯示錯誤文字的外層（FormField、SearchForm）使用。
     */
    setError(message, { display = !0 } = {}) {
      return setFieldError(this, message, { target: this.input, visual: this.box, after: this.element, display }), this;
    }
    /** 清除 setError 的標示與文字。 */
    clearError() {
      return clearFieldError(this), this;
    }
    get [FIELD_ERROR_CONTRACT]() {
      return !0;
    }
    toggle() {
      this.send("TOGGLE");
    }
    show() {
      this.send("SHOW");
    }
    hide() {
      this.send("HIDE");
    }
    mount(container) {
      let target = typeof container == "string" ? document.querySelector(container) : container;
      return target && (target.appendChild(this.element), this.send("MOUNT")), this;
    }
    destroy() {
      clearFieldError(this), this.send("DESTROY"), this._checkIcon?.destroy(), this._checkIcon = null, this.element?.parentNode && this.element.remove();
    }
    static createGroup(config = {}) {
      let {
        items = [],
        name = "checkbox-group",
        direction = "vertical",
        onChange = () => {
        },
        ...options
      } = config, group2 = document.createElement("div");
      group2.className = "checkbox-group", group2.style.cssText = `
            display: flex;
            flex-direction: ${direction === "vertical" ? "column" : "row"};
            gap: ${direction === "vertical" ? "8px" : "16px"};
            flex-wrap: wrap;
        `;
      let checkboxes = [];
      return items.forEach((item) => {
        let checkbox = new _Checkbox({
          label: item.label,
          value: item.value,
          checked: item.checked || !1,
          disabled: item.disabled || !1,
          ...options,
          onChange: (checked, value) => {
            let selectedValues = checkboxes.filter((entry) => entry.isChecked()).map((entry) => entry.options.value);
            onChange(selectedValues, { checked, value });
          }
        });
        checkboxes.push(checkbox), group2.appendChild(checkbox.element);
      }), group2.getValues = () => checkboxes.filter((entry) => entry.isChecked()).map((entry) => entry.options.value), group2.setValues = (values) => {
        checkboxes.forEach((entry) => {
          entry.setChecked(values.includes(entry.options.value));
        });
      }, group2.selectAll = () => {
        checkboxes.forEach((entry) => entry.setChecked(!0)), onChange(group2.getValues());
      }, group2.deselectAll = () => {
        checkboxes.forEach((entry) => entry.setChecked(!1)), onChange(group2.getValues());
      }, group2.toggleAll = () => {
        checkboxes.every((entry) => entry.isChecked()) ? group2.deselectAll() : group2.selectAll();
      }, group2.invertSelection = () => {
        checkboxes.forEach((entry) => entry.setChecked(!entry.isChecked())), onChange(group2.getValues());
      }, group2.mount = (container) => {
        let target = typeof container == "string" ? document.querySelector(container) : container;
        return target && target.appendChild(group2), group2;
      }, group2.setError = (message, { display = !0 } = {}) => (setFieldError(group2, message, {
        target: checkboxes.map((entry) => entry.input),
        visual: checkboxes.map((entry) => entry.box),
        container: group2,
        fullRow: direction !== "vertical",
        display
      }), group2), group2.clearError = () => (clearFieldError(group2), group2), group2[FIELD_ERROR_CONTRACT] = !0, group2.destroy = () => {
        clearFieldError(group2), checkboxes.forEach((entry) => entry.destroy()), group2.remove();
      }, group2;
    }
  };

  // js/i18n/catalogs.js
  var toolText = {
    "zh-TW": [
      ["合併 PDF", "多份文件，整合成一份井然有序的 PDF。"],
      ["分割 PDF", "依頁碼或固定頁數，把文件分得剛剛好。"],
      ["圖片轉 PDF", "PNG、JPG 自由混搭，照片也能變文件。"],
      ["PDF 轉圖片", "將每頁轉為清晰 PNG 或 JPG，輕鬆分享。"],
      ["擷取頁面", "只留下需要的部分，另存一份新文件。"],
      ["頁面排序", "預覽每一頁，調整順序或一鍵倒序。"],
      ["刪除頁面", "移除多餘的頁面，讓重點更集中。"],
      ["旋轉頁面", "橫了、倒了？把頁面轉回舒服的方向。"],
      ["加入浮水印", "用文字或圖片，為文件加上專屬標記。"],
      ["加入頁碼", "自訂樣式與位置，翻閱查找更方便。"],
      ["PDF 加密", "設定開啟密碼，使用 AES-256 保護文件。"],
      ["解除加密", "輸入原密碼，另存為無密碼的 PDF。"]
    ],
    en: [
      ["Merge PDF", "Combine documents in exactly the order you need."],
      ["Split PDF", "Separate pages by range or a fixed number per file."],
      ["Images to PDF", "Combine PNG and JPG images into one PDF."],
      ["PDF to images", "Export PDF pages as clear PNG or JPG images."],
      ["Extract pages", "Save only the pages you need as a new document."],
      ["Reorder pages", "Preview, move, or reverse the page order."],
      ["Delete pages", "Remove unwanted pages and keep the essentials."],
      ["Rotate pages", "Turn selected pages to the right orientation."],
      ["Add watermark", "Mark your document with text or an image."],
      ["Add page numbers", "Choose numbering, format, and position."],
      ["Encrypt PDF", "Protect your document with an AES-256 password."],
      ["Decrypt PDF", "Use the original password to save an unlocked PDF."]
    ],
    ja: [
      ["PDF を結合", "複数の文書を必要な順序で一つにまとめます。"],
      ["PDF を分割", "ページ範囲や指定枚数で文書を分割します。"],
      ["画像を PDF に変換", "PNG と JPG を組み合わせて PDF にします。"],
      ["PDF を画像に変換", "各ページを PNG または JPG で保存します。"],
      ["ページを抽出", "必要なページだけを新しい文書に保存します。"],
      ["ページを並べ替え", "プレビューで順序を変更したり逆順にします。"],
      ["ページを削除", "不要なページを取り除きます。"],
      ["ページを回転", "選択したページの向きを変更します。"],
      ["透かしを追加", "文字や画像で文書に印を付けます。"],
      ["ページ番号を追加", "番号の形式と位置を指定します。"],
      ["PDF を暗号化", "AES-256 パスワードで文書を保護します。"],
      ["暗号化を解除", "元のパスワードで保護を解除して保存します。"]
    ]
  }, ids = ["merge", "split", "images", "pdf-images", "extract", "reorder", "delete", "rotate", "watermark", "page-numbers", "encrypt", "decrypt"], catalogs = {};
  for (let [lang, values] of Object.entries(toolText)) catalogs[lang] = { tools: Object.fromEntries(ids.map((id, i) => [id, { title: values[i][0], description: values[i][1] }])) };
  var fields = {
    "zh-TW": {
      range: "處理頁碼",
      rangePlaceholder: "全部頁面，例如 1-3,5",
      rangeHint: "留白代表全部頁面；頁碼從 1 開始，不可重複。",
      deleteRange: "要刪除的頁碼",
      mergeHelp: "依清單順序合併。每份文件可指定頁碼，使用 ↑ ↓ 調整檔案順序。",
      splitMode: "分割方式",
      splitEach: "每頁一份 PDF",
      splitEvery: "每 N 頁一份 PDF",
      splitRanges: "自訂多組範圍",
      every: "每份頁數",
      ranges: "分割範圍",
      rangesHint: "用分號分開每一份；未指定的頁面不會輸出。",
      zipHelp: "多份結果可一次打包為 ZIP。",
      paper: "紙張尺寸",
      a4: "A4",
      a5: "A5",
      letter: "Letter",
      original: "依原圖尺寸（96 dpi）",
      orientation: "方向",
      portrait: "直向",
      landscape: "橫向",
      margin: "邊界（pt）",
      fit: "圖片配置",
      contain: "完整置入，保留比例",
      cover: "填滿頁面，裁切超出部分",
      imagesHelp: "一張圖片一頁；PNG 保留透明度。依原圖尺寸時方向由圖片決定。",
      imageFormat: "圖片格式",
      png: "PNG · 無損圖片",
      jpg: "JPG · 較小檔案",
      resolution: "輸出解析度",
      dpi72: "72 dpi · 較小",
      dpi108: "108 dpi · 一般",
      dpi144: "144 dpi · 清晰",
      dpi216: "216 dpi · 高解析",
      quality: "JPG 品質",
      quality65: "65%",
      quality85: "85%",
      quality95: "95%",
      pdfImagesHelp: "逐頁輸出圖片；多張結果可打包 ZIP。手機建議使用一般解析度。",
      reorderHelp: "使用縮圖的前後移動按鈕或「反向排序」。所有頁面都會保留。",
      deleteHelp: "勾選代表刪除，至少必須保留一頁。",
      rotation: "順時針旋轉",
      deg90: "90°",
      deg180: "180°",
      deg270: "270°",
      watermarkType: "浮水印類型",
      text: "文字",
      image: "PNG／JPG 圖片",
      watermarkText: "文字",
      defaultWatermark: "僅供參考",
      fontSize: "字級",
      angle: "角度",
      watermarkImage: "浮水印圖片",
      opacity: "透明度",
      opacity15: "15%",
      opacity25: "25%",
      opacity50: "50%",
      opacity100: "100%",
      position: "位置",
      center: "中央",
      top: "上方",
      bottom: "下方",
      watermarkHelp: "預覽使用與輸出相同的 PDF 引擎。繁體中文字型已隨程式打包。",
      pageFormat: "頁碼格式",
      pageFormatHint: "{page} 是連續編號，{total} 是文件總頁數。",
      start: "起始編號",
      bottomCenter: "下方置中",
      bottomLeft: "左下",
      bottomRight: "右下",
      topCenter: "上方置中",
      topLeft: "左上",
      topRight: "右上",
      password: "開啟密碼",
      confirmPassword: "再次輸入密碼",
      ownerPassword: "管理密碼（選填）",
      passwordHint: "請使用不易猜測的密碼，並妥善保管。",
      ownerPasswordHint: "留白會自動產生隨機管理密碼；仍可用開啟密碼解除加密。",
      encryptHelp: "採用 AES-256。密碼只用於這次處理，不會儲存。",
      originalPassword: "原密碼",
      originalPasswordHint: "輸入開啟密碼或管理密碼。沒有開啟密碼的權限文件可留白。",
      decryptHelp: "解除後另存新檔。密碼錯誤時會提示重新輸入。",
      outputName: "輸出檔名",
      outputNamePlaceholder: "輸入檔名，不必加副檔名"
    },
    en: {
      range: "Page range",
      rangePlaceholder: "All pages, e.g. 1-3,5",
      rangeHint: "Leave blank for all pages. Pages start at 1; duplicates are not allowed.",
      deleteRange: "Pages to delete",
      mergeHelp: "Merge in list order. Choose a range for each file and use the arrow buttons to reorder files.",
      splitMode: "Split mode",
      splitEach: "One PDF per page",
      splitEvery: "Every N pages",
      splitRanges: "Custom ranges",
      every: "Pages per file",
      ranges: "Split ranges",
      rangesHint: "Separate output files with semicolons. Pages not listed are excluded.",
      zipHelp: "Multiple results can be downloaded together as a ZIP.",
      paper: "Paper size",
      a4: "A4",
      a5: "A5",
      letter: "Letter",
      original: "Original image size (96 dpi)",
      orientation: "Orientation",
      portrait: "Portrait",
      landscape: "Landscape",
      margin: "Margin (pt)",
      fit: "Image placement",
      contain: "Fit entire image; keep proportions",
      cover: "Fill page; crop overflow",
      imagesHelp: "One image per page. PNG transparency is preserved. Original size follows the image orientation.",
      imageFormat: "Image format",
      png: "PNG · lossless",
      jpg: "JPG · smaller files",
      resolution: "Output resolution",
      dpi72: "72 dpi · compact",
      dpi108: "108 dpi · standard",
      dpi144: "144 dpi · clear",
      dpi216: "216 dpi · high resolution",
      quality: "JPG quality",
      quality65: "65%",
      quality85: "85%",
      quality95: "95%",
      pdfImagesHelp: "Export each page as an image; download multiple images as ZIP. Standard resolution is recommended on phones.",
      reorderHelp: "Move pages using the thumbnail buttons, or reverse the order. All pages are retained.",
      deleteHelp: "Checked pages will be deleted. Keep at least one page.",
      rotation: "Rotate clockwise",
      deg90: "90°",
      deg180: "180°",
      deg270: "270°",
      watermarkType: "Watermark type",
      text: "Text",
      image: "PNG / JPG image",
      watermarkText: "Text",
      defaultWatermark: "FOR REFERENCE",
      fontSize: "Font size",
      angle: "Angle",
      watermarkImage: "Watermark image",
      opacity: "Opacity",
      opacity15: "15%",
      opacity25: "25%",
      opacity50: "50%",
      opacity100: "100%",
      position: "Position",
      center: "Center",
      top: "Top",
      bottom: "Bottom",
      watermarkHelp: "The preview and export use the same PDF engine. The CJK font is included locally.",
      pageFormat: "Number format",
      pageFormatHint: "{page} is the sequence number; {total} is the document page count.",
      start: "Starting number",
      bottomCenter: "Bottom center",
      bottomLeft: "Bottom left",
      bottomRight: "Bottom right",
      topCenter: "Top center",
      topLeft: "Top left",
      topRight: "Top right",
      password: "Opening password",
      confirmPassword: "Confirm password",
      ownerPassword: "Owner password (optional)",
      passwordHint: "Choose a strong password and keep it safe.",
      ownerPasswordHint: "A random owner password is generated if blank. The opening password can still decrypt the file.",
      encryptHelp: "AES-256 encryption. Passwords are used for this operation only and are not stored.",
      originalPassword: "Original password",
      originalPasswordHint: "Enter the opening or owner password. Leave blank for a permissions-only document with no opening password.",
      decryptHelp: "Save an unlocked copy. An incorrect password shows an error.",
      outputName: "Output filename",
      outputNamePlaceholder: "Filename without extension"
    },
    ja: {
      range: "ページ範囲",
      rangePlaceholder: "すべてのページ（例：1-3,5）",
      rangeHint: "空欄は全ページです。番号は 1 からで、重複はできません。",
      deleteRange: "削除するページ",
      mergeHelp: "一覧の順番で結合します。各ファイルの範囲を指定し、矢印で順序を変更できます。",
      splitMode: "分割方法",
      splitEach: "1 ページずつ",
      splitEvery: "N ページごと",
      splitRanges: "範囲を指定",
      every: "ファイルごとのページ数",
      ranges: "分割範囲",
      rangesHint: "出力ごとにセミコロンで区切ります。指定しないページは出力されません。",
      zipHelp: "複数の結果を ZIP にまとめて保存できます。",
      paper: "用紙サイズ",
      a4: "A4",
      a5: "A5",
      letter: "Letter",
      original: "元の画像サイズ（96 dpi）",
      orientation: "向き",
      portrait: "縦",
      landscape: "横",
      margin: "余白（pt）",
      fit: "画像の配置",
      contain: "縦横比を保って全体を表示",
      cover: "ページを埋めてはみ出しを切り抜く",
      imagesHelp: "画像 1 枚を 1 ページにします。PNG の透明度を保持します。元のサイズでは画像の向きに従います。",
      imageFormat: "画像形式",
      png: "PNG · 可逆圧縮",
      jpg: "JPG · 小さいファイル",
      resolution: "出力解像度",
      dpi72: "72 dpi · 小サイズ",
      dpi108: "108 dpi · 標準",
      dpi144: "144 dpi · 高画質",
      dpi216: "216 dpi · 高解像度",
      quality: "JPG 品質",
      quality65: "65%",
      quality85: "85%",
      quality95: "95%",
      pdfImagesHelp: "各ページを画像で出力し、複数は ZIP にできます。スマートフォンでは標準解像度を推奨します。",
      reorderHelp: "サムネイルの矢印か逆順ボタンで並べ替えます。すべてのページを保持します。",
      deleteHelp: "選択したページを削除します。最低 1 ページは残してください。",
      rotation: "時計回りに回転",
      deg90: "90°",
      deg180: "180°",
      deg270: "270°",
      watermarkType: "透かしの種類",
      text: "文字",
      image: "PNG / JPG 画像",
      watermarkText: "文字",
      defaultWatermark: "参考用",
      fontSize: "文字サイズ",
      angle: "角度",
      watermarkImage: "透かし画像",
      opacity: "不透明度",
      opacity15: "15%",
      opacity25: "25%",
      opacity50: "50%",
      opacity100: "100%",
      position: "位置",
      center: "中央",
      top: "上",
      bottom: "下",
      watermarkHelp: "プレビューと保存には同じ PDF エンジンを使用します。日本語・中国語フォントを同梱しています。",
      pageFormat: "番号の形式",
      pageFormatHint: "{page} は連番、{total} は文書の総ページ数です。",
      start: "開始番号",
      bottomCenter: "下中央",
      bottomLeft: "左下",
      bottomRight: "右下",
      topCenter: "上中央",
      topLeft: "左上",
      topRight: "右上",
      password: "開くためのパスワード",
      confirmPassword: "パスワードの確認",
      ownerPassword: "管理者パスワード（任意）",
      passwordHint: "推測されにくいパスワードを安全に保管してください。",
      ownerPasswordHint: "空欄ではランダムな管理者パスワードを作成します。開くためのパスワードでも解除できます。",
      encryptHelp: "AES-256 を使用します。パスワードは今回だけ使用し、保存しません。",
      originalPassword: "元のパスワード",
      originalPasswordHint: "開くためのパスワードか管理者パスワードを入力します。開くためのパスワードがない権限制限文書は空欄にできます。",
      decryptHelp: "保護を解除したコピーを保存します。間違ったパスワードにはエラーを表示します。",
      outputName: "出力ファイル名",
      outputNamePlaceholder: "拡張子を除いたファイル名"
    }
  }, common = {
    "zh-TW": { language: "語言", popular: "常用", closeNotification: "關閉通知", required: "此欄位為必填。", number: "請輸入有效的數字。", bounds: "請輸入 {min} 至 {max} 之間的數值。", integer: "請輸入整數。", search: "搜尋工具", searchPlaceholder: "搜尋工具…", chooseFile: "選擇檔案", noFile: "尚未選擇檔案" },
    en: { language: "Language", popular: "Popular", closeNotification: "Close notification", required: "This field is required.", number: "Enter a valid number.", bounds: "Enter a value from {min} to {max}.", integer: "Enter a whole number.", search: "Search tools", searchPlaceholder: "Search tools…", chooseFile: "Choose file", noFile: "No file selected" },
    ja: { language: "言語", popular: "よく使う", closeNotification: "通知を閉じる", required: "入力が必要です。", number: "有効な数値を入力してください。", bounds: "{min} から {max} の値を入力してください。", integer: "整数を入力してください。", search: "ツールを検索", searchPlaceholder: "ツールを検索…", chooseFile: "ファイルを選択", noFile: "ファイルが選択されていません" }
  };
  for (let language2 of Object.keys(catalogs))
    catalogs[language2].fields = fields[language2], catalogs[language2].common = common[language2];
  var supportedLanguages = [{ value: "zh-TW", label: "繁體中文" }, { value: "en", label: "English" }, { value: "ja", label: "日本語" }], widgetNamespaces = ["basicButton", "dropdown", "notification", "progress"];
  for (let namespace of widgetNamespaces)
    catalogs["zh-TW"][namespace] = { ...zh_TW_default[namespace] }, catalogs.en[namespace] = { ...en_default[namespace] };
  Object.assign(catalogs.ja, {
    basicButton: { delete: "削除", confirm: "確認", yes: "はい", cancel: "キャンセル", no: "いいえ", done: "完了", close: "閉じる", search: "検索", clear: "クリア", reset: "リセット", save: "保存", apply: "適用", copy: "コピー", refresh: "更新", addRow: "行を追加", selectAll: "すべて選択", deselectAll: "選択を解除", back: "戻る", next: "次へ", prev: "前へ", expandAll: "すべて展開", collapseAll: "すべて折りたたむ", confirmLabel: "確認", cancelLabel: "キャンセル" },
    dropdown: { placeholder: "選択してください", emptyText: "一致する項目がありません" },
    notification: { success: "成功", error: "エラー", warning: "警告", info: "お知らせ" },
    progress: { segmentSummary: "{label}：{percent}%", segmentSeparator: "、", segmentFallbackLabel: "区間 {index}", noSegments: "データがありません", legendValue: "{value}（{percent}%）" }
  });

  // js/ocr-settings.js
  globalThis.Pdf4AgentOcrScales = Object.freeze({ print: 1.5, handwriting: 3, glm: 1.5 });

  // js/advanced-config.js
  var defaultOcrScales = globalThis.Pdf4AgentOcrScales, additionalTools = [
    ["compress", "pages"],
    ["crop", "edit"],
    ["edit", "edit"],
    ["sign", "security"],
    ["redact-raster", "security"],
    ["repair", "pages"],
    ["compare", "edit"],
    ["extract-text", "pages"],
    ["pdf-markdown", "pages"],
    ["forms", "edit"],
    ["ocr", "pages"],
    ["html", "images"],
    ["scan", "images"],
    ["docx-pdf", "convert"],
    ["xlsx-pdf", "convert"],
    ["pptx-pdf", "convert"]
  ].map(([id, category]) => ({
    id,
    category,
    titleKey: `${id.endsWith("x-pdf") ? "office" : "advanced"}.tools.${id}.title`,
    descriptionKey: `${id.endsWith("x-pdf") ? "office" : "advanced"}.tools.${id}.description`,
    input: ["docx-pdf", "xlsx-pdf", "pptx-pdf"].includes(id) ? id.split("-")[0] : id === "html" ? "html" : id === "scan" ? "images" : id === "compare" ? "pdf-pair" : "pdf",
    multiple: ["scan", "compare"].includes(id),
    explicit: ["ocr", "repair", "docx-pdf", "xlsx-pdf", "pptx-pdf"].includes(id),
    engine: id.endsWith("x-pdf") ? "office" : id === "ocr" ? "ocr" : id === "html" ? "html" : id === "scan" ? "core" : "advanced"
  })), f = (name, component, label2, extra = {}) => ({ name, component, labelKey: "advanced." + label2, ...extra }), n = (name, label2, value, min, max) => f(name, "NumberInput", label2, { value, min, max, step: 1 }), tx = (name, label2, extra = {}) => f(name, "TextInput", label2, { value: "", ...extra }), ch = (name, label2, items, value) => f(name, "Dropdown", label2, { value, items: items.map(([value2, label3]) => ({ value: value2, labelKey: "advanced." + label3 })) }), h = (key) => ({ component: "Text", textKey: "advanced." + key }), range = () => ({ name: "range", component: "TextInput", labelKey: "fields.range", value: "", placeholderKey: "fields.rangePlaceholder", hintKey: "fields.rangeHint" }), box = () => [n("x", "x", 10, 0, 99), n("y", "y", 10, 0, 99), n("width", "width", 40, 1, 100), n("height", "height", 15, 1, 100), h("boxHelp")], image = (name, label2) => f(name, "File", label2, { accept: ".png,.jpg,.jpeg,image/png,image/jpeg" }), documentType = ch("ocrMode", "ocrMode", [["print", "ocrPrint"], ["handwriting", "ocrHand"]], "print"), fileEdition = globalThis.location?.protocol === "file:", office = () => {
    let items = [{ value: "light", labelKey: "office.officeLight" }];
    return fileEdition || items.push({ value: "full", labelKey: "office.officeFull" }), [
      { name: "officeMode", component: "Dropdown", labelKey: "office.officeMode", value: fileEdition ? "light" : "", required: !0, items },
      { component: "Text", textKey: "office.officeHelp" }
    ];
  }, additionalSchemas = {
    compress: [
      ch("compressionMode", "compressionMode", [["raster", "rasterMode"], ["lossless", "losslessMode"]], "raster"),
      { ...ch("scale", "scale", [["1", "dpi72"], ["1.5", "dpi108"], ["2", "dpi144"]], "1.5"), visibleWhen: { compressionMode: "raster" } },
      { ...ch("quality", "quality", [["0.5", "q50"], ["0.75", "q75"], ["0.9", "q90"]], "0.75"), visibleWhen: { compressionMode: "raster" } },
      h("compressHelp")
    ],
    crop: [range(), n("left", "left", 20, 0, 2e3), n("right", "right", 20, 0, 2e3), n("top", "top", 20, 0, 2e3), n("bottom", "bottom", 20, 0, 2e3), h("cropHelp")],
    edit: [range(), ch("kind", "kind", [["text", "text"], ["image", "image"], ["rectangle", "rectangle"]], "text"), tx("text", "text", { value: "PDF", maxLength: 1e3, visibleWhen: { kind: "text" }, required: !0 }), n("fontSize", "fontSize", 20, 4, 200), tx("color", "color", { value: "#184e77", maxLength: 7 }), { ...image("editImage", "image"), visibleWhen: { kind: "image" } }, ...box(), h("editHelp")],
    sign: [range(), image("signatureImage", "signatureImage"), ...box(), h("signHelp")],
    "redact-raster": [range(), ...box(), ch("scale", "scale", [["1", "dpi72"], ["1.5", "dpi108"], ["2", "dpi144"]], "1.5"), h("redactHelp")],
    repair: [h("repairHelp")],
    compare: [h("compareHelp")],
    "extract-text": [range(), h("textHelp")],
    "pdf-markdown": [range(), h("markdownHelp")],
    forms: [ch("flatten", "flatten", [["false", "keepFields"], ["true", "flattenYes"]], "false"), h("formsHelp")],
    ocr: [
      // The API uses one mode. The form first selects the document type, then the handwriting model.
      { ...documentType, items: [...documentType.items, { value: "glm", labelKey: "advanced.ocrGlm" }], ui: { items: documentType.items } },
      { ...ch("handwritingModel", "handwritingModel", [["pp", "ocrPp"], ["glm", "ocrGlm"]], "pp"), uiOnly: !0, visibleWhen: { ocrMode: "handwriting" } },
      { ...ch("language", "ocrLanguage", [["eng", "english"], ["chi_tra", "traditional"], ["jpn", "japanese"]], "chi_tra"), visibleWhen: { ocrMode: "print" } },
      { ...ch("layout", "ocrLayout", [["auto", "layoutAuto"], ["block", "layoutBlock"], ["line", "layoutLine"]], "auto"), visibleWhen: { ocrMode: "print" } },
      f("glmPack", "File", "glmPack", { accept: ".zip,application/zip", visibleWhen: { ocrMode: "glm" }, ui: { visibleWhen: { ocrMode: "handwriting", handwritingModel: "glm" } }, warningKey: "advanced.glmWarning", hintKey: "advanced.glmHelp", download: { href: "https://github.com/forself/Pdf4Agent/releases/download/v1.8.0/Pdf4Agent-glm-ocr.zip", labelKey: "advanced.downloadGlmPack" } }),
      f("handwritingPack", "File", "handwritingPack", { accept: ".zip,application/zip", hintKey: "advanced.handwritingHelp", visibleWhen: { ocrMode: "handwriting" }, ui: { visibleWhen: { ocrMode: "handwriting", handwritingModel: "pp" } }, download: { href: "https://github.com/forself/Pdf4Agent/releases/download/v1.7.0/Pdf4Agent-handwriting.zip", labelKey: "advanced.downloadHandwritingPack" } }),
      f("scale", "Dropdown", "scale", { value: String(defaultOcrScales.print), items: ["1", "1.5", "2", "3"].map((value) => ({ value, labelKey: "fields.dpi" + Number(value) * 72 })) }),
      h("ocrHelp")
    ],
    html: [h("htmlHelp")],
    scan: [],
    "docx-pdf": office(),
    "xlsx-pdf": office(),
    "pptx-pdf": office()
  };

  // js/office-export-config.js
  var formats = ["docx", "xlsx", "pptx"], exportTools = formats.map((format) => ({
    id: "pdf-" + format,
    titleKey: "reverse." + format + "Title",
    descriptionKey: "reverse." + format + "Description",
    category: "convert",
    input: "pdf",
    multiple: !1,
    explicit: !0,
    engine: "officeExport"
  })), exportSchemas = Object.fromEntries(
    formats.map((format) => [
      "pdf-" + format,
      [
        {
          name: "range",
          component: "TextInput",
          labelKey: "fields.range",
          value: "",
          placeholderKey: "fields.rangePlaceholder",
          hintKey: "fields.rangeHint"
        },
        {
          name: "ocrMode",
          component: "Dropdown",
          labelKey: "reverse.source",
          value: "off",
          items: [
            { value: "off", labelKey: "reverse.textLayer" },
            { value: "auto", labelKey: "reverse.recognize" }
          ]
        },
        {
          name: "language",
          component: "Dropdown",
          labelKey: "advanced.ocrLanguage",
          value: "chi_tra",
          visibleWhen: { ocrMode: "auto" },
          items: [
            { value: "chi_tra", labelKey: "advanced.traditional" },
            { value: "eng", labelKey: "advanced.english" },
            { value: "jpn", labelKey: "advanced.japanese" }
          ]
        },
        { component: "Text", textKey: "reverse." + format + "Help" }
      ]
    ])
  );

  // js/tool-config.js
  var actionSymbols = Object.freeze({ up: "↑", down: "↓", remove: "×", moveEarlier: "←", moveLater: "→" }), toolDefinitions = [
    ["merge", "pages", !0],
    ["split", "pages"],
    ["images", "images", !0],
    ["pdf-images", "images"],
    ["extract", "pages"],
    ["reorder", "edit"],
    ["delete", "edit"],
    ["rotate", "edit"],
    ["watermark", "edit"],
    ["page-numbers", "edit"],
    ["encrypt", "security"],
    ["decrypt", "security"]
  ].map(([id, category, popular = !1]) => Object.freeze({ id, category, popular, titleKey: `tools.${id}.title`, descriptionKey: `tools.${id}.description`, input: id === "images" ? "images" : "pdf", multiple: ["images", "merge"].includes(id), explicit: ["encrypt", "decrypt"].includes(id), engine: ["encrypt", "decrypt"].includes(id) ? "security" : "core" })).concat(additionalTools, exportTools), field = (name, component, labelKey, extra = {}) => ({ name, component, labelKey: `fields.${labelKey}`, ...extra }), text = (name, label2, extra = {}) => field(name, "TextInput", label2, extra), number = (name, label2, value, min, max, extra = {}) => field(name, "NumberInput", label2, { value, min, max, step: 1, ...extra }), choice = (name, label2, items, value, extra = {}) => field(name, "Dropdown", label2, { items: items.map(([value2, label3]) => ({ value: value2, labelKey: `fields.${label3}` })), value, ...extra }), help = (key) => ({ component: "Text", textKey: `fields.${key}` }), range2 = () => text("range", "range", { value: "", placeholderKey: "fields.rangePlaceholder", hintKey: "fields.rangeHint" }), position = () => choice("position", "position", [["center", "center"], ["top", "top"], ["bottom", "bottom"]], "center"), pagePositions = [["bottom-center", "bottomCenter"], ["bottom-left", "bottomLeft"], ["bottom-right", "bottomRight"], ["top-center", "topCenter"], ["top-left", "topLeft"], ["top-right", "topRight"]], toolSchemas = Object.freeze({
    ...additionalSchemas,
    ...exportSchemas,
    merge: [help("mergeHelp")],
    split: [choice("splitMode", "splitMode", [["each", "splitEach"], ["every", "splitEvery"], ["ranges", "splitRanges"]], "each"), number("every", "every", 2, 1, 1e5, { visibleWhen: { splitMode: "every" } }), text("ranges", "ranges", { value: "", placeholder: "1-3;4-6;7", hintKey: "fields.rangesHint", visibleWhen: { splitMode: "ranges" }, required: !0 }), help("zipHelp")],
    images: [choice("paper", "paper", [["A4", "a4"], ["A5", "a5"], ["Letter", "letter"], ["original", "original"]], "A4"), choice("orientation", "orientation", [["portrait", "portrait"], ["landscape", "landscape"]], "portrait"), number("margin", "margin", 20, 0, 100), choice("fit", "fit", [["contain", "contain"], ["cover", "cover"]], "contain"), help("imagesHelp")],
    "pdf-images": [range2(), choice("format", "imageFormat", [["png", "png"], ["jpeg", "jpg"]], "png"), choice("scale", "resolution", [["1", "dpi72"], ["1.5", "dpi108"], ["2", "dpi144"], ["3", "dpi216"]], "1.5"), choice("quality", "quality", [["0.65", "quality65"], ["0.85", "quality85"], ["0.95", "quality95"]], "0.85", { visibleWhen: { format: "jpeg" } }), help("pdfImagesHelp")],
    extract: [range2()],
    delete: [{ ...range2(), labelKey: "fields.deleteRange" }, help("deleteHelp")],
    rotate: [range2(), choice("rotation", "rotation", [["90", "deg90"], ["180", "deg180"], ["270", "deg270"]], "90")],
    reorder: [help("reorderHelp")],
    watermark: [range2(), choice("watermarkType", "watermarkType", [["text", "text"], ["image", "image"]], "text"), text("text", "watermarkText", { defaultKey: "fields.defaultWatermark", maxLength: 80, required: !0, visibleWhen: { watermarkType: "text" } }), number("size", "fontSize", 40, 4, 200, { visibleWhen: { watermarkType: "text" } }), number("angle", "angle", -35, -180, 180, { visibleWhen: { watermarkType: "text" } }), field("watermarkImage", "File", "watermarkImage", { accept: ".png,.jpg,.jpeg,image/png,image/jpeg", visibleWhen: { watermarkType: "image" } }), choice("opacity", "opacity", [["0.15", "opacity15"], ["0.25", "opacity25"], ["0.5", "opacity50"], ["1", "opacity100"]], "0.25"), position(), help("watermarkHelp")],
    "page-numbers": [range2(), text("format", "pageFormat", { value: "{page} / {total}", hintKey: "fields.pageFormatHint", maxLength: 80, required: !0 }), number("start", "start", 1, 0, 999999), number("size", "fontSize", 11, 4, 200), choice("position", "position", pagePositions, "bottom-center")],
    encrypt: [text("password", "password", { type: "password", value: "", required: !0, maxLength: 100, autocomplete: "new-password", hintKey: "fields.passwordHint" }), text("confirmPassword", "confirmPassword", { type: "password", value: "", required: !0, maxLength: 100, autocomplete: "new-password" }), text("ownerPassword", "ownerPassword", { type: "password", value: "", maxLength: 100, autocomplete: "new-password", hintKey: "fields.ownerPasswordHint" }), help("encryptHelp")],
    decrypt: [text("password", "originalPassword", { type: "password", value: "", maxLength: 100, autocomplete: "off", hintKey: "fields.originalPasswordHint" }), help("decryptHelp")],
    scan: [choice("paper", "paper", [["A4", "a4"], ["A5", "a5"], ["Letter", "letter"], ["original", "original"]], "A4"), choice("orientation", "orientation", [["portrait", "portrait"], ["landscape", "landscape"]], "portrait"), number("margin", "margin", 20, 0, 100), choice("fit", "fit", [["contain", "contain"], ["cover", "cover"]], "contain"), help("imagesHelp")]
  }), outputNameField = text("outputName", "outputName", { value: "", placeholderKey: "fields.outputNamePlaceholder", maxLength: 100 });

  // js/bricks-ui.js
  var records = /* @__PURE__ */ new Map(), forms = /* @__PURE__ */ new WeakMap(), sourceKeys = /* @__PURE__ */ new Map(), buttonSources = /* @__PURE__ */ new WeakMap(), notification = null, languageComponent = null, languageHost = null, progressComponent = null, language = "zh-TW";
  try {
    let saved = localStorage.getItem("pdfToolbox.language");
    supportedLanguages.some((item) => item.value === saved) && (language = saved);
  } catch {
  }
  function indexSources(object, prefix = "") {
    for (let [key, value] of Object.entries(object)) {
      let path = prefix ? prefix + "." + key : key;
      typeof value == "string" && !sourceKeys.has(value) ? sourceKeys.set(value, path) : value && typeof value == "object" && indexSources(value, path);
    }
  }
  function registerMessages(lang, namespace, messages3) {
    i18n_default.register(lang, namespace, messages3), lang === "zh-TW" && indexSources(messages3, namespace);
  }
  for (let [lang, namespaces] of Object.entries(catalogs)) for (let [namespace, messages3] of Object.entries(namespaces)) registerMessages(lang, namespace, messages3);
  i18n_default.setLang(language);
  function t(key, params) {
    let source = String(key ?? "");
    return i18n_default.t(sourceKeys.get(source) || source, params);
  }
  function getLanguage() {
    return language;
  }
  function setLanguage(value) {
    if (!(!supportedLanguages.some((item) => item.value === value) || language === value)) {
      language = value, i18n_default.setLang(value), document.documentElement.lang = value === "zh-TW" ? "zh-Hant" : value;
      try {
        localStorage.setItem("pdfToolbox.language", value);
      } catch {
      }
      translateDOM(document.body), refreshLanguageControl(), window.dispatchEvent(new CustomEvent("app-language-changed", { detail: { language: value } }));
    }
  }
  function track(instance, type, element = instance.element, extra = {}) {
    return records.set(element, { element, instance, type, ...extra }), instance;
  }
  var constructors = { BasicButton, FeatureCard, Notification, TextInput, NumberInput, Dropdown, Checkbox, Progress };
  function mountComponent(name, host, options = {}) {
    let Constructor = constructors[name];
    if (!Constructor || typeof Constructor.prototype.mount != "function") throw new Error("Unsupported mountable Bricks4Agent component: " + name);
    let instance = new Constructor(options);
    return instance.mount(host), instance.element.dataset.bricksMounted = name, track(instance, name, instance.element, { input: instance.input || null }), instance;
  }
  function getComponentDiagnostics() {
    return Array.from(records.values()).filter((record) => record.element.isConnected).map((record) => ({ element: record.element, instance: record.instance, type: record.type, connected: record.element.isConnected }));
  }
  function destroyWithin(root) {
    for (let [element, record] of records) (element === root || root.contains(element)) && (typeof record.instance.destroy == "function" ? record.instance.destroy() : record.instance.close?.(), records.delete(element));
  }
  function setDisabled(element, disabled) {
    let record = records.get(element) || Array.from(records.values()).find((record2) => record2.input === element);
    record && typeof record.instance.setDisabled == "function" ? record.instance.setDisabled(disabled) : element && (element.disabled = disabled);
  }
  function buttonOptions(original, label2) {
    let classes = original.classList;
    return { type: classes.contains("primary") ? "confirm" : "custom", variant: classes.contains("primary") ? "primary" : classes.contains("secondary") ? "secondary" : "plain", fullWidth: classes.contains("primary"), showIcon: !1, customLabel: label2, disabled: original.disabled };
  }
  function replaceButton(original, source) {
    let accessible = original.cloneNode(!0);
    accessible.querySelectorAll('[aria-hidden="true"]').forEach((element2) => element2.remove());
    let key = source?.key || original.dataset.i18n || accessible.textContent.trim(), params = source?.params, component = new BasicButton(buttonOptions(original, t(key, params))), element = component.element;
    for (let attribute of original.attributes) ["class", "style", "type", "data-bricks-mounted"].includes(attribute.name) || element.setAttribute(attribute.name, attribute.value);
    element.classList.add(...original.classList), element.dataset.bricksMounted = "BasicButton", element.onclick = original.onclick, element.setAttribute("aria-label", original.dataset.i18nAriaLabel ? t(original.dataset.i18nAriaLabel) : t(key, params)), component.mount(original.parentNode), original.replaceWith(element);
    let old = records.get(original);
    return old && (old.instance.destroy(), records.delete(original)), buttonSources.set(element, { key, params }), track(component, "BasicButton"), element;
  }
  function mountButtons(root) {
    let buttons = Array.from(root.querySelectorAll("button:not([data-bricks-mounted])"));
    root.matches?.("button:not([data-bricks-mounted])") && buttons.unshift(root), buttons.forEach((original) => replaceButton(original));
  }
  function setButtonLabel(element, key, params) {
    return replaceButton(element, { key, params });
  }
  function featureCard(root, tool, onClick) {
    let component = new FeatureCard({ title: t(tool.titleKey || tool.title), description: t(tool.descriptionKey || tool.desc), badge: tool.popular ? t("common.popular") : "", badgeColor: "var(--cl-primary)", elevated: !1, onClick: () => onClick(tool.id), customData: { tool: tool.id } });
    return component.element.classList.add("tool-card"), component.element.dataset.tool = tool.id, component.element.dataset.bricksMounted = "FeatureCard", component.element.setAttribute("aria-label", t(tool.titleKey || tool.title)), component.setLightMode(!0), component.mount(root), track(component, "FeatureCard"), component;
  }
  function notify(message) {
    notification && notification.close();
    let element;
    notification = new Notification({ message: t(message), position: "bottom-center", duration: 4500, onClose: () => {
      element && records.delete(element);
    } }), notification.show(), element = notification.element, element.setAttribute("role", "status"), element.setAttribute("aria-live", "polite"), track(notification, "Notification", element);
  }
  function translateDOM(root = document.body) {
    let nodes = [];
    root.matches?.("[data-i18n],[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title]") && nodes.push(root), nodes.push(...root.querySelectorAll("[data-i18n],[data-i18n-placeholder],[data-i18n-aria-label],[data-i18n-title]"));
    for (let element of nodes) {
      if (element.dataset.i18n) {
        if (records.get(element)?.type === "BasicButton") {
          setButtonLabel(element, element.dataset.i18n);
          continue;
        }
        element.dataset.bricksMounted || (element.textContent = t(element.dataset.i18n));
      }
      for (let [attribute, key] of [["placeholder", "i18nPlaceholder"], ["aria-label", "i18nAriaLabel"], ["title", "i18nTitle"]]) element.dataset[key] && element.setAttribute(attribute, t(element.dataset[key]));
    }
  }
  function refreshLanguageControl() {
    languageComponent && (languageComponent.setValue(language), languageComponent.selector.setAttribute("aria-label", t("common.language")));
  }
  function mountLanguageSelector(container) {
    if (container)
      return languageComponent && languageHost === container ? (refreshLanguageControl(), languageComponent) : (destroyWithin(container), container.replaceChildren(), languageHost = container, languageComponent = new Dropdown({ items: supportedLanguages, value: language, width: "100%", clearable: !1, onChange: setLanguage }), languageComponent.selector.id = "language-select", languageComponent.selector.setAttribute("aria-label", t("common.language")), languageComponent.element.dataset.bricksMounted = "Dropdown", languageComponent.mount(container), track(languageComponent, "Dropdown"), languageComponent);
  }
  function numericDraft(record) {
    let raw2 = record.input.value.trim();
    return /^[+-]?\d+$/.test(raw2) ? Number(raw2) : raw2;
  }
  function validNumericDraft(record) {
    let raw2 = record.input.value.trim(), value = numericDraft(record);
    return raw2 !== "" && /^[+-]?\d+$/.test(raw2) && Number.isFinite(value) && Number.isInteger(value) && value >= record.schema.min && value <= record.schema.max;
  }
  function valueOf(record) {
    return record.schema.component === "File" ? record.input.files?.[0] || record.file || null : record.schema.component === "Dropdown" ? record.input.value : record.schema.component === "NumberInput" ? numericDraft(record) : record.instance.getValue();
  }
  function readToolOptions(container) {
    let form = forms.get(container);
    if (!form) return {};
    let result = Object.fromEntries(form.fields.map((record) => [record.schema.name, valueOf(record)]));
    return result.watermarkImage && (result.imageFile = result.watermarkImage), result;
  }
  function applyConditions(container) {
    let form = forms.get(container);
    if (!form) return;
    let values = readToolOptions(container);
    for (let record of form.fields) {
      let condition = record.schema.visibleWhen;
      record.hidden = !!condition && !Object.entries(condition).every(([key, value]) => String(values[key]) === String(value)), record.host.classList.toggle("hidden", record.hidden);
      let disabled = form.disabled || record.hidden;
      record.disabled !== disabled && (record.disabled = disabled, record.input.disabled = disabled, record.instance?.setDisabled(disabled));
    }
  }
  function emitChange(container, event) {
    applyConditions(container), forms.get(container)?.onChange?.(readToolOptions(container), event);
  }
  function renderToolOptions(container, tool, { values = {}, onChange, extraFields = [] } = {}) {
    let previous = forms.get(container);
    previous && (container.removeEventListener("input", previous.handler), container.removeEventListener("change", previous.handler)), destroyWithin(container), container.replaceChildren();
    let form = { fields: [], disabled: !1, onChange, handler: (event) => emitChange(container, event) };
    forms.set(container, form);
    for (let field2 of [...toolSchemas[tool] || [], ...extraFields, outputNameField]) {
      let definition = field2.ui ? { ...field2, ...field2.ui } : field2;
      if (definition.component === "Text") {
        let help2 = document.createElement("p");
        help2.className = "help", help2.textContent = definition.text ?? t(definition.textKey), container.append(help2);
        continue;
      }
      let host = document.createElement("div");
      host.className = "tool-field field", host.dataset.field = definition.name, container.append(host);
      let value = Object.prototype.hasOwnProperty.call(values, definition.name) ? values[definition.name] : definition.defaultKey ? t(definition.defaultKey) : definition.value ?? "", label2 = definition.label ?? t(definition.labelKey), hint = definition.hintKey ? t(definition.hintKey) : "", record = { schema: definition, host, instance: null, input: null, hidden: !1, file: null, disabled: !1 };
      if (definition.component === "File") {
        let labelElement = document.createElement("label");
        labelElement.textContent = label2, labelElement.htmlFor = definition.name, host.append(labelElement);
        let input = document.createElement("input");
        if (input.type = "file", input.accept = definition.accept, input.name = input.id = definition.name, input.setAttribute("aria-label", label2), host.append(input), record.input = input, record.file = value instanceof File ? value : null, definition.warningKey) {
          let warning = document.createElement("p");
          warning.className = "model-warning", warning.id = definition.name + "-warning", warning.textContent = t(definition.warningKey), host.insertBefore(warning, input), input.setAttribute("aria-describedby", warning.id);
        }
        if (definition.download) {
          let link = document.createElement("a");
          link.className = "field-download", link.href = definition.download.href, link.textContent = t(definition.download.labelKey), link.target = "_blank", link.rel = "noopener", definition.warningKey && link.setAttribute("aria-describedby", definition.name + "-warning"), host.append(link);
        }
        if (record.file) {
          try {
            let selected = new DataTransfer();
            selected.items.add(record.file), input.files = selected.files;
          } catch {
          }
          if (!input.files.length) {
            let filename = document.createElement("span");
            filename.className = "help", filename.dataset.userContent = "", filename.textContent = record.file.name, host.append(filename), input.addEventListener("change", () => filename.remove(), { once: !0 });
          }
        }
        input.addEventListener("change", () => {
          record.file = input.files[0] || null;
        });
      } else if (definition.component === "Dropdown") {
        let labelElement = document.createElement("label");
        labelElement.id = "label-" + definition.name, labelElement.textContent = label2, host.append(labelElement);
        let component = new Dropdown({ items: definition.items.map((item) => ({ value: item.value, label: item.label ?? t(item.labelKey) })), value: String(value), clearable: !1, width: "100%", onChange: (next) => {
          record.input.value = String(next ?? ""), record.input.dispatchEvent(new Event("change", { bubbles: !0 }));
        } });
        component.selector.id = "select-" + definition.name, component.selector.setAttribute("aria-label", label2), component.selector.setAttribute("aria-labelledby", labelElement.id), component.mount(host);
        let input = document.createElement("input");
        input.type = "hidden", input.name = input.id = definition.name, input.value = String(value), host.append(input), record.input = input, record.instance = component, track(component, "Dropdown", component.element, { input });
      } else {
        let options = { label: label2, value, placeholder: definition.placeholderKey ? t(definition.placeholderKey) : definition.placeholder || "", disabled: !1, width: "100%" }, component = definition.component === "NumberInput" ? new NumberInput({ ...options, min: definition.min, max: definition.max, step: definition.step, precision: 0, preserveInvalidDraft: !0, showButtons: !0, onChange: () => record.input.dispatchEvent(new Event("change", { bubbles: !0 })) }) : new TextInput({ ...options, type: definition.type || "text", required: !!definition.required, hint, maxLength: definition.maxLength, autocomplete: definition.autocomplete, enableSecurity: !1 });
        component.input.id = component.input.name = definition.name, component.input.setAttribute("aria-label", label2), component.input.dataset.bricksMounted = definition.component, definition.required && (component.input.required = !0), definition.component === "NumberInput" && (component.input.inputMode = "numeric");
        let labelElement = component.element.querySelector("label");
        labelElement && (labelElement.htmlFor = definition.name), component.element.dataset.bricksMounted = definition.component, component.mount(host), record.instance = component, record.input = component.input, track(component, definition.component, component.element, { input: record.input }), definition.component === "NumberInput" && (component.input.value = String(value ?? ""), component.input.addEventListener("input", () => {
          validNumericDraft(record) && component.setValue(numericDraft(record));
        }));
      }
      if (hint && definition.component !== "TextInput") {
        let help2 = document.createElement("p");
        help2.className = "help", help2.textContent = hint, host.append(help2);
      }
      form.fields.push(record);
    }
    return container.addEventListener("input", form.handler), container.addEventListener("change", form.handler), applyConditions(container), form;
  }
  function setFormDisabled(container, disabled) {
    let form = forms.get(container);
    form && (form.disabled = disabled, applyConditions(container));
  }
  function validateToolOptions(container) {
    let form = forms.get(container);
    if (!form) return !0;
    let valid = !0;
    for (let record of form.fields) {
      if (record.instance?.clearError?.(), record.hidden) continue;
      let value = valueOf(record), error = "";
      if (record.schema.required && (value === null || String(value).length === 0) && (error = t("common.required")), record.schema.component === "NumberInput") {
        let number4 = Number(value);
        value === null || value === "" || typeof value == "string" || !Number.isFinite(number4) ? error = t("common.number") : number4 < record.schema.min || number4 > record.schema.max ? error = t("common.bounds", { min: record.schema.min, max: record.schema.max }) : Number.isInteger(number4) || (error = t("common.integer"));
      }
      error && (record.instance?.setError?.(error), valid = !1);
    }
    return valid;
  }
  function setControlValue(name, value, root = document) {
    let entry = Array.from(records.values()).find((record) => record.input?.name === name && (root === document || root.contains(record.element)));
    if (entry) {
      entry.instance.setValue(value), entry.input.type === "hidden" && (entry.input.value = String(value ?? ""));
      return;
    }
    let input = root.querySelector(`[name="${CSS.escape(name)}"]`);
    input && (input.value = value ?? "");
  }
  function mountProgress(container) {
    if (container)
      return destroyWithin(container), container.replaceChildren(), progressComponent = new Progress({ value: 0, max: 100, showText: !1 }), progressComponent.mount(container), track(progressComponent, "Progress"), progressComponent;
  }
  function setProgress(value) {
    progressComponent?.setValue(Number(value) || 0);
  }
  function initializeUI() {
    document.documentElement.lang = language === "zh-TW" ? "zh-Hant" : language, translateDOM(document.body), mountButtons(document.body), mountLanguageSelector(document.getElementById("languageControl")), window.addEventListener("pagehide", (event) => {
      event.persisted || (destroyWithin(document.body), Notification.closeAll(), notification = null);
    });
  }

  // js/app-copy.js
  var messages = {
    allPages: ["全選", "All", "すべて"],
    oddPages: ["奇數頁", "Odd pages", "奇数ページ"],
    evenPages: ["偶數頁", "Even pages", "偶数ページ"],
    invertPages: ["反向選取", "Invert", "選択を反転"],
    noPages: ["取消全選", "Clear selection", "選択を解除"],
    selectedCount: ["已選 {count}／{total} 頁", "{count} of {total} selected", "{total} ページ中 {count} ページ選択"],
    originalKept: ["壓縮後沒有變小，已保留原始 PDF。", "Compression did not reduce the size. The original PDF was kept.", "圧縮しても小さくならなかったため、元の PDF を保持しました。"],
    sizeChange: ["檔案大小 {before} → {after}（{change}）", "File size {before} → {after} ({change})", "ファイルサイズ {before} → {after}（{change}）"],
    resourceCount: ["{loaded} / {total} 項", "{loaded} / {total} items", "{loaded} / {total} 件"],
    offlineCount: ["正在儲存離線資源 · {loaded} / {total} 項", "Saving offline resources · {loaded} / {total}", "オフライン用リソースを保存中 · {loaded} / {total} 件"],
    exportLoading: ["正在載入 Office 匯出元件…", "Loading the Office export components…", "Office 書き出し用のコンポーネントを読み込み中…"],
    convert: ["Office 轉換", "Office conversion", "Office 変換"],
    brand: ["Pdf4Agent", "Pdf4Agent", "Pdf4Agent"],
    desk: ["工作桌", "Workspace", "ワークスペース"],
    downloadApp: ["打包並下載離線版", "Build and download offline ZIP", "オフライン版を作成して保存"],
    agentAPI: ["API 與代理整合", "API and agent integration", "API・エージェント連携"],
    packageStart: ["正在讀取發行檔案…", "Reading release files…", "配布ファイルを読み込み中…"],
    packageFolder: ["請選擇解壓後含有 index.html 的資料夾。", "Choose the extracted folder that contains index.html.", "展開した index.html のあるフォルダーを選択してください。"],
    packageFolderError: ["未能打包。請選取完整解壓的原版資料夾，再試一次。", "Select the complete, unmodified extracted folder and try again.", "展開した配布フォルダー全体を選んで、もう一度お試しください。"],
    packageCancelled: ["已取消打包。", "Packaging cancelled.", "作成をキャンセルしました。"],
    packageProgress: ["正在建立離線包 {percent}%", "Building offline ZIP {percent}%", "オフライン版を作成中 {percent}%"],
    packageDone: ["已開始下載。解壓縮即可啟動本機版。", "Download started. Extract the ZIP to run locally.", "ダウンロードを開始しました。展開して起動できます。"],
    packageError: ["打包失敗。請重新連線，或從完整解壓的本機版重試。", "Could not build the ZIP. Reconnect or retry from a fully extracted copy.", "作成できませんでした。再接続するか、展開済みの完全なコピーから再実行してください。"],
    eyebrow: ["把時間留給更重要的事", "LESS PAPERWORK, MORE POSSIBILITY.", "大切なことに、もっと時間を。"],
    workspaceEyebrow: ["你的文件工作區", "YOUR DOCUMENT WORKSPACE", "あなたのドキュメント作業スペース"],
    showPreview: ["查看即時結果", "View live result", "結果プレビューへ"],
    all: ["所有工具", "All tools", "すべてのツール"],
    categories: ["工具分類", "Categories", "カテゴリー"],
    pages: ["合併與分割", "Merge & split", "結合と分割"],
    images: ["圖片與 PDF", "Images & PDF", "画像と PDF"],
    edit: ["整理與加註", "Organize & annotate", "整理と編集"],
    security: ["密碼與保護", "Passwords & protection", "パスワードと保護"],
    privacyTitle: ["你的文件，只在這裡。", "Your files stay with you.", "ファイルはこの端末だけに。"],
    privacyBody: ["在裝置上處理，無需帳號，也不上傳。", "Processed on your device. No account or upload.", "端末内で処理。アカウントもアップロードも不要。"],
    local: ["Bricks4Agent · 本機處理", "Bricks4Agent · On-device", "Bricks4Agent · ローカル処理"],
    hero: ["文件大小事，", "Less paperwork,", "書類の作業を、"],
    heroAccent: ["在這裡輕鬆完成。", "more possibilities.", "もっとシンプルに。"],
    heroBody: ["合併、分割、轉換與編輯。所有變更都能先預覽，再匯出。", "Merge, split, convert and edit. Preview your changes before exporting.", "結合、分割、変換、編集。変更した結果を確認してから保存。"],
    noUpload: ["無需上傳", "No uploads", "アップロード不要"],
    offline: ["離線可用", "Works offline", "オフライン対応"],
    previewFirst: ["結果即時預覽", "Live result preview", "結果をすぐに確認"],
    findTool: ["找到你需要的工具", "Find your tool", "ツールを選択"],
    toolsHint: ["從一份文件，開始更順手的工作。", "A better workflow starts with one file.", "ひとつのファイルから、快適な作業へ。"],
    search: ["搜尋工具…", "Search tools…", "ツールを検索…"],
    noTools: ["找不到工具，請試試其他關鍵字。", "No tools found. Try another keyword.", "ツールが見つかりません。別のキーワードをお試しください。"],
    workflowTitle: ["先看結果，再安心儲存。", "See the result before you save.", "結果を確認してから保存。"],
    workflowBody: ["加入檔案 → 調整設定 → 查看即時結果 → 匯出同一份檔案。", "Add files → adjust settings → preview → export the exact same file.", "ファイル追加 → 設定変更 → 結果確認 → 同じファイルを保存。"],
    back: ["返回所有工具", "Back to all tools", "ツール一覧に戻る"],
    addFiles: ["加入檔案", "Add files", "ファイルを追加"],
    clear: ["清空", "Clear", "クリア"],
    selectPdf: ["選擇 PDF 檔案", "Choose PDF files", "PDF を選択"],
    selectImages: ["選擇 PNG／JPG 圖片", "Choose PNG / JPG images", "PNG / JPG 画像を選択"],
    drop: ["點一下選檔，或將檔案拖放至此", "Choose files or drop them here", "ファイルを選ぶか、ここにドロップ"],
    pdfHint: ["PDF · 單檔最多 100 MB", "PDF · Up to 100 MB per file", "PDF · 1 ファイル最大 100 MB"],
    imageHint: ["PNG、JPG、JPEG · 可多選", "PNG, JPG, JPEG · Multiple files", "PNG・JPG・JPEG · 複数選択可"],
    noFiles: ["尚未加入檔案", "No files added yet", "ファイルが追加されていません"],
    fileSummary: ["{count} 個檔案 · {size}", "{count} files · {size}", "{count} ファイル · {size}"],
    pagesCount: ["{count} 頁", "{count} pages", "{count} ページ"],
    up: ["上移 {name}", "Move {name} up", "{name} を上へ"],
    down: ["下移 {name}", "Move {name} down", "{name} を下へ"],
    remove: ["移除 {name}", "Remove {name}", "{name} を削除"],
    mergeRange: ["{name} 的合併頁碼", "Pages to merge from {name}", "{name} から結合するページ"],
    rangePlaceholder: ["全部頁面，或 1-3,5", "All pages, or 1-3,5", "すべてのページ、または 1-3,5"],
    options: ["編輯與輸出設定", "Edit & export settings", "編集と出力設定"],
    generate: ["確認並產生結果", "Prepare these results", "この結果を確定"],
    cancel: ["取消處理", "Cancel", "キャンセル"],
    startHint: ["加入檔案後，會自動產生結果預覽。", "Add files to generate a live result preview.", "ファイルを追加すると結果プレビューを生成します。"],
    previewTitle: ["所見即所得 · 結果預覽", "What you see is what you export", "表示した結果をそのまま保存"],
    ocrPreviewTitle: ["OCR 辨識文字", "OCR text", "OCR 認識テキスト"],
    startOcrPreview: ["辨識並預覽文字", "Recognize and preview text", "文字を認識してプレビュー"],
    ocrStartHint: ["選好原稿類型後，按「辨識並預覽文字」。", "Choose the document type and select “Recognize and preview text”.", "原稿の種類を選び、「文字を認識してプレビュー」を押してください。"],
    ocrProgress: ["{message}", "{message}", "{message}"],
    ocrPreviewEmptyPage: ["此頁未辨識出文字。", "No text was recognized on this page.", "このページでは文字が認識されませんでした。"],
    ocrPreviewHint: ["可選取並複製辨識文字。下載的 PDF 含有可搜尋的文字層。", "Select and copy the recognized text. The downloaded PDF includes a searchable text layer.", "認識した文字を選択してコピーできます。ダウンロードする PDF には検索可能なテキスト層が含まれます。"],
    previewEmpty: ["加入檔案並調整設定，這裡會顯示實際輸出結果。", "Add files and adjust settings to see the actual output here.", "ファイルと設定を変更すると実際の出力結果がここに表示されます。"],
    previewBuilding: ["正在更新實際輸出預覽…", "Updating the actual output preview…", "実際の出力プレビューを更新中…"],
    previewReady: ["這份預覽與匯出的檔案內容相同。", "The preview and exported file contain the same result.", "このプレビューと保存するファイルの内容は同じです。"],
    previewDirty: ["設定已變更，正在準備新結果。", "Settings changed. Preparing the new result.", "設定が変わりました。新しい結果を準備中です。"],
    securityPreview: ["輸入密碼後按確認；解密結果可預覽，加密結果會保持受保護狀態。", "Enter a password and confirm. Decrypted results can be previewed; encrypted results remain protected.", "パスワードを入力して確定。復号結果は確認でき、暗号化結果は保護されたままです。"],
    protectedPreview: ["結果已加密。請下載後以設定的密碼開啟。", "This result is encrypted. Download it and open it with your password.", "結果は暗号化されています。保存後に設定したパスワードで開いてください。"],
    previewError: ["無法產生預覽：{message}", "Preview unavailable: {message}", "プレビューを生成できません：{message}"],
    previous: ["上一頁", "Previous page", "前のページ"],
    next: ["下一頁", "Next page", "次のページ"],
    previewPage: ["第 {page}／{total} 頁", "Page {page} of {total}", "{total} ページ中 {page} ページ"],
    previewDocument: ["結果檔案", "Result file", "出力ファイル"],
    zoom: ["預覽縮放", "Preview zoom", "表示倍率"],
    sourceTitle: ["來源頁面與操作", "Source pages & actions", "元ページと操作"],
    reverse: ["反向排序", "Reverse order", "逆順にする"],
    sourceHelp: ["下方是來源頁面。變更會反映在上方實際結果預覽。", "These are source pages. Changes appear in the result preview above.", "下は元のページです。変更は上の結果プレビューに反映されます。"],
    reorderHelp: ["使用前移／後移調整順序，編號代表原始頁碼。", "Move pages to change their order. Numbers refer to the original pages.", "前後のボタンで順序を変更。番号は元のページ番号です。"],
    selectHelp: ["勾選要處理的頁面，結果會即時更新。", "Select pages to process. The result updates automatically.", "処理するページを選択すると結果が自動更新されます。"],
    sourcePage: ["原始第 {page} 頁", "Source page {page}", "元の {page} ページ"],
    selectPage: ["選擇第 {page} 頁", "Select page {page}", "{page} ページを選択"],
    moveEarlier: ["前移第 {page} 頁", "Move page {page} earlier", "{page} ページを前へ"],
    moveLater: ["後移第 {page} 頁", "Move page {page} later", "{page} ページを後へ"],
    more: ["載入更多來源頁面", "Load more source pages", "元のページを追加表示"],
    resultTitle: ["已確認的結果", "Prepared results", "確定した結果"],
    zip: ["全部打包 ZIP", "Download all as ZIP", "すべて ZIP で保存"],
    save: ["儲存", "Save", "保存"],
    resultHint: ["請先儲存結果。修改設定會清除先前確認的結果。", "Save your results first. Changing settings clears the previous prepared results.", "結果を保存してください。設定を変えると確定済みの結果はクリアされます。"],
    prepared: ["已產生 {count} 個結果，與預覽內容一致。", "{count} results prepared, matching the preview.", "プレビューと同じ {count} 件の結果を確定しました。"],
    ready: ["檔案已就緒。調整設定即可預覽實際結果。", "Files are ready. Adjust settings to preview the result.", "ファイルを読み込みました。設定を変更して結果を確認できます。"],
    reading: ["正在讀取 {name}…", "Reading {name}…", "{name} を読み込み中…"],
    cleared: ["已清空檔案。", "Files cleared.", "ファイルをクリアしました。"],
    duplicates: ["這些檔案已在清單中。", "These files are already in the list.", "これらのファイルは追加済みです。"],
    selectPdfError: ["請選擇 PDF 檔案。", "Choose a PDF file.", "PDF ファイルを選択してください。"],
    selectImageError: ["請選擇 PNG 或 JPG 圖片。", "Choose PNG or JPG images.", "PNG または JPG 画像を選択してください。"],
    onePdf: ["這個工具一次只能處理一份 PDF。", "This tool processes one PDF at a time.", "このツールは一度に 1 つの PDF を処理します。"],
    emptyFile: ["「{name}」是空白檔案。", "“{name}” is empty.", "「{name}」は空のファイルです。"],
    sizeLimit: ["單檔最多 100 MB，清單合計最多 200 MB。請分批處理。", "Limit: 100 MB per file and 200 MB total. Process larger jobs in batches.", "1 ファイル最大 100 MB、合計 200 MB です。分割して処理してください。"],
    invalidPdf: ["無法讀取 PDF；檔案可能損壞或格式不相容。", "Cannot read this PDF. It may be damaged or unsupported.", "PDF を読み込めません。破損または未対応の形式の可能性があります。"],
    encrypted: ["此 PDF 有密碼保護，請先使用解除加密工具。", "This PDF is protected. Use the decrypt tool first.", "この PDF は保護されています。先に復号ツールを使ってください。"],
    wrongPassword: ["密碼不正確，無法解密此 PDF。", "The password is incorrect. This PDF could not be decrypted.", "パスワードが違うため PDF を復号できません。"],
    passwordMismatch: ["兩次輸入的開啟密碼不一致。", "The two opening passwords do not match.", "入力した 2 つのパスワードが一致しません。"],
    passwordRequired: ["請輸入開啟密碼。", "Enter an opening password.", "開くためのパスワードを入力してください。"],
    selectPageError: ["請至少選擇一頁。", "Select at least one page.", "少なくとも 1 ページ選択してください。"],
    deletePageError: ["請輸入或勾選要刪除的頁面。", "Enter or select the pages to delete.", "削除するページを入力または選択してください。"],
    deleteAllError: ["不能刪除所有頁面，請至少保留一頁。", "You cannot delete every page. Keep at least one.", "すべてのページは削除できません。1 ページ以上残してください。"],
    rangeError: ["頁碼格式錯誤或超出範圍，請使用例如 1-3,5。", "Invalid or out-of-range pages. Use a format such as 1-3,5.", "ページ指定が無効または範囲外です。例：1-3,5。"],
    duplicatePage: ["頁碼 {page} 重複，請調整範圍。", "Page {page} is repeated. Adjust the range.", "{page} ページが重複しています。範囲を修正してください。"],
    watermarkImageError: ["請選擇浮水印圖片。", "Choose a watermark image.", "透かし画像を選択してください。"],
    watermarkSizeError: ["浮水印圖片請小於 20 MB。", "Use a watermark image smaller than 20 MB.", "透かし画像は 20 MB 未満にしてください。"],
    busy: ["請等待目前操作完成，或先取消。", "Wait for the current operation or cancel it first.", "現在の処理が終わるまで待つか、キャンセルしてください。"],
    processing: ["正在處理…", "Processing…", "処理中…"],
    cancelled: ["已取消處理，原始檔案仍保留。", "Cancelled. Your source files are preserved.", "キャンセルしました。元のファイルは保持されています。"],
    cancelling: ["正在取消，請稍候…", "Cancelling…", "キャンセル中…"],
    downloading: ["已交給瀏覽器下載，請查看下載清單。", "Sent to your browser. Check your downloads.", "ブラウザーへ送信しました。ダウンロード一覧を確認してください。"],
    zipping: ["正在打包 ZIP…", "Preparing ZIP…", "ZIP を作成中…"],
    zipReady: ["ZIP 已產生。", "ZIP prepared.", "ZIP を作成しました。"],
    genericError: ["處理失敗，請檢查檔案與設定。", "Processing failed. Check your files and settings.", "処理に失敗しました。ファイルと設定を確認してください。"],
    passwordLength: ["密碼最多 127 個 UTF-8 位元組。", "Passwords must be at most 127 UTF-8 bytes.", "パスワードは UTF-8 で最大 127 バイトです。"],
    renderLimit: ["頁面或圖片過大，請降低解析度。", "The page or image is too large. Reduce the resolution.", "ページまたは画像が大きすぎます。解像度を下げてください。"],
    previewUnsupported: ["此瀏覽器無法顯示結果預覽。", "This browser cannot display the result preview.", "このブラウザーでは結果プレビューを表示できません。"],
    help: ["使用說明", "Help", "使い方"],
    close: ["關閉", "Close", "閉じる"],
    helpTitle: ["使用 Pdf4Agent", "Using Pdf4Agent", "Pdf4Agent の使い方"],
    helpFlow: ["選擇工具、加入檔案並調整設定，實際輸出會自動顯示在預覽中；按確認後可儲存相同結果。", "Choose a tool, add files and adjust settings. The actual output appears in the live preview; confirm to save that same result.", "ツールとファイルを選び、設定を変更すると実際の出力を表示します。確定後に同じ結果を保存できます。"],
    helpPages: ["頁碼從 1 開始，區間如 1-3,5；分割多組範圍以分號分隔。", "Page numbers start at 1. Use 1-3,5 for ranges and semicolons between split groups.", "ページ番号は 1 から。範囲は 1-3,5、分割グループの区切りはセミコロンです。"],
    helpSecurity: ["密碼工具需按確認才執行；加密採 AES-256。解密後會顯示實際結果。", "Password tools run only when confirmed. Encryption uses AES-256; decrypted results can be previewed.", "パスワードの処理は確定ボタンで実行。AES-256 で暗号化し、復号後の結果を表示します。"],
    helpPrivacy: ["檔案只在本機使用。切換工具或關閉頁面會清除內容，請先儲存結果。", "Files stay on your device. Switching tools or closing the page clears the workspace, so save your results first.", "ファイルは端末内だけで使用。ツール切替やページ終了で内容を消去するため、先に結果を保存してください。"],
    helpLimit: ["單檔最多 100 MB，合計 200 MB。修改 PDF 可能使既有數位簽章失效。", "Up to 100 MB per file and 200 MB total. Modifying a PDF may invalidate existing digital signatures.", "1 ファイル最大 100 MB、合計 200 MB。PDF の変更で既存の電子署名が無効になる場合があります。"],
    light: ["淺色模式", "Light mode", "ライトモード"],
    dark: ["深色模式", "Dark mode", "ダークモード"],
    footer: ["Pdf4Agent", "Pdf4Agent", "Pdf4Agent"],
    footerPrivacy: ["無追蹤 · 無上傳 · 無廣告", "No tracking · No uploads · No ads", "追跡なし · アップロードなし · 広告なし"],
    localServer: ["使用 start.cmd 啟動本機網站。", "Use start.cmd to launch the local website.", "start.cmd でローカルサイトを起動できます。"],
    unnamed: ["Pdf4Agent_輸出", "Pdf4Agent_results", "Pdf4Agent_結果"]
  };
  ["zh-TW", "en", "ja"].forEach((lang, index) => registerMessages(lang, "work", Object.fromEntries(Object.entries(messages).map(([key, values]) => [key, values[index]]))));
  function localizedError(error) {
    let message = String(error?.message || error || ""), catalogEntry = Object.entries(messages).find(([, translations]) => translations.includes(message));
    if (catalogEntry) return t("work." + catalogEntry[0]);
    let key = /127.*UTF|127.*位元/.test(message) ? "passwordLength" : /密碼不正確|invalid password/i.test(message) ? "wrongPassword" : /密碼保護|加密|password.*protect|encrypt/i.test(message) ? "encrypted" : /不能刪除所有/.test(message) ? "deleteAllError" : /頁碼.*重複/.test(message) ? "duplicatePage" : /頁碼|範圍|至少.*頁/.test(message) ? "rangeError" : /圖片過大|像素|解析度|canvas/i.test(message) ? "renderLimit" : /無法讀取|有效.*PDF|PDF.*格式|damaged/i.test(message) ? "invalidPdf" : "genericError";
    return t("work." + key, { page: message.match(/頁碼\s*(\d+)/)?.[1] || "" });
  }

  // js/advanced-copy.js
  var tools = {
    "zh-TW": [
      ["壓縮 PDF", "保留文字與表單，或將掃描頁面轉為 JPEG。"],
      ["裁切 PDF", "調整頁面顯示邊界，預覽實際裁切結果。"],
      ["編輯 PDF", "在指定頁面疊加文字、圖片或色塊。"],
      ["簽署 PDF", "放置簽名圖片，產生可預覽的視覺簽名。"],
      ["永久遮蔽", "遮住指定區域，重建為不含原始物件的影像 PDF。"],
      ["修復 PDF", "使用本機 QPDF 嘗試重建可恢復的文件結構。"],
      ["比較 PDF", "將兩份文件逐頁並排，標示視覺差異。"],
      ["PDF 轉文字", "從既有文字層擷取文字，另存 TXT。"],
      ["PDF 轉 Markdown", "擷取文字與分頁，轉為簡易 Markdown。"],
      ["填寫 PDF 表單", "偵測既有表單欄位、填寫並選擇是否平面化。"],
      ["OCR 文字辨識", "離線辨識掃描頁面，建立可搜尋的 PDF。"],
      ["HTML 轉 PDF", "將本機 HTML 的安全內容轉為影像 PDF。"],
      ["掃描轉 PDF", "手機拍照或選取文件照片，整理成 PDF。"]
    ],
    en: [["Compress PDF", "Keep text and forms or convert scanned pages to JPEG."], ["Crop PDF", "Adjust visible page margins and preview the actual crop."], ["Edit PDF", "Overlay text, an image, or a rectangle on selected pages."], ["Sign PDF", "Place a signature image as a visual signature."], ["Permanent redaction", "Cover a region and rebuild image-only pages without original objects."], ["Repair PDF", "Use local QPDF to try recovering document structure."], ["Compare PDF", "Compare two documents side by side with visual differences."], ["PDF to text", "Extract the existing text layer to a TXT file."], ["PDF to Markdown", "Extract text and page breaks as simple Markdown."], ["Fill PDF forms", "Detect and fill existing form fields; optionally flatten."], ["OCR PDF", "Recognize scanned pages offline and create a searchable PDF."], ["HTML to PDF", "Convert safe content from a local HTML file to an image PDF."], ["Scan to PDF", "Take document photos or choose images and combine them."]],
    ja: [["PDF を圧縮", "文字とフォームを保持するか、スキャンを JPEG に変換します。"], ["PDF を切り抜く", "表示範囲を変更し、実際の結果を確認します。"], ["PDF を編集", "選択ページに文字、画像、長方形を重ねます。"], ["PDF に署名", "署名画像を配置する視覚的な署名です。"], ["永久墨消し", "領域を塗り、元のオブジェクトを含まない画像 PDF に再構築します。"], ["PDF を修復", "ローカル QPDF で構造の回復を試みます。"], ["PDF を比較", "文書を並べて表示し、視覚的な違いを示します。"], ["PDF をテキストに", "既存の文字レイヤーを TXT に抽出します。"], ["PDF を Markdown に", "文字と改ページを簡易 Markdown に変換します。"], ["PDF フォームに入力", "既存のフォームに入力し、必要ならフラット化します。"], ["OCR 文字認識", "スキャンをオフラインで認識し検索可能な PDF にします。"], ["HTML を PDF に", "ローカル HTML の安全な内容を画像 PDF にします。"], ["スキャンを PDF に", "スマートフォンで撮影・選択した画像をまとめます。"]]
  }, ids2 = ["compress", "crop", "edit", "sign", "redact-raster", "repair", "compare", "extract-text", "pdf-markdown", "forms", "ocr", "html", "scan"], copy = {
    "zh-TW": { x: "左側位置（%）", y: "上側位置（%）", width: "區域寬度（%）", height: "區域高度（%）", boxHelp: "座標以顯示頁面的左上角為原點；輸出預覽就是儲存結果。", scale: "解析度", dpi72: "72 dpi", dpi108: "108 dpi", dpi144: "144 dpi", quality: "JPEG 品質", q50: "50%", q75: "75%", q90: "90%", left: "左邊裁切（pt）", right: "右邊裁切（pt）", top: "上邊裁切（pt）", bottom: "下邊裁切（pt）", kind: "加入內容", text: "文字", image: "PNG / JPG 圖片", rectangle: "實心色塊", fontSize: "文字大小（pt）", color: "顏色（#RRGGBB）", signatureImage: "簽名圖片（PNG 可透明）", flatten: "表單輸出", keepFields: "保留可填寫欄位", flattenYes: "平面化為頁面內容", ocrLanguage: "辨識語言", english: "英文", traditional: "繁體中文", japanese: "日文", compressionMode: "壓縮方式", rasterMode: "影像壓縮（JPEG）", losslessMode: "無損壓縮（保留文字與表單）", compressHelp: "影像壓縮會移除文字層、表單與連結。無損壓縮保留這些內容，若無法縮小則傳回原檔。重寫 PDF 會影響數位簽章。", cropHelp: "只改變 CropBox 顯示範圍；被裁掉的內容仍存在。移除敏感內容請使用「永久遮蔽」。", editHelp: "新增內容會覆蓋在原頁面上；此功能不會修改原有文字，也不是永久遮蔽。", signHelp: "這是簽名圖片，並非憑證數位簽章。調整座標與大小後檢查輸出預覽。", redactHelp: "以黑色覆蓋選定頁面的區域，再將全部頁面重建為 PNG 影像。原始文字、註解、附件與表單都不會保留；請逐頁檢查。", repairHelp: "嘗試重建損壞的交叉參照與文件結構；遺失的內容無法憑空恢復。請保留原檔。", compareHelp: "請選取兩份 PDF。結果是並排的視覺比較報告，不會判定文字語意或法律差異。", textHelp: "僅擷取既有文字層，掃描文件請先執行 OCR。閱讀順序由原始 PDF 決定。", markdownHelp: "輸出簡易文字與分頁標題，無 AI 推論；不重建複雜表格或版面。", formsHelp: "載入文件後會列出既有的文字、勾選與選項欄位。不建立新欄位，不簽署憑證。", ocrHelp: "首次請等待本機模型載入。逐頁辨識；手機建議 108 dpi。完成前可取消，辨識文字請自行校對。", htmlHelp: "選取本機 .html 檔。僅保留文字、標題、清單、表格及內嵌 PNG/JPG；不執行程式或讀取外部資源。外觀採本工具的列印樣式。", selectHtml: "選取 HTML 檔案", htmlHint: ".html / .htm · 本機檔案", explicitHint: "按「產生結果檔案」開始本機處理，完成後可檢查輸出預覽。", noForms: "未找到可支援的既有表單欄位。", field: "欄位", formTrue: "已勾選", formFalse: "未勾選", formUnsupported: "以下欄位只保留，不支援編輯：{names}", offlinePreparing: "正在準備離線資源…", offlineReady: "離線資源已就緒", offlineFailed: "離線快取未完成；仍可從本機伺服器離線使用。" },
    en: { x: "Left position (%)", y: "Top position (%)", width: "Region width (%)", height: "Region height (%)", boxHelp: "Coordinates start at the top left of the displayed page. The preview is the saved result.", scale: "Resolution", dpi72: "72 dpi", dpi108: "108 dpi", dpi144: "144 dpi", quality: "JPEG quality", q50: "50%", q75: "75%", q90: "90%", left: "Crop left (pt)", right: "Crop right (pt)", top: "Crop top (pt)", bottom: "Crop bottom (pt)", kind: "Content", text: "Text", image: "PNG / JPG image", rectangle: "Filled rectangle", fontSize: "Font size (pt)", color: "Color (#RRGGBB)", signatureImage: "Signature image (transparent PNG supported)", flatten: "Form output", keepFields: "Keep editable fields", flattenYes: "Flatten into page content", ocrLanguage: "Recognition language", english: "English", traditional: "Traditional Chinese", japanese: "Japanese", compressionMode: "Compression mode", rasterMode: "Image compression (JPEG)", losslessMode: "Lossless (keep text and forms)", compressHelp: "JPEG removes text layers, forms and links. Lossless mode keeps them and returns the original if no smaller. Rewriting can invalidate digital signatures.", cropHelp: "Changes the CropBox only; cropped content still exists. Use permanent redaction for sensitive data.", editHelp: "Adds overlays; it does not edit existing text or permanently redact content.", signHelp: "This is an image signature, not a certificate-based digital signature. Check the output preview.", redactHelp: "Paints black over the selected region, then rebuilds ALL pages as PNG images. Original text, annotations, attachments and forms are discarded. Check every page.", repairHelp: "Tries rebuilding damaged cross references and structure. Missing content cannot be recovered from nothing. Keep your original.", compareHelp: "Select two PDFs. The output is a visual comparison report; it does not judge semantic or legal differences.", textHelp: "Extracts existing text only. Run OCR first for scans. Reading order depends on the source PDF.", markdownHelp: "Simple text and page headings, without AI inference or complex table/layout reconstruction.", formsHelp: "Existing text, checkbox and choice fields appear after loading. Does not create new fields or certificate signatures.", ocrHelp: "Allow time for local models to load. Processes pages sequentially; 108 dpi is recommended on phones. Cancel any time and proofread recognized text.", htmlHelp: "Choose a local .html file. Keeps text, headings, lists, tables and embedded PNG/JPG only. Scripts and external resources are excluded. Uses the toolbox print style.", selectHtml: "Choose an HTML file", htmlHint: ".html / .htm · local file", explicitHint: "Select Generate results to start local processing, then inspect the output preview.", noForms: "No supported existing form fields were found.", field: "Field", formTrue: "Checked", formFalse: "Unchecked", formUnsupported: "These fields are preserved without editing: {names}", offlinePreparing: "Preparing offline resources…", offlineReady: "Offline resources ready", offlineFailed: "Offline cache incomplete; the local server still works without internet." },
    ja: { x: "左位置（%）", y: "上位置（%）", width: "領域の幅（%）", height: "領域の高さ（%）", boxHelp: "表示ページの左上を原点とします。プレビューと保存結果は同じです。", scale: "解像度", dpi72: "72 dpi", dpi108: "108 dpi", dpi144: "144 dpi", quality: "JPEG 品質", q50: "50%", q75: "75%", q90: "90%", left: "左を切り抜く（pt）", right: "右を切り抜く（pt）", top: "上を切り抜く（pt）", bottom: "下を切り抜く（pt）", kind: "追加する内容", text: "文字", image: "PNG / JPG 画像", rectangle: "塗りつぶし長方形", fontSize: "文字サイズ（pt）", color: "色（#RRGGBB）", signatureImage: "署名画像（透明 PNG 対応）", flatten: "フォームの出力", keepFields: "編集可能な欄を保持", flattenYes: "ページにフラット化", ocrLanguage: "認識言語", english: "英語", traditional: "繁体字中国語", japanese: "日本語", compressionMode: "圧縮方法", rasterMode: "画像圧縮（JPEG）", losslessMode: "可逆圧縮（文字とフォームを保持）", compressHelp: "JPEG では文字レイヤー、フォーム、リンクが失われます。可逆圧縮はこれらを保持し、サイズが減らなければ元の PDF を返します。書き換えると電子署名が無効になる場合があります。", cropHelp: "CropBox のみを変更します。切り抜いた内容は残ります。機密情報には永久墨消しを使用してください。", editHelp: "内容を重ねます。既存の文字の編集や永久墨消しではありません。", signHelp: "画像による署名で、証明書付きの電子署名ではありません。プレビューを確認してください。", redactHelp: "選択領域を黒で塗り、全ページを PNG として再構築します。元の文字、注釈、添付、フォームは保持しません。全ページを確認してください。", repairHelp: "壊れた相互参照と構造の再構築を試みます。失われた内容は復元できません。原本を保存してください。", compareHelp: "PDF を 2 つ選択します。視覚比較レポートを作成し、意味や法的な違いは判定しません。", textHelp: "既存の文字のみを抽出します。スキャンには先に OCR を実行してください。読み順は原本に依存します。", markdownHelp: "文字とページ見出しの簡易出力です。AI 推論や複雑な表・レイアウトの再現はしません。", formsHelp: "読込後に既存の文字、チェック、選択欄を表示します。新規欄や証明書署名は作成しません。", ocrHelp: "ローカルモデルの読込をお待ちください。順次認識します。スマートフォンでは 108 dpi を推奨します。結果を校正してください。", htmlHelp: "ローカル .html を選択します。文字、見出し、リスト、表、埋込 PNG/JPG のみ保持します。スクリプトや外部資源は読み込みません。独自の印刷スタイルを使います。", selectHtml: "HTML を選択", htmlHint: ".html / .htm · ローカルファイル", explicitHint: "「結果を作成」でローカル処理を開始します。完了後に出力を確認できます。", noForms: "対応する既存のフォーム欄がありません。", field: "欄", formTrue: "選択", formFalse: "未選択", formUnsupported: "これらの欄は編集せず保持します：{names}", offlinePreparing: "オフライン資源を準備中…", offlineReady: "オフライン資源の準備完了", offlineFailed: "キャッシュ未完了です。ローカルサーバーはインターネットなしで使用できます。" }
  }, repairCopy = {
    "zh-TW": { repairHelp: "嘗試以 QPDF 重寫仍可讀取的文件結構，例如補回缺漏的結尾標記。嚴重的交叉參照損壞或遺失內容可能無法恢復，請保留原檔。", repairError: "無法修復這份 PDF；本機引擎無法讀取或恢復其結構。請保留原檔。" },
    en: { repairHelp: "Tries rewriting readable PDF structure, such as restoring a missing end marker. Severe cross-reference damage or missing content may not be recoverable. Keep your original.", repairError: "This PDF could not be repaired. The local engine cannot read or recover its structure. Keep your original." },
    ja: { repairHelp: "末尾マーカーの欠落など、読込可能な構造を QPDF で再構築します。重大な相互参照破損や欠落内容は回復できない場合があります。原本を保存してください。", repairError: "修復できません。ローカルエンジンが構造を読み取るか回復することができません。原本を保存してください。" }
  }, layoutCopy = {
    "zh-TW": { ocrLayout: "原稿版面", layoutAuto: "自動偵測整頁", layoutBlock: "單一文字區塊", layoutLine: "單行文字", licenses: "第三方授權" },
    en: { ocrLayout: "Page layout", layoutAuto: "Automatic page detection", layoutBlock: "Single text block", layoutLine: "Single text line", licenses: "Third-party licenses" },
    ja: { ocrLayout: "原稿のレイアウト", layoutAuto: "ページを自動検出", layoutBlock: "単一の文字ブロック", layoutLine: "1 行の文字", licenses: "第三者ライセンス" }
  }, glmCopy = {
    "zh-TW": { ocrGlm: "GLM-OCR", glmPack: "GLM-OCR 離線包（ZIP）", downloadGlmPack: "下載 GLM-OCR 獨立離線包", glmHelp: "選取下載的 ZIP 原檔，無須解壓。文件只在本機處理。請對照原稿校對文字。", glmWarning: "大型下載與高效能需求：獨立包約 740 MiB。下載時間及每頁 OCR 時間都可能大幅增加。需要支援 WebGPU 的瀏覽器與顯示卡。建議使用記憶體充足、具獨立顯示卡的高效能電腦；手機及低效能電腦可選 PP-OCRv6。" },
    en: { ocrGlm: "GLM-OCR", glmPack: "GLM-OCR offline pack (ZIP)", downloadGlmPack: "Download the separate GLM-OCR pack", glmHelp: "Select the downloaded ZIP without extracting it. Processing stays on your device. Check the text against the original.", glmWarning: "Large download and high hardware requirements. The separate pack is about 740 MiB. Downloading and recognizing each page can take substantially longer. A WebGPU browser and compatible GPU are required. A fast computer with ample memory and a dedicated GPU is recommended. On phones and lower-powered computers choose PP-OCRv6." },
    ja: { ocrGlm: "GLM-OCR", glmPack: "GLM-OCR オフラインパック（ZIP）", downloadGlmPack: "GLM-OCR の独立パックをダウンロード", glmHelp: "ZIP を展開せずに選択してください。文書は端末内で処理されます。認識結果を原稿と照合してください。", glmWarning: "大容量・高負荷：独立パックは約 740 MiB です。ダウンロードと各ページの文字認識に大幅に時間がかかる場合があります。WebGPU 対応ブラウザーと GPU が必要です。十分なメモリと単体 GPU を搭載した高性能 PC を推奨します。スマートフォンや低性能 PC ではPP-OCRv6 を選択してください。" }
  }, handwritingCopy = {
    "zh-TW": { ocrMode: "原稿類型", ocrPrint: "印刷文字", ocrHand: "橫排手寫文字", handwritingModel: "手寫辨識模型", ocrPp: "PP-OCRv6（預設）", handwritingPack: "PP-OCRv6 手寫模型包（ZIP）", downloadHandwritingPack: "下載 PP-OCRv6 手寫離線包", handwritingHelp: "選取 ZIP 原檔。預設 216 dpi（3 倍）會校正傾斜並去除表格線；較低解析度保留原掃描線條。若辨識過慢或超過每頁 1,600 萬、整份 1.2 億像素上限，可改用 108 dpi。請校對連筆、標點與繁簡字形。" },
    en: { ocrMode: "Document type", ocrPrint: "Printed text", ocrHand: "Horizontal handwriting", handwritingModel: "Handwriting model", ocrPp: "PP-OCRv6 (default)", handwritingPack: "PP-OCRv6 handwriting pack (ZIP)", downloadHandwritingPack: "Download the PP-OCRv6 handwriting pack", handwritingHelp: "Select the downloaded ZIP. The default 216 dpi (3×) applies deskew and table-line removal. Lower resolutions use the original scan lines. Try 108 dpi for faster recognition or if the scan exceeds 16 million pixels per page or 120 million per document. Check cursive, punctuation and Chinese character variants." },
    ja: { ocrMode: "原稿の種類", ocrPrint: "印刷文字", ocrHand: "横書きの手書き文字", handwritingModel: "手書き認識モデル", ocrPp: "PP-OCRv6（既定）", handwritingPack: "PP-OCRv6 手書きモデルパック（ZIP）", downloadHandwritingPack: "PP-OCRv6 手書きパックをダウンロード", handwritingHelp: "ZIP を展開せずに選択してください。既定の 216 dpi（3 倍）では傾きと罫線を補正し、低い解像度では元の罫線を保持します。時間がかかる場合や、1 ページ 1,600 万画素・文書全体 1 億 2,000 万画素の上限を超える場合は、108 dpi をお試しください。続け字、句読点、漢字の字体を確認してください。" }
  };
  for (let lang of Object.keys(tools)) registerMessages(lang, "advanced", { ...copy[lang], ...repairCopy[lang], ...layoutCopy[lang], ...handwritingCopy[lang], ...glmCopy[lang], tools: Object.fromEntries(ids2.map((id, i) => [id, { title: tools[lang][i][0], description: tools[lang][i][1] }])) });

  // js/office-copy.js
  var copy2 = {
    "zh-TW": { officeMode: "轉換模式", officeLight: "輕量模式 · 基本文字、表格與圖片", officeFull: "完整模式 · LibreOffice 排版引擎", officeHelp: "兩種模式在按確認後才載入。輕量模式適用簡單文件，複雜圖表、圖案或版面可能省略；完整模式首次需載入較大的 Office 引擎，仍可能與 Microsoft Office 的字型與排版不同。完成後請檢查實際 PDF 預覽。", selectOffice: "選取 {format} 文件", officeHint: "一份 {format} 檔案 · 選擇模式後再開始轉換", officeFailed: "Office 轉換失敗，請檢查文件或改用另一種模式。", officeUnavailable: "無法載入所選的本機轉換引擎。請確認離線資源完整。", officeIsolation: "完整模式首次啟用需要重新整理頁面，再重新選擇文件。本機使用請重新啟動隨附的伺服器。", tools: { "docx-pdf": { title: "Word 轉 PDF", description: "DOCX 文件轉 PDF，並列提供輕量及完整排版模式。" }, "xlsx-pdf": { title: "Excel 轉 PDF", description: "XLSX 工作表轉 PDF，依需求選擇輕量或完整模式。" }, "pptx-pdf": { title: "PowerPoint 轉 PDF", description: "PPTX 投影片轉 PDF，選擇模式後才載入轉換引擎。" } } },
    en: { officeMode: "Conversion mode", officeLight: "Light mode · basic text, tables and images", officeFull: "Full mode · LibreOffice layout engine", officeHelp: "Each engine loads only after you confirm. Light mode suits simple files; complex charts, drawings or layout may be omitted. Full mode requires a larger initial download and can still differ from Microsoft Office fonts and layout. Inspect the actual PDF preview.", selectOffice: "Choose a {format} document", officeHint: "One {format} file · select a mode before converting", officeFailed: "Office conversion failed. Check the file or try the other mode.", officeUnavailable: "The selected local engine could not be loaded. Check the offline resources.", officeIsolation: "Full mode needs a page refresh before its first use; select the document again afterwards. For local use, restart the included server.", tools: { "docx-pdf": { title: "Word to PDF", description: "Convert DOCX using light or full layout mode." }, "xlsx-pdf": { title: "Excel to PDF", description: "Convert XLSX sheets using light or full mode." }, "pptx-pdf": { title: "PowerPoint to PDF", description: "Convert PPTX slides; load the selected engine only when needed." } } },
    ja: { officeMode: "変換モード", officeLight: "軽量モード · 基本の文字、表、画像", officeFull: "完全モード · LibreOffice レイアウト", officeHelp: "確定後に選択したエンジンだけを読み込みます。軽量モードでは複雑な図表やレイアウトが省略される場合があります。完全モードは初回の読込が大きく、Microsoft Office のフォントや配置と異なることがあります。実際の PDF を確認してください。", selectOffice: "{format} 文書を選択", officeHint: "{format} 1 件 · モードを選択して変換", officeFailed: "Office 変換に失敗しました。ファイルを確認するか別のモードを試してください。", officeUnavailable: "選択したローカルエンジンを読み込めません。オフライン資源を確認してください。", officeIsolation: "完全モードの初回利用には再読込が必要です。その後に文書を再選択してください。ローカル利用では付属サーバーを再起動してください。", tools: { "docx-pdf": { title: "Word を PDF に", description: "DOCX を軽量または完全レイアウトで変換します。" }, "xlsx-pdf": { title: "Excel を PDF に", description: "XLSX のシートを軽量または完全モードで変換します。" }, "pptx-pdf": { title: "PowerPoint を PDF に", description: "PPTX を変換し、選んだエンジンだけを必要時に読み込みます。" } } }
  }, delivery = {
    "zh-TW": "完整模式首次需連網，直接從 ZetaOffice 原供應商載入約 263 MB 的引擎資源；文件不會上傳。資源快取成功且未被清除時可離線再用，低記憶體裝置建議選輕量模式。供應商 CDN 服務可能調整。",
    en: "Full mode initially downloads about 263 MB of runtime resources directly from the original ZetaOffice provider. Your document is not uploaded. Offline reuse requires successful caching that has not been cleared. Prefer light mode on devices with limited memory. Provider CDN availability can change.",
    ja: "完全モードは初回に接続し、ZetaOffice の提供元から約 263 MB のエンジン資源を取得します。文書は送信しません。キャッシュが成功し削除されていない場合はオフラインで再利用できます。メモリの少ない端末では軽量モードを推奨します。提供元 CDN のサービスは変更される可能性があります。"
  }, portable = {
    "zh-TW": { description: "以離線輕量引擎轉成 PDF。", help: "直接開啟檔案時，使用內附的輕量引擎。複雜圖表或排版可能省略，請檢查 PDF 預覽。完整 LibreOffice 模式可透過 start.cmd 或線上版開啟，首次使用需要網路。" },
    en: { description: "Convert to PDF with the offline light engine.", help: "The file edition uses the included light engine. Check the PDF preview for complex charts and layout. For the full LibreOffice engine, open the hosted site or use start.cmd. Its first run requires internet." },
    ja: { description: "オフラインの軽量エンジンで PDF に変換します。", help: "直接開いた場合は同梱の軽量エンジンを使用します。複雑な図表や配置はプレビューで確認してください。完全な LibreOffice エンジンはオンライン版または start.cmd から使用でき、初回はインターネット接続が必要です。" }
  };
  for (let [lang, messages3] of Object.entries(copy2)) {
    let local = globalThis.location?.protocol === "file:", tools2 = Object.fromEntries(Object.entries(messages3.tools).map(([id, tool]) => [id, local ? { ...tool, description: portable[lang].description } : tool]));
    registerMessages(lang, "office", {
      ...messages3,
      tools: tools2,
      officeProgress: "{message}",
      officeHelp: local ? portable[lang].help : messages3.officeHelp + `

` + delivery[lang]
    });
  }

  // js/office-export-copy.js
  var messages2 = {
    "zh-TW": {
      docxTitle: "PDF 轉 Word",
      docxDescription: "把 PDF 文字整理成可修改的 DOCX 段落。",
      xlsxTitle: "PDF 轉 Excel",
      xlsxDescription: "把對齊的文字與數字轉成 XLSX 儲存格，每頁一張工作表。",
      pptxTitle: "PDF 轉 PowerPoint",
      pptxDescription: "每頁建立一張 PPTX 投影片，可分別移動和修改文字方塊。",
      source: "文字來源",
      textLayer: "使用 PDF 文字層",
      recognize: "無文字的頁面使用 OCR",
      docxHelp: "Word 會依文字位置重組段落。多欄、直排或跨頁表格請核對閱讀順序。掃描文件可選用 OCR 並指定語言。",
      xlsxHelp: "工具依文字間距推算列與欄。請核對空欄、合併欄位及數值；PDF 通常只保存顯示的計算結果。",
      pptxHelp: "文字可在 PowerPoint 中編輯。各頁會配合簡報尺寸，圖表資料、投影片母片及動畫需另行建立。",
      previewTitle: "Office 輸出內容預覽",
      preview: "內容取自即將下載的檔案。字型與分頁可能因 Office 軟體而異。",
      sheetScroll: "左右滑動或捲動表格可查看其餘欄位。內容取自即將下載的 XLSX。",
      docxPage: "文件區段 {page}／{total}",
      xlsxPage: "工作表 {page}／{total} · {name}",
      pptxPage: "投影片 {page}／{total}",
      emptyPage: "這一頁沒有可編輯文字。",
      unavailable: "無法開啟本機 Office 匯出元件，請檢查工具箱檔案。",
      failed: "無法匯出這份文件。",
      previewFailed: "無法讀回產生的 Office 檔案。"
    },
    en: {
      docxTitle: "PDF to Word",
      docxDescription: "Reconstruct PDF text as editable DOCX paragraphs.",
      xlsxTitle: "PDF to Excel",
      xlsxDescription: "Turn aligned text and numbers into XLSX cells, one worksheet per page.",
      pptxTitle: "PDF to PowerPoint",
      pptxDescription: "Create one PPTX slide per page with movable, editable text boxes.",
      source: "Text source",
      textLayer: "Use the PDF text layer",
      recognize: "Run OCR on pages without text",
      docxHelp: "Word paragraphs are inferred from text positions. Check the reading order of columns, vertical writing and tables that span pages. Scans support optional OCR in the selected language.",
      xlsxHelp: "Rows and columns are inferred from text spacing. Check empty columns, merged fields and numbers. PDFs generally contain only displayed formula results.",
      pptxHelp: "Text can be edited in PowerPoint. Each page fits the presentation size. Chart data, slide masters and animations need to be recreated.",
      previewTitle: "Office file preview",
      preview: "This view reads the file you will download. Fonts and pagination can vary between Office applications.",
      sheetScroll: "Scroll the table horizontally to see more columns. The cells come from the XLSX you will download.",
      docxPage: "Section {page} of {total}",
      xlsxPage: "Sheet {page} of {total} · {name}",
      pptxPage: "Slide {page} of {total}",
      emptyPage: "This page contains no editable text.",
      unavailable: "The local Office export module could not be loaded. Check the toolbox files.",
      failed: "This document could not be exported.",
      previewFailed: "The generated Office file could not be opened for preview."
    },
    ja: {
      docxTitle: "PDF を Word に",
      docxDescription: "PDF の文字から編集可能な DOCX の段落を作成します。",
      xlsxTitle: "PDF を Excel に",
      xlsxDescription: "並んだ文字と数値を XLSX のセルに変換し、ページごとにシートを作成します。",
      pptxTitle: "PDF を PowerPoint に",
      pptxDescription: "ページごとにスライドを作成し、テキストボックスを移動・編集できます。",
      source: "テキストの取得方法",
      textLayer: "PDF のテキスト層を使用",
      recognize: "文字のないページに OCR を使用",
      docxHelp: "文字の位置から段落を組み立てます。段組み、縦書き、ページをまたぐ表の読み順をご確認ください。スキャンには言語を指定して OCR を使えます。",
      xlsxHelp: "文字の間隔から行と列を推定します。空列、結合セル、数値をご確認ください。PDF に保存されるのは通常、数式の計算結果です。",
      pptxHelp: "PowerPoint で文字を編集できます。各ページをスライドのサイズに合わせます。グラフの元データ、スライドマスター、アニメーションは再作成が必要です。",
      previewTitle: "Office ファイルのプレビュー",
      preview: "保存するファイルの内容を表示しています。フォントや改ページは Office アプリによって異なります。",
      sheetScroll: "表を左右にスクロールすると残りの列を確認できます。保存する XLSX のセルを表示しています。",
      docxPage: "セクション {page}／{total}",
      xlsxPage: "シート {page}／{total} · {name}",
      pptxPage: "スライド {page}／{total}",
      emptyPage: "このページには編集できる文字がありません。",
      unavailable: "ローカルの Office 出力機能を読み込めません。ツールのファイルを確認してください。",
      failed: "この文書を変換できませんでした。",
      previewFailed: "生成した Office ファイルをプレビューできませんでした。"
    }
  }, warnings = {
    graphicsBackground: ["投影片圖形已合成背景圖片，文字可以逐框編輯。", "Slide graphics are combined into a background image. Text boxes can be edited individually.", "図形を背景画像にまとめました。テキストボックスは個別に編集できます。"],
    graphicsOmitted: ["此格式僅匯出文字內容。", "This format exports text content only.", "この形式では文字のみを出力します。"],
    graphicsTextOnly: ["部分頁面的文字與圖形無法可靠分離，這些投影片只匯出文字。", "Some pages could not be separated into text and graphics. Those slides contain text only.", "文字と図形を分離できないページは、文字のみのスライドにしました。"],
    scanTextOnly: ["掃描頁以可編輯文字呈現，原始掃描影像已省略。", "Scanned pages contain editable text. The original scan image is omitted.", "スキャンページは編集可能な文字で表示します。元のスキャン画像は省略しました。"],
    imagePages: ["部分頁面只有圖片。", "Some pages contain only pictures.", "一部のページには画像だけが含まれます。"],
    layout: ["文字順序與位置由 PDF 推算，請核對轉換結果。", "Text order and positions are inferred from the PDF. Check the result.", "文字の順序と位置は PDF から推定しています。結果をご確認ください。"],
    skippedPages: ["以下頁面沒有可擷取的文字，已略過：{pages}。", "Pages without extractable text were skipped: {pages}.", "文字を取得できずスキップしたページ：{pages}。"],
    ocrReview: ["部分文字來自 OCR，請核對辨識結果與數字。", "Some text comes from OCR. Check the recognized words and numbers.", "一部の文字は OCR の結果です。文字と数値をご確認ください。"],
    rotatedText: ["旋轉或直排文字的排列可能改變。", "The orientation or order of rotated and vertical text can change.", "回転文字や縦書きの向きと順序は変わる場合があります。"],
    docxReflow: ["Word 會依段落、字型和紙張大小重新排版。", "Word lays out each section using its paragraphs, fonts and paper size.", "Word は段落、フォント、用紙サイズに合わせて文書を再配置します。"],
    xlsxGridInferred: ["請核對依文字位置推算的列與欄。儲存格保留顯示值，原始公式無法從 PDF 還原。", "Check the inferred rows and columns. Cells contain displayed values. Original formulas cannot be recovered from the PDF.", "文字位置から推定した行と列をご確認ください。セルには表示値を保存します。PDF から元の数式は復元できません。"],
    pptxPageSizeScaled: ["不同大小的來源頁已等比例置中到相同投影片尺寸。", "Pages with different sizes were scaled to fit one slide size.", "異なるサイズの元ページを同じスライドサイズに合わせて中央に配置しました。"]
  }, errors = {
    CANCELLED: ["已取消匯出。", "Export cancelled.", "出力をキャンセルしました。"],
    FORMAT: ["請選取 Word、Excel 或 PowerPoint 格式。", "Choose Word, Excel or PowerPoint.", "Word、Excel、PowerPoint から選択してください。"],
    IMAGE_DATA: ["無法讀取輸出圖片。", "The output image could not be read.", "出力画像を読み込めません。"],
    IMAGE_FORMAT: ["圖片格式無法嵌入 Office 檔案。", "The picture format could not be embedded in the Office file.", "画像形式を Office ファイルに埋め込めません。"],
    NO_PAGES: ["請選取至少一頁。", "Select at least one page.", "少なくとも 1 ページを選択してください。"],
    PAGE_SIZE: ["來源頁面尺寸超過此格式的範圍。", "The page dimensions exceed what this format supports.", "元ページの寸法がこの形式の対応範囲を超えています。"],
    PAGE_TOO_COMPLEX: ["頁面文字或欄位過多，請先分割文件。", "The page has too many text items or columns. Try splitting the document.", "文字や列が多すぎます。文書を分割してお試しください。"],
    SHEET_LIMIT: ["推算出的工作表超過列、欄或儲存格限制。", "The inferred sheet exceeds the row, column or cell limit.", "推定されたシートが行、列またはセル数の上限を超えました。"],
    ZIP_UNAVAILABLE: ["無法載入本機 ZIP 元件，請檢查工具箱檔案。", "The local ZIP library is unavailable. Check the toolbox files.", "ローカルの ZIP ライブラリを読み込めません。ファイルを確認してください。"],
    INVALID_INPUT: ["請選取一份有效的 PDF。", "Select a valid PDF.", "有効な PDF を選択してください。"],
    PASSWORD: ["請先用「解除 PDF 密碼」開啟受保護的文件。", "Unlock the protected PDF before exporting it.", "先に PDF のパスワードを解除してください。"],
    RANGE: ["頁碼超出範圍或格式有誤，請輸入例如 1-3,5。", "Enter a valid page range such as 1-3,5.", "有効なページ範囲を入力してください（例 1-3,5）。"],
    LIMIT: ["文件或選取範圍超過處理上限。請先分割 PDF，或減少一次匯出的頁數。", "The document or selection exceeds the processing limit. Split the PDF or export fewer pages at a time.", "文書または選択範囲が上限を超えました。PDF を分割するか、一度に出力するページ数を減らしてください。"],
    NO_TEXT: ["所選頁面沒有可匯出的文字。掃描文件請選用 OCR 並確認辨識語言。", "No editable text was found on the selected pages. For scans, enable OCR and check the recognition language.", "選択ページに出力できる文字がありません。スキャン文書の場合は OCR を有効にし、認識言語を確認してください。"],
    OCR_UNAVAILABLE: ["無法載入 OCR，請確認工具箱內有選用的語言模型。", "OCR is unavailable. Check that the chosen language model is available locally.", "OCR を読み込めません。選択言語のモデルを確認してください。"],
    OCR_FAILED: ["OCR 未完成。請確認語言資源已就緒，或縮小頁碼範圍後重試。", "OCR did not complete. Check the language resources or try fewer pages.", "OCR を完了できませんでした。言語資源を確認するか、ページ範囲を狭くしてお試しください。"],
    WRITE_FAILED: ["無法產生 Office 檔案，請縮小頁碼範圍後重試。", "The Office file could not be written. Try a smaller page range.", "Office ファイルを作成できませんでした。ページ範囲を狭くしてお試しください。"]
  };
  for (let [i, lang] of ["zh-TW", "en", "ja"].entries()) {
    let local = (entries) => Object.fromEntries(Object.entries(entries).map(([key, values]) => [key, values[i]]));
    registerMessages(lang, "reverse", { ...messages2[lang], warnings: local(warnings), errors: local(errors) });
  }

  // js/progress-meter.js
  function createMeter(host, labelId, barId) {
    let component, track2, determinate;
    function clear() {
      component && (destroyWithin(host), host.replaceChildren(), component = track2 = void 0);
    }
    function show(percent, valueText = "") {
      let known = Number.isFinite(percent);
      (!component || determinate !== known) && (clear(), component = mountComponent("Progress", host, { max: 100, value: 0, indeterminate: !known, showText: !1 }), track2 = component.element.querySelector('[role="progressbar"]'), track2.setAttribute("aria-labelledby", labelId), barId && (track2.id = barId), determinate = known), known && component.setValue(percent), valueText ? track2.setAttribute("aria-valuetext", valueText) : track2.removeAttribute("aria-valuetext");
    }
    return { show, clear };
  }

  // js/offline.js
  if ("serviceWorker" in navigator && location.protocol !== "file:") {
    let render = function() {
      environment.removeAttribute("data-i18n"), environment.textContent = t(counts ? "work.offlineCount" : phase, counts);
      let preparing = phase === "advanced.offlinePreparing";
      host.classList.toggle("hidden", !preparing), counts ? (host.dataset.loaded = counts.loaded, host.dataset.total = counts.total) : (delete host.dataset.loaded, delete host.dataset.total), preparing ? meter.show(counts ? Math.floor(100 * counts.loaded / counts.total) : void 0, environment.textContent) : meter.clear();
    }, state3 = function(key) {
      phase = key, counts = void 0, render();
    }, watch = function(worker) {
      if (!worker || worker === observed) return;
      observed = worker;
      function changed() {
        worker === observed && (worker.state === "activated" ? state3("advanced.offlineReady") : worker.state === "redundant" && state3("advanced.offlineFailed"));
      }
      state3("advanced.offlinePreparing"), worker.addEventListener("statechange", changed), changed(), (worker.state === "installing" || worker.state === "installed") && worker.postMessage({ type: "pdf4agent-cache-progress-request" });
    }, base2 = new URL("../", new URL("js/offline.js", document.baseURI).href), manifestPromise = fetch(new URL("offline-manifest.json", base2), { cache: "no-store" }).then((response) => {
      if (!response.ok) throw Error("Offline manifest unavailable");
      return response.json();
    }), pending2 = /* @__PURE__ */ new Map();
    window.primeEarlyPdfAssets = (group2) => {
      if (!navigator.serviceWorker.controller)
        return pending2.has(group2) || pending2.set(group2, manifestPromise.then(async (info) => {
          let groupFiles = info.files.filter((file) => group2 === "light" ? file === "js/office-lite.js" : group2 === "full" ? file === "js/office-full.js" || file.startsWith("vendor/office-full/") : file.startsWith("vendor/tesseract/") && (!file.includes("/lang/") || file.endsWith("/" + group2 + ".traineddata.gz"))), cache = await caches.open("pdf4agent-static-" + encodeURIComponent(base2.href) + "-" + info.version);
          await Promise.all(groupFiles.map(async (file) => {
            let url = new URL(file, base2);
            await cache.match(url) || await cache.add(new Request(url, { integrity: info.integrity[file] }));
          }));
        }).catch(() => {
          pending2.delete(group2);
        })), pending2.get(group2);
    };
    let environment = document.getElementById("environment"), host = document.getElementById("offlineCacheProgress"), meter = createMeter(host, "environment"), observed, phase = "advanced.offlinePreparing", counts;
    navigator.serviceWorker.addEventListener("message", (event) => {
      let data = event.data;
      !observed || event.source !== observed || phase !== "advanced.offlinePreparing" || data?.type !== "pdf4agent-cache-progress" || !Number.isInteger(data.loaded) || !Number.isInteger(data.total) || data.total <= 0 || data.loaded < 0 || data.loaded > data.total || counts && data.loaded < counts.loaded || (counts = { loaded: data.loaded, total: data.total }, render());
    }), window.addEventListener("app-language-changed", render), render(), manifestPromise.then((manifest) => {
      let workerURL = new URL("../sw.js", new URL("js/offline.js", document.baseURI).href);
      return workerURL.searchParams.set("v", manifest.version), navigator.serviceWorker.register(workerURL, { updateViaCache: "none" });
    }).then((registration) => {
      registration.addEventListener("updatefound", () => watch(registration.installing)), watch(registration.installing || registration.waiting || registration.active);
    }).catch(() => state3("advanced.offlineFailed"));
  }

  // js/fontkit-loader.js
  var pending;
  globalThis.Pdf4AgentLoadFontkit = function() {
    return globalThis.fontkit ? Promise.resolve(globalThis.fontkit) : (pending || (pending = new Promise((resolve, reject) => {
      let script = document.createElement("script");
      script.src = new URL("../vendor/fontkit.umd.min.js", new URL("js/fontkit-loader.js", document.baseURI).href).href, script.onerror = script.onload = () => {
        script.remove(), globalThis.fontkit ? resolve(globalThis.fontkit) : reject(new Error("Could not load the bundled font engine."));
      }, document.head.append(script);
    }).catch((error) => {
      throw pending = null, error;
    })), pending);
  };

  // js/preview-slot.js
  function createPreviewSlot() {
    let current, render;
    function reset() {
      render?.abort(), current && (current.loading.abort(), current.ready.then((doc) => doc.close()).catch(() => {
      }), current = null);
    }
    function start(bytes2) {
      if (current?.bytes !== bytes2 && reset(), !current) {
        let loading = new AbortController(), ready = PDFTools.openPreview(bytes2, loading.signal);
        current = { bytes: bytes2, loading, ready }, ready.catch(() => {
          current?.ready === ready && (current = null);
        });
      }
      return render?.abort(), render = new AbortController(), { ready: current.ready, signal: render.signal };
    }
    return { start, reset };
  }
  function formatPages(indices) {
    let ranges = [];
    for (let i = 0; i < indices.length; i++) {
      let first2 = indices[i] + 1;
      for (; indices[i + 1] === indices[i] + 1; ) i++;
      let last = indices[i] + 1;
      ranges.push(first2 === last ? String(first2) : first2 + "-" + last);
    }
    return ranges.join(",");
  }

  // js/app.js
  initializeUI();
  var $ = (id) => document.getElementById(id);
  mountProgress($("progressArea"));
  var w = (key, params) => t(key.includes(".") ? key : "work." + key, params), resourceMeter = createMeter($("resourceProgressTrack"), "resourceProgressLabel", "resourceProgressBar"), runningResource;
  function showResource(item) {
    let panel = $("resourceProgress");
    if (!item?.resource) {
      if (!runningResource) return;
      runningResource = null, panel.classList.add("hidden"), delete panel.dataset.phase, delete panel.dataset.unit, resourceMeter.clear(), $("resourceProgressValue").textContent = $("resourceProgressLabel").textContent = "";
      return;
    }
    runningResource = item;
    let { resource } = item, { phase, loaded, total, unit } = resource, locale = getLanguage(), message = item.formatMessage?.(locale) || globalThis.PDFOCR?.resourceMessage?.(locale, resource) || item.message, labelNode = $("resourceProgressLabel");
    labelNode.textContent !== message && (labelNode.textContent = message);
    let hasCount = Number.isFinite(loaded) && loaded >= 0, measured = hasCount && Number.isFinite(total) && total > 0, percent = measured ? Math.min(100, Math.floor(100 * loaded / total)) : void 0, detail = "";
    if (unit === "bytes" && hasCount) {
      let size = measured ? total : loaded, bytesPerUnit = size >= 1048576 ? 1048576 : size >= 1024 ? 1024 : 1, format = (value) => (value / bytesPerUnit).toLocaleString(locale, { maximumFractionDigits: 1 });
      detail = (measured ? format(loaded) + " / " + format(total) : format(loaded)) + (bytesPerUnit === 1048576 ? " MiB" : bytesPerUnit === 1024 ? " KiB" : " B");
    } else unit === "items" && measured && (detail = w("resourceCount", { loaded, total }));
    measured && (detail += (detail ? " · " : "") + percent + "%"), $("resourceProgressValue").textContent !== detail && ($("resourceProgressValue").textContent = detail), panel.dataset.phase = phase, unit ? panel.dataset.unit = unit : delete panel.dataset.unit, panel.classList.remove("hidden"), resourceMeter.show(percent, detail);
  }
  var packaging = !1, packageMessage;
  function packageStatus(key, params) {
    packageMessage = [key, params], $("packageStatus").textContent = w(key, params);
  }
  window.addEventListener("app-language-changed", () => {
    packageMessage && packageStatus(...packageMessage), setDisabled($("packageBtn"), packaging);
  });
  $("packageBtn").onclick = async () => {
    if (!packaging) {
      packaging = !0, setDisabled($("packageBtn"), !0), packageStatus(location.protocol === "file:" ? "packageFolder" : "packageStart");
      try {
        let { downloadOfflineBundle: downloadOfflineBundle2 } = await Promise.resolve().then(() => (init_self_package(), self_package_exports));
        await downloadOfflineBundle2((percent) => packageStatus("packageProgress", { percent })), packageStatus("packageDone");
      } catch (error) {
        error.name === "AbortError" ? packageStatus("packageCancelled") : (console.error("Unable to build the offline ZIP", error), packageStatus(location.protocol === "file:" ? "packageFolderError" : "packageError"));
      } finally {
        packaging = !1, setDisabled($("packageBtn"), !1);
      }
    }
  };
  var securityTools = /* @__PURE__ */ new Set(["encrypt", "decrypt"]), sourcePreview = createPreviewSlot(), resultPreview = createPreviewSlot(), state2 = {
    tool: null,
    category: "all",
    query: "",
    files: [],
    order: [],
    selection: null,
    results: [],
    candidate: [],
    options: {},
    busy: !1,
    loading: !1,
    preparing: !1,
    revision: 0,
    previewRevision: -1,
    previewToken: 0,
    sourceToken: 0,
    previewLimit: 24,
    outputIndex: 0,
    pageIndex: 0,
    rendered: null,
    candidateController: null,
    operationController: null,
    formFields: [],
    status: { key: "startHint", params: {}, error: !1 },
    previewStatus: { key: "previewEmpty", params: {} }
  }, candidateTimer, draggedId, searchControl, bytesLabel = (n2) => n2 < 1048576 ? (n2 / 1024).toFixed(1) + " KB" : (n2 / 1048576).toFixed(1) + " MB", node = (tag2, className, text2) => {
    let el = document.createElement(tag2);
    return className && (el.className = className), text2 != null && (el.textContent = text2), el;
  }, isSecurity = () => securityTools.has(state2.tool), currentTool = () => toolDefinitions.find((tool) => tool.id === state2.tool), ocrModeFor = ({ ocrMode, handwritingModel }) => ocrMode === "handwriting" && handwritingModel === "glm" ? "glm" : ocrMode, explicitOcrScale = !1, isExplicit = () => !!currentTool()?.explicit, explicitHint = () => state2.tool === "ocr" ? "ocrStartHint" : "advanced.explicitHint", isImages = () => currentTool()?.input === "images", officeFormat = () => ["docx", "xlsx", "pptx"].includes(currentTool()?.input) ? currentTool().input : null, editableFields = () => state2.formFields.filter((field2) => !field2.readOnly && ["text", "checkbox", "dropdown", "option-list", "radio"].includes(field2.type) && (!Array.isArray(field2.value) || field2.value.length <= 1));
  function sameOptions(left, right) {
    let keys = Object.keys(left);
    return keys.length === Object.keys(right).length && keys.every((key) => left[key] === right[key]);
  }
  function label(el, key, params) {
    let values = params?.messageKey ? { ...params, message: t(params.messageKey, params.messageParams) } : params;
    el.textContent = w(key, values);
  }
  function status(key, params = {}, error = !1) {
    state2.status = { key, params, error }, label($("status"), key, params), $("status").classList.toggle("error", error);
  }
  function previewStatus(key, params = {}) {
    state2.previewStatus = { key, params }, label($("previewStatus"), key, params);
  }
  function action(host, key, onClick, options = {}) {
    let control = mountComponent("BasicButton", host, {
      type: "custom",
      variant: "plain",
      showIcon: !1,
      customLabel: options.symbol || actionSymbols[key] || w(key, options.params),
      disabled: !!options.disabled,
      onClick
    });
    control.element.classList.add(...(options.className || "secondary").split(/\s+/).filter(Boolean)), (options.symbol || actionSymbols[key]) && control.element.setAttribute("aria-label", w(key, options.params));
    for (let [name, value] of Object.entries(options.attributes || {})) control.element.setAttribute(name, value);
    return control;
  }
  function refresh() {
    setDisabled($("runBtn"), state2.busy || state2.loading || !state2.files.length || !isExplicit() && state2.previewRevision !== state2.revision), setDisabled($("clearBtn"), state2.busy || state2.loading || !state2.files.length), $("cancelBtn").classList.toggle("hidden", !state2.busy && !state2.preparing), $("progressArea").classList.toggle("hidden", !!runningResource || !state2.busy && !state2.preparing), $("fileInput").disabled = state2.busy || state2.loading, setFormDisabled($("toolOptions"), state2.busy), setDisabled($("reverseBtn"), state2.busy || state2.loading);
    let ocr = state2.tool === "ocr";
    setDisabled($("showPreviewBtn"), !state2.files.length || ocr && (state2.busy || state2.loading)), $("ocrStartBtn").classList.toggle("hidden", !ocr || !state2.files.length || state2.busy || state2.previewRevision === state2.revision), $("resultPreview").classList.toggle("hidden", ocr && state2.busy && state2.previewRevision !== state2.revision);
  }
  function clearResults() {
    state2.results = [], destroyWithin($("resultList")), $("resultList").replaceChildren(), $("resultPanel").classList.add("hidden");
  }
  function invalidatePreview() {
    resultPreview.reset(), showResource(null), setProgress(0), clearTimeout(candidateTimer), state2.candidateController?.abort(), state2.candidateController = null, state2.revision++, state2.previewRevision = -1, state2.candidate = [], state2.rendered = null, state2.previewToken++, state2.preparing = !1, state2.outputIndex = 0, state2.pageIndex = 0, $("resultPreviewImg").removeAttribute("src"), $("resultPreviewImg").classList.add("hidden"), $("resultPreviewText").textContent = "", $("resultPreviewText").classList.add("hidden"), $("resultPreviewOffice").replaceChildren(), $("resultPreviewOffice").classList.add("hidden"), $("resultPreviewOffice").removeAttribute("tabindex"), $("resultWarnings").textContent = "";
    let emptyKey = state2.tool === "ocr" ? "ocrStartHint" : isSecurity() ? "securityPreview" : "previewEmpty";
    $("previewEmpty").classList.remove("hidden"), $("previewEmpty").dataset.i18n = "work." + emptyKey, label($("previewEmpty"), emptyKey), $("previewPageLabel").textContent = "", destroyWithin($("previewOutputControl")), $("previewOutputControl").replaceChildren(), setDisabled($("previewPrevBtn"), !0), setDisabled($("previewNextBtn"), !0), clearResults(), refresh();
  }
  function resetFiles() {
    sourcePreview.reset(), invalidatePreview(), state2.sourceToken++, state2.files.forEach((file) => file.url && URL.revokeObjectURL(file.url)), state2.files = [], state2.order = [], state2.selection = null, state2.previewLimit = 24, state2.formFields = [], $("fileInput").value = "", destroyWithin($("fileList")), $("fileList").replaceChildren(), destroyWithin($("pageGrid")), $("pageGrid").replaceChildren(), destroyWithin($("selectionActions")), $("selectionActions").replaceChildren(), $("sourcePanel").classList.add("hidden"), $("previewPanel").classList.add("hidden"), label($("fileSummary"), "noFiles"), refresh();
  }
  function renderTools() {
    destroyWithin($("toolGrid")), $("toolGrid").replaceChildren();
    let query = state2.query.trim().toLocaleLowerCase(), filtered = toolDefinitions.filter((tool) => (state2.category === "all" || tool.category === state2.category) && [t(tool.titleKey), t(tool.descriptionKey), tool.id, tool.id === "images" ? "PNG JPG JPEG" : ""].join(" ").toLocaleLowerCase().includes(query));
    filtered.forEach((tool) => featureCard($("toolGrid"), tool, openTool)), $("emptySearch").classList.toggle("hidden", filtered.length > 0);
  }
  function updateHeadings() {
    if (state2.tool) {
      let tool = currentTool();
      $("workTitle").textContent = t(tool.titleKey), $("workDescription").textContent = t(tool.descriptionKey), $("breadcrumb").textContent = w("desk") + " / " + t(tool.titleKey);
    } else
      label($("toolsTitle"), state2.category === "all" ? "findTool" : state2.category), $("breadcrumb").textContent = w("desk") + " / " + w(state2.category);
    label($("uploadTitle"), officeFormat() ? "office.selectOffice" : currentTool()?.input === "html" ? "advanced.selectHtml" : isImages() ? "selectImages" : "selectPdf", { format: officeFormat()?.toUpperCase() }), label($("fileHint"), officeFormat() ? "office.officeHint" : currentTool()?.input === "html" ? "advanced.htmlHint" : isImages() ? "imageHint" : "pdfHint", { format: officeFormat()?.toUpperCase() }), label($("previewHelp"), state2.tool === "reorder" ? "reorderHelp" : ["extract", "delete"].includes(state2.tool) ? "selectHelp" : "sourceHelp");
    let previewHeading = state2.tool === "ocr" ? "ocrPreviewTitle" : currentTool()?.engine === "officeExport" ? "reverse.previewTitle" : "previewTitle";
    label($("previewTitle"), previewHeading);
  }
  function showHome(category = "all") {
    if (state2.busy || state2.loading) {
      notify(w("busy"));
      return;
    }
    resetFiles(), state2.tool = null, state2.category = category, $("homeView").classList.remove("hidden"), $("workspace").classList.add("hidden"), $("homeBtn").classList.toggle("active", category === "all"), document.querySelectorAll("[data-category]").forEach((button) => button.classList.toggle("active", button.dataset.category === category)), updateHeadings(), renderTools(), window.scrollTo(0, 0);
  }
  function renderSettings(values = {}) {
    let extraFields = state2.tool === "forms" ? editableFields().map((field2, index) => ({
      name: "form-" + index,
      component: field2.type === "text" ? "TextInput" : "Dropdown",
      label: field2.name,
      value: field2.type === "checkbox" ? String(field2.value) : field2.value || "",
      ...field2.type === "text" ? { maxLength: 1e4 } : { items: field2.type === "checkbox" ? [{ value: "true", labelKey: "advanced.formTrue" }, { value: "false", labelKey: "advanced.formFalse" }] : (field2.options || []).map((value) => ({ value, label: value })) }
    })) : [];
    state2.tool === "forms" && state2.formFields.length > editableFields().length && extraFields.push({ component: "Text", text: t("advanced.formUnsupported", { names: state2.formFields.filter((field2) => !editableFields().includes(field2)).map((field2) => field2.name).join(", ") }) }), renderToolOptions($("toolOptions"), state2.tool, { values, extraFields, onChange: (_values, event) => {
      let next = readToolOptions($("toolOptions"));
      state2.tool === "ocr" && (event?.target?.name === "scale" && (explicitOcrScale = !0), !explicitOcrScale && ocrModeFor(next) !== ocrModeFor(state2.options) && (next.scale = String(defaultOcrScales[ocrModeFor(next)]), setControlValue("scale", next.scale, $("toolOptions")))), !sameOptions(next, state2.options) && (state2.options = next, event?.target?.name === "range" && (state2.selection = null, renderSourcePages()), scheduleCandidate());
    } }), state2.options = readToolOptions($("toolOptions"));
  }
  function openTool(id) {
    if (state2.busy || state2.loading) {
      notify(w("busy"));
      return;
    }
    resetFiles(), state2.tool = id, state2.options = {}, explicitOcrScale = !1, $("homeView").classList.add("hidden"), $("workspace").classList.remove("hidden"), renderSettings(), updateHeadings(), $("fileInput").accept = officeFormat() ? "." + officeFormat() : currentTool().input === "html" ? ".html,.htm,text/html" : isImages() ? ".png,.jpg,.jpeg,image/png,image/jpeg" : ".pdf,application/pdf", $("fileInput").multiple = !!currentTool().multiple, id === "scan" ? $("fileInput").setAttribute("capture", "environment") : $("fileInput").removeAttribute("capture"), $("reverseBtn").classList.toggle("hidden", id !== "reorder"), status(isExplicit() ? explicitHint() : "startHint"), window.scrollTo(0, 0);
  }
  async function addFiles(incoming) {
    if (state2.busy || state2.loading || !state2.tool) return;
    let images = isImages(), html = currentTool().input === "html", format = officeFormat(), multiple = currentTool().multiple, valid = Array.from(incoming).filter((file) => format ? file.name.toLowerCase().endsWith("." + format) : html ? /\.html?$/i.test(file.name) || file.type === "text/html" : images ? /\.(png|jpe?g)$/i.test(file.name) || /^image\/(png|jpeg)$/.test(file.type) : /\.pdf$/i.test(file.name) || file.type === "application/pdf");
    if (!valid.length) {
      notify(w(format ? "office.selectOffice" : html ? "advanced.selectHtml" : images ? "selectImages" : "selectPdf", { format: format?.toUpperCase() }));
      return;
    }
    if (!multiple && valid.length > 1) {
      notify(w("onePdf"));
      return;
    }
    state2.loading = !0, refresh();
    let changed = !1;
    try {
      let staged = [];
      for (let file of valid) {
        let existing = (multiple ? state2.files : []).concat(staged);
        if (state2.tool !== "compare" && existing.some((item) => item.name === file.name && item.bytes.length === file.size && item.modified === file.lastModified)) continue;
        if (!file.size) throw new Error(w("emptyFile", { name: file.name }));
        if (file.size > 100 * 1048576 || existing.reduce((sum, item) => sum + item.bytes.length, 0) + file.size > 200 * 1048576) throw new Error(w("sizeLimit"));
        status("reading", { name: file.name });
        let bytes2 = new Uint8Array(await file.arrayBuffer()), info;
        if (["decrypt", "repair"].includes(state2.tool)) {
          if (!new TextDecoder("latin1").decode(bytes2.subarray(0, 1024)).includes("%PDF-")) throw new Error(w("invalidPdf"));
        } else !images && !html && !format && (info = await PDFTools.inspectPDF(bytes2));
        let type = format ? "application/vnd.openxmlformats-officedocument." + { docx: "wordprocessingml.document", xlsx: "spreadsheetml.sheet", pptx: "presentationml.presentation" }[format] : html ? "text/html" : images ? /\.png$/i.test(file.name) || file.type === "image/png" ? "image/png" : "image/jpeg" : "application/pdf";
        staged.push({ id: crypto.randomUUID(), name: file.name, bytes: bytes2, type, modified: file.lastModified, pageCount: info?.pageCount, range: "", url: null });
      }
      if (!staged.length) return;
      let fields2 = state2.tool === "forms" ? await PDFAdvanced.inspectForms(staged[0].bytes) : [];
      multiple || resetFiles(), staged.forEach((file) => {
        images && (file.url = URL.createObjectURL(new Blob([file.bytes], { type: file.type }))), state2.files.push(file);
      }), state2.tool === "forms" && (state2.formFields = fields2, renderSettings(), editableFields().length || notify(t("advanced.noForms"))), state2.selection = null, state2.order = state2.files[0]?.pageCount ? Array.from({ length: state2.files[0].pageCount }, (_, index) => index) : [], changed = !0, renderFiles(), renderSourcePages(), status(isExplicit() ? explicitHint() : "ready");
    } catch (error) {
      changed = !1, status("previewError", { message: localizedError(error) }, !0);
    } finally {
      state2.loading = !1, $("fileInput").value = "", refresh(), changed && scheduleCandidate();
    }
  }
  function renderFiles() {
    let root = $("fileList");
    destroyWithin(root), root.replaceChildren(), state2.files.forEach((file, index) => {
      let row = node("div", "file-row");
      row.dataset.id = file.id, row.draggable = state2.files.length > 1, row.append(node("span", "file-symbol", officeFormat()?.toUpperCase() || (isImages() ? "IMG" : currentTool().input === "html" ? "HTML" : "PDF")));
      let meta = node("div", "file-meta"), name = node("div", "file-name", file.name);
      if (name.dataset.userContent = "", meta.append(name), meta.append(node("div", "file-detail", bytesLabel(file.bytes.length) + (file.pageCount ? " · " + w("pagesCount", { count: file.pageCount }) : ""))), state2.tool === "merge") {
        let holder = node("div", "file-range-control"), control = mountComponent("TextInput", holder, {
          value: file.range,
          placeholder: w("rangePlaceholder"),
          enableSecurity: !1,
          onChange: (value) => {
            file.range !== value && (file.range = value, scheduleCandidate());
          }
        });
        control.input.setAttribute("aria-label", w("mergeRange", { name: file.name })), control.input.dataset.range = file.id, meta.append(holder);
      }
      row.append(meta);
      let buttons = node("div", "row-buttons");
      state2.files.length > 1 && (action(buttons, "up", () => moveFile(index, -1), { disabled: index === 0 || state2.busy, className: "icon-button", params: { name: file.name }, attributes: { "data-move": "-1", "data-index": index, "aria-label": w("up", { name: file.name }) } }), action(buttons, "down", () => moveFile(index, 1), { disabled: index === state2.files.length - 1 || state2.busy, className: "icon-button", params: { name: file.name }, attributes: { "data-move": "1", "data-index": index, "aria-label": w("down", { name: file.name }) } })), action(
        buttons,
        "remove",
        () => {
          if (state2.busy) return;
          let removed = state2.files.splice(index, 1)[0];
          removed.url && URL.revokeObjectURL(removed.url), state2.selection = null, state2.order = state2.files[0]?.pageCount ? Array.from({ length: state2.files[0].pageCount }, (_, i) => i) : [], renderFiles(), renderSourcePages(), scheduleCandidate();
        },
        { disabled: state2.busy, className: "icon-button remove", params: { name: file.name }, attributes: { "data-remove": index, "aria-label": w("remove", { name: file.name }) } }
      ), row.append(buttons), root.append(row);
    }), label($("fileSummary"), state2.files.length ? "fileSummary" : "noFiles", { count: state2.files.length, size: bytesLabel(state2.files.reduce((sum, file) => sum + file.bytes.length, 0)) }), refresh();
  }
  function moveFile(from, offset) {
    if (state2.busy || state2.loading) return;
    let to = from + offset;
    if (to < 0 || to >= state2.files.length) return;
    let [file] = state2.files.splice(from, 1);
    state2.files.splice(to, 0, file), renderFiles(), renderSourcePages(), scheduleCandidate();
  }
  function selectedSourcePages() {
    if (state2.selection !== null) return state2.selection.slice();
    let value = String(state2.options.range || "");
    return !value.trim() && state2.tool === "delete" ? [] : PDFTools.parseRange(value, state2.files[0].pageCount);
  }
  function updateSelection(indices) {
    state2.selection = indices, setControlValue("range", formatPages(indices), $("toolOptions")), state2.options = readToolOptions($("toolOptions")), label($("selectionCount"), "selectedCount", { count: indices.length, total: state2.files[0].pageCount }), scheduleCandidate();
  }
  function selectionActions(selected, count) {
    let bar = $("selectionActions");
    destroyWithin(bar), bar.replaceChildren();
    let visible = ["extract", "delete"].includes(state2.tool);
    if (bar.classList.toggle("hidden", !visible), !visible) return;
    for (let key of ["allPages", "oddPages", "evenPages", "invertPages", "noPages"])
      action(bar, key, () => {
        if (state2.busy || state2.loading) return;
        let indices = [];
        for (let i = 0; i < count; i++)
          (key === "allPages" || key === "oddPages" && i % 2 === 0 || key === "evenPages" && i % 2 === 1 || key === "invertPages" && !selected.has(i)) && indices.push(i);
        updateSelection(indices), renderSourcePages();
      }, { attributes: { "data-select-pages": key } });
    let summary = node("span", "help");
    summary.id = "selectionCount", summary.setAttribute("aria-live", "polite"), label(summary, "selectedCount", { count: selected.size, total: count }), bar.append(summary);
  }
  async function renderSourcePages() {
    let token = ++state2.sourceToken, root = $("pageGrid"), file = state2.files[0], visible = !!file && !officeFormat() && !["merge", "encrypt", "decrypt", "repair", "html", "compare"].includes(state2.tool), previous = /* @__PURE__ */ new Map();
    if (visible && !isImages() && root.dataset.file === file.id)
      for (let card of root.children) {
        let img = card.querySelector("img[src]");
        img && previous.set(Number(card.dataset.page), img);
      }
    if (destroyWithin(root), root.replaceChildren(), $("sourcePanel").classList.toggle("hidden", !visible), !visible) {
      sourcePreview.reset();
      return;
    }
    root.dataset.file = file.id;
    let images = isImages(), selected = /* @__PURE__ */ new Set();
    if (["extract", "delete"].includes(state2.tool))
      try {
        for (let page of selectedSourcePages()) selected.add(page);
      } catch {
      }
    selectionActions(selected, file.pageCount);
    let list = images ? state2.files.map((_, i) => i) : state2.tool === "reorder" ? state2.order : Array.from({ length: file.pageCount }, (_, i) => i);
    $("morePagesBtn").classList.toggle("hidden", list.length <= state2.previewLimit);
    for (let [position2, page] of list.slice(0, state2.previewLimit).entries()) {
      let card = node("div", "page-card");
      card.dataset.page = page;
      let image2 = previous.get(page) || new Image();
      image2.alt = w("sourcePage", { page: page + 1 }), image2.loading = "lazy", card.append(image2), images && (image2.src = state2.files[page].url);
      let pageLabel = node("div", "page-label");
      if (pageLabel.append(node("span", "", w("sourcePage", { page: page + 1 }))), ["extract", "delete"].includes(state2.tool)) {
        let host = node("span", "page-select"), input = mountComponent("Checkbox", host, { checked: selected.has(page), onChange: (checked) => {
          checked ? selected.add(page) : selected.delete(page), updateSelection(Array.from(selected).sort((a, b) => a - b));
        } }).element.querySelector("input");
        input.dataset.page = page, input.setAttribute("aria-label", w("selectPage", { page: page + 1 })), pageLabel.append(host);
      }
      if (card.append(pageLabel), state2.tool === "reorder") {
        let actions = node("div", "page-actions");
        for (let direction of [-1, 1]) action(actions, direction < 0 ? "moveEarlier" : "moveLater", () => {
          if (state2.busy) return;
          let target = position2 + direction;
          [state2.order[position2], state2.order[target]] = [state2.order[target], state2.order[position2]], renderSourcePages(), scheduleCandidate();
        }, { disabled: state2.busy || position2 + direction < 0 || position2 + direction >= list.length, className: "icon-button", params: { page: page + 1 }, attributes: { "data-page-move": direction, "data-position": position2 } });
        card.append(actions);
      }
      root.append(card);
    }
    if (images) return;
    let { ready, signal } = sourcePreview.start(file.bytes), preview;
    try {
      preview = await ready;
    } catch {
      if (token === state2.sourceToken) for (let img of root.querySelectorAll("img:not([src])")) img.alt = w("previewUnsupported");
      return;
    }
    for (let card of root.children) {
      if (signal.aborted || token !== state2.sourceToken) return;
      if (!previous.has(Number(card.dataset.page)))
        try {
          let result = await preview.render(Number(card.dataset.page), 0.24, signal);
          if (token !== state2.sourceToken) return;
          card.querySelector("img").src = result.url;
        } catch {
          token === state2.sourceToken && (card.querySelector("img").alt = w("previewUnsupported"));
        }
    }
  }
  async function collectOptions() {
    let values = readToolOptions($("toolOptions"));
    if (state2.options = values, !validateToolOptions($("toolOptions"))) throw new Error(w("genericError"));
    let options = { ...values, locale: getLanguage() };
    if (state2.tool === "ocr" && (options.ocrMode = ocrModeFor(values), delete options.handwritingModel, options.ocrMode !== "glm" && delete options.glmPack, options.ocrMode !== "handwriting" && delete options.handwritingPack), ["extract", "delete"].includes(state2.tool)) {
      let selected = selectedSourcePages();
      if (!selected.length) throw Object.assign(new Error(w("selectPageError")), { messageKey: "work.selectPageError" });
      options.indices = selected;
    }
    if (state2.tool === "reorder" && (options.indices = state2.order.slice()), state2.tool === "encrypt" && options.password !== options.confirmPassword) throw new Error(w("passwordMismatch"));
    if (state2.tool === "watermark" && options.watermarkType === "image") {
      let image2 = values.watermarkImage || values.imageFile;
      if (!(image2 instanceof File)) throw new Error(w("selectImages"));
      if (image2.size > 20 * 1048576) throw new Error(w("watermarkSizeError"));
      options.imageBytes = new Uint8Array(await image2.arrayBuffer()), options.imageType = image2.type || (/\.png$/i.test(image2.name) ? "image/png" : "image/jpeg");
    }
    if (state2.tool === "edit" && options.kind === "image" || state2.tool === "sign") {
      let image2 = state2.tool === "sign" ? values.signatureImage : values.editImage;
      if (!(image2 instanceof File)) throw new Error(w("selectImages"));
      if (image2.size > 20 * 1048576) throw new Error(w("watermarkSizeError"));
      let key = state2.tool === "sign" ? "signature" : "image";
      options[key + "Bytes"] = new Uint8Array(await image2.arrayBuffer()), options[key + "Type"] = image2.type || (/\.png$/i.test(image2.name) ? "image/png" : "image/jpeg");
    }
    return state2.tool === "forms" && (options.formValues = Object.fromEntries(editableFields().map((field2, index) => [field2.name, field2.type === "checkbox" ? values["form-" + index] === "true" : values["form-" + index]])), options.flatten = values.flatten === "true"), options;
  }
  function scheduleCandidate() {
    if (invalidatePreview(), $("previewPanel").classList.toggle("hidden", !state2.files.length), !state2.files.length) {
      $("sourcePanel").classList.add("hidden");
      return;
    }
    if (isExplicit()) {
      state2.tool === "ocr" ? (status("ocrStartHint"), previewStatus("ocrPreviewHint")) : previewStatus(explicitHint()), refresh();
      return;
    }
    previewStatus("previewDirty"), state2.preparing = !0, refresh();
    let revision = state2.revision;
    candidateTimer = setTimeout(() => buildCandidate(revision), 300);
  }
  async function buildCandidate(revision, explicit = !1) {
    if (revision !== state2.revision || !state2.files.length) return !1;
    let controller = new AbortController();
    state2.candidateController = controller, state2.preparing = !0, refresh(), previewStatus("previewBuilding");
    try {
      let options = await collectOptions();
      if (revision !== state2.revision || controller.signal.aborted) return !1;
      let engineName = currentTool().engine, engine;
      if (engineName === "officeExport") {
        showResource({ resource: { phase: "office-export-library" }, formatMessage: () => w("exportLoading") });
        try {
          engine = await Promise.resolve().then(() => (init_pdf_office_export(), pdf_office_export_exports));
        } catch {
          throw new Error(w("reverse.unavailable"));
        }
        if (revision !== state2.revision || controller.signal.aborted) return !1;
      } else
        engine = { security: PDFSecurity, core: PDFTools, advanced: window.PDFAdvanced, html: window.PDFHTML, ocr: window.PDFOCR, office: window.PDFOffice }[engineName];
      let results = await engine.process({
        tool: state2.tool === "scan" ? "images" : state2.tool,
        files: state2.files,
        options,
        signal: controller.signal,
        onProgress: (item) => {
          revision !== state2.revision || controller.signal.aborted || (showResource(item.resource ? item : null), $("progressArea").classList.toggle("hidden", !!item.resource), setProgress(item.total ? 100 * item.current / item.total : 0), !item.resource && (engineName === "ocr" && item.message ? previewStatus("ocrProgress", { message: item.message }) : ["office", "officeExport"].includes(engineName) && item.message && previewStatus("office.officeProgress", { message: item.message })));
        }
      });
      if (controller.signal.aborted || revision !== state2.revision) return !1;
      if (!options.outputName) {
        let stem = state2.files[0].name.replace(/\.[^.]+$/, "");
        results.forEach((result, index) => {
          let extension = result.name.split(".").pop();
          result.name = stem + "_" + state2.tool + (results.length > 1 ? "_" + String(index + 1).padStart(3, "0") : "") + "." + extension;
        });
      }
      state2.candidate = results, state2.previewRevision = revision, state2.outputIndex = 0, state2.pageIndex = 0, renderOutputSelector();
      let rendered = await renderCandidatePage();
      if (revision !== state2.revision) return !1;
      if (rendered === !1 && ["ocr", "officeExport"].includes(engineName)) throw new Error(w(engineName === "ocr" ? "previewUnsupported" : "reverse.previewFailed"));
      return explicit || status("ready"), !0;
    } catch (error) {
      if (revision !== state2.revision || controller.signal.aborted) return !1;
      state2.candidate = [], state2.previewRevision = -1, state2.rendered = null;
      let errorParams = error.messageKey ? { messageKey: error.messageKey } : currentTool().engine === "officeExport" && error.code?.startsWith("PDF_OFFICE_") ? { messageKey: `reverse.errors.${error.code.slice(11)}`, messageParams: error.params } : { message: error.code === "OFFICE_ENGINE_UNAVAILABLE" ? w("office.officeUnavailable") : error.code === "OFFICE_ISOLATION_REQUIRED" ? w("office.officeIsolation") : state2.tool === "repair" ? w("advanced.repairError") : ["advanced", "ocr", "office", "officeExport"].includes(currentTool().engine) ? error.message : localizedError(error) };
      return previewStatus("previewError", errorParams), status("previewError", errorParams, !0), !1;
    } finally {
      revision === state2.revision && (showResource(null), state2.preparing = !1, state2.candidateController = null, refresh());
    }
  }
  function renderOutputSelector() {
    if (destroyWithin($("previewOutputControl")), $("previewOutputControl").replaceChildren(), state2.candidate.length < 2) return;
    let control = mountComponent("Dropdown", $("previewOutputControl"), {
      items: state2.candidate.map((result, value) => ({ value: String(value), label: result.name })),
      value: String(state2.outputIndex),
      onChange: (value) => {
        state2.outputIndex = Number(value), state2.pageIndex = 0, renderCandidatePage();
      }
    });
    control.element.id = "previewOutputSelect", control.element.setAttribute("aria-label", w("previewDocument"));
  }
  function showPageNumber(pageIndex, pageCount) {
    label($("previewPageLabel"), "previewPage", { page: pageIndex + 1, total: pageCount }), setDisabled($("previewPrevBtn"), pageIndex === 0), setDisabled($("previewNextBtn"), pageIndex === pageCount - 1);
  }
  async function renderCandidatePage() {
    let token = ++state2.previewToken, revision = state2.previewRevision, result = state2.candidate[state2.outputIndex];
    if (!result || revision !== state2.revision) return;
    let warningEngine = state2.options.officeMode === "full" ? window.PDFOfficeFull : window.PDFOfficeLite, officeExport = currentTool().engine === "officeExport";
    officeExport && (state2.rendered = null);
    let warnings2 = officeExport ? (result.warningKeys || []).filter((key) => key !== "reverse.warnings.layout" || state2.tool === "pdf-pptx").map((key) => t(key, { pages: (result.skippedPages || []).join(", ") })) : result.warningKeys && warningEngine?.translateWarnings ? warningEngine.translateWarnings(result.warningKeys, getLanguage()) : result.warnings || [];
    if (result.compression) {
      let { inputBytes, outputBytes, keptOriginal } = result.compression, change = (outputBytes / inputBytes - 1).toLocaleString(getLanguage(), { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
      $("resultWarnings").textContent = w("sizeChange", { before: bytesLabel(inputBytes), after: bytesLabel(outputBytes), change }) + (keptOriginal ? `
` + w("originalKept") : "");
    } else $("resultWarnings").textContent = warnings2.join(`
`);
    let officeHost = $("resultPreviewOffice");
    officeHost.classList.add("hidden"), officeExport && (officeHost.replaceChildren(), delete officeHost.dataset.pageIndex);
    let img = $("resultPreviewImg");
    img.classList.add("hidden"), $("resultPreviewText").classList.add("hidden"), $("previewEmpty").classList.remove("hidden"), previewStatus("previewBuilding");
    try {
      if (state2.tool === "encrypt") {
        label($("previewEmpty"), "protectedPreview"), previewStatus("protectedPreview"), $("previewPageLabel").textContent = "", setDisabled($("previewPrevBtn"), !0), setDisabled($("previewNextBtn"), !0), state2.rendered = null;
        return;
      }
      let pdf = result.mime === "application/pdf";
      if (state2.tool === "ocr") {
        let pageCount = result.ocrTextPages.length, pageIndex2 = Math.min(state2.pageIndex, pageCount - 1), text2 = result.ocrTextPages[pageIndex2], hasText = text2.trim().length > 0, textView = $("resultPreviewText");
        return textView.textContent = text2, textView.classList.toggle("hidden", !hasText), $("previewEmpty").classList.toggle("hidden", hasText), hasText || label($("previewEmpty"), "ocrPreviewEmptyPage"), state2.pageIndex = pageIndex2, state2.rendered = { resultIndex: state2.outputIndex, pageIndex: pageIndex2, pageCount, text: text2 }, showPageNumber(pageIndex2, pageCount), previewStatus("ocrPreviewHint"), !0;
      }
      if (officeExport) {
        let { readOfficePreview: readOfficePreview2 } = await Promise.resolve().then(() => (init_office_export_preview(), office_export_preview_exports)), format = state2.tool.slice(4), preview = await readOfficePreview2(result, format), pageIndex2 = Math.min(state2.pageIndex, preview.count - 1), { element, name } = await preview.render(pageIndex2);
        return token !== state2.previewToken || revision !== state2.revision ? void 0 : (element.hasChildNodes() || (element.textContent = w("reverse.emptyPage")), officeHost.replaceChildren(element), officeHost.dataset.pageIndex = String(pageIndex2), officeHost.classList.remove("hidden"), $("previewEmpty").classList.add("hidden"), state2.pageIndex = pageIndex2, state2.rendered = { resultIndex: state2.outputIndex, pageIndex: pageIndex2, pageCount: preview.count, format, text: element.textContent }, label($("previewPageLabel"), "reverse." + format + "Page", { page: pageIndex2 + 1, total: preview.count, name }), setDisabled($("previewPrevBtn"), pageIndex2 === 0), setDisabled($("previewNextBtn"), pageIndex2 === preview.count - 1), format === "xlsx" ? updateSheetNavigation() : previewStatus("reverse.preview"), !0);
      }
      if (result.mime.startsWith("text/")) {
        let text2 = new TextDecoder().decode(result.bytes);
        $("resultPreviewText").textContent = text2, $("resultPreviewText").classList.remove("hidden"), $("previewEmpty").classList.add("hidden"), state2.rendered = { resultIndex: state2.outputIndex, pageIndex: 0, text: text2 }, $("previewPageLabel").textContent = "", setDisabled($("previewPrevBtn"), !0), setDisabled($("previewNextBtn"), !0), previewStatus("previewReady");
        return;
      }
      let view = pdf ? resultPreview.start(result.bytes) : null, info = pdf ? await view.ready : { pageCount: 1 };
      if (token !== state2.previewToken || revision !== state2.revision) return;
      let pageIndex = Math.min(state2.pageIndex, info.pageCount - 1), scale = 1, url;
      if (pdf ? url = (await info.render(pageIndex, scale, view.signal)).url : url = await new Promise((resolve, reject) => {
        let reader = new FileReader();
        reader.onload = () => resolve(reader.result), reader.onerror = reject, reader.readAsDataURL(new Blob([result.bytes], { type: result.mime }));
      }), token !== state2.previewToken || revision !== state2.revision || (img.src = url, img.alt = w("previewPage", { page: pageIndex + 1, total: info.pageCount }), await img.decode(), token !== state2.previewToken || revision !== state2.revision)) return;
      state2.pageIndex = pageIndex, state2.rendered = { resultIndex: state2.outputIndex, pageIndex, scale, url }, img.classList.remove("hidden"), $("previewEmpty").classList.add("hidden"), showPageNumber(pageIndex, info.pageCount), previewStatus("previewReady");
    } catch (error) {
      if (token === state2.previewToken && revision === state2.revision)
        return state2.rendered = null, previewStatus("previewError", { message: officeExport ? w("reverse.previewFailed") : localizedError(error) }), !1;
    }
  }
  function updateSheetNavigation() {
    let host = $("resultPreviewOffice");
    if (state2.tool !== "pdf-xlsx" || !host.clientWidth || !host.firstElementChild) return;
    let scrollable = host.scrollWidth > host.clientWidth + 1;
    host.tabIndex = scrollable ? 0 : -1, previewStatus(scrollable ? "reverse.sheetScroll" : "reverse.preview");
  }
  "ResizeObserver" in window && new ResizeObserver(updateSheetNavigation).observe($("resultPreviewOffice"));
  async function run() {
    if (!(state2.busy || state2.loading || !state2.files.length)) {
      state2.busy = !0, refresh();
      try {
        if ((state2.tool === "ocr" || ["office", "officeExport"].includes(currentTool().engine) && state2.previewRevision !== state2.revision) && ($("previewTitle").focus({ preventScroll: !0 }), $("previewPanel").scrollIntoView({ block: "start" })), isExplicit() && state2.previewRevision !== state2.revision && (invalidatePreview(), !await buildCandidate(state2.revision, !0)) || state2.previewRevision !== state2.revision || !state2.candidate.length) return;
        if (state2.results = state2.candidate.slice(), renderResults(), status("prepared", { count: state2.results.length }), isSecurity())
          for (let name of ["password", "ownerPassword", "confirmPassword"]) setControlValue(name, "", $("toolOptions"));
        state2.tool !== "ocr" && $("resultPanel").scrollIntoView({ behavior: "smooth", block: "nearest" });
      } finally {
        state2.busy = !1, refresh();
      }
    }
  }
  function renderResults() {
    let root = $("resultList");
    destroyWithin(root), root.replaceChildren(), $("resultPanel").classList.toggle("hidden", !state2.results.length), $("zipBtn").classList.toggle("hidden", state2.results.length < 2), state2.results.forEach((result, index) => {
      let row = node("div", "file-row");
      row.append(node("span", "file-symbol", result.name.split(".").pop().toUpperCase()));
      let meta = node("div", "file-meta"), name = node("div", "file-name", result.name);
      name.dataset.userContent = "", meta.append(name, node("div", "file-detail", bytesLabel(result.bytes.length))), row.append(meta), action(row, "save", () => saveResult(result), { attributes: { "data-save": index } }), root.append(row);
    });
  }
  function safeFilename(name) {
    return String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/^\.+/, "").slice(0, 140) || "result";
  }
  function saveResult(result) {
    if (state2.busy || state2.loading) return;
    let url = URL.createObjectURL(new Blob([result.bytes], { type: result.mime })), anchor = document.createElement("a");
    anchor.href = url, anchor.download = safeFilename(result.name), document.body.append(anchor), anchor.click(), anchor.remove(), setTimeout(() => URL.revokeObjectURL(url), 6e4), notify(w("downloading"));
  }
  async function saveZip() {
    if (!(state2.busy || state2.results.length < 2)) {
      state2.busy = !0, state2.operationController = new AbortController(), setProgress(0), refresh(), status("zipping");
      try {
        let zip = new JSZip(), names = /* @__PURE__ */ new Set();
        state2.results.forEach((result, index) => {
          let name = safeFilename(result.name);
          names.has(name) && (name = index + 1 + "_" + name), names.add(name), zip.file(name, result.bytes);
        });
        let bytes2 = await zip.generateAsync({ type: "uint8array", compression: "STORE" }, (progress2) => {
          if (state2.operationController.signal.aborted) throw new DOMException("", "AbortError");
          setProgress(progress2.percent);
        });
        state2.busy = !1, saveResult({ name: safeFilename((state2.options.outputName || "Paperdesk") + ".zip"), bytes: bytes2, mime: "application/zip" }), status("zipReady");
      } catch (error) {
        status(error.name === "AbortError" ? "cancelled" : "genericError", {}, !0);
      } finally {
        state2.busy = !1, state2.operationController = null, refresh();
      }
    }
  }
  function mountSearch() {
    destroyWithin($("searchControl")), $("searchControl").replaceChildren(), searchControl = mountComponent("TextInput", $("searchControl"), { type: "search", value: state2.query, placeholder: w("search"), enableSecurity: !1, onChange: (value) => {
      state2.query = value, renderTools();
    } }), searchControl.input.id = "toolSearch", searchControl.input.setAttribute("aria-label", w("search"));
  }
  function applyTheme(theme3) {
    document.documentElement.dataset.theme = theme3, setButtonLabel($("themeBtn"), theme3 === "dark" ? "work.light" : "work.dark"), $("themeBtn").setAttribute("aria-pressed", String(theme3 === "dark"));
  }
  function languageChanged() {
    if (translateDOM(document.body), mountSearch(), updateHeadings(), renderTools(), state2.tool) {
      let values = readToolOptions($("toolOptions"));
      renderSettings(values), renderFiles(), renderSourcePages(), renderResults(), renderOutputSelector(), state2.candidate.length && renderCandidatePage();
    }
    status(state2.status.key, state2.status.params, state2.status.error), previewStatus(state2.previewStatus.key, state2.previewStatus.params), runningResource && showResource(runningResource), applyTheme(document.documentElement.dataset.theme || "light"), refresh();
  }
  $("homeBtn").onclick = () => showHome();
  $("backBtn").onclick = () => showHome();
  document.querySelector(".brand").onclick = (event) => {
    event.preventDefault(), showHome();
  };
  $("categoryNav").onclick = (event) => {
    let button = event.target.closest("[data-category]");
    button && showHome(button.dataset.category);
  };
  $("fileInput").onchange = (event) => addFiles(event.target.files);
  $("clearBtn").onclick = () => {
    state2.busy || state2.loading || (resetFiles(), status("noFiles"));
  };
  $("dropzone").onkeydown = (event) => {
    (event.key === "Enter" || event.key === " ") && (event.preventDefault(), $("fileInput").click());
  };
  for (let type of ["dragenter", "dragover"]) $("dropzone").addEventListener(type, (event) => {
    event.preventDefault(), $("dropzone").classList.add("dragover");
  });
  for (let type of ["dragleave", "drop"]) $("dropzone").addEventListener(type, (event) => {
    event.preventDefault(), $("dropzone").classList.remove("dragover"), type === "drop" && addFiles(event.dataTransfer.files);
  });
  $("fileList").ondragstart = (event) => {
    if (state2.busy || state2.loading) {
      event.preventDefault();
      return;
    }
    draggedId = event.target.closest("[data-id]")?.dataset.id;
  };
  $("fileList").ondragover = (event) => event.preventDefault();
  $("fileList").ondrop = (event) => {
    event.preventDefault();
    let target = event.target.closest("[data-id]")?.dataset.id, from = state2.files.findIndex((file) => file.id === draggedId), to = state2.files.findIndex((file) => file.id === target);
    from >= 0 && to >= 0 && moveFile(from, to - from), draggedId = null;
  };
  $("reverseBtn").onclick = () => {
    state2.busy || (state2.order.reverse(), renderSourcePages(), scheduleCandidate());
  };
  $("morePagesBtn").onclick = () => {
    state2.previewLimit += 24, renderSourcePages();
  };
  $("settingsForm").onsubmit = (event) => event.preventDefault();
  $("runBtn").onclick = run;
  $("ocrStartBtn").onclick = run;
  $("showPreviewBtn").onclick = () => {
    if (state2.tool === "ocr") return run();
    $("previewPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  };
  $("cancelBtn").onclick = $("resourceCancelBtn").onclick = () => {
    clearTimeout(candidateTimer), state2.candidateController?.abort(), state2.operationController?.abort(), invalidatePreview(), status("cancelled"), previewStatus("cancelled");
  };
  $("previewPrevBtn").onclick = () => {
    state2.pageIndex > 0 && (state2.pageIndex--, renderCandidatePage());
  };
  $("previewNextBtn").onclick = () => {
    state2.pageIndex++, renderCandidatePage();
  };
  $("helpBtn").onclick = () => $("helpDialog").showModal();
  $("closeHelpBtn").onclick = () => $("helpDialog").close();
  $("zipBtn").onclick = saveZip;
  var theme2 = "light";
  try {
    theme2 = localStorage.getItem("pdfToolbox.theme") === "dark" ? "dark" : "light";
  } catch {
  }
  applyTheme(theme2);
  $("themeBtn").onclick = () => {
    let value = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(value);
    try {
      localStorage.setItem("pdfToolbox.theme", value);
    } catch {
    }
  };
  mountLanguageSelector($("languageControl"));
  window.addEventListener("app-language-changed", languageChanged);
  mountSearch();
  updateHeadings();
  renderTools();
  refresh();
  window.addEventListener("beforeunload", (event) => {
    (state2.busy || state2.loading || state2.results.length) && (event.preventDefault(), event.returnValue = "");
  });
  window.pdfToolboxDiagnostics = async () => {
    let revision = state2.revision, previewRevision = state2.previewRevision, candidate = state2.candidate, renderToken = state2.previewToken, rendered = state2.rendered ? { ...state2.rendered } : null, tool = state2.tool, previewResults = await Promise.all(candidate.map(async (result) => ({ name: result.name, mime: result.mime, sha256: Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", result.bytes))).map((value) => value.toString(16).padStart(2, "0")).join("") }))), viewReady = currentTool()?.engine !== "officeExport" || !!(rendered && renderToken === state2.previewToken && rendered.pageIndex === state2.pageIndex);
    return {
      tool,
      revision,
      previewRevision,
      previewReady: viewReady && revision === state2.revision && candidate === state2.candidate && previewRevision === revision && candidate.length > 0 && !state2.preparing,
      previewResults,
      rendered,
      componentDiagnostics: getComponentDiagnostics().map(({ type, connected, instance }) => ({ type, connected, constructorName: instance.constructor.name })),
      language: getLanguage()
    };
  };
})();
