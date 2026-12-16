# Optional UVDoc page correction pack

[繁體中文](README.zh-TW.md) · [Pinned sources and SHA-256](SOURCES.json)

Download `Pdf4Agent-uvdoc.zip` before going offline. Select the intact ZIP in the scan tool. The model predicts how a curved page can be flattened. Check the preview against the original, especially near the binding, tables and outer edges. Close other large files before running on a phone. The main toolkit supplies ONNX Runtime Web and its notices and sources. This optional pack contains no runtime.

## Model and redistribution

- PaddlePaddle publishes [UVDoc_onnx](https://huggingface.co/PaddlePaddle/UVDoc_onnx/tree/3bcf535371727d11e783101f79a504c68848aae3) under [Apache-2.0](PaddleOCR-LICENSE.txt). The ZIP contains the original `inference.onnx` bytes, [model card](Model-Card.md) and [configuration](inference.yml.txt). The configuration has an extra `.txt` extension. No training images are included.
- **Changes by Pdf4Agent**. The browser exposes the displacement grid as an output of a temporary in-memory graph so the page can be resampled at higher resolution. The distributed model file and learned weights remain unchanged.
- [Original UVDoc research code](https://github.com/tanguymagne/UVDoc/tree/4c9b82b537057aff2526e6dd118a847cdd072e82), copyright (c) 2023 Tanguy MAGNE. The [original MIT permission and disclaimer](UVDoc-MIT.txt) are preserved for attribution. The project’s own notices are under the Pdf4Agent MIT license included in the model ZIP.
- Retain the applicable licenses, copyrights, attribution and notices when redistributing. Mark modified files. Apache-2.0 includes patent, trademark and warranty provisions. See the original terms linked above.

Maintainers can verify this pack offline from the installed project dependencies with `node scripts/uvdoc-pack.mjs --verify`. For a reproducible build, run `node scripts/uvdoc-pack.mjs --build` with the pinned file at `output/uvdoc.onnx` or allow the build script to download it from PaddlePaddle.
