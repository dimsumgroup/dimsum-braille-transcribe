import fs from 'node:fs';
import path from 'node:path';
import { zipSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CantoneseDictionary,
  createEmptyDocument,
  decodeBxb,
  decodeTextBytes,
  documentToPrintText,
  encodeBxb,
  exportBrailleDocument,
  exportBrf,
  extractParagraphsFromDocx,
  extractParagraphsFromRtf,
  filterValidBrailleInput,
  formatDocument,
  importBrf,
  importBrt,
  isValidBrailleInputChar,
  translateCantoneseSegment,
  unicodeBrailleToAscii,
  verifySha256,
  type TablesManifest,
} from '../src/index.js';

const ASSETS_DIR = path.resolve(import.meta.dirname, '../assets');
const FIXTURES_DIR = path.resolve(import.meta.dirname, 'fixtures');

describe('File Codecs (.bxb, .brt, .brf, .txt, .docx, .rtf), Zero-Split Formatter & Manifest', () => {
  const dict = new CantoneseDictionary();

  beforeAll(() => {
    dict.loadFromBytes(new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'dimsum_dict.tsv.gz'))));
  });

  it('imports real HKBU BRITE dimsum.brt and saves losslessly as .bxb', () => {
    const brtBytes = new Uint8Array(fs.readFileSync(path.join(FIXTURES_DIR, 'dimsum.brt')));
    const doc = importBrt(brtBytes, 'dimsum.brt');

    expect(doc.metadata.importedFrom).toBe('brt');
    expect(doc.metadata.title).toBe('dimsum');
    expect(doc.layout.width).toBe(40);
    expect(doc.layout.height).toBe(26);
    expect(doc.layout.defaultIndent).toBe(2);
    expect(doc.layout.headerRight).toBe('$page');
    expect(doc.paragraphs.length).toBeGreaterThanOrEqual(55);

    const fullText = documentToPrintText(doc);
    expect(fullText).toContain('點心粵語點字輸入法');
    expect(fullText).toContain('Windows');
    expect(fullText).toContain('macOS');

    // Verify shifted-lowercase BRITE English ASCII `{` (dots 2-4-6) in `,w9d{s ` decoded to `⠪`
    const para2 = doc.paragraphs[1]!;
    const winPhrase = para2.phrases.find((p) => p.text.includes('Windows'));
    expect(winPhrase).toBeDefined();
    expect(winPhrase!.braille).toContain('⠪');

    // Save strictly as .bxb and decode back losslessly
    const bxbBytes = encodeBxb(doc);
    expect(bxbBytes[0]).toBe(0x1f); // Gzip magic byte 1
    expect(bxbBytes[1]).toBe(0x8b); // Gzip magic byte 2

    const restored = decodeBxb(bxbBytes);
    expect(restored.app).toBe('點心點譯工具');
    expect(restored.paragraphs.length).toBe(doc.paragraphs.length);
    expect(documentToPrintText(restored)).toBe(fullText);
  });

  it('NEVER splits a single Chinese character across two lines during 40-cell wrapping', () => {
    const doc = createEmptyDocument('不拆字測試');
    doc.layout.width = 40;
    doc.layout.defaultIndent = 0;
    doc.layout.showPageNumbers = false;
    doc.layout.headerRight = '';

    // 20 repeats of '學' (each '學' is 3 braille cells: ⠓⠻⠄) -> 60 cells total.
    // On a 40-cell line, 13 chars = 39 cells; char #14 MUST move completely to line 2 (NEVER 1 cell on line 1 + 2 cells on line 2)!
    const phrases = translateCantoneseSegment('學'.repeat(20), dict);
    doc.paragraphs = [{ id: 'p1', align: 'left', firstLineIndent: 0, phrases }];

    const formatted = formatDocument(doc);
    expect(formatted.pages).toHaveLength(1);
    const lines = formatted.pages[0]!.lines;
    expect(lines).toHaveLength(2);
    expect(lines[0]!.braille.length).toBe(39);
    expect(lines[1]!.braille.length).toBe(21);
    expect(lines[0]!.braille).toBe('⠓⠻⠄'.repeat(13));
    expect(lines[1]!.braille).toBe('⠓⠻⠄'.repeat(7));
  });

  it('exports and re-imports .brf with form-feed page breaks', () => {
    const doc = createEmptyDocument('BRF測試');
    doc.layout.width = 40;
    doc.layout.height = 26;
    doc.paragraphs = [
      { id: 'p1', align: 'center', phrases: translateCantoneseSegment('香港', dict) },
      { id: 'p2', align: 'left', pageBreakBefore: true, phrases: translateCantoneseSegment('點心', dict) },
    ];

    const brfBytes = exportBrf(doc);
    const brfStr = new TextDecoder().decode(brfBytes);
    expect(brfStr).toContain('\x0c'); // Form-feed page break between pages
    expect(brfStr).toContain('H3K;A'); // Uppercase BRF ASCII for 香港

    const reimported = importBrf(brfBytes, 'test.brf', 'C');
    expect(reimported.paragraphs.some((p) => p.pageBreakBefore)).toBe(true);
    const allAscii = reimported.paragraphs
      .map((p) => p.phrases.map((ph) => unicodeBrailleToAscii(ph.braille, true)).join(''))
      .join('\n');
    expect(allAscii).toContain('H3K;A');
    expect(allAscii).toContain('T6AS_');
  });

  it('exports and re-imports Unicode Braille .brl cleanly (with optional UTF-8 BOM)', () => {
    const doc = createEmptyDocument('BRL測試');
    doc.paragraphs = [
      { id: 'p1', align: 'left', phrases: translateCantoneseSegment('元朗安寧路', dict) },
    ];
    const brlText = doc.paragraphs[0]!.phrases.map((ph) => ph.braille).join('');
    const brlBytes = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(brlText)]);
    const imported = importBrf(brlBytes, 'street.brl', 'C');
    expect(imported.metadata.title).toBe('street');
    expect(imported.paragraphs[0]!.phrases[0]!.braille).toBe(brlText);
  });

  it('imports .docx preserving Traditional Chinese, alignment, and page breaks', () => {
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:jc w:val="center"/></w:pPr>
      <w:r><w:t>點心點譯工具</w:t></w:r>
    </w:p>
    <w:p>
      <w:pPr><w:pageBreakBefore/></w:pPr>
      <w:r><w:t>第二頁內容 &amp; Windows</w:t></w:r>
    </w:p>
  </w:body>
</w:document>`;
    const docxBytes = zipSync({
      'word/document.xml': new TextEncoder().encode(docXml),
    });

    const paras = extractParagraphsFromDocx(docxBytes);
    expect(paras).toHaveLength(2);
    expect(paras[0]).toEqual({ text: '點心點譯工具', align: 'center', pageBreakBefore: undefined });
    expect(paras[1]).toEqual({ text: '第二頁內容 & Windows', align: 'left', pageBreakBefore: true });
  });

  it('imports .rtf with Unicode escapes, Big5 hex escapes, alignment and page breaks', () => {
    // '點' = U+9EDE (40670 -> signed -24866), '心' = U+5FC3 (24515), Big5 '香港' = 0xAD 0xBB 0xB4 0xE4
    const rtf =
      '{\\rtf1\\ansi\\ansicpg950{\\fonttbl{\\f0 MingLiU;}}\\pard\\qc \\u-24866?\\u24515?\\par\\pard\\ql \\page \\\'ad\\\'bb\\\'b4\\\'e4 Hello}';
    const paras = extractParagraphsFromRtf(new TextEncoder().encode(rtf));
    expect(paras).toHaveLength(2);
    expect(paras[0]!.text).toBe('點心');
    expect(paras[0]!.align).toBe('center');
    expect(paras[1]!.text).toBe('香港 Hello');
    expect(paras[1]!.pageBreakBefore).toBe(true);
  });

  it('detects UTF-8 BOM, UTF-16LE BOM, and Big5-HKSCS .txt files', () => {
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode('點心')]);
    expect(decodeTextBytes(utf8Bom)).toMatchObject({ text: '點心', encoding: 'utf-8', isBraille: false });

    // Big5 bytes for '香港': AD BB B4 E4
    const big5Bytes = new Uint8Array([0xad, 0xbb, 0xb4, 0xe4]);
    expect(decodeTextBytes(big5Bytes)).toMatchObject({ text: '香港', encoding: 'big5', isBraille: false });
  });

  it('verifies tables-manifest.json SHA-256 hashes against built Cantonese & English bundles', async () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ASSETS_DIR, 'tables-manifest.json'), 'utf-8'),
    ) as TablesManifest;

    const cantoBytes = new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'dimsum_dict.tsv.gz')));
    const enBytes = new Uint8Array(
      fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'english-tables.json.gz')),
    );

    expect(await verifySha256(cantoBytes, manifest.cantonese.sha256)).toBe(true);
    expect(await verifySha256(enBytes, manifest.english.sha256)).toBe(true);
  });

  it('filters out Chinese, full-width, Bopomofo, and emoji characters from Braille editor input', () => {
    expect(isValidBrailleInputChar('⠞')).toBe(true);
    expect(isValidBrailleInputChar('⠀')).toBe(true);
    expect(isValidBrailleInputChar('a')).toBe(true);
    expect(isValidBrailleInputChar('T')).toBe(true);
    expect(isValidBrailleInputChar(' ')).toBe(true);
    expect(isValidBrailleInputChar('\n')).toBe(true);

    expect(isValidBrailleInputChar('點')).toBe(false);
    expect(isValidBrailleInputChar('，')).toBe(false);
    expect(isValidBrailleInputChar('ㄅ')).toBe(false);
    expect(isValidBrailleInputChar('１')).toBe(false);
    expect(isValidBrailleInputChar('😀')).toBe(false);

    expect(filterValidBrailleInput('你好點心，。！？')).toEqual({
      cleaned: '',
      removedCount: 8,
    });
    expect(filterValidBrailleInput('點心 ⠞⠖⠁⠎⠸\nT6AS_ １２３😀')).toEqual({
      cleaned: ' ⠞⠖⠁⠎⠸\nT6AS_ ',
      removedCount: 6,
    });
  });

  it('exports .brf (user-layout paginated) and .brl (unformatted) across ASCII upper, ASCII lower, and Unicode', () => {
    const doc = createEmptyDocument('統一匯出測試');
    doc.layout.width = 18;
    doc.layout.height = 10;
    doc.layout.defaultIndent = 0;
    doc.layout.showPageNumbers = true;
    doc.layout.headerRight = '$page';

    const p1Phrases = translateCantoneseSegment('香港點心'.repeat(3), dict);
    const p2Phrases = translateCantoneseSegment('安於室', dict);
    doc.paragraphs = [
      { id: 'p1', align: 'left', firstLineIndent: 0, phrases: p1Phrases },
      { id: 'p2', align: 'left', firstLineIndent: 0, pageBreakBefore: true, phrases: p2Phrases },
    ];

    const p1Unicode = p1Phrases.map((ph) => ph.braille).join('');
    const p2Unicode = p2Phrases.map((ph) => ph.braille).join('');
    const p1AsciiUpper = unicodeBrailleToAscii(p1Unicode, true);
    const p1AsciiLower = unicodeBrailleToAscii(p1Unicode, false);

    // 1. Formatted .brf (ASCII upper / ASCII lower / Unicode): wraps <= 18 cells, keeps page numbers & \x0c
    const brfUpperStr = new TextDecoder().decode(
      exportBrailleDocument(doc, { format: 'brf', encoding: 'ascii-upper' }),
    );
    expect(brfUpperStr).toContain('\x0c');
    expect(brfUpperStr).not.toMatch(/[a-z]/);
    expect(brfUpperStr).toContain('#A'); // page 1 header number
    expect(brfUpperStr.replace(/\x0c/g, '').split(/\r?\n/).every((l) => l.length <= 18)).toBe(true);

    const brfLowerStr = new TextDecoder().decode(
      exportBrailleDocument(doc, { format: 'brf', encoding: 'ascii-lower' }),
    );
    expect(brfLowerStr).toContain('\x0c');
    expect(brfLowerStr).not.toMatch(/[A-Z]/);
    expect(brfLowerStr).toContain('#a');

    const brfUnicodeStr = new TextDecoder().decode(
      exportBrailleDocument(doc, { format: 'brf', encoding: 'unicode' }),
    );
    expect(brfUnicodeStr).toContain('\x0c');
    expect(brfUnicodeStr).not.toMatch(/[A-Za-z]/);
    expect(brfUnicodeStr).toContain('⠼⠁');

    // 2. Unformatted .brl (ASCII upper / ASCII lower / Unicode): preserves single-line paragraphs, no page numbers, no \x0c
    const brlUpperBytes = exportBrailleDocument(doc, { format: 'brl', encoding: 'ascii-upper' });
    const brlUpperStr = new TextDecoder().decode(brlUpperBytes);
    expect(brlUpperStr).not.toContain('\x0c');
    expect(brlUpperStr.split('\r\n')[0]).toBe(p1AsciiUpper);
    expect(brlUpperStr).not.toMatch(/[a-z]/);

    const brlLowerBytes = exportBrailleDocument(doc, { format: 'brl', encoding: 'ascii-lower' });
    const brlLowerStr = new TextDecoder().decode(brlLowerBytes);
    expect(brlLowerStr).not.toContain('\x0c');
    expect(brlLowerStr.split('\r\n')[0]).toBe(p1AsciiLower);
    expect(brlLowerStr).not.toMatch(/[A-Z]/);

    const brlUnicodeBytes = exportBrailleDocument(doc, { format: 'brl', encoding: 'unicode' });
    const brlUnicodeStr = new TextDecoder().decode(brlUnicodeBytes);
    expect(brlUnicodeStr).not.toContain('\x0c');
    expect(brlUnicodeStr).toBe(`${p1Unicode}\n${p2Unicode}`);

    // 3. All 6 variants round-trip cleanly back through importBrf
    for (const [fmt, enc] of [
      ['brf', 'ascii-upper'],
      ['brf', 'ascii-lower'],
      ['brf', 'unicode'],
      ['brl', 'ascii-upper'],
      ['brl', 'ascii-lower'],
      ['brl', 'unicode'],
    ] as const) {
      const bytes = exportBrailleDocument(doc, { format: fmt, encoding: enc });
      const reimported = importBrf(bytes, `test.${fmt}`, 'C');
      const rejoined = reimported.paragraphs
        .map((p) => p.phrases.map((ph) => ph.braille).join(''))
        .join('');
      expect(rejoined).toContain(p2Unicode);
      if (fmt === 'brl') {
        expect(reimported.paragraphs[0]!.phrases.map((ph) => ph.braille).join('')).toBe(p1Unicode);
      }
    }
  });
});
