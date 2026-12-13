import fs from 'node:fs';
import path from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CantoneseDictionary,
  LiblouisEngine,
  MathCatEngine,
  MixedBrailleTranslator,
  createEmptyDocument,
  decodeBxb,
  decodeXmlEntities,
  encodeBxb,
  extractParagraphsFromDocx,
  extractRichDocx,
  linearMathToMathml,
  mtefBytesToMath,
  normalizeSymbolPuaMath,
  oleObjectToMath,
  ommlXmlToMath,
  splitTextIntoMathRuns,
  type LiblouisModuleFactory,
  type MathCatModuleFactory,
} from '../src/index.js';

const ASSETS_DIR = path.resolve(import.meta.dirname, '../assets');

const VERIFIED_SAMPLES: Array<{ id: string; methodC: string; unicodeBraille: string }> = [
  {
    id: '01',
    methodC: '3. 圖中所示為 y = -2x^2 - 5x + k 的圖像。',
    unicodeBraille: '⠼⠉⠲⠀⠾⠧⠄⠉⠦⠎⠕⠁⠎⠊⠂⠺⠩⠄⠀⠰⠽⠀⠐⠶⠀⠐⠤⠼⠃⠭⠔⠼⠃⠐⠤⠼⠑⠭⠐⠖⠅⠀⠞⠗⠾⠧⠄⠉⠒⠂⠿',
  },
  {
    id: '02',
    methodC: '1. 化簡 \\frac{1}{(p^2q)^3(pq^4)^{-2}}，並以正指數表示答案。',
    unicodeBraille: '⠼⠁⠲⠀⠋⠃⠈⠅⠘⠁⠀⠰⠷⠼⠁⠨⠌⠐⠣⠏⠔⠼⠃⠟⠐⠜⠔⠼⠉⠐⠣⠏⠟⠔⠼⠙⠐⠜⠔⠣⠐⠤⠼⠃⠜⠾⠤⠏⠴⠂⠊⠠⠉⠴⠉⠊⠁⠎⠧⠈⠏⠽⠁⠎⠊⠂⠞⠏⠐⠝⠈⠿',
  },
  {
    id: '03',
    methodC: '2. 令 v 成為公式 1/u + 2/v = 3/f 的主項。',
    unicodeBraille: '⠼⠃⠲⠀⠇⠴⠂⠀⠰⠧⠀⠎⠴⠄⠺⠩⠄⠅⠦⠎⠗⠀⠰⠷⠼⠁⠨⠌⠥⠾⠐⠖⠷⠼⠃⠨⠌⠧⠾⠀⠐⠶⠀⠰⠷⠼⠉⠨⠌⠋⠾⠀⠞⠗⠉⠹⠁⠓⠰⠂⠿',
  },
  {
    id: '04',
    methodC: '(a) m^2 + 3mn - 28n^2，',
    unicodeBraille: '⠐⠣⠁⠐⠜⠀⠍⠰⠔⠼⠃⠐⠖⠼⠉⠍⠝⠐⠤⠼⠃⠓⠝⠔⠼⠃⠤',
  },
  {
    id: '05',
    methodC: '4. (a) 求能滿足 2 - 6(y + 2) > 1 或 -2y - 10 ≥ y/2 的 y 值的範圍。',
    unicodeBraille: '⠼⠙⠲⠀⠐⠣⠁⠐⠜⠀⠗⠡⠄⠝⠛⠄⠍⠮⠠⠉⠟⠀⠼⠃⠐⠤⠼⠋⠐⠣⠽⠐⠖⠼⠃⠐⠜⠀⠈⠜⠀⠼⠁⠀⠺⠅⠄⠀⠐⠤⠼⠃⠽⠐⠤⠼⠁⠚⠀⠸⠈⠜⠀⠰⠷⠽⠨⠌⠼⠃⠾⠀⠞⠗⠀⠰⠽⠀⠉⠗⠄⠞⠗⠋⠘⠂⠺⠩⠄⠿',
  },
  {
    id: '06',
    methodC: '8. 已知 AC⊥DE 及 AC 為 ∠DAE 的角平分線。(a) 證明 △AFD ≅ △AFE。',
    unicodeBraille: '⠼⠓⠲⠀⠊⠠⠉⠊⠀⠰⠠⠠⠁⠉⠀⠼⠤⠀⠠⠠⠙⠑⠀⠗⠢⠄⠀⠰⠠⠠⠁⠉⠀⠺⠩⠄⠀⠸⠪⠠⠠⠙⠁⠑⠀⠞⠗⠅⠻⠐⠯⠴⠄⠋⠫⠎⠲⠈⠿⠀⠐⠣⠁⠐⠜⠀⠉⠴⠈⠍⠴⠄⠀⠰⠫⠼⠉⠱⠠⠠⠁⠋⠙⠀⠐⠸⠔⠀⠰⠫⠼⠉⠱⠠⠠⠁⠋⠑⠿',
  },
  {
    id: '07',
    methodC: '概率相等於 7/12。',
    unicodeBraille: '⠗⠣⠈⠇⠭⠄⠎⠒⠞⠛⠁⠹⠀⠼⠛⠌⠁⠃⠿',
  },
  {
    id: '08',
    methodC: '求 m 的最小值使得 log_9(P(1)P(2)...P(m)) < -100。',
    unicodeBraille: '⠗⠡⠄⠀⠰⠍⠀⠞⠗⠉⠚⠈⠎⠽⠁⠉⠗⠄⠎⠊⠁⠞⠨⠀⠇⠕⠛⠰⠢⠼⠊⠐⠣⠠⠏⠐⠣⠼⠁⠐⠜⠠⠏⠐⠣⠼⠃⠐⠜⠲⠲⠲⠠⠏⠐⠣⠍⠐⠜⠐⠜⠀⠈⠣⠀⠐⠤⠼⠁⠚⠚⠿',
  },
  {
    id: '09',
    methodC: '已知 ∠ABD = 35°。已知四面體 ABCD 的體積為 45 cm^3。',
    unicodeBraille: '⠊⠠⠉⠊⠀⠸⠪⠠⠠⠁⠃⠙⠀⠐⠶⠀⠼⠉⠑⠘⠚⠿⠀⠊⠠⠉⠊⠎⠓⠈⠍⠲⠂⠾⠩⠁⠀⠠⠠⠁⠃⠉⠙⠀⠞⠗⠾⠩⠁⠉⠗⠺⠩⠄⠀⠼⠙⠑⠀⠉⠍⠰⠔⠼⠉⠿',
  },
  {
    id: '10',
    methodC: '將 P 的軌跡記為 Γ。求 Γ 的方程。',
    unicodeBraille: '⠉⠒⠀⠰⠠⠏⠀⠞⠗⠟⠩⠁⠉⠗⠅⠓⠈⠺⠩⠄⠀⠠⠨⠛⠿⠀⠗⠡⠄⠀⠠⠨⠛⠀⠞⠗⠋⠰⠭⠴⠄⠿',
  },
  {
    id: '11',
    methodC: '(a) 2x^2 + 8x + 1 = 0',
    unicodeBraille: '⠐⠣⠁⠐⠜⠀⠼⠃⠭⠔⠼⠃⠐⠖⠼⠓⠭⠐⠖⠼⠁⠀⠐⠶⠀⠼⠚',
  },
  {
    id: '12',
    methodC: '4. 已知 f(x) = √(\\frac{x}{4x+5})，其中 x > 0。求 (b) f(20/9)。',
    unicodeBraille: '⠼⠙⠲⠀⠊⠠⠉⠊⠀⠋⠐⠣⠭⠐⠜⠀⠐⠶⠀⠰⠰⠩⠷⠭⠨⠌⠼⠙⠭⠐⠖⠼⠑⠾⠬⠤⠗⠓⠄⠉⠦⠀⠰⠭⠀⠈⠜⠀⠼⠚⠿⠀⠗⠡⠄⠀⠐⠣⠰⠃⠐⠜⠀⠋⠐⠣⠼⠃⠚⠌⠊⠐⠜⠿',
  },
  {
    id: '13',
    methodC: '(a) \\frac{x^2-1}{x+2} × \\frac{3x+6}{x+1}；(b) \\frac{1}{x-5} + \\frac{1}{x^2-3x-10}',
    unicodeBraille: '⠐⠣⠁⠐⠜⠀⠰⠰⠷⠭⠔⠼⠃⠐⠤⠼⠁⠨⠌⠭⠐⠖⠼⠃⠾⠐⠦⠷⠼⠉⠭⠐⠖⠼⠋⠨⠌⠭⠐⠖⠼⠁⠾⠢⠀⠐⠣⠰⠃⠐⠜⠀⠰⠷⠼⠁⠨⠌⠭⠐⠤⠼⠑⠾⠐⠖⠷⠼⠁⠨⠌⠭⠔⠼⠃⠐⠤⠼⠉⠭⠐⠤⠼⠁⠚⠾',
  },
  {
    id: '14',
    methodC: '直線 L_1 : x + hy - 11 = 0；若 α 和 β 是 3x^2 + 5x + 7 = 0 的根，其根為 3 - 2α 和 3 - 2β。',
    unicodeBraille: '⠉⠗⠄⠎⠲⠈⠀⠠⠇⠰⠢⠼⠁⠒⠀⠭⠐⠖⠓⠽⠐⠤⠼⠁⠁⠀⠐⠶⠀⠼⠚⠢⠀⠚⠪⠄⠀⠨⠁⠀⠺⠕⠄⠀⠨⠃⠀⠎⠊⠂⠀⠼⠉⠭⠔⠼⠃⠐⠖⠼⠑⠭⠐⠖⠼⠛⠀⠐⠶⠀⠼⠚⠀⠞⠗⠅⠫⠤⠗⠓⠄⠅⠫⠺⠩⠄⠀⠼⠉⠐⠤⠼⠃⠨⠁⠀⠺⠕⠄⠀⠼⠉⠐⠤⠼⠃⠨⠃⠿',
  },
  {
    id: '15',
    methodC: '10. (a) 試以 a + bi 的形式表示複數 \\frac{1}{1+i}。(b) 根是 \\frac{4}{1+i} 和 \\frac{4}{1-i}。',
    unicodeBraille: '⠼⠁⠚⠲⠀⠐⠣⠁⠐⠜⠀⠎⠊⠈⠊⠠⠀⠁⠐⠖⠃⠊⠀⠞⠗⠚⠴⠄⠎⠗⠏⠽⠁⠎⠊⠂⠋⠟⠎⠧⠈⠀⠰⠷⠼⠁⠨⠌⠼⠁⠐⠖⠊⠾⠿⠀⠐⠣⠰⠃⠐⠜⠀⠅⠫⠎⠊⠂⠀⠰⠷⠼⠙⠨⠌⠼⠁⠐⠖⠊⠾⠀⠺⠕⠄⠀⠰⠷⠼⠙⠨⠌⠼⠁⠐⠤⠊⠾⠿',
  },
];

function wrapEquationNativeInCfb(mtefPayload: Uint8Array): Uint8Array {
  const buf = new Uint8Array(2048);
  const view = new DataView(buf.buffer);
  const sig = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  for (let i = 0; i < sig.length; i++) buf[i] = sig[i]!;
  view.setUint16(30, 9, true); // sectorSize = 512
  view.setUint16(32, 6, true); // miniSectorSize = 64
  view.setUint32(44, 1, true); // numFatSectors = 1
  view.setUint32(48, 1, true); // firstDirSector = 1
  view.setUint32(56, 0, true); // miniStreamCutoff = 0 (always regular chain)
  view.setUint32(60, 0xfffffffe, true);
  view.setUint32(68, 0xfffffffe, true);
  view.setUint32(72, 0, true);
  view.setUint32(76, 0, true); // DIFAT[0] = FAT sector 0

  // FAT sector 0 (offset 512)
  view.setUint32(512 + 0, 0xfffffffd, true); // FATSECT
  view.setUint32(512 + 4, 0xfffffffe, true); // Dir sector end
  view.setUint32(512 + 8, 0xfffffffe, true); // Stream sector end

  // Directory sector 1 (offset 1024): entry 0 = Root, entry 1 (1152) = "Equation Native"
  const rootName = 'Root Entry';
  for (let i = 0; i < rootName.length; i++) {
    view.setUint16(1024 + i * 2, rootName.charCodeAt(i), true);
  }
  view.setUint16(1024 + 64, (rootName.length + 1) * 2, true);
  buf[1024 + 66] = 5;

  const eqName = 'Equation Native';
  for (let i = 0; i < eqName.length; i++) {
    view.setUint16(1152 + i * 2, eqName.charCodeAt(i), true);
  }
  view.setUint16(1152 + 64, (eqName.length + 1) * 2, true);
  buf[1152 + 66] = 2; // stream
  view.setUint32(1152 + 116, 2, true); // start sector = 2
  view.setUint32(1152 + 120, 28 + mtefPayload.length, true); // streamSize

  // Stream sector 2 (offset 1536): EQNOLEFILEHDR (28 bytes) + MTEF bytes
  const streamOff = 1536;
  view.setUint16(streamOff + 0, 28, true); // cbHdr = 28
  view.setUint32(streamOff + 8, mtefPayload.length, true); // cbObj
  buf.set(mtefPayload, streamOff + 28);
  return buf;
}

describe('UEB Math Engine (MathCAT v0.7.8 WASM), OMML, MTEF & HK Exam Pipeline', () => {
  const dict = new CantoneseDictionary();
  const louis = new LiblouisEngine();
  const math = new MathCatEngine();
  let translator: MixedBrailleTranslator;

  beforeAll(async () => {
    dict.loadFromBytes(new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'dimsum_dict.tsv.gz'))));

    const louisMjs = path.join(ASSETS_DIR, 'liblouis', 'liblouis.mjs');
    const louisWasm = fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'liblouis.wasm'));
    const tablesBytes = fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'english-tables.json.gz'));
    const louisMod = (await import(louisMjs)) as { default: LiblouisModuleFactory };
    await louis.init(louisMod.default, { wasmBinary: new Uint8Array(louisWasm) });
    louis.mountTablesFromBytes(new Uint8Array(tablesBytes));

    const mathMjs = path.join(ASSETS_DIR, 'mathcat', 'mathcat.mjs');
    const mathWasm = fs.readFileSync(path.join(ASSETS_DIR, 'mathcat', 'mathcat.wasm'));
    const mathMod = (await import(mathMjs)) as { default: MathCatModuleFactory };
    await math.init(mathMod.default, { wasmBinary: new Uint8Array(mathWasm) });

    translator = new MixedBrailleTranslator(dict, louis, math);
  });

  it('initializes MathCAT v0.7.8 WASM, supports Grade 1/2, and recovers after malformed MathML', () => {
    expect(math.isReady).toBe(true);
    expect(math.getVersion()).toBe('0.7.8');

    const g2 = math.translateMathML('<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>', {
      uebGrade: 2,
    });
    expect(g2).toBe('⠼⠁⠌⠃');

    const g1 = math.translateMathML(
      '<math><mi>f</mi><mrow><mo>(</mo><mfrac><mn>20</mn><mn>9</mn></mfrac><mo>)</mo></mrow></math>',
      { uebGrade: 1 },
    );
    expect(g1).toBe('⠋⠐⠣⠼⠃⠚⠌⠊⠐⠜');

    expect(() => math.translateMathML('<math><mrow></math>')).toThrow();
    expect(math.translateMathML('<math><mi>x</mi><mo>+</mo><mn>1</mn></math>')).toBe('⠭⠐⠖⠼⠁');
  });

  it('matches all 15 teacher-verified HK secondary exam UEB Math samples byte-for-byte', () => {
    for (const sample of VERIFIED_SAMPLES) {
      const tokens = translator.translateParagraphForward(sample.methodC, {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      });
      expect(tokens.map((t) => t.text).join('')).toBe(sample.methodC);
      expect(tokens.map((t) => t.braille).join('')).toBe(sample.unicodeBraille);
    }
  });

  it('converts OMML structures (<m:f>, <m:sSup>, <m:sSub>, <m:rad>, <m:d>, <m:func>, math italics)', () => {
    const omml = `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
      <m:func><m:fName><m:r><m:t>log</m:t></m:r></m:fName><m:e><m:sSub><m:e><m:r><m:t>𝑥</m:t></m:r></m:e><m:sub><m:r><m:t>1</m:t></m:r></m:sub></m:sSub></m:e></m:func>
      <m:r><m:t>+</m:t></m:r>
      <m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:sSup><m:e><m:r><m:t>𝑝</m:t></m:r></m:e><m:sup><m:r><m:t>2</m:t></m:r></m:sup></m:sSup></m:den></m:f>
      <m:r><m:t>+</m:t></m:r>
      <m:rad><m:deg><m:r><m:t>3</m:t></m:r></m:deg><m:e><m:r><m:t>27</m:t></m:r></m:e></m:rad>
      <m:r><m:t>+</m:t></m:r>
      <m:rad><m:degPr/><m:e><m:r><m:t>𝑥</m:t></m:r></m:e></m:rad>
      <m:d><m:dPr><m:begChr m:val="("/><m:endChr m:val=")"/></m:dPr><m:e><m:r><m:t>𝑎</m:t></m:r></m:e></m:d>
    </m:oMath>`;

    const res = ommlXmlToMath(omml);
    expect(res.mathml).toContain('<mfrac><mn>1</mn><msup><mi>p</mi><mn>2</mn></msup></mfrac>');
    expect(res.mathml).toContain('<mroot><mn>27</mn><mn>3</mn></mroot>');
    expect(res.mathml).toContain('<msqrt><mi>x</mi></msqrt>');
    expect(res.mathml).toContain('<msub><mi>x</mi><mn>1</mn></mroot>'.replace('</mroot>', '</msub>'));
    expect(res.displayText).toContain('log');
    expect(res.displayText).toContain('\\frac{1}{p^2}');
    expect(res.displayText).toContain('√(x)');
    expect(res.displayText).toContain('(a)');
    expect(math.translateMathML(res.mathml, { uebGrade: 2 }).length).toBeGreaterThan(0);
  });

  it('decodes synthetic MTEF v3, MTEF v5, EQNOLEFILEHDR CFB wrapper, and invalid bytes safely', () => {
    // MTEF v3: ver=3, platform=1, product=0, prodVer=3, prodSub=0
    // Contents: LINE { tmFRACT(sel=14,var=0,opt=0) { LINE{ '1' }, LINE{ 'x', tmSUP(sel=15,var=0,opt=0){ LINE(null), LINE{'2'} } } } }
    const mtefV3 = new Uint8Array([
      3, 1, 0, 3, 0,
      1, // LINE(opt=0)
      3, 14, 0, 0, // TMPL tmFRACT
      1, 2, 128, 0x31, 0x00, 0, // LINE '1' END
      1, // LINE 'x^2'
      2, 128, 0x78, 0x00, // CHAR 'x'
      3, 15, 0, 0, // TMPL tmSCRIPT super
      0x11, // LINE xfNULL (sub slot)
      1, 2, 128, 0x32, 0x00, 0, // LINE '2' END
      0, // END tmSCRIPT
      0, // END den LINE
      0, // END tmFRACT
      0, // END outer LINE
      0, // END object list
    ]);
    const decV3 = mtefBytesToMath(mtefV3);
    expect(decV3?.mtefVersion).toBe(3);
    expect(decV3?.mathml).toContain('<mfrac><mn>1</mn><msup><mi>x</mi><mn>2</mn></msup></mfrac>');

    // MTEF v5: ver=5, platform=1, product=1, maj=7, min=4, appKey="DSMT7\0", eqOpts=0
    // Contents: LINE { tmROOT(sel=10,var=0,opt=0) { LINE{ 'x' }, LINE(null) } }
    const mtefV5 = new Uint8Array([
      5, 1, 1, 7, 4,
      0x44, 0x53, 0x4d, 0x54, 0x37, 0x00, 0,
      1, 0, // LINE(type=1, opt=0)
      3, 0, 10, 0, 0, // TMPL(type=3, opt=0, sel=10 tmROOT, var=0, tOpts=0)
      1, 0, 2, 0, 128 + 3, 0x78, 0x00, 0, // LINE { CHAR('x'), END }
      1, 0x01, // LINE(xfNULL)
      0, // END tmROOT
      0, // END LINE
      0, // END root
    ]);
    const decV5 = mtefBytesToMath(mtefV5);
    expect(decV5?.mtefVersion).toBe(5);
    expect(decV5?.mathml).toBe('<math><msqrt><mi>x</mi></msqrt></math>');
    expect(decV5?.displayText).toBe('√(x)');

    const cfbWrapped = wrapEquationNativeInCfb(mtefV5);
    const oleRes = oleObjectToMath(cfbWrapped);
    expect(oleRes?.mtefVersion).toBe(5);
    expect(oleRes?.mathml).toBe('<math><msqrt><mi>x</mi></msqrt></math>');

    expect(mtefBytesToMath(new Uint8Array([99, 1, 2, 3, 4, 5]))).toBeNull();
    expect(mtefBytesToMath(new Uint8Array([3, 1]))).toBeNull();
    expect(oleObjectToMath(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('converts linear math markup to Presentation MathML cleanly', () => {
    const m1 = linearMathToMathml('\\frac{\\sqrt[3]{27} + a_1^2}{x – 5}');
    expect(m1).toContain('<mfrac>');
    expect(m1).toContain('<mroot><mn>27</mn><mn>3</mn></mroot>');
    expect(m1).toContain('<msubsup><mi>a</mi><mn>1</mn><mn>2</mn></msubsup>');
    expect(m1).toContain('<mo>-</mo>');

    const m2 = linearMathToMathml('log_9(x) + 45 cm^3, △ABC ⊥ ∠DEF ∥ PQ');
    expect(m2).toContain('<msub><mi>log</mi><mn>9</mn></msub>');
    expect(m2).toContain('<msup><mi class="MathML-unit">cm</mi><mn>3</mn></msup>');
    expect(m2).toContain('△');
    expect(m2).toContain('⊥');
    expect(m2).toContain('∠');
    expect(m2).toContain('∥');
  });

  it('guards literary dates/ratios/identifiers when mathExamMode is OFF, while honoring Rule A & spacing', () => {
    const protectedInputs = [
      '2025-2026 年度',
      '男/女比例',
      '佔全班 3/5 的同學',
      '檔名 exam_01',
      'https://transcribe.dimsumbrl.work/a-b_1',
    ];
    for (const input of protectedInputs) {
      const runs = splitTextIntoMathRuns(input, { mode: 'C', mathExamMode: false });
      expect(runs.some((r) => r.kind === 'math')).toBe(false);
      const tokens = translator.translateParagraphForward(input, {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: false,
      });
      expect(tokens.map((t) => t.text).join('')).toBe(input);
    }

    // Literary 2025-2026 & 3/5 keep literary liblouis punctuation when OFF
    const dateBrl = translator
      .translateParagraphForward('2025-2026', { mode: 'C', englishSubMode: 'ueb-g2', mathExamMode: false })
      .map((t) => t.braille)
      .join('');
    expect(dateBrl).toBe('⠼⠃⠚⠃⠑⠤⠼⠃⠚⠃⠋');
    const ratioBrl = translator
      .translateParagraphForward('3/5', { mode: 'C', englishSubMode: 'ueb-g2', mathExamMode: false })
      .map((t) => t.braille)
      .join('');
    expect(ratioBrl).toBe('⠼⠉⠸⠌⠼⠑');

    // Rule A unambiguous math still translates automatically even with mathExamMode OFF
    for (const expr of ['計算 3 × 4 = 12，', '解 \\frac{1}{2}；', 'x² + 1 = 0', '∠ABC = 90°']) {
      const runs = splitTextIntoMathRuns(expr, { mode: 'C', mathExamMode: false });
      expect(runs.some((r) => r.kind === 'math')).toBe(true);
      const tokens = translator.translateParagraphForward(expr, {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: false,
      });
      expect(tokens.map((t) => t.text).join('')).toBe(expr);
    }

    // Keyboard x^2 + 1 = 0 is protected when OFF, translated as math when ON
    expect(splitTextIntoMathRuns('x^2 + 1 = 0', { mode: 'C', mathExamMode: false }).some((r) => r.kind === 'math')).toBe(
      false,
    );
    expect(splitTextIntoMathRuns('x^2 + 1 = 0', { mode: 'C', mathExamMode: true }).some((r) => r.kind === 'math')).toBe(
      true,
    );

    // When mathExamMode is ON: linear math translates, labels stay literary, Chinese-Math spacing avoids punctuation double-spaces, and U+FE30 (︰) leaves 0 non-Braille chars
    const examLine = '1. (a) 時限︰求 y = -2x^2 - 5x + k，x – 5 = a_1 + a_2；分數 7/12：答案 -3。';
    const examRuns = splitTextIntoMathRuns(examLine, { mode: 'C', mathExamMode: true });
    expect(examRuns.some((r) => r.kind === 'math' && r.text.includes('7/12'))).toBe(true);
    expect(examRuns.some((r) => r.kind === 'math' && r.text.includes('-3'))).toBe(true);

    const examTokens = translator.translateParagraphForward(examLine, {
      mode: 'C',
      englishSubMode: 'ueb-g2',
      mathExamMode: true,
    });
    expect(examTokens.map((t) => t.text).join('')).toBe(examLine);
    expect(examRuns[0]!.kind).toBe('english');
    expect(examTokens[0]!.text).toBe('1. (a)');

    const joinedBraille = examTokens.map((t) => t.braille).join('');
    expect(joinedBraille).toContain('⠼⠛⠌⠁⠃'); // 7/12 in UEB Math
    expect(joinedBraille).toContain('⠐⠤⠼⠑'); // en-dash `x – 5` in UEB Math
    expect(joinedBraille).toContain('⠐⠤⠼⠉'); // -3 in UEB Math
    expect(joinedBraille).not.toMatch(/[^\u2800-\u28ff]/);
    // Punctuation following math suppresses double blank before comma/semicolon/period
    expect(joinedBraille).not.toContain('⠀⠀');
  });

  it('protects HK exam headers/years/dates/times/paper-codes/classes/options even when mathExamMode is ON', () => {
    const protectedHeaders = [
      '2026-2027 年度',
      '2025/2026 學年',
      '（2026–2027 年度）',
      '2026-27 學年',
      '2022-23/第二學期考試',
      '25-26 中四級數學上學期考試',
      '日期：2026-12-13',
      '日期：13/12/2026',
      '時間：8:30 - 10:00',
      '時間：(8:30-10:00)',
      '電話：2345-6789',
      '2022-DSE',
      'HKDSE 2026-MATH-CP 1',
      '2022-TSA-MATH-9MC1(Q)-5',
      'P1 - P6',
      'S.1 - S.3 數學科',
      'F.4-F.6',
      'Q1-Q5',
      'p. 1 / 8',
      'pp. 1-3',
      '第 1-3 頁',
      '第 1 / 12 頁',
      '題 1-5',
      '某校 6A 班有 30 人',
      '班別：4A / 4B',
      '（A / B / C / D）',
      '(A/B/C/D)',
      'T / F',
    ];
    for (const line of protectedHeaders) {
      const runs = splitTextIntoMathRuns(line, { mode: 'C', mathExamMode: true });
      expect(runs.some((r) => r.kind === 'math'), `Expected non-math for ${line}`).toBe(false);
      const tokens = translator.translateParagraphForward(line, {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      });
      expect(tokens.map((t) => t.text).join('')).toBe(line);
      const brl = tokens.map((t) => t.braille).join('');
      expect(brl).not.toContain('⠐⠤');
    }

    // Counter-examples: genuine math MUST still translate as math when mathExamMode is ON
    const genuineMath = [
      '2026 - 2027 = -1',
      '計算 2026 - 2027',
      '概率相等於 7/12。',
      '2A + 3B = 0',
      'AB - CD',
      '2A/3B',
      'P2 - P1',
      '求 3A 的值',
    ];
    for (const expr of genuineMath) {
      const runs = splitTextIntoMathRuns(expr, { mode: 'C', mathExamMode: true });
      expect(runs.some((r) => r.kind === 'math'), `Expected math for ${expr}`).toBe(true);
    }
  });

  it('formats compound SI units with inline solidus and handles en-dash, middle dot, and pasted Symbol PUA cleanly', () => {
    const unitCases: Array<[string, string]> = [
      ['60 km/h', '⠼⠋⠚⠀⠅⠍⠸⠌⠓'],
      ['9.8 m/s^2', '⠼⠊⠲⠓⠀⠍⠸⠌⠎⠰⠔⠼⠃'],
      ['2.5 g/cm^3', '⠼⠃⠲⠑⠀⠛⠸⠌⠉⠍⠰⠔⠼⠉'],
    ];
    for (const [input, expected] of unitCases) {
      const brl = translator
        .translateParagraphForward(input, { mode: 'C', englishSubMode: 'ueb-g2', mathExamMode: true })
        .map((t) => t.braille)
        .join('');
      expect(brl).toBe(expected);
    }
    const standaloneUnitBrl = translator
      .translateParagraphForward('速度以 km/h 表示', {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      })
      .map((t) => t.braille)
      .join('');
    expect(standaloneUnitBrl).toContain('⠅⠍⠸⠌⠓');

    // En-dash equations & coordinates
    const enDashCases = [
      '2x^3 + ax^2 – 38x + b',
      '(x – 3)(2x + 1)',
      'C(3, –18)',
      '(–4, –1)、(–9, 11) 及 (9, –1)',
      '答案為 –3。',
    ];
    for (const expr of enDashCases) {
      const toks = translator.translateParagraphForward(expr, {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      });
      expect(toks.map((t) => t.text).join('')).toBe(expr);
      const brl = toks.map((t) => t.braille).join('');
      expect(brl).toContain('⠐⠤');
      expect(brl).not.toContain('⠤⠤');
    }

    // Middle dot in math multiplication vs Chinese transliterated names
    const midDotMath = translator
      .translateParagraphForward('a²·a³ = a⁵', {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      })
      .map((t) => t.braille)
      .join('');
    expect(midDotMath).toBe('⠁⠰⠔⠼⠃⠐⠲⠁⠔⠼⠉⠀⠐⠶⠀⠁⠰⠔⠼⠑');

    const cjkNameBrl = translator
      .translateParagraphForward('約翰·史密夫', {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      })
      .map((t) => t.braille)
      .join('');
    expect(cjkNameBrl).toContain('⠰⠆');

    // Pasted Windows Symbol PUA chars translate cleanly without leaks; Wingdings bullets stay non-math
    const puaEq = 'x \uf02b 4 = 70\uf0b0';
    const puaEqTokens = translator.translateParagraphForward(puaEq, {
      mode: 'C',
      englishSubMode: 'ueb-g2',
      mathExamMode: false,
    });
    expect(puaEqTokens.map((t) => t.text).join('')).toBe(puaEq);
    const puaEqBrl = puaEqTokens.map((t) => t.braille).join('');
    expect(puaEqBrl).not.toMatch(/[\uf020-\uf0ff]/);
    expect(puaEqBrl).toContain('⠐⠖');
    expect(puaEqBrl).toContain('⠘⠚');

    const puaPiBrl = translator
      .translateParagraphForward('面積為 2\uf070r', {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: false,
      })
      .map((t) => t.braille)
      .join('');
    expect(puaPiBrl).toContain('⠨⠏');

    expect(normalizeSymbolPuaMath('\uf0b7 項目一')).toBe('\uf0b7 項目一');
    expect(normalizeSymbolPuaMath('\uf071 選項一')).toBe('\uf071 選項一');
    expect(normalizeSymbolPuaMath('sin \uf071')).toBe('sin θ');

    const wingdingsBrl = translator
      .translateParagraphForward('\uf071 選項一', {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      })
      .map((t) => t.braille)
      .join('');
    expect(wingdingsBrl).not.toContain('⠨⠹');

    expect(
      splitTextIntoMathRuns('\uf0b7 項目一', { mode: 'C', mathExamMode: true }).some(
        (r) => r.kind === 'math',
      ),
    ).toBe(false);
    expect(
      splitTextIntoMathRuns('\uf071 選項一', { mode: 'C', mathExamMode: true }).some(
        (r) => r.kind === 'math',
      ),
    ).toBe(false);
  });

  it('extracts OMML, superscripts, Symbol <w:sym>, and diagrams from .docx while reporting mathCount=0 for plain .docx', () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p>
      <w:r><w:t>已知 2x</w:t></w:r>
      <w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:t>2</w:t></w:r>
      <w:r><w:t> = 8</w:t></w:r>
      <w:r><w:sym w:font="Symbol" w:char="F0B0"/></w:r>
      <w:r><w:t>，及 </w:t></w:r>
      <m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>
    </w:p>
    <w:p>
      <w:r><w:drawing/></w:r>
    </w:p>
  </w:body>
</w:document>`;
    const docxBytes = zipSync({ 'word/document.xml': strToU8(docXml) });

    const rich = extractRichDocx(docxBytes);
    expect(rich.ommlCount).toBe(1);
    expect(rich.mathCount).toBeGreaterThanOrEqual(2);
    expect(rich.diagramCount).toBe(1);
    expect(rich.paragraphs[0]!.text).toContain('2x^2');
    expect(rich.paragraphs[0]!.text).toContain('8°');
    expect(rich.paragraphs[0]!.text).toContain('1/2');
    expect(rich.paragraphs[0]!.segments.some((s) => s.kind === 'math')).toBe(true);

    const basic = extractParagraphsFromDocx(docxBytes);
    expect(basic).toEqual([
      { text: rich.paragraphs[0]!.text, align: 'left', pageBreakBefore: undefined },
      { text: '', align: 'left', pageBreakBefore: undefined },
    ]);

    const plainDocXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>2026-2027 年度通告</w:t></w:r></w:p>
  </w:body>
</w:document>`;
    const plainRich = extractRichDocx(zipSync({ 'word/document.xml': strToU8(plainDocXml) }));
    expect(plainRich.mathCount).toBe(0);
    expect(plainRich.ommlCount).toBe(0);
    expect(plainRich.mathtypeCount).toBe(0);
  });

  it('round-trips mathExamMode and PhraseToken.mathml cleanly in .bxb', () => {
    const doc = createEmptyDocument('數學試卷');
    doc.metadata.mathExamMode = true;
    const phrases = translator.translateRichParagraphForward(
      [
        { kind: 'text', text: '解 ' },
        { kind: 'math', text: '1/2', mathml: '<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>' },
        { kind: 'text', text: ' = x' },
      ],
      {
        mode: 'C',
        englishSubMode: 'ueb-g2',
        mathExamMode: true,
      },
    );
    doc.paragraphs = [{ id: 'p1', align: 'left', phrases }];

    const encoded = encodeBxb(doc);
    const decoded = decodeBxb(encoded);
    expect(decoded.metadata.mathExamMode).toBe(true);
    const mathTok = decoded.paragraphs[0]!.phrases.find((p) => Boolean(p.mathml));
    expect(mathTok?.mathml).toContain('<mfrac>');
    expect(mathTok?.braille).toBe('⠼⠁⠌⠃');
  });

  it('guards against P0-P3 regressions in OMML, MTEF/OLE2, mathDetector, linearMathToMathml, docx, xmlMiniDom, and Comp6/Comp8', () => {
    // 1. Single-pass XML entity decoding (no double-decoding)
    expect(decodeXmlEntities('&amp;lt;&amp;#65;&lt;')).toBe('&lt;&#65;<');

    // 2. OMML multi-child fraction numerator/denominator wrapped properly in <mrow>
    const multiChildFrac = ommlXmlToMath(
      `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
        <m:f>
          <m:num><m:r><m:t>x</m:t></m:r><m:r><m:t>+</m:t></m:r><m:r><m:t>y</m:t></m:r></m:num>
          <m:den><m:r><m:t>2</m:t></m:r><m:r><m:t>x</m:t></m:r><m:r><m:t>+</m:t></m:r><m:r><m:t>1</m:t></m:r></m:den>
        </m:f>
      </m:oMath>`,
    );
    expect(multiChildFrac.mathml).toContain('<mfrac><mrow>');
    const multiFracBrl = math.translateMathML(multiChildFrac.mathml, { uebGrade: 2 });
    expect(multiFracBrl).not.toContain('⠬');
    expect(multiFracBrl).toContain('⠨⠌');

    // 3. OMML run with both <m:rPr> and <w:rPr><w:rFonts w:ascii="Symbol"/> still maps Symbol font
    const symRun = ommlXmlToMath(
      `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
                xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <m:r>
          <m:rPr><m:nor/></m:rPr>
          <w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol"/></w:rPr>
          <m:t>q</m:t>
        </m:r>
      </m:oMath>`,
    );
    expect(symRun.displayText).toBe('θ');
    expect(symRun.mathml).toContain('θ');

    // 4. Empty <m:oMath/> produces empty mathml/displayText (no stray ⠬ or false mathCount)
    expect(ommlXmlToMath('<m:oMath/>')).toEqual({ mathml: '', displayText: '' });

    // 5. MTEF leading/trailing decimal dot does not hang; MTEF v5 Unicode × (0x00D7) does not double-map; RULER skips cleanly
    const mtefDecimal = new Uint8Array([
      5, 1, 1, 7, 4,
      0x44, 0x53, 0x4d, 0x54, 0x37, 0x00, 0,
      1, 0, // LINE
      7, 1, 0, 0, 0, // RULER(type=7, no opt byte, nStops=1, tabType=0, offset=0u16)
      2, 0, 128 + 3, 0x2e, 0x00, // '.'
      2, 0, 128 + 3, 0x35, 0x00, // '5'
      2, 0, 128 + 6, 0xd7, 0x00, // Unicode '×' with fnSYMBOL
      2, 0, 128 + 3, 0x31, 0x00, // '1'
      2, 0, 128 + 3, 0x2e, 0x00, // trailing '.'
      0, 0,
    ]);
    const decDot = mtefBytesToMath(mtefDecimal);
    expect(decDot?.displayText).toContain('.5');
    expect(decDot?.displayText).toContain('×');
    expect(decDot?.mathml).toContain('<mo>×</mo>');

    // 6. Malformed OLE2 CFB with huge sectorShift / DIFAT cycle returns null safely
    const badCfb = new Uint8Array(1024);
    badCfb.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
    const badView = new DataView(badCfb.buffer);
    badView.setUint16(30, 31, true); // illegal sectorShift
    expect(oleObjectToMath(badCfb)).toBeNull();

    // 7. mathDetector: verbatim whitespace before comma, parenthesized operands, English prose+math, 11/12 fraction, –x
    const verbatimComma = 'x = 1 ,';
    const commaTokens = translator.translateParagraphForward(verbatimComma, {
      mode: 'C',
      englishSubMode: 'ueb-g2',
      mathExamMode: true,
    });
    expect(commaTokens.map((t) => t.text).join('')).toBe(verbatimComma);

    for (const expr of ['(a) + b = c', '(2) × 3 = 6', '求 –x 的值']) {
      const runs = splitTextIntoMathRuns(expr, { mode: 'C', mathExamMode: true });
      const mathRuns = runs.filter((r) => r.kind === 'math');
      expect(mathRuns.length, expr).toBeGreaterThan(0);
      if (expr.startsWith('(')) {
        expect(mathRuns[0]!.text.startsWith('('), expr).toBe(true);
      }
      if (expr.includes('–x')) {
        const brl = translator
          .translateParagraphForward(expr, { mode: 'C', englishSubMode: 'ueb-g2', mathExamMode: true })
          .map((t) => t.braille)
          .join('');
        expect(brl).toContain('⠐⠤⠭');
      }
    }

    const proseMathRuns = splitTextIntoMathRuns('In 2025-2026, solve y = 2x + k', {
      mode: 'ueb-g2',
      mathExamMode: true,
    });
    expect(proseMathRuns.some((r) => r.kind === 'english' && r.text.includes('2025-2026'))).toBe(true);
    expect(proseMathRuns.some((r) => r.kind === 'math' && r.text.includes('y = 2x + k'))).toBe(true);

    const solveNumRuns = splitTextIntoMathRuns('Solve 2 + 3 = 5', {
      mode: 'ueb-g2',
      mathExamMode: true,
    });
    expect(solveNumRuns.some((r) => r.kind === 'english' && r.text.trim() === 'Solve')).toBe(true);
    expect(solveNumRuns.some((r) => r.kind === 'math' && r.text.includes('2 + 3 = 5'))).toBe(true);

    expect(splitTextIntoMathRuns('11/12 學生', { mode: 'C', mathExamMode: true }).some((r) => r.kind === 'math')).toBe(true);
    expect(splitTextIntoMathRuns('24/25 學年', { mode: 'C', mathExamMode: true }).some((r) => r.kind === 'math')).toBe(false);

    // 8. linearMathToMathml: denominator paren unwrap, SI units (min/mL/Hz/kW), \sqrt{}, ∜, \left., deep parens
    const unwrappedDen = linearMathToMathml('(x+1)/(x-1)');
    expect(unwrappedDen).not.toContain('<mo>(</mo>');
    expect(linearMathToMathml('a/(b+c)')).toBe('<math><mfrac><mi>a</mi><mrow><mi>b</mi><mo>+</mo><mi>c</mi></mrow></mfrac></math>');
    expect(linearMathToMathml('60 m/min')).toContain('<mi class="MathML-unit">min</mi>');
    expect(linearMathToMathml('500 mL')).toContain('<mi class="MathML-unit">mL</mi>');
    expect(linearMathToMathml('50 Hz')).toContain('<mi class="MathML-unit">Hz</mi>');
    expect(linearMathToMathml('2 kW')).toContain('<mi class="MathML-unit">kW</mi>');
    expect(linearMathToMathml('\\sqrt{}+1')).toContain('<msqrt><mrow></mrow></msqrt>');
    expect(linearMathToMathml('∜16')).toContain('<mroot><mn>16</mn><mn>4</mn></mroot>');
    expect(linearMathToMathml('\\left. x \\right|')).not.toContain('<mo>.</mo>');
    expect(() => linearMathToMathml('('.repeat(100) + 'x' + ')'.repeat(100))).not.toThrow();

    // 9. docx: Track Changes <w:del> ignored, <w:pageBreakBefore w:val="0"/> respected, Wingdings <w:sym> not mapped to Greek, empty <m:oMath/> ignored
    const trackedDocxXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p>
      <w:pPr><w:pageBreakBefore w:val="0"/></w:pPr>
      <w:r><w:t>保留文字</w:t></w:r>
      <w:del><w:r><w:delText>已刪除文字</w:delText></w:r></w:del>
      <w:r><w:sym w:font="Wingdings" w:char="F071"/></w:r>
      <m:oMath/>
    </w:p>
  </w:body>
</w:document>`;
    const trackedRich = extractRichDocx(zipSync({ 'word/document.xml': strToU8(trackedDocxXml) }));
    expect(trackedRich.paragraphs[0]!.text).toContain('保留文字');
    expect(trackedRich.paragraphs[0]!.text).not.toContain('已刪除文字');
    expect(trackedRich.paragraphs[0]!.text).not.toContain('θ');
    expect(trackedRich.paragraphs[0]!.pageBreakBefore).toBeUndefined();
    expect(trackedRich.mathCount).toBe(0);

    // 10. translateRichParagraphForward respects Comp6/Comp8 (skips MathCAT while retaining mathml)
    const compTokens = translator.translateRichParagraphForward(
      [{ kind: 'math', text: '1/2', mathml: '<math><mfrac><mn>1</mn><mn>2</mn></mfrac></math>' }],
      { mode: 'comp6', englishSubMode: 'ueb-g2', mathExamMode: true },
    );
    expect(compTokens[0]!.mathml).toContain('<mfrac>');
    expect(compTokens[0]!.braille).toBe(louis.translate('1/2', 'comp6'));
    expect(compTokens[0]!.braille).not.toBe('⠼⠁⠌⠃');
  });
});
