/* Reads the same locally generated OOXML bytes handed to the download button. */
const previews = new WeakMap();
const relNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const svgNS = 'http://www.w3.org/2000/svg';
const emuPerPoint = 12700;
const elements = (root, name) => Array.from(root?.getElementsByTagNameNS('*', name) || []);
const first = (root, name) => root?.getElementsByTagNameNS('*', name)[0];
const tag = (name) => document.createElement(name);
const svgTag = (name) => document.createElementNS(svgNS, name);
const number = (node, name, fallback = 0) => Number(node?.getAttribute(name) ?? fallback);
const wordAttribute = (node, name) =>
  node?.getAttributeNS('http://schemas.openxmlformats.org/wordprocessingml/2006/main', name);
const literal = (node) =>
  elements(node, 't')
    .map((part) => part.textContent)
    .join('');

function openParts(zip) {
  const xml = async (path) => {
    const entry = zip.file(path);
    if (!entry) throw new Error('Missing generated Office part');
    const value = new DOMParser().parseFromString(await entry.async('string'), 'application/xml');
    if (value.getElementsByTagName('parsererror').length) throw new Error('Invalid generated Office part');
    return value;
  };
  const relationships = async (path) => {
    const folder = path.slice(0, path.lastIndexOf('/') + 1);
    const source = folder + '_rels/' + path.slice(folder.length) + '.rels';
    const result = new Map();
    if (zip.file(source))
      for (const rel of elements(await xml(source), 'Relationship')) {
        if (rel.getAttribute('TargetMode') === 'External') continue;
        const target = new URL(rel.getAttribute('Target'), 'https://package.invalid/' + path);
        if (target.origin === 'https://package.invalid')
          result.set(rel.getAttribute('Id'), target.pathname.slice(1));
      }
    return result;
  };
  const image = async (shape, relations) => {
    const path = relations.get(first(shape, 'blip')?.getAttributeNS(relNS, 'embed'));
    if (!path || !/\.(?:png|jpe?g)$/i.test(path)) return null;
    const content = await zip.file(path).async('base64');
    return 'data:image/' + (/\.png$/i.test(path) ? 'png' : 'jpeg') + ';base64,' + content;
  };
  return { xml, relationships, image };
}

async function readWord(parts) {
  const path = 'word/document.xml',
    doc = await parts.xml(path),
    relations = await parts.relationships(path);
  const sections = [[]];
  for (const block of first(doc, 'body').children) {
    if (block.localName === 'sectPr') continue;
    sections.at(-1).push(block);
    if (first(block, 'sectPr')) sections.push([]);
  }
  async function paragraph(block) {
    const p = tag('p');
    const align = wordAttribute(first(block, 'jc'), 'val');
    if (['center', 'right', 'left', 'both'].includes(align))
      p.style.textAlign = align === 'both' ? 'justify' : align;
    for (const run of elements(block, 'r')) {
      const style = first(run, 'rPr');
      let parent = tag('span');
      p.append(parent);
      const size = Number(wordAttribute(first(style, 'sz'), 'val')) / 2;
      if (size > 0) parent.style.fontSize = size + 'pt';
      const color = wordAttribute(first(style, 'color'), 'val');
      if (/^[a-f0-9]{6}$/i.test(color || '')) parent.style.color = '#' + color;
      for (const [value, name] of [
        ['b', 'strong'],
        ['i', 'em'],
      ]) {
        const property = first(style, value);
        if (property && !['0', 'false', 'off'].includes(wordAttribute(property, 'val'))) {
          const nested = tag(name);
          parent.append(nested);
          parent = nested;
        }
      }
      for (const child of run.children) {
        if (child.localName === 't') parent.append(document.createTextNode(child.textContent));
        else if (child.localName === 'br') parent.append(tag('br'));
        else if (child.localName === 'tab') parent.append(document.createTextNode('\t'));
        else if (child.localName === 'drawing') {
          const url = await parts.image(child, relations);
          if (url) {
            const img = tag('img');
            img.alt = '';
            img.src = url;
            parent.append(img);
          }
        }
      }
    }
    return p;
  }
  return {
    count: sections.length,
    async render(index) {
      const element = tag('article');
      element.className = 'office-document';
      for (const block of sections[index]) {
        if (block.localName === 'p') {
          const p = await paragraph(block);
          if (p.textContent || p.querySelector('img,br')) element.append(p);
        } else if (block.localName === 'tbl') {
          const table = tag('table');
          for (const row of elements(block, 'tr')) {
            const tr = table.insertRow();
            for (const cell of elements(row, 'tc')) {
              const td = tr.insertCell();
              for (const line of elements(cell, 'p')) td.append(await paragraph(line));
            }
          }
          element.append(table);
        }
      }
      return { element };
    },
  };
}

const cellColumn = (ref) =>
  Array.from(ref.match(/^[A-Z]+/)[0]).reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
function columnLabel(index) {
  let label = '';
  for (; index > 0; index = Math.floor((index - 1) / 26))
    label = String.fromCharCode(65 + ((index - 1) % 26)) + label;
  return label;
}
function excelText(value) {
  return value.replace(/_x([0-9a-f]{4})_/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}
async function readWorkbook(parts) {
  const path = 'xl/workbook.xml',
    sheets = elements(await parts.xml(path), 'sheet'),
    rels = await parts.relationships(path);
  const styles = await parts.xml('xl/styles.xml');
  const numFormats = new Map(
    elements(styles, 'numFmt').map((node) => [node.getAttribute('numFmtId'), node.getAttribute('formatCode')]),
  );
  const formats = elements(first(styles, 'cellXfs'), 'xf').map((node) =>
    numFormats.get(node.getAttribute('numFmtId')),
  );
  function display(cell) {
    const type = cell.getAttribute('t'),
      value = first(cell, 'v')?.textContent || '';
    if (type === 'inlineStr') return excelText(literal(cell));
    if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
    const decimals = /^0\.(0{1,15})$/.exec(formats[number(cell, 's')] || '');
    return decimals && Number.isFinite(Number(value)) ? Number(value).toFixed(decimals[1].length) : value;
  }
  return {
    count: sheets.length,
    async render(index) {
      const sheet = sheets[index],
        name = sheet.getAttribute('name');
      const part = rels.get(sheet.getAttributeNS(relNS, 'id')),
        doc = await parts.xml(part);
      const element = tag('div');
      element.className = 'office-worksheet';
      const table = tag('table');
      table.setAttribute('aria-label', name);
      const rows = elements(first(doc, 'sheetData'), 'row');
      let lastCol = 0;
      for (const row of rows)
        for (const cell of elements(row, 'c')) lastCol = Math.max(lastCol, cellColumn(cell.getAttribute('r')));
      if (lastCol) {
        const tr = table.createTHead().insertRow();
        tr.append(tag('th'));
        for (let i = 1; i <= lastCol; i++) {
          const th = tag('th');
          th.scope = 'col';
          th.textContent = columnLabel(i);
          tr.append(th);
        }
        const body = table.createTBody();
        for (const row of rows) {
          const line = body.insertRow(),
            th = tag('th');
          th.scope = 'row';
          th.textContent = row.getAttribute('r');
          line.append(th);
          let next = 1;
          for (const cell of elements(row, 'c')) {
            const col = cellColumn(cell.getAttribute('r'));
            if (col > next) {
              const gap = line.insertCell();
              gap.colSpan = col - next;
            }
            const td = line.insertCell();
            td.dataset.ref = cell.getAttribute('r');
            td.textContent = display(cell);
            next = col + 1;
          }
        }
        element.append(table);
      }
      const drawing = first(doc, 'drawing');
      if (drawing) {
        const sheetRelations = await parts.relationships(part),
          drawingPath = sheetRelations.get(drawing.getAttributeNS(relNS, 'id'));
        const drawings = await parts.xml(drawingPath),
          media = await parts.relationships(drawingPath);
        for (const picture of elements(drawings, 'pic')) {
          const url = await parts.image(picture, media);
          if (url) {
            const img = tag('img');
            img.alt = '';
            img.src = url;
            element.append(img);
          }
        }
      }
      return { element, name };
    },
  };
}

async function readPresentation(parts) {
  const path = 'ppt/presentation.xml',
    doc = await parts.xml(path),
    rels = await parts.relationships(path);
  const slides = elements(doc, 'sldId'),
    size = first(doc, 'sldSz');
  const width = number(size, 'cx') / emuPerPoint,
    height = number(size, 'cy') / emuPerPoint;
  return {
    count: slides.length,
    async render(index) {
      const path = rels.get(slides[index].getAttributeNS(relNS, 'id'));
      const slide = await parts.xml(path),
        media = await parts.relationships(path);
      const element = svgTag('svg');
      element.setAttribute('viewBox', `0 0 ${width} ${height}`);
      element.classList.add('office-slide');
      for (const shape of first(slide, 'spTree').children) {
        const xf = first(first(shape, 'spPr'), 'xfrm');
        if (!xf) continue;
        const origin = first(xf, 'off'),
          extent = first(xf, 'ext');
        const x = number(origin, 'x') / emuPerPoint,
          y = number(origin, 'y') / emuPerPoint;
        const w = number(extent, 'cx') / emuPerPoint,
          h = number(extent, 'cy') / emuPerPoint;
        const group = svgTag('g'),
          angle = number(xf, 'rot') / 60000;
        if (angle) group.setAttribute('transform', `rotate(${angle} ${x + w / 2} ${y + h / 2})`);
        if (shape.localName === 'pic') {
          const url = await parts.image(shape, media);
          if (!url) continue;
          const img = svgTag('image');
          for (const [key, value] of Object.entries({
            x,
            y,
            width: w,
            height: h,
            href: url,
            preserveAspectRatio: 'none',
          }))
            img.setAttribute(key, value);
          group.append(img);
        } else if (shape.localName === 'sp') {
          const box = first(shape, 'txBody');
          if (!box) continue;
          let lineTop = y;
          for (const p of elements(box, 'p')) {
            const text = svgTag('text');
            text.setAttribute('x', x);
            text.setAttribute('xml:space', 'preserve');
            let lineSize = 0;
            for (const run of elements(p, 'r')) {
              const style = first(run, 'rPr'),
                span = svgTag('tspan'),
                fontSize = number(style, 'sz', 1200) / 100;
              lineSize = Math.max(lineSize, fontSize);
              span.setAttribute('font-size', fontSize);
              span.setAttribute('font-family', first(style, 'latin')?.getAttribute('typeface') || 'sans-serif');
              if (style?.getAttribute('b') === '1') span.setAttribute('font-weight', 'bold');
              if (style?.getAttribute('i') === '1') span.setAttribute('font-style', 'italic');
              const color = first(style, 'srgbClr')?.getAttribute('val');
              span.setAttribute('fill', /^[a-f0-9]{6}$/i.test(color) ? '#' + color : '#171717');
              span.textContent = literal(run);
              text.append(span);
            }
            text.setAttribute('y', lineTop + lineSize);
            lineTop += lineSize * 1.2;
            group.append(text);
          }
        }
        if (group.hasChildNodes()) element.append(group);
      }
      return { element };
    },
  };
}

export function readOfficePreview(result, format) {
  if (!previews.has(result)) {
    const read = { docx: readWord, xlsx: readWorkbook, pptx: readPresentation }[format];
    previews.set(
      result,
      window.JSZip.loadAsync(result.bytes).then((zip) => read(openParts(zip))),
    );
  }
  return previews.get(result);
}
