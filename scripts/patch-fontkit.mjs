import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const expectedOriginal = 'd8df561b9fba98e24f2e5130e40948809281bbbc55a20c412359f1a0a5eb35a6';
const expectedPrevious = ['8aff6fef1e5c38df409102715f2e963f5a7431157075207a44b443408a600a82', 'd645151928f7536c7c1f3f97402000de441c80564f501fb2a9beb5e6176c0036'];
const expectedPatched = '193798c160f3fbf490d23002775c309c647464ec99eeb35abb97e4c0bfdda8da';
const before = 'offSize:this.cff.length', after = 'offSize:4';
const notice = '/*! Paperdesk modification: Backported CFF Header OffSize=4 and stable FDSelect/subroutine mapping. Corrected FDSelect range lookup. See licenses/fontkit-patch.json; original MIT notices remain in vendor/licenses/fontkit.txt. */\n';
const backportCommit = '5d723995b4ff35ce78c9a486d89ede93672f047a';
const backportSourceSHA = 'd595a914cf96eca5b55be02003e040ae34e27442925e35f40e90342bab6976ab';
const changes = [
  { before, after },
  { before: '.subsetFontdict=function(e){e.FDArray=[],e.FDSelect={version:0,fds:[]};for(var t,r={},n=[],i=Qy(this.glyphs)', after: '.subsetFontdict=function(e){e.FDArray=[],e.FDSelect={version:0,fds:[]};for(var t,r={},n=[],fdmap={},i=Qy(this.glyphs)' },
  { before: 'n.push({})),r[o]=!0,e.FDSelect.fds.push(e.FDArray.length-1)', after: 'n.push({}),fdmap[o]=e.FDArray.length-1),r[o]=!0,e.FDSelect.fds.push(fdmap[o])' },
  { before: 'for(var u in s._usedSubrs)n[n.length-1][u]=!0', after: 'for(var u in s._usedSubrs)n[fdmap[o]][u]=!0' },
  { before: 'if(!(i<n&&e>t[i+1].first))return t[i].fd', after: 'if(!(i<n&&e>=t[i+1].first))return t[i].fd' }
];
const hash = value => createHash('sha256').update(value).digest('hex');
const relative = value => path.join(root, value);

export async function patchFontkit({ verify = false } = {}) {
  if (verify) {
    // A downloaded ZIP intentionally has no node_modules. Its runtime bytes and
    // reverse patch can be checked against the pinned upstream SHA offline.
    const record = JSON.parse(await readFile(relative('licenses/fontkit-patch.json'), 'utf8'));
    const runtime = await readFile(relative('vendor/fontkit.umd.min.js'));
    if (hash(runtime) !== expectedPatched || record.result.sha256 !== expectedPatched || record.result.path !== 'vendor/fontkit.umd.min.js' || record.result.bytes !== runtime.length) throw Error('Fontkit patched runtime SHA-256 mismatch');
    const value = runtime.toString('utf8'); if (!value.startsWith(notice)) throw Error('Missing fontkit modification notice');
    let body = value.slice(notice.length); for (const change of changes.slice().reverse()) { if (body.split(change.after).length !== 2) throw Error('Fontkit reverse patch match count differs'); body = body.replace(change.after, change.before); } if (hash(Buffer.from(body)) !== expectedOriginal) throw Error('Fontkit reverse patch does not reproduce the pinned upstream distribution');
    if (record.package !== '@pdf-lib/fontkit' || record.version !== '1.1.1' || record.license !== 'MIT' || record.upstream.sha256 !== expectedOriginal || record.patch.minifiedBefore !== before || record.patch.minifiedAfter !== after || record.patch.matches !== 1 || record.patch.modificationNotice !== notice.trim()) throw Error('Fontkit patch metadata differs from the pinned patch');
    if (record.reviewedFixCount !== 3 || record.backport.commit !== backportCommit || record.backport.sha256 !== backportSourceSHA || JSON.stringify(record.minifiedChanges) !== JSON.stringify(changes)) throw Error('Fontkit fix metadata differs from the reviewed fixes');
    if (hash(await readFile(relative('licenses/fontkit-upstream-CFFSubset.txt'))) !== backportSourceSHA) throw Error('Fontkit pinned upstream source evidence differs');
    for (const file of ['vendor/licenses/fontkit.txt', 'vendor/licenses/fontkit-patch.txt']) if ((await readFile(relative(file))).length < 40) throw Error('Missing full fontkit license/modification notice');
    console.log('PASS three fontkit CFF fixes ' + expectedPatched + ' (verified offline without node_modules)'); return record;
  }
  const sourcePath = 'node_modules/@pdf-lib/fontkit/dist/fontkit.umd.min.js';
  const original = await readFile(relative(sourcePath));
  if (hash(original) !== expectedOriginal) throw Error('Unsupported fontkit UMD: expected the pinned @pdf-lib/fontkit 1.1.1 bytes');
  let source = original.toString('utf8');
  for (const change of changes) { if (source.split(change.before).length !== 2) throw Error('Each reviewed fontkit replacement must match exactly once'); source = source.replace(change.before, change.after); }
  const patched = Buffer.from(notice + source);
  if (hash(patched) !== expectedPatched) throw Error('Reproduced fontkit output does not match its frozen hash');
  const readable = await readFile(relative('node_modules/@pdf-lib/fontkit/dist/fontkit.umd.js'));
  const record = {
    schemaVersion: 2, reviewedFixCount: 3,
    package: '@pdf-lib/fontkit', version: '1.1.1', license: 'MIT',
    source: 'https://registry.npmjs.org/@pdf-lib/fontkit/-/fontkit-1.1.1.tgz',
    upstream: { path: 'dist/fontkit.umd.min.js', bytes: original.length, sha256: hash(original), readablePath: 'dist/fontkit.umd.js', readableSha256: hash(readable) },
    backport: { repository: 'https://github.com/foliojs/fontkit', commit: backportCommit, source: 'https://raw.githubusercontent.com/foliojs/fontkit/' + backportCommit + '/src/subset/CFFSubset.js', path: 'licenses/fontkit-upstream-CFFSubset.txt', sha256: backportSourceSHA },
    minifiedChanges: changes,
    patch: {
      function: 'CFFSubset.encode / CFF Header',
      sourceBefore: 'offSize: this.cff.length', sourceAfter: 'offSize: 4',
      minifiedBefore: before, minifiedAfter: after, matches: 1,
      reason: 'The original writes a font byte length into a one-byte OffSize field; the resulting value 24 violates the CFF OffSize range and is rejected by native font readers. Four bytes is a valid absolute-offset size.',
      specification: 'https://adobe-type-tools.github.io/font-tech-notes/pdfs/5176.CFF.pdf',
      specificationSections: ['3 Data Types: OffSize is 1, 2, 3 or 4', '6 Header: offSize is the absolute-offset size'],
      modificationNotice: notice.trim()
    },
    additionalFix: { function: 'CFFSubset.subsetFontdict', reason: 'When glyphs return to an already used FontDict after a different FontDict, preserve the original FDSelect index and collect local subroutines in the matching bank. The previous last-added index can remove glyph outlines.', sourceBefore: 'topDict.FDSelect.fds.push(topDict.FDArray.length - 1); used_subrs[used_subrs.length - 1][subr] = true;', sourceAfter: 'fd_select[fd] = topDict.FDArray.length - 1; topDict.FDSelect.fds.push(fd_select[fd]); used_subrs[fd_select[fd]][subr] = true;' },
    rangeLookupFix: { function: 'CFFFont.fdForGlyph', origin: 'local', reason: 'FDSelect formats 3 and 4 list ranges by their first glyph. The original binary search kept the first glyph of a range in the range before it, so that glyph was read with another subroutine set. In the bundled Noto Sans TC this left the full-width colon, the left single quotation mark and the Bopomofo letter B blank.', sourceBefore: 'gid > ranges[mid + 1].first', sourceAfter: 'gid >= ranges[mid + 1].first', specification: 'https://adobe-type-tools.github.io/font-tech-notes/pdfs/5176.CFF.pdf', specificationSections: ['19 FDSelect: Format 3 Range3 first glyph index in range'] },
    result: { path: 'vendor/fontkit.umd.min.js', bytes: patched.length, sha256: hash(patched) },
    notices: ['vendor/licenses/fontkit.txt', 'vendor/licenses/fontkit-patch.txt']
  };
  const recordPath = relative('licenses/fontkit-patch.json');
  if (verify) {
    const stored = JSON.parse(await readFile(recordPath, 'utf8'));
    if (JSON.stringify(stored) !== JSON.stringify(record)) throw Error('Fontkit patch metadata differs from the pinned reproducible result');
    if (hash(await readFile(relative(record.result.path))) !== record.result.sha256) throw Error('Fontkit patched runtime SHA-256 mismatch');
  } else {
    const current = await readFile(relative(record.result.path));
    if (![expectedOriginal, ...expectedPrevious, record.result.sha256].includes(hash(current))) throw Error('Refusing to overwrite an unrecognized fontkit runtime');
    await mkdir(relative('licenses'), { recursive: true }); await mkdir(relative('vendor/licenses'), { recursive: true });
    await writeFile(relative(record.result.path), patched);
    await writeFile(recordPath, JSON.stringify(record, null, 2) + '\n');
    await writeFile(relative('vendor/licenses/fontkit-patch.txt'), 'Paperdesk local modification of @pdf-lib/fontkit 1.1.1 (MIT).\n\nTwo reviewed CFF fixes backported from foliojs/fontkit commit ' + backportCommit + ':\n1. CFFSubset.encode Header OffSize: offSize:this.cff.length -> offSize:4.\n2. CFFSubset.subsetFontdict: preserve each FontDict index and its local subroutine bank when glyph order returns to a previously used dictionary.\n\nOne local correction:\n3. CFFFont.fdForGlyph: the first glyph of an FDSelect range now belongs to that range (gid >= ranges[mid + 1].first).\n\nAll upstream copyright and permission notices remain unchanged.\n\nReproduce with: node scripts/patch-fontkit.mjs\nVerify with: node scripts/patch-fontkit.mjs --verify\nExact original/result SHA-256, pinned upstream source and the CFF specification reference are recorded in licenses/fontkit-patch.json.\n');
  }
  console.log('PASS three fontkit CFF fixes ' + record.result.sha256 + (verify ? ' (verified)' : ' (applied)'));
  return record;
}

if (path.resolve(process.argv[1] || '') === fileURLToPath(import.meta.url)) await patchFontkit({ verify: process.argv.includes('--verify') || process.argv.includes('--check') });
