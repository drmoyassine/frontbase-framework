# Frontbase LiteParse

**Extract text from documents in your app.** One JavaScript API handles PDFs, DOCX, XLSX, CSV, and images. Add local OCR or transcription adapters when your inputs need them.

> **Standalone Developer Preview.**

```sh
npm install @drmoyassine/frontbase-liteparse
```

## Read your first document

```js
import { parseDocument } from '@drmoyassine/frontbase-liteparse';

const bytes = new TextEncoder().encode('name,city\nAda,London');
const result = await parseDocument(bytes, { filename: 'contacts.csv' });
console.log(result.text);
```

`parseDocument` returns text, optional per-page results, and warnings. Browser code can pass a `File` directly. Node code can pass bytes such as the result of `readFile()`.

## Add the adapters you need

| Task | Install or configure |
| --- | --- |
| Read digital PDFs | `pdfjs-dist` |
| Rasterize scanned PDFs in Node | `sharp` and `@napi-rs/canvas` |
| Run OCR or speech models in Node | `onnxruntime-node` plus the chosen model assets |
| Run OCR or speech models in the browser | `onnxruntime-web` plus the chosen model assets |
| Use a vision fallback | Supply your own vision gateway |

[Adapter and runtime reference](https://github.com/drmoyassine/frontbase-framework/tree/main/packages/liteparse)

LiteParse retains its MIT license. The bundled SheetJS distribution is Apache-2.0.
