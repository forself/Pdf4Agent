import { readFile, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(fileURLToPath(new URL('../',import.meta.url)));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const inventory=JSON.parse(await readFile(path.join(root,'licenses/bricks-third-party.json'),'utf8'));
let notices=0;
for(const component of inventory.software){
  if(!component.spdx||!component.noticefiles.length)throw Error('Missing license identity/notices: '+component.component);
  for(const file of component.noticefiles){const bytes=await readFile(path.join(root,file));if(!bytes.length)throw Error('Empty notice: '+file);if(component.noticeSha256&&hash(bytes)!==component.noticeSha256)throw Error('Notice digest changed: '+file);notices++;}
  for(const asset of component.assets||[]){const bytes=await readFile(path.join(root,asset.path));if(hash(bytes)!==asset.sha256)throw Error('Audited third-party asset changed: '+asset.path);}
}
const policy=JSON.parse(await readFile(path.join(root,'scripts/bricks/distribution-exclusions.json'),'utf8'));
for(const entry of policy.entries){
  try{await access(path.join(root,'lib',entry.path));}catch(error){if(error.code==='ENOENT')continue;throw error;}
  throw Error('Unverified legacy asset still present in published PDF snapshot: '+entry.path);
}
await access(path.join(root,inventory.html2canvasBuildEvidence.preservedBundleNotices));
console.log(`PASS Bricks third-party notices: ${inventory.software.length} entries, ${notices} full license files; ${policy.entries.length} unverified unused assets excluded.`);
