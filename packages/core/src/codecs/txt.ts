/**
 * Multi-encoding Plain Text & Unicode Braille `.txt` Importer / Exporter.
 *
 * Automatically detects UTF-8 BOM, UTF-16 LE/BE BOM, valid UTF-8, and falls back
 * gracefully to Big5-HKSCS (very common in legacy Hong Kong text documents).
 */

import { isUnicodeBrailleString } from '../braille/encoding.js';
import { formatDocumentToUnicodeText } from '../document/formatter.js';
import { documentToBrailleText, documentToPrintText, type BxbDocument } from '../document/model.js';

export interface DecodedTextResult {
  text: string;
  encoding: 'utf-8' | 'utf-16le' | 'utf-16be' | 'big5';
  isBraille: boolean;
}

/** Decode arbitrary text bytes with automatic UTF-8 / UTF-16 / Big5-HKSCS detection. */
export function decodeTextBytes(bytes: Uint8Array): DecodedTextResult {
  // UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    const text = new TextDecoder('utf-8').decode(bytes.subarray(3));
    return { text, encoding: 'utf-8', isBraille: isUnicodeBrailleString(text) };
  }
  // UTF-16 LE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    const text = new TextDecoder('utf-16le').decode(bytes.subarray(2));
    return { text, encoding: 'utf-16le', isBraille: isUnicodeBrailleString(text) };
  }
  // UTF-16 BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const text = new TextDecoder('utf-16be').decode(bytes.subarray(2));
    return { text, encoding: 'utf-16be', isBraille: isUnicodeBrailleString(text) };
  }

  // Strict UTF-8 check first
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { text, encoding: 'utf-8', isBraille: isUnicodeBrailleString(text) };
  } catch {
    // Fallback to Big5 (Big5-HKSCS in WHATWG Encoding Standard)
    try {
      const text = new TextDecoder('big5').decode(bytes);
      return { text, encoding: 'big5', isBraille: isUnicodeBrailleString(text) };
    } catch {
      const text = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
      return { text, encoding: 'utf-8', isBraille: isUnicodeBrailleString(text) };
    }
  }
}

export function exportPlainText(doc: BxbDocument): Uint8Array {
  return new TextEncoder().encode(documentToPrintText(doc));
}

export function exportUnicodeBrailleText(doc: BxbDocument, formatted = false): Uint8Array {
  const str = formatted ? formatDocumentToUnicodeText(doc) : documentToBrailleText(doc);
  return new TextEncoder().encode(str);
}
