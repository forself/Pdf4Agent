/* Reads the same locally generated OOXML bytes handed to the download button. */
import { showValue } from './office-export-values.js';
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

const wordOn = (style, name) => {
  const property = first(style, name);
  return property && !['0', 'false', 'off', 'none'].includes(wordAttribute(property, 'val'));
};
const childNamed = (node, name) => Array.from(node?.children || []).find((child) => child.localName === name);
const hexColor = (value) => (/^[a-f0-9]{6}$/i.test(value || '') ? '#' + value : '');

/** Grouped shapes, pictures and labels of one drawing as SVG. */
async function wordDrawing(parts, drawing, relations) {
  const graphic = first(drawing, 'graphicData'),
    shapes = elements(graphic, 'wsp'),
    pictures = elements(graphic, 'pic'),
    extent = first(drawing, 'extent'),
    width = number(extent, 'cx') / emuPerPoint,
    height = number(extent, 'cy') / emuPerPoint;
  if (!shapes.length && pictures.length === 1) {
    const url = await parts.image(pictures[0], relations);
    if (!url) return null;
    const img = tag('img');
    img.alt = '';
    img.src = url;
    img.style.maxWidth = '100%';
    img.style.width = width + 'pt';
    return img;
  }
  const svg = svgTag('svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.style.maxWidth = '100%';
  svg.style.width = width + 'pt';
  for (const node of [...shapes, ...pictures].sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1))) {
    const box = first(node, 'xfrm'),
      x = number(first(box, 'off'), 'x') / emuPerPoint,
      y = number(first(box, 'off'), 'y') / emuPerPoint,
      w = number(first(box, 'ext'), 'cx') / emuPerPoint,
      h = number(first(box, 'ext'), 'cy') / emuPerPoint,
      turn = number(box, 'rot') / 60000,
      group = svgTag('g');
    if (turn) group.setAttribute('transform', `rotate(${turn} ${x + w / 2} ${y + h / 2})`);
    if (node.localName === 'pic') {
      const url = await parts.image(node, relations);
      if (!url) continue;
      const img = svgTag('image');
      for (const [key, value] of Object.entries({ x, y, width: w, height: h, href: url, preserveAspectRatio: 'none' })) img.setAttribute(key, value);
      group.append(img);
    } else if (first(node, 'txbxContent')) {
      const text = svgTag('text'),
        style = first(node, 'rPr'),
        size = Number(wordAttribute(first(style, 'sz'), 'val')) / 2 || h / 1.3;
      for (const [key, value] of Object.entries({ x: x + w / 2, y: y + h / 2, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': size, fill: hexColor(wordAttribute(first(style, 'color'), 'val')) || '#171717' })) text.setAttribute(key, value);
      text.textContent = literal(node);
      group.append(text);
    } else {
      const outline = first(node, 'path');
      if (!outline) continue;
      const spots = (command) => elements(command, 'pt').map((point) => `${x + number(point, 'x') / emuPerPoint} ${y + number(point, 'y') / emuPerPoint}`).join(' '),
        letters = { moveTo: 'M', lnTo: 'L', cubicBezTo: 'C', quadBezTo: 'Q' },
        path = svgTag('path'),
        properties = first(node, 'spPr'),
        line = childNamed(properties, 'ln');
      path.setAttribute('d', Array.from(outline.children).map((command) => (command.localName === 'close' ? 'Z' : letters[command.localName] + spots(command))).join(' '));
      path.setAttribute('fill', hexColor(first(childNamed(properties, 'solidFill'), 'srgbClr')?.getAttribute('val')) || 'none');
      path.setAttribute('stroke', hexColor(first(childNamed(line, 'solidFill'), 'srgbClr')?.getAttribute('val')) || 'none');
      path.setAttribute('stroke-width', number(line, 'w') / emuPerPoint);
      group.append(path);
    }
    svg.append(group);
  }
  return svg.hasChildNodes() ? svg : null;
}

async function readWord(parts) {
  const path = 'word/document.xml',
    doc = await parts.xml(path),
    relations = await parts.relationships(path),
    styles = await parts.xml('word/styles.xml');
  const named = new Map(elements(styles, 'style').map((style) => [wordAttribute(style, 'styleId'), childNamed(style, 'rPr')])),
    normal = first(first(styles, 'rPrDefault'), 'rPr'),
    lists = new Map();
  if (relations.size && [...relations.values()].includes('word/numbering.xml')) {
    const numbering = await parts.xml('word/numbering.xml'),
      kinds = new Map(elements(numbering, 'abstractNum').map((node) => [wordAttribute(node, 'abstractNumId'), node]));
    for (const node of elements(numbering, 'num')) {
      const kind = kinds.get(wordAttribute(first(node, 'abstractNumId'), 'val'));
      lists.set(wordAttribute(node, 'numId'), {
        format: wordAttribute(first(kind, 'numFmt'), 'val'),
        text: wordAttribute(first(kind, 'lvlText'), 'val') || '',
        next: Number(wordAttribute(first(kind, 'start'), 'val')) || 1,
      });
    }
  }
  const chinese = (value) => {
    const digits = ' 一二三四五六七八九';
    return value < 10 ? digits[value] : (value < 20 ? '' : digits[Math.floor(value / 10)]) + '十' + (value % 10 ? digits[value % 10] : '');
  };
  // Numbers depend on every earlier item, so settle them in document order.
  const markers = new Map();
  for (const block of elements(doc, 'p')) {
    const list = lists.get(wordAttribute(first(childNamed(block, 'pPr'), 'numId'), 'val'));
    if (!list) continue;
    const value = list.format === 'bullet' ? 0 : list.next++;
    const label =
      list.format === 'taiwaneseCountingThousand' ? chinese(value)
        : list.format === 'lowerLetter' ? String.fromCharCode(96 + value)
          : list.format === 'upperLetter' ? String.fromCharCode(64 + value)
            : list.format === 'decimalEnclosedCircle' ? String.fromCharCode(0x245f + value) : String(value);
    markers.set(block, list.text.replace('%1', label));
  }
  // The file marks where each source page began. A paragraph or table that runs
  // on across pages is shown in parts, one on each page.
  const pages = [[]],
    isMark = (node) => !!first(node, 'lastRenderedPageBreak'),
    hasText = (node) => elements(node, 't').some((text) => text.textContent) || !!first(node, 'drawing');
  function divide(block) {
    const kind = block.localName === 'tbl' ? 'tr' : 'r',
      parts = Array.from(block.children).filter((node) => node.localName === kind);
    let current = block,
      filled = false;
    const start = () => {
      pages.push([]);
      if (!filled) return;
      const next = block.cloneNode(false);
      for (const node of block.children) {
        if (!['pPr', 'tblPr', 'tblGrid'].includes(node.localName)) continue;
        const copy = node.cloneNode(true);
        // Only the first part carries the list number and the opening indent.
        if (node.localName === 'pPr') {
          childNamed(copy, 'numPr')?.remove();
          for (const side of ['hanging', 'firstLine']) childNamed(copy, 'ind')?.removeAttribute('w:' + side);
        }
        next.append(copy);
      }
      current = next;
      filled = false;
    };
    const place = () => {
      if (pages.at(-1).at(-1) !== current) pages.at(-1).push(current);
    };
    for (const part of parts) {
      const mark = first(part, 'lastRenderedPageBreak'),
        // A row that itself runs on stays where it begins.
        late = mark && elements(part, 't').some((text) => text.textContent && text.compareDocumentPosition(mark) & 4);
      if (mark && !late) start();
      if (current !== block) current.append(part);
      if (hasText(part)) {
        filled = true;
        place();
      }
      if (late) start();
    }
    if (!filled) place();
  }
  for (const block of Array.from(first(doc, 'body').children)) {
    if (block.localName === 'sectPr') continue;
    if (isMark(block)) divide(block);
    else pages.at(-1).push(block);
  }
  const visible = (block) => elements(block, 't').some((text) => text.textContent.trim()) || first(block, 'drawing');
  const sections = pages.filter((blocks) => blocks.some(visible));
  if (!sections.length) sections.push([]);
  async function paragraph(block) {
    const settings = childNamed(block, 'pPr'),
      styleId = wordAttribute(childNamed(settings, 'pStyle'), 'val'),
      level = /^Heading([1-6])$/.exec(styleId || '')?.[1],
      p = tag(level ? 'h' + Math.min(6, Number(level) + 2) : 'p'),
      base = named.get(styleId);
    const align = wordAttribute(childNamed(settings, 'jc'), 'val');
    if (['center', 'right', 'left', 'both'].includes(align)) p.style.textAlign = align === 'both' ? 'justify' : align;
    const indent = childNamed(settings, 'ind'),
      left = Number(wordAttribute(indent, 'left')) / 20 || 0,
      hanging = Number(wordAttribute(indent, 'hanging')) / 20 || 0,
      opening = Number(wordAttribute(indent, 'firstLine')) / 20 || 0;
    if (left) p.style.marginInlineStart = Math.min(left, 200) + 'pt';
    if (hanging || opening) p.style.textIndent = (opening || -hanging) + 'pt';
    if (markers.has(block)) p.append(document.createTextNode(markers.get(block) + ' '));
    // Labels inside drawings belong to the drawing, not to the paragraph.
    const runs = elements(block, 'r').filter((run) => {
      for (let node = run.parentNode; node && node !== block; node = node.parentNode) if (node.localName === 'txbxContent') return false;
      return true;
    });
    for (const run of runs) {
      const style = childNamed(run, 'rPr'),
        read = (name) => childNamed(style, name) || childNamed(base, name) || childNamed(normal, name);
      let parent = tag('span');
      p.append(parent);
      const size = Number(wordAttribute(read('sz'), 'val')) / 2;
      if (size > 0) parent.style.fontSize = size + 'pt';
      const color = hexColor(wordAttribute(read('color'), 'val'));
      if (color && color !== '#000000') parent.style.color = color;
      const shade = hexColor(wordAttribute(childNamed(style, 'shd'), 'fill'));
      if (shade) parent.style.backgroundColor = shade;
      const raised = wordAttribute(childNamed(style, 'vertAlign'), 'val');
      const marks = [
        [childNamed(style, 'b') ? wordOn(style, 'b') : wordOn(base, 'b'), 'strong'],
        [childNamed(style, 'i') ? wordOn(style, 'i') : wordOn(base, 'i'), 'em'],
        [wordOn(style, 'u'), 'u'],
        [wordOn(style, 'strike'), 's'],
        [raised === 'superscript', 'sup'],
        [raised === 'subscript', 'sub'],
      ];
      for (const [on, name] of marks)
        if (on) {
          const nested = tag(name);
          parent.append(nested);
          parent = nested;
        }
      for (const child of run.children) {
        if (child.localName === 't') parent.append(document.createTextNode(child.textContent));
        else if (child.localName === 'br' && !['column', 'page'].includes(wordAttribute(child, 'type'))) parent.append(tag('br'));
        else if (child.localName === 'tab') parent.append(document.createTextNode('\t'));
        else if (child.localName === 'drawing' || child.localName === 'AlternateContent')
          for (const drawing of child.localName === 'drawing' ? [child] : elements(child, 'drawing')) {
            const figure = await wordDrawing(parts, drawing, relations);
            // Page backgrounds would cover the reading view.
            if (figure && first(drawing, 'anchor')?.getAttribute('behindDoc') !== '1') parent.append(figure);
          }
      }
    }
    return p;
  }
  async function wordTable(block) {
    const table = tag('table'),
      open = new Map();
    for (const row of Array.from(block.children).filter((node) => node.localName === 'tr')) {
      const tr = table.insertRow();
      let column = 0;
      for (const cell of Array.from(row.children).filter((node) => node.localName === 'tc')) {
        const settings = childNamed(cell, 'tcPr'),
          span = Number(wordAttribute(childNamed(settings, 'gridSpan'), 'val')) || 1,
          merge = childNamed(settings, 'vMerge');
        if (merge && wordAttribute(merge, 'val') !== 'restart' && open.has(column)) open.get(column).rowSpan++;
        else {
          const td = tr.insertCell();
          td.colSpan = span;
          if (merge) open.set(column, td);
          else open.delete(column);
          const shade = hexColor(wordAttribute(childNamed(settings, 'shd'), 'fill'));
          if (shade) td.style.backgroundColor = shade;
          for (const edge of childNamed(settings, 'tcBorders')?.children || [])
            if (wordAttribute(edge, 'val') === 'nil') td.style['border' + edge.localName[0].toUpperCase() + edge.localName.slice(1) + 'Style'] = 'none';
          for (const child of cell.children) {
            if (child.localName === 'p') {
              const p = await paragraph(child);
              if (p.textContent || p.querySelector('img,svg')) td.append(p);
            } else if (child.localName === 'tbl') td.append(await wordTable(child));
          }
        }
        column += span;
      }
    }
    return table;
  }
  return {
    count: sections.length,
    async render(index) {
      const element = tag('article');
      element.className = 'office-document';
      for (const block of sections[index]) {
        if (block.localName === 'p') {
          const p = await paragraph(block);
          if (p.textContent || p.querySelector('img,br,svg')) element.append(p);
        } else if (block.localName === 'tbl') element.append(await wordTable(block));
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
  const records = elements(first(styles, 'cellXfs'), 'xf').map((node) => ({
    format: numFormats.get(node.getAttribute('numFmtId')),
    align: first(node, 'alignment')?.getAttribute('horizontal'),
  }));
  function display(cell) {
    const type = cell.getAttribute('t'),
      value = first(cell, 'v')?.textContent || '';
    if (type === 'inlineStr') return excelText(literal(cell));
    if (type === 'b') return value === '1' ? 'TRUE' : 'FALSE';
    return value === '' ? '' : showValue(value, records[number(cell, 's')]?.format);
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
      // The first cell of a merged block stands for all of it.
      const merged = new Map(),
        covered = new Set();
      for (const block of elements(doc, 'mergeCell')) {
        const [from, to] = block.getAttribute('ref').split(':'),
          line = (ref) => Number(/\d+$/.exec(ref)[0]),
          size = { rows: line(to) - line(from) + 1, columns: cellColumn(to) - cellColumn(from) + 1 };
        merged.set(from, size);
        for (let row = 0; row < size.rows; row++)
          for (let column = 0; column < size.columns; column++) if (row || column) covered.add(columnLabel(cellColumn(from) + column) + (line(from) + row));
      }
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
            const ref = cell.getAttribute('r'),
              col = cellColumn(ref);
            if (col > next) {
              const gap = line.insertCell();
              gap.colSpan = col - next;
            }
            next = col + 1;
            if (covered.has(ref)) continue;
            const td = line.insertCell(),
              block = merged.get(ref),
              { align } = records[number(cell, 's')] || {};
            if (block) {
              td.colSpan = block.columns;
              td.rowSpan = block.rows;
            }
            if (align === 'right' || align === 'center') td.style.textAlign = align;
            const value = first(cell, 'v');
            if (!value && !first(cell, 'is')) continue;
            td.dataset.ref = ref;
            if (value) td.dataset.value = value.textContent;
            td.textContent = display(cell);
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
