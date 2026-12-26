# Bricks4Agent committed snapshot

Base commit: `4bedb0b9cd8443a9666b8565d7e87f34af1d1be8`. Base root tree: `57065915d2c87498eedf3adf4eb265c8f042bf9a`.

Exported from committed Git objects; unrelated upstream uncommitted changes are excluded. No local code patches are applied. The commit and content digest are locked in b4a.lock.json. This is a root-index consumer adapter, not an invocation of official create-project/publish. No junctions, symlinks, or upstream machine paths are required at runtime.

- HTML stylesheet: `lib/ui_components/theme.css` (imports adjacent palette.css), followed by lib/ui_components/common/BasicButton/BasicButton.theme.css and lib/ui_components/common/FeatureCard/FeatureCard.theme.css.
- JavaScript from js/: `../lib/ui_components/index.js`.
- Generator: `../lib/page-generator/index.js`.
- Custom component runtime: `../lib/custom_components/index.js`.

Verify offline: `node scripts/vendor-bricks.mjs --verify`. Rebuild from committed source with `--source <repo> --ref <commit>`.

The library source, documentation, manifests and vendored upstream notices are preserved under the original directories. No third-party UI dependency has been added.

## Explicit distribution exclusions

112 unused assets are not distributed. Policy: `scripts/bricks/distribution-exclusions.json`; SHA-256: `4cdb935639a091b89d26683138d7fba9f61685ebd5def8d24ed58e465f5b9f95`. Reason: Exclude unused map and icon resources from the portable edition. Keep the upstream repository intact, including its credited open-data maps.

Every omitted source path and SHA-256 is recorded in SNAPSHOT.json distributionExclusions. These omissions do not modify or delete upstream source assets. The effective included-file manifest is intentionally a reviewed subset of the committed base.
