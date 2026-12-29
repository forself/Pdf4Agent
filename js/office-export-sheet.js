/* Lays one analysed PDF page out as a worksheet: tables keep their rows,
 * columns, spans, rulings and shading, other text gets rows of its own.
 * Pure functions only. Sizes are points. */
import { layoutDocument, lineJoin, buildLines, spaced, fragments, right, bottom, CJK } from './office-word-layout.js';
import { cutItem } from './office-word-graphics.js';
import { families } from './office-word-writer.js';
import { columnHints, readValue } from './office-export-values.js';

const RAISED = { superscript: '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻', subscript: '₀₁₂₃₄₅₆₇₈₉₊₋' };
const sum = (list) => list.reduce((total, value) => total + value, 0),
  // A hyphen that only marked a line end may go. Everything else has to stay.
  solid = (text) => text.replace(/[\s\u00ad-]/g, '').length;
const luminance = (color) => [0.2126, 0.7152, 0.0722].reduce((total, share, index) => total + (share * parseInt(color.slice(index * 2, index * 2 + 2), 16)) / 255, 0);
/** A raised 2 after 1,234 is a note. As a plain digit it would change the number. */
function itemText(item) {
  if (item.figure) return figureLines(item.figure).map(lineText).join(' ');
  return item.raise ? item.text.replace(/[0-9+-]/g, (char) => RAISED[item.raise]['0123456789+-'.indexOf(char)]) : item.text;
}
const lineText = (line) => line.items.map((item, index) => (index && (item.figure || line.items[index - 1].figure || spaced(line.items[index - 1], item)) ? ' ' : '') + itemText(item)).join('');
const figureLines = (figure) => buildLines((figure.items || []).filter((item) => item.text).map((item) => ({ ...item, rotation: 0 })));
function joined(lines, words) {
  let text = '';
  for (const line of lines) {
    const next = lineText(line),
      join = text ? lineJoin(text, next, words) : '';
    text = (join === 'soft' ? text.trimEnd().slice(0, -1) : text + join) + next;
  }
  return text.trim();
}
/** The look of most of the text. A cell has one font. */
function lookOf(items, shade) {
  const list = items.flatMap((item) => (item.figure ? item.figure.items || [] : [item])).filter((item) => item.text),
    pick = (read) => {
      const totals = new Map();
      for (const item of list) totals.set(read(item), (totals.get(read(item)) || 0) + solid(item.text));
      return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0];
    };
  if (!list.length) return { shade };
  const asian = list.some((item) => CJK.test(item.text)),
    fill = shade || pick((item) => item.shade || '') || null,
    color = String(pick((item) => item.color || '000000')).replace('#', '');
  return {
    shade: fill,
    // White words on artwork that a worksheet does not show would vanish.
    color: !fill && /^[0-9a-f]{6}$/i.test(color) && luminance(color) > 0.82 ? '000000' : color,
    bold: pick((item) => !!item.bold),
    italic: pick((item) => !!item.italic),
    underline: pick((item) => !!item.underline),
    strike: pick((item) => !!item.strike),
    fontSize: Math.round(pick((item) => item.fontSize) * 2) / 2,
    fontFamily: families(list.find((item) => !asian || CJK.test(item.text)))[asian ? 'asian' : 'latin'],
  };
}
/** Width of a text in points, near enough for column widths and wrapping. */
const wide = (text, size) => sum([...text].map((char) => (CJK.test(char) ? 1 : /[ilj.,:;'|! ]/.test(char) ? 0.3 : /[A-Zmw%@]/.test(char) ? 0.72 : 0.56))) * size;

/** Rows and columns that hold nothing but the gap of a double ruling. */
function withoutSlivers(table) {
  const drop = (edges, at, span) => {
    const gone = edges.slice(1).map((edge, index) => edge - edges[index] < 4 && !table.cells.some((cell) => cell[at] === index && cell[span] === 1 && (cell.items.length || cell.blocks?.length)));
    if (!gone.includes(true) || !gone.includes(false)) return edges;
    const before = (index) => gone.slice(0, index).filter((value) => !value).length;
    for (const cell of table.cells) {
      const start = before(cell[at]),
        end = before(cell[at] + cell[span]);
      cell[at] = start;
      cell[span] = end - start;
    }
    table.cells = table.cells.filter((cell) => cell[span] > 0);
    return [...edges.slice(0, -1).filter((_, index) => !gone[index]), edges.at(-1)];
  };
  table.xs = drop(table.xs, 'column', 'columnSpan');
  table.ys = drop(table.ys, 'row', 'rowSpan');
  return table;
}

const blocksOf = (entry) => entry.parts.flatMap((part) => part.columns.flatMap((column) => column.blocks));
/** Two cells that nearly touch can reach us as one text. They part where other
 * lines start or end a cell as well. */
function partCells(items) {
  const starts = new Map(),
    ends = new Map(),
    base = (item) => (item.baseline ? item.baseline[1] : item.y + item.height * 0.8),
    vote = (map, x, line) => {
      for (const key of [-1, 0, 1]) map.set(Math.round(x) + key, (map.get(Math.round(x) + key) || new Set()).add(line));
    },
    // Text that sets every word by position tells nothing about cells.
    leaps = (item) => (item.leaps?.length && (item.leaps.length <= 3 || item.text.trim().split(/\s+/).length > item.leaps.length + 2) ? item.leaps : []);
  const level = items.filter((item) => item.text.trim() && !(Math.abs(item.rotation || 0) > 3)).sort((a, b) => base(a) - base(b) || a.x - b.x);
  if (!level.some((item) => leaps(item).length)) return items;
  const lines = [];
  for (const item of level) {
    const line = lines.at(-1);
    if (line && Math.abs(base(item) - base(line[0])) < item.fontSize * 0.25) line.push(item);
    else lines.push([item]);
  }
  lines.forEach((line, row) => {
    line.sort((a, b) => a.x - b.x);
    line.forEach((item, index) => {
      if (!index || item.x - right(line[index - 1]) > 6) vote(starts, item.x, row);
      if (index === line.length - 1 || line[index + 1].x - right(item) > 6) vote(ends, right(item), row);
      for (const x of leaps(item)) {
        vote(starts, item.x + x, row);
        vote(ends, item.x + (item.charX?.findLast((value, at) => value < x - 0.01 && item.text[at - 1]?.trim()) ?? x), row);
      }
    });
  });
  return items.flatMap((item) => {
    const cuts = [];
    for (const x of leaps(item)) {
      const at = item.charX.findIndex((value) => Math.abs(value - x) < 0.01),
        stop = item.charX.findLast((value, index) => value < x - 0.01 && item.text[index - 1]?.trim()) ?? x;
      if (at > 0 && ((starts.get(Math.round(item.x + x))?.size || 0) >= 3 || (ends.get(Math.round(item.x + stop))?.size || 0) >= 3)) cuts.push(at);
    }
    if (!cuts.length) return [item];
    return [0, ...cuts].map((from, index, list) => {
      const to = list[index + 1] ?? item.text.length;
      return { ...cutItem(item, from, from + item.text.slice(from, to).trimEnd().length), cell: index > 0 };
    });
  });
}
/** Loose rules between the rows of a table without a grid, such as the one
 * above a total. */
function ruleRows(table, paths) {
  for (const path of paths) {
    const [x0, y0, x1, y1] = path.box,
      y = (y0 + y1) / 2,
      color = path.stroke || path.fill;
    if (!color || color === 'FFFFFF' || y1 - y0 > 3 || x1 - x0 < 12 || y < table.y - 4 || y > bottom(table) + 4 || path.commands.some(([type]) => type === 'C')) continue;
    const at = table.ys.reduce((best, edge, index) => (Math.abs(edge - y) < Math.abs(table.ys[best] - y) ? index : best), 0);
    if (Math.abs(table.ys[at] - y) > 8) continue;
    // An underline touches its words. A cell border keeps clear of them.
    if (table.items.some((item) => item.underline && y > item.base && y < item.base + item.fontSize * 0.28 && item.x < x1 && right(item) > x0)) continue;
    for (const cell of table.cells) {
      const side = cell.row === at ? 'top' : cell.row + cell.rowSpan === at ? 'bottom' : null,
        from = table.xs[cell.column],
        to = table.xs[cell.column + cell.columnSpan];
      if (side && !cell.borders?.[side] && Math.min(x1, to) - Math.max(x0, from) > (to - from) * 0.5) cell.borders = { ...cell.borders, [side]: { color, width: path.stroke ? path.width : y1 - y0, dash: path.dash } };
    }
  }
}
/** The colour of a single cell without rulings looks like a coloured box round
 * a few words. On a line with other words it belongs to the cell. */
function shadeCells(page, entry) {
  const grids = blocksOf(entry).filter((block) => block.grid),
    done = new Set(),
    shades = new Map();
  for (const path of page.paths || []) {
    const [x0, y0, x1, y1] = path.box,
      points = path.commands.filter(([type]) => type !== 'Z');
    if (!path.fill || path.fill === 'FFFFFF' || path.stroke || x1 - x0 > page.width * 0.94) continue;
    if (points.some(([type, x, y]) => (type !== 'M' && type !== 'L') || Math.min(x - x0, x1 - x) > 0.5 || Math.min(y - y0, y1 - y) > 0.5)) continue;
    if (grids.some((table) => (x0 + x1) / 2 > table.x && (x0 + x1) / 2 < right(table) && (y0 + y1) / 2 > table.y && (y0 + y1) / 2 < bottom(table))) continue;
    const base = (item) => (item.baseline ? item.baseline[1] : item.y + item.height * 0.8),
      own = page.items.filter((item) => item.text.trim() && !(Math.abs(item.rotation || 0) > 3) && item.x + item.width / 2 > x0 && item.x + item.width / 2 < x1 && base(item) > y0 && base(item) < y1 + 1);
    if (!own.length || y1 - y0 > own[0].fontSize * 2.6 || own.some((item) => Math.abs(base(item) - base(own[0])) > item.fontSize * 0.4 || item.x < x0 - 2 || right(item) > x1 + 2)) continue;
    if (!page.items.some((item) => !own.includes(item) && item.text.trim() && Math.abs(base(item) - base(own[0])) < 2)) continue;
    done.add(path);
    for (const item of own) shades.set(item, path.fill);
  }
  return done.size ? { ...page, paths: page.paths.filter((path) => !done.has(path)), items: page.items.map((item) => (shades.has(item) ? { ...item, shade: shades.get(item) } : item)) } : null;
}

/** page: { items, paths, width, height }. inferPage places words that stand
 * apart outside a table. Returns null when a word would get lost. */
export function sheetGrid(page, inferPage) {
  page = { ...page, items: partCells(page.items) };
  let layout = layoutDocument([{ ...page, images: [] }], { sheet: true });
  const shaded = shadeCells(page, layout.pages[0]);
  if (shaded) layout = layoutDocument([{ ...shaded, images: [] }], { sheet: true });
  const { words } = layout,
    [entry] = layout.pages,
    cells = [],
    rows = [],
    widths = [],
    strips = [],
    outlines = [],
    notes = { figures: false };
  let expected = 0;
  const put = (cell) => {
    const entry = { rowSpan: 1, columnSpan: 1, ...cell };
    cells.push(entry);
    return entry;
  };
  /** A run of blocks from top to bottom. Returns the first free row. */
  function stack(blocks, startRow, startColumn, area) {
    let row = startRow;
    const tables = blocks.filter((block) => block.kind === 'table' && !block.frame),
      main = tables.length ? [...tables].sort((a, b) => b.cells.length - a.cells.length)[0] : null,
      texts = [];
    let span = Math.max(1, area.span || 1, ...tables.map((table) => table.xs.length - 1));
    const size = (column, width, own) => {
      const at = startColumn + column,
        known = widths[at];
      if (!known || own > known.weight) widths[at] = { width, weight: own };
    };
    const rowHeight = (at, height) => (rows[at] = { height: Math.max(rows[at]?.height || 0, height) });
    let previous = null;
    for (let index = 0; index < blocks.length; index++) {
      const block = blocks[index];
      // An empty row keeps a table apart from other tables and loose text.
      if (previous && (block.kind === 'table' || previous.kind === 'table') && (block.kind === previous.kind || block.y - bottom(previous) > 5)) rowHeight(row++, Math.min(16, Math.max(6, block.y - bottom(previous))));
      if (block.kind === 'table' && block.frame) {
        // One framed box: its words read as text on a shaded ground.
        const [cell] = block.cells,
          from = row,
          // The box covers the table columns that it stands over, or all of them.
          edge = (x) => (main ? main.xs.findIndex((own) => Math.abs(own - x) < 6) : -1),
          [first, last] = [edge(block.x), edge(right(block))],
          place = first >= 0 && last > first ? { column: startColumn + first, span: last - first } : { column: startColumn, span: 0 };
        row = stack((cell.blocks || []).map((own) => ({ ...own, shade: cell.shade })), row, place.column, { ...block, left: block.x, right: right(block), span: place.span, whole: area.whole && !place.span, framed: true });
        if (row === from + 1) rowHeight(from, Math.min(60, block.height));
        if (row > from && Object.values(cell.borders || {}).some(Boolean)) outlines.push({ from, to: row, column: place.column, end: () => place.column + (place.span || span), whole: area.whole && !place.span, borders: cell.borders, shade: cell.shade });
        previous = block;
      } else if (block.kind === 'table') {
        // Tables next to each other on the page stay next to each other.
        const top = row,
          run = [block];
        for (let next; (next = blocks[index + 1])?.kind === 'table' && !next.frame && run.every((own) => next.x > right(own) - 2 || right(next) < own.x + 2) && run.some((own) => Math.min(bottom(next), bottom(own)) - Math.max(next.y, own.y) > Math.min(next.height, own.height) * 0.5); index++) run.push(next);
        run.sort((a, b) => a.x - b.x);
        const high = [...run].sort((a, b) => a.y - b.y)[0],
          // A table that starts lower keeps the row it starts beside.
          lower = run.map((own) => Math.max(0, high.ys.findIndex((y) => Math.abs(y - own.y) < 4)));
        let end = 0;
        run.forEach((own, at) => {
          const under = at ? main.xs.findIndex((x) => Math.abs(x - own.x) < 8) : 0,
            left = startColumn + (at ? (under > end ? under : end + 1) : 0);
          row = Math.max(row, table(withoutSlivers(own), top + lower[at], left));
          end = left - startColumn + own.xs.length - 1;
          span = Math.max(span, end);
          previous = !previous || bottom(own) > bottom(previous) ? own : previous;
        });
      } else if (block.kind === 'p') {
        const run = [block];
        if (block.lines.some((line) => line.tabbed)) while (blocks[index + 1]?.kind === 'p' && blocks[index + 1].lines.some((line) => line.tabbed)) run.push(blocks[++index]);
        const lines = run.flatMap((own) => own.lines);
        if (lines.some((line) => line.tabbed)) {
          const from = cells.length;
          row = apart(lines, row, startColumn, nearest(blocks, index), size, rowHeight);
          span = Math.max(span, ...cells.slice(from).map((cell) => cell.column - startColumn + 1));
        }
        else {
          const text = joined(block.lines, words),
            look = lookOf(block.lines.flatMap((line) => line.items), block.shade),
            long = block.lines.length > 1;
          expected += textLength(block.lines);
          const over = block.align === 'left' && !area.framed && !block.marker && above(block, ground(blocks, index));
          if (span === 1) size(0, Math.max(widths[startColumn]?.width || 0, area.right - area.left), 0.5);
          const cell = put({ row, column: startColumn, text, ...look, align: over || (block.align === 'both' ? 'left' : block.align), wrap: long, extent: long ? sum(block.lines.map((line) => line.width)) : 0, value: long ? null : readValue(text) });
          // Long text, titles in the middle and coloured strips run across all columns.
          if (long || look.shade || area.framed || over || block.align === 'center' || block.align === 'right') texts.push(cell);
          if (area.framed && area.height < 60 && blocks.length === 1) cell.valign = 'center';
          rowHeight(row, look.fontSize * 1.35);
          row++;
        }
        for (const line of block.lines) for (const item of line.items) if (item.figure && !item.figure.items?.length) notes.figures = true;
        previous = run.at(-1);
      } else if (block.kind === 'figure') {
        row = drawing(block, row, startColumn, rowHeight);
        previous = block;
      }
    }
    for (const cell of texts) cell.columnSpan = span;
    if (area.whole) strips.push(...texts);
    return row;
    function table(own, top, left) {
      if (!own.ruled) ruleRows(own, page.paths || []);
      const count = own.ys.length - 1,
        filled = own.cells.map((cell) => {
          const lines = [],
            parts = [];
          for (const block of cell.blocks || []) {
            const list = block.kind === 'p' ? block.lines : figureLines(block);
            if (block.kind !== 'p' && !list.length) notes.figures = true;
            if (!list.length) continue;
            lines.push(...list);
            parts.push(joined(list, words));
            if (block.kind === 'p' && block.hung?.length) notes.figures = true;
          }
          expected += textLength(lines);
          return { cell, lines, text: parts.join('\n'), first: cell.blocks?.find((block) => block.kind === 'p') };
        });
      const hints = own.xs.slice(1).map((_, column) => columnHints(filled.filter((entry) => entry.cell.column === column && entry.text).map((entry) => entry.text))),
        // Steps to the right mark the levels of a balance sheet.
        steps = own.xs.slice(1).map((_, column) => Math.min(...filled.filter((entry) => entry.cell.column === column && entry.first?.align === 'left').map((entry) => entry.first.lines[0].x)));
      own.xs.slice(1).forEach((x, column) => {
        const figures = filled.filter((entry) => entry.cell.column === column && entry.cell.columnSpan === 1 && entry.lines.length === 1).map((entry) => Math.max(entry.lines[0].width * 1.04, readValue(entry.text, hints[column]) ? wide(entry.text, entry.lines[0].size) : 0) + 8);
        size(left - startColumn + column, Math.max(x - own.xs[column], ...figures), own.cells.length);
      });
      // Figures of unlike length show how their column is set. One alone does not.
      const edges = [],
        settings = own.xs.slice(1).map((_, column) => {
        const list = filled.filter((entry) => entry.cell.column === column && entry.cell.columnSpan === 1 && entry.lines.length === 1 && readValue(entry.text, hints[column])).map((entry) => entry.lines[0]),
          middle = (values) => [...values].sort((a, b) => a - b)[values.length >> 1],
          loose = (read, own = list) => {
            const values = own.map(read),
              typical = middle(values);
            return sum(values.map((value) => Math.min(6, Math.abs(value - typical))));
          };
        // Positive figures often keep clear of the bracket that closes a negative one.
        const bracketed = () => {
          const [closed, open] = [true, false].map((state) => list.filter((line) => /\)\s*$/.test(lineText(line)) === state)),
            shift = closed.length && open.length ? middle(closed.map(right)) - middle(open.map(right)) : 0;
          return shift > 0 && shift < list[0].size * 0.6 ? loose(right, closed) + loose(right, open) : Infinity;
        };
        if (list.length < 2) return undefined;
        edges[column] = middle(list.map(right));
        const [starts, centre, ends] = [loose((line) => line.x), loose((line) => line.x + line.width / 2), Math.min(loose(right), bracketed())];
        const even = list.every((line) => Math.abs(line.x - own.xs[column] - (own.xs[column + 1] - right(line))) < 3);
        return own.ruled && even ? 'center' : ends <= Math.min(starts, centre) + 1 ? null : centre < starts ? 'center' : 'left';
      });
      const heads = own.xs.slice(1).map((_, column) => Math.min(...filled.filter((entry) => entry.cell.column === column && entry.lines.length).map((entry) => entry.cell.row)));
      // Without rulings only words show it: they start at the left edge of the
      // column. When none of their headings does, all headings are centred.
      const offsets = own.ruled ? [] : heads.flatMap((row, column) => {
        const list = filled.filter((entry) => entry.cell.column === column && entry.cell.columnSpan === 1 && entry.lines.length === 1),
          head = list.find((entry) => entry.cell.row === row),
          below = list.filter((entry) => entry !== head).map((entry) => entry.lines[0].x);
        return head && below.length > 1 && settings[column] !== null && Math.max(...below) - Math.min(...below) < 2 ? [(head.lines[0].x - below[0]) / head.lines[0].size] : [];
      }),
        middling = offsets.length > 0 && offsets.every((offset) => offset > 0.3);
      for (let index = 0; index < count; index++) rowHeight(top + index, own.ys[index + 1] - own.ys[index]);
      for (const { cell, lines, text, first } of filled) {
        const value = lines.length === 1 ? readValue(text, hints[cell.column]) : null,
          look = lookOf(lines.flatMap((line) => line.items), cell.shade),
          align = setting(cell, first),
          step = align === 'left' && first ? first.lines[0].x - steps[cell.column] : 0;
        if (!text && !cell.shade && cell.rowSpan === 1 && cell.columnSpan === 1 && !Object.values(cell.borders || {}).some(Boolean)) continue;
        // Empty ground beside a table is not a merged cell.
        if (!text && cell.rowSpan * cell.columnSpan > 1 && ['top', 'bottom', 'left', 'right'].some((side) => !cell.borders?.[side])) {
          openGround(cell, top, left);
          continue;
        }
        put({ row: top + cell.row, column: left + cell.column, rowSpan: cell.rowSpan, columnSpan: cell.columnSpan, text, value, ...look, borders: cell.borders, align: !value ? align : settings[cell.column] !== undefined ? settings[cell.column] : align === 'left' ? null : align, indent: value || step < 4 ? 0 : Math.min(15, Math.round(step / 7)), valign: cell.valign, wrap: lines.length > 1 });
      }
      return top + count;
      function setting(cell, block) {
        const align = block?.align === 'both' ? 'left' : block?.align || 'left';
        if (block?.lines.length !== 1 || (align !== 'left' && own.ruled)) return align;
        // A heading over figures ends where they end.
        if (settings[cell.column] === null && cell.columnSpan === 1 && Math.abs(right(block.lines[0]) - edges[cell.column]) < 4) return 'right';
        if (align !== 'left') return align;
        if (middling && cell.columnSpan === 1 && cell.row === heads[cell.column]) return 'center';
        if (!own.ruled) return align;
        const before = block.lines[0].x - own.xs[cell.column],
          after = own.xs[cell.column + cell.columnSpan] - right(block.lines[0]);
        return before > block.lines[0].size && Math.abs(before - after) < 2 ? 'center' : align;
      }
    }
  }
  function openGround({ row, column, rowSpan, columnSpan, shade, borders = {} }, top, left) {
    for (let y = 0; y < rowSpan; y++)
      for (let x = 0; x < columnSpan; x++) {
        const own = { top: y ? null : borders.top, bottom: y < rowSpan - 1 ? null : borders.bottom, left: x ? null : borders.left, right: x < columnSpan - 1 ? null : borders.right };
        if (shade || Object.values(own).some(Boolean)) put({ row: top + row + y, column: left + column + x, text: '', value: null, shade, borders: own });
      }
  }
  /** Text set to the middle or the end of the table beside it, not of the page. */
  function above(block, table) {
    if (!table) return null;
    const size = block.size || block.lines[0].size,
      every = (test) => block.lines.every(test);
    if (block.lines.some((line) => line.x < table.x - 2 || right(line) > right(table) + 2) || !every((line) => line.x - table.x > size * 1.5)) return null;
    // Without rulings the words tell only roughly where the outer columns end.
    const far = !table.ruled && every((line) => Math.min(line.x - table.x, right(table) - right(line)) > size * 4);
    if (every((line) => Math.abs(line.x - table.x - (right(table) - right(line))) < Math.max(4, size * (far ? 2 : 0.5)))) return 'center';
    return every((line) => Math.abs(right(table) - right(line)) < 6) ? 'right' : null;
  }
  /** The width of the nearest table and of those beside it. */
  function ground(blocks, index) {
    const table = nearest(blocks, index);
    if (!table) return null;
    const run = blocks.filter((block) => block.kind === 'table' && !block.frame && block.y < bottom(table) && bottom(block) > table.y),
      x = Math.min(...run.map((own) => own.x));
    return { x, width: Math.max(...run.map(right)) - x, ruled: run.every((own) => own.ruled) };
  }
  function nearest(blocks, index) {
    const grids = blocks.map((block, at) => ({ block, away: Math.abs(at - index) })).filter(({ block }) => block.kind === 'table' && !block.frame);
    return grids.sort((a, b) => a.away - b.away)[0]?.block;
  }
  /** Words set apart on a line without being part of a table. */
  function apart(lines, row, startColumn, table, size, rowHeight) {
    const pieces = lines.map((line) => fragments(line, line.tabbed ? 1.2 : 1e6)),
      inTable = table && pieces.map((list) => list.map((piece) => table.xs.findIndex((x, column) => piece.x + piece.width / 2 >= x && piece.x + piece.width / 2 < (table.xs[column + 1] ?? -Infinity))));
    let places = inTable?.every((list) => list.every((column, index) => column >= 0 && (!index || column > list[index - 1]))) ? inTable : null;
    if (!places) {
      const flat = pieces.flatMap((list, line) => list.map((piece) => ({ text: lineText(piece), x: piece.x, y: line * 40, width: piece.width, height: piece.size, fontSize: piece.size }))),
        found = inferPage({ items: flat });
      if (found.cells.length === flat.length) {
        places = pieces.map((list, line) => found.cells.filter((cell) => cell.row === line).sort((a, b) => a.x - b.x).map((cell) => cell.column));
        if (!table) found.columns.forEach((x, column) => size(column, Math.max(24, (found.columns[column + 1] ?? Math.max(...lines.map(right))) - x), 1));
      } else places = pieces.map((list) => list.map((_, index) => index));
    }
    const texts = pieces.map((list) => list.map((piece) => lineText(piece).trim())),
      hints = new Map();
    texts.forEach((list, line) => list.forEach((text, index) => hints.set(places[line][index], [...(hints.get(places[line][index]) || []), text])));
    pieces.forEach((list, line) => {
      expected += textLength(list);
      list.forEach((piece, index) => {
        const column = places[line][index],
          value = readValue(texts[line][index], columnHints(hints.get(column)));
        put({ row, column: startColumn + column, text: texts[line][index], value, ...lookOf(piece.items), align: value ? null : 'left', wrap: false });
      });
      rowHeight(row, lines[line].size * 1.35);
      row++;
    });
    return row;
  }
  /** Labels of a drawing. The drawing itself has no place in a worksheet. */
  function drawing(figure, row, startColumn, rowHeight) {
    if (!figure.note && (figure.paths?.length || figure.pictures?.length)) notes.figures = true;
    for (const line of figureLines(figure)) {
      expected += textLength([line]);
      put({ row, column: startColumn, text: lineText(line).trim(), value: null, ...lookOf(line.items), align: 'left', wrap: false });
      rowHeight(row, line.size * 1.35);
      row++;
    }
    return row;
  }

  let row = 0;
  for (const part of entry.parts) {
    const columns = part.columns.filter((column) => column.blocks.length),
      grids = columns.filter((column) => column.blocks.some((block) => block.kind === 'table' && !block.frame));
    if (row && columns.length) rows[row] ||= { height: 8 };
    if (row && columns.length) row++;
    // Tables next to each other stay next to each other. Columns of prose follow one another.
    if (grids.length > 1) {
      let start = 0,
        low = row;
      for (const column of columns) {
        low = Math.max(low, stack(column.blocks, row, start, column));
        start = Math.max(start, ...cells.filter((cell) => cell.column >= start).map((cell) => cell.column + cell.columnSpan)) + 1;
        widths[start - 1] ||= { width: 14, weight: 0 };
      }
      row = low;
    } else for (const column of columns) row = stack(column.blocks, row, 0, { ...column, whole: true });
  }
  const loose = entry.behind.filter((figure) => figure.items?.length);
  if (entry.behind.some((figure) => !figure.note && !figure.items?.length && figure.pictures?.length)) notes.figures = true;
  if (loose.length && row) rows[row++] = { height: 8 };
  for (const figure of loose) row = drawing(figure, row, 0, (at, height) => (rows[at] = { height: Math.max(rows[at]?.height || 0, height) }));

  if (sum(cells.map((cell) => solid(cell.text))) < expected || !cells.length) return null;
  const last = Math.max(...cells.map((cell) => cell.column + cell.columnSpan));
  for (const cell of strips) cell.columnSpan = last - cell.column;
  for (const { from, to, column, end, whole, borders, shade } of outlines) {
    const stop = whole ? last : Math.min(last, end());
    for (let row = from; row < to; row++) {
      const own = cells.filter((cell) => cell.row === row && cell.column >= column && cell.column < stop);
      for (let at = column; at < stop; at++) if (!own.some((cell) => at >= cell.column && at < cell.column + cell.columnSpan)) own.push(put({ row, column: at, text: '', value: null, shade }));
      for (const cell of own)
        cell.borders = {
          ...cell.borders,
          ...(row === from && { top: borders.top }),
          ...(row === to - 1 && { bottom: borders.bottom }),
          ...(cell.column === column && { left: borders.left }),
          ...(cell.column + cell.columnSpan === stop && { right: borders.right }),
        };
    }
  }
  const columns = Array.from({ length: last }, (_, index) => widths[index]?.width || 60);
  // Wrapped text needs taller rows than on the page when its column is narrower.
  const taken = new Set(cells.filter((cell) => cell.text).map((cell) => cell.row + ',' + cell.column));
  for (const cell of cells) {
    if (!cell.text || cell.rowSpan > 1) continue;
    const room = Math.max(12, sum(columns.slice(cell.column, cell.column + cell.columnSpan)) - 6);
    // The next cell would cover the end of the text.
    if (!cell.value && taken.has(cell.row + ',' + (cell.column + cell.columnSpan)) && wide(cell.text, cell.fontSize) * 1.04 > room + 4) cell.wrap = true;
    const lines = cell.text.split('\n').map((line) => (cell.wrap ? Math.max(1, Math.ceil(((cell.extent || wide(line, cell.fontSize)) * 1.05) / room)) : 1));
    rows[cell.row].height = Math.max(rows[cell.row].height, sum(lines) * cell.fontSize * (CJK.test(cell.text) || (cell.wrap && sum(lines) > 1) ? 1.4 : 1.25) + 2);
  }
  return { cells, rows: Array.from({ length: Math.max(row, rows.length) }, (_, index) => rows[index] || { height: 14 }), columns, figures: notes.figures };
}
const textLength = (lines) => sum(lines.map((line) => solid(lineText(line))));
