/**
 * Forward Cantonese Braille Translator (Traditional Chinese -> Hong Kong Cantonese Braille).
 *
 * Uses weighted DAG dynamic programming over the 235,172-entry Dimsum lexicon + user/document
 * custom dictionaries to accurately resolve polyphonic words (銀行/行動/行街, 音樂/快樂, 長大/長短)
 * and Cantonese tone sandhi (阿姨, 玻璃, 船鋪街), while ALWAYS appending a trailing blank cell (`⠀`)
 * after every 1-cell zero-initial character (e.g. 安, 屋, 伊, 於) per Hong Kong tactile reading rules.
 */

import { asciiToUnicodeBraille, BRAILLE_BLANK } from '../braille/encoding.js';
import type { PhraseToken } from '../document/model.js';
import { nextId } from '../document/model.js';
import type { CantoneseDictionary, LexiconEntry } from './dictionary.js';
import {
  CANTONESE_PUNCTUATION,
  MULTI_CHAR_PUNCTUATION,
  renderCantonesePunctuation,
} from './punctuation.js';
import { needsTrailingBlankCell } from './syllables.js';

export function isCjkChar(ch: string): boolean {
  if (!ch) return false;
  const cp = ch.codePointAt(0)!;
  return (
    (cp >= 0x3400 && cp <= 0x4dbf) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0x20000 && cp <= 0x323af)
  );
}

/**
 * Convert a single lexicon entry's space-separated NABCC syllables into Unicode Braille
 * plus exact `cellsPerChar` boundaries.
 *
 * Every 1-cell zero-initial syllable (e.g., `n` for 安, `q` for 屋, `i` for 伊, `?` for 於)
 * ALWAYS gets a trailing blank cell (`⠀`) so touch readers never merge it with the next glyph.
 */
export function renderSyllablesToBraille(syllables: string[]): {
  braille: string;
  cellsPerChar: number[];
} {
  let braille = '';
  const cellsPerChar: number[] = [];

  for (const syl of syllables) {
    let cellStr = asciiToUnicodeBraille(syl);
    if (needsTrailingBlankCell(syl)) {
      cellStr += BRAILLE_BLANK;
    }
    braille += cellStr;
    cellsPerChar.push(cellStr.length);
  }

  return { braille, cellsPerChar };
}

/**
 * Score a candidate lexicon entry for DAG segmentation.
 * Higher score wins:
 *  - Document custom entries > User custom entries > Multi-char base words > Single-char base entries
 *  - Within the same length, higher frequency (lower rank) wins cleanly.
 */
function scoreEntry(entry: LexiconEntry, charLen: number): number {
  if (entry.source === 'document') {
    return 1_000_000 + charLen * 1000 - entry.rank * 0.0001;
  }
  if (entry.source === 'user') {
    return 500_000 + charLen * 1000 - entry.rank * 0.0001;
  }
  // Reward multi-character words superlinearly so valid compound words (銀行, 行動, 廣東話, 元朗安寧路)
  // beat character-by-character fallback, while breaking ties by dictionary frequency rank.
  const lengthBonus = charLen === 1 ? 0 : charLen * charLen * 120;
  const freqBonus = Math.max(0, 300_000 - entry.rank) * 0.0002;
  return lengthBonus + freqBonus;
}

/**
 * Segment a contiguous CJK run (handling Unicode surrogate pairs safely via Array.from)
 * into optimal PhraseTokens using DAG dynamic programming.
 */
export function translateCjkRun(
  cjkText: string,
  dict: CantoneseDictionary,
): PhraseToken[] {
  const chars = Array.from(cjkText);
  const n = chars.length;
  if (n === 0) return [];

  const maxLen = Math.min(dict.maxWordLength, n);
  const bestScore = new Float64Array(n + 1).fill(-Infinity);
  const bestNext = new Int32Array(n + 1).fill(-1);
  const bestEntry: Array<LexiconEntry | undefined> = new Array(n + 1);
  bestScore[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    let foundAny = false;
    const upper = Math.min(n, i + maxLen);

    for (let j = upper; j > i; j--) {
      const sub = chars.slice(i, j).join('');
      const entry = dict.lookupBestForward(sub);
      if (!entry) continue;

      const charLen = j - i;
      const candidateScore = scoreEntry(entry, charLen) + bestScore[j]!;
      if (candidateScore > bestScore[i]!) {
        bestScore[i] = candidateScore;
        bestNext[i] = j;
        bestEntry[i] = entry;
        foundAny = true;
      }
    }

    if (!foundAny) {
      // Unknown CJK character not in dictionary — pass through untouched with heavy penalty
      bestScore[i] = -10_000 + bestScore[i + 1]!;
      bestNext[i] = i + 1;
      bestEntry[i] = undefined;
    }
  }

  const phrases: PhraseToken[] = [];
  let idx = 0;
  while (idx < n) {
    const nextIdx = bestNext[idx]!;
    const sub = chars.slice(idx, nextIdx).join('');
    const entry = bestEntry[idx];

    if (entry) {
      const { braille, cellsPerChar } = renderSyllablesToBraille(entry.syllables);
      const allEntries = dict.lookupForward(sub);
      const alternatives = allEntries.map((e) => renderSyllablesToBraille(e.syllables).braille);
      const uniqueAlts = Array.from(new Set(alternatives));

      phrases.push({
        id: nextId('ph'),
        text: sub,
        braille,
        mode: 'C',
        cellsPerChar,
        alternatives: uniqueAlts.length > 1 ? uniqueAlts : undefined,
      });
    } else {
      phrases.push({
        id: nextId('ph'),
        text: sub,
        braille: sub,
        mode: 'C',
        cellsPerChar: [sub.length],
      });
    }

    idx = nextIdx;
  }

  return phrases;
}

/**
 * Translate a Cantonese + Chinese punctuation string into PhraseTokens.
 * (Embedded English/numbers are handled by `mixedTranslator.ts` via liblouis.)
 */
export function translateCantoneseSegment(
  text: string,
  dict: CantoneseDictionary,
  opts?: { prevEndedWithSpace?: boolean; nextCharAfterSegment?: string },
): PhraseToken[] {
  const chars = Array.from(text);
  const n = chars.length;
  const tokens: PhraseToken[] = [];
  let prevEndedWithSpace = opts?.prevEndedWithSpace ?? true;
  let prevWasOpenPunct = false;

  let i = 0;
  while (i < n) {
    const ch = chars[i]!;

    // 1. Check multi-char punctuation (`——`, `……`)
    if (i + 1 < n) {
      const pair = ch + chars[i + 1]!;
      if (pair in MULTI_CHAR_PUNCTUATION) {
        const nextCh = i + 2 < n ? chars[i + 2] : opts?.nextCharAfterSegment;
        const brl = renderCantonesePunctuation(pair, prevEndedWithSpace, nextCh, prevWasOpenPunct);
        tokens.push({
          id: nextId('ph'),
          text: pair,
          braille: brl,
          mode: 'C',
          cellsPerChar: [brl.length, 0],
        });
        prevEndedWithSpace = brl.endsWith(BRAILLE_BLANK) || brl.endsWith(' ');
        prevWasOpenPunct = false;
        i += 2;
        continue;
      }
    }

    // 2. Contiguous CJK run (also allow `·` inside known HK estate names like 星凱·堤岸)
    if (isCjkChar(ch)) {
      let j = i + 1;
      while (j < n) {
        if (isCjkChar(chars[j]!)) {
          j++;
        } else if (chars[j] === '·' && j + 1 < n && isCjkChar(chars[j + 1]!)) {
          // Check if any dictionary word spans across `·` (even when preceded by other CJK like `住在尚·珒溋`)
          const probeStartMin = Math.max(i, j - 6);
          const probeEnd = Math.min(n, j + 8);
          let hasEstateMatch = false;
          for (let start = j - 1; start >= probeStartMin && !hasEstateMatch; start--) {
            for (let end = j + 2; end <= probeEnd; end++) {
              if (dict.lookupBestForward(chars.slice(start, end).join(''))) {
                hasEstateMatch = true;
                break;
              }
            }
          }
          if (hasEstateMatch) {
            j++;
          } else {
            break;
          }
        } else {
          break;
        }
      }

      const runStr = chars.slice(i, j).join('');
      const runTokens = translateCjkRun(runStr, dict);
      for (const t of runTokens) {
        tokens.push(t);
        prevEndedWithSpace = t.braille.endsWith(BRAILLE_BLANK) || t.braille.endsWith(' ');
        prevWasOpenPunct = false;
      }
      i = j;
      continue;
    }

    // 3. Single-char Chinese punctuation / symbol
    if (ch in CANTONESE_PUNCTUATION) {
      const rule = CANTONESE_PUNCTUATION[ch]!;
      const nextCh = i + 1 < n ? chars[i + 1] : opts?.nextCharAfterSegment;
      const brl = renderCantonesePunctuation(ch, prevEndedWithSpace, nextCh, prevWasOpenPunct);
      tokens.push({
        id: nextId('ph'),
        text: ch,
        braille: brl,
        mode: 'C',
        cellsPerChar: [brl.length],
      });
      prevEndedWithSpace = brl.endsWith(BRAILLE_BLANK) || brl.endsWith(' ');
      prevWasOpenPunct = Boolean(rule.isOpen);
      i++;
      continue;
    }

    // 4. Whitespace
    if (ch === ' ' || ch === '\t' || ch === '\u3000' || ch === BRAILLE_BLANK) {
      tokens.push({
        id: nextId('ph'),
        text: ch,
        braille: BRAILLE_BLANK,
        mode: 'C',
        cellsPerChar: [1],
      });
      prevEndedWithSpace = true;
      prevWasOpenPunct = false;
      i++;
      continue;
    }

    // 5. Pass-through fallback
    tokens.push({
      id: nextId('ph'),
      text: ch,
      braille: ch,
      mode: 'C',
      cellsPerChar: [ch.length],
    });
    prevEndedWithSpace = false;
    prevWasOpenPunct = false;
    i++;
  }

  return tokens;
}
