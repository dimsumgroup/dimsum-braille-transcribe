import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CantoneseDictionary,
  LiblouisEngine,
  MixedBrailleTranslator,
  type EnglishBrailleMode,
  type LiblouisModuleFactory,
  unicodeBrailleToAscii,
} from '../src/index.js';

const ASSETS_DIR = path.resolve(import.meta.dirname, '../assets');

describe('Liblouis v3.40.0 WASM & Mixed Cantonese/English Translator', () => {
  const dict = new CantoneseDictionary();
  const louis = new LiblouisEngine();
  let translator: MixedBrailleTranslator;

  beforeAll(async () => {
    dict.loadFromBytes(new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'dimsum_dict.tsv.gz'))));

    const mjsPath = path.join(ASSETS_DIR, 'liblouis', 'liblouis.mjs');
    const wasmBytes = fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'liblouis.wasm'));
    const tablesBytes = fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'english-tables.json.gz'));

    const factoryMod = (await import(mjsPath)) as { default: LiblouisModuleFactory };
    await louis.init(factoryMod.default, { wasmBinary: new Uint8Array(wasmBytes) });
    louis.mountTablesFromBytes(new Uint8Array(tablesBytes));

    translator = new MixedBrailleTranslator(dict, louis);
  });

  it('reports official liblouis v3.40.0 and validates all 6 English/Computer tables', () => {
    expect(louis.getVersion()).toBe('3.40.0');
    expect(louis.getTablesVersion()).toBe('3.40.0');
    for (const tbl of [
      'en-ueb-g1.ctb',
      'en-ueb-g2.ctb',
      'en-us-g1.ctb',
      'en-us-g2.ctb',
      'en-us-comp6.ctb',
      'en-us-comp8.ctb',
    ]) {
      expect(louis.checkTable(tbl)).toBe(true);
    }
  });

  it('round-trips English sentences cleanly across UEB G1/G2, US G1/G2, Comp6 and Comp8', () => {
    const sample = 'Hello World 2026!';
    const modes: EnglishBrailleMode[] = ['ueb-g1', 'ueb-g2', 'us-g1', 'us-g2', 'comp6', 'comp8'];
    for (const mode of modes) {
      const brl = louis.translate(sample, mode);
      expect(brl.length).toBeGreaterThan(0);
      const back = louis.backTranslate(brl, mode);
      expect(back).toBe(sample);
    }
    // Verify UEB Grade 2 actually contracts "World" (shorter than Grade 1)
    expect(louis.translate('Hello World', 'ueb-g2').length).toBeLessThan(
      louis.translate('Hello World', 'ueb-g1').length,
    );
  });

  it('supports runtime hot-reloading of English tables without restarting WASM', () => {
    const tablesBytes = fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'english-tables.json.gz'));
    const bundle = louis.mountTablesFromBytes(new Uint8Array(tablesBytes));
    expect(bundle.liblouisVersion).toBe('3.40.0');
    expect(louis.translate('Braille', 'ueb-g2')).toBe('⠠⠃⠗⠇');
  });

  it('translates mixed Cantonese + English paragraphs with clean spacing boundaries', () => {
    const tokens = translator.translateParagraphForward(
      '點心點譯工具支援 Windows 和 macOS。',
      { mode: 'C', englishSubMode: 'ueb-g2' },
    );

    const ascii = tokens.map((t) => unicodeBrailleToAscii(t.braille, false)).join('');
    // Verify Chinese parts + space + English parts + space + Chinese + period
    expect(ascii).toContain('t6as_'); // 點心
    expect(ascii).toContain(" wo'"); // 和 preceded by blank
    expect(ascii.endsWith('=')).toBe(true); // 。 at end of paragraph without trailing space

    // Verify locked phrases are preserved on re-translation (F12 behavior)
    const lockedPara = {
      id: 'p_test',
      align: 'left' as const,
      phrases: tokens.map((t, idx) =>
        idx === 0 ? { ...t, braille: '⠉⠥⠎⠞⠕⠍', locked: true } : t,
      ),
    };
    const retranslated = translator.retranslateParagraphRespectingLocks(lockedPara, {
      mode: 'C',
      englishSubMode: 'ueb-g2',
    });
    expect(retranslated.phrases[0]!.braille).toBe('⠉⠥⠎⠞⠕⠍');
    expect(retranslated.phrases[0]!.locked).toBe(true);
  });

  it('always preserves exact verbatim print text (never mutates spaces or full-width chars during typing/IME)', () => {
    const samples = [
      'Hello ',
      'Hello  ',
      '   Hello',
      'Hello 香港',
      'Hello  香港',
      'Hello，香港',
      'Hello ，香港',
      '點心 Windows ',
      '點心  Windows  和 macOS ',
      '點心 １２３ ＡＢＣ',
      '元朗安寧路 123 號',
      'ㄅㄆㄇㄉ',
      '   ',
    ];

    for (const sample of samples) {
      const tokens = translator.translateParagraphForward(sample, {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        fullWidthToHalfWidth: true,
      });
      expect(tokens.map((t) => t.text).join('')).toBe(sample);
    }

    // Pure English mode also preserves verbatim print text even with fullWidthToHalfWidth enabled
    const enTokens = translator.translateParagraphForward('ＡＢＣ １２３ ', {
      mode: 'ueb-g2',
      englishSubMode: 'ueb-g2',
      fullWidthToHalfWidth: true,
    });
    expect(enTokens.map((t) => t.text).join('')).toBe('ＡＢＣ １２３ ');
    expect(enTokens.map((t) => t.braille).join('')).toContain('⠼⠁⠃⠉');
  });

  it('grows the liblouis output buffer dynamically instead of silently truncating long CJK/emoji expansions', () => {
    const longEmoji = '😀'.repeat(80);
    const shortEmojiBrl = louis.translate('😀', 'ueb-g2');
    const longEmojiBrl = louis.translate(longEmoji, 'ueb-g2');
    expect(longEmojiBrl.length).toBeGreaterThanOrEqual(shortEmojiBrl.length * 40);

    const longCjk = '點'.repeat(80);
    const shortCjkBrl = louis.translate('點', 'ueb-g2');
    const longCjkBrl = louis.translate(longCjk, 'ueb-g2');
    expect(longCjkBrl.length).toBeGreaterThanOrEqual(shortCjkBrl.length * 40);
  });
});
