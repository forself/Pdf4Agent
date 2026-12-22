// Original action glyphs on a 24-unit grid. Format pairs share their content
// mark and reverse the arrow at the opening in the page.
const box = (x,y,w,h,r=1.5) =>
  `M${x+r} ${y}h${w-2*r}q${r} 0 ${r} ${r}v${h-2*r}q0 ${r} -${r} ${r}h-${w-2*r}q-${r} 0 -${r} -${r}v-${h-2*r}q0 -${r} ${r} -${r}Z`;
const ring = (x,y,r) =>
  `M${x-r} ${y}a${r} ${r} 0 1 0 ${r*2} 0a${r} ${r} 0 1 0 -${r*2} 0Z`;
const sheet = 'M5 4q0-2 2-2h7l5 5v13q0 2-2 2H7q-2 0-2-2ZM14 2v5h5';
const stack = box(7,6,13,15,2) + 'M4 17V5q0-2 2-2h10';
const lock = box(4.5,10,15,11,2) + 'M12 14.5V17';
const guard = 'M12 2 20 5v6c0 5-3.6 8.6-8 11-4.4-2.4-8-6-8-11V5Z';
const picture = 'M3 15 8 10l5 5 3-3 5 5' + ring(15.5,8,1.2);
const brackets = 'M3 8V5q0-2 2-2h3M16 3h3q2 0 2 2v3M21 16v3q0 2-2 2h-3M8 21H5q-2 0-2-2v-3';
const out = 'M15 16h7m-3.3-3.3L22 16l-3.3 3.3';
const into = 'M22 16h-7m3.3-3.3L15 16l3.3 3.3';
const page = 'M16 10V7l-5-5H5q-2 0-2 2v16q0 2 2 2h10M11 2v5h5';
const documentMark = page + 'M6.5 10.5h6M6.5 14h4M6.5 17.5h3';
const tableMark = page + 'M6 10.5h6.2v7H6ZM6 14h6.2M9.1 10.5v7';
const slideMark = page + 'M6 10h6.5v5H6ZM9.25 15v2.5M6.75 19l2.5-1.5 2.5 1.5';
const imageMark = 'M20 10V6q0-2-2-2H5q-2 0-2 2v12q0 2 2 2h7M3 15l4-4 4 4M10 14l3-3 1 1' + ring(10.5,8,1.1);

const paths = Object.freeze({
  merge:stack + 'M10.5 13.5h6M13.5 10.5v6',
  split:ring(6,6,3) + ring(6,18,3) + 'M8.2 8.2 20 20M8.2 15.8 20 4',
  images:imageMark + into,
  'pdf-images':imageMark + out,
  extract:'M8 3H5q-2 0-2 2v14q0 2 2 2h13q2 0 2-2v-6M10 13 21 2M13 2h8v8M7 17h5',
  reorder:box(3,4,10,6) + box(3,14,10,6) + 'M19 4v16M16 7l3-3 3 3M16 17l3 3 3-3',
  delete:'M3 6h18M9 6V3h6v3M5.5 6l1 13q.2 2 2 2h7q1.8 0 2-2l1-13M10 10v7M14 10v7',
  rotate:'M4 10a8.5 8.5 0 1 1 .3 6M3 5l1 5 5-1' + box(9,8.5,6.5,8,1),
  watermark:'M12 2C10 6 5 10 5 14.5a7 7 0 0 0 14 0C19 10 14 6 12 2ZM8.5 14.5a3.5 3.5 0 0 0 3.5 3.5',
  'page-numbers':sheet + 'M9 12h6M9 16h6M11 10l-1 8M14 10l-1 8',
  encrypt:lock + 'M8 10V6.5a4 4 0 0 1 8 0V10',
  decrypt:lock + 'M8 10V6.5a4 4 0 0 1 8 0',
  compress:'M3 3l6 6M4 9h5V4M21 3l-6 6M20 9h-5V4M3 21l6-6M4 15h5v5M21 21l-6-6M20 15h-5v5',
  crop:'M6 2v14q0 2 2 2h14M2 6h14q2 0 2 2v14M21 3l-3.5 3.5',
  edit:'M13 3H6q-2 0-2 2v14q0 2 2 2h12q2 0 2-2v-6M9 16l1-4L19 3l3 3-9 9ZM16.5 5.5l3 3',
  sign:'M2 17c6-1 12-13 8-14S5 19 9 17c2-1 3-6 4-5s-1 5 1 5 3-4 4-2 2 1 4 0M4 21h16',
  redact:'M4 4h16M4 8h16M4 20h16' + box(7,11.5,10,5,1) + 'M4 14h2M18 14h2',
  optimize:sheet + 'M12 10v8M9 15l3 3 3-3M9 11h6',
  metadata:sheet + 'M8 11h3M8 14h8M8 17h6' + ring(15,11,1.2),
  sanitize:guard + 'M8.5 12l2.5 2.5 4.5-5',
  bookmarks:'M7 3h10q2 0 2 2v16l-7-4-7 4V5q0-2 2-2ZM9 8h6M9 11h4',
  attachments:'M20 11.5 12.5 19a5 5 0 0 1-7-7L13 4.5a3.3 3.3 0 0 1 4.7 4.7l-7.4 7.4a1.6 1.6 0 0 1-2.3-2.3L15 7.3',
  layout:box(2,4,20,16,2) + 'M12 4v16M2 12h20',
  resize:box(3,7,12,14,1.5) + 'M15 3h6v6M21 3l-7 7',
  'blank-pages':box(5,2,14,20,2) + 'M9 10l6 6M15 10l-6 6',
  pdfa:sheet + 'M8.5 18l3.5-8 3.5 8M10 15h4',
  'redact-raster':'M4 4h10M4 8h16M4 20h12' + box(3,11.5,18,5,1) + 'M6 14h12',
  repair:'M20.8 6.5a6 6 0 0 1-7.7 7.7l-6.2 6.2a2.4 2.4 0 0 1-3.4-3.4l6.2-6.2A6 6 0 0 1 17.5 3l-4.1 4.1 3.4 3.4Z',
  compare:'M9 4H5q-2 0-2 2v12q0 2 2 2h4M15 4h4q2 0 2 2v12q0 2-2 2h-4M12 2v20M6 9h3M6 13h2M15 9h2M15 13h3',
  'extract-text':'M3 8V5h12v3M9 5v14M6 19h6M15 12h6M15 16h4M15 20h6',
  'pdf-markdown':box(2,5,20,14,2) + 'M5.5 15V9l3 4 3-4v6M17 9v6M14.5 12.5 17 15l2.5-2.5',
  forms:box(4,3,16,18,2) + 'M8 8h8M8 12h8M8 16h2M13.5 16l1.3 1.3 2.7-3',
  ocr:brackets + 'M8 9V7h8v2M12 7v10M10 17h4',
  html:box(2,4,20,16,2) + 'M2 8h20M9 11l-3 3 3 3M15 11l3 3-3 3',
  scan:'M6 14 3 7l15-4 3 8M4 14h16q2 0 2 2v3q0 2-2 2H4q-2 0-2-2v-3q0-2 2-2ZM6 17.5h7M18 17.5h.2',
  'docx-pdf':documentMark + into,
  'xlsx-pdf':tableMark + into,
  'pptx-pdf':slideMark + into,
  'pdf-docx':documentMark + out,
  'pdf-xlsx':tableMark + out,
  'pdf-pptx':slideMark + out,

  all:box(3,3,7,7) + box(14,3,7,7) + box(3,14,7,7) + box(14,14,7,7),
  pages:stack + 'M10.5 11h6M10.5 15h4',
  'images-nav':box(3,4,18,16,2) + picture,
  'edit-nav':'M4 20l1-5L17 3q1-1 2 0l2 2q1 1 0 2L9 19ZM14.5 5.5l4 4M14 20h7',
  security:guard + 'M12 9v5',
  convert:'M3 8h17l-4-4M21 16H4l4 4',
  home:'M3 10l9-8 9 8v9q0 2-2 2h-4v-8H9v8H5q-2 0-2-2Z',
  list:box(3,4,3,3,.6)+box(3,10.5,3,3,.6)+box(3,17,3,3,.6)+'M10 5.5h11M10 12h11M10 18.5h11',
  translate:'M2 5h13M8.5 2v3M12 5c-1 6-4 9-9 11m2-8q2 4 6 6m0 8 5.5-14L22 22m-9-5h7',
  menu:'M3 6h18M3 12h18M3 18h18',
  close:'M5 5l14 14M5 19 19 5',
  search:ring(10.5,10.5,7.5) + 'M16 16l5 5',
  'theme-light':ring(12,12,4.5) + 'M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5',
  'theme-dark':'M20.5 15A9 9 0 1 1 9 3.5a8.5 8.5 0 0 0 11.5 11.5Z',
  privacy:guard + 'M8.5 11.5 11 14l5-5',
  download:'M12 3v12M7.5 10.5 12 15l4.5-4.5M3 15v4q0 2 2 2h14q2 0 2-2v-4',
  help:ring(12,12,9.5) + 'M9 9a3 3 0 1 1 4.5 2.6Q12 12.4 12 14M12 17h.01',
  code:'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  workflow:box(2.5,3,7,6) + box(14.5,15,7,6) + 'M9.5 6H16q2 0 2 2v3M6 9v7q0 2 2 2h6.5M11.5 15l3 3-3 3',
  fields:brackets + box(7,7.5,10,3,1) + 'M7 14h10M7 17h6',
  dictionary:'M12 6C9 4 6 3.5 2.5 4.5v14c3.5-1 6.5-.5 9.5 1.5 3-2 6-2.5 9.5-1.5v-14C18 3.5 15 4 12 6Zm0 0v14M6 9l2.5.6M6 13l2.5.6',
  chevron:'M9 5l7 7-7 7',
  arrow:'M3 12h18M14 5l7 7-7 7',
  warning:'M10.3 4a2 2 0 0 1 3.4 0l8 14q1.5 3-2 3H4.3q-3.5 0-2-3ZM12 9v5M12 17h.01',
  check:'M4 12l5 5L20 6',
  back:'M21 12H3M10 5l-7 7 7 7',
  online:'M2 8a15 15 0 0 1 20 0M5.5 12a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 20h.01',
  offline:'M3 3l18 18M2 8q1.4-1.3 3-2M9 4.5Q16 3 22 8M5.5 12q1.6-1.5 4-2M14 9.8q2.4.4 4.5 2.2M9 16a5 5 0 0 1 6 0M12 20h.01'
});

function paint(node) {
  const ctx = node.getContext('2d');
  if (!ctx) return;
  const name = node.dataset.icon;
  ctx.setTransform(node.width / 24, 0, 0, node.height / 24, 0, 0);
  ctx.clearRect(0, 0, 24, 24);
  ctx.lineWidth = 1.7;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.strokeStyle = getComputedStyle(node.isConnected ? node : document.documentElement).color;
  ctx.stroke(new Path2D(Object.hasOwn(paths,name) ? paths[name] : sheet));
}

export function icon(name) {
  const node = document.createElement('canvas');
  node.width = node.height = 96;
  node.className = 'desk-icon';
  node.dataset.icon = name;
  node.setAttribute('aria-hidden','true');
  paint(node);
  return node;
}

export function paintIcons(root = document) {
  if (root.matches?.('canvas.desk-icon')) paint(root);
  root.querySelectorAll('canvas.desk-icon').forEach(paint);
}
