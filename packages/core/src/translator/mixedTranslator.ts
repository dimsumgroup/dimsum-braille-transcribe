/**
 * Unified Mixed Cantonese + English + UEB Mathematics Bidirectional Braille Translator.
 *
 * Routes:
 *  - Mode 'C' (Cantonese): segments mixed text into Cantonese/Chinese runs (via Dimsum Dictionary),
 *    embedded English/number/URL runs (via liblouis), and UEB Mathematics runs (via MathCAT WASM),
 *    inserting standard HK Braille space boundaries cleanly between runs.
 *  - Modes 'ueb-g1' | 'ueb-g2' | 'us-g1' | 'us-g2': delegates English to liblouis and math runs to
 *    MathCAT UEB Math when math engine is initialized.
 *  - Modes 'comp6' | 'comp8': routes directly to liblouis.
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
import type { ImportedSegment } from '../codecs/docx.js';
import type { Paragraph, PhraseToken } from '../document/model.js';
import { nextId } from '../document/model.js';
import { latexToMathml, needsTemml } from '../math/latex.js';
import { linearMathToMathml } from '../math/linearMathToMathml.js';
import { splitTextIntoMathRuns, type ClassifiedRun } from '../math/mathDetector.js';
import type { MathTranslatorBackend } from '../math/mathcatEngine.js';
import { normalizeSymbolPuaMath } from '../math/symbolFontMap.js';

export interface EnglishTranslatorBackend {
  translate(text: string, mode: EnglishBrailleMode): string;
  backTranslate(braille: string, mode: EnglishBrailleMode): string;
}

export interface TranslateOptions {
  mode: BrailleMode;
  englishSubMode: EnglishBrailleMode;
  /** Convert full-width ASCII alphanumerics to half-width before translating (Alt+0 toggle). */
  fullWidthToHalfWidth?: boolean;
  /** Document-level switch prioritizing keyboard `-`/`/`/`_`/`^` formulas as UEB Math. */
  mathExamMode?: boolean;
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

function isNonCantoneseRun(run: ClassifiedRun | undefined): boolean {
  return Boolean(run && (run.kind === 'english' || run.kind === 'math'));
}

function unescapeDollar(text: string): string {
  return text.replace(/\\\$/g, '$');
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
    public readonly math?: MathTranslatorBackend,
  ) {}

  private resolveMathGrade(opts: TranslateOptions): 1 | 2 {
    if (opts.mode === 'ueb-g1' || opts.mode === 'us-g1') return 1;
    if (opts.mode === 'C' && (opts.englishSubMode === 'ueb-g1' || opts.englishSubMode === 'us-g1')) {
      return 1;
    }
    return 2;
  }

  private translateMathExpression(
    linearText: string,
    mathmlOverride: string | undefined,
    opts: TranslateOptions,
    latexSource?: string,
    latexDisplay?: boolean,
  ): { braille: string; mathml?: string } {
    if (this.math?.isReady) {
      try {
        const mml = mathmlOverride || this.mathSourceToMathml(linearText, latexSource, latexDisplay);
        const braille = this.math.translateMathML(mml, { uebGrade: this.resolveMathGrade(opts) });
        if (braille) {
          return {
            braille,
            mathml: mathmlOverride,
          };
        }
      } catch {
        // Fall through cleanly while user is typing partial markup like `\frac{1}{`
      }
    }
    const fallbackMode: EnglishBrailleMode = opts.mode === 'C' ? opts.englishSubMode : opts.mode;
    return {
      braille: this.english.translate(linearText, fallbackMode),
    };
  }

  /** Delimited LaTeX / advanced LaTeX commands -> Temml; everything else -> built-in linear parser. */
  private mathSourceToMathml(text: string, latexSource?: string, latexDisplay?: boolean): string {
    if (latexSource !== undefined) {
      return latexToMathml(latexSource, Boolean(latexDisplay));
    }
    if (needsTemml(text)) {
      try {
        return latexToMathml(text, false);
      } catch {
        // fall back to the linear parser below
      }
    }
    return linearMathToMathml(text);
  }

  /** Forward translate a single paragraph of print text into aligned PhraseTokens. */
  translateParagraphForward(text: string, opts: TranslateOptions): PhraseToken[] {
    if (!text) return [];
    const canUseMath = Boolean(this.math?.isReady && opts.mode !== 'comp6' && opts.mode !== 'comp8');
    let prepared = opts.fullWidthToHalfWidth ? toggleHalfFullWidthAlnum(text, false) : text;
    if (canUseMath) {
      prepared = normalizeSymbolPuaMath(prepared);
    }

    // Pure English / Computer Braille mode (also routes math runs when MathCAT is ready)
    if (opts.mode !== 'C') {
      if (!canUseMath) {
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

      const runs = splitTextIntoMathRuns(prepared, {
        mode: opts.mode,
        mathExamMode: Boolean(opts.mathExamMode),
      });
      if (runs.every((r) => r.kind !== 'math')) {
        const brl = this.english.translate(unescapeDollar(prepared), opts.mode);
        return [
          {
            id: nextId('ph'),
            text,
            braille: brl,
            mode: opts.mode,
          },
        ];
      }

      const phrases: PhraseToken[] = [];
      let origOffset = 0;
      for (let i = 0; i < runs.length; i++) {
        const run = runs[i]!;
        const origRunText = text.slice(origOffset, origOffset + run.text.length);
        origOffset += run.text.length;

        if (run.kind === 'math') {
          const prevPhrase = phrases[phrases.length - 1];
          const prevEndedWithSpace =
            !prevPhrase ||
            prevPhrase.braille.endsWith(BRAILLE_BLANK) ||
            prevPhrase.braille.endsWith(' ');
          if (prevPhrase && !prevEndedWithSpace) {
            phrases.push({
              id: nextId('ph'),
              text: '',
              braille: BRAILLE_BLANK,
              mode: opts.mode,
            });
          }
          const { braille, mathml } = this.translateMathExpression(run.text, undefined, opts, run.latex, run.latexDisplay);
          phrases.push({
            id: nextId('ph'),
            text: origRunText,
            braille,
            mode: opts.mode,
            mathml,
          });
        } else {
          const prevPhrase = phrases[phrases.length - 1];
          const prevWasMath =
            i > 0 && runs[i - 1]!.kind === 'math';
          if (prevWasMath && prevPhrase && !prevPhrase.braille.endsWith(BRAILLE_BLANK)) {
            const firstCh = origRunText[0] ?? '';
            if (firstCh && firstCh !== ' ' && !/^[,.;:!?)\]]/.test(firstCh)) {
              phrases.push({
                id: nextId('ph'),
                text: '',
                braille: BRAILLE_BLANK,
                mode: opts.mode,
              });
            }
          }
          const brl = this.english.translate(unescapeDollar(run.text), opts.mode);
          phrases.push({
            id: nextId('ph'),
            text: origRunText,
            braille: brl,
            mode: opts.mode,
          });
        }
      }
      return phrases;
    }

    // Cantonese mode (supports automatic mixed Chinese + English/numbers + UEB Math)
    const runs: ClassifiedRun[] = canUseMath
      ? splitTextIntoMathRuns(prepared, {
          mode: 'C',
          mathExamMode: Boolean(opts.mathExamMode),
        })
      : splitMixedRuns(prepared);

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
        let segText = origRunText;
        let leadingSpaces = '';
        let trailingSpaces = '';

        if (rIdx > 0 && isNonCantoneseRun(runs[rIdx - 1])) {
          const m = /^ +/.exec(segText);
          if (m) {
            leadingSpaces = m[0];
            segText = segText.slice(leadingSpaces.length);
          }
        }
        if (isNonCantoneseRun(nextRun)) {
          const m = / +$/.exec(segText);
          if (m) {
            trailingSpaces = m[0];
            segText = segText.slice(0, segText.length - trailingSpaces.length);
          }
        }

        // Pure trailing spaces after an English/math run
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

        if (
          rIdx > 0 &&
          isNonCantoneseRun(runs[rIdx - 1]) &&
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
        } else if (leadingSpaces.length > 0 && rIdx > 0 && isNonCantoneseRun(runs[rIdx - 1])) {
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

        if (isNonCantoneseRun(nextRun)) {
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
      } else if (run.kind === 'math') {
        if (rIdx > 0 && isNonCantoneseRun(runs[rIdx - 1]) && !prevEndedWithSpace) {
          phrases.push({
            id: nextId('ph'),
            text: '',
            braille: BRAILLE_BLANK,
            mode: opts.englishSubMode,
          });
        }
        const { braille, mathml } = this.translateMathExpression(run.text, undefined, opts, run.latex, run.latexDisplay);
        phrases.push({
          id: nextId('ph'),
          text: origRunText,
          braille,
          mode: opts.englishSubMode,
          mathml,
        });
      } else {
        if (rIdx > 0 && runs[rIdx - 1]!.kind === 'math' && !prevEndedWithSpace) {
          phrases.push({
            id: nextId('ph'),
            text: '',
            braille: BRAILLE_BLANK,
            mode: opts.englishSubMode,
          });
        }
        const brl = this.english.translate(
          canUseMath ? unescapeDollar(run.text) : run.text,
          opts.englishSubMode,
        );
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
   * Forward translate rich `.docx` segments (where imported OMML / MathType objects carry exact MathML).
   */
  translateRichParagraphForward(segments: ImportedSegment[], opts: TranslateOptions): PhraseToken[] {
    if (!segments || segments.length === 0) return [];
    const canUseMath = Boolean(this.math?.isReady && opts.mode !== 'comp6' && opts.mode !== 'comp8');
    const tokens: PhraseToken[] = [];

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!;
      const prevPhrase = tokens[tokens.length - 1];
      const prevEndedWithSpace =
        !prevPhrase ||
        prevPhrase.braille.endsWith(BRAILLE_BLANK) ||
        prevPhrase.braille.endsWith(' ');

      if (seg.kind === 'math') {
        if (canUseMath && prevPhrase && !prevEndedWithSpace) {
          tokens.push({
            id: nextId('ph'),
            text: '',
            braille: BRAILLE_BLANK,
            mode: opts.mode === 'C' ? opts.englishSubMode : opts.mode,
          });
        }
        const targetMode: EnglishBrailleMode = opts.mode === 'C' ? opts.englishSubMode : opts.mode;
        const braille = canUseMath
          ? this.translateMathExpression(seg.text, seg.mathml, opts).braille
          : this.english.translate(seg.text, targetMode);
        tokens.push({
          id: nextId('ph'),
          text: seg.text,
          braille,
          mode: targetMode,
          mathml: seg.mathml,
        });
        continue;
      }

      // Text segment possibly bordering imported math segments
      let segText = seg.text;
      let leadingSpaces = '';
      let trailingSpaces = '';
      const prevWasMath = i > 0 && segments[i - 1]!.kind === 'math';
      const nextIsMath = i + 1 < segments.length && segments[i + 1]!.kind === 'math';

      if (prevWasMath) {
        const m = /^ +/.exec(segText);
        if (m) {
          leadingSpaces = m[0];
          segText = segText.slice(leadingSpaces.length);
        }
      }
      if (nextIsMath) {
        const m = / +$/.exec(segText);
        if (m) {
          trailingSpaces = m[0];
          segText = segText.slice(0, segText.length - trailingSpaces.length);
        }
      }

      if (prevWasMath && prevPhrase) {
        const firstCh = Array.from(segText)[0];
        const emitBlank =
          !prevEndedWithSpace &&
          (leadingSpaces.length > 0 ||
            !firstCh ||
            (opts.mode === 'C'
              ? isCjkChar(firstCh) || (Boolean(CANTONESE_PUNCTUATION[firstCh]?.spaceBefore))
              : !/^[,.;:!?)\]]/.test(firstCh)));

        if (leadingSpaces.length > 0 || emitBlank) {
          tokens.push({
            id: nextId('ph'),
            text: leadingSpaces,
            braille: emitBlank ? BRAILLE_BLANK : '',
            mode: opts.mode === 'C' ? opts.englishSubMode : opts.mode,
            cellsPerChar: leadingSpaces.length > 0
              ? (emitBlank ? [1, ...Array(leadingSpaces.length - 1).fill(0)] : Array(leadingSpaces.length).fill(0))
              : undefined,
          });
        }
      }

      if (segText.length > 0) {
        const subTokens = this.translateParagraphForward(segText, opts);
        // If prevWasMath emitted a leading blank or text starts with punct after math, check opening quote spaceBefore:
        tokens.push(...subTokens);
      }

      if (nextIsMath) {
        const lastNow = tokens[tokens.length - 1];
        const endsBlank =
          !lastNow ||
          lastNow.braille.endsWith(BRAILLE_BLANK) ||
          lastNow.braille.endsWith(' ');
        if (trailingSpaces.length > 0 || !endsBlank) {
          const emitBlank = !endsBlank;
          tokens.push({
            id: nextId('ph'),
            text: trailingSpaces,
            braille: emitBlank ? BRAILLE_BLANK : '',
            mode: opts.mode === 'C' ? opts.englishSubMode : opts.mode,
            cellsPerChar: trailingSpaces.length > 0
              ? (emitBlank ? [1, ...Array(trailingSpaces.length - 1).fill(0)] : Array(trailingSpaces.length).fill(0))
              : undefined,
          });
        }
      }
    }

    return tokens;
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
   * Re-translate a Paragraph's unlocked phrases (respects `locked`, `manual`, and imported `mathml` — BRITE F11/F12).
   */
  retranslateParagraphRespectingLocks(para: Paragraph, opts: TranslateOptions): Paragraph {
    const newPhrases: PhraseToken[] = [];
    let unlockedBuffer = '';

    const flushUnlocked = () => {
      if (!unlockedBuffer) return;
      const prevPhrase = newPhrases[newPhrases.length - 1];
      if (
        prevPhrase?.mathml &&
        !prevPhrase.braille.endsWith(BRAILLE_BLANK) &&
        !prevPhrase.braille.endsWith(' ')
      ) {
        const firstCh = Array.from(unlockedBuffer)[0] ?? '';
        if (opts.mode === 'C' ? isCjkChar(firstCh) : firstCh !== ' ' && !/^[,.;:!?)\]]/.test(firstCh)) {
          newPhrases.push({
            id: nextId('ph'),
            text: '',
            braille: BRAILLE_BLANK,
            mode: opts.mode === 'C' ? opts.englishSubMode : opts.mode,
          });
        }
      }
      newPhrases.push(...this.translateParagraphForward(unlockedBuffer, opts));
      unlockedBuffer = '';
    };

    for (const ph of para.phrases) {
      if (ph.locked || ph.manual || ph.braille === '$page') {
        flushUnlocked();
        newPhrases.push(ph);
      } else if (ph.mathml && this.math?.isReady && opts.mode !== 'comp6' && opts.mode !== 'comp8') {
        flushUnlocked();
        const prevPhrase = newPhrases[newPhrases.length - 1];
        const prevEndedWithSpace =
          !prevPhrase ||
          prevPhrase.braille.endsWith(BRAILLE_BLANK) ||
          prevPhrase.braille.endsWith(' ');
        if (prevPhrase && !prevEndedWithSpace) {
          newPhrases.push({
            id: nextId('ph'),
            text: '',
            braille: BRAILLE_BLANK,
            mode: opts.mode === 'C' ? opts.englishSubMode : opts.mode,
          });
        }
        const { braille } = this.translateMathExpression(ph.text, ph.mathml, opts);
        newPhrases.push({
          ...ph,
          braille,
          mode: opts.mode === 'C' ? opts.englishSubMode : opts.mode,
        });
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
