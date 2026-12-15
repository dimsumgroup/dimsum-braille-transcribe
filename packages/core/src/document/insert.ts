/**
 * Paragraph-safe Document Insertion Helper ("插入檔案") for `.bxb` projects.
 *
 * Inserts external paragraphs into an existing `BxbDocument` without splitting
 * existing phrases/contractions or clobbering project metadata/layout:
 *  - Empty target paragraph at cursor -> replaces that empty line cleanly (no stray blank line).
 *  - Cursor at column 0 of a non-empty paragraph -> inserts before that paragraph.
 *  - Cursor inside/at end of a non-empty paragraph -> inserts after that paragraph.
 *  - Explicit `'start'` / `'end'` options insert at document start or end (replacing a lone empty paragraph).
 *  - Optionally marks the first inserted paragraph with `pageBreakBefore: true` when inserting after existing content.
 */

import type { CustomDictEntry } from '../cantonese/dictionary.js';
import { nextId, type BxbDocument, type Paragraph, type PhraseToken } from './model.js';

export type InsertFilePosition = 'cursor' | 'start' | 'end';

export interface CursorInsertContext {
  /** 0-based active paragraph index in the target document. */
  paraIdx: number;
  /** True when the cursor is at column 0 (start of line) in that paragraph. */
  atLineStart: boolean;
}

export interface CursorInsertPlan {
  /** 0-based paragraph index where the inserted block will start. */
  insertIndex: number;
  /** If non-null, replace this single empty paragraph instead of leaving an extra blank line. */
  replaceEmptyAt: number | null;
  /** Human-readable Chinese description for UI & screen readers. */
  label: string;
}

export interface InsertDocumentOptions {
  position: InsertFilePosition;
  cursor: CursorInsertContext;
  /** Insert a hard page break before the first inserted paragraph (ignored when inserting at doc index 0). */
  pageBreakBefore?: boolean;
  /** Optional custom dictionary entries from an inserted `.bxb` project (merged without overwriting target words). */
  customDict?: CustomDictEntry[];
  /** When true, ensures `metadata.mathExamMode` is enabled (never disables an already-enabled project). */
  enableMathExamMode?: boolean;
}

export interface InsertDocumentResult {
  doc: BxbDocument;
  /** 0-based paragraph index where the inserted block begins in `doc.paragraphs`. */
  insertedStartIdx: number;
  /** Number of paragraphs inserted. */
  insertedCount: number;
  /** Human-readable Chinese location description for ARIA announcement. */
  locationLabel: string;
}

/** True when a paragraph has no print text and no braille cells. */
export function isParagraphEmpty(para: Paragraph | undefined): boolean {
  if (!para || para.phrases.length === 0) return true;
  return para.phrases.every((ph) => ph.text.length === 0 && ph.braille.length === 0);
}

/** True when the entire document consists solely of a single empty paragraph. */
export function isDocumentSingleEmptyParagraph(doc: BxbDocument): boolean {
  return doc.paragraphs.length === 1 && isParagraphEmpty(doc.paragraphs[0]);
}

/** Compute the exact paragraph insertion slot & screen-reader label for `'cursor'` mode. */
export function computeCursorInsertPlan(
  doc: BxbDocument,
  cursor: CursorInsertContext,
): CursorInsertPlan {
  const count = doc.paragraphs.length;
  if (count === 0) {
    return { insertIndex: 0, replaceEmptyAt: null, label: '第 1 段' };
  }
  const idx = Math.max(0, Math.min(Math.floor(cursor.paraIdx), count - 1));
  const targetPara = doc.paragraphs[idx];

  if (isParagraphEmpty(targetPara)) {
    return {
      insertIndex: idx,
      replaceEmptyAt: idx,
      label: `第 ${idx + 1} 段空白行`,
    };
  }
  if (cursor.atLineStart) {
    return {
      insertIndex: idx,
      replaceEmptyAt: null,
      label: `第 ${idx + 1} 段之前`,
    };
  }
  return {
    insertIndex: idx + 1,
    replaceEmptyAt: null,
    label: `第 ${idx + 1} 段之後`,
  };
}

function clonePhraseWithFreshId(ph: PhraseToken): PhraseToken {
  return {
    ...ph,
    id: nextId('ph'),
    cellsPerChar: ph.cellsPerChar ? [...ph.cellsPerChar] : undefined,
    alternatives: ph.alternatives ? [...ph.alternatives] : undefined,
  };
}

function cloneParagraphWithFreshIds(para: Paragraph): Paragraph {
  return {
    ...para,
    id: nextId('p'),
    phrases: para.phrases.map(clonePhraseWithFreshId),
  };
}

function mergeCustomDictEntries(
  existing: CustomDictEntry[],
  incoming: CustomDictEntry[] | undefined,
): CustomDictEntry[] {
  if (!incoming || incoming.length === 0) return existing;
  const existingWords = new Set(existing.map((e) => e.word));
  const merged = [...existing];
  for (const entry of incoming) {
    if (!entry.word || existingWords.has(entry.word)) continue;
    existingWords.add(entry.word);
    merged.push({ ...entry });
  }
  return merged;
}

/**
 * Insert `incomingParagraphs` into `targetDoc` while preserving existing phrases,
 * project title, page layout, and translation modes.
 */
export function insertDocumentParagraphs(
  targetDoc: BxbDocument,
  incomingParagraphs: Paragraph[],
  options: InsertDocumentOptions,
): InsertDocumentResult {
  const clonedIncoming: Paragraph[] =
    incomingParagraphs.length > 0
      ? incomingParagraphs.map(cloneParagraphWithFreshIds)
      : [{ id: nextId('p'), align: 'left', phrases: [] }];

  const singleEmpty = isDocumentSingleEmptyParagraph(targetDoc);

  let insertIndex = 0;
  let replaceEmptyAt: number | null = null;
  let locationLabel = '文件最開頭';

  if (singleEmpty) {
    insertIndex = 0;
    replaceEmptyAt = 0;
    locationLabel =
      options.position === 'start'
        ? '文件最開頭'
        : options.position === 'end'
          ? '文件最尾端'
          : '第 1 段空白行';
  } else if (options.position === 'start') {
    insertIndex = 0;
    replaceEmptyAt = null;
    locationLabel = '文件最開頭（第 1 段之前）';
  } else if (options.position === 'end') {
    insertIndex = targetDoc.paragraphs.length;
    replaceEmptyAt = null;
    locationLabel = '文件最尾端';
  } else {
    const plan = computeCursorInsertPlan(targetDoc, options.cursor);
    insertIndex = plan.insertIndex;
    replaceEmptyAt = plan.replaceEmptyAt;
    locationLabel = plan.label;
  }

  if (options.pageBreakBefore && insertIndex > 0 && clonedIncoming.length > 0) {
    clonedIncoming[0] = {
      ...clonedIncoming[0]!,
      pageBreakBefore: true,
    };
  }

  const nextParagraphs = [...targetDoc.paragraphs];
  if (replaceEmptyAt !== null) {
    nextParagraphs.splice(replaceEmptyAt, 1, ...clonedIncoming);
  } else {
    nextParagraphs.splice(insertIndex, 0, ...clonedIncoming);
  }

  const nextMathExamMode =
    targetDoc.metadata.mathExamMode || options.enableMathExamMode ? true : undefined;

  const nextDoc: BxbDocument = {
    ...targetDoc,
    metadata: {
      ...targetDoc.metadata,
      updatedAt: new Date().toISOString(),
      mathExamMode: nextMathExamMode,
    },
    paragraphs: nextParagraphs,
    customDict: mergeCustomDictEntries(targetDoc.customDict, options.customDict),
  };

  return {
    doc: nextDoc,
    insertedStartIdx: insertIndex,
    insertedCount: clonedIncoming.length,
    locationLabel,
  };
}
