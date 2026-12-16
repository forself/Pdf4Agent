# Offline translation licenses and source code

[繁體中文](README.zh-TW.md)

**Pdf4Agent-translation.zip** includes four Firefox Translations models for Traditional Chinese to English, English to Traditional Chinese, Japanese to English and English to Japanese. The original weights, vocabularies and lexical shortlists, the Bergamot v0.6.0 JavaScript loader and the WebAssembly engine are redistributed unchanged.

Mozilla distributes the models and its inference code under the [Mozilla Public License 2.0](MPL-2.0.txt) (MPL-2.0). [Mozilla's model statement](MODEL-STATEMENT.txt) reproduces the [original README](https://github.com/mozilla/translations/blob/69c16b73f5e907466799d79e14b8df2241479c41/README.md). The [upstream records](UPSTREAM.json) identify the exact files in the [model registry](https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json). Each of the 15 decompressed files matched its Firefox Remote Settings download in both size and SHA-256. [SOURCES.json](SOURCES.json) lists the packaged assets and their hashes.

## Obtaining the source

[INFERENCE-SOURCE.zip](INFERENCE-SOURCE.zip) contains the original Mozilla inference code, build scripts, license and Firefox's loader metadata. The two directories reflect different upstream revisions.

- `wasm/` corresponds to the [source revision recorded by Firefox Remote Settings](https://github.com/mozilla/translations/tree/1de4a085d3a7afb625c51a60aabb5ad298e4059f/inference).
- `loader/` corresponds to the [source revision in Firefox's vendoring metadata](https://github.com/mozilla/translations/tree/eea6e5a80aa4ddd86d9cc35ce9a65b79aa3ab96d/inference). The [generated loader](https://github.com/mozilla-firefox/firefox/blob/48d55cf7ec80093903e2ef7f58b61a84a22ef716/toolkit/components/translations/bergamot-translator/bergamot-translator.js) is also in the translation pack.

To obtain the full tree including Marian, tests and external submodules, clone [mozilla/translations](https://github.com/mozilla/translations), check out the desired commit listed in `UPSTREAM.json` under `sourceTrees`, then run `git submodule update --init --recursive -- inference`. The upstream build script is `inference/scripts/build-wasm.py`. The model files in the translation pack are the unmodified upstream model artifacts. Their individual original downloads are linked in `UPSTREAM.json`.

## Use and redistribution

Commercial use is permitted subject to the applicable licenses. When distributing MPL-covered files, preserve notices and make the corresponding source, including your modifications to covered files, available under MPL-2.0. Tell recipients how to obtain it promptly at no more than the cost of distribution. Preserve their rights to that source. See sections 3.1–3.4 of the [original license](https://www.mozilla.org/en-US/MPL/2.0/).

Keep [third-party notices](THIRD-PARTY.txt) for Marian, intgemm, ONNX.js, SentencePiece, Emscripten and their components. The [Japanese font](../translation-font/README.en.md) carries its own SIL OFL 1.1 terms. Pdf4Agent's MIT license applies to its own code. The original licenses govern each component.
