# PP handwriting correction data notices

[繁體中文](README.zh-TW.md) · [Third-party notices](../../THIRD_PARTY_NOTICES.md) · [Pinned sources, licenses and SHA-256](sources.json)

The main toolkit ZIP includes data derived from two dictionaries in `js/handwriting-correction-data.js`. Pdf4Agent uses these local character-pair statistics to rescore PP-OCRv6 candidates. The existing PP model pack works offline with this data.

## jieba word frequencies

Copyright (c) 2013 Sun Junyi. The jieba project provides an MIT license permitting commercial use, modification, distribution and sale. Copies or substantial portions must include the copyright and permission notice. The pinned `extra_dict` directory has no separate dictionary license. The original contains the complete grant, warranty disclaimer and limitation of liability. [Original jieba license](jieba-LICENSE.txt) · [Upstream dict.txt.big](https://github.com/fxsjy/jieba/blob/67fa2e36e72f69d9134b8a1037b83fbb070b9775/extra_dict/dict.txt.big)

**Changes by Pdf4Agent** — We converted Han-only entries with positive frequencies to traditional forms and merged duplicate spellings by retaining the highest frequency. From 343,727 resulting entries we counted adjacent characters within each word, weighted by word frequency. The data retain 275,892 pairs with a total count of at least three.

## OpenCC character mappings

Open Chinese Convert (OpenCC) identifies `STCharacters.txt` as Apache-2.0. The authors are Carbo Kuo and the contributors listed in the included credits. The license permits commercial use and modification. Redistributions must include the license, retain applicable rights and attribution notices, and prominently identify changes in modified files. The license also addresses patents, trademarks, warranty and liability. [Original OpenCC license](OpenCC-LICENSE.txt) · [Authors and contributors](OpenCC-AUTHORS.txt) · [Upstream STCharacters.txt](https://github.com/BYVoid/OpenCC/blob/d2d21fda6606efb7b39bcc0225a8d2e567836651/data/dictionary/STCharacters.txt)

**Changes by Pdf4Agent** — We retained only the first suggested spelling for each source character and omitted identical mappings. The result contains 3,881 mappings. Ambiguous characters and personal names may require review.

## Distribution and reproducibility

The two datasets are combined as JSON, compressed using gzip and encoded as Base64 for the browser. Keep the original licenses, acknowledgements, both notice guides in this directory and the modification notice in the data file when redistributing the toolkit.

Developers can run `node scripts/build-handwriting-correction.mjs --fetch` in the repository root to download and verify both sources. Run `node scripts/build-handwriting-correction.mjs` to rebuild offline with the cache in `output/handwriting-correction-sources/`. The release uses Node.js 24.16.0 and zlib 1.3.1-e00f703. The builder checks the sources, JSON, gzip stream and packaged script against their pinned digests.
