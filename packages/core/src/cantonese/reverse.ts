/**
 * Reverse Cantonese Braille Translator (Hong Kong Cantonese Braille -> Traditional Chinese).
 *
 * Segments continuous Cantonese Braille into syllables + punctuation using Hong Kong Cantonese
 * phonological rules (`syllables.ts`), then runs weighted Viterbi / DAG decoding over the
 * 235,172-entry Dimsum reverse lexicon to produce fluent Traditional Chinese along with Top-N
 * homophone candidates for each phrase so users can proofread/select alternatives.
 */

import { asciiToUnicodeBraille, BRAILLE_BLANK, unicodeBrailleToAscii } from '../braille/encoding.js';
import type { PhraseToken } from '../document/model.js';
import { nextId } from '../document/model.js';
import type { CantoneseDictionary, LexiconEntry } from './dictionary.js';
import { renderSyllablesToBraille } from './forward.js';
import { segmentCantoneseBraille } from './syllables.js';

export interface ReverseCandidate {
  word: string;
  rank: number;
  source: 'base' | 'user' | 'document';
}

export interface ReverseTranslationResult {
  text: string;
  phrases: PhraseToken[];
}

function scoreReverseEntry(entry: LexiconEntry, sylLen: number): number {
  if (entry.source === 'document') {
    return 1_000_000 + sylLen * 1500 - entry.rank * 0.0001;
  }
  if (entry.source === 'user') {
    return 500_000 + sylLen * 1500 - entry.rank * 0.0001;
  }
  // Strongly reward multi-syllable dictionary words so e.g. `t6a s_ (' ?, t6a ci1`
  // decodes to `點心粵語點字` rather than random single-char homophones!
  const lengthBonus = sylLen === 1 ? 0 : sylLen * sylLen * 200;
  // Frequency bonus from dictionary rank (rank 0..235,172 -> ~0..47 points,
  // strong enough to pick common chars like 的/是/我/學 over rare homophones,
  // never overpowering genuine multi-char compound words).
  const freqBonus = Math.max(0, 300_000 - entry.rank) * 0.0004;
  return lengthBonus + freqBonus;
}

function decodeSyllableRun(
  syllables: string[],
  dict: CantoneseDictionary,
  maxCandidates = 10,
): PhraseToken[] {
  const n = syllables.length;
  if (n === 0) return [];

  const maxLen = Math.min(dict.maxWordLength, n);
  const bestScore = new Float64Array(n + 1).fill(-Infinity);
  const bestNext = new Int32Array(n + 1).fill(-1);
  const bestEntries: Array<LexiconEntry[] | undefined> = new Array(n + 1);
  bestScore[n] = 0;

  for (let i = n - 1; i >= 0; i--) {
    let matched = false;
    const upper = Math.min(n, i + maxLen);

    for (let j = upper; j > i; j--) {
      const key = syllables.slice(i, j).join(' ');
      const cands = dict.lookupReverse(key);
      if (cands.length === 0) continue;

      const top = cands[0]!;
      const candScore = scoreReverseEntry(top, j - i) + bestScore[j]!;
      if (candScore > bestScore[i]!) {
        bestScore[i] = candScore;
        bestNext[i] = j;
        bestEntries[i] = cands;
        matched = true;
      }
    }

    if (!matched) {
      bestScore[i] = -10_000 + bestScore[i + 1]!;
      bestNext[i] = i + 1;
      bestEntries[i] = undefined;
    }
  }

  const phrases: PhraseToken[] = [];
  let idx = 0;
  while (idx < n) {
    const nextIdx = bestNext[idx]!;
    const sliceSyls = syllables.slice(idx, nextIdx);
    const cands = bestEntries[idx];
    const { braille, cellsPerChar } = renderSyllablesToBraille(sliceSyls);

    if (cands && cands.length > 0) {
      const top = cands[0]!;
      const uniqueWords = Array.from(new Set(cands.map((c) => c.word))).slice(0, maxCandidates);
      phrases.push({
        id: nextId('ph'),
        text: top.word,
        braille,
        mode: 'C',
        cellsPerChar,
        alternatives: uniqueWords.length > 1 ? uniqueWords : undefined,
      });
    } else {
      // Unrecognized syllable — preserve braille cell visually
      phrases.push({
        id: nextId('ph'),
        text: braille,
        braille,
        mode: 'C',
        cellsPerChar,
      });
    }

    idx = nextIdx;
  }

  return phrases;
}

/**
 * Reverse-translate a Cantonese Braille string (Unicode Braille or NABCC ASCII) into
 * Traditional Chinese PhraseTokens with Top-N homophone alternatives.
 */
export function translateCantoneseReverse(
  brailleInput: string,
  dict: CantoneseDictionary,
  maxCandidates = 10,
): ReverseTranslationResult {
  const known = dict.getKnownSyllablesSet();
  const rawAscii = unicodeBrailleToAscii(brailleInput, false);
  const stream = segmentCantoneseBraille(brailleInput, known);
  const phrases: PhraseToken[] = [];

  let sylBuffer: string[] = [];

  const flushSyllables = () => {
    if (sylBuffer.length === 0) return;
    phrases.push(...decodeSyllableRun(sylBuffer, dict, maxCandidates));
    sylBuffer = [];
  };

  for (const tok of stream) {
    if (tok.kind === 'syllable') {
      sylBuffer.push(tok.ascii);
    } else if (tok.kind === 'punct') {
      flushSyllables();
      const rawSlice = rawAscii.slice(tok.start, tok.end);
      const brl = asciiToUnicodeBraille(rawSlice);
      phrases.push({
        id: nextId('ph'),
        text: tok.punctText ?? tok.ascii,
        braille: brl,
        mode: 'C',
        cellsPerChar: [brl.length],
      });
    } else if (tok.kind === 'space') {
      flushSyllables();
      const rawSlice = rawAscii.slice(tok.start, tok.end);
      const brl = asciiToUnicodeBraille(rawSlice || ' ');
      phrases.push({
        id: nextId('ph'),
        text: ' '.repeat(brl.length),
        braille: brl,
        mode: 'C',
        cellsPerChar: Array(brl.length).fill(1),
      });
    } else {
      flushSyllables();
      const brl = asciiToUnicodeBraille(tok.ascii);
      phrases.push({
        id: nextId('ph'),
        text: brl,
        braille: brl,
        mode: 'C',
        cellsPerChar: [brl.length],
      });
    }
  }

  flushSyllables();

  return {
    text: phrases.map((p) => p.text).join(''),
    phrases,
  };
}

/** Lookup all homophone word candidates for a Cantonese Braille slice (for Shift+F11 candidate picker). */
export function lookupReverseCandidates(
  brailleSlice: string,
  dict: CantoneseDictionary,
  limit = 20,
): ReverseCandidate[] {
  const known = dict.getKnownSyllablesSet();
  const stream = segmentCantoneseBraille(brailleSlice, known);
  const syls = stream.filter((t) => t.kind === 'syllable').map((t) => t.ascii);
  if (syls.length === 0) return [];
  const key = syls.join(' ');
  const entries = dict.lookupReverse(key);
  const seen = new Set<string>();
  const out: ReverseCandidate[] = [];
  for (const e of entries) {
    if (seen.has(e.word)) continue;
    seen.add(e.word);
    out.push({ word: e.word, rank: e.rank, source: e.source });
    if (out.length >= limit) break;
  }
  return out;
}

export { BRAILLE_BLANK };
