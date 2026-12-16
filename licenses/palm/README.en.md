# Palm detection in video scans

Pdf4Agent includes the MediaPipe Handpose palm detector distributed by [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/eb9f4f2d4b79b58e5513b5d25d5f0243a8357bf4/models/palm_detection_mediapipe). The model filename is **palm_detection_mediapipe_2023feb.onnx** (FP32). The upstream project converted the model from TFLite to ONNX and distributes it under [Apache-2.0](LICENSE.txt). The [original upstream README](Model-Card.txt) is preserved as plain text. The demo, example media, evaluation data and quantized variants are outside this distribution.

Pdf4Agent encodes the original bytes in Base64 inside `vendor/scan/palm.js`. Decoding yields the unmodified weights. The [source manifest](SOURCES.json) records the upstream revision, URLs, sizes and SHA-256 values for the model, wrapper and original notices. Inference reuses the [ONNX Runtime Web component bundled for document scans](../scan/README.en.md).

For redistribution, retain the license, applicable upstream notices and attribution. Mark any modified files prominently. See the full license for conditions and the warranty disclaimer. Pdf4Agent’s MIT license covers its own code and does not relicense these third-party assets.
