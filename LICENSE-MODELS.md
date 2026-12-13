# Glyph OCR Model License

Version 1.0, 2026. Applies to the **Glyph Core (6M)** OCR model weights and accompanying assets in every format they are published in (`glyph-core.int8.onnx`, `charset.json`, and the release assets).

The source code in this repository is licensed separately under the MIT License (see `LICENSE`). The bundled text-line detector (`det.onnx`, PP-OCRv3) is licensed under the Apache License 2.0.

## You may

- Use the model and the text it extracts for personal, educational, research, and commercial purposes, including in websites, mobile apps, desktop tools, and products.
- Ship the unmodified model files with your application, or serve them from your own server or CDN.
- Use and publish the recognized text. You own the output you generate.

## You must

- **Give credit.** Show "Powered by Glyph OCR" with a link to https://github.com/prashantchataut/ocr somewhere reasonable in your product, such as an about page, credits screen, or app footer.
- Include this license file when you redistribute the model files.

## You may not

- Redistribute modified, converted-and-relabelled, fine-tuned, or distilled versions of the weights, or present them as your own model. (Format conversion for your own runtime is fine as long as you do not republish it.)
- Use the model or its output to train, distil, or evaluate-for-training another OCR or vision-language model.
- Use the model for unlawful surveillance or unlawful purposes.
- Claim that Glyph OCR or its authors endorse your product.

## No warranty

The model is provided "as is", without warranty of any kind. Optical character recognition is not perfect, especially on severely degraded scans, unusual handwriting, names, or dense mixed layouts. Do not rely on it in medical, legal, financial, or other high-stakes settings without human review. The authors are not liable for any claim arising from its use.

## Contact

Open an issue at https://github.com/prashantchataut/ocr/issues for questions or for permission to do something this license does not allow.
