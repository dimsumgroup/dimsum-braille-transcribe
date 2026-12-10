/**
 * Hong Kong Cantonese Braille Phonological Grammar & Syllable Parser.
 *
 * Used for:
 *  1. Validating single-cell zero-initial characters (which MUST be followed by a blank cell `⠀`
 *     in final tactile/embossed output so touch readers do not merge syllables).
 *  2. Segmenting unbroken Cantonese Braille streams into syllables + punctuation for reverse
 *     translation (Braille -> Traditional Chinese).
 */

import { unicodeBrailleToAscii } from '../braille/encoding.js';

/** All 19 Hong Kong Cantonese Braille initial consonants (in lowercase NABCC ASCII). */
export const CANTONESE_INITIALS = new Set<string>([
  'p', // b (巴)
  '&', // p (怕)
  'm', // m (媽)
  'f', // f (花)
  't', // d (打)
  ')', // t (他)
  'n', // n (那)
  'l', // l (啦)
  'k', // g (家)
  'r', // k (卡)
  'g', // ng (牙)
  'h', // h (蝦)
  'q', // gw (瓜)
  ']', // kw (誇)
  'w', // w (蛙)
  'c', // z (渣)
  'x', // c (叉)
  's', // s (沙)
  'j', // j (也)
]);

/** All 53 Hong Kong Cantonese Braille rimes (in lowercase NABCC ASCII). */
export const CANTONESE_RIMES = new Set<string>([
  // aa-series
  'b', '+', '/', '>', '^', 'c', 'p', 't', 'k',
  // a-series
  '%', '*', '_', '$', 'g', '5', '9', '.',
  // e-series
  'e', 'h', '7', 'w',
  // i-series
  'i', 'y', '6', '4', '0', '&', ')', 'r',
  // o-series
  'o', '<', 'v', 'n', ';', 'f', ']',
  // u-series
  'u', '\\', '!', '8', 'z', 'q',
  // oe / eo series
  ':', 'j', 's', '3', 'x', '[',
  // yu series
  '?', '2', '(',
]);

/** Tone markers (tones 2, 3, 4/9, 5, 6, 8). Tones 1 and 7 are unmarked. */
export const CANTONESE_TONES = new Set<string>([
  'a', // tone 2 (陰上, dot 1)
  '@', // tone 3 (陰去, dot 4)
  "'", // tone 4 / tone 9 (陽平 / 陽入, dot 3)
  ',', // tone 5 (陽上, dot 6)
  '1', // tone 6 (陽去, dot 2)
  '"', // tone 8 (下陰入, dot 5)
]);

/** Syllabic nasals that can stand alone as onset+rime without another rime cell. */
export const SYLLABIC_NASALS = new Set<string>(['m', 'g']);

/** Entering-tone rimes (-p, -t, -k) — tones 7 (unmarked), 8 ("), 9 ('). */
export const ENTERING_RIMES = new Set<string>([
  'p', 't', 'k', // aap, aat, aak
  '5', '9', '.', // ap, at, ak
  'w',           // ek
  '&', ')', 'r', // ip, it, ik
  'f', ']',      // ot, ok
  'z', 'q',      // ut, uk
  'x', '[',      // eot, oek
  '(',           // yut
]);

export interface BrailleStreamToken {
  kind: 'syllable' | 'punct' | 'space' | 'unknown';
  /** Lowercase NABCC ASCII (no trailing zero-initial pad). */
  ascii: string;
  /** Original slice indices in the input braille string. */
  start: number;
  end: number;
  /** For punctuation tokens, the mapped Chinese punctuation text. */
  punctText?: string;
}

/**
 * Determine whether a single Cantonese syllable (in lowercase NABCC ASCII) is a valid syllable
 * according to Hong Kong Cantonese Braille rules.
 */
export function isValidCantoneseSyllable(syl: string): boolean {
  if (syl.length === 0 || syl.length > 3) return false;
  if (syl.length === 1) {
    // Zero-initial tone 1/7 rime (or bare syllabic nasal)
    return CANTONESE_RIMES.has(syl) || SYLLABIC_NASALS.has(syl);
  }
  if (syl.length === 2) {
    const c0 = syl[0]!;
    const c1 = syl[1]!;
    // Either: initial + rime (tone 1/7)
    if (CANTONESE_INITIALS.has(c0) && CANTONESE_RIMES.has(c1)) return true;
    // Or: zero-initial rime + tone (tones 2,3,4,5,6,8,9)
    if (CANTONESE_RIMES.has(c0) && CANTONESE_TONES.has(c1)) return true;
    // Or: syllabic nasal + tone (e.g. m', g', g,)
    if (SYLLABIC_NASALS.has(c0) && CANTONESE_TONES.has(c1)) return true;
    return false;
  }
  // Length 3: initial + rime + tone
  const c0 = syl[0]!;
  const c1 = syl[1]!;
  const c2 = syl[2]!;
  return CANTONESE_INITIALS.has(c0) && CANTONESE_RIMES.has(c1) && CANTONESE_TONES.has(c2);
}

/**
 * Check if a Cantonese syllable requires a mandatory trailing blank cell (`⠀`) in tactile output.
 * Per Hong Kong Cantonese Braille rules: every Chinese character must occupy at least 2 cells,
 * so any 1-cell syllable (zero-initial tone 1 or 7, e.g. 安 `n`, 屋 `q`, 伊 `i`, 於 `?`)
 * MUST be followed by one blank cell.
 */
export function needsTrailingBlankCell(syllableAscii: string): boolean {
  return syllableAscii.length === 1;
}

/**
 * Segment a continuous Cantonese Braille string (Unicode Braille or NABCC ASCII) into
 * syllables and punctuation tokens, guided by a set of known valid dictionary syllables.
 */
export function segmentCantoneseBraille(
  inputBraille: string,
  knownSyllables: ReadonlySet<string>,
): BrailleStreamToken[] {
  const ascii = unicodeBrailleToAscii(inputBraille, false);
  const tokens: BrailleStreamToken[] = [];
  const n = ascii.length;
  let i = 0;

  while (i < n) {
    const ch = ascii[i]!;

    // Space handling
    if (ch === ' ') {
      tokens.push({ kind: 'space', ascii: ' ', start: i, end: i + 1 });
      i++;
      continue;
    }

    const prevWasSpaceOrStart =
      i === 0 || ascii[i - 1] === ' ' || (tokens.length > 0 && tokens[tokens.length - 1]!.kind === 'punct');

    // 1. Multi-cell punctuation (unambiguous sequences)
    if (ascii.startsWith("'''", i)) {
      tokens.push({ kind: 'punct', ascii: "'''", start: i, end: i + 3, punctText: '…' });
      i += 3;
      continue;
    }
    if (ascii.startsWith('--', i)) {
      tokens.push({ kind: 'punct', ascii: '--', start: i, end: i + 2, punctText: '——' });
      i += 2;
      continue;
    }
    if (ascii.startsWith(';2', i)) {
      tokens.push({ kind: 'punct', ascii: ';2', start: i, end: i + 2, punctText: '·' });
      i += 2;
      continue;
    }
    if (ascii.startsWith('_4', i)) {
      tokens.push({ kind: 'punct', ascii: '_4', start: i, end: i + 2, punctText: '•' });
      i += 2;
      continue;
    }
    if (ascii.startsWith(',8', i) && prevWasSpaceOrStart) {
      tokens.push({ kind: 'punct', ascii: ',8', start: i, end: i + 2, punctText: '『' });
      i += 2;
      continue;
    }
    if (ascii.startsWith("0'", i) && (i + 2 >= n || ascii[i + 2] === ' ' || ascii[i + 2] === '-' || ascii[i + 2] === '=')) {
      tokens.push({ kind: 'punct', ascii: "0'", start: i, end: i + 2, punctText: '』' });
      i += 2;
      continue;
    }
    if (ascii.startsWith(',7', i) && prevWasSpaceOrStart) {
      tokens.push({ kind: 'punct', ascii: ',7', start: i, end: i + 2, punctText: '【' });
      i += 2;
      continue;
    }
    if (ascii.startsWith("7'", i) && (i + 2 >= n || ascii[i + 2] === ' ' || ascii[i + 2] === '-' || ascii[i + 2] === '=')) {
      tokens.push({ kind: 'punct', ascii: "7'", start: i, end: i + 2, punctText: '】' });
      i += 2;
      continue;
    }
    if (ascii.startsWith(',<', i) && prevWasSpaceOrStart) {
      tokens.push({ kind: 'punct', ascii: ',<', start: i, end: i + 2, punctText: '〈' });
      i += 2;
      continue;
    }
    if (ascii.startsWith(">'", i) && (i + 2 >= n || ascii[i + 2] === ' ' || ascii[i + 2] === '-' || ascii[i + 2] === '=')) {
      tokens.push({ kind: 'punct', ascii: ">'", start: i, end: i + 2, punctText: '〉' });
      i += 2;
      continue;
    }

    // 2. Unambiguous single-cell punctuation (= 。, - ，, ^ 、)
    if (ch === '=') {
      tokens.push({ kind: 'punct', ascii: '=', start: i, end: i + 1, punctText: '。' });
      i++;
      // Consume optional single space following 。
      if (i < n && ascii[i] === ' ') i++;
      continue;
    }
    if (ch === '-') {
      tokens.push({ kind: 'punct', ascii: '-', start: i, end: i + 1, punctText: '，' });
      i++;
      continue;
    }
    if (ch === '^' && (i === 0 || !CANTONESE_INITIALS.has(ascii[i - 1]!))) {
      // Wait: '^' is ALSO rime 'aan' (e.g. 辦 p^1, 山 s^). If preceded by initial it was already consumed!
      // When standing alone (not followed by a tone marker), '^' is '、' (unless '^ ' zero-initial 晏? No, 晏 is ^@).
      const nxt = ascii[i + 1];
      if (!nxt || !CANTONESE_TONES.has(nxt)) {
        tokens.push({ kind: 'punct', ascii: '^', start: i, end: i + 1, punctText: '、' });
        i++;
        continue;
      }
    }

    // 3. Context-dependent opening brackets/quotes after space (e.g. ` 8` 「, ` 7` （, ` <` 《)
    if (prevWasSpaceOrStart && (ch === '8' || ch === '7' || ch === '<')) {
      const nxt = ascii[i + 1];
      // If followed by a space, e.g. `8 ` or `< `, could be a zero-initial syllable (like 哀 `< ` or 甕 `8`)
      // Only treat as opening punct if NOT followed by space and NOT followed by a tone marker
      if (nxt !== undefined && nxt !== ' ' && !CANTONESE_TONES.has(nxt)) {
        // Remove the leading space token that was used only as an opening-punct marker
        if (tokens.length > 0 && tokens[tokens.length - 1]!.kind === 'space') {
          tokens.pop();
        }
        const punctText = ch === '8' ? '「' : ch === '7' ? '（' : '《';
        tokens.push({ kind: 'punct', ascii: ch, start: i, end: i + 1, punctText });
        i++;
        continue;
      }
    }

    // 4. Context-dependent closing / sentence-ending punctuation followed by space, end, or punct
    const nextCh = ascii[i + 1];
    const atBoundary =
      nextCh === undefined ||
      nextCh === ' ' ||
      nextCh === '=' ||
      nextCh === '-' ||
      nextCh === '^' ||
      nextCh === '0' ||
      nextCh === '7' ||
      nextCh === '!';
    if (atBoundary && (ch === '0' || ch === '7' || ch === '!' || ch === '8' || ch === '3' || ch === '5' || ch === '>')) {
      // Distinguish `0` (」), `7` (）), `>` (》), `3` (：), `5` (；), `!` (！), `8` (？) from 1-cell syllables
      // Note: 1-cell zero-initial syllables exist for `!` (豌), `3` (央? no, 央 is j3), `5` (鴨? no, 鴨 is p), `0` (none), `7` (none), `8` (none), `>` (none).
      const punctMap: Record<string, string> = {
        '0': '」',
        '7': '）',
        '!': '！',
        '8': '？',
        '3': '：',
        '5': '；',
        '>': '》',
      };
      // Only treat `!` as punct if not preceded by space-only context? Actually `! ` at sentence end or after clause is ！
      // Check if it's NOT a known 1-cell syllable OR if it's strongly punctuation (0, 7, 8, 3, 5, >, !)
      const isPurePunctCell = ch === '0' || ch === '7' || ch === '8' || ch === '3' || ch === '5' || ch === '>' || ch === '!';
      if (isPurePunctCell && !(ch === '!' && nextCh === ' ' && knownSyllables.has('!') && i + 2 < n && ascii[i + 2] !== ' ')) {
        tokens.push({ kind: 'punct', ascii: ch, start: i, end: i + 1, punctText: punctMap[ch]! });
        i++;
        if (i < n && ascii[i] === ' ') i++;
        continue;
      }
    }

    // 5. Syllable segmentation (greedy longest valid Cantonese syllable with 1-cell+space priority)
    // Case A: Explicit 1-cell zero-initial syllable followed by mandatory blank cell (`n `, `q `, `i `, `? `, etc.)
    if (i + 1 < n && ascii[i + 1] === ' ' && knownSyllables.has(ch)) {
      tokens.push({ kind: 'syllable', ascii: ch, start: i, end: i + 2 });
      i += 2; // consume syllable + its mandatory trailing blank cell
      continue;
    }

    // Case B: 3-cell syllable (initial + rime + tone)
    if (i + 3 <= n) {
      const s3 = ascii.slice(i, i + 3);
      if (knownSyllables.has(s3)) {
        tokens.push({ kind: 'syllable', ascii: s3, start: i, end: i + 3 });
        i += 3;
        continue;
      }
    }

    // Case C: 2-cell syllable (initial + rime OR zero-initial rime + tone OR nasal + tone)
    if (i + 2 <= n) {
      const s2 = ascii.slice(i, i + 2);
      if (knownSyllables.has(s2)) {
        // Lookahead guard: if s2 is [rime + tone] where tone is 'a' or '1', wait — 'a' is never an initial, '1' is never an initial!
        // None of the 6 tone markers (a @ ' , 1 ") is an initial or rime! Wait: check overlap!
        // CANTONESE_TONES = { a, @, ', ,, 1, " }
        // CANTONESE_INITIALS = { p, &, m, f, t, ), n, l, k, r, g, h, q, ], w, c, x, s, j } -> ZERO OVERLAP!
        // CANTONESE_RIMES = { b,+,/,>,^,c,p,t,k,%,*,_,$,g,5,9,.,e,h,7,w,i,y,6,4,0,&,),r,o,<,v,n,;,f,],u,\,!,8,z,q,:,j,s,3,x,[,?,2,( } -> ZERO OVERLAP!
        // That means tones NEVER collide with initials or rimes!
        // What about [initial + rime] vs [1-cell zero-initial] + next? Since 1-cell zero-initial ALWAYS has a trailing space,
        // Case A already handled it! And what if the user forgot the trailing space at EOF? Handled in Case D.
        tokens.push({ kind: 'syllable', ascii: s2, start: i, end: i + 2 });
        i += 2;
        continue;
      }
    }

    // Case D: 1-cell syllable at end of string (user hasn't typed trailing space yet)
    if (knownSyllables.has(ch)) {
      tokens.push({ kind: 'syllable', ascii: ch, start: i, end: i + 1 });
      i++;
      continue;
    }

    // Fallback: unknown cell
    tokens.push({ kind: 'unknown', ascii: ch, start: i, end: i + 1 });
    i++;
  }

  return tokens;
}
