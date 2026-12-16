# Offline document corner detection

[DOCSAID DocAligner](https://docsaid.org/en/models/docaligner) predicts the four corners of a flat document. Check and adjust the handles before exporting. A nearby notebook, shadows, cropped edges or similar colours can cause a wrong selection.

## Licenses and redistribution

- The Community LCNet100 heatmap weights are supplied unchanged under [Apache-2.0](DocAligner-LICENSE.txt) by DOCSAID. Pdf4Agent packages the model with gzip and Base64 for local browser access. Our detector uses a separate implementation of heatmap decoding. No training data, third-party example images or hosted API are included. Read the [publisher's terms](https://docsaid.org/en/licensing).
- Microsoft ONNX Runtime Web 1.22.0 uses the [MIT license](../handwriting-pack/ONNXRuntime-LICENSE.txt). Its [third-party notices](../handwriting-pack/ONNXRuntime-ThirdPartyNotices.txt), Emscripten, musl, libc++, libc++abi, compiler-rt, libunwind and nlohmann JSON notices are shared in [handwriting-pack](../handwriting-pack/). They are part of the main archive even when the handwriting model is absent.
- Portions of this WASM engine are covered by the Mozilla Public License 2.0 (MPL-2.0). Unzip [Eigen-source.zip](sources/Eigen-source.zip) here for the corresponding Eigen source with COPYING.MPL2 and individual notices. See also [Barrier.h](sources/onnxruntime/include/onnxruntime/core/platform/Barrier.h), [EigenNonBlockingThreadPool.h](sources/onnxruntime/include/onnxruntime/core/platform/EigenNonBlockingThreadPool.h), [date.h](sources/date/date.h) and [json.hpp](sources/nlohmann/json.hpp). The original ORT build pins are in the shared notices folder. Pass on the corresponding sources, license texts, copyright, applicable notices and any required modification statements with the redistributed files.
- Pdf4Agent's own code uses the [MIT license](../../LICENSE). See [SOURCES.json](SOURCES.json) for upstream URLs, versions and SHA-256 values.

## Rebuilding

From the project root, use `node scripts/vendor-scan.mjs --verify` to check all packaged assets and notices offline. For a rebuild, first restore the official handwriting pack to `dist/Pdf4Agent-handwriting.zip` as specified in [the pack guide](../handwriting-pack/README.en.md). With npm dependencies installed, run `node scripts/vendor-scan.mjs --build` to download the pinned DOCSAID files and rebuild the local asset script. These steps are for maintainers.
