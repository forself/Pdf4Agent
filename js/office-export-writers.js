/* Standard editable OOXML packages. Uses the already bundled JSZip only. */
const NS = {
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  a: 'http://schemas.openxmlformats.org/drawingml/2006/main',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  s: 'http://schemas.openxmlformats.org/spreadsheetml/2006/main',
};
const EMU = 12700,
  XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MIME = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
const REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  throw error;
}
function check(signal) {
  if (signal?.aborted) throw new DOMException('Export cancelled.', 'AbortError');
}
function clean(value) {
  return Array.from(String(value ?? ''), (character) => {
    const n = character.codePointAt(0);
    return n >= 0xd800 && n <= 0xdfff ? '\uFFFD' : character;
  })
    .join('')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '');
}
function escape(value) {
  return clean(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char],
  );
}
function spreadsheetText(value) {
  return escape(
    clean(value)
      .replace(/_(?=x[0-9a-f]{4}_)/gi, '_x005F_')
      .replace(/\r/g, '_x000D_'),
  );
}
function number(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function integer(value) {
  return Math.round(number(value));
}
function color(value, fallback = '000000') {
  const text = String(value || '').replace(/^#/, '');
  return /^[0-9a-f]{6}$/i.test(text) ? text.toUpperCase() : fallback;
}
function font(value, fallback = 'Arial') {
  const name = clean(value || '').trim();
  return !name || /^(?:g_d\d+_f\d+|sans-serif|serif|monospace)$/i.test(name) ? fallback : name.slice(0, 120);
}
function byteArray(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  fail('PDF_OFFICE_IMAGE_DATA', 'Invalid image data.');
}
function relationships(entries) {
  return (
    XML +
    '<Relationships xmlns="' +
    REL +
    '">' +
    entries
      .map(
        (entry) =>
          '<Relationship Id="' +
          escape(entry.id) +
          '" Type="' +
          escape(entry.type) +
          '" Target="' +
          escape(entry.target) +
          '"/>',
      )
      .join('') +
    '</Relationships>'
  );
}
function normalizeItem(item) {
  const text = clean(item?.text ?? item?.str ?? '');
  const size = clamp(number(item?.fontSize, number(item?.height, 11)), 1, 400);
  return {
    ...item,
    text,
    x: number(item?.x),
    y: number(item?.y),
    width: Math.max(
      0,
      number(
        item?.width,
        Array.from(text).reduce((sum, char) => sum + (char.codePointAt(0) > 255 ? 1 : 0.55), 0) * size,
      ),
    ),
    height: Math.max(1, number(item?.height, size)),
    fontSize: size,
    fontFamily: font(item?.fontFamily),
    bold: Boolean(item?.bold),
    italic: Boolean(item?.italic),
    color: color(item?.color),
    rotation: number(item?.rotation),
  };
}
function pageItems(page) {
  const supplied = page.items?.length
    ? page.items
    : (page.lines?.length ? page.lines : page.paragraphs || []).flatMap(
        (line) => line.items || line.runs || [typeof line === 'string' ? { text: line } : line],
      );
  if (supplied.length > 50000) fail('PDF_OFFICE_PAGE_TOO_COMPLEX', 'Too many text items on one page.');
  return supplied.map(normalizeItem).filter((item) => item.text.trim());
}

/** One shared inference for writers and previews; positions are top-left PDF pt. */
export function inferPage(page) {
  const items = pageItems(page)
      .map((item) =>
        item.visualBounds && Math.abs(item.rotation % 180) > 0.01 ? { ...item, ...item.visualBounds } : item,
      )
      .sort((a, b) => a.y + a.height - (b.y + b.height) || a.x - b.x),
    rows = [];
  for (const item of items) {
    let row = rows.at(-1);
    if (
      row &&
      Math.abs(row.baseline - (item.y + item.height)) > Math.max(2, Math.min(row.height, item.height) * 0.35)
    )
      row = null;
    if (!row) {
      row = { y: item.y, height: item.height, baseline: item.y + item.height, items: [] };
      rows.push(row);
    }
    row.items.push(item);
    row.y = Math.min(row.y, item.y);
    row.height = Math.max(row.height, item.height);
  }
  rows.sort((a, b) => a.y - b.y);
  for (const row of rows) {
    row.items.sort((a, b) => a.x - b.x);
    row.cells = [];
    for (const item of row.items) {
      const previous = row.cells.at(-1),
        gap = previous ? item.x - (previous.x + previous.width) : Infinity;
      if (previous && gap <= Math.max(5, item.fontSize * 0.7) && gap >= -Math.max(2, item.fontSize * 0.3)) {
        const separator =
          gap > Math.max(1, item.fontSize * 0.12) && !/[\s]$/.test(previous.text) && !/^\s/.test(item.text)
            ? ' '
            : '';
        previous.text += separator + item.text;
        previous.width = Math.max(previous.width, item.x + item.width - previous.x);
        previous.items.push(item);
      } else row.cells.push({ ...item, items: [item] });
    }
    row.text = row.cells.map((cell) => cell.text).join('\t');
    row.x = row.items[0]?.x || 0;
    row.width = row.items.length ? Math.max(...row.items.map((item) => item.x + item.width)) - row.x : 0;
  }
  const all = rows.flatMap((row, rowIndex) =>
      row.cells.map((cell, index) => ({ ...cell, row: rowIndex, firstInRow: index === 0 })),
    ),
    clusters = [];
  for (const cell of [...all].sort((a, b) => a.x - b.x)) {
    let cluster = clusters.at(-1);
    if (!cluster || cell.x - cluster.x > 6) {
      cluster = { id: clusters.length, parent: clusters.length, x: cell.x, rows: new Set() };
      clusters.push(cluster);
    }
    cell.cluster = cluster.id;
    cluster.rows.add(cell.row);
  }
  const root = (id) => {
    let current = id;
    while (clusters[current].parent !== current) current = clusters[current].parent;
    while (clusters[id].parent !== id) {
      const next = clusters[id].parent;
      clusters[id].parent = current;
      id = next;
    }
    return current;
  };
  function unite(a, b) {
    a = root(a);
    b = root(b);
    if (a === b) return true;
    let first = clusters[a],
      second = clusters[b];
    if (first.rows.size < second.rows.size) [first, second] = [second, first];
    for (const row of second.rows) if (first.rows.has(row)) return false;
    second.parent = first.id;
    first.x = Math.min(first.x, second.x);
    for (const row of second.rows) first.rows.add(row);
    return true;
  }
  // A slightly indented detail table should not acquire a mostly empty leading
  // column just because its title/total starts a few points farther left.
  const firstColumns = new Map();
  let anchor;
  for (const cell of all)
    if (cell.firstInRow && rows[cell.row].cells.length >= 2) {
      const entry = firstColumns.get(cell.cluster) || { id: cell.cluster, x: cell.x, count: 0, maxCells: 0 };
      entry.count++;
      entry.maxCells = Math.max(entry.maxCells, rows[cell.row].cells.length);
      firstColumns.set(cell.cluster, entry);
    }
  for (const entry of firstColumns.values())
    if (
      !anchor ||
      entry.count > anchor.count ||
      (entry.count === anchor.count && entry.maxCells > anchor.maxCells)
    )
      anchor = entry;
  if (anchor)
    for (const cell of all)
      if (cell.firstInRow && cell.x < anchor.x && anchor.x - cell.x <= Math.max(8, Math.min(14, cell.fontSize)))
        unite(anchor.id, cell.cluster);
  const numeric = all
      .filter((cell) => /^\s*[-+]?[$€£¥]?\s*\(?\d[\d,.]*\)?%?\s*$/.test(cell.text))
      .sort((a, b) => a.x + a.width - (b.x + b.width)),
    rightGroups = [];
  for (const cell of numeric) {
    const right = cell.x + cell.width;
    let group = rightGroups.at(-1);
    if (!group || right - group.right > 6) {
      group = { right, cells: [] };
      rightGroups.push(group);
    }
    group.cells.push(cell);
  }
  const usable = [];
  for (const group of rightGroups) {
    if (
      group.cells.length < 2 ||
      Math.max(...group.cells.map((cell) => cell.x)) - Math.min(...group.cells.map((cell) => cell.x)) <= 6 ||
      new Set(group.cells.map((cell) => cell.row)).size !== group.cells.length
    )
      continue;
    let id = group.cells[0].cluster,
      valid = true;
    for (const cell of group.cells.slice(1))
      if (!unite(id, cell.cluster)) {
        valid = false;
        break;
      }
    if (valid) {
      group.root = root(id);
      group.left = Math.min(...group.cells.map((cell) => cell.x));
      usable.push(group);
      for (const cell of group.cells) cell.align = 'right';
    }
  }
  // Associate a nearby column heading with a right-aligned numeric column.
  // Binary search keeps this bounded; a same-row collision always prevents merge.
  for (const cell of all) {
    let low = 0,
      high = usable.length;
    const right = cell.x + cell.width;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (usable[middle].right < right) low = middle + 1;
      else high = middle;
    }
    for (let index = Math.max(0, low - 1); index <= Math.min(usable.length - 1, low + 1); index++) {
      const group = usable[index];
      if (
        right <= group.right + 6 &&
        cell.x >= group.left - Math.max(6, Math.min(80, Math.max(cell.fontSize * 3, group.right - group.left))) &&
        cell.x <= group.right &&
        unite(group.root, cell.cluster)
      )
        break;
    }
  }
  const roots = [...new Set(clusters.map((cluster) => root(cluster.id)))].sort(
      (a, b) => clusters[a].x - clusters[b].x,
    ),
    columns = roots.map((id) => clusters[id].x),
    indices = new Map(roots.map((id, index) => [id, index])),
    cellMap = new Map();
  for (const cell of all) {
    const column = indices.get(root(cell.cluster)),
      key = cell.row + ':' + column,
      existing = cellMap.get(key);
    if (existing) {
      if (existing.text !== cell.text) existing.text += '\n' + cell.text;
      existing.width = Math.max(existing.width, cell.x + cell.width - existing.x);
    } else cellMap.set(key, { ...cell, column });
  }
  const cells = [...cellMap.values()].sort((a, b) => a.row - b.row || a.column - b.column);
  const rightEdges = columns.map((x) => x);
  for (const cell of cells) rightEdges[cell.column] = Math.max(rightEdges[cell.column], cell.x + cell.width);
  const columnWidths = columns.map((x, index) => Math.max(20, (columns[index + 1] ?? rightEdges[index]) - x));
  return {
    items,
    lines: rows,
    paragraphs: rows.map((row) => ({ ...row, runs: row.items })),
    rows,
    columns,
    columnWidths,
    cells,
  };
}
function normalizePages(pages) {
  if (!Array.isArray(pages) || !pages.length) fail('PDF_OFFICE_NO_PAGES', 'No selected pages to export.');
  return pages.map((page, index) => {
    const width = number(page.width),
      height = number(page.height);
    if (width <= 0 || height <= 0 || width > 72000 || height > 72000)
      fail('PDF_OFFICE_PAGE_SIZE', 'Invalid source page size.');
    return {
      ...page,
      number: page.number ?? index + 1,
      width,
      height,
      items: pageItems(page),
      images: [
        ...(page.images || []),
        ...(page.fallbackImage ? [{ ...page.fallbackImage, x: 0, y: 0, width, height, isBackground: true }] : []),
      ],
    };
  });
}
function picture(state, image) {
  const bytes = byteArray(image.bytes ?? image.data);
  let extension, mime;
  if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) {
    extension = 'png';
    mime = 'image/png';
  } else if (bytes[0] === 255 && bytes[1] === 216) {
    extension = 'jpeg';
    mime = 'image/jpeg';
  } else fail('PDF_OFFICE_IMAGE_FORMAT', 'Only PNG and JPEG images can be embedded.');
  const id = state.media.length + 1,
    name = 'image' + id + '.' + extension;
  const record = {
    ...image,
    bytes,
    id,
    name,
    extension,
    mime,
    x: Math.max(0, number(image.x)),
    y: Math.max(0, number(image.y)),
    width: Math.max(0.1, number(image.width, 100)),
    height: Math.max(0.1, number(image.height, 100)),
  };
  state.media.push(record);
  return record;
}
function common(zip, kind, state, metadata, pages) {
  const root =
    kind === 'docx' ? 'word/document.xml' : kind === 'xlsx' ? 'xl/workbook.xml' : 'ppt/presentation.xml';
  zip.file(
    '_rels/.rels',
    relationships([
      { id: 'rId1', type: NS.r + '/officeDocument', target: root },
      {
        id: 'rId2',
        type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties',
        target: 'docProps/core.xml',
      },
      { id: 'rId3', type: NS.r + '/extended-properties', target: 'docProps/app.xml' },
    ]),
  );
  const timestamp = new Date().toISOString(),
    title = escape(metadata.title || 'PDF export'),
    author = escape(metadata.author || 'PDF Toolbox');
  zip.file(
    'docProps/core.xml',
    XML +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>' +
      title +
      '</dc:title><dc:creator>' +
      author +
      '</dc:creator><cp:lastModifiedBy>' +
      author +
      '</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">' +
      timestamp +
      '</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">' +
      timestamp +
      '</dcterms:modified></cp:coreProperties>',
  );
  zip.file(
    'docProps/app.xml',
    XML +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes"><Application>PDF Toolbox</Application><AppVersion>1.0</AppVersion>' +
      (kind === 'pptx'
        ? '<Slides>' + pages.length + '</Slides>'
        : kind === 'docx'
          ? '<Pages>' + pages.length + '</Pages>'
          : '') +
      '</Properties>',
  );
  state.overrides.push(
    { part: '/docProps/core.xml', type: 'application/vnd.openxmlformats-package.core-properties+xml' },
    { part: '/docProps/app.xml', type: 'application/vnd.openxmlformats-officedocument.extended-properties+xml' },
  );
}
function contentTypes(state) {
  const defaults = [
    ['rels', 'application/vnd.openxmlformats-package.relationships+xml'],
    ['xml', 'application/xml'],
    ...Array.from(new Map(state.media.map((image) => [image.extension, image.mime])).entries()),
  ];
  return (
    XML +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    defaults
      .map(([extension, type]) => '<Default Extension="' + extension + '" ContentType="' + type + '"/>')
      .join('') +
    state.overrides
      .map((entry) => '<Override PartName="' + entry.part + '" ContentType="' + entry.type + '"/>')
      .join('') +
    '</Types>'
  );
}
function progress(context, current, total) {
  check(context.signal);
  context.onProgress?.({ current, total, phase: 'writing' });
  check(context.signal);
}
async function tick(context) {
  await new Promise((resolve) => setTimeout(resolve, 0));
  check(context.signal);
}
function wordRun(item, text) {
  const size = integer(item.fontSize * 2),
    properties =
      '<w:rPr><w:rFonts w:ascii="' +
      escape(item.fontFamily) +
      '" w:hAnsi="' +
      escape(item.fontFamily) +
      '" w:eastAsia="Noto Sans TC"/>' +
      (item.bold ? '<w:b/>' : '') +
      (item.italic ? '<w:i/>' : '') +
      '<w:color w:val="' +
      color(item.color) +
      '"/><w:sz w:val="' +
      size +
      '"/><w:szCs w:val="' +
      size +
      '"/></w:rPr>';
  return String(text ?? item.text)
    .split(/(\n|\t)/)
    .map(
      (part) =>
        '<w:r>' +
        properties +
        (part === '\n'
          ? '<w:br/>'
          : part === '\t'
            ? '<w:tab/>'
            : '<w:t xml:space="preserve">' + escape(part) + '</w:t>') +
        '</w:r>',
    )
    .join('');
}
function section(page, last) {
  return (
    '<w:sectPr>' +
    (last ? '' : '<w:type w:val="nextPage"/>') +
    '<w:pgSz w:w="' +
    integer(page.width * 20) +
    '" w:h="' +
    integer(page.height * 20) +
    '"' +
    (page.width > page.height ? ' w:orient="landscape"' : '') +
    '/><w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0" w:header="0" w:footer="0" w:gutter="0"/></w:sectPr>'
  );
}
function wordPicture(image, relation) {
  const cx = integer(image.width * EMU),
    cy = integer(image.height * EMU);
  return (
    '<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="' +
    cx +
    '" cy="' +
    cy +
    '"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:docPr id="' +
    image.id +
    '" name="Image ' +
    image.id +
    '"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="' +
    image.name +
    '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' +
    relation +
    '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' +
    cx +
    '" cy="' +
    cy +
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>'
  );
}
async function docx(zip, pages, state, context) {
  if (pages.some((page) => page.width > 1584 || page.height > 1584))
    fail('PDF_OFFICE_PAGE_SIZE', 'Word pages cannot exceed 31,680 twips (1,584 pt) on either side.');
  const rels = [
      { id: 'rIdStyles', type: NS.r + '/styles', target: 'styles.xml' },
      { id: 'rIdSettings', type: NS.r + '/settings', target: 'settings.xml' },
    ],
    body = [];
  for (let index = 0; index < pages.length; index++) {
    const page = pages[index],
      inferred = inferPage(page),
      provided = page.paragraphs?.length ? page.paragraphs : page.lines?.length ? page.lines : inferred.paragraphs;
    const blocks = provided.map((paragraph) => {
      const value = typeof paragraph === 'string' ? { text: paragraph } : paragraph;
      const runs = (value.runs || value.items || [value]).map(normalizeItem);
      return { ...value, y: number(value.y), x: number(value.x), height: number(value.height, 12), runs };
    });
    for (const input of page.images) {
      const image = picture(state, input),
        relation = 'rIdImage' + image.id;
      rels.push({ id: relation, type: NS.r + '/image', target: 'media/' + image.name });
      blocks.push({ ...image, drawing: wordPicture(image, relation) });
    }
    blocks.sort((a, b) => a.y - b.y || a.x - b.x);
    if (!blocks.length) blocks.push({ x: 0, y: 0, height: 1, runs: [] });
    let bottom = 0;
    blocks.forEach((block, blockIndex) => {
      const before = Math.max(0, block.y - bottom),
        indent = Math.max(0, block.x),
        runs = block.runs || [];
      const tabs = runs
        .slice(1)
        .filter((item, i) => item.x > runs[i].x + runs[i].width + Math.max(5, item.fontSize * 0.7))
        .map((item) => '<w:tab w:val="left" w:pos="' + integer(item.x * 20) + '"/>')
        .join('');
      let text = '';
      for (let run = 0; run < runs.length; run++) {
        const item = runs[run],
          previous = runs[run - 1];
        if (previous) {
          const gap = item.x - (previous.x + previous.width);
          if (gap > Math.max(5, item.fontSize * 0.7)) text += wordRun(item, '\t');
          else if (
            gap > Math.max(1, item.fontSize * 0.12) &&
            !/[\s]$/.test(previous.text) &&
            !/^\s/.test(item.text)
          )
            text += wordRun(item, ' ');
        }
        text += wordRun(item);
      }
      const end = blockIndex === blocks.length - 1 && index < pages.length - 1 ? section(page, false) : '';
      body.push(
        '<w:p><w:pPr>' +
          (tabs ? '<w:tabs>' + tabs + '</w:tabs>' : '') +
          '<w:spacing w:before="' +
          integer(before * 20) +
          '" w:after="0"/><w:ind w:left="' +
          integer(indent * 20) +
          '"/>' +
          end +
          '</w:pPr>' +
          (block.drawing || text) +
          '</w:p>',
      );
      bottom = Math.max(bottom, block.y + block.height);
    });
    progress(context, index + 1, pages.length + 1);
    await tick(context);
  }
  zip.file(
    'word/document.xml',
    XML +
      '<w:document xmlns:w="' +
      NS.w +
      '" xmlns:r="' +
      NS.r +
      '" xmlns:a="' +
      NS.a +
      '" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"><w:body>' +
      body.join('') +
      section(pages.at(-1), true) +
      '</w:body></w:document>',
  );
  zip.file('word/_rels/document.xml.rels', relationships(rels));
  zip.file(
    'word/styles.xml',
    XML +
      '<w:styles xmlns:w="' +
      NS.w +
      '"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Noto Sans TC"/><w:sz w:val="22"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>',
  );
  zip.file(
    'word/settings.xml',
    XML +
      '<w:settings xmlns:w="' +
      NS.w +
      '"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/></w:settings>',
  );
  state.overrides.push(
    {
      part: '/word/document.xml',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml',
    },
    {
      part: '/word/styles.xml',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml',
    },
    {
      part: '/word/settings.xml',
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml',
    },
  );
  state.warningKeys.add('reverse.warnings.docxReflow');
}
function columnName(index) {
  let value = index + 1,
    text = '';
  while (value > 0) {
    value--;
    text = String.fromCharCode(65 + (value % 26)) + text;
    value = Math.floor(value / 26);
  }
  return text;
}
/** Never infer formulas, leading-zero IDs or integers that exceed exact precision. */
export function spreadsheetValue(value) {
  if (typeof value === 'boolean') return { type: 'b', value: value ? 1 : 0 };
  if (typeof value === 'number' && Number.isFinite(value))
    return Number.isInteger(value) && !Number.isSafeInteger(value)
      ? { type: 'inlineStr', value: String(value) }
      : { type: 'n', value };
  const text = clean(value),
    trimmed = text.trim();
  if (
    /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(trimmed) &&
    trimmed.replace(/[-.]/g, '').length <= 15 &&
    !/^-?0\d/.test(trimmed)
  ) {
    const n = Number(trimmed);
    if (Number.isFinite(n) && (!Number.isInteger(n) || Number.isSafeInteger(n))) {
      const digits = trimmed.split('.')[1]?.length;
      return { type: 'n', value: n, ...(digits ? { formatCode: '0.' + '0'.repeat(digits) } : {}) };
    }
  }
  return { type: 'inlineStr', value: text };
}
function spreadsheetCells(page) {
  if (!page.tables?.length) return inferPage(page);
  const cells = [],
    rows = [],
    columns = [];
  let offset = 0;
  for (const table of page.tables) {
    for (const [rowIndex, row] of (table.rows || []).entries()) {
      const values = Array.isArray(row) ? row : row.cells || [];
      rows.push({ y: number(row.y, offset + rowIndex), height: number(row.height, 16) });
      values.forEach((value, column) => {
        const cell = value && typeof value === 'object' ? value : { value };
        cells.push({
          ...normalizeItem(cell),
          ...cell,
          row: offset + rowIndex,
          column,
          value: Object.hasOwn(cell, 'value') ? cell.value : (cell.text ?? ''),
          x: number(cell.x, column * 80),
        });
        if (columns[column] == null) columns[column] = number(cell.x, column * 80);
      });
    }
    offset += table.rows?.length || 0;
  }
  return {
    rows,
    columns,
    columnWidths: columns.map((x, index) =>
      columns[index + 1] == null ? 80 : Math.max(20, columns[index + 1] - x),
    ),
    cells,
  };
}
function sheetPicture(image, relation) {
  const cx = integer(image.width * EMU),
    cy = integer(image.height * EMU);
  return (
    '<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>' +
    integer(image.x * EMU) +
    '</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>' +
    integer(image.y * EMU) +
    '</xdr:rowOff></xdr:from><xdr:ext cx="' +
    cx +
    '" cy="' +
    cy +
    '"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="' +
    image.id +
    '" name="' +
    image.name +
    '"/><xdr:cNvPicPr/></xdr:nvPicPr><xdr:blipFill><a:blip r:embed="' +
    relation +
    '"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' +
    cx +
    '" cy="' +
    cy +
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>'
  );
}
async function xlsx(zip, pages, state, context) {
  const workbookRels = [],
    sheets = [],
    styleRecords = [
      { fontFamily: 'Arial', fontSize: 11, bold: false, italic: false, color: '000000', numberFormat: 'General' },
    ],
    styleMap = new Map();
  function styleFor(cell, value) {
    const style = {
        fontFamily: font(cell.fontFamily),
        fontSize: clamp(number(cell.fontSize, 11), 1, 400),
        bold: Boolean(cell.bold),
        italic: Boolean(cell.italic),
        color: color(cell.color),
        horizontal: cell.align || (value.type === 'n' ? 'right' : 'left'),
        numberFormat: value.type === 'n' ? cell.numberFormat || value.formatCode || 'General' : 'General',
      },
      key = JSON.stringify(style);
    if (!styleMap.has(key)) {
      styleMap.set(key, styleRecords.length);
      styleRecords.push(style);
    }
    return styleMap.get(key);
  }
  const usedNames = new Set();
  for (let index = 0; index < pages.length; index++) {
    const page = pages[index],
      grid = spreadsheetCells(page),
      sheetId = index + 1;
    if (!page.tables?.length) state.warningKeys.add('reverse.warnings.xlsxGridInferred');
    if (grid.rows.length > 1048576 || grid.columns.length > 16384)
      fail('PDF_OFFICE_SHEET_LIMIT', 'Spreadsheet dimensions exceed Excel limits.');
    let name =
      clean(page.sheetName || 'Page ' + page.number)
        .replace(/[\[\]:*?/\\\r\n\t]/g, ' ')
        .replace(/^'+|'+$/g, '')
        .slice(0, 31) || 'Sheet';
    const base = name;
    let suffix = 2;
    while (usedNames.has(name.toLowerCase())) name = base.slice(0, 27) + ' (' + suffix++ + ')';
    usedNames.add(name.toLowerCase());
    sheets.push('<sheet name="' + escape(name) + '" sheetId="' + sheetId + '" r:id="rIdSheet' + sheetId + '"/>');
    workbookRels.push({
      id: 'rIdSheet' + sheetId,
      type: NS.r + '/worksheet',
      target: 'worksheets/sheet' + sheetId + '.xml',
    });
    const rows = Array.from({ length: grid.rows.length }, () => []),
      heights = grid.rows.map((row) => number(row.height, 16) * 1.2);
    for (const cell of grid.cells) {
      const reference = columnName(cell.column) + (cell.row + 1),
        value = spreadsheetValue(Object.hasOwn(cell, 'value') ? cell.value : cell.text);
      if (value.type === 'inlineStr' && value.value.length > 32767)
        fail('PDF_OFFICE_SHEET_LIMIT', 'Excel cells cannot contain more than 32,767 characters.');
      const style = styleFor(cell, value);
      rows[cell.row].push(
        '<c r="' +
          reference +
          '" s="' +
          style +
          '" t="' +
          value.type +
          '">' +
          (value.type === 'inlineStr'
            ? '<is><t xml:space="preserve">' + spreadsheetText(value.value) + '</t></is>'
            : '<v>' + value.value + '</v>') +
          '</c>',
      );
      const width = grid.columnWidths?.[cell.column] || 80;
      heights[cell.row] = Math.max(
        heights[cell.row],
        clamp(number(cell.fontSize, 11) * 1.3, 5, 409) *
          Math.max(String(value.value).split('\n').length, Math.ceil(number(cell.width) / width)),
      );
    }
    const data = rows
      .map(
        (cells, row) =>
          '<row r="' +
          (row + 1) +
          '" ht="' +
          clamp(heights[row], 5, 409) +
          '" customHeight="1">' +
          cells.join('') +
          '</row>',
      )
      .join('');
    const cols = grid.columns
      .map((x, column) => {
        const span = grid.columnWidths?.[column] || (grid.columns[column + 1] ?? page.width) - x;
        return (
          '<col min="' +
          (column + 1) +
          '" max="' +
          (column + 1) +
          '" width="' +
          clamp(span / 5.25, 4, 255).toFixed(3) +
          '" customWidth="1"/>'
        );
      })
      .join('');
    let drawing = '';
    if (page.images.length) {
      const pictures = [],
        imageRels = [];
      for (const input of page.images) {
        const image = picture(state, input),
          relation = 'rIdImage' + image.id;
        imageRels.push({ id: relation, type: NS.r + '/image', target: '../media/' + image.name });
        pictures.push(sheetPicture(image, relation));
      }
      zip.file(
        'xl/drawings/drawing' + sheetId + '.xml',
        XML +
          '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="' +
          NS.a +
          '" xmlns:r="' +
          NS.r +
          '">' +
          pictures.join('') +
          '</xdr:wsDr>',
      );
      zip.file('xl/drawings/_rels/drawing' + sheetId + '.xml.rels', relationships(imageRels));
      zip.file(
        'xl/worksheets/_rels/sheet' + sheetId + '.xml.rels',
        relationships([
          { id: 'rIdDrawing', type: NS.r + '/drawing', target: '../drawings/drawing' + sheetId + '.xml' },
        ]),
      );
      state.overrides.push({
        part: '/xl/drawings/drawing' + sheetId + '.xml',
        type: 'application/vnd.openxmlformats-officedocument.drawing+xml',
      });
      drawing = '<drawing r:id="rIdDrawing"/>';
    }
    const dimension = grid.cells.length
      ? 'A1:' + columnName(Math.max(0, grid.columns.length - 1)) + Math.max(1, grid.rows.length)
      : 'A1';
    zip.file(
      'xl/worksheets/sheet' + sheetId + '.xml',
      XML +
        '<worksheet xmlns="' +
        NS.s +
        '" xmlns:r="' +
        NS.r +
        '"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="' +
        dimension +
        '"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="16"/>' +
        (cols ? '<cols>' + cols + '</cols>' : '') +
        '<sheetData>' +
        data +
        '</sheetData><pageMargins left="0.25" right="0.25" top="0.25" bottom="0.25" header="0" footer="0"/><pageSetup paperSize="0" paperWidth="' +
        page.width +
        'pt" paperHeight="' +
        page.height +
        'pt" orientation="' +
        (page.width > page.height ? 'landscape' : 'portrait') +
        '" fitToWidth="1" fitToHeight="1"/>' +
        drawing +
        '</worksheet>',
    );
    state.overrides.push({
      part: '/xl/worksheets/sheet' + sheetId + '.xml',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml',
    });
    progress(context, index + 1, pages.length + 1);
    await tick(context);
  }
  workbookRels.push({ id: 'rIdStyles', type: NS.r + '/styles', target: 'styles.xml' });
  zip.file(
    'xl/workbook.xml',
    XML +
      '<workbook xmlns="' +
      NS.s +
      '" xmlns:r="' +
      NS.r +
      '"><bookViews><workbookView/></bookViews><sheets>' +
      sheets.join('') +
      '</sheets><calcPr calcId="0"/></workbook>',
  );
  zip.file('xl/_rels/workbook.xml.rels', relationships(workbookRels));
  const fonts = styleRecords
    .map(
      (style) =>
        '<font><sz val="' +
        style.fontSize +
        '"/><color rgb="FF' +
        style.color +
        '"/><name val="' +
        escape(style.fontFamily) +
        '"/>' +
        (style.bold ? '<b/>' : '') +
        (style.italic ? '<i/>' : '') +
        '</font>',
    )
    .join('');
  const formats = new Map();
  for (const style of styleRecords)
    if (style.numberFormat !== 'General' && !formats.has(style.numberFormat))
      formats.set(style.numberFormat, 164 + formats.size);
  const numFormats = formats.size
    ? '<numFmts count="' +
      formats.size +
      '">' +
      [...formats]
        .map(([code, id]) => '<numFmt numFmtId="' + id + '" formatCode="' + escape(code) + '"/>')
        .join('') +
      '</numFmts>'
    : '';
  const xfs = styleRecords
    .map(
      (style, index) =>
        '<xf numFmtId="' +
        (formats.get(style.numberFormat) || 0) +
        '" fontId="' +
        index +
        '" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"' +
        (style.numberFormat !== 'General' ? ' applyNumberFormat="1"' : '') +
        '><alignment horizontal="' +
        (style.horizontal || 'left') +
        '" vertical="top" wrapText="1"/></xf>',
    )
    .join('');
  zip.file(
    'xl/styles.xml',
    XML +
      '<styleSheet xmlns="' +
      NS.s +
      '">' +
      numFormats +
      '<fonts count="' +
      styleRecords.length +
      '">' +
      fonts +
      '</fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="' +
      styleRecords.length +
      '">' +
      xfs +
      '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>',
  );
  state.overrides.push(
    {
      part: '/xl/workbook.xml',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml',
    },
    { part: '/xl/styles.xml', type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml' },
  );
}
const group =
  '<p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>';
function transform(item, fit) {
  return {
    x: integer(fit.x + item.x * fit.scale * EMU),
    y: integer(fit.y + item.y * fit.scale * EMU),
    cx: Math.max(1, integer(item.width * fit.scale * EMU)),
    cy: Math.max(1, integer(item.height * fit.scale * EMU)),
  };
}
function pptxPicture(image, relation, id, fit) {
  const box = transform(image, fit);
  return (
    '<p:pic><p:nvPicPr><p:cNvPr id="' +
    id +
    '" name="' +
    image.name +
    '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' +
    relation +
    '"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' +
    box.x +
    '" y="' +
    box.y +
    '"/><a:ext cx="' +
    box.cx +
    '" cy="' +
    box.cy +
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>'
  );
}
function pptxText(item, id, fit) {
  const box = transform(
      {
        ...item,
        width: Math.max(item.width, item.fontSize * 0.5) + item.fontSize * 0.2,
        height: Math.max(item.height, item.fontSize * 1.3),
      },
      fit,
    ),
    size = integer(clamp(item.fontSize * fit.scale, 1, 400) * 100),
    properties = ' lang="zh-TW" sz="' + size + '"' + (item.bold ? ' b="1"' : '') + (item.italic ? ' i="1"' : '');
  const style =
    '<a:solidFill><a:srgbClr val="' +
    item.color +
    '"/></a:solidFill><a:latin typeface="' +
    escape(item.fontFamily) +
    '"/><a:ea typeface="Noto Sans TC"/><a:cs typeface="' +
    escape(item.fontFamily) +
    '"/>';
  const paragraphs = item.text
    .split('\n')
    .map(
      (line) =>
        '<a:p><a:pPr marL="0" indent="0"/><a:r><a:rPr' +
        properties +
        '>' +
        style +
        '</a:rPr><a:t xml:space="preserve">' +
        escape(line) +
        '</a:t></a:r><a:endParaRPr' +
        properties +
        '/></a:p>',
    )
    .join('');
  return (
    '<p:sp><p:nvSpPr><p:cNvPr id="' +
    id +
    '" name="Text ' +
    id +
    '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm' +
    (item.rotation ? ' rot="' + integer(item.rotation * 60000) + '"' : '') +
    '><a:off x="' +
    box.x +
    '" y="' +
    box.y +
    '"/><a:ext cx="' +
    box.cx +
    '" cy="' +
    box.cy +
    '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></p:spPr><p:txBody><a:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:spAutoFit/></a:bodyPr><a:lstStyle/>' +
    paragraphs +
    '</p:txBody></p:sp>'
  );
}
function theme() {
  const fills = '<a:solidFill><a:schemeClr val="phClr"/></a:solidFill>'.repeat(3),
    lines = [9525, 25400, 38100]
      .map(
        (width) =>
          '<a:ln w="' +
          width +
          '"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:prstDash val="solid"/></a:ln>',
      )
      .join(''),
    fontSet = '<a:latin typeface="Arial"/><a:ea typeface="Noto Sans TC"/><a:cs typeface="Arial"/>';
  return (
    XML +
    '<a:theme xmlns:a="' +
    NS.a +
    '" name="PDF export"><a:themeElements><a:clrScheme name="PDF"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="1F497D"/></a:dk2><a:lt2><a:srgbClr val="EEECE1"/></a:lt2>' +
    ['4F81BD', 'C0504D', '9BBB59', '8064A2', '4BACC6', 'F79646']
      .map(
        (value, index) =>
          '<a:accent' + (index + 1) + '><a:srgbClr val="' + value + '"/></a:accent' + (index + 1) + '>',
      )
      .join('') +
    '<a:hlink><a:srgbClr val="0000FF"/></a:hlink><a:folHlink><a:srgbClr val="800080"/></a:folHlink></a:clrScheme><a:fontScheme name="PDF"><a:majorFont>' +
    fontSet +
    '</a:majorFont><a:minorFont>' +
    fontSet +
    '</a:minorFont></a:fontScheme><a:fmtScheme name="PDF"><a:fillStyleLst>' +
    fills +
    '</a:fillStyleLst><a:lnStyleLst>' +
    lines +
    '</a:lnStyleLst><a:effectStyleLst>' +
    '<a:effectStyle><a:effectLst/></a:effectStyle>'.repeat(3) +
    '</a:effectStyleLst><a:bgFillStyleLst>' +
    fills +
    '</a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>'
  );
}
async function pptx(zip, pages, state, context) {
  const width = clamp(integer(pages[0].width * EMU), 914400, 51206400),
    height = clamp(integer(pages[0].height * EMU), 914400, 51206400),
    slides = [],
    relations = [{ id: 'rIdMaster', type: NS.r + '/slideMaster', target: 'slideMasters/slideMaster1.xml' }];
  for (let index = 0; index < pages.length; index++) {
    const page = pages[index],
      scale = Math.min(width / (page.width * EMU), height / (page.height * EMU)),
      fit = { scale, x: (width - page.width * scale * EMU) / 2, y: (height - page.height * scale * EMU) / 2 },
      objects = [],
      rels = [{ id: 'rIdLayout', type: NS.r + '/slideLayout', target: '../slideLayouts/slideLayout1.xml' }];
    let objectId = 2;
    if (
      Math.abs(page.width - pages[0].width) > 0.01 ||
      Math.abs(page.height - pages[0].height) > 0.01 ||
      Math.abs(scale - 1) > 0.001
    )
      state.warningKeys.add('reverse.warnings.pptxPageSizeScaled');
    for (const input of [...page.images].sort(
      (a, b) => Number(Boolean(b.isBackground)) - Number(Boolean(a.isBackground)),
    )) {
      const image = picture(state, input),
        relation = 'rIdImage' + image.id;
      rels.push({ id: relation, type: NS.r + '/image', target: '../media/' + image.name });
      objects.push(pptxPicture(image, relation, objectId++, fit));
    }
    for (const item of page.items) objects.push(pptxText(item, objectId++, fit));
    const id = index + 1;
    slides.push('<p:sldId id="' + (255 + id) + '" r:id="rIdSlide' + id + '"/>');
    relations.push({ id: 'rIdSlide' + id, type: NS.r + '/slide', target: 'slides/slide' + id + '.xml' });
    zip.file(
      'ppt/slides/slide' + id + '.xml',
      XML +
        '<p:sld xmlns:p="' +
        NS.p +
        '" xmlns:a="' +
        NS.a +
        '" xmlns:r="' +
        NS.r +
        '"><p:cSld name="Page ' +
        escape(page.number) +
        '"><p:spTree>' +
        group +
        objects.join('') +
        '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>',
    );
    zip.file('ppt/slides/_rels/slide' + id + '.xml.rels', relationships(rels));
    state.overrides.push({
      part: '/ppt/slides/slide' + id + '.xml',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml',
    });
    progress(context, index + 1, pages.length + 1);
    await tick(context);
  }
  zip.file(
    'ppt/presentation.xml',
    XML +
      '<p:presentation xmlns:p="' +
      NS.p +
      '" xmlns:a="' +
      NS.a +
      '" xmlns:r="' +
      NS.r +
      '"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rIdMaster"/></p:sldMasterIdLst><p:sldIdLst>' +
      slides.join('') +
      '</p:sldIdLst><p:sldSz cx="' +
      width +
      '" cy="' +
      height +
      '" type="custom"/><p:notesSz cx="6858000" cy="9144000"/></p:presentation>',
  );
  zip.file('ppt/_rels/presentation.xml.rels', relationships(relations));
  zip.file(
    'ppt/slideMasters/slideMaster1.xml',
    XML +
      '<p:sldMaster xmlns:p="' +
      NS.p +
      '" xmlns:a="' +
      NS.a +
      '" xmlns:r="' +
      NS.r +
      '"><p:cSld><p:spTree>' +
      group +
      '</p:spTree></p:cSld><p:clrMap accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" bg1="lt1" bg2="lt2" folHlink="folHlink" hlink="hlink" tx1="dk1" tx2="dk2"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rIdLayout"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle/><p:bodyStyle/><p:otherStyle/></p:txStyles></p:sldMaster>',
  );
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    relationships([
      { id: 'rIdLayout', type: NS.r + '/slideLayout', target: '../slideLayouts/slideLayout1.xml' },
      { id: 'rIdTheme', type: NS.r + '/theme', target: '../theme/theme1.xml' },
    ]),
  );
  zip.file(
    'ppt/slideLayouts/slideLayout1.xml',
    XML +
      '<p:sldLayout xmlns:p="' +
      NS.p +
      '" xmlns:a="' +
      NS.a +
      '" xmlns:r="' +
      NS.r +
      '" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree>' +
      group +
      '</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>',
  );
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    relationships([{ id: 'rIdMaster', type: NS.r + '/slideMaster', target: '../slideMasters/slideMaster1.xml' }]),
  );
  zip.file('ppt/theme/theme1.xml', theme());
  state.overrides.push(
    {
      part: '/ppt/presentation.xml',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml',
    },
    {
      part: '/ppt/slideMasters/slideMaster1.xml',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml',
    },
    {
      part: '/ppt/slideLayouts/slideLayout1.xml',
      type: 'application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml',
    },
    { part: '/ppt/theme/theme1.xml', type: 'application/vnd.openxmlformats-officedocument.theme+xml' },
  );
}
function generate(zip, context) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0,
      settled = false;
    const stream = zip.generateInternalStream({
      type: 'uint8array',
      compression: 'DEFLATE',
      compressionOptions: { level: 6 },
    });
    const cleanup = () => context.signal?.removeEventListener('abort', abort);
    const abort = () => {
      if (settled) return;
      settled = true;
      stream.pause();
      cleanup();
      reject(new DOMException('Export cancelled.', 'AbortError'));
    };
    context.signal?.addEventListener('abort', abort, { once: true });
    if (context.signal?.aborted) {
      abort();
      return;
    }
    stream
      .on('data', (chunk) => {
        if (settled) return;
        chunks.push(chunk);
        size += chunk.length;
      })
      .on('error', (error) => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(error);
        }
      })
      .on('end', () => {
        if (settled) return;
        settled = true;
        cleanup();
        const output = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) {
          output.set(chunk, offset);
          offset += chunk.length;
        }
        resolve(output);
      })
      .resume();
  });
}

/** Accepts write(format, model, config) or write({format,pages,...config}). */
export async function write(format, model = {}, config = {}) {
  if (format && typeof format === 'object') {
    const request = format;
    format = request.format;
    model = request;
    config = request;
  }
  if (!MIME[format]) fail('PDF_OFFICE_FORMAT', 'Unsupported editable Office format.');
  if (!globalThis.JSZip) fail('PDF_OFFICE_ZIP_UNAVAILABLE', 'The offline ZIP library has not loaded.');
  const context = { options: config.options || {}, signal: config.signal, onProgress: config.onProgress };
  check(context.signal);
  const pages = normalizePages(model.pages),
    zip = new globalThis.JSZip(),
    state = { media: [], overrides: [], warningKeys: new Set(model.warningKeys || []) };
  common(zip, format, state, { ...(model.metadata || {}), ...(model.title ? { title: model.title } : {}) }, pages);
  if (pages.some((page) => !page.items.length && page.images.length))
    state.warningKeys.add('reverse.warnings.imagePages');
  await { docx, xlsx, pptx }[format](zip, pages, state, context);
  const directory = format === 'docx' ? 'word' : format === 'xlsx' ? 'xl' : 'ppt';
  for (const image of state.media) zip.file(directory + '/media/' + image.name, image.bytes);
  zip.file('[Content_Types].xml', contentTypes(state));
  check(context.signal);
  const bytes = await generate(zip, context);
  check(context.signal);
  progress(context, pages.length + 1, pages.length + 1);
  return {
    bytes,
    mime: MIME[format],
    extension: format,
    warnings: [...(model.warnings || [])],
    warningKeys: [...state.warningKeys],
  };
}
const API = Object.freeze({ write, inferPage, spreadsheetValue });
if (typeof globalThis !== 'undefined') {
  globalThis.PDFOfficeExportWriters = API;
  globalThis.PDFOfficeWriters = API;
}
export default API;
