import { describe, expect, it, vi } from 'vitest';
import { BrailleEngineService } from './engineService';

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc ^= bytes[i]!;
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createStoredZipDocx(documentXml: string): Uint8Array {
  const encoder = new TextEncoder();
  const nameBytes = encoder.encode('word/document.xml');
  const data = encoder.encode(documentXml);
  const checksum = crc32(data);

  const lfh = new Uint8Array(30 + nameBytes.length);
  const lfhView = new DataView(lfh.buffer);
  lfhView.setUint32(0, 0x04034b50, true);
  lfhView.setUint16(4, 20, true);
  lfhView.setUint16(8, 0, true); // STORE
  lfhView.setUint32(14, checksum, true);
  lfhView.setUint32(18, data.length, true);
  lfhView.setUint32(22, data.length, true);
  lfhView.setUint16(26, nameBytes.length, true);
  lfh.set(nameBytes, 30);

  const cdhOffset = lfh.length + data.length;
  const cdh = new Uint8Array(46 + nameBytes.length);
  const cdhView = new DataView(cdh.buffer);
  cdhView.setUint32(0, 0x02014b50, true);
  cdhView.setUint16(4, 20, true);
  cdhView.setUint16(6, 20, true);
  cdhView.setUint16(10, 0, true); // STORE
  cdhView.setUint32(16, checksum, true);
  cdhView.setUint32(20, data.length, true);
  cdhView.setUint32(24, data.length, true);
  cdhView.setUint16(28, nameBytes.length, true);
  cdhView.setUint32(42, 0, true); // local header offset
  cdh.set(nameBytes, 46);

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true);
  eocdView.setUint16(8, 1, true);
  eocdView.setUint16(10, 1, true);
  eocdView.setUint32(12, cdh.length, true);
  eocdView.setUint32(16, cdhOffset, true);

  const out = new Uint8Array(lfh.length + data.length + cdh.length + eocd.length);
  out.set(lfh, 0);
  out.set(data, lfh.length);
  out.set(cdh, cdhOffset);
  out.set(eocd, cdhOffset + cdh.length);
  return out;
}

function createStubbedService(): BrailleEngineService {
  const service = new BrailleEngineService();
  vi.spyOn(service.louis, 'translate').mockImplementation((txt) => txt);
  vi.spyOn(service.louis, 'backTranslate').mockImplementation((b) => b);
  return service;
}

describe('BrailleEngineService.importFileBytes', () => {
  it('auto-resets mathExamMode to false when opening a plain non-math .docx', () => {
    const service = createStubbedService();
    const plainDocx = createStoredZipDocx(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>2026-2027 年度學校通告</w:t></w:r></w:p>
  </w:body>
</w:document>`,
    );

    const res = service.importFileBytes(plainDocx, '通告.docx', 'C', 'ueb-g2', true);
    expect(res.doc.metadata.mathExamMode).toBeUndefined();
    expect(res.notice).toContain('已自動關閉數學試卷模式');
  });

  it('keeps Comp6/Comp8 intact and adds an Alt+4 reminder when importing a math .docx', () => {
    const service = createStubbedService();
    const mathDocx = createStoredZipDocx(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p>
      <w:r><w:t>求 </w:t></w:r>
      <m:oMath><m:f><m:num><m:r><m:t>1</m:t></m:r></m:num><m:den><m:r><m:t>2</m:t></m:r></m:den></m:f></m:oMath>
    </w:p>
  </w:body>
</w:document>`,
    );

    const res = service.importFileBytes(mathDocx, '數學.docx', 'comp6', 'ueb-g2', false);
    expect(res.doc.metadata.defaultMode).toBe('comp6');
    expect(res.doc.metadata.mathExamMode).toBe(true);
    expect(res.notice).toContain('偵測到 1 條方程式並開啟數學試卷模式');
    expect(res.notice).not.toContain('已轉譯 1 條方程式');
    expect(res.notice).toContain('電腦點字模式');
    expect(res.notice).toContain('Alt+4');
  });

  it('distinguishes Comp8 vs Cantonese notice when importing a .tex file with LaTeX math', () => {
    const service = createStubbedService();
    const texBytes = new TextEncoder().encode('\\begin{document}\n解 $x^2 = 4$。\n\\end{document}');

    const comp8Res = service.importFileBytes(texBytes, 'quiz.tex', 'comp8', 'ueb-g2', false);
    expect(comp8Res.doc.metadata.defaultMode).toBe('comp8');
    expect(comp8Res.notice).toContain('偵測到 1 條 LaTeX 算式');
    expect(comp8Res.notice).not.toContain('已轉譯 1 條 LaTeX 算式為 UEB 數學點字');
    expect(comp8Res.notice).toContain('電腦點字模式');
    expect(comp8Res.notice).toContain('Alt+4');

    const cantoRes = service.importFileBytes(texBytes, 'quiz.tex', 'C', 'ueb-g2', false);
    expect(cantoRes.notice).toContain('已轉譯 1 條 LaTeX 算式為 UEB 數學點字');
    expect(cantoRes.notice).not.toContain('電腦點字模式');
  });

  it('clears previous document custom dict when importing non-.bxb files and treats extensionless filenames as plain text', () => {
    const service = createStubbedService();
    const setDocDictSpy = vi.spyOn(service, 'setDocumentCustomDict');

    const txtBytes = new TextEncoder().encode('Hello world');
    const res = service.importFileBytes(txtBytes, 'docx', 'ueb-g2', 'ueb-g2', false);
    expect(setDocDictSpy).toHaveBeenCalledWith([]);
    expect(res.doc.metadata.title).toBe('docx');
    expect(res.doc.paragraphs[0]!.phrases.map((p) => p.text).join('')).toBe('Hello world');
  });
});

describe('BrailleEngineService.parseFileForInsert', () => {
  it('rejects .brt files with a clear Chinese error message', () => {
    const service = createStubbedService();
    const brtBytes = new TextEncoder().encode('<brt><paragraph/></brt>');
    expect(() => service.parseFileForInsert(brtBytes, 'legacy.brt', 'C', 'ueb-g2', false)).toThrow(
      /不支援 \.brt/,
    );
  });

  it('parses .txt, plain/math .docx, and .bxb without wiping the active host document custom dictionary', async () => {
    const { createEmptyDocument, encodeBxb } = await import('@dimsum/core');
    const service = createStubbedService();
    const setDocDictSpy = vi.spyOn(service, 'setDocumentCustomDict');

    // 1. Plain txt does NOT touch host document custom dict
    const txtRes = service.parseFileForInsert(
      new TextEncoder().encode('第一行\n第二行'),
      '補充.txt',
      'C',
      'ueb-g2',
      true,
    );
    expect(setDocDictSpy).not.toHaveBeenCalled();
    expect(txtRes.paragraphs).toHaveLength(2);
    expect(txtRes.enableMathExamMode).toBe(false);

    // 2. Plain docx sets enableMathExamMode: false (caller preserves host mathExamMode if already true)
    const plainDocx = createStoredZipDocx(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>試卷封面</w:t></w:r></w:p></w:body>
</w:document>`,
    );
    const plainRes = service.parseFileForInsert(plainDocx, '封面.docx', 'C', 'ueb-g2', true);
    expect(plainRes.enableMathExamMode).toBe(false);
    expect(plainRes.paragraphs).toHaveLength(1);
    expect(setDocDictSpy).not.toHaveBeenCalled();

    // 3. Math docx requests enabling mathExamMode
    const mathDocx = createStoredZipDocx(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
            xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
  <w:body>
    <w:p><m:oMath><m:r><m:t>x+1</m:t></m:r></m:oMath></w:p>
  </w:body>
</w:document>`,
    );
    const mathRes = service.parseFileForInsert(mathDocx, '乙部.docx', 'C', 'ueb-g2', false);
    expect(mathRes.enableMathExamMode).toBe(true);
    expect(mathRes.summary).toContain('方程式');

    // 4. .bxb preserves locked phrases & returns customDict without clobbering engine state
    const srcDoc = createEmptyDocument('來源專案');
    srcDoc.metadata.mathExamMode = true;
    srcDoc.customDict = [{ word: '點心詞', braille: 't6 s_' }];
    srcDoc.paragraphs = [
      {
        id: 'p_src',
        align: 'center',
        phrases: [{ id: 'ph_src', text: '點心', braille: '⠞⠖⠎⠸', mode: 'C', locked: true }],
      },
    ];
    const bxbRes = service.parseFileForInsert(encodeBxb(srcDoc), '附錄.bxb', 'C', 'ueb-g2', false);
    expect(bxbRes.paragraphs[0]!.phrases[0]!.locked).toBe(true);
    expect(bxbRes.customDict).toEqual([{ word: '點心詞', braille: 't6 s_' }]);
    expect(bxbRes.enableMathExamMode).toBe(true);
    expect(setDocDictSpy).not.toHaveBeenCalled();
  });
});
