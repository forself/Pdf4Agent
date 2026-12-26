/* Reads the numbers, amounts, percentages and dates that a PDF prints, and
 * shows a stored value the way its number format does. A value is stored as a
 * number only when the format prints exactly the text of the source again. */
const CURRENCY = 'NT\\$|US\\$|HK\\$|[$€£¥￥]|(?:NTD|TWD|USD|EUR|JPY) ?',
  AMOUNT = new RegExp('^([-+\u2212]?)(' + CURRENCY + ')?([-\u2212]?)(\\d{1,3}(?:,\\d{3})+|\\d+)(\\.\\d+)?( ?%|元|円)?$'),
  // Only the order year, month, day has one meaning everywhere.
  DAY = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})(?: +(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/,
  LONG_DAY = /^(\d{4})年(\d{1,2})月(\d{1,2})日$/;
const quoted = (text) => (text ? '"' + text + '"' : ''),
  squeeze = (text) => text.replace(/\u2212/g, '-').replace(/\s+/g, ' ').trim();

function amount(source) {
  const bracket = /^([^()]*)\(([^()]+)\)$/.exec(source),
    match = AMOUNT.exec(bracket ? bracket[1] + bracket[2] : source);
  if (!match) return null;
  const [, sign, currency = '', inner, whole, fraction = '', unit = ''] = match,
    digits = whole.replace(/,/g, '');
  if ((sign && inner) || (bracket && (sign || inner)) || (digits.length > 1 && digits[0] === '0') || (digits + fraction).replace('.', '').length > 15) return null;
  const percent = unit.endsWith('%'),
    size = Number(digits + fraction),
    value = percent ? Number((size / 100).toPrecision(15)) : size,
    down = !!bracket || [sign, inner].some((mark) => mark && mark !== '+');
  if (!Number.isSafeInteger(Number(digits))) return null;
  return { value: down && value ? -value : value, sign, inner, currency, fraction: fraction.length - 1, comma: whole.includes(','), unit, percent, bracket: bracket && (bracket[1] ? 'inside' : 'outside'), long: digits.length > 11, plain: !currency && !unit && !bracket && !whole.includes(',') && !fraction && !sign };
}
function amountFormat(parts, comma) {
  const body = (parts.comma || comma ? '#,##0' : '0') + (parts.fraction > 0 ? '.' + '0'.repeat(parts.fraction) : '') + (parts.percent ? parts.unit : quoted(parts.unit)),
    money = quoted(parts.currency),
    up = money + body;
  if (parts.bracket) return up + ';' + (parts.bracket === 'inside' ? money + '(' + body + ')' : '(' + up + ')');
  if (parts.inner) return up + ';' + money + '-' + body;
  if (parts.sign === '+') return '+' + up + ';-' + up + ';+' + up;
  return up === '0' && !parts.long ? null : up;
}
function day(source, padded) {
  const long = LONG_DAY.exec(source),
    match = long ? [source, long[1], '', long[2], long[3]] : DAY.exec(source);
  if (!match) return null;
  const [, year, mark, month, date, hour, minute, second] = match;
  padded ||= month[0] === '0' || date[0] === '0';
  const time = Date.UTC(+year, month - 1, +date),
    check = new Date(time);
  // Excel counts a 29 February 1900 that never was.
  if (+year < 1901 || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== +date || hour > 23 || minute > 59 || second > 59) return null;
  const seconds = (+hour || 0) * 3600 + (+minute || 0) * 60 + (+second || 0),
    two = (name, text) => (text.length > 1 && (name === 'h' ? text[0] === '0' : padded) ? name + name : name);
  const code = long ? 'yyyy"年"' + two('m', month) + '"月"' + two('d', date) + '"日"' : ['yyyy', two('m', month), two('d', date)].join(mark === '/' ? '\\/' : '\\-');
  return { value: (time - Date.UTC(1899, 11, 30)) / 864e5 + seconds / 86400, format: code + (hour ? ' ' + two('h', hour) + ':mm' + (second ? ':ss' : '') : '') };
}

/** What the other cells of a column tell about one of them. */
export function columnHints(texts) {
  const list = texts.map(squeeze),
    parts = list.map(amount);
  return {
    // Codes such as 00123 make 12345 beside them a code as well.
    codes: list.some((text) => /^0\d+$/.test(text)),
    comma: parts.some((entry) => entry?.comma),
    numbers: parts.some((entry) => entry && !entry.bracket),
    padded: list.some((text) => /^\d{4}(?:[/-]\d{1,2})*[/年-]0\d/.test(text)),
  };
}
/** { value, format } for a printed number or date, or null for text. */
export function readValue(text, hints = {}) {
  const source = squeeze(String(text ?? ''));
  if (!/\d/.test(source) || source.length > 40 || /[\r\n]/.test(text)) return null;
  const parts = amount(source);
  let found = null;
  if (parts) {
    if (hints.codes && parts.plain) return null;
    // (1) alone is a list number. (1,234) or a column of amounts is a loss.
    if (parts.bracket && !(parts.comma || parts.fraction > 0 || parts.currency || parts.percent || hints.numbers)) return null;
    found = { value: parts.value, format: amountFormat(parts, hints.comma && !parts.percent) };
  } else found = day(source, hints.padded);
  if (!found || !Number.isFinite(found.value)) return null;
  return showValue(found.value, found.format) === source ? found : null;
}

function showDate(value, code) {
  const seconds = Math.round(value * 86400),
    date = new Date(Date.UTC(1899, 11, 30) + seconds * 1000),
    two = (number) => String(number).padStart(2, '0');
  let hours = false;
  return code.replace(/"([^"]*)"|\\(.)|yyyy|mm?|dd?|hh?|ss/g, (part, text, mark) => {
    if (text !== undefined || mark) return text ?? mark;
    if (part === 'yyyy') return String(date.getUTCFullYear());
    if (part[0] === 'h') hours = true;
    const number = { m: hours ? date.getUTCMinutes() : date.getUTCMonth() + 1, d: date.getUTCDate(), h: date.getUTCHours(), s: date.getUTCSeconds() }[part[0]];
    return part.length > 1 ? two(number) : String(number);
  });
}
/** Shows a number with one of the formats that this file writes. */
export function showValue(value, format) {
  const number = Number(value);
  if (!format || format === 'General' || !Number.isFinite(number)) return String(value);
  if (/^yyyy/.test(format)) return showDate(number, format);
  const [up, down, zero] = format.split(/;(?=(?:[^"]*"[^"]*")*[^"]*$)/),
    code = number < 0 && down ? down : number === 0 && zero ? zero : up,
    match = /(#,##0|0)(?:\.(0+))?( ?%)?/.exec(code.replace(/"[^"]*"/g, (text) => '\u0001'.repeat(text.length)));
  if (!match) return String(value);
  const size = Math.abs(number) * (match[3] ? 100 : 1),
    [whole, fraction] = Number(size.toPrecision(15)).toFixed(match[2]?.length || 0).split('.'),
    digits = (match[1] === '0' ? whole : whole.replace(/\B(?=(\d{3})+$)/g, ',')) + (fraction ? '.' + fraction : '') + (match[3] || ''),
    text = (code.slice(0, match.index) + '\u0002' + code.slice(match.index + match[0].length)).replace(/"/g, '').replace('\u0002', () => digits);
  return (number < 0 && !down ? '-' : '') + text;
}
