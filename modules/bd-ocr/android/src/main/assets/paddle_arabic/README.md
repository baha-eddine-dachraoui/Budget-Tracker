# Bundled PaddleOCR Arabic ONNX Assets (Android Offline OCR)

Place the two quantized PaddleOCR v3 ONNX weights in this directory before building the Android release APK/AAB:

1. `ch_PP-OCRv3_det_infer.onnx` — text detector (exported from PaddleOCR v3 `ch_PP-OCRv3_det_infer` via `paddle2onnx`)
2. `arabic_PP-OCRv3_rec_infer.onnx` — Arabic + Latin + Western digits recognizer (exported from `arabic_PP-OCRv3_rec_infer` via `paddle2onnx`)
3. `arabic_dict.txt` — character dictionary (already committed in this directory)

When both `.onnx` files are present, `BdOcrModule.getHealthStatus()` reports `arabicSupported: true` along with the SHA-256 checksum of `arabic_PP-OCRv3_rec_infer.onnx`. If absent in development builds, Android OCR degrades safely to bundled ML Kit Latin.
