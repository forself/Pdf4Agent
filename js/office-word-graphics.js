/* Reads colour, rulings, shapes and pictures from a pdf.js operator list for
 * the PDF -> Word export. No canvas is needed: vector paths stay vectors and
 * decoded pixels are packed as PNG with the platform's CompressionStream. */
const MAX_POINTS = 60000,
  MAX_GLYPHS = 200000,
  MAX_DPI = 220,
  MAX_IMAGE_PIXELS = 40000000;
const IDENTITY = [1, 0, 0, 1, 0, 0];
const multiply = (a, b) => [
  a[0] * b[0] + a[2] * b[1],
  a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3],
  a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4],
  a[1] * b[4] + a[3] * b[5] + a[5],
];
const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const hex = (value) => (/^#[0-9a-f]{6}$/i.test(value || '') ? value.slice(1).toUpperCase() : null);
function overWhite(color, alpha) {
  if (!color || alpha >= 0.995) return color;
  return [0, 2, 4]
    .map((at) => Math.round(255 - (255 - parseInt(color.slice(at, at + 2), 16)) * Math.max(0, alpha)))
    .map((value) => value.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}
function boxOf(points) {
  let left = Infinity,
    top = Infinity,
    right = -Infinity,
    bottom = -Infinity;
  for (const [x, y] of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return [left, top, right, bottom];
}
const intersect = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];

/** Gradients become their average colour. A solid tint keeps text readable. */
function shadingColor(pattern) {
  const stops = Array.isArray(pattern) && pattern.find((part) => Array.isArray(part) && Array.isArray(part[0]) && hex(part[0][1]));
  if (!stops) return null;
  const sum = [0, 0, 0];
  for (const [, value] of stops) for (let i = 0; i < 3; i++) sum[i] += parseInt(value.slice(1 + i * 2, 3 + i * 2), 16);
  return sum.map((value) => Math.round(value / stops.length).toString(16).padStart(2, '0')).join('').toUpperCase();
}

/** Some producers write a wrong character table: the space reads as a bracket
 * and the bracket as a space. A blank glyph is not part of the embedded font,
 * which tells the two apart. Returns what a glyph really shows. */
export function glyphReader(font) {
  const names = font?.toUnicode?._map,
    present = font?.toFontChar;
  if (!font?.composite || !names || !present) return null;
  const codes = Object.keys(names).map(Number),
    text = (code) => (typeof names[code] === 'number' ? String.fromCodePoint(names[code]) : String(names[code] ?? '')),
    absent = codes.filter((code) => present[code] == null && text(code).trim()),
    unread = codes.filter((code) => present[code] != null && text(code) === ' ');
  const ordered = big5Order(codes, text),
    ideograph = (value) => /[\u3400-\u9fff\uf900-\ufaff]/.test(value),
    company = (code) => {
      // Fonts keep signs and characters in separate ranges.
      const near = codes.filter((other) => other !== code && text(other).trim() && !absent.includes(other)).sort((a, b) => Math.abs(a - code) - Math.abs(b - code)).slice(0, 5);
      return near.filter((other) => ideograph(text(other))).length > near.length / 2;
    };
  const meaning = new Map(absent.length > 3 || (!ordered && !unread.length) ? [] : absent.map((code) => [code, ' ']));
  for (const [code, value] of ordered || []) if (present[code] != null) meaning.set(code, value);
  for (const code of ordered ? [] : meaning.keys()) {
    const match = unread.find((other) => !meaning.has(other) && company(other) === ideograph(text(code)));
    if (match != null) meaning.set(match, text(code));
  }
  if (!meaning.size && !unread.length) return null;
  return (glyph) => meaning.get(glyph.originalCharCode) ?? (glyph.unicode === ' ' && glyph.width >= 800 && unread.includes(glyph.originalCharCode) ? UNREADABLE : glyph.unicode);
}
let big5;
/** Traditional Chinese fonts number their glyphs in Big5 order. Where nearly
 * every named glyph keeps to it, the few that do not carry a wrong name, often
 * that of the character after it. Gives those glyphs their own character. */
function big5Order(codes, text) {
  if (!big5) {
    big5 = { chars: [], ranks: new Map() };
    let decoder;
    try {
      decoder = new TextDecoder('big5', { fatal: true });
    } catch {
      return null;
    }
    for (let lead = 0xa1; lead <= 0xf9; lead++)
      for (let trail = 0x40; trail <= 0xfe; trail++) {
        if (trail > 0x7e && trail < 0xa1) continue;
        let value = null;
        try {
          value = decoder.decode(new Uint8Array([lead, trail]));
        } catch {}
        if (value && !big5.ranks.has(value)) big5.ranks.set(value, big5.chars.length);
        big5.chars.push(value);
      }
  }
  const list = codes.sort((a, b) => a - b).map((code) => ({ code, shift: big5.ranks.has(text(code)) ? big5.ranks.get(text(code)) - code : null })).filter(({ code }) => big5.ranks.has(text(code)) || !text(code).trim());
  if (list.length < 20) return null;
  const wrong = [];
  let kept = 0;
  list.forEach((entry, index) => {
    const before = list.slice(Math.max(0, index - 4), index).map(({ shift }) => shift),
      after = list.slice(index + 1, index + 5).map(({ shift }) => shift),
      // The order holds within a range, so both sides have to agree on it.
      shift = [...before].reverse().find((value) => value !== null && after.includes(value)) ?? null,
      count = [...before, ...after].filter((value) => value === shift).length;
    if (entry.shift !== null && (entry.shift === shift || before.includes(entry.shift) || after.includes(entry.shift))) kept++;
    else if (shift !== null && count >= 3) wrong.push([entry.code, big5.chars[entry.code + shift]]);
  });
  return kept >= list.length * 0.8 ? wrong.filter(([, value]) => value) : null;
}
const CJK = /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/;
export const UNREADABLE = '\ufffd';

/** All results use top-left points, the same space as the text items. */
export function readGraphics(operators, OPS, viewport, { object = () => null, font = () => null } = {}) {
  const page = [0, 0, viewport.width, viewport.height];
  const glyphs = [],
    notes = [],
    paths = [],
    images = [];
  const fresh = () => ({
    ctm: viewport.transform.slice(),
    fill: '000000',
    stroke: '000000',
    fillAlpha: 1,
    strokeAlpha: 1,
    lineWidth: 1,
    dash: false,
    tm: IDENTITY,
    lineX: 0,
    lineY: 0,
    x: 0,
    y: 0,
    font: null,
    size: 1,
    charSpacing: 0,
    wordSpacing: 0,
    scale: 1,
    leading: 0,
    rise: 0,
    mode: 0,
  });
  let points = 0,
    omitted = 0,
    pendingClip = false,
    masked = 0,
    annotation = false,
    typed = false,
    state = { ...fresh(), clip: page };
  const stack = [],
    groups = [];
  const push = () => stack.push({ ...state }),
    pop = () => {
      if (stack.length) state = stack.pop();
    };
  const pattern = (args) => {
    if (args[0] === 'Shading') return shadingColor(object(args[1]));
    omitted++;
    return null;
  };
  const move = (x, y) => {
    state.x = state.lineX += x;
    state.y = state.lineY += y;
  };
  function show(list) {
    const info = state.font && font(state.font),
      unit = Math.abs(info?.fontMatrix?.[0] || 0.001),
      sign = state.size < 0 ? -1 : 1,
      size = Math.abs(state.size);
    for (const glyph of list || []) {
      if (typeof glyph === 'number') {
        const shift = (glyph * size) / 1000;
        if (info?.vertical) state.y -= shift;
        else state.x -= shift * state.scale * sign;
        continue;
      }
      if (!glyph) continue;
      const spacing = (glyph.isSpace ? state.wordSpacing : 0) + state.charSpacing;
      const matrix = multiply(state.ctm, state.tm),
        from = apply(matrix, state.x, state.y + state.rise);
      if (info?.vertical) state.y += (glyph.vmetric ? glyph.vmetric[0] : -glyph.width) * size * unit - spacing;
      else state.x += (glyph.width * size * unit + spacing) * state.scale * sign;
      const to = apply(matrix, state.x, state.y + state.rise);
      if (masked || glyphs.length >= MAX_GLYPHS) continue;
      const shown = info?.read ? info.read(glyph) : glyph.unicode;
      if (!String(glyph.unicode || '').trim() && !String(shown || '').trim()) {
        typed ||= glyph.isSpace || !!glyph.unicode;
        continue;
      }
      (annotation ? notes : glyphs).push({
        text: glyph.unicode,
        shown,
        typed,
        x: from[0],
        y: from[1],
        endX: to[0],
        endY: to[1],
        advance: glyph.width * size * unit * state.scale * Math.hypot(matrix[0], matrix[1]),
        color: overWhite(state.mode === 1 ? state.stroke : state.fill, state.fillAlpha),
        hidden: state.mode === 3 || state.mode === 7,
        heavy: state.mode === 2 || state.mode === 6,
        font: state.font,
        size: size * Math.hypot(matrix[2], matrix[3]),
        order: paths.length + images.length,
      });
      typed = !String(shown || '').trim();
    }
  }
  function path(op, data) {
    const fills = [OPS.fill, OPS.eoFill, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op),
      strokes = [OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op),
      closes = [OPS.closeStroke, OPS.closeFillStroke, OPS.closeEOFillStroke].includes(op);
    const commands = [],
      seen = [];
    const at = (index) => {
      const value = apply(state.ctm, data[index], data[index + 1]);
      seen.push(value);
      return value;
    };
    for (let i = 0; data && i < data.length; ) {
      const code = data[i++];
      if (code === 0) commands.push(['M', ...at(i)]), (i += 2);
      else if (code === 1) commands.push(['L', ...at(i)]), (i += 2);
      else if (code === 2) commands.push(['C', ...at(i), ...at(i + 2), ...at(i + 4)]), (i += 6);
      else if (code === 3) commands.push(['Q', ...at(i), ...at(i + 2)]), (i += 4);
      else if (code === 4) commands.push(['Z']);
      else break;
    }
    if (closes && commands.length) commands.push(['Z']);
    if (seen.length) {
      const box = boxOf(seen),
        width = state.lineWidth * Math.sqrt(Math.abs(state.ctm[0] * state.ctm[3] - state.ctm[1] * state.ctm[2])) || 0,
        pad = strokes ? width / 2 + 0.01 : 0.01,
        shown = intersect([box[0] - pad, box[1] - pad, box[2] + pad, box[3] + pad], state.clip);
      const fill = fills ? overWhite(state.fill, state.fillAlpha) : null,
        stroke = strokes ? overWhite(state.stroke, state.strokeAlpha) : null;
      if (!masked && (fill || stroke) && shown[2] > shown[0] && shown[3] > shown[1]) {
        points += seen.length;
        if (points <= MAX_POINTS)
          paths.push({
            commands,
            box,
            shown,
            fill,
            stroke,
            width: Math.max(0.1, width),
            dash: state.dash,
            order: paths.length + images.length,
          });
        else omitted++;
      }
      if (pendingClip) state.clip = intersect(state.clip, box);
    }
    pendingClip = false;
  }
  function image(source, mask) {
    if (masked) return;
    const corners = [apply(state.ctm, 0, 0), apply(state.ctm, 1, 0), apply(state.ctm, 0, 1), apply(state.ctm, 1, 1)],
      box = boxOf(corners),
      shown = intersect(box, state.clip);
    if (shown[2] - shown[0] < 0.5 || shown[3] - shown[1] < 0.5) return;
    images.push({
      source,
      mask: mask ? overWhite(state.fill, state.fillAlpha) || '000000' : null,
      alpha: state.fillAlpha,
      matrix: state.ctm.slice(),
      box,
      shown,
      order: paths.length + images.length,
    });
  }
  for (let index = 0; index < operators.fnArray.length; index++) {
    const args = operators.argsArray[index] || [];
    switch (operators.fnArray[index]) {
      case OPS.save: push(); break;
      case OPS.restore: pop(); break;
      case OPS.transform: state.ctm = multiply(state.ctm, args); break;
      case OPS.paintFormXObjectBegin:
        push();
        if (args[0]?.length === 6) state.ctm = multiply(state.ctm, args[0]);
        if (args[1]?.length === 4) {
          const [a, b, c, d] = args[1];
          state.clip = intersect(state.clip, boxOf([[a, b], [c, b], [a, d], [c, d]].map(([x, y]) => apply(state.ctm, x, y))));
        }
        break;
      case OPS.paintFormXObjectEnd: pop(); break;
      case OPS.beginGroup:
        push();
        groups.push(!!args[0]?.smask);
        if (args[0]?.smask) masked++;
        break;
      case OPS.endGroup:
        if (groups.pop()) masked--;
        pop();
        break;
      case OPS.beginAnnotation: {
        // Filled form fields and highlights carry their own drawing.
        push();
        annotation = true;
        const [, rect, placement, matrix] = args;
        state = { ...state, ...fresh(), clip: page };
        if (rect?.length === 4) state.clip = intersect(page, boxOf([apply(state.ctm, rect[0], rect[1]), apply(state.ctm, rect[2], rect[3])]));
        if (placement?.length === 6) state.ctm = multiply(state.ctm, placement);
        if (matrix?.length === 6) state.ctm = multiply(state.ctm, matrix);
        break;
      }
      case OPS.endAnnotation:
        pop();
        annotation = false;
        break;
      case OPS.setLineWidth: state.lineWidth = Math.abs(args[0]) || 0; break;
      case OPS.setDash: state.dash = !!args[0]?.some?.((value) => value > 0); break;
      case OPS.setGState:
        for (const [key, value] of args[0] || []) {
          if (key === 'ca') state.fillAlpha = Number(value);
          else if (key === 'CA') state.strokeAlpha = Number(value);
          else if (key === 'LW') state.lineWidth = Math.abs(value);
          else if (key === 'D') state.dash = !!value?.[0]?.some?.((part) => part > 0);
          else if (key === 'Font') [state.font, state.size] = value;
        }
        break;
      case OPS.setFillRGBColor: state.fill = hex(args[0]); break;
      case OPS.setStrokeRGBColor: state.stroke = hex(args[0]); break;
      case OPS.setFillTransparent: state.fill = null; break;
      case OPS.setStrokeTransparent: state.stroke = null; break;
      case OPS.setFillColorN: state.fill = pattern(args); break;
      case OPS.setStrokeColorN: state.stroke = pattern(args); break;
      case OPS.clip:
      case OPS.eoClip: pendingClip = true; break;
      case OPS.constructPath: path(args[0], args[1]?.[0]); break;
      case OPS.shadingFill: {
        const color = overWhite(shadingColor(object(args[0])), state.fillAlpha),
          [a, b, c, d] = state.clip;
        if (color && !masked && c > a && d > b)
          paths.push({
            commands: [['M', a, b], ['L', c, b], ['L', c, d], ['L', a, d], ['Z']],
            box: [a, b, c, d], shown: [a, b, c, d], fill: color, stroke: null, width: 0, dash: false,
            order: paths.length + images.length,
          });
        else omitted++;
        break;
      }
      case OPS.beginText:
        state.tm = IDENTITY;
        state.x = state.y = state.lineX = state.lineY = 0;
        break;
      case OPS.setFont: [state.font, state.size] = args; break;
      case OPS.setCharSpacing: state.charSpacing = args[0]; break;
      case OPS.setWordSpacing: state.wordSpacing = args[0]; break;
      case OPS.setHScale: state.scale = args[0] / 100; break;
      case OPS.setLeading: state.leading = -args[0]; break;
      case OPS.setTextRise: state.rise = args[0]; break;
      case OPS.setTextRenderingMode: state.mode = args[0]; break;
      case OPS.moveText: move(args[0], args[1]); break;
      case OPS.setLeadingMoveText: state.leading = args[1]; move(args[0], args[1]); break;
      case OPS.setTextMatrix:
        state.tm = Array.from(args[0]?.length === 6 ? args[0] : args);
        state.x = state.y = state.lineX = state.lineY = 0;
        break;
      case OPS.nextLine: move(0, state.leading); break;
      case OPS.showText:
      case OPS.showSpacedText: show(args[0]); break;
      case OPS.nextLineShowText: move(0, state.leading); show(args[0]); break;
      case OPS.nextLineSetSpacingShowText:
        state.wordSpacing = args[0];
        state.charSpacing = args[1];
        move(0, state.leading);
        show(args[2]);
        break;
      case OPS.paintImageXObject: image(args[0]); break;
      case OPS.paintInlineImageXObject: image(args[0]); break;
      case OPS.paintImageMaskXObject: image(args[0], true); break;
      case OPS.paintSolidColorImageMask: path(OPS.fill, [0, 0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 4]); break;
      case OPS.paintImageXObjectRepeat:
      case OPS.paintInlineImageXObjectGroup:
      case OPS.paintImageMaskXObjectGroup:
      case OPS.paintImageMaskXObjectRepeat: omitted++; break;
    }
  }
  return { glyphs, paths, images, omitted, noteItems: glyphItems(notes) };
}
/** Text drawn by form fields is absent from the page text, so build it here. */
function glyphItems(glyphs) {
  const items = [];
  let last = null;
  for (const source of glyphs) {
    const glyph = { ...source, text: source.shown || source.text };
    const angle = Math.atan2(glyph.endY - glyph.y, glyph.endX - glyph.x),
      gap = last ? (glyph.x - last.endX) * Math.cos(last.angle) + (glyph.y - last.endY) * Math.sin(last.angle) : 0,
      drop = last ? Math.abs((glyph.y - last.endY) * Math.cos(last.angle) - (glyph.x - last.endX) * Math.sin(last.angle)) : 0;
    if (glyph.hidden) continue;
    if (last && last.font === glyph.font && last.color === glyph.color && Math.abs(last.size - glyph.size) < 0.1 && Math.abs(angle - last.angle) < 0.02 && drop < glyph.size * 0.1 && gap > -glyph.size * 0.3 && gap < glyph.size * 1.2) {
      if (gap > glyph.size * 0.15) {
        last.text += ' ';
        last.charX.push(last.width + gap);
      }
      last.text += glyph.text;
      last.width = Math.hypot(glyph.endX - last.x, glyph.endY - last.y);
      while (last.charX.length <= last.text.length) last.charX.push(last.width);
      last.endX = glyph.endX;
      last.endY = glyph.endY;
      continue;
    }
    const width = Math.hypot(glyph.endX - glyph.x, glyph.endY - glyph.y);
    last = { ...glyph, angle, width, charX: [0] };
    while (last.charX.length <= last.text.length) last.charX.push(width);
    items.push(last);
  }
  return items.map(({ text, x, y, width, size, color, angle, charX, font, heavy }) => ({
    text, x, y: y - size * 0.8, width, height: size, fontSize: Math.min(200, size), color: color || '000000',
    rotation: (angle * 180) / Math.PI, baseline: [x, y], charX, dir: 'ltr', fontFamily: 'sans-serif', fontId: font, heavy,
  }));
}

/** Gives each text item its painted colour. An item that changes colour midway
 * is divided. charX records glyph starts so later steps can divide it again. */
export function colorItems(items, glyphs) {
  const cell = 24,
    buckets = new Map(),
    result = [];
  for (const glyph of glyphs) {
    const key = Math.floor(glyph.x / cell) + ':' + Math.floor(glyph.y / cell);
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(glyph);
  }
  for (const item of items) {
    const angle = (item.rotation * Math.PI) / 180,
      cos = Math.cos(angle),
      sin = Math.sin(angle),
      [originX, originY] = item.baseline,
      found = [];
    const ends = [[0, 0], [item.width, 0], [0, -item.height], [0, item.height]].map(([a, b]) => [originX + cos * a - sin * b, originY + sin * a + cos * b]),
      box = boxOf(ends);
    for (let column = Math.floor(box[0] / cell); column <= Math.floor(box[2] / cell); column++)
      for (let row = Math.floor(box[1] / cell); row <= Math.floor(box[3] / cell); row++)
        for (const glyph of buckets.get(column + ':' + row) || []) {
          const dx = glyph.x - originX,
            dy = glyph.y - originY,
            along = dx * cos + dy * sin,
            across = Math.abs(dy * cos - dx * sin);
          // The first letter of the next item starts where this one ends.
          if (across <= item.fontSize * 0.2 && along >= -0.6 && along < Math.max(0.3, item.width - 0.1))
            found.push({ glyph, along, end: (glyph.endX - originX) * cos + (glyph.endY - originY) * sin });
        }
    if (!found.length) {
      result.push(item);
      continue;
    }
    if (item.dir !== 'ltr' || item.vertical) {
      result.push({ ...item, color: found[0].glyph.color || '000000', hidden: found.every(({ glyph }) => glyph.hidden) });
      continue;
    }
    found.sort((a, b) => a.along - b.along);
    const letters = [...item.text].length === item.text.length ? item.text.split('') : null;
    const charX = new Array(item.text.length + 1).fill(null),
      colors = new Array(item.text.length).fill(null),
      set = [];
    let at = 0,
      complete = true;
    for (const { glyph, along, end } of found) {
      if (letters && !glyph.text.trim()) {
        // A character that the table calls a space.
        if (at < letters.length && !item.text[at].trim()) {
          letters[at] = glyph.shown;
          charX[at] = along;
          colors[at] = glyph.color || '000000';
          glyph.placed = true;
          at++;
        }
        continue;
      }
      while (at < item.text.length && !item.text[at].trim()) at++;
      if (at >= item.text.length) break;
      const options = [glyph.text, glyph.text.normalize('NFKC'), glyph.text.normalize('NFC')],
        match = options.find((value) => value && item.text.startsWith(value, at));
      if (!match) {
        // Repeated drawing at the same place simulates bold in some producers.
        if (at > 0 && options.some((value) => value && item.text.slice(0, at).trimEnd().endsWith(value))) continue;
        // The end of the item before may reach in, or a space with a wrong name.
        if (!at || !glyph.shown.trim()) continue;
        complete = false;
        break;
      }
      set.push({ at, along, advance: glyph.advance, typed: glyph.typed, heavy: glyph.heavy });
      for (let i = 0; i < match.length; i++) {
        charX[at + i] = along + ((end - along) * i) / match.length;
        colors[at + i] = glyph.color || '000000';
        if (letters && match.length === 1 && glyph.shown !== glyph.text) letters[at] = glyph.shown;
      }
      at += match.length;
      charX[at] = end;
    }
    if (!complete || item.text.slice(at).trim()) {
      const totals = new Map();
      for (const { glyph } of found) totals.set(glyph.color, (totals.get(glyph.color) || 0) + 1);
      result.push({
        ...item,
        color: [...totals].sort((a, b) => b[1] - a[1])[0][0] || '000000',
        hidden: found.every(({ glyph }) => glyph.hidden),
        bold: item.bold || found.every(({ glyph }) => glyph.heavy),
      });
      continue;
    }
    if (letters) item.text = letters.join('');
    for (let i = 1; i < charX.length; i++) if (charX[i] == null) charX[i] = charX[i - 1] ?? 0;
    charX[0] ??= 0;
    // Gaps without a typed space. In a table they may divide two cells.
    const leaps = set.filter((next, index) => index && !next.typed && next.along - set[index - 1].along - set[index - 1].advance > item.fontSize * 0.1).map(({ along }) => along),
      tracking = closeUp(item, charX, colors, set);
    if (tracking) item.tracking = tracking;
    const unseen = found.every(({ glyph }) => glyph.hidden);
    // Text recognition puts a space after every character. Those are not typed.
    const colored = { ...item, charX, leaps: tracking ? [] : leaps, typedSpace: found[0].glyph.typed && !unseen, hidden: unseen, bold: item.bold || (set.length > 0 && set.every(({ heavy }) => heavy)) };
    let start = 0;
    for (let i = 1; i <= item.text.length; i++) {
      const previous = colors.slice(start, i).find(Boolean);
      if (i < item.text.length && (!colors[i] || !previous || colors[i] === previous)) continue;
      const piece = item.text.slice(start, i),
        from = start + piece.length - piece.trimStart().length,
        to = start + piece.trimEnd().length;
      if (to > from) result.push({ ...cutItem(colored, from, to), color: unseen ? '000000' : previous || '000000' });
      start = i;
    }
  }
  // Characters that the page text left out altogether.
  const lost = glyphItems(glyphs.filter((glyph) => !glyph.text.trim() && !glyph.placed));
  for (const item of lost) {
    const twin = items.find((other) => other.fontId === item.fontId);
    if (twin) for (const key of ['fontName', 'fontFamily', 'genericFamily', 'italic', 'bold']) item[key] = twin[key];
    item.bold ||= item.heavy;
    const next = result.find((other) => Math.abs(other.baseline[1] - item.baseline[1]) < item.fontSize * 0.2 && Math.abs(other.x - item.x - item.width) < item.fontSize * 0.3);
    if (next) next.spaceBefore = next.typedSpace = false;
  }
  return [...result, ...lost];
}
/** Letter-spaced text comes with a space in every gap. Where the source typed
 * none, the spaces go and the spacing between the letters stays. */
function closeUp(item, charX, colors, set) {
  const gaps = set.slice(1).map((next, index) => ({ gap: next.along - set[index].along - set[index].advance, from: set[index].at + 1, to: next.at, typed: next.typed })),
    loose = gaps.filter(({ from, to, typed }) => to === from + 1 && !typed && item.text[from] === ' ');
  if (!loose.length) return 0;
  const every = gaps.length > 1 && loose.length === gaps.length && gaps.every(({ gap }) => gap > 0 && gap < item.fontSize * 0.3),
    closed = loose.filter(({ from, to, gap }) => gap < item.fontSize * 0.6 && (every || (CJK.test(item.text[from - 1]) && CJK.test(item.text[to]))));
  if (!closed.length) return 0;
  const text = item.text.split('');
  for (const { from } of closed.reverse()) {
    text.splice(from, 1);
    charX.splice(from, 1);
    colors.splice(from, 1);
  }
  item.text = text.join('');
  const sizes = gaps.filter(({ typed }) => !typed).map(({ gap }) => gap).sort((a, b) => a - b),
    middle = sizes[Math.floor(sizes.length / 2)];
  return closed.length >= gaps.length * 0.6 && middle > item.fontSize * 0.04 ? middle : 0;
}
/** Part of an item between two character positions. */
export function cutItem(item, from, to) {
  if (from <= 0 && to >= item.text.length) return item;
  const count = item.text.length,
    at = (index) => (item.charX ? item.charX[index] : (item.width * index) / count),
    left = at(from),
    right = at(to),
    angle = ((item.rotation || 0) * Math.PI) / 180;
  return {
    ...item,
    text: item.text.slice(from, to),
    x: item.x + left,
    width: Math.max(0.1, right - left),
    baseline: item.baseline && [item.baseline[0] + Math.cos(angle) * left, item.baseline[1] + Math.sin(angle) * left],
    charX: item.charX?.slice(from, to + 1).map((value) => value - left),
    spaceBefore: from ? false : item.spaceBefore,
    typedSpace: from ? false : item.typedSpace,
    leaps: item.leaps?.map((value) => value - left).filter((value) => value > 0.01 && value < right - left),
  };
}

function pixels(source, mask) {
  const { width, height, data } = source;
  if (!(width > 0 && height > 0) || width * height > MAX_IMAGE_PIXELS || !data) return null;
  const output = new Uint8Array(width * height * 4);
  if (mask) {
    const tint = [0, 2, 4].map((at) => parseInt(mask.slice(at, at + 2), 16)),
      stride = (width + 7) >> 3;
    for (let y = 0, to = 0; y < height; y++)
      for (let x = 0; x < width; x++, to += 4) {
        output[to] = tint[0];
        output[to + 1] = tint[1];
        output[to + 2] = tint[2];
        output[to + 3] = data[y * stride + (x >> 3)] & (128 >> (x & 7)) ? 0 : 255;
      }
    return output;
  }
  if (source.kind === 1) {
    const stride = (width + 7) >> 3;
    for (let y = 0, to = 0; y < height; y++)
      for (let x = 0; x < width; x++, to += 4) {
        output[to] = output[to + 1] = output[to + 2] = data[y * stride + (x >> 3)] & (128 >> (x & 7)) ? 255 : 0;
        output[to + 3] = 255;
      }
  } else if (source.kind === 2)
    for (let from = 0, to = 0; to < output.length; from += 3, to += 4) {
      output[to] = data[from];
      output[to + 1] = data[from + 1];
      output[to + 2] = data[from + 2];
      output[to + 3] = 255;
    }
  else if (source.kind === 3) output.set(data.subarray(0, output.length));
  else return null;
  return output;
}
function bitmapPixels(source) {
  if (typeof document === 'undefined' || !document.createElement) return null;
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(source.bitmap, 0, 0);
  const data = context.getImageData(0, 0, canvas.width, canvas.height).data;
  canvas.width = canvas.height = 1;
  return new Uint8Array(data.buffer);
}
function shrink(data, width, height, toWidth, toHeight) {
  const output = new Uint8Array(toWidth * toHeight * 4);
  for (let y = 0; y < toHeight; y++) {
    const top = Math.floor((y * height) / toHeight),
      bottom = Math.max(top + 1, Math.floor(((y + 1) * height) / toHeight));
    for (let x = 0; x < toWidth; x++) {
      const left = Math.floor((x * width) / toWidth),
        right = Math.max(left + 1, Math.floor(((x + 1) * width) / toWidth));
      let r = 0,
        g = 0,
        b = 0,
        a = 0;
      for (let row = top; row < bottom; row++)
        for (let column = left; column < right; column++) {
          const at = (row * width + column) * 4,
            alpha = data[at + 3];
          r += data[at] * alpha;
          g += data[at + 1] * alpha;
          b += data[at + 2] * alpha;
          a += alpha;
        }
      const to = (y * toWidth + x) * 4;
      if (a) {
        output[to] = Math.round(r / a);
        output[to + 1] = Math.round(g / a);
        output[to + 2] = Math.round(b / a);
      }
      output[to + 3] = Math.round(a / ((bottom - top) * (right - left)));
    }
  }
  return output;
}
/** Applies a quarter turn or mirror that the page matrix gives the picture. */
function orient(data, width, height, matrix) {
  const [a, b, c, d] = matrix,
    turned = Math.abs(a) + Math.abs(d) < Math.abs(b) + Math.abs(c);
  // Image space has its origin at the top left: u to the right, v downwards.
  const flipX = turned ? c > 0 : a < 0,
    flipY = turned ? b < 0 : d > 0;
  if (!turned && !flipX && !flipY) return { data, width, height };
  const toWidth = turned ? height : width,
    toHeight = turned ? width : height,
    from = new Uint32Array(data.buffer, data.byteOffset, width * height),
    output = new Uint32Array(width * height);
  for (let y = 0; y < toHeight; y++)
    for (let x = 0; x < toWidth; x++) {
      const across = flipX ? toWidth - 1 - x : x,
        down = flipY ? toHeight - 1 - y : y;
      output[y * toWidth + x] = turned ? from[across * width + down] : from[down * width + across];
    }
  return { data: new Uint8Array(output.buffer), width: toWidth, height: toHeight };
}
const CRC = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function chunk(name, body) {
  const output = new Uint8Array(body.length + 12),
    view = new DataView(output.buffer);
  view.setUint32(0, body.length);
  for (let i = 0; i < 4; i++) output[4 + i] = name.charCodeAt(i);
  output.set(body, 8);
  let crc = 0xffffffff;
  for (let i = 4; i < body.length + 8; i++) crc = CRC[(crc ^ output[i]) & 255] ^ (crc >>> 8);
  view.setUint32(body.length + 8, (crc ^ 0xffffffff) >>> 0);
  return output;
}
export async function encodePNG(data, width, height) {
  let opaque = true,
    gray = true;
  for (let i = 0; i < data.length && (opaque || gray); i += 4) {
    if (data[i + 3] !== 255) opaque = false;
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) gray = false;
  }
  const channels = opaque ? (gray ? 1 : 3) : 4,
    stride = width * channels,
    raw = new Uint8Array((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    // The Up filter suits flat artwork and costs one pass.
    const line = y * (stride + 1);
    raw[line] = y ? 2 : 0;
    for (let x = 0; x < width; x++)
      for (let c = 0; c < channels; c++) {
        const at = (y * width + x) * 4 + c;
        raw[line + 1 + x * channels + c] = y ? data[at] - data[at - width * 4] : data[at];
      }
  }
  const packed = new Uint8Array(
      await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer(),
    ),
    header = new Uint8Array(13),
    view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, opaque ? (gray ? 0 : 2) : 6, 0, 0, 0], 8);
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', packed), chunk('IEND', new Uint8Array())],
    output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    output.set(part, offset);
    offset += part.length;
  }
  return { bytes: output, opaque };
}
/** Photographs are far smaller as JPEG. Only a browser canvas can write one. */
async function encodeJPEG(data, width, height) {
  if (typeof document === 'undefined' || typeof ImageData === 'undefined' || !document.createElement) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(data.buffer, data.byteOffset, data.length), width, height), 0, 0);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
    canvas.width = canvas.height = 1;
    return blob?.type === 'image/jpeg' ? new Uint8Array(await blob.arrayBuffer()) : null;
  } catch (_) {
    return null;
  }
}
/** Decodes one placed image. Returns null when pdf.js has no usable pixels. */
export async function readPicture(image, object) {
  let source = image.source;
  if (typeof source === 'string') source = object(source);
  if (source && typeof source.data === 'string') source = { ...source, ...object(source.data) };
  if (!source) return null;
  const { width, height } = source;
  let data = source.bitmap ? bitmapPixels(source) : pixels(source, image.mask);
  if (!data) return null;
  if (image.alpha < 0.995) for (let i = 3; i < data.length; i += 4) data[i] = Math.round(data[i] * image.alpha);
  // A clipped picture keeps only its visible part.
  let turned = orient(data, width, height, image.matrix);
  const [x0, y0, x1, y1] = image.box,
    [left, top, right, bottom] = image.shown,
    skewed = Math.min(Math.abs(image.matrix[0]) + Math.abs(image.matrix[3]), Math.abs(image.matrix[1]) + Math.abs(image.matrix[2])) > 0.02 * (Math.abs(image.matrix[0]) + Math.abs(image.matrix[1]));
  let angle = 0,
    place = { x: left, y: top, width: right - left, height: bottom - top };
  if (skewed) {
    const across = Math.hypot(image.matrix[0], image.matrix[1]),
      down = Math.hypot(image.matrix[2], image.matrix[3]);
    if (image.matrix[0] * image.matrix[3] - image.matrix[1] * image.matrix[2] > 0) return null;
    angle = (Math.atan2(image.matrix[1], image.matrix[0]) * 180) / Math.PI;
    turned = { data, width, height };
    place = { x: (x0 + x1 - across) / 2, y: (y0 + y1 - down) / 2, width: across, height: down };
  } else {
    const from = [
      Math.round(((left - x0) / (x1 - x0)) * turned.width),
      Math.round(((top - y0) / (y1 - y0)) * turned.height),
      Math.round(((right - x0) / (x1 - x0)) * turned.width),
      Math.round(((bottom - y0) / (y1 - y0)) * turned.height),
    ];
    const cutWidth = Math.max(1, from[2] - from[0]),
      cutHeight = Math.max(1, from[3] - from[1]);
    if (cutWidth < turned.width || cutHeight < turned.height) {
      const cut = new Uint8Array(cutWidth * cutHeight * 4);
      for (let y = 0; y < cutHeight; y++) {
        const start = ((Math.min(turned.height - 1, from[1] + y)) * turned.width + Math.min(from[0], turned.width - cutWidth)) * 4;
        cut.set(turned.data.subarray(start, start + cutWidth * 4), y * cutWidth * 4);
      }
      turned = { data: cut, width: cutWidth, height: cutHeight };
    }
  }
  const ratio = Math.min(1, (Math.max(place.width, 1) / 72 * MAX_DPI) / turned.width);
  if (ratio < 0.8) {
    const toWidth = Math.max(1, Math.round(turned.width * ratio)),
      toHeight = Math.max(1, Math.round(turned.height * ratio));
    turned = { data: shrink(turned.data, turned.width, turned.height, toWidth, toHeight), width: toWidth, height: toHeight };
  }
  const png = await encodePNG(turned.data, turned.width, turned.height);
  let output = png.bytes,
    mime = 'image/png';
  if (png.opaque && output.length > 200000) {
    const jpeg = await encodeJPEG(turned.data, turned.width, turned.height);
    if (jpeg && jpeg.length < output.length * 0.7) [output, mime] = [jpeg, 'image/jpeg'];
  }
  return { bytes: output, mime, ...place, rotation: angle, order: image.order };
}
