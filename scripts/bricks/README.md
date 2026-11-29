# Bricks4Agent consumer snapshot adapter

`snapshot-integrity.mjs` is copied unchanged from the committed upstream file `tools/create-project/template/scripts/snapshot-integrity.mjs`. Its commit and SHA-256 are recorded in `lib/SNAPSHOT.json`.

The application keeps its requested root `index.html` entry and existing PDF engine. `scripts/vendor-bricks.mjs` exports the official three-library geometry (`lib/ui_components`, `lib/page-generator`, `lib/custom_components`) from committed Git objects, applies the upstream publication exclusions and uses the upstream inventory builder. It does not claim that official `create-project.mjs` or `publish.mjs` ran for this adapted application.

No source repository, drive path, junction or Node runtime is needed by the published browser application. An offline inventory check is available with `node scripts/vendor-bricks.mjs --verify`. Rebuilding explicitly requires `--source <repository>` (or `B4A_ROOT`), and `--ref <commit>` can select a committed version. Uncommitted upstream changes are never included or modified.
