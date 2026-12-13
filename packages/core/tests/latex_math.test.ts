import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CantoneseDictionary,
  LiblouisEngine,
  MathCatEngine,
  MixedBrailleTranslator,
  findLatexSpans,
  importLatexDocument,
  latexToMathml,
  needsTemml,
  splitTextIntoMathRuns,
  type LiblouisModuleFactory,
  type MathCatModuleFactory,
} from '../src/index.js';

const ASSETS_DIR = path.resolve(import.meta.dirname, '../assets');
const BRAILLE_ONLY_RE = /^[\u2800-\u28ff\s]*$/;

describe('LaTeX support (Temml -> MathML -> MathCAT UEB Math)', () => {
  const dict = new CantoneseDictionary();
  const louis = new LiblouisEngine();
  const math = new MathCatEngine();
  let translator: MixedBrailleTranslator;

  beforeAll(async () => {
    dict.loadFromBytes(new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'dimsum_dict.tsv.gz'))));
    const louisMod = (await import(path.join(ASSETS_DIR, 'liblouis', 'liblouis.mjs'))) as {
      default: LiblouisModuleFactory;
    };
    await louis.init(louisMod.default, {
      wasmBinary: new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'liblouis.wasm'))),
    });
    louis.mountTablesFromBytes(
      new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'liblouis', 'english-tables.json.gz'))),
    );
    const mathMod = (await import(path.join(ASSETS_DIR, 'mathcat', 'mathcat.mjs'))) as {
      default: MathCatModuleFactory;
    };
    await math.init(mathMod.default, {
      wasmBinary: new Uint8Array(fs.readFileSync(path.join(ASSETS_DIR, 'mathcat', 'mathcat.wasm'))),
    });
    translator = new MixedBrailleTranslator(dict, louis, math);
  });

  const opts = { mode: 'C', englishSubMode: 'ueb-g2', mathExamMode: false } as const;

  it('finds delimiters and math environments', () => {
    expect(findLatexSpans('求 $x^2+1$ 的值').map((s) => s.tex)).toEqual(['x^2+1']);
    expect(findLatexSpans('$$a^2+b^2=c^2$$')).toMatchObject([{ tex: 'a^2+b^2=c^2', display: true }]);
    expect(findLatexSpans('\\(x+1\\) and \\[y=2\\]').map((s) => s.tex)).toEqual(['x+1', 'y=2']);
    const env = findLatexSpans('see \\begin{cases} x+y=3 \\\\ x-y=1 \\end{cases} ok');
    expect(env).toHaveLength(1);
    expect(env[0]!.tex.startsWith('\\begin{cases}')).toBe(true);
  });

  it('protects Hong Kong dollar amounts and escaped dollars from being read as math', () => {
    for (const text of [
      '入場費 $50，成人票 $80',
      'HK$100 及 HK$200',
      'US$20 and $30',
      'It costs \\$5 or \\$10',
      '$5 to $10',
    ]) {
      expect(findLatexSpans(text), text).toHaveLength(0);
      const runs = splitTextIntoMathRuns(text, { mode: 'C', mathExamMode: false });
      expect(runs.every((r) => r.kind !== 'math'), text).toBe(true);
      expect(runs.map((r) => r.text).join('')).toBe(text);
    }
    // real math next to a price still works without swallowing the price
    expect(findLatexSpans('售價 $50，即 $x+1$').map((s) => s.tex)).toEqual(['x+1']);
    expect(findLatexSpans('Price is $50, and $x+1$ is the answer.').map((s) => s.tex)).toEqual([
      'x+1',
    ]);
    expect(findLatexSpans('If cost is $50, then $y = 2$.').map((s) => s.tex)).toEqual(['y = 2']);
  });

  it('does not treat spans containing Chinese as LaTeX', () => {
    expect(findLatexSpans('$x = 3 厘米$')).toHaveLength(0);
  });

  it('keeps runs verbatim and flags delimited LaTeX runs', () => {
    const input = '化簡 $\\frac{a}{b}$，答案為 \\(x^2\\)。';
    const runs = splitTextIntoMathRuns(input, { mode: 'C', mathExamMode: false });
    expect(runs.map((r) => r.text).join('')).toBe(input);
    const mathRuns = runs.filter((r) => r.kind === 'math');
    expect(mathRuns.map((r) => r.latex)).toEqual(['\\frac{a}{b}', 'x^2']);
  });

  it('translates delimited LaTeX with the same braille as the direct MathML route', () => {
    const phrases = translator.translateParagraphForward('求 $\\frac{a}{b}$ 的值', opts);
    expect(phrases.map((p) => p.text).join('')).toBe('求 $\\frac{a}{b}$ 的值');
    const expected = math.translateMathML(latexToMathml('\\frac{a}{b}'), { uebGrade: 2 });
    const joined = phrases.map((p) => p.braille).join('');
    expect(joined).toContain(expected);
    expect(joined).toMatch(BRAILLE_ONLY_RE);
  });

  it('handles integrals, sums, binomials, cases, matrices and set symbols', () => {
    for (const tex of [
      '\\int_0^1 x^2\\,dx',
      '\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}',
      '\\binom{n}{k}',
      '\\begin{cases} x+y=3 \\\\ x-y=1 \\end{cases}',
      '\\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}',
      'A \\cup B',
      '\\lim_{x\\to 0} \\frac{\\sin x}{x}=1',
    ]) {
      const phrases = translator.translateParagraphForward(`$${tex}$`, opts);
      const braille = phrases.map((p) => p.braille).join('');
      expect(braille.length, tex).toBeGreaterThan(0);
      expect(braille, tex).toMatch(BRAILLE_ONLY_RE);
      expect(phrases.map((p) => p.text).join('')).toBe(`$${tex}$`);
    }
  });

  it('applies to English modes and ignores the exam-mode switch', () => {
    for (const mathExamMode of [false, true]) {
      const phrases = translator.translateParagraphForward('Solve $x^2=4$.', {
        mode: 'ueb-g2',
        englishSubMode: 'ueb-g2',
        mathExamMode,
      });
      expect(phrases.map((p) => p.text).join('')).toBe('Solve $x^2=4$.');
      expect(phrases.map((p) => p.braille).join('')).not.toContain('$');
    }
  });

  it('routes bare advanced LaTeX commands to Temml', () => {
    expect(needsTemml('\\int_0^1 x dx')).toBe(true);
    expect(needsTemml('\\frac{1}{2}')).toBe(false);
    const phrases = translator.translateParagraphForward('\\sum_{i=1}^{n} i', opts);
    expect(phrases.map((p) => p.braille).join('')).toMatch(BRAILLE_ONLY_RE);
  });

  it('never throws while a formula is half-typed', () => {
    expect(() => translator.translateParagraphForward('$\\frac{1}{$', opts)).not.toThrow();
    expect(() => translator.translateParagraphForward('$\\begin{cases} x$', opts)).not.toThrow();
    expect(() => translator.translateParagraphForward('$$', opts)).not.toThrow();
  });

  it('keeps the plain linear syntax unchanged when no LaTeX delimiters are used', () => {
    const plain = translator.translateParagraphForward('(a) 2x^2 + 8x + 1 = 0', {
      ...opts,
      mathExamMode: true,
    });
    expect(plain.map((p) => p.braille).join('')).toBe('⠐⠣⠁⠐⠜⠀⠼⠃⠭⠔⠼⠃⠐⠖⠼⠓⠭⠐⠖⠼⠁⠀⠐⠶⠀⠼⠚');
  });

  it('imports .tex documents, keeping math on one line and dropping layout commands', () => {
    const tex = [
      '\\documentclass{article}',
      '\\begin{document}',
      '\\section{第一題}',
      '求 $x^2 + 1$ 的值。 % comment',
      '',
      '\\textbf{解}：',
      '\\[',
      '  \\int_0^1 x\\,dx',
      '\\]',
      '\\begin{enumerate}',
      '\\item 入場費 \\$50',
      '\\end{enumerate}',
      '\\end{document}',
    ].join('\n');
    const result = importLatexDocument(new TextEncoder().encode(tex), 'tex');
    expect(result.mathCount).toBe(2);
    expect(result.paragraphs).toContain('第一題');
    expect(result.paragraphs).toContain('求 $x^2 + 1$ 的值。');
    expect(result.paragraphs.join('\n')).not.toMatch(/documentclass|comment|\\section|\\textbf/);
    expect(result.paragraphs.some((p) => p.includes('\\[ \\int_0^1 x\\,dx \\]'))).toBe(true);
    expect(result.paragraphs.some((p) => p.startsWith('• ') && p.includes('$50'))).toBe(true);
  });

  it('imports Markdown with multi-line $$ blocks', () => {
    const md = ['# 題目', '', '**求** $a+b$：', '', '$$', 'x = \\frac{-b}{2a}', '$$', '', '- 售價 $50'].join('\n');
    const result = importLatexDocument(new TextEncoder().encode(md), 'md');
    expect(result.mathCount).toBe(2);
    expect(result.paragraphs).toContain('題目');
    expect(result.paragraphs).toContain('求 $a+b$：');
    expect(result.paragraphs).toContain('$$ x = \\frac{-b}{2a} $$');
    expect(result.paragraphs).toContain('• 售價 $50');
  });

  it('translates display math environments cleanly without fallback or bogus counter markers', () => {
    const alignUnstarred = translator
      .translateParagraphForward('\\begin{align} x+y &= 3 \\\\ x-y &= 1 \\end{align}', opts)
      .map((p) => p.braille)
      .join('');
    const alignStarred = translator
      .translateParagraphForward('\\begin{align*} x+y &= 3 \\\\ x-y &= 1 \\end{align*}', opts)
      .map((p) => p.braille)
      .join('');
    expect(alignUnstarred).toBe(alignStarred);
    expect(alignUnstarred).toMatch(BRAILLE_ONLY_RE);
    expect(alignUnstarred).not.toContain('⠬');

    for (const tex of [
      '\\begin{equation} E = mc^2 \\end{equation}',
      '\\begin{gather} a=1 \\\\ b=2 \\end{gather}',
      '\\begin{displaymath} x+1 \\end{displaymath}',
      '\\begin{math} x+1 \\end{math}',
    ]) {
      const brl = translator
        .translateParagraphForward(tex, opts)
        .map((p) => p.braille)
        .join('');
      expect(brl.length, tex).toBeGreaterThan(0);
      expect(brl, tex).toMatch(BRAILLE_ONLY_RE);
      expect(brl, tex).not.toContain('⠬');
      // Guard against falling back to English spelling of "begin"
      expect(brl, tex).not.toContain('⠆⠛⠊⠝');
    }
  });

  it('handles Chinese adjacency spacing around inline LaTeX and suppresses trailing blank before punctuation', () => {
    const mid = translator.translateParagraphForward('求$x^2+1$的值', opts);
    expect(mid.map((p) => p.text).join('')).toBe('求$x^2+1$的值');
    const midBrl = mid.map((p) => p.braille).join('');
    const mathBrl = math.translateMathML(latexToMathml('x^2+1'), { uebGrade: 2 });
    expect(midBrl).toContain(`⠀${mathBrl}⠀`);

    const endPunct = translator.translateParagraphForward('求$x^2+1$。', opts);
    const endBrl = endPunct.map((p) => p.braille).join('');
    expect(endBrl).toContain(`⠀${mathBrl}⠿`);
    expect(endBrl).not.toContain(`${mathBrl}⠀⠿`);
  });

  it('strips comments after \\\\ and metadata commands while keeping escaped percents', () => {
    const tex = [
      '\\documentclass{article}',
      '\\begin{document}',
      'x + y = 3 \\\\% comment',
      '',
      '折扣為 50\\%。\\label{eq:1}',
      '\\includegraphics[width=0.5\\textwidth]{fig1.png}',
      '\\begin{proof}',
      '由題意得 $x = 1$。',
      '\\end{proof}',
      '\\end{document}',
    ].join('\n');
    const result = importLatexDocument(new TextEncoder().encode(tex), 'tex');
    const joined = result.paragraphs.join('\n');
    expect(joined).not.toMatch(/comment|eq:1|fig1\.png|proof/);
    expect(joined).toContain('50%');
    expect(joined).toContain('x + y = 3');
    expect(joined).toContain('$x = 1$');
  });

  it('unescapes \\$ to literal $ in Cantonese and English modes while preserving literal backslash in comp6/comp8', () => {
    const plainC = translator.translateParagraphForward('售價 $50', opts).map((p) => p.braille).join('');
    const escapedC = translator.translateParagraphForward('售價 \\$50', opts);
    expect(escapedC.map((p) => p.text).join('')).toBe('售價 \\$50');
    expect(escapedC.map((p) => p.braille).join('')).toBe(plainC);

    const plainEn = translator
      .translateParagraphForward('It costs $5 or $10.', {
        mode: 'ueb-g2',
        englishSubMode: 'ueb-g2',
        mathExamMode: false,
      })
      .map((p) => p.braille)
      .join('');
    const escapedEn = translator.translateParagraphForward('It costs \\$5 or \\$10.', {
      mode: 'ueb-g2',
      englishSubMode: 'ueb-g2',
      mathExamMode: false,
    });
    expect(escapedEn.map((p) => p.text).join('')).toBe('It costs \\$5 or \\$10.');
    expect(escapedEn.map((p) => p.braille).join('')).toBe(plainEn);

    const compBrl = translator
      .translateParagraphForward('\\$50', {
        mode: 'comp6',
        englishSubMode: 'ueb-g2',
        mathExamMode: false,
      })
      .map((p) => p.braille)
      .join('');
    expect(compBrl).toBe(louis.translate('\\$50', 'comp6'));
    expect(compBrl).not.toBe(louis.translate('$50', 'comp6'));
  });

  it('preserves curly braces outside math spans when importing Markdown files', () => {
    const md = ['# 筆記', '', '集合 {a, b} 與 \\frac{1}{2}', '', '公式 $x^{2}$ 完'].join('\n');
    const result = importLatexDocument(new TextEncoder().encode(md), 'md');
    expect(result.paragraphs).toContain('集合 {a, b} 與 \\frac{1}{2}');
    expect(result.paragraphs).toContain('公式 $x^{2}$ 完');
  });

  it('handles rejected CJK spans, nested environments, escaped delimiters, inline math env, unbraced accents, and .tex \\$ preservation', () => {
    // Rejected CJK-containing $$ and $ spans must advance past their closing delimiter
    const spansDouble = findLatexSpans('$$中文$$ and $$x^2$$');
    expect(spansDouble).toHaveLength(1);
    expect(spansDouble[0]!.tex).toBe('x^2');

    const spansSingle = findLatexSpans('$中文$,$x^2$');
    expect(spansSingle).toHaveLength(1);
    expect(spansSingle[0]!.tex).toBe('x^2');

    // Nested environments of the same name match the outer \end{pmatrix}
    const nested = '\\begin{pmatrix} a & \\begin{pmatrix} 1 \\\\ 2 \\end{pmatrix} \\\\ c & d \\end{pmatrix}';
    const nestedSpans = findLatexSpans(nested);
    expect(nestedSpans).toHaveLength(1);
    expect(nested.slice(nestedSpans[0]!.start, nestedSpans[0]!.end)).toBe(nested);
    const nestedBrl = translator
      .translateParagraphForward(nested, opts)
      .map((p) => p.braille)
      .join('');
    expect(nestedBrl).toMatch(BRAILLE_ONLY_RE);
    expect(nestedBrl.length).toBeGreaterThan(0);

    // Escaped backslash before ) (`\\)`) must not terminate `\(...\)`
    const escDelim = '\\( a \\\\) + b \\)';
    const escSpans = findLatexSpans(escDelim);
    expect(escSpans).toHaveLength(1);
    expect(escDelim.slice(escSpans[0]!.start, escSpans[0]!.end)).toBe(escDelim);

    // \begin{math} stays inline (no display="block"), while \begin{displaymath} is block
    expect(latexToMathml('\\begin{math} x + 1 \\end{math}')).not.toContain('display="block"');
    expect(latexToMathml('\\begin{displaymath} x + 1 \\end{displaymath}')).toContain('display="block"');

    // Unbraced accents route to Temml while braced accents stay on the linear parser
    expect(needsTemml('\\bar x')).toBe(true);
    expect(needsTemml('\\bar{x}')).toBe(false);
    const barBrl = translator.translateParagraphForward('\\bar x', { ...opts, mathExamMode: true }).map((p) => p.braille).join('');
    expect(barBrl).toMatch(BRAILLE_ONLY_RE);
    expect(barBrl.length).toBeGreaterThan(0);

    // .tex import keeps \$ escaped so two prices in one paragraph do not form a LaTeX math span
    const texTwoPrices = '\\begin{document}\n甲買了 \\$50，乙買了 \\$100。\n\\end{document}';
    const texImported = importLatexDocument(new TextEncoder().encode(texTwoPrices), 'tex');
    expect(texImported.mathCount).toBe(0);
    expect(texImported.paragraphs[0]).toContain('\\$50');
    expect(texImported.paragraphs[0]).toContain('\\$100');
    const twoPriceRuns = splitTextIntoMathRuns(texImported.paragraphs[0]!, { mode: 'C', mathExamMode: false });
    expect(twoPriceRuns.some((r) => r.kind === 'math')).toBe(false);
  });
});
