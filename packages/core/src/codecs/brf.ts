/**
 * `.brf` / `.brl` Standard ASCII Braille Codec (Import & Export).
 */

import { asciiToUnicodeBraille, type BrailleMode } from '../braille/encoding.js';
import { formatDocumentToBrf } from '../document/formatter.js';
import {
  createDefaultLayout,
  nextId,
  type BxbDocument,
  type Paragraph,
} from '../document/model.js';

export interface BrfExportOptions {
  uppercase?: boolean;
  lineEnding?: '\r\n' | '\n';
  useFormFeed?: boolean;
}

/** Export a BxbDocument as standard formatted `.brf` ASCII Braille bytes. */
export function exportBrf(doc: BxbDocument, options?: BrfExportOptions): Uint8Array {
  const brfText = formatDocumentToBrf(doc, options);
  return new TextEncoder().encode(brfText);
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

  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    app: '點心點譯工具',
    metadata: {
      title: filename.replace(/\.(brf|brl)$/i, ''),
      author: '',
      createdAt: now,
      updatedAt: now,
      defaultMode: mode,
      englishSubMode: 'ueb-g2',
      importedFrom: 'brf',
    },
    layout: createDefaultLayout(),
    paragraphs,
    customDict: [],
  };
}
