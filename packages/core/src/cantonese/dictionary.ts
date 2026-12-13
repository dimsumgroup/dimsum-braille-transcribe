/**
 * Dimsum Cantonese Braille Dictionary (Forward & Reverse Indexed + Custom Dictionary Overlay).
 *
 * Loads the cleaned 235,172-entry rank-ordered dictionary (`dimsum_dict.tsv.gz`),
 * supports dynamic runtime reloading (for Web auto-updates and Desktop user-approved updates),
 * and merges user/document custom dictionary entries with highest priority.
 */

import { gunzipSync } from 'fflate';
import { isUnicodeBrailleChar, unicodeBrailleToAscii } from '../braille/encoding.js';

export interface LexiconEntry {
  word: string;
  syllables: string[];
  /** Lower rank = higher priority (custom entries have negative ranks). */
  rank: number;
  source: 'base' | 'user' | 'document';
}

export interface CustomDictEntry {
  word: string;
  /** Space-separated NABCC syllables OR Unicode Braille (space-separated or compact). */
  braille: string;
  note?: string;
}

export interface DictionaryStats {
  entryCount: number;
  uniqueWords: number;
  uniqueSingleChars: number;
  uniqueSyllables: number;
  maxWordLength: number;
  customCount: number;
}

export class CantoneseDictionary {
  private baseForward = new Map<string, LexiconEntry[]>();
  private baseReverse = new Map<string, LexiconEntry[]>();
  private baseKnownSyllables = new Set<string>();
  private baseMaxWordLen = 1;
  private baseEntryCount = 0;
  private baseSingleCharCount = 0;

  private userCustom: CustomDictEntry[] = [];
  private docCustom: CustomDictEntry[] = [];

  private customForward = new Map<string, LexiconEntry[]>();
  private customReverse = new Map<string, LexiconEntry[]>();
  private customSyllables = new Set<string>();
  private customMaxWordLen = 1;

  /** Load dictionary from a gzipped or plain UTF-8 TSV Uint8Array. */
  loadFromBytes(bytes: Uint8Array): void {
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const rawBytes = isGzip ? gunzipSync(bytes) : bytes;
    const text = new TextDecoder('utf-8').decode(rawBytes);
    this.loadFromTsv(text);
  }

  /** Load dictionary from plain TSV text (`word<TAB>syl1 syl2 ...`, rank-ordered). */
  loadFromTsv(tsv: string): void {
    const forward = new Map<string, LexiconEntry[]>();
    const reverse = new Map<string, LexiconEntry[]>();
    const knownSyllables = new Set<string>();
    const singleChars = new Set<string>();
    let maxWordLen = 1;
    let entryCount = 0;

    const lines = tsv.split(/\r?\n/);
    for (let rank = 0; rank < lines.length; rank++) {
      const line = lines[rank]!;
      if (!line) continue;
      const tabIdx = line.indexOf('\t');
      if (tabIdx <= 0) continue;

      const word = line.slice(0, tabIdx);
      const code = line.slice(tabIdx + 1).trim();
      if (!code) continue;

      const syllables = code.split(' ');
      const entry: LexiconEntry = { word, syllables, rank, source: 'base' };
      entryCount++;

      const charLen = Array.from(word).length;
      if (charLen > maxWordLen) maxWordLen = charLen;
      if (charLen === 1) singleChars.add(word);

      let fList = forward.get(word);
      if (!fList) {
        fList = [];
        forward.set(word, fList);
      }
      fList.push(entry);

      const revKey = syllables.join(' ');
      let rList = reverse.get(revKey);
      if (!rList) {
        rList = [];
        reverse.set(revKey, rList);
      }
      rList.push(entry);

      for (const s of syllables) {
        knownSyllables.add(s);
      }
    }

    this.baseForward = forward;
    this.baseReverse = reverse;
    this.baseKnownSyllables = knownSyllables;
    this.baseMaxWordLen = maxWordLen;
    this.baseEntryCount = entryCount;
    this.baseSingleCharCount = singleChars.size;
  }

  /** Replace user-level custom dictionary entries (preserved across table updates). */
  setUserCustomEntries(entries: CustomDictEntry[]): void {
    this.userCustom = [...entries];
    this.rebuildCustomIndex();
  }

  /** Replace document-level custom dictionary entries (embedded inside `.bxb`). */
  setDocumentCustomEntries(entries: CustomDictEntry[]): void {
    this.docCustom = [...entries];
    this.rebuildCustomIndex();
  }

  getUserCustomEntries(): CustomDictEntry[] {
    return [...this.userCustom];
  }

  getDocumentCustomEntries(): CustomDictEntry[] {
    return [...this.docCustom];
  }

  private normalizeCustomBrailleToSyllables(word: string, rawBraille: string): string[] {
    const trimmed = rawBraille.trim();
    if (!trimmed) return [];

    // Convert Unicode Braille to lowercase NABCC ASCII if needed
    const hasUnicodeBraille = Array.from(trimmed).some((ch) => isUnicodeBrailleChar(ch));
    const ascii = hasUnicodeBraille ? unicodeBrailleToAscii(trimmed, false) : trimmed.toLowerCase();

    // Reject blank-only Braille input (e.g. '⠀' -> ' ')
    const compact = ascii.replace(/\s+/g, '');
    if (!compact) return [];

    const charLen = Array.from(word).length;

    // If space-separated syllables already match code-point count, use directly!
    const parts = ascii.split(/\s+/).filter(Boolean);
    if (parts.length === charLen) {
      return parts;
    }

    // If single character (including astral CJK Ext-B+), entire non-space string is its syllable
    if (charLen === 1) {
      return [compact];
    }

    // For multi-char pasted Unicode Braille containing mandatory zero-initial blank cells (e.g. `⠝⠀⠝⠴⠄⠇⠧⠂`),
    // preserve single internal spaces rather than stripping them.
    if (hasUnicodeBraille && /\s/.test(ascii.trim())) {
      return [ascii.trim().replace(/\s+/g, ' ')];
    }

    // Otherwise keep as a single phrase token (exact custom override)
    return [compact];
  }

  private rebuildCustomIndex(): void {
    const forward = new Map<string, LexiconEntry[]>();
    const reverse = new Map<string, LexiconEntry[]>();
    const syls = new Set<string>();
    let maxLen = 1;

    // Document custom entries take highest priority (-2,000,000), then user custom (-1,000,000)
    const layers: Array<{ list: CustomDictEntry[]; baseRank: number; source: 'document' | 'user' }> = [
      { list: this.docCustom, baseRank: -2_000_000, source: 'document' },
      { list: this.userCustom, baseRank: -1_000_000, source: 'user' },
    ];

    for (const { list, baseRank, source } of layers) {
      for (let i = 0; i < list.length; i++) {
        const item = list[i]!;
        const word = item.word.trim();
        if (!word) continue;
        const syllables = this.normalizeCustomBrailleToSyllables(word, item.braille);
        if (syllables.length === 0) continue;

        const entry: LexiconEntry = { word, syllables, rank: baseRank + i, source };
        const charLen = Array.from(word).length;
        if (charLen > maxLen) maxLen = charLen;

        let fList = forward.get(word);
        if (!fList) {
          fList = [];
          forward.set(word, fList);
        }
        fList.push(entry);

        const revKey = syllables.join(' ');
        let rList = reverse.get(revKey);
        if (!rList) {
          rList = [];
          reverse.set(revKey, rList);
        }
        rList.push(entry);

        for (const s of syllables) syls.add(s);
      }
    }

    this.customForward = forward;
    this.customReverse = reverse;
    this.customSyllables = syls;
    this.customMaxWordLen = maxLen;
  }

  get maxWordLength(): number {
    return Math.max(this.baseMaxWordLen, this.customMaxWordLen);
  }

  get isLoaded(): boolean {
    return this.baseEntryCount > 0 || this.customForward.size > 0;
  }

  hasKnownSyllable(syl: string): boolean {
    return this.customSyllables.has(syl) || this.baseKnownSyllables.has(syl);
  }

  getKnownSyllablesSet(): ReadonlySet<string> {
    if (this.customSyllables.size === 0) return this.baseKnownSyllables;
    const merged = new Set<string>(this.baseKnownSyllables);
    for (const s of this.customSyllables) merged.add(s);
    return merged;
  }

  /** Lookup all forward candidates for a word, custom entries first, then base entries by rank. */
  lookupForward(word: string): LexiconEntry[] {
    const c = this.customForward.get(word);
    const b = this.baseForward.get(word);
    if (c && b) return [...c, ...b];
    if (c) return c;
    if (b) return b;
    return [];
  }

  /** Lookup top forward reading for a word (custom entries win unconditionally). */
  lookupBestForward(word: string): LexiconEntry | undefined {
    const c = this.customForward.get(word);
    if (c && c.length > 0) return c[0];
    const b = this.baseForward.get(word);
    if (b && b.length > 0) return b[0];
    return undefined;
  }

  /** Lookup all reverse candidates for a space-separated syllable sequence (`"t6a s_"` -> `點心`). */
  lookupReverse(syllableKey: string): LexiconEntry[] {
    const c = this.customReverse.get(syllableKey);
    const b = this.baseReverse.get(syllableKey);
    if (c && b) return [...c, ...b];
    if (c) return c;
    if (b) return b;
    return [];
  }

  getStats(): DictionaryStats {
    return {
      entryCount: this.baseEntryCount,
      uniqueWords: this.baseForward.size,
      uniqueSingleChars: this.baseSingleCharCount,
      uniqueSyllables: this.baseKnownSyllables.size,
      maxWordLength: this.maxWordLength,
      customCount: this.userCustom.length + this.docCustom.length,
    };
  }
}
