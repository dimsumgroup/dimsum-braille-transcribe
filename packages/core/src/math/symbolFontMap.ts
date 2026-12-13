/**
 * Symbol Font, MT Extra, and Unicode Mathematical Alphanumeric Mappings.
 *
 * Word documents and Equation Editor / MathType objects frequently store Greek letters
 * and mathematical operators using the legacy Windows `Symbol` encoding (`0x20..0xFF` or
 * Word PUA `0xF020..0xF0FF`), or styled Unicode Mathematical Alphanumerics (`U+1D400..U+1D7FF`).
 */

export const SYMBOL_FONT_MAP: Record<number, string> = {
  0x20: ' ',
  0x21: '!',
  0x22: '∀',
  0x23: '#',
  0x24: '∃',
  0x25: '%',
  0x26: '&',
  0x27: '∋',
  0x28: '(',
  0x29: ')',
  0x2a: '∗',
  0x2b: '+',
  0x2c: ',',
  0x2d: '−',
  0x2e: '.',
  0x2f: '/',
  0x3a: ':',
  0x3b: ';',
  0x3c: '<',
  0x3d: '=',
  0x3e: '>',
  0x3f: '?',
  0x40: '≅',
  0x41: 'Α',
  0x42: 'Β',
  0x43: 'Χ',
  0x44: 'Δ',
  0x45: 'Ε',
  0x46: 'Φ',
  0x47: 'Γ',
  0x48: 'Η',
  0x49: 'Ι',
  0x4a: 'ϑ',
  0x4b: 'Κ',
  0x4c: 'Λ',
  0x4d: 'Μ',
  0x4e: 'Ν',
  0x4f: 'Ο',
  0x50: 'Π',
  0x51: 'Θ',
  0x52: 'Ρ',
  0x53: 'Σ',
  0x54: 'Τ',
  0x55: 'Υ',
  0x56: 'ς',
  0x57: 'Ω',
  0x58: 'Ξ',
  0x59: 'Ψ',
  0x5a: 'Ζ',
  0x5b: '[',
  0x5c: '∴',
  0x5d: ']',
  0x5e: '⊥',
  0x5f: '_',
  0x60: '‾',
  0x61: 'α',
  0x62: 'β',
  0x63: 'χ',
  0x64: 'δ',
  0x65: 'ε',
  0x66: 'φ',
  0x67: 'γ',
  0x68: 'η',
  0x69: 'ι',
  0x6a: 'ϕ',
  0x6b: 'κ',
  0x6c: 'λ',
  0x6d: 'μ',
  0x6e: 'ν',
  0x6f: 'ο',
  0x70: 'π',
  0x71: 'θ',
  0x72: 'ρ',
  0x73: 'σ',
  0x74: 'τ',
  0x75: 'υ',
  0x76: 'ϖ',
  0x77: 'ω',
  0x78: 'ξ',
  0x79: 'ψ',
  0x7a: 'ζ',
  0x7b: '{',
  0x7c: '|',
  0x7d: '}',
  0x7e: '∼',
  0xa0: '€',
  0xa1: 'ϒ',
  0xa2: '′',
  0xa3: '≤',
  0xa4: '⁄',
  0xa5: '∞',
  0xa6: 'ƒ',
  0xa7: '♣',
  0xa8: '♦',
  0xa9: '♥',
  0xaa: '♠',
  0xab: '↔',
  0xac: '←',
  0xad: '↑',
  0xae: '→',
  0xaf: '↓',
  0xb0: '°',
  0xb1: '±',
  0xb2: '″',
  0xb3: '≥',
  0xb4: '×',
  0xb5: '∝',
  0xb6: '∂',
  0xb7: '•',
  0xb8: '÷',
  0xb9: '≠',
  0xba: '≡',
  0xbb: '≈',
  0xbc: '…',
  0xbd: '∣',
  0xbe: '—',
  0xbf: '↵',
  0xc0: 'ℵ',
  0xc1: 'ℑ',
  0xc2: 'ℜ',
  0xc3: '℘',
  0xc4: '⊗',
  0xc5: '⊕',
  0xc6: '∅',
  0xc7: '∩',
  0xc8: '∪',
  0xc9: '⊃',
  0xca: '⊇',
  0xcb: '⊄',
  0xcc: '⊂',
  0xcd: '⊆',
  0xce: '∈',
  0xcf: '∉',
  0xd0: '∠',
  0xd1: '∇',
  0xd2: '®',
  0xd3: '©',
  0xd4: '™',
  0xd5: '∏',
  0xd6: '√',
  0xd7: '⋅',
  0xd8: '¬',
  0xd9: '∧',
  0xda: '∨',
  0xdb: '⇔',
  0xdc: '⇐',
  0xdd: '⇑',
  0xde: '⇒',
  0xdf: '⇓',
  0xe0: '◊',
  0xe1: '⟨',
  0xe2: '®',
  0xe3: '©',
  0xe4: '™',
  0xe5: '∑',
  0xf1: '⟩',
  0xf2: '∫',
};

export const MT_EXTRA_MAP: Record<number, string> = {
  0x22: '⋯',
  0x23: '⋮',
  0x24: '⋱',
  0x28: '⌢',
  0x2b: '+',
  0x2d: '−',
  0x3b: '∠',
  0x3c: '∟',
  0x4c: '∠',
  0x6c: 'ℓ',
  0x6e: '∥',
  0xb0: '°',
};

/** Map a single Symbol font character or PUA codepoint (`0xF020..0xF0FF`) to Unicode. */
export function decodeSymbolFontCode(code: number): string {
  const lowByte = code >= 0xf000 && code <= 0xf0ff ? code & 0xff : code;
  if (lowByte >= 0x30 && lowByte <= 0x39) {
    return String.fromCodePoint(lowByte);
  }
  const mapped = SYMBOL_FONT_MAP[lowByte];
  if (mapped !== undefined) return mapped;
  return code > 0 ? String.fromCodePoint(code) : '';
}

/** Convert a run styled with the Windows `Symbol` font into standard Unicode characters. */
export function decodeSymbolFontString(text: string): string {
  let out = '';
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 0x20 && cp <= 0xff) || (cp >= 0xf020 && cp <= 0xf0ff)) {
      out += decodeSymbolFontCode(cp);
    } else {
      out += ch;
    }
  }
  return out;
}

const SYMBOL_PUA_MATH_MAP: Record<number, string> = {
  0xf02b: '+',
  0xf02d: '−',
  0xf03c: '<',
  0xf03d: '=',
  0xf03e: '>',
  0xf040: '≅',
  0xf044: 'Δ',
  0xf046: 'Φ',
  0xf047: 'Γ',
  0xf051: 'Θ',
  0xf053: 'Σ',
  0xf057: 'Ω',
  0xf05c: '∴',
  0xf05e: '⊥',
  0xf061: 'α',
  0xf062: 'β',
  0xf064: 'δ',
  0xf065: 'ε',
  0xf066: 'φ',
  0xf067: 'γ',
  0xf06a: 'ϕ',
  0xf06c: 'λ',
  0xf06d: 'μ',
  0xf070: 'π',
  0xf071: 'θ',
  0xf072: 'ρ',
  0xf073: 'σ',
  0xf074: 'τ',
  0xf077: 'ω',
  0xf07e: '∼',
  0xf0a2: '′',
  0xf0a3: '≤',
  0xf0a5: '∞',
  0xf0ab: '↔',
  0xf0ac: '←',
  0xf0ae: '→',
  0xf0b0: '°',
  0xf0b1: '±',
  0xf0b2: '″',
  0xf0b3: '≥',
  0xf0b4: '×',
  0xf0b5: '∝',
  0xf0b6: '∂',
  0xf0b8: '÷',
  0xf0b9: '≠',
  0xf0ba: '≡',
  0xf0bb: '≈',
  0xf0c6: '∅',
  0xf0c7: '∩',
  0xf0c8: '∪',
  0xf0c9: '⊃',
  0xf0ca: '⊇',
  0xf0cb: '⊄',
  0xf0cc: '⊂',
  0xf0cd: '⊆',
  0xf0ce: '∈',
  0xf0cf: '∉',
  0xf0d0: '∠',
  0xf0d1: '∇',
  0xf0d5: '∏',
  0xf0d6: '√',
  0xf0d7: '⋅',
  0xf0d9: '∧',
  0xf0da: '∨',
  0xf0db: '⇔',
  0xf0dc: '⇐',
  0xf0de: '⇒',
  0xf0e5: '∑',
  0xf0f2: '∫',
};

/**
 * Normalize unambiguous Windows `Symbol` PUA (`U+F020..U+F0FF`) math and Greek glyphs
 * when pasted directly from Word or PDF, preserving exact 1-to-1 UTF-16 string length.
 * Wingdings/Symbol bullet glyphs (`0xF0B7`, `0xF0A7`, `0xF0FC`, etc.) are intentionally excluded.
 */
export function normalizeSymbolPuaMath(input: string): string {
  if (!/[\uf020-\uf0ff]/.test(input)) return input;
  let out = '';
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]!;
    const cp = input.charCodeAt(i);
    if (
      cp === 0xf071 &&
      !/\S/.test(input.slice(0, i)) &&
      i + 1 < input.length &&
      /\s/.test(input[i + 1]!)
    ) {
      // Preserve leading Wingdings checkbox bullet (`\uf071 選項`)
      out += ch;
      continue;
    }
    const mapped = SYMBOL_PUA_MATH_MAP[cp];
    out += mapped !== undefined ? mapped : ch;
  }
  return out;
}

/** Decode `<w:sym w:font="..." w:char="..."/>` character attributes in Word XML. */
export function decodeWordSymElement(font: string | undefined, charHex: string | undefined): string {
  if (!charHex) return '';
  const code = parseInt(charHex, 16);
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return '';
  const fontLower = (font ?? '').trim().toLowerCase();
  if (fontLower.includes('wingdings') || fontLower.includes('webdings')) {
    return '';
  }
  if (fontLower === 'mt extra') {
    const low = code & 0xff;
    return MT_EXTRA_MAP[low] ?? decodeSymbolFontCode(code);
  }
  if (fontLower === 'symbol') {
    return decodeSymbolFontCode(code);
  }
  if (code >= 0xf020 && code <= 0xf0ff) {
    return SYMBOL_PUA_MATH_MAP[code] ?? (!fontLower ? decodeSymbolFontCode(code) : '');
  }
  return String.fromCodePoint(code);
}

const MATH_UNICODE_EXCEPTIONS: Record<number, string> = {
  0x210e: 'h', // PLANCK CONSTANT (mathematical italic h)
  0x2102: 'C',
  0x210d: 'H',
  0x2115: 'N',
  0x2119: 'P',
  0x211a: 'Q',
  0x211d: 'R',
  0x2124: 'Z',
};

const LOWER_GREEK = 'αβγδεζηθικλμνξοπρςστυφχψω';
const UPPER_GREEK = 'ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΘΣΤΥΦΧΨΩ';

function mapGreekStyledIndex(idx: number, uppercase: boolean): string | null {
  if (idx < 0 || idx > 24) return null;
  const table = uppercase ? UPPER_GREEK : LOWER_GREEK;
  return table[idx] ?? null;
}

/**
 * Normalize Unicode Mathematical Alphanumeric Symbols (`U+1D400..U+1D7FF`) to plain BMP letters/digits
 * so print text displays cleanly without font fallbacks while retaining mathematical semantics.
 */
export function normalizeMathUnicodeAlnum(input: string): string {
  let out = '';
  for (const ch of input) {
    const cp = ch.codePointAt(0)!;
    const exc = MATH_UNICODE_EXCEPTIONS[cp];
    if (exc) {
      out += exc;
      continue;
    }

    // Latin styled blocks (13 styles x 52 chars from 0x1D400..0x1D6A3)
    if (cp >= 0x1d400 && cp <= 0x1d6a3) {
      const offset = cp - 0x1d400;
      const inStyle = offset % 52;
      if (inStyle < 26) {
        out += String.fromCharCode(0x41 + inStyle);
      } else {
        out += String.fromCharCode(0x61 + (inStyle - 26));
      }
      continue;
    }

    // Dotless i / j
    if (cp === 0x1d6a4) {
      out += 'i';
      continue;
    }
    if (cp === 0x1d6a5) {
      out += 'j';
      continue;
    }

    // Mathematical Greek blocks (Bold, Italic, Bold Italic, Sans Bold, Sans Bold Italic)
    if (cp >= 0x1d6a8 && cp <= 0x1d7c9) {
      const block = Math.floor((cp - 0x1d6a8) / 58);
      const inBlock = (cp - 0x1d6a8) % 58;
      if (block < 5) {
        if (inBlock < 25) {
          out += mapGreekStyledIndex(inBlock, true) ?? ch;
          continue;
        }
        if (inBlock >= 26 && inBlock <= 50) {
          out += mapGreekStyledIndex(inBlock - 26, false) ?? ch;
          continue;
        }
      }
    }

    // Mathematical bold/double-struck/sans/monospace digits (0x1D7CE..0x1D7FF)
    if (cp >= 0x1d7ce && cp <= 0x1d7ff) {
      const digit = (cp - 0x1d7ce) % 10;
      out += String.fromCharCode(0x30 + digit);
      continue;
    }

    out += ch;
  }
  return out;
}
