/* Writes the flowing layout as WordprocessingML with real paragraphs, tables,
 * sections, lists, headings and drawings. */
import { layoutDocument, markerGap, buildLines, lineJoin, spaced, fragments, right, bottom, CJK } from './office-word-layout.js';

const EMU = 12700,
  WP = 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',
  WPG = 'http://schemas.microsoft.com/office/word/2010/wordprocessingGroup',
  WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape',
  PIC = 'http://schemas.openxmlformats.org/drawingml/2006/picture',
  MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006';
const twips = (value) => Math.round(value * 20),
  emu = (value) => Math.round(value * EMU);

/* PDF font names are PostScript names. Word needs the installed family. */
const FAMILIES = [
  [/jhenghei|正黑/i, 'Microsoft JhengHei', 'Microsoft JhengHei'],
  [/yahei|雅黑/i, 'Microsoft YaHei', 'Microsoft YaHei'],
  [/dfkai|biaukai|標楷|kaiu|kaiti|楷/i, null, 'DFKai-SB'],
  [/pmingliu|新細明/i, null, 'PMingLiU'],
  [/mingliu|細明|lisong|songti ?tc|\bming\b/i, null, 'MingLiU'],
  [/simsun|宋体|songti|stsong|fangsong/i, null, 'SimSun'],
  [/simhei|黑体/i, null, 'SimHei'],
  [/pingfang|heiti ?tc|stheiti|lihei/i, null, 'Microsoft JhengHei'],
  [/noto ?(?:sans|serif) ?(?:cjk ?)?(?:tc|hk)|sourcehan(?:sans|serif) ?(?:tc|tw)|思源/i, 'Noto Sans TC', 'Noto Sans TC'],
  [/meiryo/i, 'Meiryo', 'Meiryo'],
  [/yugothic|yu gothic/i, null, 'Yu Gothic'],
  [/yumincho|yu mincho|hiramin|kozmin/i, null, 'Yu Mincho'],
  [/ms-?p?gothic|hirakaku|hiragino|kozgo|ipa.*gothic|noto ?sans ?(?:cjk ?)?jp/i, null, 'MS Gothic'],
  [/ms-?p?mincho|ipa.*mincho/i, null, 'MS Mincho'],
  [/malgun/i, 'Malgun Gothic', 'Malgun Gothic'],
  [/times|nimbusrom|liberation ?serif|tinos|termes|cmr\d|cmti|cmbx/i, 'Times New Roman'],
  [/arial ?narrow/i, 'Arial Narrow'],
  [/arial|helvetica|nimbussan|liberation ?sans|arimo|heros/i, 'Arial'],
  [/courier|nimbusmon|liberation ?mono|cousine/i, 'Courier New'],
  [/calibri|carlito/i, 'Calibri'],
  [/cambria|caladea/i, 'Cambria'],
  [/consolas/i, 'Consolas'],
  [/segoe/i, 'Segoe UI'],
  [/verdana|dejavu ?sans(?! ?mono)/i, 'Verdana'],
  [/georgia/i, 'Georgia'],
  [/tahoma/i, 'Tahoma'],
  [/trebuchet/i, 'Trebuchet MS'],
  [/garamond/i, 'Garamond'],
  [/palatino/i, 'Palatino Linotype'],
];
function families(item) {
  const name = String(item.fontName || item.fontFamily || '').replace(/^[A-Z]{6}\+/, ''),
    generic = String(item.genericFamily || item.fontFamily || ''),
    known = FAMILIES.find(([pattern]) => pattern.test(name));
  const serif = /serif/i.test(generic) && !/sans/i.test(generic),
    mono = /mono/i.test(generic) || /mono|courier|consol/i.test(name);
  let latin = known?.[1],
    asian = known?.[2];
  // Symbol fonts only draw their own codes. Real characters show as empty boxes.
  if (/wingdings|webdings|dingbats|^symbol/i.test(name) && !/[\uf000-\uf0ff]/.test(item.text)) latin = serif ? 'Times New Roman' : 'Arial';
  if (!latin) {
    const plain = name.replace(/[-,](?:regular|bold|italic|oblique|medium|light|semibold|black|roman|mt|ps).*$/i, '').replace(/(?:PS)?MT$/, '');
    // An unknown Latin family keeps its own name, spaced as people write it.
    const usable = !known && /^[A-Za-z][A-Za-z ]{2,30}$/.test(plain) && !/^(?:sans-serif|serif|monospace|g d)/i.test(plain) && item.fontName && !CJK.test(item.text);
    latin = usable ? plain.replace(/([a-z])([A-Z])/g, '$1 $2') : mono && !CJK.test(item.text) ? 'Courier New' : serif || /ming|song|mincho|kai/i.test(name) ? 'Times New Roman' : 'Arial';
  }
  asian ||= /[\u3040-\u30ff]/.test(item.text) ? 'Yu Gothic' : serif ? 'PMingLiU' : 'Microsoft JhengHei';
  return { latin, asian };
}

export async function writeWord(zip, source, state, context, tools) {
  const { NS, XML, escape, color, picture, relationships, progress, tick } = tools;
  const layout = layoutDocument(source),
    relations = [
      { id: 'rIdStyles', type: NS.r + '/styles', target: 'styles.xml' },
      { id: 'rIdSettings', type: NS.r + '/settings', target: 'settings.xml' },
    ];
  for (const key of layout.warningKeys) state.warningKeys.add(key);
  let drawings = 0;

  /* runs */
  const styleOf = (item) => {
    const { latin, asian } = families(item);
    return { latin, asian, size: Math.max(2, Math.round(item.fontSize * 2)), bold: !!item.bold, italic: !!item.italic, color: color(item.color), underline: !!item.underline, strike: !!item.strike, shade: item.shade || null, raise: item.raise || null, boxed: item.boxed || null, tracking: item.tracking ? Math.round(item.tracking * 4) * 5 : 0 };
  };
  const tally = (list) => {
    const totals = new Map();
    for (const [key, weight] of list) totals.set(key, (totals.get(key) || 0) + weight);
    return [...totals].sort((a, b) => b[1] - a[1])[0]?.[0];
  };
  const allText = layout.pages.flatMap((page) => page.parts.flatMap((part) => part.columns.flatMap((column) => column.blocks))).filter((block) => block.kind === 'p');
  const common = (blocks, fallback) => {
    const styles = blocks.flatMap((block) => block.lines.flatMap((line) => line.items.filter((item) => item.text).map((item) => [styleOf(item), item.text]))),
      pick = (read) => tally(styles.map(([style, text]) => [read(style, text), text.length]).filter(([value]) => value !== null));
    if (!styles.length) return fallback;
    return {
      latin: pick((style, text) => (CJK.test(text) ? null : style.latin)) || pick((style) => style.latin),
      asian: pick((style, text) => (CJK.test(text) ? style.asian : null)) || fallback.asian,
      size: pick((style) => style.size), bold: pick((style) => style.bold), italic: pick((style) => style.italic), color: pick((style) => style.color),
    };
  };
  const factory = { latin: 'Arial', asian: 'Microsoft JhengHei', size: 22, bold: false, italic: false, color: '000000' },
    normal = { ...common(allText.filter((block) => !block.heading), factory), bold: false, italic: false, color: '000000' },
    headings = new Map();
  for (const level of [1, 2, 3, 4]) {
    const own = allText.filter((block) => block.heading === level);
    if (own.length) headings.set(level, common(own, normal));
  }
  const toggle = (name, value, base) => (value === base ? '' : value ? '<w:' + name + '/>' : '<w:' + name + ' w:val="0"/>');
  const properties = (style, base) => {
    const fonts = style.latin === base.latin && style.asian === base.asian ? '' : '<w:rFonts w:ascii="' + escape(style.latin) + '" w:hAnsi="' + escape(style.latin) + '" w:eastAsia="' + escape(style.asian) + '" w:cs="' + escape(style.latin) + '"/>';
    const body =
      fonts + toggle('b', style.bold, base.bold) + toggle('i', style.italic, base.italic) + (style.strike ? '<w:strike/>' : '') +
      (style.color === base.color ? '' : '<w:color w:val="' + style.color + '"/>') +
      (style.tracking ? '<w:spacing w:val="' + style.tracking + '"/>' : '') +
      (style.size === base.size ? '' : '<w:sz w:val="' + style.size + '"/><w:szCs w:val="' + style.size + '"/>') +
      (style.underline ? '<w:u w:val="single"/>' : '') +
      (style.boxed ? '<w:bdr w:val="single" w:sz="4" w:space="0" w:color="' + color(style.boxed) + '"/>' : '') +
      (style.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="' + color(style.shade) + '"/>' : '') +
      (style.raise ? '<w:vertAlign w:val="' + style.raise + '"/>' : '');
    return body && '<w:rPr>' + body + '</w:rPr>';
  };
  const textXML = (text) =>
    text.split(/(\t|\n)/).filter(Boolean).map((part) => (part === '\t' ? '<w:tab/>' : part === '\n' ? '<w:br/>' : '<w:t xml:space="preserve">' + escape(part) + '</w:t>')).join('');
  const sameStyle = (a, b) => a && b && Object.keys(a).every((key) => a[key] === b[key]);

  /** Text pieces of a paragraph with the source line breaks taken out. */
  function pieces(paragraph) {
    const output = [],
      // Lines that were only stretched to the margin keep normal spacing.
      loose = paragraph.lines.every((line) => line.items.some((item) => item.tracking));
    // Text set tighter than its size would wrap in a cell of the same width.
    const letters = paragraph.lines.length === 1 && paragraph.lines[0].items.every((item) => !item.figure && !item.tracking && [...item.text].every((char) => CJK.test(char))) ? paragraph.lines[0].items : [],
      natural = letters.reduce((total, item) => total + [...item.text].length * item.fontSize, 0),
      tight = natural > paragraph.width + 2 && natural < paragraph.width * 1.08 ? (paragraph.width - natural) / letters.reduce((total, item) => total + [...item.text].length, 0) : 0;
    const add = (text, style, extra) => {
      const last = output.at(-1);
      if (!extra && last && !last.drawing && sameStyle(last.style, style)) last.text += text;
      else output.push({ text, style, ...extra });
    };
    paragraph.lines.forEach((line, index) => {
      const items = line.items;
      if (line.pageStart && index) output.push({ text: '', style: styleOf(items[0]), mark: true });
      if (line.columnBreak && index) output.push({ text: '', style: styleOf(items[0]), column: true });
      if (index) {
        const last = output.findLast((piece) => piece.text),
          join = last && !items[0].figure ? lineJoin(last.text, items[0].text, layout.words) : ' ';
        if (join === 'soft') last.text = last.text.trimEnd().slice(0, -1);
        else if (join) last.text += join;
      }
      const stops = line.tabbed ? new Set(fragments(line, 2).slice(1).map((part) => part.items[0])) : null;
      items.forEach((item, at) => {
        if (item.figure) {
          add('', styleOf(item), { drawing: figureXML(item.figure) });
          return;
        }
        const style = styleOf(item);
        if (!loose) style.tracking = tight ? Math.floor(tight * 20) : 0;
        if (paragraph.pull) style.tracking = (style.tracking || 0) - paragraph.pull;
        if (at) {
          const before = items[at - 1];
          if (stops?.has(item)) add('\t', style);
          else if (before.figure || spaced(before, item)) {
            const last = output.at(-1);
            // The space takes the earlier style so underlines stay unbroken.
            if (last && !last.drawing && last.style.underline === style.underline) last.text += ' ';
            else add(' ', { ...style, underline: false, strike: false, shade: null });
          }
        }
        add(item.text, style);
      });
    });
    return output;
  }
  const dropStart = (list, count) => {
    while (count > 0 && list.length) {
      const piece = list[0],
        lead = piece.text.length - piece.text.trimStart().length;
      if (piece.text.length - lead > count) {
        piece.text = piece.text.slice(lead + count);
        count = 0;
      } else {
        count -= piece.text.length - lead;
        list.shift();
      }
    }
    if (list[0]) list[0].text = list[0].text.replace(/^\s+/, '');
    while (list.length && !list[0].text && !list[0].drawing && !list[0].mark && !list[0].column) {
      list.shift();
      if (list[0]) list[0].text = list[0].text.replace(/^\s+/, '');
    }
  };
  /** Contents lines: a right tab with dots replaces the typed dots. */
  function contentsLine(list) {
    const text = list.map((piece) => piece.text).join(''),
      match = /^(.*?\S)\s*(?:[.．·‧・…]\s?){5,}\s*([\divxlc]+)\s*$/i.exec(text);
    if (!match) return null;
    const output = [];
    let at = 0;
    const tail = text.lastIndexOf(match[2]);
    for (const piece of list) {
      const head = piece.text.slice(0, Math.max(0, match[1].length - at));
      if (head) output.push({ ...piece, text: head });
      at += piece.text.length;
    }
    output.push({ ...list.at(-1), text: '\t' + text.slice(tail).trim() });
    return output;
  }
  function paragraphXML(paragraph, { before = 0, area, breakPage = false, sectionXML = '', pageStart = false, inCell = false }) {
    const base = headings.get(paragraph.heading) || normal;
    let list = pieces(paragraph),
      tabs = '';
    const first = paragraph.lines[0],
      hasDrawing = list.some((piece) => piece.drawing);
    if (first.leader) {
      const contents = contentsLine(list);
      if (contents) {
        list = contents;
        tabs = '<w:tab w:val="right" w:leader="dot" w:pos="' + twips(right(first) - area.left) + '"/>';
      }
    } else if (first.tabbed) {
      const parts = fragments(first, 2);
      tabs = parts.slice(1).map((part, index) => {
        const last = index === parts.length - 2 && right(part) > area.right - 3;
        return '<w:tab w:val="' + (last ? 'right' : 'left') + '" w:pos="' + Math.max(1, twips((last ? right(part) : part.x) - area.left)) + '"/>';
      }).join('');
    }
    let numbering = '';
    if (paragraph.list) {
      dropStart(list, paragraph.marker.length);
      numbering = '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="' + paragraph.list + '"/></w:numPr>';
    } else if (paragraph.marker && !paragraph.heading && paragraph.first < -1) {
      const style = list[0]?.style;
      dropStart(list, paragraph.marker.length);
      list.unshift({ text: paragraph.marker.text + { tab: '\t', space: ' ', nothing: '' }[markerGap(paragraph)], style });
    }
    // Whole-line shading belongs to the paragraph.
    const shades = new Set(list.filter((piece) => piece.text.trim()).map((piece) => piece.style.shade));
    const pitch = paragraph.pitch,
      size = paragraph.size,
      exact = !hasDrawing && pitch < size * 1.38;
    const indent = paragraph.indent || 0,
      hanging = paragraph.first || 0;
    const xml = list.map((piece) => {
      if (piece.drawing) return '<w:r>' + piece.drawing + '</w:r>';
      if (!piece.text && !piece.mark && !piece.column) return '';
      return '<w:r>' + properties(piece.style, base) + (piece.mark ? '<w:lastRenderedPageBreak/>' : '') + (piece.column ? '<w:br w:type="column"/>' : '') + textXML(piece.text) + '</w:r>';
    });
    return (
      '<w:p><w:pPr>' +
      (paragraph.heading ? '<w:pStyle w:val="Heading' + paragraph.heading + '"/>' : '') +
      (breakPage ? '<w:pageBreakBefore/>' : '') +
      numbering +
      (tabs ? '<w:tabs>' + tabs + '</w:tabs>' : '') +
      '<w:spacing w:before="' + twips(before) + '" w:after="0" w:line="' + twips(pitch) + '" w:lineRule="' + (exact ? 'exact' : 'atLeast') + '"/>' +
      (indent || hanging || paragraph.list || paragraph.after > 0.5 ? '<w:ind w:left="' + twips(indent) + '"' + (paragraph.after > 0.5 ? ' w:right="' + twips(paragraph.after) + '"' : '') + (hanging > 0 ? ' w:firstLine="' + twips(hanging) + '"' : hanging < 0 ? ' w:hanging="' + twips(-hanging) + '"' : ' w:firstLine="0"') + '/>' : '') +
      (paragraph.align !== 'left' ? '<w:jc w:val="' + paragraph.align + '"/>' : '') +
      sectionXML +
      '</w:pPr>' +
      (pageStart ? '<w:r><w:lastRenderedPageBreak/></w:r>' : '') +
      xml.join('') +
      '</w:p>'
    );
  }
  const spacer = (height, sectionXML = '', extra = '') =>
    '<w:p><w:pPr>' + extra + '<w:spacing w:before="0" w:after="0" w:line="' + Math.max(20, twips(height)) + '" w:lineRule="exact"/>' + sectionXML + '<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>';

  /* drawings */
  const pictureXML = (input, x, y, unit) => {
    const image = picture(state, input),
      id = 'rIdImage' + image.id;
    relations.push({ id, type: NS.r + '/image', target: 'media/' + image.name });
    return (
      '<pic:pic xmlns:pic="' + PIC + '"><pic:nvPicPr><pic:cNvPr id="' + ++drawings + '" name="' + image.name + '"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="' + id +
      '"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm' + (input.rotation ? ' rot="' + Math.round(input.rotation * 60000) + '"' : '') +
      '><a:off x="' + unit(x) + '" y="' + unit(y) + '"/><a:ext cx="' + Math.max(1, emu(input.width)) + '" cy="' + Math.max(1, emu(input.height)) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic>'
    );
  };
  const paint = (value) => '<a:solidFill><a:srgbClr val="' + color(value) + '"/></a:solidFill>';
  function shapeXML(path, x, y) {
    const [left, top, end, low] = path.box,
      width = Math.max(0.05, end - left),
      height = Math.max(0.05, low - top),
      at = (px, py) => '<a:pt x="' + emu(px - left) + '" y="' + emu(py - top) + '"/>';
    const commands = path.commands.map(([type, ...v]) =>
      type === 'M' ? '<a:moveTo>' + at(v[0], v[1]) + '</a:moveTo>'
        : type === 'L' ? '<a:lnTo>' + at(v[0], v[1]) + '</a:lnTo>'
          : type === 'C' ? '<a:cubicBezTo>' + at(v[0], v[1]) + at(v[2], v[3]) + at(v[4], v[5]) + '</a:cubicBezTo>'
            : type === 'Q' ? '<a:quadBezTo>' + at(v[0], v[1]) + at(v[2], v[3]) + '</a:quadBezTo>' : '<a:close/>').join('');
    return (
      '<wps:wsp><wps:cNvPr id="' + ++drawings + '" name="Shape ' + drawings + '"/><wps:cNvSpPr/><wps:spPr><a:xfrm><a:off x="' + emu(left - x) + '" y="' + emu(top - y) + '"/><a:ext cx="' + emu(width) + '" cy="' + emu(height) +
      '"/></a:xfrm><a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst><a:path w="' + emu(width) + '" h="' + emu(height) + '">' + commands + '</a:path></a:pathLst></a:custGeom>' +
      (path.fill ? paint(path.fill) : '<a:noFill/>') +
      (path.stroke ? '<a:ln w="' + Math.max(3175, emu(path.width)) + '">' + paint(path.stroke) + (path.dash ? '<a:prstDash val="dash"/>' : '') + '</a:ln>' : '<a:ln><a:noFill/></a:ln>') +
      '</wps:spPr><wps:bodyPr/></wps:wsp>'
    );
  }
  /** Labels of a drawing, one text box for the words of a line. */
  const labelsOf = (items) => {
    const flat = items.filter((item) => Math.abs(item.rotation || 0) <= 3);
    return [...items.filter((item) => !flat.includes(item)), ...buildLines(flat.map((item) => ({ ...item }))).flatMap((line) => fragments(line)).map((line) => (line.items.length === 1 ? line.items[0] : { ...line.items[0], x: line.x, width: line.width, fontSize: line.size, text: line.text, runs: line.items }))];
  };
  function labelXML(item, x, y) {
    const width = item.width * 1.12 + item.fontSize,
      height = item.fontSize * 1.3,
      turned = Math.abs(item.rotation || 0) > 3,
      long = !turned && item.text.length > 8,
      runs = (item.runs || [item]).map((run, index, all) => '<w:r>' + properties({ ...styleOf(run), tracking: snug(run) }, normal) + textXML((index && spaced(all[index - 1], run) ? ' ' : '') + run.text) + '</w:r>').join(''),
      cx = item.x + item.width / 2,
      cy = turned ? item.y + item.height / 2 : item.base - item.fontSize * 0.32;
    return (
      '<wps:wsp><wps:cNvPr id="' + ++drawings + '" name="Text ' + drawings + '"/><wps:cNvSpPr txBox="1"/><wps:spPr><a:xfrm' + (turned ? ' rot="' + Math.round((((item.rotation % 360) + 360) % 360) * 60000) + '"' : '') + '><a:off x="' + emu(long ? item.x - x : cx - width / 2 - x) + '" y="' + emu(cy - height / 2 - y) +
      '"/><a:ext cx="' + emu(width) + '" cy="' + emu(height) + '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/><a:ln><a:noFill/></a:ln></wps:spPr><wps:txbx><w:txbxContent><w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="' + twips(height) +
      '" w:lineRule="exact"/>' + (long ? '' : '<w:jc w:val="center"/>') + '</w:pPr>' + runs + '</w:p></w:txbxContent></wps:txbx><wps:bodyPr wrap="none" lIns="0" tIns="0" rIns="0" bIns="0" anchor="ctr"/></wps:wsp>'
    );
  }
  /** Labels have a fixed place, so letters set tightly stay as tight. */
  function snug(item) {
    const letters = [...item.text],
      over = letters.length * item.fontSize - item.width;
    return letters.length > 1 && letters.every((char) => CJK.test(char)) && over > item.width * 0.02 && over < item.width * 0.15 ? -Math.round((over / letters.length) * 20) : styleOf(item).tracking;
  }
  /** Inline by default. place: {behind} for the page, {x, y} beside text. */
  function figureXML(figure, place) {
    // Turned text: one text box per item, each with its own angle.
    if (figure.note && figure.items.length > 1) return figure.items.map((item) => figureXML({ ...figure, items: [item] }, place)).join('');
    let { x, y, width, height } = figure;
    if (figure.note) {
      const [item] = figure.items;
      width = item.width + item.fontSize;
      height = item.fontSize * 1.3;
      x = item.x + item.width / 2 - width / 2;
      y = item.y + item.height / 2 - height / 2;
    }
    const cx = Math.max(1, emu(width)),
      cy = Math.max(1, emu(height)),
      single = figure.pictures.length === 1 && !figure.paths.length && !figure.items.length;
    let graphic;
    if (single) graphic = '<a:graphic><a:graphicData uri="' + PIC + '">' + pictureXML(figure.pictures[0], 0, 0, () => 0) + '</a:graphicData></a:graphic>';
    else if (figure.note) graphic = '<a:graphic><a:graphicData uri="' + WPS + '">' + labelXML(figure.items[0], x, y).replace(/<wps:cNvPr [^>]*>/, '') + '</a:graphicData></a:graphic>';
    else {
      const layers = [...figure.paths.map((path) => ({ order: path.order, xml: () => shapeXML(path, x, y) })), ...figure.pictures.map((input) => ({ order: input.order, xml: () => pictureXML(input, input.x - x, input.y - y, emu) }))].sort((a, b) => a.order - b.order);
      const children = layers.map((layer) => layer.xml()).join('') + labelsOf(figure.items).map((item) => labelXML(item, x, y)).join('');
      graphic = '<a:graphic><a:graphicData uri="' + WPG + '"><wpg:wgp><wpg:cNvGrpSpPr/><wpg:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="' + cx + '" cy="' + cy + '"/><a:chOff x="0" y="0"/><a:chExt cx="' + cx + '" cy="' + cy + '"/></a:xfrm></wpg:grpSpPr>' + children + '</wpg:wgp></a:graphicData></a:graphic>';
    }
    const id = ++drawings,
      extent = '<wp:extent cx="' + cx + '" cy="' + cy + '"/><wp:effectExtent l="0" t="0" r="0" b="0"/>',
      name = '<wp:docPr id="' + id + '" name="' + (single ? 'Picture ' : 'Drawing ') + id + '"/><wp:cNvGraphicFramePr/>';
    // Some readers drop labels inside inline groups, so a labelled drawing is
    // anchored to an empty paragraph that is exactly as tall as the drawing.
    if (!place && figure.items.length) place = { x: x - (figure.from ?? x), y: 0, own: true };
    const body = !place
      ? '<wp:inline distT="0" distB="0" distL="0" distR="0">' + extent + name + graphic + '</wp:inline>'
      : '<wp:anchor distT="0" distB="0" distL="' + (place.behind ? 0 : 90000) + '" distR="' + (place.behind ? 0 : 90000) + '" simplePos="0" relativeHeight="' + id + '" behindDoc="' + (place.behind ? 1 : 0) +
        '" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="' + (place.behind ? 'page' : 'column') + '"><wp:posOffset>' + emu(place.behind ? x : place.x) + '</wp:posOffset></wp:positionH><wp:positionV relativeFrom="' + (place.behind ? 'page' : 'paragraph') +
        '"><wp:posOffset>' + emu(place.behind ? y : place.y) + '</wp:posOffset></wp:positionV>' + extent + (place.behind || place.own ? '<wp:wrapNone/>' : '<wp:wrapSquare wrapText="bothSides"/>') + name + graphic + '</wp:anchor>';
    const drawing = '<w:drawing>' + body + '</w:drawing>';
    return single ? drawing : '<mc:AlternateContent><mc:Choice Requires="' + (figure.note ? 'wps' : 'wpg') + '">' + drawing + '</mc:Choice></mc:AlternateContent>';
  }

  /* tables */
  const eighths = (edge) => (edge ? Math.min(48, Math.max(2, Math.round(edge.width * 8))) : 0);
  const border = (name, edge) => (edge ? '<w:' + name + ' w:val="' + (edge.dash ? 'dashed' : 'single') + '" w:sz="' + eighths(edge) + '" w:space="0" w:color="' + color(edge.color) + '"/>' : '<w:' + name + ' w:val="nil"/>');
  function tableXML(table, area, pageStart) {
    const widths = table.xs.slice(1).map((x, index) => Math.max(20, twips(x) - twips(table.xs[index]))),
      rows = [];
    // Word adds the rule above a row to its height. The source rows include it.
    const ruleAbove = (row) => Math.max(0, ...table.cells.map((cell) => eighths(cell.row === row ? cell.borders?.top : cell.row + cell.rowSpan === row ? cell.borders?.bottom : null) / 8));
    for (let row = 0; row < table.ys.length - 1; row++) {
      const height = table.ys[row + 1] - table.ys[row],
        cells = [];
      const fixed = table.cells.some((cell) => cell.side && cell.row === row && cell.rowSpan === 1);
      let filled = false;
      for (let column = 0; column < widths.length; ) {
        const cell = table.cells.find((entry) => entry.row <= row && entry.row + entry.rowSpan > row && entry.column <= column && entry.column + entry.columnSpan > column) || { row, column, rowSpan: 1, columnSpan: 1, blocks: [], borders: {} };
        const { side } = cell,
          top = side ? 0 : table.ys[cell.row],
          inner = side ? { left: 0, right: side.width } : { left: table.xs[cell.column] + table.padding, right: table.xs[cell.column + cell.columnSpan] - table.padding },
          first = cell.row === row;
        const room = side ? side.height : table.ys[cell.row + cell.rowSpan] - top - 0.6 - ruleAbove(cell.row),
          texts = (cell.blocks || []).filter((block) => block.kind === 'p'),
          need = sumOf((cell.blocks || []).map((block) => block.height));
        // Row heights are fixed by the source. Tighten text that would push them.
        const squeeze = texts.length && need > room ? Math.max(0.72, (room - (need - sumOf(texts.map((block) => block.height)))) / sumOf(texts.map((block) => block.height))) : 1;
        const extent = inner.right - inner.left + table.padding * 2;
        // One line as wide as its cell. The rules take some of that width in Word.
        const pulled = (block) => {
          const over = block.width + 1 - extent,
            letters = [...block.lines[0].text].length;
          return !side && block.lines.length === 1 && over > 0 && over < block.width * 0.1 ? { ...block, pull: Math.ceil((over * 20) / Math.max(1, letters)) } : block;
        };
        let spare = Math.max(0, room - need);
        let cursor = top + (cell.valign === 'top' ? 0 : height),
          content = '';
        if (first)
          for (const block of cell.blocks || []) {
            const gap = Math.max(0, Math.min(spare, block.y - cursor)),
              start = pageStart || block.pageStart;
            pageStart = false;
            spare -= gap;
            const hung = (block.hung || []).map((figure) => '<w:r>' + figureXML(figure, { x: figure.x - inner.left, y: figure.y - block.y, own: true }) + '</w:r>').join('');
            if (block.kind === 'p') content += paragraphXML(squeeze < 1 ? { ...pulled(block), pitch: Math.max(block.size * 1.02, block.pitch * squeeze) } : pulled(block), { before: gap < 1.5 ? 0 : gap, area: inner, pageStart: start, inCell: true }).replace('</w:pPr>', '</w:pPr>' + hung);
            else content += '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/>' + (block.align === 'center' && !hung ? '<w:jc w:val="center"/>' : '') + '</w:pPr>' + hung + '<w:r>' + figureXML(block) + '</w:r></w:p>';
            cursor = bottom(block);
          }
        const borders = cell.borders || {};
        // A row filled by its own lines needs no height. With one, Word moves
        // the whole row to the next page instead of splitting it.
        if (first && cell.rowSpan === 1 && !side && sumOf(texts.map((block) => block.lines.length)) > 2 && need > room * 0.93) filled = true;
        // One line that fits its source cell with less margin than the others.
        const line = first && !side ? Math.max(0, ...texts.filter((block) => block.lines.length === 1).map((block) => block.width + (block.align === 'left' ? Math.max(0, block.x - inner.left) : 0) + 1)) : 0,
          margin = line > extent - table.padding * 2 ? Math.max(0, extent - line) : null,
          centred = margin !== null && texts.some((block) => block.align === 'center'),
          before = margin === null ? 0 : centred ? margin / 2 : Math.min(table.padding, margin);
        cells.push(
          '<w:tc><w:tcPr><w:tcW w:w="' + sumOf(widths.slice(cell.column, cell.column + cell.columnSpan)) + '" w:type="dxa"/>' +
            (cell.columnSpan > 1 ? '<w:gridSpan w:val="' + cell.columnSpan + '"/>' : '') +
            (cell.rowSpan > 1 ? (first ? '<w:vMerge w:val="restart"/>' : '<w:vMerge/>') : '') +
            '<w:tcBorders>' + border('top', borders.top) + border('left', borders.left) + border('bottom', borders.bottom) + border('right', borders.right) + ['tl2br', 'tr2bl'].map((name) => (borders[name] ? border(name, borders[name]) : '')).join('') + '</w:tcBorders>' +
            (cell.shade ? '<w:shd w:val="clear" w:color="auto" w:fill="' + color(cell.shade) + '"/>' : '') +
            (margin === null ? '' : '<w:tcMar><w:left w:w="' + twips(before) + '" w:type="dxa"/><w:right w:w="' + twips(margin - before) + '" w:type="dxa"/></w:tcMar>') +
            (cell.direction ? '<w:textDirection w:val="' + cell.direction + '"/>' : '') +
            '<w:vAlign w:val="' + (cell.valign || 'top') + '"/></w:tcPr>' + (content || '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="200" w:lineRule="exact"/></w:pPr></w:p>') + '</w:tc>',
        );
        column = cell.column + cell.columnSpan;
      }
      rows.push('<w:tr><w:trPr><w:trHeight w:val="' + Math.max(20, twips(filled && !fixed ? 1 : height - ruleAbove(row))) + '" w:hRule="' + (fixed ? 'exact' : 'atLeast') + '"/>' + (row < (table.headerRows || 0) ? '<w:tblHeader/>' : '') + '</w:trPr>' + cells.join('') + '</w:tr>');
    }
    const pad = twips(table.padding);
    return (
      '<w:tbl><w:tblPr><w:tblW w:w="' + sumOf(widths) + '" w:type="dxa"/><w:tblInd w:w="' + twips(table.x - area.left) + '" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="' + pad + '" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="' + twips(table.paddingRight ?? Math.min(table.padding, 3)) +
      '" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>' + widths.map((width) => '<w:gridCol w:w="' + width + '"/>').join('') + '</w:tblGrid>' + rows.join('') + '</w:tbl>'
    );
  }
  const sumOf = (list) => list.reduce((total, value) => total + value, 0);

  /* headers and footers */
  const { header, footer } = layout.furniture,
    notes = [];
  // Word sets the number of a simple field in the paragraph font, not its own.
  const field = (style, number) => ['<w:fldChar w:fldCharType="begin"/>', '<w:instrText xml:space="preserve"> PAGE </w:instrText>', '<w:fldChar w:fldCharType="separate"/>', '<w:t>' + number + '</w:t>', '<w:fldChar w:fldCharType="end"/>'].map((part) => '<w:r>' + style + part + '</w:r>').join('');
  const furnitureXML = (lines, area) =>
    lines.map((entry, at) => {
      const { line, roles, offset } = entry,
        parts = fragments(line, 2),
        middle = line.x + line.width / 2,
        centred = parts.length === 1 && Math.abs(middle - area.centre) < 6,
        tail = parts.length === 1 && !centred && right(line) > area.right - 6 && line.x > area.centre;
      let digit = 0;
      const runs = line.items.map((item, index) => {
        const style = properties(styleOf(item), normal),
          before = index && parts.some((part) => part.items[0] === item) ? '<w:r><w:tab/></w:r>' : index && spaced(line.items[index - 1], item) ? '<w:r>' + style + '<w:t xml:space="preserve"> </w:t></w:r>' : '';
        return before + item.text.split(/(\d+)/).filter(Boolean).map((part) => {
          const role = /^\d+$/.test(part) ? roles[digit++] : null;
          return role?.offset != null ? field(style, part) : '<w:r>' + style + '<w:t xml:space="preserve">' + escape(part) + '</w:t></w:r>';
        }).join('');
      });
      const tabs = parts.slice(1).map((part, index) => {
        const last = index === parts.length - 2 && right(part) > area.right - 6;
        return '<w:tab w:val="' + (last ? 'right' : 'left') + '" w:pos="' + Math.max(1, twips((last ? right(part) : part.x) - area.left)) + '"/>';
      }).join('');
      return '<w:p><w:pPr>' + (tabs ? '<w:tabs>' + tabs + '</w:tabs>' : '') + '<w:spacing w:before="' + (at ? Math.max(0, twips(line.y - bottom(lines[at - 1].line))) : 0) + '" w:after="0" w:line="' + twips(line.size * 1.2) + '" w:lineRule="exact"/>' + (!centred && !tail && line.x - area.left > 1 ? '<w:ind w:left="' + twips(line.x - area.left) + '"/>' : '') + (centred ? '<w:jc w:val="center"/>' : tail ? '<w:jc w:val="right"/>' : '') + '</w:pPr>' + runs.join('') + '</w:p>';
    }).join('');
  const first = layout.pages[0];
  for (const [zone, lines] of [['header', header], ['footer', footer]]) {
    if (!lines?.length) continue;
    const root = zone === 'header' ? 'hdr' : 'ftr';
    zip.file('word/' + zone + '1.xml', XML + '<w:' + root + ' xmlns:w="' + NS.w + '" xmlns:r="' + NS.r + '">' + furnitureXML(lines, first.bounds) + '</w:' + root + '>');
    relations.push({ id: 'rId_' + zone, type: NS.r + '/' + zone, target: zone + '1.xml' });
    state.overrides.push({ part: '/word/' + zone + '1.xml', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.' + zone + '+xml' });
    notes.push('<w:' + zone + 'Reference w:type="default" r:id="rId_' + zone + '"/>');
  }
  const furniture = [...(header || []), ...(footer || [])],
    numbered = furniture.find((entry) => entry.offset != null),
    pageStart = numbered ? (first.page.number ?? 1) + numbered.offset : null,
    titlePage = furniture.length > 0 && furniture.every((entry) => !entry.onFirst);

  /* sections */
  // Another font can make a page a line or two longer. Where pages end on a
  // break, that would leave those lines alone on a page of their own.
  const breaks = layout.pages.slice(1).filter((entry) => entry.breakBefore).length,
    spareRoom = breaks >= (layout.pages.length - 1) * 0.2 && breaks > 0 ? layout.body * 3 : 0,
    footerTop = footer?.length ? Math.min(...footer.map((entry) => entry.line.y)) : null;
  // Word drops the space above the first paragraph of a page. Pages that run on
  // from one hard break share the top margin of the highest one instead.
  const tops = new Map();
  for (let at = 0; at < layout.pages.length; ) {
    let end = at + 1;
    while (end < layout.pages.length && !layout.pages[end].breakBefore) end++;
    const run = layout.pages.slice(at, end),
      top = Math.min(...run.map((entry) => entry.top)),
      // The first paragraph of the document keeps its space.
      most = at ? run[0].page.height * 0.6 : 108;
    for (const entry of run) tops.set(entry, Number.isFinite(top) ? Math.min(most, Math.max(14, top - 2)) : 72);
    at = end;
  }
  const marginsOf = (entry, area, columns) => {
    const { page, frame } = entry,
      found = Number.isFinite(frame.top),
      top = tops.get(entry),
      low = found ? Math.min(90, Math.max(14, page.height - frame.bottom - 4)) : 72;
    const least = footerTop === null ? 14 : page.height - footerTop + 3,
      bottom = columns > 1 ? low : Math.max(Math.min(low, least), low - spareRoom);
    return { top, bottom, left: Math.max(0, area.left), right: Math.max(0, page.width - area.right) };
  };
  function sectionXML(section, isFirst) {
    const { page } = section.entry,
      margins = section.margins,
      columns = section.columns,
      paper = page.upright || page,
      // Vertical text: lines start at the top and advance from the right.
      edges = page.upright ? { top: margins.left, right: margins.top, bottom: margins.right, left: margins.bottom } : margins;
    const headerAt = header?.length ? Math.max(10, header[0].line.y - 2) : Math.min(36, margins.top / 2),
      footerAt = footer?.length ? Math.max(10, page.height - bottom(footer.at(-1).line) - 2) : Math.min(36, margins.bottom / 2);
    return (
      '<w:sectPr>' + notes.join('') + (isFirst ? '' : '<w:type w:val="' + (section.fresh ? 'nextPage' : 'continuous') + '"/>') +
      '<w:pgSz w:w="' + twips(paper.width) + '" w:h="' + twips(paper.height) + '"' + (paper.width > paper.height ? ' w:orient="landscape"' : '') + '/>' +
      '<w:pgMar w:top="' + twips(edges.top) + '" w:right="' + twips(edges.right) + '" w:bottom="' + twips(edges.bottom) + '" w:left="' + twips(edges.left) + '" w:header="' + twips(headerAt) + '" w:footer="' + twips(footerAt) + '" w:gutter="0"/>' +
      (isFirst && pageStart != null && pageStart !== 1 && pageStart >= 0 ? '<w:pgNumType w:start="' + pageStart + '"/>' : '') +
      (columns.length > 1
        ? '<w:cols w:num="' + columns.length + '" w:equalWidth="0">' + columns.map((column, index) => '<w:col w:w="' + twips(column.right - column.left) + '"' + (index < columns.length - 1 ? ' w:space="' + twips(columns[index + 1].left - column.right) + '"' : '') + '/>').join('') + '</w:cols>'
        : '<w:cols w:space="720"/>') +
      (isFirst && titlePage ? '<w:titlePg/>' : '') +
      (page.upright ? '<w:textDirection w:val="tbRl"/>' : '') +
      '</w:sectPr>'
    );
  }
  const sections = [];
  const sameColumns = (a, b) => a.length === b.length && a.every((column, index) => Math.abs(column.left - b[index].left) < 6 && Math.abs(column.right - b[index].right) < 14);
  for (const [pageIndex, entry] of layout.pages.entries()) {
    const parts = entry.parts.length ? entry.parts : [{ columns: [{ ...entry.bounds, blocks: [] }] }];
    parts.forEach((part, partIndex) => {
      const previous = sections.at(-1),
        area = part.columns.length > 1 ? { left: part.columns[0].left, right: part.columns.at(-1).right } : entry.bounds,
        sameSize = previous && previous.entry.page.width === entry.page.width && previous.entry.page.height === entry.page.height;
      const lead = part.columns.find((column) => column.blocks.length)?.blocks[0],
        hard = partIndex === 0 && pageIndex > 0 && entry.breakBefore;
      let section = previous;
      if (!previous || !sameSize || !sameColumns(previous.columns, part.columns) || (partIndex && part.columns.length > 1) || (hard && (lead?.kind !== 'p' || Math.abs(tops.get(entry) - previous.margins.top) > 3))) {
        section = { entry, columns: part.columns, area, margins: marginsOf(entry, area, part.columns.length), content: [], fresh: !sameSize || hard };
        sections.push(section);
      }
      section.content.push({ part, entry, partIndex, breakPage: hard && section === previous });
    });
  }
  // A column that stops short needs a break, or the next one would run up into
  // it. A full one flows on by itself, also when the fonts differ.
  for (const section of sections)
    for (const { part, entry, partIndex } of section.content) {
      const floor = entry.page.height - section.margins.bottom;
      part.columns.forEach((column, index) => {
        const earlier = part.columns[index - 1];
        if (!earlier) return;
        const end = column.reached ?? Math.max(earlier.resume || 0, (index === 1 && partIndex === 0 && entry.resume) || 0, ...earlier.blocks.map(bottom)),
          lead = column.resume == null ? column.blocks[0] : null,
          line = (lead?.kind === 'p' ? lead.size : layout.body) * 2.6;
        column.starts = end > 0 && floor - end > Math.max(line, lead && lead.kind !== 'p' ? lead.height : 0);
        if (column.starts && column.resumeLine) column.resumeLine.columnBreak = true;
      });
    }
  const body = [];
  // Position on the source page. null: the next block starts a fresh column.
  let cursor = null;
  sections.forEach((section, sectionIndex) => {
    const out = [];
    let ending = null;
    for (const { part, entry, partIndex, breakPage } of section.content) {
      let mustBreak = breakPage;
      if (partIndex === 0) cursor = entry === layout.pages[0] || entry.breakBefore ? section.margins.top : (entry.resume ?? null);
      const partTop = cursor;
      let behind = partIndex === 0 ? entry.behind : [];
      part.columns.forEach((column, columnIndex) => {
        // After a break the column starts level with the first one.
        if (columnIndex) cursor = column.resume ?? (column.starts ? partTop : null);
        const area = column;
        let columnBreak = !!column.starts && column.resume == null;
        const floats = column.blocks.filter((block) => block.float);
        const blocks = column.blocks.filter((block) => !block.float);
        if (floats.length && !blocks.some((block) => block.kind === 'p')) blocks.push(...floats.splice(0).map((block) => ({ ...block, float: false })));
        const hosts = new Map();
        for (const float of floats) {
          const host = blocks.filter((block) => block.kind === 'p').sort((a, b) => Math.abs(a.y - float.y) - Math.abs(b.y - float.y))[0];
          hosts.set(host, [...(hosts.get(host) || []), float]);
        }
        for (const block of blocks) {
          let before = cursor === null ? 0 : Math.max(0, Math.min(entry.page.height * 0.6, block.y - cursor));
          if (cursor === null && block.y - section.margins.top > 60 && !columnIndex) before = Math.min(200, block.y - section.margins.top);
          if (before < 0.8) before = 0;
          const starts = block.pageStart && entry !== layout.pages[0];
          let prefix = '';
          if (columnBreak) prefix += '<w:r><w:br w:type="column"/></w:r>';
          for (const figure of behind) prefix += '<w:r>' + figureXML(figure, { behind: true }) + '</w:r>';
          for (const float of hosts.get(block) || []) prefix += '<w:r>' + figureXML(float, { x: float.x - area.left, y: float.y - block.y }) + '</w:r>';
          behind = [];
          if (block.kind === 'p') {
            // Text beside a floating picture is moved by the wrap, not by indents.
            if (hosts.has(block) && before >= 1) {
              out.push(spacer(before, '', mustBreak ? '<w:pageBreakBefore/>' : ''));
              mustBreak = false;
              before = 0;
            }
            let xml = paragraphXML(block, { before, area: { left: block.left, right: block.limit }, breakPage: mustBreak, pageStart: starts });
            if (prefix) xml = xml.replace('</w:pPr>', '</w:pPr>' + prefix);
            out.push(xml);
            ending = 'p';
          } else {
            if (prefix || mustBreak) {
              out.push('<w:p><w:pPr>' + (mustBreak ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>' + prefix + '</w:p>');
              ending = 'p';
            }
            if (block.kind === 'table') {
              if (before >= 1 || ending === 'table') out.push(spacer(Math.max(1, before)));
              out.push(tableXML(block, area, starts));
              ending = 'table';
            } else if (block.kind === 'rule') {
              out.push('<w:p><w:pPr><w:pBdr><w:top w:val="' + (block.dash ? 'dashed' : 'single') + '" w:sz="' + Math.min(48, Math.max(2, Math.round(block.weight * 8))) + '" w:space="0" w:color="' + color(block.color) + '"/></w:pBdr><w:spacing w:before="' + twips(before) + '" w:after="0" w:line="40" w:lineRule="exact"/><w:ind w:left="' + twips(block.x - area.left) + '" w:right="' + Math.max(0, twips(area.right - right(block))) + '"/></w:pPr>' + (starts ? '<w:r><w:lastRenderedPageBreak/></w:r>' : '') + '</w:p>');
              ending = 'p';
            } else {
              const middle = block.x + block.width / 2,
                centred = Math.abs(middle - (area.left + area.right) / 2) < 8 && block.x - area.left > 4,
                tail = !centred && right(block) > area.right - 4 && block.x - area.left > 40;
              const labelled = block.items.length > 0;
              if (labelled) block.from = area.left;
              // Readers differ on whether an anchor counts the space above it.
              if (labelled && before >= 1) {
                out.push(spacer(before));
                before = 0;
              }
              out.push('<w:p><w:pPr><w:spacing w:before="' + twips(before) + '" w:after="0"' + (labelled ? ' w:line="' + twips(block.height) + '" w:lineRule="exact"' : '') + '/>' + (labelled || centred || tail || block.x - area.left <= 1 ? '' : '<w:ind w:left="' + twips(block.x - area.left) + '"/>') + (labelled ? '' : centred ? '<w:jc w:val="center"/>' : tail ? '<w:jc w:val="right"/>' : '') + '</w:pPr><w:r>' + (starts ? '<w:lastRenderedPageBreak/>' : '') + figureXML(block) + '</w:r></w:p>');
              ending = 'p';
            }
          }
          mustBreak = columnBreak = false;
          cursor = Math.max(bottom(block), (cursor ?? block.y) + before + block.height);
        }
      });
      cursor = Math.max(cursor ?? 0, ...part.columns.flatMap((column) => column.blocks.map(bottom)));
      if (behind.length) {
        out.push('<w:p><w:pPr>' + (mustBreak ? '<w:pageBreakBefore/>' : '') + '<w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr>' + behind.map((figure) => '<w:r>' + figureXML(figure, { behind: true }) + '</w:r>').join('') + '</w:p>');
        ending = 'p';
      }
    }
    if (!out.length || ending !== 'p') out.push(spacer(1));
    if (sectionIndex < sections.length - 1) {
      // Section settings live in the last paragraph of the section.
      const last = out.length - 1,
        at = out[last].indexOf('</w:pPr>'),
        mark = out[last].lastIndexOf('<w:rPr>', at),
        place = mark > 0 && out[last].slice(mark, at).endsWith('</w:rPr>') ? out[last].indexOf('</w:rPr>', mark) + 8 : at;
      out[last] = out[last].slice(0, place) + sectionXML(section, sectionIndex === 0) + out[last].slice(place);
    } else out.push(sectionXML(section, sectionIndex === 0));
    body.push(...out);
  });
  for (let index = 0; index < source.length; index++) {
    progress(context, index + 1, source.length + 1);
    if (index % 20 === 0) await tick(context);
  }

  zip.file(
    'word/document.xml',
    XML + '<w:document xmlns:w="' + NS.w + '" xmlns:r="' + NS.r + '" xmlns:a="' + NS.a + '" xmlns:wp="' + WP + '" xmlns:mc="' + MC + '" xmlns:wpg="' + WPG + '" xmlns:wps="' + WPS + '"><w:body>' + body.join('') + '</w:body></w:document>',
  );
  const fontsXML = (style) => '<w:rFonts w:ascii="' + escape(style.latin) + '" w:hAnsi="' + escape(style.latin) + '" w:eastAsia="' + escape(style.asian) + '" w:cs="' + escape(style.latin) + '"/>',
    sizeXML = (style) => '<w:sz w:val="' + style.size + '"/><w:szCs w:val="' + style.size + '"/>';
  zip.file(
    'word/styles.xml',
    XML + '<w:styles xmlns:w="' + NS.w + '"><w:docDefaults><w:rPrDefault><w:rPr>' + fontsXML(normal) + '<w:color w:val="000000"/>' + sizeXML(normal) + '</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>' +
      // Gaps between Chinese and Latin text are already spaces. Automatic ones would widen each line.
      '<w:autoSpaceDE w:val="0"/><w:autoSpaceDN w:val="0"/><w:spacing w:after="0"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>' +
      // Word ignores the East Asian font of the document defaults.
      '<w:rPr>' + fontsXML(normal) + '</w:rPr></w:style>' +
      [...headings].map(([level, style]) => '<w:style w:type="paragraph" w:styleId="Heading' + level + '"><w:name w:val="heading ' + level + '"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:uiPriority w:val="9"/><w:qFormat/><w:pPr><w:keepNext/><w:keepLines/><w:outlineLvl w:val="' + (level - 1) + '"/></w:pPr><w:rPr>' + fontsXML(style) + (style.bold ? '<w:b/>' : '') + (style.italic ? '<w:i/>' : '') + '<w:color w:val="' + style.color + '"/>' + sizeXML(style) + '</w:rPr></w:style>').join('') +
      '</w:styles>',
  );
  zip.file(
    'word/settings.xml',
    XML + '<w:settings xmlns:w="' + NS.w + '"><w:zoom w:percent="100"/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>',
  );
  if (layout.lists.length) {
    zip.file(
      'word/numbering.xml',
      XML + '<w:numbering xmlns:w="' + NS.w + '">' +
        layout.lists.map((list, index) => '<w:abstractNum w:abstractNumId="' + index + '"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="' + list.start + '"/><w:numFmt w:val="' + list.format + '"/>' + (list.gap === 'tab' ? '' : '<w:suff w:val="' + list.gap + '"/>') + '<w:lvlText w:val="' + escape(list.pattern) + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="420" w:hanging="420"/></w:pPr></w:lvl></w:abstractNum>').join('') +
        layout.lists.map((_, index) => '<w:num w:numId="' + (index + 1) + '"><w:abstractNumId w:val="' + index + '"/></w:num>').join('') +
        '</w:numbering>',
    );
    relations.push({ id: 'rIdNumbering', type: NS.r + '/numbering', target: 'numbering.xml' });
    state.overrides.push({ part: '/word/numbering.xml', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml' });
  }
  zip.file('word/_rels/document.xml.rels', relationships(relations));
  for (const [part, type] of [['document', 'document.main'], ['styles', 'styles'], ['settings', 'settings']])
    state.overrides.push({ part: '/word/' + part + '.xml', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.' + type + '+xml' });
  state.warningKeys.add('reverse.warnings.docxReflow');
}
