/**
 * Core Document Model for 點心點譯工具 (Dimsum Braille Transcribe) — `.bxb` format.
 *
 * A `.bxb` document is a dual-view (Print Text + Braille) structured document inspired by
 * HKBU BRITE `.brt`, extended with per-character cell mapping (for zero-split Chinese wrapping),
 * manual/locked phrase flags, and embedded custom dictionary entries.
 */

import type { BrailleMode, EnglishBrailleMode } from '../braille/encoding.js';
import type { CustomDictEntry } from '../cantonese/dictionary.js';

export type ParagraphAlign = 'left' | 'center' | 'right';

export interface PageLayout {
  /** Braille cells per line (default: 40). */
  width: number;
  /** Lines per embossed page (default: 26). */
  height: number;
  /** Default first-line indent in cells (default: 2). */
  defaultIndent: number;
  /** Default hanging/runover indent in cells (default: 0). */
  defaultHangingIndent: number;
  /** Show page numbers in header/footer. */
  showPageNumbers: boolean;
  /** Page number placement. */
  pageNumberPosition: 'top-right' | 'bottom-right' | 'none';
  /** Header text (supports `$page` placeholder). */
  headerLeft: string;
  headerCenter: string;
  headerRight: string;
  /** Footer text (supports `$page` placeholder). */
  footerLeft: string;
  footerCenter: string;
  footerRight: string;
}

export interface PhraseToken {
  id: string;
  /** Print text (Traditional Chinese, English, punctuation, etc.). */
  text: string;
  /** Canonical Unicode Braille Patterns (U+2800..U+28FF) or `$page` special marker. */
  braille: string;
  /** Translation mode for this phrase. */
  mode: BrailleMode;
  /** If true, auto-translation will never overwrite this phrase (BRITE F12). */
  locked?: boolean;
  /** If true, user manually edited or picked pronunciation for this phrase (BRITE Shift+F11). */
  manual?: boolean;
  /**
   * Number of braille cells occupied by each print character (Unicode code units / grapheme chars).
   * Used by the formatter so a single Chinese character's 2-3 braille cells are NEVER split across lines.
   */
  cellsPerChar?: number[];
  /** Alternative readings / homophone candidates (for interactive proofreading). */
  alternatives?: string[];
  /** Original Presentation MathML preserved for imported Word/MathType equations (exact re-translation). */
  mathml?: string;
}

export interface Paragraph {
  id: string;
  align: ParagraphAlign;
  /** First-line indent override in braille cells (undefined = use layout.defaultIndent). */
  firstLineIndent?: number;
  /** Runover / hanging indent in braille cells (BRITE F7 / Shift+F7). */
  hangingIndent?: number;
  /** Insert hard page break before this paragraph (BRITE Ctrl+Enter). */
  pageBreakBefore?: boolean;
  phrases: PhraseToken[];
}

export interface DocumentMetadata {
  title: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  /** Default translation mode for new typing. */
  defaultMode: BrailleMode;
  /** English sub-mode used for embedded Latin/numbers inside Cantonese mode. */
  englishSubMode: EnglishBrailleMode;
  /** Source format if imported (e.g. 'brt', 'docx', 'rtf', 'txt', 'brf'). */
  importedFrom?: string;
  /** Document-level toggle: prioritize keyboard ASCII operators (`-`, `/`, `_`, `^`) as UEB math. */
  mathExamMode?: boolean;
}

export interface BxbDocument {
  schemaVersion: 1;
  app: '點心點譯工具';
  metadata: DocumentMetadata;
  layout: PageLayout;
  paragraphs: Paragraph[];
  customDict: CustomDictEntry[];
}

let idCounter = 1;

export function nextId(prefix = 'id'): string {
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

export function createDefaultLayout(): PageLayout {
  return {
    width: 40,
    height: 26,
    defaultIndent: 2,
    defaultHangingIndent: 0,
    showPageNumbers: true,
    pageNumberPosition: 'top-right',
    headerLeft: '',
    headerCenter: '',
    headerRight: '$page',
    footerLeft: '',
    footerCenter: '',
    footerRight: '',
  };
}

export function createEmptyDocument(title = '未命名文件'): BxbDocument {
  const now = new Date().toISOString();
  return {
    schemaVersion: 1,
    app: '點心點譯工具',
    metadata: {
      title,
      author: '',
      createdAt: now,
      updatedAt: now,
      defaultMode: 'C',
      englishSubMode: 'ueb-g2',
    },
    layout: createDefaultLayout(),
    paragraphs: [
      {
        id: nextId('p'),
        align: 'left',
        phrases: [],
      },
    ],
    customDict: [],
  };
}

/** Extract full plain print text from a BxbDocument (paragraphs joined by `\n`). */
export function documentToPrintText(doc: BxbDocument): string {
  return doc.paragraphs
    .map((p) => p.phrases.map((ph) => ph.text).join(''))
    .join('\n');
}

/** Extract full Unicode Braille text from a BxbDocument (paragraphs joined by `\n`). */
export function documentToBrailleText(doc: BxbDocument): string {
  return doc.paragraphs
    .map((p) => p.phrases.map((ph) => (ph.braille === '$page' ? '' : ph.braille)).join(''))
    .join('\n');
}
