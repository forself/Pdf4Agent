/* Turns positioned PDF text, rulings and pictures into a flowing Word model:
 * paragraphs, tables, columns, headings, lists, headers and footers. Pure
 * functions only. Coordinates are points from the top left of a page.
 * When the evidence is weak the text stays an ordinary paragraph. */
import { cutItem } from './office-word-graphics.js';

const right = (box) => box.x + box.width,
  bottom = (box) => box.y + box.height,
  clamp = (value, low, high) => Math.min(high, Math.max(low, value)),
  sum = (list) => list.reduce((total, value) => total + value, 0);
const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length ? sorted[sorted.length >> 1] : 0;
};
const percentile = (list, share) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0;
};
const CJK = /[\u1100-\u11ff\u2e80-\u303f\u3040-\u30ff\u3100-\u31bf\u3200-\u9fff\ua960-\ua97f\uac00-\ud7ff\uf900-\ufaff\ufe30-\ufe4f\uff00-\uffef\u{20000}-\u{3ffff}]/u;
const CLOSING = /[、。，．：；！？）」』】〉》〕”’%‰℃,.:;!?)\]}]/;
const ENDING = /[。！？!?：:；;…]["”’」』）)]*$|[.]["”’)]*$/;
const LEADER = /(?:[.．·‧・…_]\s?){5,}\s*[\divxlc]*\s*$/i;
const BULLET = /^[•●○◦■□▪▫◆◇▶►➢➤✓✔✦‣⁃∙·‧－–—*-]$/;
const NUMBERING =
  /^(?:(\d{1,2})([.．)）、])(?![\d])|([（(])(\d{1,2}|[一二三四五六七八九十]{1,3}|[a-zA-Z]|[ivx]{1,4})([)）])|([一二三四五六七八九十]{1,3})(、)|([①-⑳])|([a-zA-Z])([.)])(?=\s|$))/;
const CHINESE = '一二三四五六七八九十';
const SYMBOLS = {
  '\uf0b7': '•', '\uf06c': '●', '\uf06e': '■', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf075': '◆', '\uf0a8': '□',
  '\uf071': '□', '\uf06f': '□', '\uf0fe': '☑', '\uf0e0': '→', '\uf0e8': '➔', '\uf076': '❖',
};
const WINGDINGS = { '⚫': '●', '⚪': '○', '◼': '■', '◻': '□', l: '●', n: '■', u: '◆', '§': '▪', 'Ø': '➢', 'ü': '✓', q: '□', o: '□', v: '❖', '·': '•' };

/* ---------- text lines ---------- */
function prepare(source) {
  const items = [];
  for (const raw of source) {
    let text = String(raw.text ?? '').replace(/[\uf000-\uf0ff]/g, (char) => SYMBOLS[char] || char);
    if (/wingdings|webdings|zapfdingbats/i.test(raw.fontName || '') && text.trim().length === 1)
      text = text.replace(/\S/, (char) => WINGDINGS[char] || char);
    if (/^symbol$/i.test((raw.fontName || '').replace(/^[A-Z]{6}\+/, '')) && text.trim() === '·') text = '•';
    if (!text.trim()) continue;
    const size = raw.fontSize;
    const baseline = raw.baseline ? raw.baseline[1] : raw.y + raw.height * 0.8;
    items.push({ ...raw, text, baseline: raw.baseline || [raw.x, baseline], base: baseline, top: baseline - size * 0.85, low: baseline + size * 0.2 });
  }
  // Some producers print the same word twice, slightly shifted, to embolden it.
  const seen = new Map();
  return items.filter((item) => {
    const key = item.text + '|' + Math.round(item.fontSize);
    const twins = seen.get(key) || [];
    seen.set(key, twins);
    const twin = twins.find((other) => Math.abs(other.x - item.x) < item.fontSize * 0.12 && Math.abs(other.base - item.base) < item.fontSize * 0.12);
    if (twin) {
      twin.bold = true;
      return false;
    }
    twins.push(item);
    return true;
  });
}
function makeLine(items) {
  items.sort((a, b) => a.x - b.x);
  const weights = new Map();
  for (const item of items)
    if (!item.raise) weights.set(item.fontSize, (weights.get(item.fontSize) || 0) + item.width);
  const main = [...weights].sort((a, b) => b[1] - a[1])[0]?.[0] || items[0].fontSize,
    anchor = items.find((item) => item.fontSize === main && !item.raise) || items[0];
  const x = items[0].x,
    end = Math.max(...items.map(right));
  return {
    kind: 'line',
    items,
    x,
    width: end - x,
    size: main,
    base: anchor.base,
    y: Math.min(...items.map((item) => item.top)),
    height: Math.max(...items.map((item) => item.low)) - Math.min(...items.map((item) => item.top)),
    text: lineText(items),
  };
}
function spaced(previous, item) {
  const gap = item.x - right(previous),
    a = previous.text.at(-1),
    b = item.text[0];
  if (/\s/.test(a) || /\s/.test(b)) return false;
  // Loosely set Chinese has gaps too, so a narrow one counts only when typed.
  if (CJK.test(a) && CJK.test(b)) return gap > item.fontSize * (item.typedSpace ? 0.12 : 0.9);
  if (item.spaceBefore) return true;
  if (CJK.test(a) || CJK.test(b)) return gap > item.fontSize * 0.6;
  return gap > Math.max(1, item.fontSize * 0.15);
}
const lineText = (items) => items.map((item, index) => (index && spaced(items[index - 1], item) ? ' ' : '') + item.text).join('');
function buildLines(items) {
  const lines = [];
  for (const item of [...items].sort((a, b) => a.base - b.base || a.x - b.x)) {
    let target;
    for (let index = lines.length - 1; index >= 0 && index > lines.length - 12; index--) {
      const line = lines[index];
      if (Math.abs(line.base - item.base) <= 0.22 * Math.min(line.size, item.fontSize) + 0.4) {
        target = line;
        break;
      }
    }
    if (target) {
      target.items.push(item);
      if (item.fontSize > target.size) target.size = item.fontSize;
    } else lines.push({ base: item.base, size: item.fontSize, items: [item] });
  }
  // Raised and lowered small characters belong to the neighbouring line.
  for (const line of lines) {
    if (line.gone || sum(line.items.map((item) => item.width)) > line.size * 12) continue;
    for (const item of [...line.items]) {
      const host = lines.find(
        (other) =>
          other !== line && !other.gone && item.fontSize <= other.size * 0.82 &&
          Math.abs(other.base - item.base) < other.size * 0.62 &&
          other.items.some((next) => next.fontSize === other.size && (Math.abs(item.x - right(next)) < other.size * 0.35 || Math.abs(next.x - right(item)) < other.size * 0.35)),
      );
      if (!host) continue;
      item.raise = item.base < host.base ? 'superscript' : 'subscript';
      item.fontSize = host.size;
      item.base = host.base;
      item.top = host.base - host.size * 0.85;
      item.low = host.base + host.size * 0.2;
      host.items.push(item);
      line.items.splice(line.items.indexOf(item), 1);
    }
    if (!line.items.length) line.gone = true;
  }
  return lines.filter((line) => !line.gone).map((line) => makeLine(line.items)).sort((a, b) => a.base - b.base || a.x - b.x);
}
/** Divides a line where the horizontal gap is too wide for a word space. */
function fragments(line, factor = 1) {
  const groups = [[line.items[0]]];
  for (let index = 1; index < line.items.length; index++) {
    const item = line.items[index],
      gap = item.x - Math.max(...groups.at(-1).map(right));
    if (gap > Math.max(6, item.fontSize * factor) || (item.anchor && factor <= 1 && gap > (item.tight ? item.fontSize * 0.06 : Math.max(1.2, item.fontSize * 0.1)))) groups.push([item]);
    else groups.at(-1).push(item);
  }
  return groups.length === 1 ? [line] : groups.map(makeLine);
}
/** sheet: the page goes to a worksheet, where a cell too many does less harm
 * than two values in one. Narrow gutters: text that starts where many other pieces start is a cell of
 * its own, even when the previous cell ends just before it. */
function markAnchors(lines, sheet) {
  const votes = new Map(),
    begins = new Map(),
    ends = new Map(),
    stops = new Map(),
    vote = (map, x, row) => {
      const key = Math.round(x);
      for (const near of [key - 1, key, key + 1]) map.set(near, (map.get(near) || new Set()).add(row));
    },
    count = (map, x) => map.get(Math.round(x))?.size || 0;
  lines.forEach((line, row) => {
    line.items.forEach((item, index) => {
      if (sheet) vote(begins, item.x, row);
      if (index && item.x - right(line.items[index - 1]) <= Math.max(6, item.fontSize)) return;
      vote(votes, item.x, row);
    });
    // Printed worksheets leave next to nothing between two figures.
    if (sheet)
      line.items.forEach((item, index) => {
        const next = line.items[index + 1];
        vote(stops, right(item), row);
        if (!next || next.x - right(item) > Math.max(6, item.fontSize)) vote(ends, right(item), row);
      });
  });
  const margin = Math.min(...lines.map((line) => line.x));
  for (const line of lines)
    line.items.forEach((item, index) => {
      item.anchor = index > 0 && item.x > margin + 20 && count(votes, item.x) >= (sheet ? 2 : 3);
      item.tight = !!sheet;
      if (!sheet || !index || item.anchor) return;
      const before = right(line.items[index - 1]);
      item.anchor = !!item.cell || count(ends, before) >= 2 || (count(votes, item.x) > 0 && count(begins, item.x) >= 3) || (count(ends, before) > 0 && count(stops, before) >= 3) ||
        // Codes of one length, then a gap wider than a space, on several lines.
        (item.x - before > item.fontSize * 0.4 && count(begins, item.x) >= 4 && count(stops, before) >= 4);
    });
  return lines;
}
function readMarker(line) {
  const text = line.text.trimStart(),
    head = text[0],
    first = line.items[0];
  if (BULLET.test(head)) {
    const alone = first.text.trim() === head,
      dash = /[-–—*－·‧]/.test(head);
    if (alone ? line.items.length > 1 : /^.\s/.test(text) || (!dash && text.length > 1)) return { bullet: head, text: head, length: 1 };
    return null;
  }
  const match = NUMBERING.exec(text);
  if (!match || match[0].length >= text.length) return null;
  const [, digits, digitEnd, open, inner, close, chinese, chineseEnd, circled, letter, letterEnd] = match;
  let value, format, pattern;
  const number = (word) =>
    word.length === 1 ? CHINESE.indexOf(word) + 1 : word[0] === '十' ? 10 + CHINESE.indexOf(word[1]) + 1 : (CHINESE.indexOf(word[0]) + 1) * 10 + (word[2] ? CHINESE.indexOf(word[2]) + 1 : 0);
  if (digits) [value, format, pattern] = [Number(digits), 'decimal', '%1' + digitEnd];
  else if (inner) {
    pattern = open + '%1' + close;
    if (/^\d/.test(inner)) [value, format] = [Number(inner), 'decimal'];
    else if (CHINESE.includes(inner[0])) [value, format] = [number(inner), 'taiwaneseCountingThousand'];
    else if (inner.length === 1) [value, format] = [inner.toLowerCase().charCodeAt(0) - 96, inner === inner.toLowerCase() ? 'lowerLetter' : 'upperLetter'];
    else return { text: match[0], length: match[0].length };
  } else if (chinese) [value, format, pattern] = [number(chinese), 'taiwaneseCountingThousand', '%1' + chineseEnd];
  else if (circled) [value, format, pattern] = [circled.charCodeAt(0) - 0x245f, 'decimalEnclosedCircle', '%1'];
  else [value, format, pattern] = [letter.toLowerCase().charCodeAt(0) - 96, letter === letter.toLowerCase() ? 'lowerLetter' : 'upperLetter', '%1' + letterEnd];
  return { text: match[0], length: match[0].length, value, format, pattern };
}
/** Left edge of the text that follows a list marker. */
function markerEnd(line, marker) {
  let count = marker.length;
  for (const item of line.items) {
    const lead = item.text.length - item.text.trimStart().length;
    if (item.text.trim().length <= count) {
      count -= item.text.trim().length;
      if (count <= 0) {
        const next = line.items[line.items.indexOf(item) + 1];
        return next ? next.x : right(item);
      }
      continue;
    }
    let at = lead + count;
    while (item.text[at] === ' ') at++;
    return cutItem(item, at, item.text.length).x;
  }
  return line.x;
}

/* ---------- rulings and tables ---------- */
function classify(paths) {
  const horizontal = [],
    vertical = [],
    fills = [],
    shapes = [];
  const straight = (x0, y0, x1, y1, color, width, path) => {
    if (Math.abs(y0 - y1) <= 0.8 && Math.abs(x0 - x1) > 2)
      horizontal.push({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y: (y0 + y1) / 2, color, width, dash: path.dash, path });
    else if (Math.abs(x0 - x1) <= 0.8 && Math.abs(y0 - y1) > 2)
      vertical.push({ y0: Math.min(y0, y1), y1: Math.max(y0, y1), x: (x0 + x1) / 2, color, width, dash: path.dash, path });
    else return false;
    return true;
  };
  for (const path of paths) {
    const curved = path.commands.some(([type]) => type === 'C' || type === 'Q'),
      [left, top, end, low] = path.box,
      width = end - left,
      height = low - top;
    if (path.fill && !path.stroke && !curved && Math.min(width, height) <= 3 && Math.max(width, height) > 3 && path.commands.length <= 6) {
      if (height <= width) straight(left, (top + low) / 2, end, (top + low) / 2, path.fill, height, path);
      else straight((left + end) / 2, top, (left + end) / 2, low, path.fill, width, path);
      continue;
    }
    if (curved) {
      shapes.push(path);
      continue;
    }
    // Every sub-path is either axis-aligned or part of a drawing.
    const segments = [];
    let start = null,
      at = null,
      aligned = true;
    for (const [type, x, y] of path.commands) {
      if (type === 'M') start = at = [x, y];
      else {
        const to = type === 'Z' ? start : [x, y];
        if (at && to && Math.hypot(to[0] - at[0], to[1] - at[1]) > 0.05) {
          if (Math.abs(to[0] - at[0]) > 0.8 && Math.abs(to[1] - at[1]) > 0.8) aligned = false;
          segments.push([...at, ...to]);
        }
        at = to;
      }
    }
    if (!aligned) {
      shapes.push(path);
      continue;
    }
    if (path.stroke) for (const segment of segments) straight(...segment, path.stroke, path.width, path);
    const rectangle = segments.length >= 3 && segments.length <= 5;
    if (path.fill && width > 3 && height > 3) {
      if (rectangle) fills.push({ x: left, y: top, width, height, color: path.fill, path });
      else shapes.push(path);
    }
  }
  return { horizontal, vertical, fills, shapes };
}
function joinRulings(lines, along, from, to) {
  const result = [];
  for (const line of [...lines].sort((a, b) => a[along] - b[along] || a[from] - b[from])) {
    let host;
    for (let index = result.length - 1; index >= 0 && line[along] - result[index][along] <= 1.2; index--)
      if (line[from] <= result[index][to] + 1.5 && line[to] >= result[index][from] - 1.5) {
        host = result[index];
        break;
      }
    if (host) {
      host[from] = Math.min(host[from], line[from]);
      host[to] = Math.max(host[to], line[to]);
      host.parts.push(line);
    } else result.push({ ...line, parts: [line] });
  }
  return result;
}
function clusterValues(values, tolerance) {
  const result = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    const last = result.at(-1);
    if (last && value - last.max <= tolerance) {
      last.max = value;
      last.list.push(value);
    } else result.push({ max: value, list: [value] });
  }
  return result.map((group) => sum(group.list) / group.list.length);
}
function gridOf(horizontal, vertical) {
  const xs = vertical.map((line) => line.x),
    ys = horizontal.map((line) => line.y);
  // Open sides: the table still ends where its rules end.
  const ends = [Math.min(...horizontal.map((line) => line.x0)), Math.max(...horizontal.map((line) => line.x1))],
    tips = [Math.min(...vertical.map((line) => line.y0)), Math.max(...vertical.map((line) => line.y1))];
  for (const value of ends) if (!xs.some((x) => Math.abs(x - value) < 5)) xs.push(value);
  for (const value of tips) if (!ys.some((y) => Math.abs(y - value) < 5)) ys.push(value);
  return { xs: clusterValues(xs, 2.6), ys: clusterValues(ys, 2.6) };
}
function covered(lines, along, from, to, position, start, end) {
  let length = 0,
    best = null;
  for (const line of lines) {
    if (Math.abs(line[along] - position) > 3) continue;
    const part = Math.min(line[to], end) - Math.max(line[from], start);
    if (part <= 0) continue;
    length += part;
    if (!best || part > best.part) best = { part, line };
  }
  if (length < (end - start) * 0.6) return null;
  // Colour and weight come from the original stroke at this cell.
  const own = best.line.parts?.find((part) => part[from] <= (start + end) / 2 && part[to] >= (start + end) / 2) || best.line;
  return { color: own.color, width: own.width, dash: own.dash };
}
/** A cell list with spans, built from a grid and its present edges. Word and
 * Excel only know rectangles. An open area of another shape, such as the gap
 * beside and below a shorter table, becomes several of them. */
function spanCells(xs, ys, edge) {
  const columns = xs.length - 1,
    rows = ys.length - 1,
    seen = new Uint8Array(rows * columns),
    cells = [];
  for (let start = 0; start < seen.length; start++) {
    if (seen[start]) continue;
    const area = [start];
    seen[start] = 1;
    for (let at = 0; at < area.length; at++) {
      const row = Math.floor(area[at] / columns),
        column = area[at] % columns;
      for (const [open, next] of [
        [column + 1 < columns && !edge.vertical(row, column + 1), area[at] + 1],
        [column && !edge.vertical(row, column), area[at] - 1],
        [row + 1 < rows && !edge.horizontal(row + 1, column), area[at] + columns],
        [row && !edge.horizontal(row, column), area[at] - columns],
      ])
        if (open && !seen[next]) {
          seen[next] = 1;
          area.push(next);
        }
    }
    const parts = rectangles(area, columns);
    for (const part of parts) cells.push(parts.length > 1 ? { ...part, area: start } : part);
  }
  return cells;
}
/** Cuts a set of grid places into rectangles, the largest first. */
function rectangles(area, columns) {
  const result = [],
    left = new Set(area);
  while (left.size) {
    let best = null;
    for (const at of left) {
      // Only a top left corner can start the largest rectangle.
      if (at % columns && left.has(at - 1) && left.has(at - columns)) continue;
      for (let rowSpan = 1, width = columns - (at % columns); left.has(at + (rowSpan - 1) * columns); rowSpan++) {
        let columnSpan = 0;
        while (columnSpan < width && left.has(at + (rowSpan - 1) * columns + columnSpan)) columnSpan++;
        width = columnSpan;
        if (!best || rowSpan * columnSpan > best.rowSpan * best.columnSpan) best = { row: Math.floor(at / columns), column: at % columns, rowSpan, columnSpan };
      }
    }
    for (let row = best.row; row < best.row + best.rowSpan; row++) for (let column = best.column; column < best.column + best.columnSpan; column++) left.delete(row * columns + column);
    result.push(best);
  }
  return result;
}
/** Cuts text that runs across a table boundary, then files it by cell. */
function fileItems(items, xs, ys, cells) {
  const lookup = new Map();
  for (const cell of cells)
    for (let row = cell.row; row < cell.row + cell.rowSpan; row++)
      for (let column = cell.column; column < cell.column + cell.columnSpan; column++) lookup.set(row + ':' + column, cell);
  const index = (list, value) => clamp(list.findIndex((edge, at) => at && value < edge) - 1 >= 0 ? list.findIndex((edge, at) => at && value < edge) - 1 : value < list[0] ? 0 : list.length - 2, 0, list.length - 2);
  for (const cell of cells) cell.items = [];
  for (const item of items) {
    const row = index(ys, item.base - item.fontSize * 0.35);
    let rest = item;
    for (const edge of xs.slice(1, -1)) {
      if (!rest.charX || edge <= rest.x + rest.fontSize * 0.4 || edge >= right(rest) - rest.fontSize * 0.4) continue;
      const before = lookup.get(row + ':' + index(xs, edge - 1)),
        after = lookup.get(row + ':' + index(xs, edge + 1));
      // No rule stands between two parts of one open area.
      if (before === after || (before?.area != null && before.area === after?.area)) continue;
      const at = rest.charX.findIndex((value) => rest.x + value >= edge - 1);
      if (at <= 0 || at >= rest.text.length || Math.abs(rest.x + rest.charX[at] - edge) > rest.fontSize * 1.5) continue;
      const head = refresh(cutItem(rest, 0, at));
      if (head.text.trim()) lookup.get(row + ':' + index(xs, head.x + head.width / 2))?.items.push(head);
      rest = refresh(cutItem(rest, at, rest.text.length));
    }
    if (rest.text.trim()) lookup.get(row + ':' + index(xs, rest.x + rest.width / 2))?.items.push(rest);
  }
}
const refresh = (item) => {
  const lead = item.text.length - item.text.trimStart().length,
    tail = item.text.trimEnd().length;
  return lead || tail < item.text.length ? (tail > lead ? cutItem(item, lead, tail) : item) : item;
};
const inside = (box, item, pad = 0) => {
  const x = item.x + item.width / 2,
    y = item.base != null ? item.base - (item.fontSize || item.size) * 0.35 : item.y + item.height / 2;
  return x >= box.x - pad && x <= right(box) + pad && y >= box.y - pad && y <= bottom(box) + pad;
};
/** The line of an arrow between two boxes: nothing else runs beside it. */
function arrowStems({ horizontal, vertical, items }) {
  const stems = new Set();
  if (horizontal.length + vertical.length > 400) return stems;
  const seek = (rules, across, at, from, to) => {
    for (const rule of rules) {
      const middle = (rule[from] + rule[to]) / 2,
        ends = [rule[from], rule[to]].map((end) => across.some((other) => Math.abs((other.y ?? other.x) - end) < 2.5 && rule[at] > (other.x0 ?? other.y0) + 4 && rule[at] < (other.x1 ?? other.y1) - 4)),
        beside = rules.filter((other) => other !== rule && other[from] < middle && other[to] > middle && Math.abs(other[at] - rule[at]) < 400);
      if (rule[to] - rule[from] < 8 || !ends.every(Boolean) || beside.length) continue;
      const boxes = [rule[from], rule[to]].every((end) => rules.filter((other) => other !== rule && (Math.abs(other[from] - end) < 2.5 || Math.abs(other[to] - end) < 2.5)).length > 1);
      if (boxes && items.filter((item) => (at === 'x' ? item.base > rule[from] && item.base - item.fontSize * 0.5 < rule[to] : item.x < rule[to] && right(item) > rule[from] && Math.abs(item.base - rule[at]) < 60)).length < 2) stems.add(rule);
    }
  };
  seek(vertical, horizontal, 'x', 'y0', 'y1');
  seek(horizontal, vertical, 'y', 'x0', 'x1');
  return stems;
}
const closed = (cell) => cell.area == null && Object.values(cell.borders).every(Boolean);
/** Whether two grids stand on open ground of each other, such as a table that
 * starts lower than the one beside it under the same title. Both are one grid.
 * A closed cell keeps the table inside it. */
function shareGround(one, two) {
  const meet = (a, b) => Math.min(right(a), right(b)) - Math.max(a.x, b.x) > 4 && Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > 4;
  if (Math.min(one.cells.length, two.cells.length) < 2 || Math.max(one.cells.length, two.cells.length) < 4 || !meet(one, two)) return false;
  const [first, second] = [one, two].map((table, index) =>
    table.cells
      .map((cell) => ({ cell, x: table.xs[cell.column], y: table.ys[cell.row], width: table.xs[cell.column + cell.columnSpan] - table.xs[cell.column], height: table.ys[cell.row + cell.rowSpan] - table.ys[cell.row] }))
      .filter((own) => meet(own, index ? one : two)),
  );
  if (!first.length || !second.length || first.length * second.length > 1e6) return false;
  const free = (list, other) => list.every(({ cell }) => closed(cell) || cell.items.every((item) => inside(other, item)));
  return free(first, two) && free(second, one) && !first.some((own) => closed(own.cell) && second.some((other) => closed(other.cell) && meet(own, other)));
}
/** Open ground keeps one cell per row, cut where the rules above and below it
 * end. A larger cell would draw a rule past the end of a shorter table. */
function cutGround(cells, level) {
  return cells.flatMap((cell) => {
    if (cell.area == null || cell.items.length) return [cell];
    const result = [];
    for (let row = cell.row; row < cell.row + cell.rowSpan; row++) {
      const look = (column) => [row, row + 1].map((edge) => !!level(edge, column)).join();
      for (let column = cell.column, from = column; column < cell.column + cell.columnSpan; column++)
        if (column + 1 === cell.column + cell.columnSpan || look(column + 1) !== look(from)) {
          result.push({ ...cell, items: [], row, column: from, rowSpan: 1, columnSpan: column + 1 - from });
          from = column + 1;
        }
    }
    return result;
  });
}
function ruledTables(state) {
  const stems = arrowStems(state),
    horizontal = state.horizontal.filter((rule) => !stems.has(rule)),
    vertical = state.vertical.filter((rule) => !stems.has(rule));
  if (!horizontal.length || !vertical.length || horizontal.length * vertical.length > 4e6) return [];
  const nodes = [...horizontal.map((line) => ({ line, flat: true })), ...vertical.map((line) => ({ line, flat: false }))],
    parent = nodes.map((_, index) => index),
    root = (id) => {
      while (parent[id] !== id) id = parent[id] = parent[parent[id]];
      return id;
    };
  horizontal.forEach((flat, a) =>
    vertical.forEach((tall, b) => {
      if (tall.x >= flat.x0 - 2.5 && tall.x <= flat.x1 + 2.5 && flat.y >= tall.y0 - 2.5 && flat.y <= tall.y1 + 2.5) parent[root(a)] = root(horizontal.length + b);
    }),
  );
  const groups = new Map();
  nodes.forEach((node, index) => {
    const id = root(index);
    if (!groups.has(id)) groups.set(id, { horizontal: [], vertical: [] });
    groups.get(id)[node.flat ? 'horizontal' : 'vertical'].push(node.line);
  });
  const tables = [],
    pending = [...groups.values()];
  while (pending.length) {
    const group = pending.shift();
    if (group.horizontal.length < 2 || group.vertical.length < 1 || group.horizontal.length + group.vertical.length < 4) continue;
    const { xs, ys } = gridOf(group.horizontal, group.vertical);
    if (xs.length < 2 || ys.length < 2 || xs.length > 64 || ys.length > 500) continue;
    const box = { x: xs[0], y: ys[0], width: xs.at(-1) - xs[0], height: ys.at(-1) - ys[0] };
    if (box.width < 20 || box.height < 8) continue;
    const upright = (row, column) => covered(group.vertical, 'x', 'y0', 'y1', xs[column], ys[row], ys[row + 1]),
      level = (row, column) => covered(group.horizontal, 'y', 'x0', 'x1', ys[row], xs[column], xs[column + 1]);
    let cells = spanCells(xs, ys, { vertical: upright, horizontal: level });
    const own = state.items.filter((item) => inside(box, item));
    fileItems(own, xs, ys, cells);
    cells = cutGround(cells, level);
    const filled = cells.filter((cell) => cell.items.length).length;
    if (cells.length === 1) {
      // A frame round the whole page is decoration, not a table.
      if (!filled || box.width * box.height > state.width * state.height * 0.5) continue;
    } else if (filled < 2 ? !(filled && state.turned?.some((item) => inside(box, item))) : filled < cells.length * 0.08) continue;
    const drawn = state.shapes.filter((path) => path.box[0] >= box.x - 1 && path.box[2] <= right(box) + 1 && path.box[1] >= box.y - 1 && path.box[3] <= bottom(box) + 1);
    if (cells.length > 1 && drawn.length > cells.length * 2) continue;
    for (const cell of cells) {
      const last = cell.column + cell.columnSpan,
        end = cell.row + cell.rowSpan;
      cell.borders = { top: level(cell.row, cell.column), bottom: level(end, cell.column), left: upright(cell.row, cell.column), right: upright(cell.row, last) };
    }
    const table = { kind: 'table', ...box, xs, ys, cells, ruled: true, items: own, frame: cells.length === 1 },
      beside = tables.find((other) => shareGround(other, table));
    if (beside) {
      tables.splice(tables.indexOf(beside), 1);
      pending.unshift({ horizontal: [...beside.group.horizontal, ...group.horizontal], vertical: [...beside.group.vertical, ...group.vertical] });
      continue;
    }
    tables.push({ ...table, group });
  }
  for (const [index, { group, ...table }] of tables.entries()) tables[index] = { ...splitRows(table), grid: new Set([...group.horizontal, ...group.vertical]) };
  // A thick frame round a grid is the border of that grid.
  for (const frame of tables.filter((table) => table.frame)) {
    const inner = tables.filter((table) => !table.frame && inside(frame, { x: table.x, y: table.y, width: table.width, height: table.height }));
    if (!inner.length) continue;
    tables.splice(tables.indexOf(frame), 1);
    const [table] = inner;
    if (inner.length > 1 || table.width * table.height < frame.width * frame.height * 0.8) continue;
    const { borders } = frame.cells[0];
    for (const cell of table.cells) {
      if (!cell.row && borders.top) cell.borders.top = borders.top;
      if (!cell.column && borders.left) cell.borders.left = borders.left;
      if (cell.row + cell.rowSpan === table.ys.length - 1 && borders.bottom) cell.borders.bottom = borders.bottom;
      if (cell.column + cell.columnSpan === table.xs.length - 1 && borders.right) cell.borders.right = borders.right;
    }
  }
  // An inner grid belongs to the cell that holds it. Keep the outer table only
  // when the inner one is a small part of it.
  return tables.filter((table) => !tables.some((other) => other !== table && inside(other, { x: table.x, y: table.y, width: table.width, height: table.height }) && other.width * other.height > table.width * table.height * 1.02 && other.cells.length > 1));
}
/** Tables that rule only the header and the frame keep one row per text line. */
function splitRows(table) {
  if (table.cells.length < 2) return table;
  for (let row = table.ys.length - 2; row >= 0; row--) {
    const cells = table.cells.filter((cell) => cell.row <= row && cell.row + cell.rowSpan > row);
    if (cells.length < 2 || cells.some((cell) => cell.rowSpan > 1)) continue;
    const lines = cells.map((cell) => buildLines([...cell.items])),
      used = lines.filter((list) => list.length);
    if (used.length < 2) continue;
    const count = used[0].length;
    if (count < 2 || used.length < cells.length * 0.6) continue;
    const same = used.every((list) => list.length === count && list.every((line, index) => Math.abs(line.base - used[0][index].base) < 2.5));
    if (!same) continue;
    const cuts = used[0].slice(1).map((line, index) => (line.y + used[0][index].y + used[0][index].height) / 2);
    table.ys.splice(row + 1, 0, ...cuts);
    for (const cell of table.cells) if (cell.row > row) cell.row += count - 1;
    table.cells = table.cells.filter((cell) => !cells.includes(cell));
    cells.forEach((cell, index) => {
      for (let part = 0; part < count; part++)
        table.cells.push({
          ...cell,
          row: row + part,
          items: lines[index][part]?.items || [],
          borders: { ...cell.borders, top: part ? null : cell.borders.top, bottom: part < count - 1 ? null : cell.borders.bottom },
        });
    });
  }
  return table;
}

/* ---------- tables without vertical rules ---------- */
const bands = (list) => {
  const result = [];
  for (const { x, end } of list.map((part) => ({ x: part.x, end: right(part) })).sort((a, b) => a.x - b.x)) {
    const last = result.at(-1);
    if (last && x <= last.end) last.end = Math.max(last.end, end);
    else result.push({ x, end });
  }
  return result;
};
const narrowGap = (groups, size, least = Math.max(5, size * 0.75)) => groups.some((group, index) => index && group.x - groups[index - 1].end < least);
/** A heading set to the left of figures that are set to the right may share no
 * point with them. Both still make one column. */
function joinHeadings(columns, rows) {
  const uses = columns.map((column) => new Set(rows.flatMap((row, index) => (row.parts.some((part) => part.x < column.end && right(part) > column.x) ? [index] : [])))),
    result = [];
  for (let index = 0; index < columns.length; index++) {
    const [own, next] = [uses[index], uses[index + 1]],
      heads = next && [own, next].filter((set) => set.size === 1 && set.has(0)).length;
    if (heads === 1 && ![...own].some((row) => next.has(row))) {
      result.push({ x: columns[index].x, end: columns[index + 1].end });
      index++;
    } else result.push(columns[index]);
  }
  return result;
}
const FIGURE = /^[-+$€£¥(]*[\d.,]+[)%]*$/;
/** rows: [{parts:[fragment], base}]. Returns a table or null. */
function alignedTable(rows, { rules = [], relaxed = false, edge = 0, sheet = false } = {}) {
  const multi = rows.filter((row) => row.parts.length > 1);
  if (multi.length < (relaxed ? 1 : 2)) return null;
  const size = median(rows.flatMap((row) => row.parts.map((part) => part.size)));
  // A header or total that spans columns must not hide the gutters.
  let columns = bands(multi.flatMap((row) => row.parts));
  if (columns.length < 2 || relaxed) {
    const full = Math.max(...multi.map((row) => row.parts.length));
    const typical = bands(multi.filter((row) => row.parts.length >= Math.max(2, full - 0)).flatMap((row) => row.parts));
    if (typical.length > columns.length) columns = typical;
  }
  if (sheet) columns = joinHeadings(columns, multi);
  if (columns.length < 2 || columns.length > (sheet ? 120 : 24) || narrowGap(columns, size, sheet ? size * 0.06 : relaxed ? 2 : undefined)) return null;
  const slot = (part) => {
    const hit = columns.map((column, index) => (part.x < column.end && right(part) > column.x ? index : -1)).filter((index) => index >= 0);
    return hit.length ? [hit[0], hit.at(-1)] : null;
  };
  const grid = rows.map((row) => row.parts.map((part) => ({ part, slot: slot(part) })));
  if (grid.some((row) => row.some((entry) => !entry.slot))) return null;
  // Rules between all rows settle the matter.
  const inner = rules.filter((y) => y > rows[0].base && y < rows.at(-1).base - size * 0.5).length,
    ruledRows = inner >= 3,
    wrapping = rows.some((row) => row.parts.length === 1);
  // Which text line starts a new row? A cell that wrapped had no room left for
  // the next word, so its last line touches the column limit.
  const limits = columns.map((column, index) => {
    const next = index + 1 < columns.length ? columns[index + 1].x : Math.max(edge, column.end);
    return next - column.end < size * 2.2 ? column.end : next - size;
  });
  const steps = rows.slice(1).map((row, index) => row.base - rows[index].base).filter((step) => step > size * 0.9),
    leading = steps.length ? Math.min(percentile(steps, 0.2), size * 1.9) : size * 1.5,
    latest = columns.map(() => null),
    merged = [],
    pitches = sheet ? rows.slice(1).flatMap((row, index) => (row.parts.length > 1 && rows[index].parts.length > 1 ? [row.base - rows[index].base] : [])) : [],
    // Evenly spaced lines are rows. Two distances mean that cells hold several lines.
    uneven = pitches.filter((step) => step > Math.min(...pitches) * 1.15).length > pitches.length * 0.3,
    even = pitches.length && !uneven ? median(pitches) * 0.92 : Infinity;
  rows.forEach((row, index) => {
    const entries = grid[index],
      previous = merged.at(-1);
    const state = entries.map(({ part, slot: [column] }) => {
      const last = latest[column];
      if (!last || row.base - last.base > leading * 1.35) return 'fresh';
      if (FIGURE.test(last.text.trim())) return 'ended';
      const mixed = CJK.test(part.text.trimStart()[0]);
      return right(last) + wordWidth(part) + (mixed ? 0 : size * 0.25) > limits[column] - size * (mixed ? 0.9 : 0.3) && !(mixed && /[。！？]$/.test(last.text)) ? 'wrapped' : 'ended';
    });
    const lead = entries.findIndex((entry) => entry.slot[0] === 0),
      others = state.filter((_, at) => at !== lead),
      // Figures do not continue a figure, nor the words of a heading. A year or
      // a short number can: Phase 2.
      figures = entries.filter(({ part, slot: [column] }) => {
        const text = part.text.trim(),
          last = latest[column]?.text.trim();
        return last && FIGURE.test(text) && (FIGURE.test(last) || (/\d{3}|\d[.,%]/.test(text) && !/^(19|20)\d\d$/.test(text)));
      }).length;
    let begins = !previous;
    if (previous) {
      const between = rules.some((y) => y > previous.last - 1 && y < row.base - row.parts[0].size * 0.5);
      if (between) begins = true;
      else if (row.base - previous.last > leading * 1.9) begins = true;
      else if (lead >= 0) begins = state[lead] !== 'wrapped' || (others.length > 0 && others.every((value) => value === 'ended')) || figures > (entries.length > 2 ? 1 : 0);
      else begins = entries.length > 1 && state.every((value) => value === 'ended');
      if (begins && !between && ruledRows) begins = false;
      // A lone first cell close below its row is more text for that row.
      if (begins && !between && lead >= 0 && entries.length === 1 && columns.length > 1 && row.base - previous.last < leading * 1.2 && state[lead] !== 'fresh' && previous.entries.some((entry) => latest[entry.slot[0]] && entry.slot[0] > 0) && wrapping ) begins = false;
      if (lead >= 0 && row.base - previous.last >= even) begins = true;
    }
    if (begins) merged.push({ entries: [...entries], first: row.base, last: row.base, y: Math.min(...row.parts.map((part) => part.y)) });
    else {
      previous.entries.push(...entries);
      previous.last = row.base;
    }
    entries.forEach((entry) => {
      latest[entry.slot[1]] = entry.part;
      latest[entry.slot[0]] = { ...entry.part, base: row.base };
    });
  });
  const count = merged.length,
    cells = merged.map((row) => new Set(row.entries.map((entry) => entry.slot[0])).size);
  if (!relaxed) {
    const occupied = sum(cells) / (count * columns.length);
    if (count < (columns.length > 2 ? 3 : 4) || occupied < (sheet ? 0.35 : 0.6)) return null;
    if (cells.filter((value) => value >= Math.min(columns.length, 3)).length < count * (sheet ? 0.4 : 0.6)) return null;
    // Cells line up on one edge or on their centres.
    for (let index = 0; index < columns.length; index++) {
      const parts = grid.flat().filter((entry) => entry.slot[0] === index && entry.slot[1] === index).map((entry) => entry.part);
      if (parts.length < 2) continue;
      const share = (read) => {
        const values = parts.map(read),
          middle = median(values);
        return values.filter((value) => Math.abs(value - middle) < 3).length / values.length;
      };
      if (Math.max(share((part) => part.x), share(right), share((part) => part.x + part.width / 2)) < 0.6) return null;
    }
    // Side-by-side prose and dotted contents lists are not tables.
    const texts = columns.map((_, index) => median(grid.flat().filter((entry) => entry.slot[0] === index).map(({ part }) => [...part.text].reduce((total, char) => total + (CJK.test(char) ? 2 : 1), 0))));
    if (columns.length === 2 && texts.every((value) => value > 34)) return null;
    if (rows.filter((row) => row.parts.some((part) => LEADER.test(part.text))).length > rows.length * 0.3) return null;
  } else if (count < 2 || sum(cells) / (count * columns.length) < 0.4) return null;
  const x = Math.min(...rows.flatMap((row) => row.parts.map((part) => part.x))),
    end = Math.max(...rows.flatMap((row) => row.parts.map(right)));
  const xs = [x - 5, ...columns.slice(1).map((column, index) => (column.x + columns[index].end) / 2), end + 5];
  // Put each divider close to left-aligned text so column widths feel natural.
  columns.slice(1).forEach((column, index) => {
    xs[index + 1] = Math.max(columns[index].end + 1, Math.min(column.x - 5, column.x - (column.x - columns[index].end) * 0.3));
  });
  const ys = merged.map((row) => row.y - 1.5);
  for (let index = 1; index < merged.length; index++) {
    const rule = rules.find((y) => y > merged[index - 1].last && y < merged[index].first - size * 0.5);
    ys[index] = rule ?? (merged[index - 1].last + size * 0.2 + merged[index].y) / 2;
  }
  const lastParts = rows.flatMap((row) => row.parts);
  ys.push(Math.max(...lastParts.map(bottom)) + 1.5);
  const output = [];
  merged.forEach((row, rowIndex) => {
    const byColumn = new Map();
    for (const { part, slot: place } of row.entries) {
      const entry = byColumn.get(place[0]) || { items: [], last: place[1] };
      entry.items.push(...part.items);
      entry.last = Math.max(entry.last, place[1]);
      byColumn.set(place[0], entry);
    }
    for (let column = 0; column < columns.length; column++) {
      const entry = byColumn.get(column);
      let last = column;
      if (entry) while (last < entry.last && !byColumn.has(last + 1)) last++;
      output.push({ row: rowIndex, column, rowSpan: 1, columnSpan: last - column + 1, items: entry?.items || [], borders: {} });
      column = last;
    }
  });
  const table = { kind: 'table', x: xs[0], y: ys[0], width: xs.at(-1) - xs[0], height: ys.at(-1) - ys[0], xs, ys, cells: output, ruled: false, items: lastParts.flatMap((part) => part.items) };
  return table;
}
/** Rules drawn close under the text are underlines or blanks, unless rules of one
 * length sit under lines whose words stand in the same columns. */
function rowRules(horizontal, items) {
  const found = new Set(),
    groups = [];
  for (const rule of horizontal) {
    if (rule.x1 - rule.x0 < 60) continue;
    const row = items.filter((item) => item.text.trim() && rule.y > item.base - item.fontSize * 0.05 && rule.y < item.base + item.fontSize * 0.42 && right(item) > rule.x0 && item.x < rule.x1).sort((a, b) => a.x - b.x),
      parts = [];
    for (const item of row) {
      const last = parts.at(-1);
      if (last && item.x - last.end < item.fontSize * 0.8) last.end = Math.max(last.end, right(item));
      else parts.push({ x: item.x, end: right(item) });
    }
    if (parts.length < 2) continue;
    const group = groups.find((entry) => Math.abs(entry[0].rule.x0 - rule.x0) < 3 && Math.abs(entry[0].rule.x1 - rule.x1) < 3);
    if (group) group.push({ rule, parts });
    else groups.push([{ rule, parts }]);
  }
  const aligned = (one, two) => one.parts.filter((part) => two.parts.some((other) => Math.abs(part.x - other.x) < 2 || Math.abs(part.end - other.end) < 2 || Math.abs(part.x + part.end - other.x - other.end) < 4)).length;
  for (const group of groups)
    for (const entry of group) if (group.some((other) => other !== entry && aligned(entry, other) >= 2)) found.add(entry.rule);
  return found;
}
/** Three-line and row-ruled tables: equal horizontal rules, no verticals. */
function bandTables(state, lines, sheet) {
  const groups = [],
    tables = [];
  for (const rule of state.horizontal) {
    if (rule.x1 - rule.x0 < 60) continue;
    const group = groups.find((entry) => Math.abs(entry[0].x0 - rule.x0) < 3 && Math.abs(entry[0].x1 - rule.x1) < 3);
    if (group) group.push(rule);
    else groups.push([rule]);
  }
  for (const group of groups) {
    group.sort((a, b) => a.y - b.y);
    for (let from = 0; from + 1 < group.length; ) {
      let found = null;
      for (let to = Math.min(group.length - 1, from + 200); to > from + (group.length > 2 ? 1 : 0) && !found; to--) {
        const own = lines.filter((line) => line.base > group[from].y && line.base < group[to].y && line.x >= group[from].x0 - 4 && right(line) <= group[from].x1 + 4);
        // The header may stand above the first rule.
        const head = lines.filter((line) => line.base <= group[from].y).at(-1);
        if (head && own.length && group[from].y - head.base < head.size * 1.4 && head.x >= group[from].x0 - 4 && right(head) <= group[from].x1 + 4) {
          const parts = fragments(head, 0.9),
            body = own.map((line) => fragments(line, 0.9)),
            slots = bands(body.filter((list) => list.length > 1).flat());
          if (parts.length > 1 && slots.length > 1 && parts.length <= slots.length && parts.every((part) => slots.filter((column) => part.x < column.end + 2 && right(part) > column.x - 2).length <= 1)) own.unshift(head);
        }
        if (own.length < 2 || group[to].y - group[from].y > state.height * 0.95) continue;
        // Text that runs past the rules stands between two tables.
        if (lines.some((line) => line.base > group[from].y && line.base < group[to].y && right(line) > group[from].x1 + 4 && fragments(line, 0.9).some((part) => part.x < group[from].x1 - line.size * 4 && right(part) > group[from].x1 + 4))) continue;
        const rules = group.slice(from, to + 1).map((rule) => rule.y);
        // A paragraph between two rules has no gutter shared by its lines.
        const table = alignedTable(own.map((line) => ({ parts: fragments(line, 0.9), base: line.base })), { rules, relaxed: true, edge: group[from].x1 });
        if (!table) continue;
        const crowded = own.some((line) => line.width > (group[from].x1 - group[from].x0) * 0.9 && fragments(line, 0.9).length === 1);
        if (crowded) continue;
        // Rules above the totals of a longer table do not bound a table.
        if (sheet && [lines[lines.indexOf(own[0]) - 1], lines[lines.indexOf(own.at(-1)) + 1]].some((line, side) => {
          const near = side ? own.at(-1) : own[0];
          return line && Math.abs(line.base - near.base) < near.size * 2.6 && fragments(line, 0.9).length > 1 && fragments(line, 0.9).every((part) => table.xs.slice(1, -1).every((x) => right(part) < x + 2 || part.x > x - 2));
        })) continue;
        found = { table, to };
      }
      if (!found) {
        from++;
        continue;
      }
      const { table, to } = found,
        rules = group.slice(from, to + 1);
      table.x = table.xs[0] = Math.min(table.xs[0], rules[0].x0);
      table.xs[table.xs.length - 1] = Math.max(table.xs.at(-1), rules[0].x1);
      table.width = table.xs.at(-1) - table.x;
      table.y = table.ys[0] = Math.min(table.ys[0], rules[0].y);
      table.ys[table.ys.length - 1] = rules.at(-1).y;
      table.height = rules.at(-1).y - table.y;
      const near = (y) => {
        const rule = rules.find((entry) => Math.abs(entry.y - y) < 1.5);
        return rule ? { color: rule.color, width: rule.width, dash: rule.dash } : null;
      };
      for (const cell of table.cells) cell.borders = { top: near(table.ys[cell.row]), bottom: near(table.ys[cell.row + cell.rowSpan]), left: null, right: null };
      table.rules = rules;
      tables.push(table);
      from = to;
    }
  }
  return tables;
}

/* ---------- drawings ---------- */
function clusterFigures(paths, pictures, reach) {
  const nodes = [
      ...paths.map((path) => ({ path, x: path.shown[0], y: path.shown[1], width: path.shown[2] - path.shown[0], height: path.shown[3] - path.shown[1] })),
      ...pictures.map((picture) => ({ picture, x: picture.x, y: picture.y, width: picture.width, height: picture.height })),
    ].sort((a, b) => a.x - b.x),
    parent = nodes.map((_, index) => index),
    root = (id) => {
      while (parent[id] !== id) id = parent[id] = parent[parent[id]];
      return id;
    };
  for (let a = 0; a < nodes.length; a++)
    for (let b = a + 1; b < nodes.length && nodes[b].x <= right(nodes[a]) + reach; b++) {
      const pad = nodes[a].picture && nodes[b].picture ? 0.8 : nodes[a].picture || nodes[b].picture ? 0 : reach;
      if (nodes[b].x <= right(nodes[a]) + pad && nodes[b].y <= bottom(nodes[a]) + pad && nodes[a].y <= bottom(nodes[b]) + pad) parent[root(b)] = root(a);
    }
  const groups = new Map();
  nodes.forEach((node, index) => {
    const id = root(index);
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(node);
  });
  return [...groups.values()].map((group) => {
    const x = Math.min(...group.map((node) => node.x)),
      y = Math.min(...group.map((node) => node.y));
    return {
      kind: 'figure',
      x,
      y,
      width: Math.max(...group.map(right)) - x,
      height: Math.max(...group.map(bottom)) - y,
      paths: group.filter((node) => node.path).map((node) => node.path).sort((a, b) => a.order - b.order),
      pictures: group.filter((node) => node.picture).map((node) => node.picture).sort((a, b) => a.order - b.order),
      items: [],
    };
  });
}

/* ---------- page analysis ---------- */
const luminance = (color) => (0.2126 * parseInt(color.slice(0, 2), 16) + 0.7152 * parseInt(color.slice(2, 4), 16) + 0.0722 * parseInt(color.slice(4, 6), 16)) / 255;
/** Light text needs the dark area it was printed on. Otherwise print it black. */
function keepLegible(items, page) {
  const covers = [
    ...(page.paths || []).filter((path) => path.fill).map((path) => ({ box: path.shown, light: luminance(path.fill) > 0.8, order: path.order })),
    ...(page.images || []).map((picture) => ({ box: [picture.x, picture.y, picture.x + picture.width, picture.y + picture.height], light: false, order: picture.order ?? 0 })),
  ].sort((a, b) => b.order - a.order);
  for (const item of items) {
    if (!/^[0-9a-f]{6}$/i.test(item.color || '') || luminance(item.color) <= 0.82) continue;
    const x = item.x + item.width / 2,
      y = item.base - item.fontSize * 0.35,
      under = covers.find(({ box }) => x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]);
    if ((!under || under.light) && !(Math.abs(item.rotation || 0) > 3)) item.color = '000000';
  }
  return items;
}
/** Level lines whose Chinese letters each lie on their left side. Word has a
 * cell direction for that, so the letters join the cell as level text. */
function layDown(tables, turned) {
  const lying = turned.filter((item) => Math.abs(item.rotation + 90) < 4 && [...item.text.trim()].length === 1 && CJK.test(item.text));
  if (lying.length < 3) return;
  for (const table of tables)
    for (const cell of table.cells) {
      const box = { x: table.xs[cell.column], y: table.ys[cell.row], width: table.xs[cell.column + cell.columnSpan] - table.xs[cell.column], height: table.ys[cell.row + cell.rowSpan] - table.ys[cell.row] },
        own = lying.filter((item) => inside(box, { x: item.x, y: item.y, width: item.width, height: item.height }));
      if (own.length < 3 || turned.filter((item) => inside(box, { x: item.x, y: item.y, width: item.width, height: item.height })).length > own.length * 1.2) continue;
      // Text turned as a whole runs upwards. This text runs right or down.
      const upwards = own.slice(1).filter((item, index) => Math.abs(item.x - own[index].x) < item.fontSize * 0.3 && item.y < own[index].y).length;
      if (upwards > own.length * 0.3) continue;
      cell.direction = 'lrTbV';
      const steps = own.slice(1).map((item, index) => (Math.abs(item.y - own[index].y) < item.fontSize * 0.2 ? item.x - own[index].x - item.fontSize : 0)).filter((step) => step > 0),
        loose = steps.length > own.length / 2;
      own.forEach((item, index) => {
        // The space that follows each letter, as on the source page.
        const next = [own[index + 1], own[index - 1]].find((other) => other && Math.abs(other.y - item.y) < item.fontSize * 0.2),
          extra = next ? Math.abs(next.x - item.x) - item.fontSize : 0,
          tracking = loose && extra > item.fontSize * 0.04 && extra < item.fontSize * 1.5 ? extra : 0;
        const middle = item.y + item.height / 2,
          base = middle + item.fontSize * 0.35;
        item.lying = true;
        cell.items.push({ ...item, tracking, rotation: 0, x: item.x + item.width / 2 - item.fontSize / 2, width: item.fontSize, y: middle - item.fontSize / 2, height: item.fontSize, base, top: base - item.fontSize * 0.85, low: base + item.fontSize * 0.2, baseline: [item.x, base], charX: null, spaceBefore: false, typedSpace: false });
      });
    }
}
function analysePage(page, context) {
  const area = page.width * page.height,
    all = keepLegible(prepare(page.items || []), page),
    turned = all.filter((item) => Math.abs(item.rotation || 0) > 3),
    state = { width: page.width, height: page.height, turned: turned.map(({ x, y, width, height }) => ({ x, y, width, height })), items: all.filter((item) => Math.abs(item.rotation || 0) <= 3) };
  let pictures = (page.images || []).map((picture, order) => ({ order, ...picture }));
  const { horizontal, vertical, fills, shapes } = classify(page.paths || []);
  state.shapes = shapes;
  state.horizontal = joinRulings(horizontal, 'y', 'x0', 'x1');
  state.vertical = joinRulings(vertical, 'x', 'y0', 'y1');
  const usedRules = new Set(),
    usedPaths = new Set(),
    claim = (rule) => {
      usedRules.add(rule);
      for (const part of rule.parts) usedPaths.add(part.path);
    };
  const furniture = context.furniture?.get(page);
  if (furniture) state.items = state.items.filter((item) => !furniture.has(item.text + '|' + Math.round(item.x) + '|' + Math.round(item.base)));

  const original = state.items.map((item) => ({ ...item }));

  const tables = ruledTables(state);
  let taken = new Set(tables.flatMap((table) => table.items));
  state.items = state.items.filter((item) => !taken.has(item));
  const inner = [];
  for (const table of tables)
    for (const rule of [...state.horizontal, ...state.vertical]) {
      const x = rule.x ?? (rule.x0 + rule.x1) / 2,
        y = rule.y ?? (rule.y0 + rule.y1) / 2;
      if (!(x >= table.x - 5 && x <= right(table) + 5 && y >= table.y - 5 && y <= bottom(table) + 5)) continue;
      // Loose rules inside a cell are underlines or blanks to fill in.
      if (table.grid.has(rule) || rule.x != null || rule.y < table.y + 5 || rule.y > bottom(table) - 5) claim(rule);
      else inner.push(rule);
    }
  state.horizontal = state.horizontal.filter((rule) => !usedRules.has(rule));
  state.vertical = state.vertical.filter((rule) => !usedRules.has(rule));
  // Thick and double rules are drawn with small corner pieces of their own.
  for (const path of page.paths || []) {
    const [x0, y0, x1, y1] = path.box;
    if (path.fill && Math.max(x1 - x0, y1 - y0) <= 5 && tables.some((table) => x0 >= table.x - 5 && x1 <= right(table) + 5 && y0 >= table.y - 5 && y1 <= bottom(table) + 5)) usedPaths.add(path);
  }

  // A slanted line from corner to corner divides a header cell.
  for (const path of shapes) {
    const [x0, y0, x1, y1] = path.box,
      points = path.commands.filter(([type]) => type !== 'Z');
    if (points.length > 5 || points.some(([type]) => type !== 'M' && type !== 'L') || (!path.stroke && points.length < 4)) continue;
    for (const table of tables)
      for (const cell of table.cells) {
        const edges = [table.xs[cell.column], table.ys[cell.row], table.xs[cell.column + cell.columnSpan], table.ys[cell.row + cell.rowSpan]];
        if (![x0, y0, x1, y1].every((value, index) => Math.abs(value - edges[index]) < 4)) continue;
        const falling = points.some(([, x, y]) => x - x0 < 2 && y - y0 < 2);
        cell.borders[falling ? 'tl2br' : 'tr2bl'] = { color: path.stroke || path.fill, width: Math.min(1, path.width || 0.5) };
        usedPaths.add(path);
      }
  }

  // Underlines and strike-throughs sit at a fixed height of a text line.
  const everything = [...state.items, ...tables.flatMap((table) => table.cells.flatMap((cell) => cell.items))];
  const marks = [];
  // Rules of one length under lines of aligned columns divide the rows of a table.
  const dividers = rowRules(state.horizontal, state.items);
  for (const rule of [...state.horizontal]) {
    if (rule.width > 2.5 || dividers.has(rule)) continue;
    const hit = everything.filter((item) => rule.y > item.base - item.fontSize * 0.42 && rule.y < item.base + item.fontSize * 0.28 && Math.min(right(item), rule.x1) - Math.max(item.x, rule.x0) > item.fontSize * 0.3);
    if (!hit.length) continue;
    const from = Math.min(...hit.map((item) => item.x)),
      to = Math.max(...hit.map(right)),
      size = hit[0].fontSize;
    if (rule.x0 < from - size * 0.8 || rule.x1 > to + size * 0.8) continue;
    marks.push({ rule, hit });
    claim(rule);
  }
  state.horizontal = state.horizontal.filter((rule) => !usedRules.has(rule));
  // A rule beside words on their baseline is a blank to fill in.
  const blanks = [];
  for (const rule of state.horizontal) {
    if (rule.width > 1.5 || rule.x1 - rule.x0 < 8 || dividers.has(rule)) continue;
    // The foot of a small box is part of the box.
    if ([rule.x0, rule.x1].every((x) => state.vertical.some((side) => Math.abs(side.x - x) < 1.5 && side.y0 < rule.y - 2 && side.y1 > rule.y - 1.5))) continue;
    const cell = tables.flatMap((table) => table.cells.filter((entry) => (rule.x0 + rule.x1) / 2 > table.xs[entry.column] && (rule.x0 + rule.x1) / 2 < table.xs[entry.column + entry.columnSpan] && rule.y > table.ys[entry.row] && rule.y < table.ys[entry.row + entry.rowSpan]))[0],
      line = (cell ? cell.items : state.items).filter((item) => rule.y > item.base - item.fontSize * 0.05 && rule.y < item.base + item.fontSize * 0.35),
      near = line.filter((item) => item.x < rule.x1 + item.fontSize * 3 && right(item) > rule.x0 - item.fontSize * 3).sort((a, b) => a.x - b.x);
    if (!near.length) continue;
    const size = near[0].fontSize,
      over = near.filter((item) => Math.min(right(item), rule.x1) - Math.max(item.x, rule.x0) > size * 0.3);
    // A rule that starts with the words and runs far past them is a divider.
    if (over.length && rule.x0 < near[0].x + 1 && rule.x1 > right(near.at(-1)) + size * 1.5) continue;
    let from = rule.x0;
    const gaps = [];
    for (const item of over) {
      gaps.push([from, item.x]);
      from = Math.max(from, right(item));
    }
    gaps.push([from, rule.x1]);
    for (const [x0, x1] of gaps) {
      if (x1 - x0 < size * 0.6) continue;
      const twin = near.reduce((best, item) => (Math.abs(item.x - x1) < Math.abs(best.x - x1) ? item : best));
      blanks.push({ cell, item: { ...twin, text: '_'.repeat(Math.max(1, Math.round((x1 - x0) / (size * 0.5)))), x: x0, width: x1 - x0, charX: null, baseline: [x0, twin.base], fontSize: size, bold: false, underline: false, shade: null, spaceBefore: false, typedSpace: false, color: twin.color } });
    }
    if (over.length) marks.push({ rule, hit: over });
    claim(rule);
  }
  for (const { cell, item } of blanks) (cell ? cell.items : state.items).push(item);
  for (const rule of inner) claim(rule);
  // The final check for lost text has to expect these as well.
  const drawn = blanks.map(({ item }) => ({ ...item }));
  state.horizontal = state.horizontal.filter((rule) => !usedRules.has(rule));
  const divide = (item, from, to, change) => {
    const output = [];
    let start = 0,
      end = item.text.length;
    const middle = (index) => item.x + (item.charX ? (item.charX[index] + item.charX[index + 1]) / 2 : (item.width * (index + 0.5)) / item.text.length);
    while (start < end && middle(start) < from) start++;
    while (end > start && middle(end - 1) > to) end--;
    if (end <= start) return [item];
    if (start) output.push((cutItem(item, 0, start)));
    output.push(({ ...cutItem(item, start, end), ...change }));
    if (end < item.text.length) output.push((cutItem(item, end, item.text.length)));
    return output.filter((part) => part.text.trim() || output.length === 1);
  };
  const replace = (old, parts) => {
    const at = state.items.indexOf(old);
    if (at >= 0) state.items.splice(at, 1, ...parts);
    else
      for (const table of tables)
        for (const cell of table.cells) {
          const place = cell.items.indexOf(old);
          if (place >= 0) cell.items.splice(place, 1, ...parts);
        }
  };
  for (const { rule, hit } of marks)
    for (const item of hit) replace(item, divide(item, rule.x0 - 1, rule.x1 + 1, rule.y < item.base - item.fontSize * 0.12 ? { strike: true } : { underline: true }));

  // Filled rectangles: cell shading, boxes, highlights or a page background.
  const boxes = [],
    visible = fills.filter((fill) => fill.color !== 'FFFFFF' || state.items.length === 0);
  const backdrop = [];
  for (const fill of visible) {
    const table = tables.find((entry) => fill.x + fill.width / 2 > entry.x && fill.x + fill.width / 2 < right(entry) && fill.y + fill.height / 2 > entry.y && fill.y + fill.height / 2 < bottom(entry));
    if (table && fill.width <= table.width + 6 && fill.height <= table.height + 6) {
      usedPaths.add(fill.path);
      let whole = false;
      for (const cell of table.cells) {
        const x0 = table.xs[cell.column], x1 = table.xs[cell.column + cell.columnSpan], y0 = table.ys[cell.row], y1 = table.ys[cell.row + cell.rowSpan];
        const shared = Math.max(0, Math.min(right(fill), x1) - Math.max(fill.x, x0)) * Math.max(0, Math.min(bottom(fill), y1) - Math.max(fill.y, y0));
        if (shared > (x1 - x0) * (y1 - y0) * 0.6) {
          cell.shade = fill.color;
          whole = true;
        }
      }
      if (!whole)
        for (const cell of table.cells)
          for (const item of [...cell.items]) if (inside(fill, item)) replace(item, divide(item, fill.x - 1, right(fill) + 1, { shade: fill.color }));
      continue;
    }
    if (fill.width * fill.height > area * 0.5) {
      backdrop.push(fill.path);
      usedPaths.add(fill.path);
      continue;
    }
    const own = state.items.filter((item) => inside(fill, item) || (item.base > fill.y && item.base < bottom(fill) + 2 && Math.min(right(item), right(fill)) - Math.max(item.x, fill.x) > item.fontSize * 0.5));
    if (!own.length) continue;
    const size = Math.max(...own.map((item) => item.fontSize)),
      left = Math.min(...own.map((item) => item.x)),
      end = Math.max(...own.map(right));
    // Words right beside the colour, on the same line, mean a highlight.
    const inLine = state.items.some((item) => !own.includes(item) && Math.abs(item.base - own[0].base) < 1.5 && (Math.abs(item.x - right(fill)) < size * 1.5 || Math.abs(fill.x - right(item)) < size * 1.5));
    if (fill.height <= size * 1.9 && (inLine || fill.width <= end - left + size * 1.2 || own.some((item) => item.x < fill.x - 1 || right(item) > right(fill) + 1))) {
      for (const item of own) replace(item, divide(item, fill.x - 1, right(fill) + 1, { shade: fill.color }));
      usedPaths.add(fill.path);
    } else if (own.every((item) => item.x >= fill.x - 2 && right(item) <= right(fill) + 2)) boxes.push(fill);
  }
  // Rounded callouts are curves. Treat one as a box when it frames text.
  for (const path of shapes) {
    const [x, y, end, low] = path.box,
      box = { x, y, width: end - x, height: low - y, color: path.fill, stroke: path.stroke && { color: path.stroke, width: path.width, dash: path.dash }, path };
    if (box.width < 40 || box.height < 12 || box.width * box.height > area * 0.5) continue;
    const points = path.commands.filter(([type]) => type !== 'Z').map((command) => command.slice(-2)),
      edges = points.filter(([a, b]) => Math.min(a - x, end - a, b - y, low - b) < 0.5).length;
    const own = state.items.filter((item) => inside(box, item));
    if (own.length && edges === points.length && sum(own.map((item) => item.width * item.fontSize)) > box.width * box.height * 0.08 && !(path.fill === null && !path.stroke)) boxes.push(box);
  }
  const framed = [];
  for (const box of boxes.sort((a, b) => a.width * a.height - b.width * b.height)) {
    const own = state.items.filter((item) => inside(box, item));
    if (!own.length || boxes.some((other) => other !== box && !other.gone && other.width * other.height < box.width * box.height && other.x >= box.x - 1 && right(other) <= right(box) + 1 && other.y >= box.y - 1 && bottom(other) <= bottom(box) + 1)) {
      box.gone = true;
      continue;
    }
    // Shaded table rows stay available to the alignment test below.
    const rows = buildLines([...own]);
    if (rows.length <= 2 && rows.some((line) => fragments(line).length > 2) && !box.stroke) {
      for (const item of own) item.rowShade = box.color;
      usedPaths.add(box.path);
      continue;
    }
    usedPaths.add(box.path);
    const gone = new Set(own);
    state.items = state.items.filter((item) => !gone.has(item));
    framed.push({ kind: 'table', path: box.path, x: box.x, y: box.y, width: box.width, height: box.height, xs: [box.x, right(box)], ys: [box.y, bottom(box)], ruled: true, frame: true, items: own,
      cells: [{ row: 0, column: 0, rowSpan: 1, columnSpan: 1, items: own, shade: box.color, borders: box.stroke ? { top: box.stroke, bottom: box.stroke, left: box.stroke, right: box.stroke } : {} }] });
  }

  let lines = markAnchors(buildLines(state.items), context.sheet);
  const banded = bandTables(state, lines, context.sheet);
  taken = new Set(banded.flatMap((table) => table.items));
  if (taken.size) {
    state.items = state.items.filter((item) => !taken.has(item));
    lines = buildLines(state.items);
    for (const table of banded) table.rules.forEach(claim);
    state.horizontal = state.horizontal.filter((rule) => !usedRules.has(rule));
  }

  // Remaining paths form drawings. Long lone rules stay rules.
  const rules = [];
  const rest = (page.paths || []).filter((path) => !usedPaths.has(path) && !(path.fill === 'FFFFFF' && !path.stroke));
  const lone = new Set();
  for (const rule of state.horizontal)
    if (rule.x1 - rule.x0 > 36 && rule.parts.every((part) => part.path.box[3] - part.path.box[1] <= 3)) {
      const near = rest.filter((path) => !rule.parts.some((part) => part.path === path) && path.box[0] < rule.x1 + 3 && path.box[2] > rule.x0 - 3 && path.box[1] < rule.y + 4 && path.box[3] > rule.y - 4);
      if (near.length) continue;
      rules.push({ kind: 'rule', x: rule.x0, y: rule.y, width: rule.x1 - rule.x0, height: 0.1, color: rule.color, weight: rule.width, dash: rule.dash });
      for (const part of rule.parts) lone.add(part.path);
    }
  // Boxes joined by arrows are one diagram, not a pile of small tables.
  const charts = [];
  {
    const boxes = [...tables.filter((table) => table.frame), ...framed].filter((box) => box.cells[0].borders?.top || box.path),
      links = rest.filter((path) => !lone.has(path) && path.box[2] - path.box[0] < page.width * 0.6),
      nodes = [...boxes.map((box) => ({ box, x: box.x, y: box.y, width: box.width, height: box.height })), ...links.map((path) => ({ path, x: path.box[0], y: path.box[1], width: path.box[2] - path.box[0], height: path.box[3] - path.box[1] }))];
    const seen = new Set();
    for (const first of nodes.length < 600 ? nodes : []) {
      if (!first.box || seen.has(first)) continue;
      const group = [first];
      seen.add(first);
      for (const node of group)
        for (const other of nodes)
          if (!seen.has(other) && !(node.box && other.box) && other.x <= right(node) + 5 && right(other) >= node.x - 5 && other.y <= bottom(node) + 5 && bottom(other) >= node.y - 5) {
            seen.add(other);
            group.push(other);
          }
      if (group.filter((node) => node.box).length < 2) continue;
      const own = group.filter((node) => node.box).map((node) => node.box),
        x = Math.min(...group.map((node) => node.x)),
        y = Math.min(...group.map((node) => node.y));
      for (const list of [tables, framed]) for (const box of own) if (list.includes(box)) list.splice(list.indexOf(box), 1);
      for (const node of group) if (node.path) usedPaths.add(node.path);
      charts.push({ kind: 'figure', x, y, width: Math.max(...group.map(right)) - x, height: Math.max(...group.map(bottom)) - y, pictures: [], items: own.flatMap((box) => box.items), paths: [...own.map((box) => ({ ...(box.path || framePath(box)), fill: box.cells[0].shade || null })), ...group.filter((node) => node.path).map((node) => node.path)] });
    }
    if (charts.length) for (let index = rest.length - 1; index >= 0; index--) if (usedPaths.has(rest[index])) rest.splice(index, 1);
  }
  const cellPictures = [];
  pictures = pictures.filter((picture) => {
    if (picture.width < 3 || picture.height < 3) return false;
    const table = [...tables, ...framed].find((entry) => inside(entry, picture) && picture.width <= entry.width + 4 && picture.height <= entry.height + 4);
    if (!table) return true;
    const column = table.xs.findIndex((edge, index) => index && picture.x + picture.width / 2 < edge) - 1,
      row = table.ys.findIndex((edge, index) => index && picture.y + picture.height / 2 < edge) - 1;
    const cell = table.cells.find((entry) => entry.row <= row && entry.row + entry.rowSpan > row && entry.column <= column && entry.column + entry.columnSpan > column);
    if (!cell) return true;
    (cell.pictures ||= []).push(picture);
    cellPictures.push(picture);
    return false;
  });
  const figures = [],
    behind = backdrop.length ? [{ kind: 'figure', x: 0, y: 0, width: page.width, height: page.height, paths: backdrop, pictures: [], items: [] }] : [];
  for (const figure of clusterFigures(rest.filter((path) => !lone.has(path)), pictures, 5)) {
    if (figure.width < 2 && figure.height < 2) continue;
    // The drop shadow of a box adds nothing without its box.
    if (figure.paths.length === 1 && !figure.pictures.length && [...framed, ...tables.filter((table) => table.frame)].some((box) => Math.abs(box.x - figure.x) < 8 && Math.abs(box.y - figure.y) < 8 && Math.abs(box.width - figure.width) < 6 && Math.abs(box.height - figure.height) < 6)) continue;
    if (figure.paths.length > 1500 || sum(figure.paths.map((path) => path.commands.length)) > 30000) {
      context.warn('reverse.warnings.figureSkipped');
      continue;
    }
    const own = state.items.filter((item) => inside(figure, item, figure.paths.length ? 2 : 0));
    const chars = sum(own.map((item) => item.text.length));
    if (figure.width * figure.height > area * 0.6 || chars > 600) {
      // Large artwork sits behind the text so that the text stays editable.
      if (!page.scanned) behind.push(figure);
      continue;
    }
    if (figure.paths.length >= 6) {
      // Axis labels sit just outside the drawn area.
      const others = lines.map((line) => fragments(line));
      for (const parts of others)
        for (const part of parts)
          if (!part.items.some((item) => own.includes(item)) && part.text.length <= 10 && (parts.length >= 3 || /^[-+$€£¥]?[\d.,]+%?$/.test(part.text.trim())) && inside(figure, part, 16)) own.push(...part.items);
    }
    if (own.length && figure.paths.length + figure.pictures.length > 0 && (figure.paths.length || chars < 200)) {
      figure.items = own;
      const gone = new Set(own);
      state.items = state.items.filter((item) => !gone.has(item));
      const x = Math.min(figure.x, ...own.map((item) => item.x)),
        y = Math.min(figure.y, ...own.map((item) => item.top));
      figure.width = Math.max(right(figure), ...own.map(right)) - x;
      figure.height = Math.max(bottom(figure), ...own.map((item) => item.low)) - y;
      figure.x = x;
      figure.y = y;
      lines = buildLines(state.items);
    }
    figures.push(figure);
  }
  figures.push(...charts);
  // Labelled drawings that overlap keep their places only as one drawing.
  for (let first = 0; first < figures.length; first++)
    for (let second = figures.length - 1; second > first; second--) {
      const [a, b] = [figures[first], figures[second]];
      if (!a.items.length || !b.items.length || Math.min(right(a), right(b)) - Math.max(a.x, b.x) < 3 || Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) < 3) continue;
      const x = Math.min(a.x, b.x),
        y = Math.min(a.y, b.y);
      figures[first] = { ...a, x, y, width: Math.max(right(a), right(b)) - x, height: Math.max(bottom(a), bottom(b)) - y, paths: [...a.paths, ...b.paths], pictures: [...a.pictures, ...b.pictures], items: [...a.items, ...b.items] };
      figures.splice(second, 1);
      second = figures.length;
    }
  // Artwork underneath a box, a table or another figure is a backdrop.
  for (const figure of [...figures]) {
    if (figure.items.length) continue;
    const under = [...tables, ...banded, ...framed, ...figures.filter((other) => other.width * other.height > figure.width * figure.height)].some((other) => {
      const width = Math.min(right(other), right(figure)) - Math.max(other.x, figure.x),
        height = Math.min(bottom(other), bottom(figure)) - Math.max(other.y, figure.y);
      return other !== figure && width > 0 && height > 0 && width * height > figure.width * figure.height * 0.5;
    });
    if (!under) continue;
    figures.splice(figures.indexOf(figure), 1);
    behind.push(figure);
  }
  // Quarter-turned text inside a table cell keeps its direction there.
  const loose = [];
  layDown(tables, turned);
  for (const item of turned) {
    if (item.lying) continue;
    const cell = tables.flatMap((table) => table.cells.map((entry) => ({ entry, box: { x: table.xs[entry.column], y: table.ys[entry.row], width: table.xs[entry.column + entry.columnSpan] - table.xs[entry.column], height: table.ys[entry.row + entry.rowSpan] - table.ys[entry.row] } }))).find(({ box }) => item.x + item.width / 2 >= box.x && item.x + item.width / 2 <= right(box) && item.y + item.height / 2 >= box.y && item.y + item.height / 2 <= bottom(box));
    if (cell && !cell.entry.items.length && Math.abs(Math.abs(item.rotation) - 90) < 4) (cell.entry.turned ||= []).push(item);
    else if (cell) cell.entry.items.push({ ...item, rotation: 0 });
    else if (!figures.some((figure) => figure.paths.length && inside(figure, { x: item.x, y: item.y, width: item.width, height: item.height }) && figure.items.push(item))) loose.push(item);
  }
  // Level text in a cell of vertical writing keeps its place on the page.
  for (const table of tables)
    for (const cell of table.cells) {
      const strips = levelStrips(cell, { x: table.xs[cell.column], y: table.ys[cell.row], width: table.xs[cell.column + cell.columnSpan] - table.xs[cell.column], height: table.ys[cell.row + cell.rowSpan] - table.ys[cell.row] });
      if (!strips.length) continue;
      cell.items = cell.items.filter((item) => !strips.some((strip) => strip.includes(item)));
      for (const strip of strips) {
        const [first] = strip,
          item = { ...first, text: strip.map((part) => part.text).join(''), width: right(strip.at(-1)) - first.x, charX: null },
          frame = (page.paths || []).find((path) => path.stroke && path.box && path.box[0] < first.x && path.box[2] > right(item) && path.box[1] < first.base - first.fontSize * 0.5 && path.box[3] > first.base && path.box[3] - path.box[1] < first.fontSize * 4 && path.box[2] - path.box[0] < item.width * 2);
        behind.push(frame ? { kind: 'figure', x: frame.box[0], y: frame.box[1], width: frame.box[2] - frame.box[0], height: frame.box[3] - frame.box[1], paths: [frame], pictures: [], items: [item] } : { kind: 'figure', x: item.x, y: item.y, width: item.width, height: item.height, paths: [], pictures: [], items: strip.some((part) => part.fontSize !== first.fontSize) ? strip : [item], note: true });
      }
    }
  return { page, original: [...original, ...drawn], items: state.items, lines, tables: [...tables, ...banded, ...framed], figures, behind, rules, turned: loose };
}

/* ---------- columns ---------- */
/** Looks for a vertical gap that many lines share. asTable accepts rows with
 * wrapped cells, otherwise the two sides must read as separate columns. */
function findGutter(atoms, asTable, sheet) {
  const flow = atoms.filter((atom) => atom.kind === 'line');
  if (flow.length < (asTable ? 6 : 8)) return null;
  const centres = [];
  for (let a = 0; a < flow.length; a++)
    for (let b = a + 1; b < flow.length && b < a + 24; b++) {
      const [first, second] = flow[a].x < flow[b].x ? [flow[a], flow[b]] : [flow[b], flow[a]];
      if (second.x - right(first) >= 6 && second.x - right(first) < 260 && first.y < bottom(second) && second.y < bottom(first)) centres.push(second.x - 3);
    }
  if (centres.length < 3) return null;
  const counts = new Map();
  for (const value of centres) counts.set(Math.round(value / 3), (counts.get(Math.round(value / 3)) || 0) + 1);
  const candidates = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 16).map(([key]) => key * 3);
  const ordered = [...atoms].filter((atom) => !(asTable && atom.kind === 'rule')).sort((a, b) => a.y - b.y);
  let best = null;
  for (const centre of candidates) {
    const isLeft = (atom) => right(atom) <= centre + 1,
      isRight = (atom) => atom.x >= centre - 1.5;
    let run = [];
    const runs = [run];
    for (const atom of ordered) {
      if (!isLeft(atom) && !isRight(atom)) {
        run = [];
        runs.push(run);
      } else run.push(atom);
    }
    for (let part of runs) {
      let left = part.filter(isLeft),
        other = part.filter(isRight);
      if (left.length < (asTable ? 2 : 3) || other.length < 3) continue;
      const start = Math.max(Math.min(...left.map((atom) => atom.y)), Math.min(...other.map((atom) => atom.y))),
        size = median(part.filter((atom) => atom.kind === 'line').map((atom) => atom.size)) || 10;
      part = part.filter((atom) => bottom(atom) > start + (asTable ? size * 0.3 : -size * 0.6));
      left = part.filter(isLeft);
      other = part.filter(isRight);
      if (!left.length || !other.length) continue;
      // Text far below the end of the other side starts a new region.
      const floor = Math.min(Math.max(...left.map(bottom)), Math.max(...other.map(bottom)));
      let edge = floor;
      for (const atom of part.filter((entry) => entry.y > floor - size * 0.3).sort((a, b) => a.y - b.y)) {
        if (atom.y - edge > size * (asTable ? 0.75 : 3.5)) break;
        edge = Math.max(edge, bottom(atom));
      }
      part = part.filter((atom) => atom.y <= edge - size * 0.3);
      left = part.filter(isLeft);
      other = part.filter(isRight);
      if (!left.length || !other.length) continue;
      const gutter = Math.min(...other.map((atom) => atom.x)) - Math.max(...left.map(right));
      if (gutter < Math.max(6, size * 0.6)) continue;
      const height = Math.max(...part.map(bottom)) - Math.min(...part.map((atom) => atom.y));
      if (height < size * 4) continue;
      if (best && part.length <= best.part.length) continue;
      const rows = tableLike(left, other);
      if (asTable) {
        if (!rows || part.some((atom) => atom.kind !== 'line')) continue;
        const table = wrappedTable(part, atoms, size, sheet);
        if (table) best = { part, table };
      } else if (!rows && columnLike(left, other, size)) best = { part, left, right: other };
    }
  }
  return best;
}
/** In a table one side pauses until the next row starts on a shared baseline. */
function tableLike(left, other) {
  const read = (side) => {
    const lines = side.filter((atom) => atom.kind === 'line').sort((a, b) => a.base - b.base),
      steps = lines.slice(1).map((line, index) => line.base - lines[index].base).filter((step) => step > 2),
      pitch = steps.length ? percentile(steps, 0.25) : 0;
    let blank = 0;
    const restarts = [];
    for (let index = 1; index < lines.length; index++) {
      const step = lines[index].base - lines[index - 1].base;
      if (step > pitch * 1.75) {
        blank += step - pitch;
        restarts.push(lines[index]);
      }
    }
    return { lines, restarts, share: blank / Math.max(1, lines.at(-1)?.base - lines[0]?.base) };
  };
  const a = read(left),
    b = read(other);
  if (!a.lines.length || !b.lines.length) return false;
  const [sparse, dense] = a.share > b.share ? [a, b] : [b, a];
  if (sparse.share < 0.2) return false;
  const shared = sparse.restarts.filter((line) => dense.lines.some((next) => Math.abs(next.base - line.base) < 1.2)).length;
  return shared >= Math.max(1, sparse.restarts.length * 0.7) && Math.abs(a.lines[0].base - b.lines[0].base) < a.lines[0].size;
}
function wrappedTable(part, atoms, size, sheet) {
  const rows = [];
  for (const atom of [...part].sort((a, b) => a.base - b.base || a.x - b.x)) {
    const last = rows.at(-1);
    if (last && Math.abs(last.base - atom.base) < size * 0.25) last.parts.push(atom);
    else rows.push({ base: atom.base, parts: [atom] });
  }
  for (const row of rows) row.parts.sort((a, b) => a.x - b.x);
  if (rows.filter((row) => row.parts[0] && readMarker(row.parts[0]) && row.parts[0].text.trim().length <= 4).length > rows.length * 0.3) return null;
  const top = Math.min(...part.map((atom) => atom.y)),
    low = Math.max(...part.map(bottom)),
    rules = atoms.filter((atom) => atom.kind === 'rule' && atom.y > top - size && atom.y < low + size);
  const table = alignedTable(rows, { rules: rules.map((rule) => rule.y), edge: Math.max(...atoms.map(right)), sheet });
  if (!table) return null;
  const near = (y) => {
    const rule = rules.find((entry) => Math.abs(entry.y - y) < 2);
    return rule ? { color: rule.color, width: rule.weight, dash: rule.dash } : null;
  };
  for (const rule of rules) {
    if (Math.abs(rule.y - table.ys[0]) < size) table.ys[0] = table.y = Math.min(rule.y, table.ys[0]);
    if (Math.abs(rule.y - table.ys.at(-1)) < size) table.ys[table.ys.length - 1] = rule.y;
  }
  table.height = table.ys.at(-1) - table.y;
  for (const cell of table.cells) cell.borders = { top: near(table.ys[cell.row]), bottom: near(table.ys[cell.row + 1]), left: null, right: null };
  table.used = new Set([...part, ...rules]);
  return table;
}
function columnLike(left, other, size) {
  const read = (side) => {
    const lines = side.filter((atom) => atom.kind === 'line'),
      wide = percentile(lines.map((line) => line.width), 0.9);
    return {
      lines,
      wide,
      full: lines.filter((line) => line.width > wide * 0.75).length / Math.max(1, lines.length),
      units: median(lines.map((line) => [...line.text].reduce((total, char) => total + (CJK.test(char) ? 2 : 1), 0))),
      digits: lines.filter((line) => /^[\s\d.,%$()+-]+$/.test(line.text)).length / Math.max(1, lines.length),
    };
  };
  const a = read(left),
    b = read(other);
  if (a.lines.length < 3 || b.lines.length < 3) return false;
  if (a.digits > 0.4 || b.digits > 0.4) return false;
  const prose = (side) => side.full >= 0.5 && side.units >= 16 && side.wide > size * 9;
  if (prose(a) && prose(b)) return true;
  if (Math.min(a.lines.length, b.lines.length) < 4 || a.units < 10 || b.units < 10) return false;
  // Independent baselines: the two sides are separate texts, not table rows.
  const aligned = a.lines.filter((line) => b.lines.some((next) => Math.abs(next.base - line.base) < 1)).length / Math.min(a.lines.length, b.lines.length);
  return aligned < 0.35;
}
function regions(atoms, context, depth = 0) {
  if (!atoms.length) return [];
  for (let count = 0; count < 12; count++) {
    const spotted = findGutter(atoms, true, context.sheet);
    if (!spotted) break;
    let { table } = spotted;
    if (context.sheet) {
      // One table for the whole run keeps the worksheet columns in line.
      const lines = atoms.filter((atom) => atom.kind === 'line'),
        rows = tablesIn(buildLines(lines.flatMap((line) => line.items)), true).find((entry) => spotted.part.every((atom) => entry.items.includes(atom.items[0])));
      if (rows) table = Object.assign(rows, { used: new Set(lines.filter((line) => rows.items.includes(line.items[0]))) });
    }
    atoms = [...atoms.filter((atom) => !table.used.has(atom)), cellBlocks(table, context)];
  }
  const found = depth < 6 ? findGutter(atoms, false) : null;
  if (!found) return [{ columns: [atoms] }];
  const inside = new Set(found.part),
    top = Math.min(...found.part.map((atom) => atom.y)),
    low = Math.max(...found.part.map(bottom)),
    middle = (atom) => atom.y + atom.height / 2;
  const above = atoms.filter((atom) => !inside.has(atom) && middle(atom) < (top + low) / 2),
    below = atoms.filter((atom) => !inside.has(atom) && middle(atom) >= (top + low) / 2);
  // A side that is itself columns all the way down adds to the same region.
  const split = (side) => {
    const parts = regions(side, context, depth + 1);
    return parts.length === 1 ? parts[0].columns : [side];
  };
  return [...regions(above, context, depth + 1), { columns: [...split(found.left), ...split(found.right)] }, ...regions(below, context, depth + 1)];
}

/* ---------- paragraphs ---------- */
function wordWidth(line) {
  const text = line.text.trimStart();
  let length = 1;
  if (CJK.test(text[0])) while (length < text.length && CLOSING.test(text[length])) length++;
  else while (length < text.length && !/\s/.test(text[length]) && !CJK.test(text[length])) length++;
  let units = 0;
  const unit = (char) => (CJK.test(char) ? 1 : 0.5);
  for (const char of text.slice(0, length)) units += unit(char);
  const total = sum([...text].map(unit)),
    solid = sum(line.items.map((item) => item.width));
  return (solid * units) / Math.max(1, total);
}
const wholeBold = (line) => line.items.every((item) => item.bold);
/** Short lines of like length are entries. A paragraph that narrow is rare. */
const wide = (lines, bounds, edge) => median(lines.map((line) => line.text.length)) > 28 || edge - bounds.left > median(lines.map((line) => line.size)) * 14 || edge > bounds.left + (bounds.right - bounds.left) * 0.5;
function paragraphs(lines, bounds, context) {
  const output = [];
  if (!lines.length) return output;
  const edge = Math.max(...lines.map(right)),
    span = bounds.right - bounds.left;
  // Lines ending near a common edge show where the text was wrapped.
  const follows = (line, next) => next && next.base - line.base < Math.max(line.size * 1.95, (context.pitch(line.size) || 0) * 1.22);
  const near = lines.filter((line, index) => right(line) > edge - span * 0.08 && (follows(line, lines[index + 1]) || (index && follows(lines[index - 1], line)))).length;
  const prose = bounds.fixed || wide(lines, bounds, edge);
  const wrapped = (near >= 3 && prose) || (near >= 2 && edge > bounds.left + span * 0.75) || edge > bounds.left + span * 0.92;
  const limit = wrapped || bounds.fixed ? (bounds.fixed ? Math.max(edge, bounds.right - bounds.pad) : edge) : Math.max(edge, bounds.right);
  // A line that reaches the edge was wrapped, so the step after it is the pitch
  // of this very text. The page as a whole may be set tighter.
  const wraps = lines.slice(1).map((line, index) => ({ size: line.size, step: line.base - lines[index].base, full: right(lines[index]) > edge - line.size * 1.6 && Math.abs(lines[index].size - line.size) < 0.3 })).filter((entry) => entry.full && entry.step > entry.size * 0.9 && entry.step < entry.size * 2.4);
  const pitchOf = (size) => {
    const own = wraps.filter((entry) => Math.abs(entry.size - size) < 0.3).map((entry) => entry.step),
      best = own.map((step) => [step, own.filter((other) => Math.abs(other - step) < 0.6).length]).sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    return best?.[1] >= 2 ? best[0] : context.pitch(size);
  };
  let current = null;
  const start = (line, marker) => {
    current = { kind: 'p', lines: [line], marker, limit, left: bounds.left };
    if (marker) current.textX = markerEnd(line, marker);
    output.push(current);
  };
  for (const line of lines) {
    const marker = readMarker(line);
    line.tabbed = fragments(line, 2).length > 1 && !(marker && fragments(line, 2).length === 2 && fragments(line, 2)[0].text.trim() === marker.text);
    line.leader = LEADER.test(line.text);
    if (!current) {
      start(line, marker);
      continue;
    }
    const previous = current.lines.at(-1),
      size = Math.min(previous.size, line.size),
      pitch = line.base - previous.base;
    const usual = current.lines.length > 1 ? current.lines[1].base - current.lines[0].base : pitchOf(line.size);
    let fresh =
      line.tabbed || previous.tabbed || previous.leader ||
      Math.abs(line.size - previous.size) > size * 0.12 ||
      pitch > (usual ? usual * 1.22 + 0.6 : size * (CJK.test(line.text) ? 1.95 : 1.7)) || pitch < size * 0.6 ||
      (wholeBold(previous) !== wholeBold(line) && (wholeBold(previous) ? current.lines.every(wholeBold) : false) && !line.items[0].bold);
    if (!fresh) {
      const centred = Math.abs(line.x + right(line) - previous.x - right(previous)) < 3 && Math.abs(line.x - previous.x) > 2;
      // Letter-spaced lines are titles. They were broken by hand.
      const title = [previous, line].every((entry) => entry.items.some((item) => item.tracking));
      const spare = centred ? limit - bounds.left - previous.width : (title ? Math.max(limit, bounds.right) : previous.width > size * 8 ? Math.min(limit, bounds.reach ?? limit) : limit) - right(previous),
        mixed = CJK.test(line.text.trimStart()[0]);
      const need = wordWidth(line) + (mixed ? 0 : size * 0.25);
      const slack = centred || title ? 0 : mixed ? size * 0.9 : size * 0.3;
      if (title && !centred && spare > size * 0.6) fresh = true;
      else if (need < spare - slack) fresh = true;
      else if (ENDING.test(previous.text) && spare > size * (mixed ? 1.1 : 0.6) && /[。！？]$/.test(previous.text)) fresh = true;
      const listed = !!current.marker,
        bodyX = listed ? current.textX : current.lines.length > 1 ? current.lines[1].x : null;
      if (!fresh && marker) {
        const sameList = output.some((entry) => entry.marker && Math.abs(entry.lines[0].x - line.x) < 2);
        if (marker.bullet ? !/[-–—*·‧－]/.test(marker.bullet) || sameList : sameList || listed || ENDING.test(previous.text)) fresh = true;
      }
      if (!fresh && !centred) {
        if (bodyX == null) {
          const shift = previous.x - line.x;
          if (shift > size * 5) fresh = true;
          else if (shift < -size * 5) fresh = true;
        } else if (listed ? line.x < current.lines[0].x - size * 0.5 || line.x > bodyX + size * 1.2 : Math.abs(line.x - bodyX) > size * 0.8) fresh = true;
      }
    }
    if (fresh) start(line, marker);
    else current.lines.push(line);
  }
  for (const paragraph of output) finish(paragraph, bounds, context);
  return output;
}
function finish(paragraph, bounds, context) {
  const { lines, limit } = paragraph,
    first = lines[0],
    size = first.size,
    width = limit - bounds.left;
  paragraph.size = size;
  paragraph.x = Math.min(...lines.map((line) => line.x));
  paragraph.width = Math.max(...lines.map(right)) - paragraph.x;
  const steps = lines.slice(1).map((line, index) => line.base - lines[index].base),
    usual = context.pitch(size),
    tight = lines.some((line) => CJK.test(line.text)) ? 1.45 : 1.2;
  paragraph.pitch = steps.length ? median(steps) : clamp(usual || size * tight, size * 1.1, size * 1.8);
  paragraph.y = first.base - paragraph.pitch * 0.8;
  paragraph.height = lines.at(-1).base + paragraph.pitch * 0.2 - paragraph.y;
  paragraph.text = lines.map((line) => line.text).join('\n');
  const lefts = lines.map((line) => line.x - bounds.left),
    rights = lines.map((line) => limit - right(line)),
    centre = bounds.left + width / 2;
  const middle = (line) => {
    const own = line.x + line.width / 2;
    return Math.abs(own - centre) < Math.max(2.5, width * 0.012) || Math.abs(own - bounds.centre) < 2.5;
  };
  const stepped = lines.length > 1 && lines.every(middle) && lines.some((line) => Math.abs(line.x - first.x) > size) && Math.max(...lefts) > size * 1.2;
  paragraph.align = 'left';
  if (!paragraph.marker && !first.tabbed && !first.leader) {
    const inset = Math.min(...lefts);
    if (stepped) paragraph.align = 'center';
    else if (lines.every(middle) && (bounds.fixed ? inset > Math.max(3, width * 0.03) : inset > Math.max(size * 1.2, width * 0.05)) && (lines.length === 1 || lines.some((line) => Math.abs(line.x - first.x) > 1.5) || inset > width * 0.15)) paragraph.align = 'center';
    else if (rights.every((value) => value < 2.5) && inset > Math.max(size * 2, width * 0.2) && (lines.length === 1 || Math.max(...lefts) - inset > 2)) paragraph.align = 'right';
  }
  if (paragraph.align === 'left' && lines.length > 1) {
    const full = rights.slice(0, -1);
    if (full.every((value) => Math.abs(value - full[0]) < 1.6 && value < size * 1.05)) paragraph.align = 'both';
  }
  if (paragraph.align === 'left' || paragraph.align === 'both') {
    if (paragraph.marker) {
      paragraph.indent = Math.max(0, paragraph.textX - bounds.left);
      paragraph.first = first.x - paragraph.textX;
    } else if (lines.length > 1) {
      paragraph.indent = Math.max(0, Math.min(...lines.slice(1).map((line) => line.x)) - bounds.left);
      paragraph.first = first.x - bounds.left - paragraph.indent;
      if (Math.abs(paragraph.first) < size * 0.3) paragraph.first = 0;
    } else {
      paragraph.indent = Math.max(0, first.x - bounds.left);
      paragraph.first = 0;
      paragraph.single = true;
    }
    if (paragraph.indent < 1) paragraph.indent = 0;
  } else paragraph.indent = paragraph.first = 0;
}

/* ---------- region to blocks ---------- */
function tablesIn(lines, sheet) {
  // Consecutive lines with shared gutters. Markers stay with their text.
  const rows = lines.map((line) => {
      const marker = readMarker(line);
      let parts = fragments(line);
      if (marker && parts.length > 1 && parts[0].text.trim() === marker.text.trim()) parts = [makeLine([...parts[0].items, ...parts[1].items]), ...parts.slice(2)];
      return { line, parts, base: line.base };
    }),
    tables = [];
  for (let from = 0; from < rows.length; ) {
    if (rows[from].parts.length < 2) {
      from++;
      continue;
    }
    let best = null;
    let columns = bands(rows[from].parts);
    for (let to = from + 1; to < rows.length; to++) {
      const row = rows[to],
        pitch = row.base - rows[to - 1].base;
      if (pitch > Math.max(row.line.size * 4.2, 40)) break;
      const joined = bands([...columns.map((column) => ({ x: column.x, width: column.end - column.x })), ...row.parts]);
      if (joined.length < 2 || narrowGap(joined, row.line.size, sheet ? row.line.size * 0.06 : undefined)) break;
      if (row.parts.length === 1 && (pitch > row.line.size * 1.9 || row.parts[0].x < columns[0].end)) {
        // Only wrapped text may lack a first cell; a lone first cell ends it.
        if (!(row.parts[0].x < columns[0].end && rows[to + 1]?.parts.length > 1 && row.parts[0].width < 160)) break;
      }
      columns = joined;
      if (row.parts.length > 1 || row.parts[0].x > columns[0].end) {
        const table = alignedTable(rows.slice(from, to + 1), { sheet });
        if (table) best = { table, to };
      }
    }
    if (best) {
      best.table.lines = new Set(rows.slice(from, best.to + 1).map((row) => row.line));
      tables.push(best.table);
      from = best.to + 1;
    } else from++;
  }
  return tables;
}
/** Vertical writing inside a cell: characters stacked in columns that advance
 * from the right. Gives them as lines of a cell turned on its side. */
function stackedLines(cell, box) {
  const items = cell.items;
  if (items.length < 4 || cell.pictures?.length) return null;
  const columns = [];
  for (const item of [...items].sort((a, b) => a.base - b.base)) {
    const middle = item.x + item.width / 2,
      column = [...item.text.trim()].length <= 2 && columns.find((entry) => Math.abs(entry.middle - middle) < item.fontSize * 0.3 && item.base - entry.items.at(-1).base > item.fontSize * 0.5);
    if (column) column.items.push(item);
    else columns.push({ middle, items: [item] });
  }
  const single = items.filter((item) => [...item.text.trim()].length === 1 && CJK.test(item.text)).length,
    tall = columns.filter((column) => column.items.length > 2);
  if (single < items.length * 0.7 || sum(tall.map((column) => column.items.length)) < items.length * 0.7) return null;
  // Labels spaced down a narrow cell read the same either way.
  const tight = tall.filter((column) => median(column.items.slice(1).map((item, index) => item.base - column.items[index].base)) < column.items[0].fontSize * 1.35);
  if (tight.length < tall.length * 0.7) return null;
  return buildLines(columns.flatMap((column) => column.items.map((item) => {
    const base = right(box) - column.middle + item.fontSize * 0.35;
    return { ...item, x: item.base - item.fontSize * 0.85 - box.y, width: [...item.text.trim()].length * item.fontSize * (CJK.test(item.text) ? 1 : 0.5), base, top: base - item.fontSize * 0.85, low: base + item.fontSize * 0.2, baseline: [0, base], charX: null, spaceBefore: false, typedSpace: false };
  })));
}
/** Runs of three or more level characters outside the columns of such a cell. */
function levelStrips(cell, box) {
  if (cell.items.length < 8) return [];
  const strips = [];
  for (const item of cell.items) {
    if ([...item.text.trim()].length < 3 || strips.some((strip) => strip.includes(item))) continue;
    const strip = [item],
      row = cell.items.filter((other) => other !== item && Math.abs(other.base - item.base) < 1).sort((a, b) => a.x - b.x);
    for (const other of row) if (Math.abs(other.x - right(strip.at(-1))) < item.fontSize * 0.12) strip.push(other);
    for (const other of row.reverse()) if (Math.abs(right(other) - strip[0].x) < item.fontSize * 0.12) strip.unshift(other);
    const middle = (strip[0].x + right(strip.at(-1))) / 2;
    if (!cell.items.some((other) => !strip.includes(other) && Math.abs(other.x + other.width / 2 - middle) < other.fontSize * 0.3 && Math.abs(other.base - item.base) < other.fontSize * 1.6)) strips.push(strip);
  }
  const rest = cell.items.filter((item) => !strips.some((strip) => strip.includes(item)));
  return strips.length && stackedLines({ items: rest, pictures: cell.pictures }, box) ? strips : [];
}
function cellBlocks(table, context) {
  const cells = table.cells;
  const pads = cells.filter((cell) => cell.items.length).map((cell) => Math.min(...cell.items.map((item) => item.x)) - table.xs[cell.column]);
  table.padding = clamp(Math.min(...pads, 5.4), 0, 8);
  // Without rules the cells do not show how wide their text may run. The
  // longest lines of the column do.
  const reach = new Map();
  if (!table.ruled)
    for (let column = 0; column < table.xs.length - 1; column++) {
      const long = cells.filter((cell) => cell.column === column && cell.columnSpan === 1).map((cell) => buildLines(cell.items.map((item) => ({ ...item }))).filter((line) => line.width > line.size * 8)).filter((lines) => lines.length);
      if (long.length > 1) reach.set(column, Math.max(...long.flat().map(right)));
    }
  for (const cell of cells) {
    const left = table.xs[cell.column],
      end = table.xs[cell.column + cell.columnSpan],
      top = table.ys[cell.row],
      low = table.ys[cell.row + cell.rowSpan];
    const bounds = { left: left + table.padding, right: end, pad: table.padding, fixed: true, centre: (left + end) / 2, reach: cell.columnSpan === 1 ? reach.get(cell.column) : undefined };
    const stacked = table.ruled && stackedLines(cell, { x: left, y: top, width: end - left, height: low - top });
    if (stacked) {
      // Upright letters. Plain tbRl would lay each of them on its side.
      cell.direction = 'tbRlV';
      cell.side = { width: low - top, height: end - left };
      cell.blocks = paragraphs(stacked, { left: 2, right: low - top - 2, pad: 0, fixed: true, centre: (low - top) / 2 }, context);
      cell.valign = 'top';
      if (cell.shade == null) cell.shade = cell.items.find((item) => item.rowShade)?.rowShade;
      continue;
    }
    const lines = buildLines(cell.items);
    cell.blocks = paragraphs(lines, bounds, context);
    for (const picture of cell.pictures || []) cell.blocks.push({ kind: 'figure', paths: [], pictures: [picture], items: [], x: picture.x, y: picture.y, width: picture.width, height: picture.height, align: Math.abs(picture.x + picture.width / 2 - (left + end) / 2) < 4 ? 'center' : 'left' });
    cell.blocks.push(...(cell.figures || []).map((figure) => ({ ...figure, align: 'left' })));
    cell.blocks.sort((a, b) => a.y - b.y);
    // Pictures beside a line, or beside each other, hang from one paragraph.
    for (const block of [...cell.blocks]) {
      if (block.kind !== 'figure' || block.items.length) continue;
      const level = (other) => Math.min(bottom(other), bottom(block)) - Math.max(other.y, block.y) > Math.min(other.height, block.height) * 0.6 && (right(other) <= block.x + 2 || right(block) <= other.x + 2),
        host = cell.blocks.find((other) => other !== block && level(other) && (other.kind === 'p' ? other.lines.length === 1 : cell.blocks.indexOf(other) < cell.blocks.indexOf(block)));
      if (!host || cell.blocks.some((other) => other !== host && other !== block && other.y < bottom(block) && bottom(other) > block.y && !level(other))) continue;
      (host.hung ||= []).push(block, ...(block.hung || []));
      delete block.hung;
      cell.blocks.splice(cell.blocks.indexOf(block), 1);
    }
    if (cell.turned?.length) {
      const clockwise = cell.turned[0].rotation > 0;
      cell.direction = clockwise ? 'tbRl' : 'btLr';
      const middle = (item) => item.x + item.width / 2,
        rows = [];
      for (const item of cell.turned) {
        const row = rows.find(([first]) => Math.abs(middle(first) - middle(item)) < item.fontSize * 0.3);
        if (row) row.push(item);
        else rows.push([item]);
      }
      // Spaced letters of one word run the way they were written.
      const [word] = rows;
      if (rows.length === 1 && word.length > 1 && word.every((item) => [...item.text.trim()].length === 1 && CJK.test(item.text))) {
        const step = (word.at(-1).y - word[0].y) / (word.length - 1);
        cell.direction = step > 0 ? (clockwise ? 'tbRl' : 'tbRlV') : 'btLr';
        cell.turned = [{ ...word[0], text: word.map((item) => item.text.trim()).join(''), charX: null, tracking: Math.max(0, Math.abs(step) - word[0].fontSize) }];
      }
      cell.turned.sort((a, b) => (clockwise ? b.x + b.width / 2 - a.x - a.width / 2 : a.x + a.width / 2 - b.x - b.width / 2));
      for (const item of cell.turned) {
        const line = makeLine([{ ...item, rotation: 0 }]);
        const paragraph = { kind: 'p', lines: [line], limit: end, left };
        finish(paragraph, bounds, context);
        paragraph.align = 'center';
        cell.blocks.push(paragraph);
      }
    }
    if (cell.blocks.length) {
      const ink = [Math.min(...cell.blocks.map((block) => (block.kind === 'p' ? block.lines[0].y : block.y))), Math.max(...cell.blocks.map((block) => (block.kind === 'p' ? bottom(block.lines.at(-1)) : bottom(block))))],
        above = ink[0] - top,
        under = low - ink[1];
      cell.valign = low - top > (ink[1] - ink[0]) + 6 && Math.abs(above - under) < Math.max(3, (above + under) * 0.2) ? 'center' : above > under + 6 ? 'bottom' : 'top';
      if (table.frame) cell.valign = 'center';
    }
    const shade = cell.shade || cell.items.find((item) => item.rowShade)?.rowShade;
    if (shade) cell.shade = shade;
  }
  alignColumns(table);
  return table;
}
/** Cells of one column share an alignment. Several cells tell it reliably. */
function alignColumns(table) {
  const gaps = [];
  for (const cell of table.cells) for (const block of cell.blocks) if (block.kind === 'p') gaps.push(table.xs[cell.column + cell.columnSpan] - right(block));
  table.paddingRight = clamp(Math.min(...gaps, table.padding) - 0.4, 0, table.padding);
  if (table.frame) return;
  for (let column = 0; column < table.xs.length - 1; column++) {
    const cells = table.cells.filter((cell) => cell.column === column && cell.columnSpan === 1 && cell.blocks.length === 1 && cell.blocks[0].kind === 'p' && cell.blocks[0].lines.length === 1 && !cell.blocks[0].marker),
      left = table.xs[column],
      end = table.xs[column + 1];
    // A heading often has its own alignment. It is the first cell of the column
    // itself, below any title or group heading that spans columns.
    const head = Math.min(...table.cells.filter((cell) => cell.column === column && cell.columnSpan === 1 && cell.area == null).map((cell) => cell.row)),
      body = cells.filter((cell) => cell.row > head);
    if (body.length < 3) continue;
    const blocks = body.map((cell) => cell.blocks[0]),
      share = (read) => {
        const values = blocks.map(read),
          middle = median(values);
        return values.filter((value) => Math.abs(value - middle) < 1.2).length / values.length;
      };
    const sides = { left: share((block) => block.x), right: share(right), center: share((block) => block.x + block.width / 2) },
      middles = median(blocks.map((block) => block.x + block.width / 2));
    let align = sides.left >= 0.8 ? 'left' : sides.right >= 0.8 ? 'right' : sides.center >= 0.8 && Math.abs(middles - (left + end) / 2) < (end - left) * 0.1 ? 'center' : null;
    if (!align) continue;
    if (align === 'left' && sides.right >= 0.95 && left + table.padding + 6 < median(blocks.map((block) => block.x)) && end - median(blocks.map(right)) < table.padding + 1.5) align = 'right';
    for (const block of blocks) {
      block.align = align;
      block.indent = align === 'left' ? Math.max(0, block.x - left - table.padding) : 0;
      block.first = 0;
      if (align === 'right') block.after = Math.max(0, end - right(block) - table.paddingRight);
    }
  }
}
const cutsBetween = (blocks, first, second) => blocks.some((block) => block.kind !== 'figure' && block.y > first.base && block.y < second.base);
function framePath(table) {
  const [cell] = table.cells,
    edge = cell.borders.top || cell.borders.left,
    [x, y, end, low] = [table.x, table.y, right(table), bottom(table)];
  return { commands: [['M', x, y], ['L', end, y], ['L', end, low], ['L', x, low], ['Z']], box: [x, y, end, low], fill: cell.shade || null, stroke: edge?.color || null, width: edge?.width || 0, dash: edge?.dash, order: 0 };
}
/** Pictures and boxes that stand next to each other become one table row. */
function sideBySide(blocks, lines, context) {
  const loose = blocks.filter((block) => (block.kind === 'figure' && !block.items.length) || (block.kind === 'table' && block.frame)).sort((a, b) => a.x - b.x),
    used = new Set(),
    rows = [];
  for (const first of loose) {
    if (used.has(first)) continue;
    const row = [first];
    for (const next of loose) {
      if (next === first || used.has(next)) continue;
      const last = row.at(-1),
        shared = Math.min(bottom(last), bottom(next)) - Math.max(last.y, next.y);
      if (next.x >= right(last) - 1 && shared > Math.min(last.height, next.height) * 0.5 && Math.min(last.height, next.height) > 14) row.push(next);
    }
    if (row.length < 2) continue;
    const top = Math.min(...row.map((block) => block.y)),
      low = Math.max(...row.map(bottom)),
      others = [...blocks.filter((block) => !row.includes(block)), ...lines].some((block) => block.y + block.height / 2 > top && block.y + block.height / 2 < low);
    if (others) continue;
    row.forEach((block) => used.add(block));
    const xs = [row[0].x],
      cells = [];
    row.forEach((block, index) => {
      if (index && block.x - xs.at(-1) > 2) {
        cells.push({ row: 0, column: xs.length - 1, rowSpan: 1, columnSpan: 1, items: [], borders: {} });
        xs.push(block.x);
      }
      const own = block.kind === 'table' ? { ...block.cells[0], figures: [] } : { items: [], borders: {}, figures: [block] };
      cells.push({ ...own, row: 0, column: xs.length - 1, rowSpan: 1, columnSpan: 1 });
      xs.push(Math.max(right(block), xs.at(-1) + 4));
    });
    const table = cellBlocks({ kind: 'table', x: xs[0], y: top, width: xs.at(-1) - xs[0], height: low - top, xs, ys: [top, low], cells, ruled: true, items: cells.flatMap((cell) => cell.items) }, context);
    table.padding = Math.min(table.padding, row.some((block) => block.kind === 'figure') ? 0 : table.padding);
    table.paddingRight = 0;
    rows.push(table);
  }
  const kept = blocks.filter((block) => !used.has(block));
  // A box beside a table or beside text floats with its words inside.
  return [...kept.map((block) => {
    if (!(block.kind === 'table' && block.frame)) return block;
    const neighbours = [...kept.filter((other) => other !== block && other.kind === 'table'), ...lines].filter((other) => (other.x >= right(block) - 1 || right(other) <= block.x + 1) && Math.min(bottom(other), bottom(block)) - Math.max(other.y, block.y) > Math.min(other.height, block.height) * 0.4);
    return neighbours.length && block.items.length < 12 ? { kind: 'figure', x: block.x, y: block.y, width: block.width, height: block.height, paths: [block.path || framePath(block)], pictures: [], items: block.items, float: neighbours.some((other) => other.kind === 'table') } : block;
  }), ...rows];
}
function regionBlocks(atoms, bounds, context) {
  let lines = atoms.filter((atom) => atom.kind === 'line');
  const solid = atoms.filter((atom) => atom.kind !== 'line');
  // Pieces of one visual line were separated for the column search.
  lines = buildLines(lines.flatMap((line) => line.items));
  const found = tablesIn(lines, context.sheet).map((table) => cellBlocks(table, context)),
    used = new Set(found.flatMap((table) => [...table.lines]));
  lines = lines.filter((line) => !used.has(line));
  const blocks = sideBySide([...solid, ...found], lines, context);
  // Text beside a picture forms its own narrow run and wraps round it.
  const floats = blocks.filter((block) => block.kind === 'figure' && !block.float && lines.some((line) => line.base > block.y && line.base - line.size * 0.5 < bottom(block) && (line.x >= right(block) - 1 || right(line) <= block.x + 1 || (block.height < line.size * 2.2 && line.items.every((item) => item.x >= right(block) - 1 || right(item) <= block.x + 1))) && line.width > line.size));
  const beside = new Map();
  for (const float of floats) {
    // Small artwork on one text line stays inside that line.
    const own = lines.filter((line) => !beside.has(line) && line.base > float.y && line.base - line.size * 0.5 < bottom(float));
    if (float.height < own[0]?.size * 2.2 && own.length === 1) {
      const line = own[0];
      float.inline = true;
      // A framed word is still a word: it gets a border, not a drawing.
      const word = float.items.length && float.paths.length === 1 && !float.pictures.length && buildLines(float.items.map((item) => ({ ...item })));
      if (word?.length === 1) line.items.push(...word[0].items.map((item) => ({ ...item, base: line.base, boxed: float.paths[0].stroke || null, shade: float.paths[0].fill || item.shade })));
      else line.items.push({ figure: float, text: '', x: float.x, width: float.width, fontSize: line.size, base: line.base, top: line.y, low: bottom(line), bold: line.items[0].bold, color: '000000' });
      line.items.sort((a, b) => a.x - b.x);
      line.x = Math.min(line.x, float.x);
      line.width = Math.max(line.width, right(float) - line.x);
      continue;
    }
    // Text that starts beside the picture and keeps its edge further down.
    const after = own.every((line) => line.x >= right(float) - 1),
      ahead = own.every((line) => right(line) <= float.x + 1);
    if (after || ahead) {
      const edge = Math.min(...own.map((line) => line.x));
      for (let at = lines.indexOf(own.at(-1)) + 1; at > 0 && at < lines.length; at++) {
        const line = lines[at];
        if (line.base - own.at(-1).base > line.size * 2 || (after ? line.x < right(float) - 1 || Math.abs(line.x - edge) > line.size * 3 : right(line) > float.x + 1)) break;
        if (cutsBetween(blocks, own.at(-1), line)) break;
        own.push(line);
      }
      if (own.at(-1).base > bottom(float) + own[0].size * 1.2 && !own.some((line) => beside.has(line))) {
        const last = own.at(-1),
          top = Math.min(float.y, own[0].y),
          low = Math.max(bottom(float), bottom(last)),
          far = after ? Math.max(bounds.right, ...own.map(right)) : right(float) + 4,
          near = after ? Math.min(bounds.left, float.x) : Math.min(bounds.left, edge),
          middle = after ? Math.max(right(float) + 1, edge - 5.4) : Math.max(...own.map(right)) + 1;
        const cell = (column, extra) => ({ row: 0, column, rowSpan: 1, columnSpan: 1, items: [], borders: {}, ...extra });
        const picture = cell(after ? 0 : 1, { figures: [float] }),
          text = cell(after ? 1 : 0, { items: own.flatMap((line) => line.items) });
        const table = cellBlocks({ kind: 'table', x: near, y: top, width: far - near, height: low - top, xs: [near, middle, far], ys: [top, low], cells: after ? [picture, text] : [text, picture], ruled: false, items: text.items }, context);
        blocks.splice(blocks.indexOf(float), 1, table);
        const gone = new Set(own);
        lines = lines.filter((line) => !gone.has(line));
        continue;
      }
    }
    float.float = true;
    for (const line of own) beside.set(line, float);
  }
  const cuts = blocks.filter((block) => !block.inline && !block.float).sort((a, b) => a.y - b.y);
  // Tables, pictures and rules separate runs of text.
  const groups = [];
  let current = [];
  let float = null,
    cut = 0;
  for (const line of lines) {
    let moved = false;
    while (cut < cuts.length && cuts[cut].y + cuts[cut].height / 2 < line.base - line.size * 0.3) {
      cut++;
      moved = true;
    }
    if (current.length && (moved || (beside.get(line) || null) !== float)) {
      groups.push({ lines: current, float });
      current = [];
    }
    float = beside.get(line) || null;
    current.push(line);
  }
  if (current.length) groups.push({ lines: current, float });
  const plain = lines.filter((line) => !beside.has(line)),
    edge = plain.length ? Math.max(...plain.map(right)) : bounds.right;
  for (const group of groups) {
    let area = { ...bounds, seen: edge };
    if (group.float) {
      const after = group.lines.filter((line) => line.x >= right(group.float) - 1).length > group.lines.length / 2;
      area = after ? { ...bounds, left: Math.min(...group.lines.map((line) => line.x)), centre: -1 } : { ...bounds, right: group.float.x, centre: -1 };
    } else if (plain.filter((line) => right(line) > edge - (bounds.right - bounds.left) * 0.08).length >= 3 && wide(plain, bounds, edge)) area = { ...area, right: edge, fixed: true, pad: 0 };
    blocks.push(...paragraphs(group.lines, area, context));
  }
  // A rule across a table without lines of its own belongs under its row.
  for (const rule of blocks.filter((block) => block.kind === 'rule')) {
    const table = blocks.find((block) => block.kind === 'table' && !block.ruled && rule.y > block.y + 4 && rule.y < bottom(block) - 4 && rule.x < block.x + 12 && right(rule) > right(block) - 12);
    if (!table) continue;
    const row = table.ys.reduce((best, y, index) => (index && index < table.ys.length - 1 && (!best || Math.abs(y - rule.y) < Math.abs(table.ys[best] - rule.y)) ? index : best), 0);
    if (!row || Math.abs(table.ys[row] - rule.y) > 12) continue;
    const edge = { color: rule.color, width: rule.weight, dash: rule.dash };
    for (const cell of table.cells) {
      if (cell.row + cell.rowSpan === row) cell.borders = { ...cell.borders, bottom: edge };
      if (cell.row === row) cell.borders = { ...cell.borders, top: edge };
    }
    blocks.splice(blocks.indexOf(rule), 1);
  }
  return blocks.filter((block) => !block.inline).sort((a, b) => a.y - b.y || a.x - b.x);
}

/* ---------- no text may get lost ---------- */
const solidLength = (text) => text.replace(/\s/g, '').length;
function textIn(block) {
  if (block.kind === 'p') return sum(block.lines.flatMap((line) => line.items.map((item) => solidLength(item.text) + (item.figure ? textIn(item.figure) : 0))));
  if (block.kind === 'figure') return sum(block.items.map((item) => solidLength(item.text)));
  if (block.kind === 'table') return sum(block.cells.flatMap((cell) => (cell.blocks || []).map(textIn)));
  return 0;
}
/** Every source character must reach the document. A page that fails the count
 * is written again as plain paragraphs. */
function keepAllText(entry, parts, bounds, context) {
  const turnedCells = sum(entry.tables.flatMap((table) => table.cells.flatMap((cell) => (cell.turned || []).map((item) => solidLength(item.text))))),
    expected = sum(entry.original.map((item) => solidLength(item.text))) + turnedCells,
    present = sum(parts.flatMap((part) => part.columns.flatMap((column) => column.blocks.map(textIn)))) + sum(entry.behind.map(textIn));
  if (present >= expected) return parts;
  const items = [...entry.original, ...entry.tables.flatMap((table) => table.cells.flatMap((cell) => (cell.turned || []).map((item) => ({ ...item, rotation: 0 }))))];
  return [{ columns: [{ ...bounds, blocks: [...paragraphs(buildLines(items), bounds, context), ...entry.figures.filter((figure) => figure.pictures.length).map((figure) => ({ ...figure, items: [], float: false, inline: false }))].sort((a, b) => a.y - b.y) }] }];
}

/* ---------- running headers and footers ---------- */
function findFurniture(pages, context) {
  const result = { map: new Map(), header: null, footer: null };
  if (pages.length < 2) return result;
  // PAGE fields count upwards, so picked pages must do the same.
  const inOrder = pages.every((page, index) => (page.number ?? index + 1) === (pages[0].number ?? 1) + index);
  const allLines = new Map(pages.map((page) => [page, buildLines(prepare(page.items || []).filter((item) => Math.abs(item.rotation || 0) <= 3))]));
  for (const zone of ['header', 'footer']) {
    const groups = new Map();
    pages.forEach((page, index) => {
      const lines = allLines.get(page),
        limit = page.height * 0.11,
        own = lines.filter((line) => (zone === 'header' ? bottom(line) < limit : line.y > page.height - limit));
      for (const line of own) {
        const key = Math.round(line.base / 4) + '|' + line.text.replace(/\d+/g, '#');
        for (const near of [0, 1, -1]) {
          const probe = Math.round(line.base / 4) + near + '|' + line.text.replace(/\d+/g, '#');
          if (near && !groups.has(probe)) continue;
          const group = groups.get(probe) || [];
          if (!groups.has(probe)) groups.set(near ? probe : key, group);
          group.push({ page, index, line });
          break;
        }
      }
    });
    const kept = [];
    for (const group of groups.values()) {
      if (new Set(group.map((entry) => entry.index)).size < Math.max(2, Math.ceil(pages.length * 0.6))) continue;
      // Digits may only follow the page number. Anything else is content.
      const digits = group.map((entry) => (entry.line.text.match(/\d+/g) || []).map(Number));
      const roles = digits[0].map((_, at) => {
        const values = digits.map((list) => list[at]);
        if (values.every((value) => value === values[0])) return 'fixed';
        const offset = values[0] - (group[0].page.number ?? group[0].index + 1);
        return inOrder && values.every((value, row) => value - (group[row].page.number ?? group[row].index + 1) === offset) ? { offset } : null;
      });
      if (roles.some((role) => role === null) || roles.filter((role) => role?.offset != null).length > 1) continue;
      const offset = roles.find((role) => role?.offset != null)?.offset;
      kept.push({ group, roles, offset });
    }
    // Body text can repeat too. A real header or footer keeps its distance.
    const own = new Set(kept.flatMap(({ group }) => group.map((entry) => entry.line)));
    const apart = kept.slice().sort((a, b) => (zone === 'header' ? b.group[0].line.base - a.group[0].line.base : a.group[0].line.base - b.group[0].line.base))[0];
    if (!apart || kept.length > 4) continue;
    const close = apart.group.filter(({ page, line }) => allLines.get(page).some((other) => !own.has(other) && Math.abs(other.base - line.base) > 1 && (zone === 'header' ? other.base > line.base && other.base - line.base < line.size * 2 : other.base < line.base && line.base - other.base < line.size * 2))).length;
    if (close > apart.group.length * 0.3) continue;
    const lines = kept.map(({ group, roles, offset }) => ({ line: group[0].line, roles, offset, first: group[0].page.number ?? group[0].index + 1, onFirst: group.some((entry) => entry.index === 0) })).sort((a, b) => a.line.base - b.line.base);
    result[zone] = lines;
    for (const { group } of kept)
      for (const { page, line } of group) {
        const set = result.map.get(page) || new Set();
        for (const item of line.items) set.add(item.text + '|' + Math.round(item.x) + '|' + Math.round(item.base));
        result.map.set(page, set);
      }
  }
  context.furniture = result.map;
  return result;
}

/* ---------- whole document ---------- */
function statistics(pages) {
  const sizes = new Map(),
    steps = new Map();
  for (const page of pages) {
    const lines = buildLines(prepare(page.items || []).filter((item) => Math.abs(item.rotation || 0) <= 3).map((item) => ({ ...item })));
    lines.forEach((line, index) => {
      const key = Math.round(line.size * 2) / 2;
      sizes.set(key, (sizes.get(key) || 0) + line.text.length);
      for (let next = index + 1; next < lines.length && next < index + 5; next++) {
        const other = lines[next];
        if (Math.abs(other.size - line.size) > 0.3 || other.x > right(line) || right(other) < line.x) continue;
        const step = other.base - line.base;
        if (step < line.size * 0.9) continue;
        if (step < line.size * 2.4) {
          const list = steps.get(key) || [];
          list.push(step);
          steps.set(key, list);
        }
        break;
      }
    });
  }
  const body = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] || 11,
    cache = new Map();
  const pitch = (size) => {
    const key = Math.round(size * 2) / 2;
    if (cache.has(key)) return cache.get(key);
    // The most common step, not the average: paragraph gaps are longer.
    const list = steps.get(key) || [],
      votes = new Map();
    for (const step of list) votes.set(Math.round(step * 2), (votes.get(Math.round(step * 2)) || 0) + 1);
    const top = [...votes].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0];
    // One wide step may as well be the gap between two paragraphs.
    const value = top && (top[1] >= 2 || (list.length === 1 && top[0] / 2 < size * 1.7)) ? top[0] / 2 : null;
    cache.set(key, value);
    return value;
  };
  return { body, pitch };
}
function assignHeadings(paragraphList, body) {
  const candidates = [];
  for (const paragraph of paragraphList) {
    const text = paragraph.text.replace(/\n/g, ' ').trim(),
      length = [...text].reduce((total, char) => total + (CJK.test(char) ? 2 : 1), 0);
    if (length < 2 || length > 160 || paragraph.lines.length > 3 || !/[\p{L}\p{N}]/u.test(text)) continue;
    if (paragraph.lines.some((line) => line.tabbed || line.leader)) continue;
    if (paragraph.marker?.bullet || /[。；;，,]$/.test(text)) continue;
    if (/^[\d\s.,%$€£¥:/-]+$/.test(text)) continue;
    const ratio = paragraph.size / body,
      bold = paragraph.lines.every(wholeBold);
    if (ratio >= 1.14) candidates.push({ paragraph, rank: Math.round(paragraph.size * 2) / 2 });
    else if (bold && ratio >= 0.97 && length <= 80 && paragraph.lines.length === 1 && !/[.:：]$/.test(text)) candidates.push({ paragraph, rank: 0 });
  }
  // A heading stands apart from its neighbours. Runs of equal lines are a list
  // or a larger body text, not headings.
  for (let index = candidates.length - 1; index >= 0; index--) {
    const { paragraph, rank } = candidates[index],
      at = paragraphList.indexOf(paragraph),
      next = paragraphList[at + 1],
      previous = paragraphList[at - 1];
    const alike = (other) => other && Math.abs(other.size - paragraph.size) < 0.3 && other.lines.every(wholeBold) === paragraph.lines.every(wholeBold);
    const bodyLike = (other) => alike(other) && (other.lines.length > 3 || other.marker || (paragraph.marker && other.marker));
    if (bodyLike(next) || (rank && bodyLike(previous) && paragraph.marker) || (alike(next) && alike(previous)) || (paragraph.marker && alike(next) && next.marker)) candidates[index].drop = true;
  }
  candidates.splice(0, candidates.length, ...candidates.filter((entry) => !entry.drop));
  if (!candidates.length || candidates.length > Math.max(3, paragraphList.length * 0.5)) return;
  const ranks = [...new Set(candidates.map((entry) => entry.rank))].sort((a, b) => b - a);
  for (const { paragraph, rank } of candidates) paragraph.heading = Math.min(4, ranks.indexOf(rank) + 1);
}
/** Numbers become a Word list only when neighbours count upwards by one. */
function assignLists(paragraphList) {
  const definitions = [];
  let open = [];
  for (const paragraph of paragraphList) {
    const marker = paragraph.marker;
    if (!marker || paragraph.heading) {
      if (paragraph.heading) open = [];
      continue;
    }
    const x = paragraph.lines[0].x;
    if (marker.bullet) {
      const key = 'bullet' + marker.bullet;
      let definition = definitions.find((entry) => entry.key === key && Math.abs(entry.x - x) < 3 && Math.abs(entry.textX - paragraph.textX) < 3);
      if (!definition) definitions.push((definition = { key, x, textX: paragraph.textX, format: 'bullet', pattern: marker.bullet, start: 1, members: [] }));
      definition.members.push(paragraph);
      continue;
    }
    if (!marker.format || !(marker.value > 0)) continue;
    open = open.filter((entry) => entry.x <= x + 3);
    const key = marker.format + marker.pattern;
    let definition = open.find((entry) => entry.key === key && Math.abs(entry.x - x) < 3 && entry.next === marker.value);
    if (!definition) {
      definition = { key, x, format: marker.format, pattern: marker.pattern, start: marker.value, next: marker.value, members: [] };
      definitions.push(definition);
      open = open.filter((entry) => Math.abs(entry.x - x) >= 3);
      open.push(definition);
    }
    definition.members.push(paragraph);
    definition.next++;
  }
  const lists = definitions.filter((definition) => definition.format === 'bullet' || definition.members.length > 1);
  lists.forEach((definition, index) => {
    for (const paragraph of definition.members) paragraph.list = index + 1;
  });
  return lists.map(({ format, pattern, start, members }) => ({ format, pattern, start, gap: markerGap(members[0]) }));
}
/** What stands between a marker and its text: a tab only where there is room,
 * since a tab that has none jumps to the next stop. */
export function markerGap(paragraph) {
  const { marker, lines } = paragraph,
    size = paragraph.size,
    width = sum([...marker.text.trim()].map((char) => (CJK.test(char) || /[（）、．]/.test(char) ? size : size * 0.5))),
    gap = paragraph.textX - lines[0].x - width;
  return gap > size * 0.4 ? 'tab' : gap > size * 0.12 ? 'space' : 'nothing';
}
const columnStarts = (table) => table.xs.slice(0, -1).map((x, column) => {
  const items = table.cells.filter((cell) => cell.column === column).flatMap((cell) => cell.items);
  return items.length ? Math.min(...items.map((item) => item.x)) : null;
});
function tableTwin(first, second) {
  if (first.xs.length === second.xs.length && !first.ruled && !second.ruled) {
    const other = columnStarts(second);
    return columnStarts(first).every((x, index) => x === null || other[index] === null || Math.abs(x - other[index]) < 3);
  }
  return first.xs.length === second.xs.length && first.ruled === second.ruled && !first.frame && !second.frame && first.xs.every((x, index) => Math.abs(x - second.xs[index]) < 4);
}
function appendTable(first, second) {
  const offset = first.ys.length - 1,
    shift = first.ys.at(-1) - second.ys[0];
  const rowText = (table, row) => table.cells.filter((cell) => cell.row === row).sort((a, b) => a.column - b.column).map((cell) => cell.blocks.map((block) => block.text || '').join('|')).join('¦');
  let skip = 0;
  // Word repeats a marked header row, so the printed repeat is redundant.
  if (rowText(first, 0).replace(/[¦|]/g, '') && rowText(first, 0) === rowText(second, 0) && first.ys.length > 2 && second.ys.length > 2 && !second.cells.some((cell) => cell.row === 0 && cell.rowSpan > 1)) {
    skip = 1;
    first.headerRows = 1;
  }
  const cells = second.cells.filter((cell) => cell.row >= skip).map((cell) => ({ ...cell, row: cell.row + offset - skip }));
  const lead = cells.filter((cell) => cell.row === offset).flatMap((cell) => cell.blocks).find((block) => block.kind === 'p');
  if (lead) lead.pageStart = lead.newPage = true;
  first.cells.push(...cells);
  first.ys.push(...second.ys.slice(1 + skip).map((y) => y + shift - (second.ys[skip] - second.ys[0])));
  first.height = first.ys.at(-1) - first.ys[0];
}
/** The room that Word needs to start these blocks on a page. When the page
 * before still had that much, its author asked for a new page. */
function needed(blocks) {
  const [first, second] = blocks;
  if (first.kind === 'table') return first.ys[Math.min(first.ys.length - 1, 1 + (first.headerRows || 0))] - first.ys[0];
  if (first.kind !== 'p') return first.height;
  const pitch = first.height / first.lines.length;
  if (first.heading && second) return second.y - first.y + needed([second]);
  // Two lines stay together at least, three always.
  return pitch * (first.lines.length <= 3 ? first.lines.length : 2);
}
/** An unfinished last line continues on the next page or in the next column. */
function continues(first, second) {
  if (first?.kind !== 'p' || second?.kind !== 'p' || first.heading || second.heading || second.marker) return false;
  const last = first.lines.at(-1),
    next = second.lines[0];
  if (last.tabbed || next.tabbed || last.leader || Math.abs(first.size - second.size) > 0.4) return false;
  if (first.align === 'center' || second.align === 'center' || first.align === 'right' || second.align === 'right') return false;
  if (last.items.at(-1).bold !== next.items[0].bold && wholeBold(last) !== wholeBold(next)) return false;
  const spare = first.limit - right(last),
    mixed = CJK.test(next.text.trimStart()[0]);
  if (wordWidth(next) < spare - first.size * (mixed ? 0.9 : 0.3)) return false;
  if (/[。！？]["”’」』）)]*$/.test(last.text)) return false;
  if (/[.!?]["”’)]*$/.test(last.text) && !/^[a-z]/.test(next.text)) return false;
  // A first-line indent marks a new paragraph.
  const offset = next.x - second.left,
    body = second.lines[1] ? second.lines[1].x - second.left : first.lines[1] ? first.indent : 0;
  return offset - body < first.size * 0.8;
}
function joinParagraph(first, second) {
  second.lines[0].pageStart = !!second.pageStart;
  if (first.lines.length === 1 && second.lines.length > 1 && first.single) {
    const offset = second.indent;
    first.first = first.indent - offset;
    first.indent = offset;
    first.single = false;
  }
  first.lines.push(...second.lines);
  first.text += '\n' + second.text;
  first.height += second.height;
  if (second.align === 'both' || first.align === 'both') first.align = 'both';
}

/** Vertical writing: lay the page out on its side, where columns read as lines
 * from top to bottom. The writer sets the section to vertical text. */
function layOnSide(page) {
  const items = (page.items || []).filter((item) => Math.abs(item.rotation || 0) <= 3);
  if (items.length < 8 && !items.some((item) => item.vertical)) return page;
  const single = items.filter((item) => item.vertical || ([...item.text.trim()].length === 1 && CJK.test(item.text)));
  if (single.length < items.length * 0.8) return page;
  const sorted = [...single].sort((a, b) => a.x - b.x || a.y - b.y);
  const stacked = sorted.filter((item, index) => {
    const next = sorted[index + 1];
    return item.vertical || (next && Math.abs(next.x - item.x) < 1.5 && next.y - item.y > item.fontSize * 0.7 && next.y - item.y < item.fontSize * 1.6);
  }).length;
  // Rows of single characters can be plain spaced text. Columns must dominate.
  const beside = sorted.filter((item) => !item.vertical && sorted.some((next) => next !== item && Math.abs(next.y - item.y) < 1 && next.x - right(item) > -1 && next.x - right(item) < item.fontSize * 0.35)).length;
  if (stacked < single.length * 0.7 || beside > stacked * 0.5) return page;
  // A form keeps its grid upright. Its cells turn their own text.
  const { horizontal, vertical, shapes } = classify(page.paths || []),
    grids = ruledTables({ width: page.width, height: page.height, shapes, items: prepare(items), horizontal: joinRulings(horizontal, 'y', 'x0', 'x1'), vertical: joinRulings(vertical, 'x', 'y0', 'y1') });
  if (grids.some((table) => !table.frame && table.cells.length > 1 && table.items.length > items.length * 0.6)) return page;
  return {
    ...page,
    width: page.height,
    height: page.width,
    upright: page,
    paths: [],
    images: [],
    items: items.map((item) => {
      const box = item.vertical ? item.visualBounds || item : item,
        size = item.fontSize,
        length = item.vertical ? Math.max(box.height, size) : size,
        base = page.width - box.x - box.width / 2 + size * 0.35;
      return { ...item, x: box.y, y: base - size * 0.8, width: length, height: size, charX: null, baseline: [box.y, base], rotation: 0, spaceBefore: false };
    }),
  };
}
export function layoutDocument(pagesIn, { sheet = false } = {}) {
  const source = pagesIn.map(layOnSide);
  const warnings = new Set(),
    context = { sheet, warn: (key) => warnings.add(key), ...statistics(source) };
  const furniture = findFurniture(source, context);
  const analysed = source.map((page) => analysePage(page, context));
  // Shared text area per page size, so margins do not jump between pages.
  const frames = new Map();
  for (const entry of analysed) {
    const key = Math.round(entry.page.width) + 'x' + Math.round(entry.page.height);
    entry.frame = frames.get(key) || { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity, count: 0 };
    frames.set(key, entry.frame);
    const wide = (block) => block.width > entry.page.width * 0.94;
    const solids = [...entry.tables, ...entry.figures, ...entry.rules].filter((block) => !wide(block)),
      text = entry.lines;
    for (const block of [...text, ...solids]) {
      entry.frame.left = Math.min(entry.frame.left, block.x);
      entry.frame.right = Math.max(entry.frame.right, right(block));
    }
    entry.top = Infinity;
    for (const block of [...text, ...entry.tables, ...entry.figures]) {
      entry.top = Math.min(entry.top, block.y);
      entry.frame.top = Math.min(entry.frame.top, block.y);
      entry.frame.bottom = Math.max(entry.frame.bottom, bottom(block));
    }
    entry.frame.count++;
  }
  for (const { page, frame, lines } of analysed) frame.full = (frame.full || 0) + lines.filter((line) => right(line) > frame.right - page.width * 0.05 && line.width > page.width * 0.35).length;
  const pages = [];
  for (const entry of analysed) {
    const { page, frame } = entry;
    const left = Number.isFinite(frame.left) ? clamp(frame.left, 0, page.width * 0.4) : 72,
      mirrored = page.width - Math.max(18, left),
      // Wrapped lines show the real text edge. Loose lines only suggest one.
      end = clamp(frame.full >= 3 ? frame.right : Math.max(frame.right, Math.min(mirrored, page.width - 36)), left + 72, page.width);
    const bounds = { left, right: end, centre: page.width / 2 };
    entry.bounds = bounds;
    for (const table of entry.tables) cellBlocks(table, context);
    const atoms = [...entry.lines.flatMap((line) => fragments(line)), ...entry.tables, ...entry.figures, ...entry.rules];
    const found = regions(atoms, context),
      carried = pages.at(-1)?.parts.at(-1)?.columns;
    if (carried?.length > 1 && found[0]?.columns.length === 1) {
      const own = found[0].columns[0],
        filed = carried.map((column) => own.filter((atom) => atom.x >= column.left - 4 && right(atom) <= column.right + 6));
      if (sum(filed.map((list) => list.length)) === own.length && own.length > 2 && own.every((atom) => atom.kind !== 'table') && median(filed[0].map((atom) => atom.width)) > (carried[0].right - carried[0].left) * 0.6) found[0] = { columns: filed, carried };
    }
    const shaped = found.map((region) => {
      if (region.carried)
        return { columns: region.columns.map((list, index) => {
          const { left: from, right: to } = region.carried[index],
            own = { left: from, right: to, centre: (from + to) / 2 };
          return { ...own, blocks: regionBlocks(list, own, context) };
        }) };
      if (region.columns.length === 1) return { columns: [{ ...bounds, blocks: regionBlocks(region.columns[0], bounds, context) }] };
      const edges = region.columns.map((list) => [Math.min(...list.map((atom) => atom.x)), Math.max(...list.map(right))]);
      return {
        columns: region.columns.map((list, index) => {
          const own = { left: index ? edges[index][0] : Math.min(left, edges[index][0]), right: index === edges.length - 1 ? Math.max(edges[index][1], Math.min(end, edges[index][1] + 12)) : edges[index][1] };
          own.centre = (own.left + own.right) / 2;
          return { ...own, blocks: regionBlocks(list, own, context) };
        }),
      };
    });
    const parts = keepAllText(entry, shaped, bounds, context);
    if (parts !== shaped) context.fallbacks = (context.fallbacks || 0) + 1;
    // Slanted or turned text has no place in the flow. It becomes a text box.
    const extras = entry.turned.length ? [{ kind: 'figure', x: 0, y: 0, width: page.width, height: page.height, paths: [], pictures: [], items: entry.turned, note: true }] : [];
    const upright = page.upright && (page.upright.paths?.length || page.upright.images?.length) ? [{ kind: 'figure', x: 0, y: 0, width: page.height, height: page.width, paths: page.upright.paths || [], pictures: page.upright.images || [], items: [] }] : [];
    pages.push({ page, parts, bounds, behind: [...entry.behind, ...extras, ...upright], frame, top: entry.top });
  }
  const words = new Set();
  for (const { page } of pages) for (const item of page.items || []) for (const word of String(item.text).toLowerCase().match(/[a-z]+/g) || []) words.add(word);

  // Reading order across the document.
  const flow = pages.flatMap((entry) => entry.parts.flatMap((part) => part.columns.flatMap((column) => column.blocks)));
  const texts = flow.filter((block) => block.kind === 'p');
  assignHeadings(texts, context.body);
  // Single lines take the first-line indent that the longer paragraphs show.
  const indents = clusterCount(texts.filter((block) => block.lines.length > 1 && !block.marker && block.first > block.size * 0.8).map((block) => block.first));
  for (const block of texts)
    if (block.single && !block.marker && block.align === 'left' && indents.some((value) => Math.abs(value - block.indent) < 1.5)) {
      block.first = block.indent;
      block.indent = 0;
    }
  const justified = texts.filter((block) => block.align === 'both').length > texts.filter((block) => block.lines.length > 1).length * 0.6;
  for (const block of texts) if (justified && block.align === 'left' && !block.heading && !block.lines[0].tabbed && block.lines.length === 1 && block.width > (block.limit - block.left) * 0.8) block.align = 'both';

  // Page and column joins.
  for (const entry of pages) {
    const first = entry.parts[0]?.columns[0]?.blocks[0];
    if (first) first.pageStart = true;
    for (const part of entry.parts)
      for (let index = part.columns.length - 1; index > 0; index--) {
        const before = part.columns[index - 1].blocks,
          after = part.columns[index].blocks;
        if (continues(before.at(-1), after[0])) {
          Object.assign(part.columns[index], { resume: bottom(after[0]), resumeLine: after[0].lines[0], reached: bottom(before.at(-1)) });
          joinParagraph(before.at(-1), after.shift());
        }
      }
  }
  const lastOf = (entry) => {
    const part = entry.parts.at(-1),
      column = part?.columns.findLast((value) => value.blocks.length);
    return column?.blocks.at(-1) ?? entry.tail;
  };
  for (let index = 1; index < pages.length; index++) {
    const before = pages[index - 1],
      entry = pages[index],
      same = before.page.width === entry.page.width && before.page.height === entry.page.height;
    const depth = before.frame.bottom - before.frame.top,
      parts = before.parts.at(-1),
      // Text runs on from the last column, however long the others are.
      ending = parts?.columns.findLast((column) => column.blocks.length || column.resume),
      low = ending ? Math.max(ending.resume || 0, ...ending.blocks.map(bottom)) : before.resume || 0;
    const floor = Math.max(before.frame.bottom, before.page.height * 0.86);
    entry.breakBefore = !same || !parts || before.page.width > before.page.height * 1.05 || low < floor - Math.max(depth * 0.12, context.body * 3);
    if (!same || !before.parts.length || !entry.parts.length) continue;
    const last = lastOf(before),
      next = entry.parts[0].columns[0].blocks[0];
    const wide = before.page.width > before.page.height * 1.05,
      open = !entry.breakBefore || (wide && low >= floor - Math.max(depth * 0.12, context.body * 3));
    if (last?.kind === 'table' && next?.kind === 'table' && open && next.y < entry.frame.top + 40 && tableTwin(last, next)) {
      entry.resume = bottom(next);
      appendTable(last, next);
      entry.tail = last;
      entry.parts[0].columns[0].blocks.shift();
      entry.breakBefore = false;
    } else if (open && continues(last, next)) {
      entry.breakBefore = false;
      entry.resume = bottom(next);
      next.lines[0].newPage = true;
      joinParagraph(last, next);
      entry.tail = last;
      entry.parts[0].columns[0].blocks.shift();
    } else if (next) entry.breakBefore = true; // Every page starts where the source starts it.
  }
  const ordered = pages.flatMap((entry) => entry.parts.flatMap((part) => part.columns.flatMap((column) => column.blocks))).filter((block) => block.kind === 'p');
  const lists = assignLists(ordered);
  return { pages, lists, furniture, words, body: context.body, fallbacks: context.fallbacks || 0, warningKeys: [...warnings] };
}
function clusterCount(values) {
  const groups = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    if (groups.length && value - groups.at(-1).at(-1) < 1.5) groups.at(-1).push(value);
    else groups.push([value]);
  }
  return groups.map(median);
}
/** Text between two source lines of one paragraph. 'soft' drops a hyphen that
 * only marked the line end; words holds the words seen anywhere in the file. */
export function lineJoin(before, after, words) {
  const a = before.trimEnd().at(-1),
    b = after.trimStart()[0];
  if (!a || !b || /\s$/.test(before) || /^\s/.test(after)) return '';
  if (a === '\u00ad') return 'soft';
  if (a === '-' && /[a-z]-$/i.test(before) && /^[a-z]/.test(after)) {
    const head = /([a-z]+)-$/i.exec(before)[1].toLowerCase(),
      tail = /^[a-z]+/.exec(after)[0];
    return words.has(head + tail) ? 'soft' : '';
  }
  if (CJK.test(a) || CJK.test(b)) return '';
  return ' ';
}
export { buildLines, spaced, fragments, right, bottom, CJK };
