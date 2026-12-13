/**
 * Braille Page Layout & Zero-Split Line-Wrapping Formatter.
 *
 * Formats a `BxbDocument` into paginated Braille pages (default 40 cells x 26 lines) with:
 *  - ZERO Chinese character splitting: uses `cellsPerChar` boundaries so a 2-cell or 3-cell
 *    Chinese character (including 1-cell zero-initial + trailing blank) NEVER breaks across lines.
 *  - English word-boundary wrapping (breaks on blank cells whenever possible).
 *  - Paragraph alignment: Left (`Ctrl+L`), Center (`Ctrl+E`), Right (`Ctrl+R`).
 *  - First-line indent (`F8`/`Shift+F8`) and Hanging/Runover indent (`F7`/`Shift+F7`).
 *  - Hard page breaks (`Ctrl+Enter`).
 *  - Page headers/footers with `$page` automatic Braille page number substitution (e.g. ⠼⠁, ⠼⠃).
 *  - Bidirectional position lookup (paragraph/offset <-> page/line/column) for Status Bar,
 *    `Ctrl+G` Go-To navigation, and NVDA/JAWS/VoiceOver live announcements.
 */

import {
  asciiToUnicodeBraille,
  BRAILLE_BLANK,
  unicodeBrailleToAscii,
} from '../braille/encoding.js';
import type { BxbDocument, PageLayout, Paragraph, PhraseToken } from './model.js';

export interface FormattedLine {
  /** Unicode Braille string for this line (length <= layout.width). */
  braille: string;
  /** Corresponding print text slice (approximate, for dual-view preview). */
  printPreview: string;
  /** Source paragraph index (-1 for header/footer/blank filler). */
  paragraphIndex: number;
  /** Line index within its page (1-based). */
  lineNumber: number;
}

export interface FormattedPage {
  /** 1-based page number. */
  pageNumber: number;
  lines: FormattedLine[];
}

export interface CursorPositionInfo {
  page: number;
  line: number;
  column: number;
  totalPages: number;
  paragraphIndex: number;
}

export interface FormatResult {
  pages: FormattedPage[];
  /** For each paragraph index, the starting (page, line, column). */
  paragraphLocations: Array<{ page: number; line: number; column: number }>;
}

const DIGIT_TO_BRAILLE = ['⠚', '⠁', '⠃', '⠉', '⠙', '⠑', '⠋', '⠛', '⠓', '⠊'];
const NUMBER_SIGN = '⠼';

/** Format a positive integer page number into standard 6-dot Braille numerals (e.g. 12 -> ⠼⠁⠃). */
export function formatBraillePageNumber(pageNum: number): string {
  const digits = String(Math.max(1, Math.floor(pageNum)));
  let out = NUMBER_SIGN;
  for (const ch of digits) {
    const d = ch.charCodeAt(0) - 48;
    out += DIGIT_TO_BRAILLE[d] ?? '⠚';
  }
  return out;
}

interface AtomicUnit {
  braille: string;
  print: string;
  /** True if this unit is a breakable whitespace boundary (English word space). */
  isSpace: boolean;
}

/**
 * Decompose a PhraseToken into indivisible atomic Braille units so wrapping NEVER splits
 * a single Chinese character across two lines, and wraps English at word boundaries.
 */
function phraseToAtomicUnits(ph: PhraseToken): AtomicUnit[] {
  if (!ph.braille || ph.braille === '$page') return [];

  // Chinese phrase with explicit per-character cell counts -> each Chinese char is ONE indivisible unit!
  if (ph.mode === 'C' && ph.cellsPerChar && ph.cellsPerChar.length > 0) {
    const printChars = Array.from(ph.text);
    const units: AtomicUnit[] = [];
    let cellPos = 0;

    for (let i = 0; i < ph.cellsPerChar.length; i++) {
      const count = ph.cellsPerChar[i]!;
      const brlSlice = ph.braille.slice(cellPos, cellPos + count);
      cellPos += count;
      const printCh = printChars[i] ?? '';
      if (brlSlice.length > 0) {
        units.push({
          braille: brlSlice,
          print: printCh,
          isSpace: brlSlice === BRAILLE_BLANK || brlSlice === ' ',
        });
      }
    }

    // Any leftover cells (safety fallback)
    if (cellPos < ph.braille.length) {
      units.push({
        braille: ph.braille.slice(cellPos),
        print: '',
        isSpace: false,
      });
    }
    return units;
  }

  // English / Computer Braille or imported phrase without cellsPerChar -> split on blank cells (word boundaries)
  const units: AtomicUnit[] = [];
  let cur = '';
  let printAssigned = false;

  for (let i = 0; i < ph.braille.length; i++) {
    const ch = ph.braille[i]!;
    if (ch === BRAILLE_BLANK || ch === ' ') {
      if (cur.length > 0) {
        units.push({
          braille: cur,
          print: printAssigned ? '' : ph.text,
          isSpace: false,
        });
        printAssigned = true;
        cur = '';
      }
      units.push({ braille: BRAILLE_BLANK, print: ' ', isSpace: true });
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0) {
    units.push({
      braille: cur,
      print: printAssigned ? '' : ph.text,
      isSpace: false,
    });
  }
  return units;
}

function alignLine(braille: string, width: number, align: Paragraph['align']): string {
  const trimmed = braille.replace(new RegExp(`${BRAILLE_BLANK}+$`), '');
  if (align === 'left' || trimmed.length >= width) {
    return trimmed;
  }
  const slack = width - trimmed.length;
  if (align === 'center') {
    const leftPad = Math.floor(slack / 2);
    return BRAILLE_BLANK.repeat(leftPad) + trimmed;
  }
  // right
  return BRAILLE_BLANK.repeat(slack) + trimmed;
}

function clampFiniteInt(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' && Number.isFinite(val) ? Math.floor(val) : fallback;
  return Math.max(min, Math.min(max, num));
}

function wrapParagraph(para: Paragraph, layout: PageLayout): Array<{ braille: string; print: string }> {
  const width = clampFiniteInt(layout.width, 40, 10, 120);
  const firstIndent = clampFiniteInt(para.firstLineIndent ?? layout.defaultIndent, 0, 0, width - 4);
  const hangIndent = clampFiniteInt(para.hangingIndent ?? layout.defaultHangingIndent, 0, 0, width - 4);

  // Collect all indivisible atomic units across phrases
  const units: AtomicUnit[] = [];
  for (const ph of para.phrases) {
    units.push(...phraseToAtomicUnits(ph));
  }

  if (units.length === 0) {
    return [{ braille: '', print: '' }];
  }

  const lines: Array<{ braille: string; print: string }> = [];
  let lineIdx = 0;
  let uIdx = 0;

  while (uIdx < units.length) {
    const indent = para.align === 'left' ? (lineIdx === 0 ? firstIndent : hangIndent) : 0;
    const avail = Math.max(1, width - indent);
    let lineBrl = '';
    let linePrint = '';

    // Skip leading spaces on wrapped continuation lines
    if (lineIdx > 0) {
      while (uIdx < units.length && units[uIdx]!.isSpace) {
        uIdx++;
      }
      if (uIdx >= units.length) break;
    }

    while (uIdx < units.length) {
      const unit = units[uIdx]!;
      if (lineBrl.length + unit.braille.length <= avail) {
        lineBrl += unit.braille;
        linePrint += unit.print;
        uIdx++;
      } else if (lineBrl.length === 0) {
        // Single English word longer than entire line width -> hard-split only in this extreme case
        const part = unit.braille.slice(0, avail);
        const rest = unit.braille.slice(avail);
        lineBrl += part;
        linePrint += unit.print;
        units[uIdx] = { braille: rest, print: '', isSpace: false };
        break;
      } else {
        break;
      }
    }

    // Trim trailing blank space if wrapping onto another line (preserve intentional blank on 1-cell char ONLY if not overflowing)
    const fullBrl =
      para.align === 'left'
        ? BRAILLE_BLANK.repeat(indent) + lineBrl
        : alignLine(lineBrl, width, para.align);

    lines.push({
      braille: fullBrl.slice(0, width),
      print: linePrint.trimEnd(),
    });
    lineIdx++;
  }

  return lines.length > 0 ? lines : [{ braille: '', print: '' }];
}

function renderHeaderOrFooter(
  leftTpl: string,
  centerTpl: string,
  rightTpl: string,
  pageNumber: number,
  width: number,
): string | null {
  const expand = (tpl: string): string => {
    if (!tpl) return '';
    return tpl.replace(/\$page/g, formatBraillePageNumber(pageNumber));
  };

  const l = asciiToUnicodeBraille(expand(leftTpl));
  const c = asciiToUnicodeBraille(expand(centerTpl));
  const r = asciiToUnicodeBraille(expand(rightTpl));
  if (!l && !c && !r) return null;

  const row = new Array<string>(width).fill(BRAILLE_BLANK);
  for (let i = 0; i < l.length && i < width; i++) row[i] = l[i]!;
  if (c) {
    const start = Math.max(0, Math.floor((width - c.length) / 2));
    for (let i = 0; i < c.length && start + i < width; i++) row[start + i] = c[i]!;
  }
  if (r) {
    const start = Math.max(0, width - r.length);
    for (let i = 0; i < r.length && start + i < width; i++) row[start + i] = r[i]!;
  }
  return row.join('').replace(new RegExp(`${BRAILLE_BLANK}+$`), '');
}

/**
 * Format an entire BxbDocument into paginated Braille pages.
 */
export function formatDocument(doc: BxbDocument): FormatResult {
  const { layout, paragraphs } = doc;
  const width = clampFiniteInt(layout.width, 40, 10, 120);
  const height = clampFiniteInt(layout.height, 26, 5, 80);

  const hasHeader =
    Boolean(layout.headerLeft || layout.headerCenter || layout.headerRight) ||
    (layout.showPageNumbers && layout.pageNumberPosition === 'top-right');
  const hasFooter =
    Boolean(layout.footerLeft || layout.footerCenter || layout.footerRight) ||
    (layout.showPageNumbers && layout.pageNumberPosition === 'bottom-right');

  const bodyLinesPerPage = Math.max(1, height - (hasHeader ? 1 : 0) - (hasFooter ? 1 : 0));

  const pages: FormattedPage[] = [];
  const paragraphLocations: Array<{ page: number; line: number; column: number }> = [];

  let currentBody: FormattedLine[] = [];

  const finalizePage = () => {
    const pageNumber = pages.length + 1;
    const pageLines: FormattedLine[] = [];

    if (hasHeader) {
      const hRight =
        layout.headerRight ||
        (layout.showPageNumbers && layout.pageNumberPosition === 'top-right' ? '$page' : '');
      const headerBrl =
        renderHeaderOrFooter(layout.headerLeft, layout.headerCenter, hRight, pageNumber, width) ??
        '';
      pageLines.push({
        braille: headerBrl,
        printPreview: headerBrl ? `頁 ${pageNumber}` : '',
        paragraphIndex: -1,
        lineNumber: 1,
      });
    }

    for (const bl of currentBody) {
      pageLines.push({
        ...bl,
        lineNumber: pageLines.length + 1,
      });
    }

    if (hasFooter) {
      // Pad blank lines so footer sits on the bottom line of the page
      while (pageLines.length < height - 1) {
        pageLines.push({
          braille: '',
          printPreview: '',
          paragraphIndex: -1,
          lineNumber: pageLines.length + 1,
        });
      }
      const fRight =
        layout.footerRight ||
        (layout.showPageNumbers && layout.pageNumberPosition === 'bottom-right' ? '$page' : '');
      const footerBrl =
        renderHeaderOrFooter(layout.footerLeft, layout.footerCenter, fRight, pageNumber, width) ??
        '';
      pageLines.push({
        braille: footerBrl,
        printPreview: footerBrl ? `頁 ${pageNumber}` : '',
        paragraphIndex: -1,
        lineNumber: pageLines.length + 1,
      });
    }

    pages.push({ pageNumber, lines: pageLines });
    currentBody = [];
  };

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const para = paragraphs[pIdx]!;

    if (para.pageBreakBefore && currentBody.length > 0) {
      finalizePage();
    }

    const wrapped = wrapParagraph(para, layout);
    if (currentBody.length >= bodyLinesPerPage) {
      finalizePage();
    }
    const startPage = pages.length + 1;
    const startLineInPage = (hasHeader ? 1 : 0) + currentBody.length + 1;
    const startCol = clampFiniteInt(para.firstLineIndent ?? layout.defaultIndent, 0, 0, width - 4) + 1;
    paragraphLocations.push({
      page: startPage,
      line: startLineInPage,
      column: para.align === 'left' ? startCol : 1,
    });

    for (const wLine of wrapped) {
      if (currentBody.length >= bodyLinesPerPage) {
        finalizePage();
      }
      currentBody.push({
        braille: wLine.braille,
        printPreview: wLine.print,
        paragraphIndex: pIdx,
        lineNumber: (hasHeader ? 1 : 0) + currentBody.length + 1,
      });
    }
  }

  if (currentBody.length > 0 || pages.length === 0) {
    finalizePage();
  }

  return { pages, paragraphLocations };
}

/**
 * Export a formatted BxbDocument as standard North American Braille ASCII (`.brf`),
 * ready for direct RAW transmission to embossers (Index Basic-D, Juliet Pro, Braillo)
 * or external Braille drivers (Index BrailleApp, Duxbury).
 */
export function formatDocumentToBrf(
  doc: BxbDocument,
  options?: {
    uppercase?: boolean;
    lineEnding?: '\r\n' | '\n';
    useFormFeed?: boolean;
  },
): string {
  const uppercase = options?.uppercase ?? true;
  const eol = options?.lineEnding ?? '\r\n';
  const useFormFeed = options?.useFormFeed ?? true;

  const { pages } = formatDocument(doc);
  const pageStrings = pages.map((page) =>
    page.lines.map((line) => unicodeBrailleToAscii(line.braille, uppercase)).join(eol),
  );

  if (useFormFeed) {
    return pageStrings.join(`${eol}\x0c`);
  }
  return pageStrings.join(eol);
}

/** Export formatted pages as paginated Unicode Braille plain text (for Braille displays / reading). */
export function formatDocumentToUnicodeText(doc: BxbDocument): string {
  const { pages } = formatDocument(doc);
  return pages
    .map((p) => p.lines.map((l) => l.braille).join('\n'))
    .join('\n\f\n');
}
