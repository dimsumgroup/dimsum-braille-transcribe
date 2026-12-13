/**
 * Pure TypeScript Rich Text Format (`.rtf`) Importer.
 *
 * Designed specifically for Hong Kong / Traditional Chinese documents:
 *  - Decodes Unicode escapes `\uN` (including negative signed 16-bit values & `\ucN` skip count)
 *  - Decodes hex byte runs `\'hh` using the document's codepage (`\ansicpg950` -> Big5-HKSCS,
 *    `\ansicpg936` -> GBK, `\ansicpg1252` -> Windows-1252)
 *  - Skips non-content destination groups (`fonttbl`, `colortbl`, `stylesheet`, `info`, `pict`, etc.)
 *  - Preserves paragraph breaks (`\par`), alignment (`\ql`, `\qc`, `\qr`), and page breaks (`\page`).
 */

import type { ParagraphAlign } from '../document/model.js';
import type { ImportedParagraph } from './docx.js';

const SKIP_DESTINATIONS = new Set([
  'fonttbl',
  'colortbl',
  'stylesheet',
  'info',
  'pict',
  'object',
  'header',
  'footer',
  'headerl',
  'headerr',
  'headerf',
  'footerl',
  'footerr',
  'footerf',
  'footnote',
  'listtable',
  'listoverridetable',
  'revtbl',
  'rsidtbl',
  'generator',
  'mmathPr',
  'datastore',
  'themedata',
  'colorschememapping',
  'latentstyles',
  'xmlnstbl',
]);

function codepageToEncoding(cpg: number): string {
  switch (cpg) {
    case 950:
      return 'big5';
    case 936:
      return 'gbk';
    case 932:
      return 'shift_jis';
    case 949:
      return 'euc-kr';
    case 65001:
      return 'utf-8';
    default:
      return 'windows-1252';
  }
}

interface GroupState {
  uc: number;
  skip: boolean;
}

/** Extract paragraphs (with alignment and page breaks) from an `.rtf` file's raw bytes. */
export function extractParagraphsFromRtf(bytes: Uint8Array): ImportedParagraph[] {
  // RTF control syntax is ASCII-based; read raw latin1 bytes 1-to-1
  let src = '';
  for (let i = 0; i < bytes.length; i++) {
    src += String.fromCharCode(bytes[i]!);
  }

  if (!src.trimStart().startsWith('{\\rtf')) {
    throw new Error('無效的 RTF 檔案：缺少 {\\rtf 標頭');
  }

  let codepage = 950; // Default to Big5-HKSCS if Traditional Chinese RTF omits \ansicpg
  const cpgMatch = /\\ansicpg(\d+)/.exec(src);
  if (cpgMatch) {
    codepage = parseInt(cpgMatch[1]!, 10);
  }
  const hexDecoder = new TextDecoder(codepageToEncoding(codepage), { fatal: false });

  const stack: GroupState[] = [{ uc: 1, skip: false }];
  const paragraphs: ImportedParagraph[] = [];

  let currentText = '';
  let currentAlign: ParagraphAlign = 'left';
  let pendingPageBreak = false;
  let hexBytes: number[] = [];

  const flushHex = () => {
    if (hexBytes.length === 0) return;
    currentText += hexDecoder.decode(new Uint8Array(hexBytes));
    hexBytes = [];
  };

  const pushParagraph = () => {
    flushHex();
    paragraphs.push({
      text: currentText,
      align: currentAlign,
      pageBreakBefore: pendingPageBreak || undefined,
    });
    currentText = '';
    pendingPageBreak = false;
  };

  const n = src.length;
  let i = 0;
  let ignorable = false;

  while (i < n) {
    const state = stack[stack.length - 1]!;
    const ch = src[i]!;

    if (ch === '{') {
      flushHex();
      stack.push({ uc: state.uc, skip: state.skip });
      ignorable = false;
      i++;
      continue;
    }

    if (ch === '}') {
      flushHex();
      if (stack.length > 1) stack.pop();
      ignorable = false;
      i++;
      continue;
    }

    if (ch === '\r' || ch === '\n') {
      i++;
      continue;
    }

    if (ch === '\\') {
      i++;
      if (i >= n) break;
      const next = src[i]!;

      // Escaped literal characters or special control symbols
      if (next === '\\' || next === '{' || next === '}') {
        flushHex();
        if (!state.skip) currentText += next;
        i++;
        continue;
      }
      if (next === '*') {
        // Ignorable destination marker `\*`
        ignorable = true;
        i++;
        continue;
      }
      if (next === '~') {
        flushHex();
        if (!state.skip) currentText += ' ';
        i++;
        continue;
      }
      if (next === '_' || next === '-') {
        flushHex();
        if (!state.skip && next === '_') currentText += '-';
        i++;
        continue;
      }
      if (next === '\r' || next === '\n') {
        if (!state.skip) pushParagraph();
        i++;
        continue;
      }
      if (next === "'") {
        // Hex-encoded byte `\'hh`
        const hex = src.slice(i + 1, i + 3);
        const byteVal = parseInt(hex, 16);
        if (!state.skip && !Number.isNaN(byteVal)) {
          hexBytes.push(byteVal);
        }
        i += 3;
        continue;
      }

      // Control word: `[a-zA-Z]+(-?\d+)? ?`
      const wordStart = i;
      while (i < n && /[a-zA-Z]/.test(src[i]!)) i++;
      const word = src.slice(wordStart, i);

      let paramStr = '';
      if (
        i < n &&
        ((src[i] === '-' && i + 1 < n && /[0-9]/.test(src[i + 1]!)) || /[0-9]/.test(src[i]!))
      ) {
        const pStart = i;
        if (src[i] === '-') i++;
        while (i < n && /[0-9]/.test(src[i]!)) i++;
        paramStr = src.slice(pStart, i);
      }
      // Optional single trailing delimiter space is consumed by the control word
      if (i < n && src[i] === ' ') i++;

      if (!word) {
        i++;
        continue;
      }

      if (word === 'bin' && paramStr) {
        const binLen = parseInt(paramStr, 10);
        if (Number.isFinite(binLen) && binLen > 0) {
          i = Math.min(n, i + binLen);
        }
        continue;
      }

      if (ignorable || SKIP_DESTINATIONS.has(word)) {
        state.skip = true;
        ignorable = false;
        continue;
      }

      if (state.skip) continue;

      if (word === 'uc' && paramStr) {
        const parsedUc = parseInt(paramStr, 10);
        if (Number.isFinite(parsedUc)) {
          state.uc = Math.max(0, parsedUc);
        }
        continue;
      }

      if (word === 'u' && paramStr) {
        flushHex();
        let code = parseInt(paramStr, 10);
        if (code < 0) code += 65536;
        currentText += String.fromCharCode(code);

        // Skip `state.uc` replacement characters immediately following `\uN` (ignoring bare CR/LF wraps)
        let skipped = 0;
        while (skipped < state.uc && i < n) {
          if (src[i] === '\r' || src[i] === '\n') {
            i++;
            continue;
          }
          if (src[i] === '\\' && src[i + 1] === "'") {
            i += 4;
          } else if (src[i] === '\\' && (src[i + 1] === '\\' || src[i + 1] === '{' || src[i + 1] === '}')) {
            i += 2;
          } else if (src[i] === '{' || src[i] === '}') {
            break;
          } else {
            i++;
          }
          skipped++;
        }
        continue;
      }

      if (word === 'par' || word === 'line') {
        pushParagraph();
      } else if (word === 'page') {
        if (currentText.length > 0 || hexBytes.length > 0) {
          pushParagraph();
        }
        pendingPageBreak = true;
      } else if (word === 'tab') {
        flushHex();
        currentText += ' ';
      } else if (word === 'pard') {
        currentAlign = 'left';
      } else if (word === 'ql') {
        currentAlign = 'left';
      } else if (word === 'qc') {
        currentAlign = 'center';
      } else if (word === 'qr') {
        currentAlign = 'right';
      } else if (word === 'emdash') {
        flushHex();
        currentText += '——';
      } else if (word === 'endash') {
        flushHex();
        currentText += '–';
      } else if (word === 'lquote') {
        flushHex();
        currentText += '‘';
      } else if (word === 'rquote') {
        flushHex();
        currentText += '’';
      } else if (word === 'ldblquote') {
        flushHex();
        currentText += '“';
      } else if (word === 'rdblquote') {
        flushHex();
        currentText += '”';
      } else if (word === 'bullet') {
        flushHex();
        currentText += '•';
      }
      continue;
    }

    // Plain character
    if (!state.skip) {
      flushHex();
      currentText += ch;
    }
    i++;
  }

  flushHex();
  if (currentText.length > 0 || paragraphs.length === 0) {
    paragraphs.push({
      text: currentText,
      align: currentAlign,
      pageBreakBefore: pendingPageBreak || undefined,
    });
  }

  return paragraphs;
}
