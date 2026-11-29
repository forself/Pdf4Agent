# Bricks4Agent committed snapshot with reviewed patches

Base commit: `e028057a24644c93034c8befe062e23b6c6bfd81`. Base root tree: `7fc5ed33b056b00dff3e8bddf96f17b630e3344f`.

Exported from committed Git objects; unrelated upstream uncommitted changes are excluded. Explicit reviewed local patches are applied after the committed export and recorded, with base/result SHA-256 and patch-definition SHA-256, in SNAPSHOT.json localPatches and b4a.lock.json. This is a root-index consumer adapter, not an invocation of official create-project/publish. No junctions, symlinks, or upstream machine paths are required at runtime.

- HTML stylesheet: `lib/ui_components/theme.css` (imports adjacent palette.css).
- JavaScript from js/: `../lib/ui_components/index.js`.
- Generator: `../lib/page-generator/index.js`.
- Custom component runtime: `../lib/custom_components/index.js`.

Verify offline: `node scripts/vendor-bricks.mjs --verify`. Rebuild from committed source plus the same reviewed patches with `--source <repo> --ref <commit>`.

The library source, documentation, manifests and vendored upstream notices are preserved under the original directories. No third-party UI dependency has been added.

## Explicit distribution exclusions

112 unused assets are not distributed. Policy: `scripts/bricks/distribution-exclusions.json`; SHA-256: `05ed08a58c07fda7db37a72c4cb9a5c854ffc0970efe8e1a95ce863492c28400`. Reason: Omit unused legacy/schematic binary assets with unverified redistribution provenance. PDF tool runtime components and all Leaflet distribution images remain present. Do not delete source repository files.

Every omitted source path and SHA-256 is recorded in SNAPSHOT.json distributionExclusions. These omissions do not modify or delete upstream source assets. The effective included-file manifest is intentionally a reviewed subset of the committed base.
