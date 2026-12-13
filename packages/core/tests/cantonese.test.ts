import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  asciiToUnicodeBraille,
  CantoneseDictionary,
  lookupReverseCandidates,
  translateCantoneseReverse,
  translateCantoneseSegment,
  unicodeBrailleToAscii,
} from '../src/index.js';

const ASSETS_DIR = path.resolve(import.meta.dirname, '../assets');

describe('Cantonese Braille Forward & Reverse Engine', () => {
  const dict = new CantoneseDictionary();

  beforeAll(() => {
    const bytes = fs.readFileSync(path.join(ASSETS_DIR, 'dimsum_dict.tsv.gz'));
    dict.loadFromBytes(new Uint8Array(bytes));
  });

  it('loads the cleaned 235k-entry Dimsum dictionary with no # shortcuts or PUA chars', () => {
    const stats = dict.getStats();
    expect(stats.entryCount).toBeGreaterThan(230_000);
    expect(stats.uniqueSingleChars).toBeGreaterThan(23_500);
    // Verify # shortcuts were removed so common chars map to real Cantonese readings
    expect(dict.lookupBestForward('我')?.syllables).toEqual(['go,']);
    expect(dict.lookupBestForward('的')?.syllables).toEqual(['tr']);
    expect(dict.lookupBestForward('是')?.syllables).toEqual(['si1']);
    expect(dict.lookupBestForward('銀')?.syllables).toEqual(["g$'"]);
  });

  it('disambiguates Cantonese polyphonic words accurately', () => {
    const toAscii = (s: string) =>
      translateCantoneseSegment(s, dict)
        .map((p) => unicodeBrailleToAscii(p.braille, false))
        .join('');

    expect(toAscii('銀行')).toBe("g$'h;'");
    expect(toAscii('行動')).toBe("hg't81");
    expect(toAscii('行街')).toBe("hc'k+");
    expect(toAscii('音樂')).toBe("j_g]'");
    expect(toAscii('快樂')).toBe("f+@l]'");
    expect(toAscii('長大')).toBe('c3at+1');
    expect(toAscii('長短')).toBe("x3't2a");
    expect(toAscii('參加')).toBe('x>kb');
    expect(toAscii('人參')).toBe("j$'s_");
    expect(toAscii('便宜')).toBe("&4'i'");
    expect(toAscii('方便')).toBe('f;p41');
  });

  it('ALWAYS inserts a blank cell after 1-cell zero-initial Chinese characters while preserving cellsPerChar', () => {
    const tokensStreet = translateCantoneseSegment('元朗安寧路', dict);
    expect(tokensStreet).toHaveLength(1);
    expect(unicodeBrailleToAscii(tokensStreet[0]!.braille, false)).toBe("2'l;,n n0'lv1");
    // 元(2) 朗(3) 安(1+1blank=2) 寧(3) 路(3)
    expect(tokensStreet[0]!.cellsPerChar).toEqual([2, 3, 2, 3, 3]);

    const tokensLane = translateCantoneseSegment('新屋嶺第一巷', dict);
    expect(unicodeBrailleToAscii(tokensLane[0]!.braille, false)).toBe('s$q l0,t%1j9h;1');
    // 新(2) 屋(1+1blank=2) 嶺(3) 第(3) 一(2) 巷(3)
    expect(tokensLane[0]!.cellsPerChar).toEqual([2, 2, 3, 3, 2, 3]);

    const toAscii = (s: string) =>
      translateCantoneseSegment(s, dict)
        .map((p) => unicodeBrailleToAscii(p.braille, false))
        .join('');

    expect(toAscii('安全')).toBe("n x2'");
    expect(toAscii('平安')).toBe("&0'n ");
    expect(toAscii('醫院')).toBe('i 2a');
    expect(toAscii('依賴')).toBe('i l+1');
    expect(toAscii('至於')).toBe('ci@? ');
  });

  it('supports HK Cantonese colloquial chars, curated zh-hk additions, and fixes bullet symbol', () => {
    const toAscii = (s: string) =>
      translateCantoneseSegment(s, dict)
        .map((p) => unicodeBrailleToAscii(p.braille, false))
        .join('');

    expect(toAscii('嚤')).toBe('mo');
    expect(toAscii('膥')).toBe('xs');
    expect(toAscii('裇')).toBe('sx');
    expect(toAscii('鈪')).toBe('gk"');
    expect(toAscii('•點心')).toBe('_4 t6as_');
    expect(toAscii('星凱·堤岸')).toBe("s0h<a;2)%'gn1");
    expect(toAscii('後腦杓')).toBe('h*1nv,s["');
  });

  it('reverse-translates Cantonese Braille back to Traditional Chinese with homophone candidates', () => {
    // 點心粵語點字
    const brl = asciiToUnicodeBraille("t6as_('?,t6aci1");
    const rev = translateCantoneseReverse(brl, dict);
    expect(rev.text).toBe('點心粵語點字');

    // 元朗安寧路 (with zero-initial blank cell after 安)
    const streetBrl = asciiToUnicodeBraille("2'l;,n n0'lv1");
    const streetRev = translateCantoneseReverse(streetBrl, dict);
    expect(streetRev.text).toBe('元朗安寧路');

    // 香港
    const hkBrl = asciiToUnicodeBraille('h3k;a');
    expect(translateCantoneseReverse(hkBrl, dict).text).toBe('香港');

    // Candidate lookup for `ci1` (字 / 自 / 治 / 事 ...)
    const cands = lookupReverseCandidates(asciiToUnicodeBraille('ci1'), dict, 10);
    expect(cands.length).toBeGreaterThan(1);
    expect(cands.map((c) => c.word)).toContain('字');
  });

  it('prioritizes document custom dict > user custom dict > base dict', () => {
    dict.setUserCustomEntries([{ word: '點心', braille: 't6a s_' }]);
    dict.setDocumentCustomEntries([{ word: '廣東話', braille: 'q;a t8 wba' }]);

    const tokens = translateCantoneseSegment('廣東話', dict);
    expect(unicodeBrailleToAscii(tokens[0]!.braille, false)).toBe('q;at8wba');

    // Clean up custom entries
    dict.setDocumentCustomEntries([]);
    dict.setUserCustomEntries([]);
  });

  it('round-trips enumeration commas (、), preserves spaces on reverse, handles prefixed estate middle-dot, and validates astral/blank custom dict entries', () => {
    // Reverse enumeration comma (^) immediately after syllable
    const enumBrl = translateCantoneseSegment('春、夏、秋、冬', dict)
      .map((p) => p.braille)
      .join('');
    const enumRev = translateCantoneseReverse(enumBrl, dict);
    expect(enumRev.text).toContain('、');
    expect(enumRev.text.split('、')).toHaveLength(4);

    // Reverse translation preserves spaces cleanly
    const spacedBrl = `${asciiToUnicodeBraille('h3k;a')}⠀${asciiToUnicodeBraille('t6as_')}`;
    const spacedRev = translateCantoneseReverse(spacedBrl, dict);
    expect(spacedRev.text).toBe('香港 點心');

    // Middle-dot estate name preceded by normal Chinese verb
    const estateTokens = translateCantoneseSegment('住在尚·珒溋', dict);
    const estateAscii = estateTokens.map((p) => unicodeBrailleToAscii(p.braille, false)).join('');
    expect(estateAscii).toContain(';2');
    expect(estateTokens.map((p) => p.text).join('')).toBe('住在尚·珒溋');

    // Astral CJK (Ext-B) custom entry uses code-point length; blank-only custom Braille is ignored;
    // pasted Unicode Braille with internal blank cell is preserved
    dict.setUserCustomEntries([
      { word: '𢲷痕', braille: '⠞⠖⠁ ⠎⠸' },
      { word: '香港', braille: '⠀⠀⠀' },
    ]);
    const astralToks = translateCantoneseSegment('𢲷痕', dict);
    expect(astralToks[0]!.braille).toBe('⠞⠖⠁⠎⠸');
    // Blank-only override for 香港 must be ignored (base reading preserved)
    expect(unicodeBrailleToAscii(translateCantoneseSegment('香港', dict)[0]!.braille, false)).toBe('h3k;a');
    dict.setUserCustomEntries([]);
  });
});
