/**
 * Unified Mixed Cantonese + English Bidirectional Braille Translator.
 *
 * Routes:
 *  - Mode 'C' (Cantonese): segments mixed text into Cantonese/Chinese runs (via Dimsum Dictionary)
 *    and embedded English/number/URL runs (via liblouis using the chosen English sub-mode), inserting
 *    standard HK Braille space boundaries between Chinese and English runs (matching dimsum.brt).
 *  - Modes 'us-g1' | 'us-g2' | 'ueb-g1' | 'ueb-g2' | 'comp6' | 'comp8': routes directly to liblouis.
 *  - Respects `locked` phrases (BRITE F12) and `manual` phrases (BRITE Shift+F11).
 *  - Supports full-width <-> half-width alphanumeric conversion (BRITE Alt+0).
 */

import {
  BRAILLE_BLANK,
  type BrailleMode,
  type EnglishBrailleMode,
  normalizeToUnicodeBraille,
} from '../braille/encoding.js';
import type { CantoneseDictionary } from '../cantonese/dictionary.js';
import { isCjkChar, translateCantoneseSegment } from '../cantonese/forward.js';
import { CANTONESE_PUNCTUATION } from '../cantonese/punctuation.js';
import { translateCantoneseReverse } from '../cantonese/reverse.js';
import type { Paragraph, PhraseToken } from '../document/model.js';
import { nextId } from '../document/model.js';

export interface EnglishTranslatorBackend {
  translate(text: string, mode: EnglishBrailleMode): string;
  backTranslate(braille: string, mode: EnglishBrailleMode): string;
}

export interface TranslateOptions {
  mode: BrailleMode;
  englishSubMode: EnglishBrailleMode;
  /** Convert full-width ASCII alphanumerics to half-width before translating (Alt+0 toggle). */
  fullWidthToHalfWidth?: boolean;
}

/** Convert full-width ASCII characters (！..～, 0xFF01..0xFF5E) to half-width or vice versa. */
export function toggleHalfFullWidthAlnum(text: string, toFullWidth: boolean): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (toFullWidth) {
      if ((cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a)) {
        out += String.fromCodePoint(cp + 0xfee0);
        continue;
      }
    } else {
      if ((cp >= 0xff10 && cp <= 0xff19) || (cp >= 0xff21 && cp <= 0xff3a) || (cp >= 0xff41 && cp <= 0xff5a)) {
        out += String.fromCodePoint(cp - 0xfee0);
        continue;
      }
    }
    out += ch;
  }
  return out;
}

function isAsciiOrLatinWordChar(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  return (
    (cp >= 0x21 && cp <= 0x7e) || // Printable ASCII (letters, digits, ASCII punct, URLs, emails)
    (cp >= 0x00c0 && cp <= 0x024f) // Latin accented letters
  );
}

function isChineseOrCjkPunct(ch: string): boolean {
  return isCjkChar(ch) || ch in CANTONESE_PUNCTUATION;
}

interface TextRun {
  kind: 'cantonese' | 'english';
  text: string;
}

/**
 * Split a mixed Cantonese/English paragraph string into contiguous Cantonese vs English/number runs.
 * Spaces between two English tokens stay inside the English run (so UEB/US Grade 2 contractions
 * and word boundaries work naturally); spaces at CJK<->English boundaries are normalized cleanly.
 */
export function splitMixedRuns(input: string): TextRun[] {
  const chars = Array.from(input);
  const n = chars.length;
  const runs: TextRun[] = [];
  let i = 0;

  while (i < n) {
    const ch = chars[i]!;

    if (isAsciiOrLatinWordChar(ch)) {
      let j = i + 1;
      while (j < n) {
        const cur = chars[j]!;
        if (isAsciiOrLatinWordChar(cur)) {
          j++;
        } else if (cur === ' ' || cur === '\t') {
          // Keep spaces inside English run if another ASCII/Latin char follows before any Chinese char
          let k = j + 1;
          while (k < n && (chars[k] === ' ' || chars[k] === '\t')) k++;
          if (k < n && isAsciiOrLatinWordChar(chars[k]!)) {
            j = k;
          } else {
            break;
          }
        } else {
          break;
        }
      }
      runs.push({ kind: 'english', text: chars.slice(i, j).join('') });
      i = j;
      continue;
    }

    // Cantonese / CJK / whitespace run
    let j = i + 1;
    while (j < n && !isAsciiOrLatinWordChar(chars[j]!)) {
      j++;
    }
    runs.push({ kind: 'cantonese', text: chars.slice(i, j).join('') });
    i = j;
  }

  return runs;
}

export class MixedBrailleTranslator {
  constructor(
    public readonly dict: CantoneseDictionary,
    public readonly english: EnglishTranslatorBackend,
  ) {}

  /** Forward translate a single paragraph of print text into aligned PhraseTokens. */
  translateParagraphForward(text: string, opts: TranslateOptions): PhraseToken[] {
    if (!text) return [];
    const prepared = opts.fullWidthToHalfWidth ? toggleHalfFullWidthAlnum(text, false) : text;

    // Pure English / Computer Braille mode
    if (opts.mode !== 'C') {
      const brl = this.english.translate(prepared, opts.mode);
      return [
        {
          id: nextId('ph'),
          text,
          braille: brl,
          mode: opts.mode,
        },
      ];
    }

    // Cantonese mode (supports automatic mixed Chinese + English/numbers)
    const runs = splitMixedRuns(prepared);
    const phrases: PhraseToken[] = [];
    let origOffset = 0;

    for (let rIdx = 0; rIdx < runs.length; rIdx++) {
      const run = runs[rIdx]!;
      const origRunText = text.slice(origOffset, origOffset + run.text.length);
      origOffset += run.text.length;
      const prevPhrase = phrases[phrases.length - 1];
      const prevEndedWithSpace =
        !prevPhrase ||
        prevPhrase.braille.endsWith(BRAILLE_BLANK) ||
        prevPhrase.braille.endsWith(' ');
      const nextRun = runs[rIdx + 1];

      if (run.kind === 'cantonese') {
        // Trim boundary ASCII spaces right next to English runs (preserving exact user spaces in ph.text)
        let segText = origRunText;
        let leadingSpaces = '';
        let trailingSpaces = '';

        if (rIdx > 0 && runs[rIdx - 1]!.kind === 'english') {
          const m = /^ +/.exec(segText);
          if (m) {
            leadingSpaces = m[0];
            segText = segText.slice(leadingSpaces.length);
          }
        }
        if (nextRun && nextRun.kind === 'english') {
          const m = / +$/.exec(segText);
          if (m) {
            trailingSpaces = m[0];
            segText = segText.slice(0, segText.length - trailingSpaces.length);
          }
        }

        // Pure trailing spaces after an English run (e.g. user typing "Hello " before next word)
        if (segText.length === 0 && leadingSpaces.length > 0 && !nextRun) {
          phrases.push({
            id: nextId('ph'),
            text: leadingSpaces,
            braille: BRAILLE_BLANK.repeat(leadingSpaces.length),
            mode: opts.englishSubMode,
            cellsPerChar: Array(leadingSpaces.length).fill(1),
          });
          continue;
        }

        // If previous run was English and didn't end with space, and this Cantonese segment starts with CJK,
        // add separator blank cell while preserving exact leadingSpaces in print text.
        if (
          rIdx > 0 &&
          runs[rIdx - 1]!.kind === 'english' &&
          !prevEndedWithSpace &&
          segText.length > 0 &&
          isCjkChar(Array.from(segText)[0]!)
        ) {
          phrases.push({
            id: nextId('ph'),
            text: leadingSpaces,
            braille: BRAILLE_BLANK,
            mode: opts.englishSubMode,
            cellsPerChar: leadingSpaces.length > 0 ? [1, ...Array(leadingSpaces.length - 1).fill(0)] : undefined,
          });
        } else if (leadingSpaces.length > 0 && rIdx > 0 && runs[rIdx - 1]!.kind === 'english') {
          const firstCh = Array.from(segText)[0];
          const emitBlank = !prevEndedWithSpace && (!firstCh || isChineseOrCjkPunct(firstCh));
          phrases.push({
            id: nextId('ph'),
            text: leadingSpaces,
            braille: emitBlank ? BRAILLE_BLANK : '',
            mode: opts.englishSubMode,
            cellsPerChar: emitBlank
              ? [1, ...Array(leadingSpaces.length - 1).fill(0)]
              : Array(leadingSpaces.length).fill(0),
          });
        }

        if (segText.length > 0) {
          const nextChar = nextRun ? Array.from(nextRun.text)[0] : undefined;
          const nowPrevSpace =
            phrases.length === 0 ||
            phrases[phrases.length - 1]!.braille.endsWith(BRAILLE_BLANK) ||
            phrases[phrases.length - 1]!.braille.endsWith(' ');
          const cantoTokens = translateCantoneseSegment(segText, this.dict, {
            prevEndedWithSpace: nowPrevSpace,
            nextCharAfterSegment: nextChar,
          });
          phrases.push(...cantoTokens);
        }

        // If transitioning from CJK to English, insert space separator while preserving exact trailingSpaces
        if (nextRun && nextRun.kind === 'english') {
          if (phrases.length === 0 && trailingSpaces.length > 0) {
            phrases.push({
              id: nextId('ph'),
              text: trailingSpaces,
              braille: BRAILLE_BLANK.repeat(trailingSpaces.length),
              mode: opts.englishSubMode,
              cellsPerChar: Array(trailingSpaces.length).fill(1),
            });
          } else {
            const lastNow = phrases[phrases.length - 1];
            const endsBlank =
              !lastNow ||
              lastNow.braille.endsWith(BRAILLE_BLANK) ||
              lastNow.braille.endsWith(' ');
            if (!endsBlank) {
              phrases.push({
                id: nextId('ph'),
                text: trailingSpaces,
                braille: BRAILLE_BLANK,
                mode: opts.englishSubMode,
                cellsPerChar:
                  trailingSpaces.length > 0 ? [1, ...Array(trailingSpaces.length - 1).fill(0)] : undefined,
              });
            } else if (trailingSpaces.length > 0) {
              phrases.push({
                id: nextId('ph'),
                text: trailingSpaces,
                braille: '',
                mode: opts.englishSubMode,
                cellsPerChar: Array(trailingSpaces.length).fill(0),
              });
            }
          }
        }
      } else {
        // English / Number / URL run (translate half-width `run.text`, preserve verbatim `origRunText`)
        const brl = this.english.translate(run.text, opts.englishSubMode);
        phrases.push({
          id: nextId('ph'),
          text: origRunText,
          braille: brl,
          mode: opts.englishSubMode,
        });
      }
    }

    return phrases;
  }

  /**
   * Reverse translate a single paragraph of Braille (Unicode Braille or NABCC ASCII)
   * into aligned PhraseTokens + print text.
   */
  translateParagraphReverse(brailleInput: string, opts: TranslateOptions): PhraseToken[] {
    if (!brailleInput) return [];
    const normalized = normalizeToUnicodeBraille(brailleInput);

    if (opts.mode !== 'C') {
      const text = this.english.backTranslate(normalized, opts.mode);
      return [
        {
          id: nextId('ph'),
          text,
          braille: normalized,
          mode: opts.mode,
        },
      ];
    }

    // Cantonese reverse translation (detect embedded pure number-sign `#` segments and route to liblouis)
    const result = translateCantoneseReverse(normalized, this.dict);
    return result.phrases;
  }

  /**
   * Re-translate a Paragraph's unlocked phrases (respects `locked` and `manual` flags — BRITE F11/F12).
   */
  retranslateParagraphRespectingLocks(para: Paragraph, opts: TranslateOptions): Paragraph {
    const newPhrases: PhraseToken[] = [];
    let unlockedBuffer = '';

    const flushUnlocked = () => {
      if (!unlockedBuffer) return;
      newPhrases.push(...this.translateParagraphForward(unlockedBuffer, opts));
      unlockedBuffer = '';
    };

    for (const ph of para.phrases) {
      if (ph.locked || ph.manual || ph.braille === '$page') {
        flushUnlocked();
        newPhrases.push(ph);
      } else {
        unlockedBuffer += ph.text;
      }
    }
    flushUnlocked();

    return {
      ...para,
      phrases: newPhrases,
    };
  }
}
