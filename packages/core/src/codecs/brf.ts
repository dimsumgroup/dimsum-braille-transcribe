/**
 * `.brf` / `.brl` Standard ASCII Braille Codec (Import & Export).
 */

import {
  asciiToUnicodeBraille,
  unicodeBrailleToAscii,
  type BrailleMode,
} from '../braille/encoding.js';
import { formatDocument, formatDocumentToBrf } from '../document/formatter.js';
import {
  createDefaultLayout,
  nextId,
  type BxbDocument,
  type Paragraph,
} from '../document/model.js';

export type BrailleExportFormat = 'brf' | 'brl';
export type BrailleExportEncoding = 'ascii-upper' | 'ascii-lower' | 'unicode';

export interface BrfExportOptions {
  uppercase?: boolean;
  lineEnding?: '\r\n' | '\n';
  useFormFeed?: boolean;
}

export interface BrailleExportOptions {
  format: BrailleExportFormat;
  encoding: BrailleExportEncoding;
  lineEnding?: '\r\n' | '\n';
  useFormFeed?: boolean;
}

/** Export a BxbDocument as standard formatted `.brf` ASCII Braille bytes. */
export function exportBrf(doc: BxbDocument, options?: BrfExportOptions): Uint8Array {
  const brfText = formatDocumentToBrf(doc, options);
  return new TextEncoder().encode(brfText);
}

/**
 * Unified Braille exporter supporting:
 *  - `format: 'brf'`: formatted according to `doc.layout` (width, height, alignment, indents, headers/footers, `\x0c` page breaks)
 *  - `format: 'brl'`: unformatted original paragraphs (no forced line wrapping, headers/footers, or page breaks)
 *  - `encoding`: `'ascii-upper'` (standard BRF), `'ascii-lower'` (lowercase NABCC ASCII), or `'unicode'` (UTF-8 U+2800..U+28FF)
 */
export function exportBrailleDocument(
  doc: BxbDocument,
  options: BrailleExportOptions,
): Uint8Array {
  let out = '';

  if (options.format === 'brf') {
    if (options.encoding === 'unicode') {
      const eol = options.lineEnding ?? '\n';
      const useFormFeed = options.useFormFeed ?? true;
      const { pages } = formatDocument(doc);
      const pageStrings = pages.map((page) => page.lines.map((line) => line.braille).join(eol));
      out = useFormFeed ? pageStrings.join(`${eol}\x0c${eol}`) : pageStrings.join(eol);
    } else {
      out = formatDocumentToBrf(doc, {
        uppercase: options.encoding === 'ascii-upper',
        lineEnding: options.lineEnding ?? '\r\n',
        useFormFeed: options.useFormFeed ?? true,
      });
    }
  } else {
    const unicodeLines = doc.paragraphs.map((p) =>
      p.phrases.map((ph) => (ph.braille === '$page' ? '' : ph.braille)).join(''),
    );
    if (options.encoding === 'unicode') {
      const eol = options.lineEnding ?? '\n';
      out = unicodeLines.join(eol);
    } else {
      const uppercase = options.encoding === 'ascii-upper';
      const eol = options.lineEnding ?? '\r\n';
      out = unicodeLines.map((line) => unicodeBrailleToAscii(line, uppercase)).join(eol);
    }
  }

  return new TextEncoder().encode(out);
}

/**
 * Import a `.brf` or `.brl` ASCII Braille file into a BxbDocument.
 * Preserves page breaks (`\x0c`) as `pageBreakBefore` on paragraphs, and converts
 * every line into canonical Unicode Braille Patterns ready for reading or back-translation.
 */
export function importBrf(
  bytes: Uint8Array,
  filename = '匯入的點字檔',
  mode: BrailleMode = 'C',
  englishSubMode: 'ueb-g1' | 'ueb-g2' | 'us-g1' | 'us-g2' | 'comp6' | 'comp8' = 'ueb-g2',
): BxbDocument {
  const raw = new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/^\uFEFF/, '');
  const pages = raw.split('\x0c');
  const paragraphs: Paragraph[] = [];

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const pageText = pages[pageIdx]!.replace(/^\r?\n/, '').replace(/\r?\n$/, '');
    const lines = pageText.split(/\r?\n/);

    for (let lineIdx = 0; lineIdx < lines.length; lineIdx++) {
      const line = lines[lineIdx]!;
      const unicodeBrl = asciiToUnicodeBraille(line);
      paragraphs.push({
        id: nextId('p'),
        align: 'left',
        firstLineIndent: 0,
        pageBreakBefore: pageIdx > 0 && lineIdx === 0 ? true : undefined,
        phrases: unicodeBrl
          ? [
              {
                id: nextId('ph'),
                text: '',
                braille: unicodeBrl,
                mode,
              },
            ]
          : [],
      });
    }
  }

  if (paragraphs.length === 0) {
    paragraphs.push({ id: nextId('p'), align: 'left', phrases: [] });
  }

  const cleanName = filename.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? filename;
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    app: '點心點譯工具',
    metadata: {
      title: cleanName.replace(/\.(brf|brl)$/i, '') || '匯入的點字檔',
      author: '',
      createdAt: now,
      updatedAt: now,
      defaultMode: mode,
      englishSubMode,
      importedFrom: 'brf',
    },
    layout: createDefaultLayout(),
    paragraphs,
    customDict: [],
  };
}
