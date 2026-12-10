/**
 * Hong Kong Cantonese Braille Punctuation & Special Symbol Rules.
 *
 * Cross-verified against:
 *  1. Real HKBU BRITE output (dimsum.brt)
 *  2. Dimsum Cantonese Braille Dictionary (dimsum_cb v7.0)
 *  3. zh-hk.ctb non-CJK symbols & UNESCO World Braille Usage (Hong Kong)
 */

import { asciiToUnicodeBraille, BRAILLE_BLANK } from '../braille/encoding.js';

export interface PunctRule {
  /** Core NABCC ASCII braille sequence (without context-dependent leading/trailing blank). */
  ascii: string;
  /** Whether a leading blank cell is required before this punctuation in Chinese context. */
  spaceBefore?: boolean;
  /** Whether a trailing blank cell is required when NOT at end of paragraph / not before closing punct. */
  spaceAfter?: boolean;
  /** True for opening brackets/quotes (suppresses extra trailing space after preceding punct). */
  isOpen?: boolean;
  /** True for closing brackets/quotes (suppresses trailing space of immediately preceding punct). */
  isClose?: boolean;
}

export const CANTONESE_PUNCTUATION: Record<string, PunctRule> = {
  // Primary Chinese punctuation (verified against dimsum.brt)
  '，': { ascii: '-' },
  '﹐': { ascii: '-' },
  '。': { ascii: '=', spaceAfter: true },
  '、': { ascii: '^' },
  '﹑': { ascii: '^' },
  '？': { ascii: '8', spaceAfter: true },
  '﹖': { ascii: '8', spaceAfter: true },
  '！': { ascii: '!', spaceAfter: true },
  '﹗': { ascii: '!', spaceAfter: true },
  '：': { ascii: '3', spaceAfter: true },
  '﹕': { ascii: '3', spaceAfter: true },
  '；': { ascii: '5', spaceAfter: true },
  '﹔': { ascii: '5', spaceAfter: true },

  // Quotes & Brackets (verified against dimsum.brt)
  '「': { ascii: '8', spaceBefore: true, isOpen: true },
  '」': { ascii: '0', spaceAfter: true, isClose: true },
  '『': { ascii: ',8', spaceBefore: true, isOpen: true },
  '』': { ascii: "0'", spaceAfter: true, isClose: true },
  '“': { ascii: '8', spaceBefore: true, isOpen: true },
  '”': { ascii: '0', spaceAfter: true, isClose: true },
  '‘': { ascii: ',8', spaceBefore: true, isOpen: true },
  '’': { ascii: "0'", spaceAfter: true, isClose: true },
  '（': { ascii: '7', spaceBefore: true, isOpen: true },
  '）': { ascii: '7', spaceAfter: true, isClose: true },
  '【': { ascii: ',7', spaceBefore: true, isOpen: true },
  '】': { ascii: "7'", spaceAfter: true, isClose: true },
  '〔': { ascii: ',7', spaceBefore: true, isOpen: true },
  '〕': { ascii: "7'", spaceAfter: true, isClose: true },
  '《': { ascii: '<', spaceBefore: true, isOpen: true },
  '》': { ascii: '>', spaceAfter: true, isClose: true },
  '〈': { ascii: ',<', spaceBefore: true, isOpen: true },
  '〉': { ascii: ">'", spaceAfter: true, isClose: true },
  '｛': { ascii: ',7', spaceBefore: true, isOpen: true },
  '｝': { ascii: "7'", spaceAfter: true, isClose: true },

  // Vertical presentation variants
  '﹁': { ascii: '8', spaceBefore: true, isOpen: true },
  '﹂': { ascii: '0', spaceAfter: true, isClose: true },
  '﹃': { ascii: ',8', spaceBefore: true, isOpen: true },
  '﹄': { ascii: "0'", spaceAfter: true, isClose: true },
  '︽': { ascii: '<', spaceBefore: true, isOpen: true },
  '︾': { ascii: '>', spaceAfter: true, isClose: true },
  '︿': { ascii: ',<', spaceBefore: true, isOpen: true },
  '﹀': { ascii: ">'", spaceAfter: true, isClose: true },
  '︻': { ascii: ',7', spaceBefore: true, isOpen: true },
  '︼': { ascii: "7'", spaceAfter: true, isClose: true },
  '︵': { ascii: '7', spaceBefore: true, isOpen: true },
  '︶': { ascii: '7', spaceAfter: true, isClose: true },

  // Dashes, ellipses, middle dot, bullets (fixing BRITE's `• -> ???`!)
  '—': { ascii: '--' },
  '–': { ascii: '--' },
  '－': { ascii: "-'" },
  '…': { ascii: "'''", spaceAfter: true },
  '‥': { ascii: "''" },
  '·': { ascii: ';2' },
  '‧': { ascii: ';2' },
  '•': { ascii: '_4', spaceAfter: true },
  '●': { ascii: '_4', spaceAfter: true },
  '○': { ascii: '_o' },
  '～': { ascii: '-' },

  // Full-width math, currency & common symbols (from zh-hk.ctb reference)
  '＋': { ascii: ';6' },
  '＝': { ascii: ';7' },
  '×': { ascii: ';8' },
  '÷': { ascii: ';4' },
  '±': { ascii: ';6-' },
  '％': { ascii: '3p' },
  '＄': { ascii: ';$' },
  '＃': { ascii: ';#' },
  '＠': { ascii: ';at' },
  '＆': { ascii: ';&' },
  '＊': { ascii: ';8' },
  '＜': { ascii: ';<' },
  '＞': { ascii: ';>' },
  '｜': { ascii: '_l' },
  '°': { ascii: '0' },
  '℃': { ascii: '0,c' },
  '℉': { ascii: '0,f' },
  '§': { ascii: '99' },
  '※': { ascii: '99' },
  '★': { ascii: '99' },
  '☆': { ascii: '99' },
  '￠': { ascii: ';cent' },
  '￡': { ascii: ';pound' },
  '￥': { ascii: ';yen' },

  // Greek letters (zh-hk.ctb)
  'α': { ascii: '_a' },
  'β': { ascii: '.b' },
  'θ': { ascii: '.a' },
  'π': { ascii: ';pie' },
  'Ω': { ascii: '_o' },

  // Roman numerals (zh-hk.ctb)
  'Ⅰ': { ascii: ';,i' },
  'Ⅱ': { ascii: ';,ii' },
  'Ⅲ': { ascii: ';,iii' },
  'Ⅳ': { ascii: ';,iv' },
  'Ⅴ': { ascii: ';,v' },
  'Ⅵ': { ascii: ';,vi' },
  'Ⅶ': { ascii: ';,vii' },
  'Ⅷ': { ascii: ';,viii' },
  'Ⅸ': { ascii: ';,ix' },
  'Ⅹ': { ascii: ';,x' },
};

/** Multi-character Chinese punctuation sequences (matched before single-char). */
export const MULTI_CHAR_PUNCTUATION: Record<string, PunctRule> = {
  '——': { ascii: '--' },
  '……': { ascii: "'''", spaceAfter: true },
};

/**
 * Render a Chinese punctuation mark to Unicode Braille, applying HK Cantonese Braille
 * context-aware spacing rules (matching dimsum.brt behavior).
 */
export function renderCantonesePunctuation(
  symbol: string,
  prevEndedWithSpace: boolean,
  nextChar: string | undefined,
  prevWasOpenPunct: boolean,
): string {
  const rule = MULTI_CHAR_PUNCTUATION[symbol] ?? CANTONESE_PUNCTUATION[symbol];
  if (!rule) return symbol;

  const core = asciiToUnicodeBraille(rule.ascii);
  let prefix = '';
  let suffix = '';

  // Leading blank before opening brackets/quotes unless already preceded by blank or punctuation
  if (rule.spaceBefore && !prevEndedWithSpace && !prevWasOpenPunct) {
    prefix = BRAILLE_BLANK;
  }

  // Trailing blank after sentence-ending / closing punctuation when followed by more text
  // (suppressed at paragraph end or immediately before another closing/non-spaced punctuation like 」， or 」。)
  if (rule.spaceAfter && nextChar !== undefined && nextChar !== '\n' && nextChar !== '\r') {
    const nextRule = CANTONESE_PUNCTUATION[nextChar];
    const suppressAfter =
      nextChar === ' ' ||
      nextChar === BRAILLE_BLANK ||
      nextChar === '，' ||
      nextChar === '、' ||
      nextChar === '。' ||
      nextChar === '！' ||
      nextChar === '？' ||
      nextChar === '：' ||
      nextChar === '；' ||
      Boolean(nextRule?.isClose);
    if (!suppressAfter) {
      suffix = BRAILLE_BLANK;
    }
  }

  return prefix + core + suffix;
}

/**
 * Reverse lookup map for unambiguous Cantonese Braille punctuation tokens (in NABCC ASCII)
 * used by the Braille -> Chinese reverse translator.
 */
export const REVERSE_CANTONESE_PUNCTUATION: Array<{
  ascii: string;
  text: string;
  requireLeadingSpace?: boolean;
  requireTrailingSpaceOrEnd?: boolean;
}> = [
  // Multi-cell punctuation first (longest match)
  { ascii: "'''", text: '…' },
  { ascii: '--', text: '——' },
  { ascii: ';2', text: '·' },
  { ascii: '_4', text: '•' },
  { ascii: ',8', text: '『' },
  { ascii: "0'", text: '』' },
  { ascii: ',7', text: '【' },
  { ascii: "7'", text: '】' },
  { ascii: ',<', text: '〈' },
  { ascii: ">'", text: '〉' },
  { ascii: "-'", text: '－' },
  // Single-cell punctuation (distinguished by context / spaces in Cantonese Braille)
  { ascii: '=', text: '。' },
  { ascii: '-', text: '，' },
  { ascii: '^', text: '、' },
  { ascii: '!', text: '！', requireTrailingSpaceOrEnd: true },
  { ascii: '8', text: '「', requireLeadingSpace: true },
  { ascii: '8', text: '？', requireTrailingSpaceOrEnd: true },
  { ascii: '0', text: '」', requireTrailingSpaceOrEnd: true },
  { ascii: '7', text: '（', requireLeadingSpace: true },
  { ascii: '7', text: '）', requireTrailingSpaceOrEnd: true },
  { ascii: '3', text: '：', requireTrailingSpaceOrEnd: true },
  { ascii: '5', text: '；', requireTrailingSpaceOrEnd: true },
  { ascii: '<', text: '《', requireLeadingSpace: true },
  { ascii: '>', text: '》', requireTrailingSpaceOrEnd: true },
];
