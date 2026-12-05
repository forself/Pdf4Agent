# License notices for standard PDF font data and core-js

[繁體中文版](DEPENDENCY-NOTICES.zh-TW.md) · [Full third-party inventory](../THIRD_PARTY_NOTICES.md)

The rights holders’ original texts govern. The offline ZIP includes this document, the Traditional Chinese edition and all the original notices linked below.

## Standard PDF font metrics and encoding tables

`pdf-lib` 1.17.1 includes `@pdf-lib/standard-fonts` 1.0.0. Andrew Dillon’s package (2018) derives from Christopher Brown’s `afm` project (2015–2018). The Windows-1252 mapping also uses glyph names from Devon Govett’s PDFKit (2014). The code from each is MIT-licensed. Preserve the respective copyright and permission notices. [Andrew Dillon’s MIT license](../vendor/licenses/dependencies/pdf-lib__standard-fonts__LICENSE.md) · [Package README with Christopher Brown’s attribution and years](../vendor/licenses/standard-fonts/standard-fonts-README.md) · [Source of Christopher Brown’s MIT license page](../vendor/licenses/standard-fonts/afm-MIT.html.txt) · [PDFKit MIT license](../vendor/licenses/standard-fonts/PDFKit-LICENSE.txt)

**Format changes.** Upstream converted Adobe’s 14 AFM font metrics files to JSON and combined the Symbol, ZapfDingbats and Windows-1252 encoding data into a JSON object. It compressed the JSON with DEFLATE and encoded it in Base64. Pdf4Agent distributes these data in `vendor/pdf-lib.min.js` and identifies the conversion at the beginning of that file. The local inventory records the source revisions and hashes. [Source inventory](standard-fonts.json)

**Adobe.** Adobe permits use, copying and distribution of its notice and the 14 PostScript AFM files for any purpose, free of charge, with or without modification. Retain all copyright notices and include the designated readme when distributing the AFM files. Prominently identify changes in each modified readme or AFM file. Preserve the original permission paragraph verbatim. Adobe assumes no responsibility or obligation to support use of the files. [Adobe’s required original MustRead.html](../vendor/licenses/standard-fonts/MustRead.html)

**Symbol and ZapfDingbats.** Copyright © 1991–2011 Unicode, Inc. Unicode permits use of these tables’ information in products supporting the Unicode Standard. Copies in any form for internal or external distribution must carry the original table notice. The data are supplied as is. Recipients determine their suitability. The original notice also specifies the limited remedy for defective magnetic media. [Original Symbol table and notice](../vendor/licenses/standard-fonts/symbol.txt) · [Original ZapfDingbats table and notice](../vendor/licenses/standard-fonts/zapfdingbats.txt)

**Windows-1252.** The distribution includes the source table from the Unicode public data directory and its data license. Unicode License V3 permits use, copying, modification, merging, publication, distribution and sale free of charge, and allows recipients to do the same. Include the copyright and permission notice with all copies or in associated documentation. The data are provided as is under the warranty and liability provisions in the original. Advertising or promotion using a copyright holder’s name requires their prior written authorization. [Original Windows-1252 table](../vendor/licenses/standard-fonts/win1252.txt) · [Original Unicode License V3](../vendor/licenses/standard-fonts/Unicode-LICENSE.txt)

## core-js in PDF.js

The browser and worker bundles in PDF.js 5.4.624 include `core-js` 3.47.0. The direct-file edition also uses this component. Copyright **2014–2025 Denis Pushkarev and 2025 CoreJS Company**. The MIT license permits commercial use, modification, distribution and sale. Include the copyright and permission notice in all copies or substantial portions of the software. The original contains the complete grant, warranty disclaimer and limitation of liability. [Original core-js 3.47.0 MIT license](../vendor/licenses/core-js-3.47.0-MIT.txt)

## MIT permission and warranty terms

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
