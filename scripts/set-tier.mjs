/** Choose the product tier for this copy, then refresh what depends on it.
 *  Usage: node scripts/set-tier.mjs <1-5>
 *  Writes api/deployment-profile.js, the privacy pins and the offline manifest.
 *  Run `npm run build` afterwards to produce the ZIP for that tier. */
import {readFile, writeFile} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
import {resolveProfile} from '../api/tiers.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const value = process.argv[2];
const profile = resolveProfile({tier: /^\d+$/.test(value || '') ? Number(value) : NaN});
const file = path.join(root, 'api/deployment-profile.js');
const before = await readFile(file, 'utf8');
const pattern = /export const deploymentProfile = Object\.freeze\(\{ tier: \d+ \}\);/;
if (!pattern.test(before)) throw Error('api/deployment-profile.js no longer has the expected form.');
await writeFile(file, before.replace(pattern, `export const deploymentProfile = Object.freeze({ tier: ${profile.tier} });`));
for (const script of ['scripts/build-integrity.mjs', 'scripts/build-offline.mjs']) {
  const result = spawnSync(process.execPath, [script], {cwd: root, stdio: 'inherit'});
  if (result.status !== 0) throw Error('Failed: ' + script);
}
console.log('Tier ' + profile.tier + ': ' + profile.modules.join(', ') + '. The file edition (portable/app.js) bundles the profile too; rebuild it with scripts/build-portable.mjs before packaging.');
