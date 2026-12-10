/**
 * Braille Encoding & Mode Definitions for 點心點譯工具 (Dimsum Braille Transcribe).
 *
 * Canonical internal representation: Unicode Braille Patterns (U+2800 - U+28FF).
 * Supports lossless conversion between:
 *  - Unicode Braille (for refreshable Braille displays, NVDA/JAWS/VoiceOver)
 *  - Lowercase NABCC ASCII (used by Dimsum Cantonese dict & BRITE Cantonese mode)
 *  - Uppercase BRF ASCII (standard North American Braille ASCII for embossers / .brf)
 *  - BRITE .brt English shifted lowercase ASCII (` { | } ~ -> @ [ \ ] ^)
 */

export type BrailleMode =
  | 'C'      // 廣東話點字 (Cantonese Braille)
  | 'us-g1'  // 一級美國英文點字 (US EBAE Grade 1)
  | 'us-g2'  // 二級美國英文點字 (US EBAE Grade 2)
  | 'ueb-g1' // 一級統一英文點字 (UEB Grade 1)
  | 'ueb-g2' // 二級統一英文點字 (UEB Grade 2)
  | 'comp6'  // 6點電腦點字 (US 6-dot Computer Braille)
  | 'comp8'; // 8點電腦點字 (US 8-dot Computer Braille)

export type EnglishBrailleMode = Exclude<BrailleMode, 'C'>;

export interface BrailleModeInfo {
  mode: BrailleMode;
  labelZh: string;
  labelEn: string;
  shortLabel: string;
  liblouisTable?: string;
  brtCode: string;
  shortcutWin: string;
  shortcutMac: string;
}

export const BRAILLE_MODES: Record<BrailleMode, BrailleModeInfo> = {
  C: {
    mode: 'C',
    labelZh: '廣東話點字模式',
    labelEn: 'Cantonese Braille',
    shortLabel: '粵語',
    brtCode: 'C',
    shortcutWin: 'Alt+4',
    shortcutMac: 'Option+4',
  },
  'us-g1': {
    mode: 'us-g1',
    labelZh: '一級美國英文點字模式',
    labelEn: 'US English Grade 1',
    shortLabel: '美英1',
    liblouisTable: 'en-us-g1.ctb',
    brtCode: '1',
    shortcutWin: 'Alt+1',
    shortcutMac: 'Option+1',
  },
  'us-g2': {
    mode: 'us-g2',
    labelZh: '二級美國英文點字模式',
    labelEn: 'US English Grade 2',
    shortLabel: '美英2',
    liblouisTable: 'en-us-g2.ctb',
    brtCode: '2',
    shortcutWin: 'Alt+2',
    shortcutMac: 'Option+2',
  },
  'ueb-g1': {
    mode: 'ueb-g1',
    labelZh: '一級統一英文點字模式 (UEB)',
    labelEn: 'UEB Grade 1',
    shortLabel: 'UEB1',
    liblouisTable: 'en-ueb-g1.ctb',
    brtCode: 'U1',
    shortcutWin: 'Ctrl+Alt+1',
    shortcutMac: 'Cmd+Shift+1',
  },
  'ueb-g2': {
    mode: 'ueb-g2',
    labelZh: '二級統一英文點字模式 (UEB)',
    labelEn: 'UEB Grade 2',
    shortLabel: 'UEB2',
    liblouisTable: 'en-ueb-g2.ctb',
    brtCode: 'U2',
    shortcutWin: 'Ctrl+Alt+2',
    shortcutMac: 'Cmd+Shift+2',
  },
  comp6: {
    mode: 'comp6',
    labelZh: '電腦點字模式 (6點)',
    labelEn: 'Computer Braille (6-dot)',
    shortLabel: '電腦6',
    liblouisTable: 'en-us-comp6.ctb',
    brtCode: '3',
    shortcutWin: 'Alt+3',
    shortcutMac: 'Option+3',
  },
  comp8: {
    mode: 'comp8',
    labelZh: '電腦點字模式 (8點)',
    labelEn: 'Computer Braille (8-dot)',
    shortLabel: '電腦8',
    liblouisTable: 'en-us-comp8.ctb',
    brtCode: '8',
    shortcutWin: 'Ctrl+Alt+3',
    shortcutMac: 'Cmd+Shift+3',
  },
};

export const BRAILLE_BLANK = '\u2800';

/**
 * 64 canonical NABCC ASCII characters indexed by 6-dot Braille bitmask (0x00..0x3F).
 * Bit 0 = dot 1, Bit 1 = dot 2, Bit 2 = dot 3, Bit 3 = dot 4, Bit 4 = dot 5, Bit 5 = dot 6.
 */
const MASK_TO_NABCC_LOWER =
  ' a1b\'k2l@cif/msp"e3h9o6r^djg>ntq,*5<-u8v.%[$+x!&;:4\\0z7(_?w]#y)=';

const MASK_TO_BRF_UPPER =
  ' A1B\'K2L@CIF/MSP"E3H9O6R^DJG>NTQ,*5<-U8V.%[$+X!&;:4\\0Z7(_?W]#Y)=';

// Build fast lookup tables
const ASCII_TO_MASK = new Map<string, number>();

for (let mask = 0; mask < 64; mask++) {
  const lc = MASK_TO_NABCC_LOWER[mask]!;
  const uc = MASK_TO_BRF_UPPER[mask]!;
  ASCII_TO_MASK.set(lc, mask);
  ASCII_TO_MASK.set(uc, mask);
}

// BRITE / liblouis lowercase-shifted NABCC variants (e.g. `, {, |, }, ~):
ASCII_TO_MASK.set('`', ASCII_TO_MASK.get('@')!);  // dot 4
ASCII_TO_MASK.set('{', ASCII_TO_MASK.get('[')!);  // dots 2-4-6
ASCII_TO_MASK.set('|', ASCII_TO_MASK.get('\\')!); // dots 1-2-5-6
ASCII_TO_MASK.set('}', ASCII_TO_MASK.get(']')!);  // dots 1-2-4-5-6
ASCII_TO_MASK.set('~', ASCII_TO_MASK.get('^')!);  // dots 4-5

/** Convert a 6-dot or 8-dot bitmask (0..255) to a Unicode Braille Pattern char (U+2800..U+28FF). */
export function maskToUnicodeBraille(mask: number): string {
  return String.fromCharCode(0x2800 + (mask & 0xff));
}

/** Convert an array of 1-based dot numbers (e.g. [1, 2, 5]) to a Unicode Braille char (⠓). */
export function dotsToUnicodeBraille(dots: Iterable<number>): string {
  let mask = 0;
  for (const d of dots) {
    if (d >= 1 && d <= 8) {
      mask |= 1 << (d - 1);
    }
  }
  return maskToUnicodeBraille(mask);
}

/** Convert a Unicode Braille Pattern char to its 1-based dot numbers (e.g. ⠓ -> [1, 2, 5]). */
export function unicodeBrailleToDots(ch: string): number[] {
  const cp = ch.charCodeAt(0);
  if (cp < 0x2800 || cp > 0x28ff) return [];
  const mask = cp - 0x2800;
  const dots: number[] = [];
  for (let i = 0; i < 8; i++) {
    if ((mask & (1 << i)) !== 0) dots.push(i + 1);
  }
  return dots;
}

/** Check whether a character is a Unicode Braille Pattern (U+2800..U+28FF). */
export function isUnicodeBrailleChar(ch: string): boolean {
  if (!ch) return false;
  const cp = ch.charCodeAt(0);
  return cp >= 0x2800 && cp <= 0x28ff;
}

/**
 * Check whether a character is valid inside the Braille editor pane:
 *  - Unicode Braille Patterns (`U+2800`..`U+28FF`)
 *  - NABCC / BRF ASCII Braille characters (`0x20`..`0x7E`, including space)
 *  - Line breaks (`\n`, `\r`, `\x0c`)
 * Rejects Chinese/CJK characters, full-width punctuation/alphanumerics, Bopomofo, emoji, etc.
 */
export function isValidBrailleInputChar(ch: string): boolean {
  if (!ch) return false;
  if (ch === '\n' || ch === '\r' || ch === '\x0c') return true;
  if (isUnicodeBrailleChar(ch)) return true;
  return ASCII_TO_MASK.has(ch);
}

/**
 * Strip non-Braille characters (such as Chinese characters, CJK punctuation, Bopomofo,
 * full-width alphanumerics, or emoji) from Braille editor input while preserving
 * Unicode Braille, NABCC/BRF ASCII Braille, spaces, and line breaks.
 */
export function filterValidBrailleInput(input: string): {
  cleaned: string;
  removedCount: number;
} {
  let cleaned = '';
  let removedCount = 0;
  for (const ch of input) {
    if (isValidBrailleInputChar(ch)) {
      cleaned += ch;
    } else {
      removedCount++;
    }
  }
  return { cleaned, removedCount };
}

/** Convert a single NABCC/BRF/BRITE ASCII char to Unicode Braille. Passes through newlines/tabs. */
export function asciiCharToUnicodeBraille(ch: string): string {
  if (ch === '\n' || ch === '\r' || ch === '\t' || ch === '\x0c') return ch;
  if (isUnicodeBrailleChar(ch)) return ch;
  const mask = ASCII_TO_MASK.get(ch);
  if (mask !== undefined) {
    return maskToUnicodeBraille(mask);
  }
  return ch;
}

/** Convert NABCC / BRF / BRITE ASCII Braille string to canonical Unicode Braille Patterns. */
export function asciiToUnicodeBraille(ascii: string): string {
  let out = '';
  for (let i = 0; i < ascii.length; i++) {
    out += asciiCharToUnicodeBraille(ascii[i]!);
  }
  return out;
}

/**
 * Convert Unicode Braille string to NABCC ASCII (for embossers, .brf export, or sighted proofing).
 * @param uppercase If true (default for .brf embossers), outputs uppercase A-Z BRF ASCII; otherwise lowercase Dimsum NABCC.
 */
export function unicodeBrailleToAscii(braille: string, uppercase = false): string {
  const table = uppercase ? MASK_TO_BRF_UPPER : MASK_TO_NABCC_LOWER;
  let out = '';
  for (let i = 0; i < braille.length; i++) {
    const ch = braille[i]!;
    const cp = ch.charCodeAt(0);
    if (cp >= 0x2800 && cp <= 0x28ff) {
      // Mask to 6-dot for standard BRF embossers
      const mask6 = (cp - 0x2800) & 0x3f;
      out += table[mask6]!;
    } else if (ch === ' ') {
      out += ' ';
    } else if (ch === '\n' || ch === '\r' || ch === '\t' || ch === '\x0c') {
      out += ch;
    } else {
      const m = ASCII_TO_MASK.get(ch);
      out += m !== undefined ? table[m]! : ch;
    }
  }
  return out;
}

/** Normalize mixed Unicode Braille / ASCII Braille / spaces to pure Unicode Braille Patterns. */
export function normalizeToUnicodeBraille(input: string): string {
  return asciiToUnicodeBraille(input);
}

/** Map legacy HKBU BRITE `.brt` mode attribute `m` to our BrailleMode. */
export function brtCodeToBrailleMode(code: string | undefined): BrailleMode {
  switch ((code ?? 'C').trim()) {
    case 'C':
    case 'c':
      return 'C';
    case '1':
      return 'us-g1';
    case '2':
      return 'us-g2';
    case 'U1':
    case 'u1':
    case '4':
      return 'ueb-g1';
    case 'U2':
    case 'u2':
    case '5':
      return 'ueb-g2';
    case '3':
      return 'comp6';
    case '8':
      return 'comp8';
    default:
      return 'C';
  }
}

/** Check if a string contains mostly Unicode Braille characters. */
export function isUnicodeBrailleString(text: string): boolean {
  let brailleCount = 0;
  let nonWs = 0;
  for (const ch of text) {
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t') continue;
    nonWs++;
    if (isUnicodeBrailleChar(ch)) brailleCount++;
  }
  return nonWs > 0 && brailleCount / nonWs >= 0.7;
}
