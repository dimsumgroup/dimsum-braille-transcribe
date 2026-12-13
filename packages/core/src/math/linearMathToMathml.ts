/**
 * Linear "做法 C" Math Expression Parser -> Presentation MathML.
 *
 * Converts intuitively typed or imported math expressions such as:
 *   `y = -2x^2 - 5x + k`
 *   `\frac{1}{(p^2q)^3(pq^4)^{-2}}`
 *   `1/u + 2/v = 3/f`, `7/12`, `f(20/9)`
 *   `√(\frac{x}{4x+5})`, `\sqrt[3]{27}`
 *   `log_9(P(1)P(2)...P(m)) < -100`
 *   `∠ABD = 35°`, `45 cm^3`, `AC⊥DE`, `△AFD ≅ △AFE`
 *   `L_1 : x + hy - 11 = 0`, `3 - 2α`, `a + bi`
 * into clean Presentation MathML ready for DAISY MathCAT UEB Technical Braille.
 */

import { normalizeMathUnicodeAlnum } from './symbolFontMap.js';
import { escapeXml } from './xmlMiniDom.js';

const MATH_FUNCTIONS = new Set([
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'log',
  'ln',
  'lg',
  'lim',
  'exp',
  'max',
  'min',
  'sup',
  'inf',
  'det',
  'gcd',
  'lcm',
  'arg',
  'deg',
  'dim',
  'ker',
  'mod',
]);

const UNIT_WORDS = new Set([
  'mm',
  'cm',
  'dm',
  'km',
  'mg',
  'kg',
  'ml',
  'cl',
  'dl',
  'hz',
  'khz',
  'mhz',
  'ghz',
  'min',
  'hr',
  'sec',
  'rad',
  'pa',
  'kpa',
  'kw',
  'kj',
  'ms',
  'mol',
  'm',
  'g',
  's',
  'l',
  'h',
]);

const UNICODE_SUPERSCRIPTS: Record<string, string> = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  '⁼': '=',
  '⁽': '(',
  '⁾': ')',
  'ⁿ': 'n',
  'ⁱ': 'i',
};

const UNICODE_SUBSCRIPTS: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '₊': '+',
  '₋': '-',
  '₌': '=',
  '₍': '(',
  '₎': ')',
  'ₐ': 'a',
  'ₑ': 'e',
  'ₕ': 'h',
  'ᵢ': 'i',
  'ⱼ': 'j',
  'ₖ': 'k',
  'ₗ': 'l',
  'ₘ': 'm',
  'ₙ': 'n',
  'ₒ': 'o',
  'ₚ': 'p',
  'ᵣ': 'r',
  'ₛ': 's',
  'ₜ': 't',
  'ᵤ': 'u',
  'ᵥ': 'v',
  'ₓ': 'x',
};

const VULGAR_FRACTIONS: Record<string, [string, string]> = {
  '½': ['1', '2'],
  '⅓': ['1', '3'],
  '⅔': ['2', '3'],
  '¼': ['1', '4'],
  '¾': ['3', '4'],
  '⅕': ['1', '5'],
  '⅖': ['2', '5'],
  '⅗': ['3', '5'],
  '⅘': ['4', '5'],
  '⅙': ['1', '6'],
  '⅚': ['5', '6'],
  '⅛': ['1', '8'],
  '⅜': ['3', '8'],
  '⅝': ['5', '8'],
  '⅞': ['7', '8'],
};

const BINARY_OPERATORS = new Set([
  '+',
  '-',
  '=',
  '≠',
  '<',
  '>',
  '≤',
  '≥',
  '≈',
  '≅',
  '≡',
  '∝',
  '∼',
  '±',
  '∓',
  '×',
  '÷',
  '⋅',
  '∗',
  '*',
  '⊥',
  '∥',
  '∈',
  '∉',
  '⊂',
  '⊆',
  '⊄',
  '⊃',
  '⊇',
  '∪',
  '∩',
  '→',
  '←',
  '↔',
  '⇒',
  '⇐',
  '⇔',
  ',',
  ';',
  ':',
]);

const PREFIX_MATH_SYMBOLS = new Set(['∠', '△', '▽', '∴', '∵', '¬', '∀', '∃', '∂', '∇', '∑', '∏', '∫']);

function isLatinLetter(ch: string): boolean {
  return (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z');
}

function isGreekLetter(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  return (cp >= 0x0370 && cp <= 0x03ff) || (cp >= 0x1f00 && cp <= 0x1fff);
}

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

/** Expand compact Unicode superscripts/subscripts like `x²` -> `x^{2}`, `L₁` -> `L_{1}`, `⁻¹` -> `^{-1}`. */
function preprocessLinearMath(input: string): string {
  let out = normalizeMathUnicodeAlnum(input)
    .replace(/\u2013/g, '-') // En-dash inside math -> minus
    .replace(/\u2212/g, '-') // Unicode minus -> ASCII minus for uniform parsing
    .replace(/\u00b7/g, '⋅') // Middle dot inside math -> multiplication dot operator
    .replace(/×/g, '×')
    .replace(/÷/g, '÷')
    .replace(/\s*\.\.\.\s*/g, '…')
    .replace(/\*\*/g, '^');

  // Expand consecutive Unicode superscript chars into ^{...}
  let expanded = '';
  const chars = Array.from(out);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    if (ch in UNICODE_SUPERSCRIPTS) {
      let sup = UNICODE_SUPERSCRIPTS[ch]!;
      while (i + 1 < chars.length && chars[i + 1]! in UNICODE_SUPERSCRIPTS) {
        i++;
        sup += UNICODE_SUPERSCRIPTS[chars[i]!]!;
      }
      expanded += sup.length === 1 && !/[-+=()]/.test(sup) ? `^${sup}` : `^{${sup}}`;
    } else if (ch in UNICODE_SUBSCRIPTS) {
      let sub = UNICODE_SUBSCRIPTS[ch]!;
      while (i + 1 < chars.length && chars[i + 1]! in UNICODE_SUBSCRIPTS) {
        i++;
        sub += UNICODE_SUBSCRIPTS[chars[i]!]!;
      }
      expanded += sub.length === 1 && !/[-+=()]/.test(sub) ? `_${sub}` : `_{${sub}}`;
    } else if (ch === '℃') {
      expanded += '°C';
    } else if (ch === '℉') {
      expanded += '°F';
    } else {
      expanded += ch;
    }
  }
  out = expanded;

  // Support compact LaTeX commands without braces only for `\frac a b` style edge cases (rare)
  // Support common LaTeX operator commands if pasted
  out = out
    .replace(/\\times\b/g, ' × ')
    .replace(/\\div\b/g, ' ÷ ')
    .replace(/\\pm\b/g, ' ± ')
    .replace(/\\mp\b/g, ' ∓ ')
    .replace(/\\leq?\b/g, ' ≤ ')
    .replace(/\\geq?\b/g, ' ≥ ')
    .replace(/\\neq?\b/g, ' ≠ ')
    .replace(/\\approx\b/g, ' ≈ ')
    .replace(/\\cong\b/g, ' ≅ ')
    .replace(/\\perp\b/g, ' ⊥ ')
    .replace(/\\parallel\b/g, ' ∥ ')
    .replace(/\\angle\b/g, '∠')
    .replace(/\\triangle\b/g, '△')
    .replace(/\\infty\b/g, '∞')
    .replace(/\\pi\b/g, 'π')
    .replace(/\\theta\b/g, 'θ')
    .replace(/\\alpha\b/g, 'α')
    .replace(/\\beta\b/g, 'β')
    .replace(/\\gamma\b/g, 'γ')
    .replace(/\\cdot\b/g, '⋅')
    .replace(/\\left(?![A-Za-z])\s*\./g, '')
    .replace(/\\right(?![A-Za-z])\s*\./g, '')
    .replace(/\\left(?![A-Za-z])\s*/g, '')
    .replace(/\\right(?![A-Za-z])\s*/g, '')
    .replace(/\\(sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|log|ln|lim)\b/g, '$1');

  return out.trim();
}

interface ParsedExpr {
  mml: string;
  /** Number of top-level nodes inside `mml` so caller knows whether `<mrow>` is needed for msup/msub/mfrac. */
  nodeCount: number;
  precedesSpaceBefore?: boolean;
}

function asSingleMathmlNode(expr: ParsedExpr): string {
  if (!expr.mml) return '<mrow></mrow>';
  return expr.nodeCount === 1 ? expr.mml : `<mrow>${expr.mml}</mrow>`;
}

const MAX_LINEAR_DEPTH = 48;

class LinearMathParser {
  private pos = 0;
  private readonly chars: string[];

  constructor(
    private readonly src: string,
    private readonly depth = 0,
  ) {
    this.chars = Array.from(src);
  }

  private peek(offset = 0): string | undefined {
    return this.chars[this.pos + offset];
  }

  private skipSpaces(): boolean {
    let skipped = false;
    while (this.pos < this.chars.length && /\s/.test(this.chars[this.pos]!)) {
      this.pos++;
      skipped = true;
    }
    return skipped;
  }

  private readBalancedBraces(): string {
    this.skipSpaces();
    if (this.peek() !== '{') return '';
    this.pos++; // skip {
    let depth = 1;
    let out = '';
    while (this.pos < this.chars.length && depth > 0) {
      const ch = this.chars[this.pos++]!;
      if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) break;
      }
      out += ch;
    }
    return out;
  }

  private readBalancedBrackets(): string {
    this.skipSpaces();
    if (this.peek() !== '[') return '';
    this.pos++;
    let depth = 1;
    let out = '';
    while (this.pos < this.chars.length && depth > 0) {
      const ch = this.chars[this.pos++]!;
      if (ch === '[') depth++;
      else if (ch === ']') {
        depth--;
        if (depth === 0) break;
      }
      out += ch;
    }
    return out;
  }

  private readBalancedParens(): string {
    this.skipSpaces();
    if (this.peek() !== '(') return '';
    this.pos++;
    let depth = 1;
    let out = '';
    while (this.pos < this.chars.length && depth > 0) {
      const ch = this.chars[this.pos++]!;
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0) break;
      }
      out += ch;
    }
    return out;
  }

  private parseSubExpr(subSrc: string): ParsedExpr {
    if (this.depth >= MAX_LINEAR_DEPTH) {
      const escaped = escapeXml(subSrc);
      return escaped ? { mml: `<mi>${escaped}</mi>`, nodeCount: 1 } : { mml: '', nodeCount: 0 };
    }
    return new LinearMathParser(subSrc, this.depth + 1).parseAll();
  }

  parseAll(): ParsedExpr {
    const nodes: string[] = [];
    let lastKind: 'none' | 'num' | 'ident' | 'op' | 'group' | 'script' = 'none';

    const pushNode = (mml: string, kind: typeof lastKind) => {
      nodes.push(mml);
      lastKind = kind;
    };

    while (this.pos < this.chars.length) {
      const hadSpace = this.skipSpaces();
      if (this.pos >= this.chars.length) break;

      // Read a base atom/term, attach any `_`/`^` scripts, and handle immediate `/` fractions!
      const baseItem = this.readAtomWithScripts(hadSpace, lastKind);
      if (!baseItem) break;

      // Check for inline slash fraction `A / B` (WITHOUT crossing binary operators, parens, spaces around + - = etc.)
      // Keep `7/12`, `1/u`, `y/2`, `(x+1)/(x-1)`, `sin^2(x)/2` grouped as `<mfrac>`,
      // while compound measurement units (`60 km/h`, `9.8 m/s^2`, `2.5 g/cm^3`) keep inline solidus `<mo>/</mo>`.
      const savePos = this.pos;
      this.skipSpaces();
      if (this.peek() === '/') {
        this.pos++; // consume '/'
        const denHadSpace = this.skipSpaces();
        const denItem = this.readAtomWithScripts(
          denHadSpace,
          baseItem.isUnit ? 'unit-slash' : 'op',
        );
        if (denItem) {
          if (baseItem.hasLeadingSpace) {
            nodes.push('<mspace width="0.25em"/>');
          }
          if (baseItem.isUnit && denItem.isUnit) {
            for (const n of baseItem.nodes) {
              nodes.push(n);
            }
            nodes.push('<mo>/</mo>');
            for (const n of denItem.nodes) {
              nodes.push(n);
            }
            lastKind = 'group';
            continue;
          }
          const numNode = baseItem.wrappedParenInner
            ? asSingleMathmlNode(baseItem.wrappedParenInner)
            : asSingleMathmlNode(baseItem.expr);
          const denNode = denItem.wrappedParenInner
            ? asSingleMathmlNode(denItem.wrappedParenInner)
            : asSingleMathmlNode(denItem.expr);
          const fracExpr: ParsedExpr = {
            mml: `<mfrac>${numNode}${denNode}</mfrac>`,
            nodeCount: 1,
          };
          pushNode(fracExpr.mml, 'group');
          continue;
        }
        // Fallback if `/` had nothing after it
        this.pos = savePos;
      } else {
        this.pos = savePos;
      }

      if (baseItem.hasLeadingSpace) {
        nodes.push('<mspace width="0.25em"/>');
      }
      for (const n of baseItem.nodes) {
        nodes.push(n);
      }
      lastKind = baseItem.kind;
    }

    return { mml: nodes.join(''), nodeCount: nodes.length };
  }

  private readAtomWithScripts(
    hadSpaceBefore: boolean,
    prevKind: 'none' | 'num' | 'ident' | 'op' | 'group' | 'script' | 'unit-slash',
  ): {
    expr: ParsedExpr;
    nodes: string[];
    kind: 'num' | 'ident' | 'op' | 'group' | 'script';
    wrappedParenInner?: ParsedExpr;
    isUnit?: boolean;
    hasLeadingSpace?: boolean;
  } | null {
    const ch = this.peek();
    if (!ch) return null;

    // Closing delimiters are handled by caller (`parseAll` stops? Wait: top-level unbalanced `)` shouldn't freeze loop)
    if (ch === ')' || ch === ']' || ch === '}') {
      this.pos++;
      const node = `<mo>${escapeXml(ch)}</mo>`;
      return { expr: { mml: node, nodeCount: 1 }, nodes: [node], kind: 'op' };
    }

    // Check commands starting with '\'
    if (ch === '\\') {
      const rest = this.chars.slice(this.pos).join('');
      if (rest.startsWith('\\frac')) {
        this.pos += 5;
        const numSrc = this.readBalancedBraces();
        const denSrc = this.readBalancedBraces();
        const num = this.parseSubExpr(numSrc);
        const den = this.parseSubExpr(denSrc);
        const mml = `<mfrac>${asSingleMathmlNode(num)}${asSingleMathmlNode(den)}</mfrac>`;
        return this.attachTrailingScripts(
          { mml, nodeCount: 1 },
          [mml],
          'group',
        );
      }
      if (rest.startsWith('\\sqrt')) {
        this.pos += 5;
        this.skipSpaces();
        let rootDeg = '';
        if (this.peek() === '[') {
          rootDeg = this.readBalancedBrackets();
        }
        this.skipSpaces();
        const radSrc = this.peek() === '{' ? this.readBalancedBraces() : (this.chars[this.pos++] ?? '');
        const rad = this.parseSubExpr(radSrc);
        const mml = rootDeg
          ? `<mroot>${asSingleMathmlNode(rad)}${asSingleMathmlNode(this.parseSubExpr(rootDeg))}</mroot>`
          : `<msqrt>${asSingleMathmlNode(rad)}</msqrt>`;
        return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'group');
      }
      if (rest.startsWith('\\bar{') || rest.startsWith('\\overline{')) {
        const cmdLen = rest.startsWith('\\overline') ? 9 : 4;
        this.pos += cmdLen;
        const inner = this.parseSubExpr(this.readBalancedBraces());
        const mml = `<mover accent="true">${asSingleMathmlNode(inner)}<mo>‾</mo></mover>`;
        return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'group');
      }
      if (rest.startsWith('\\vec{') || rest.startsWith('\\hat{')) {
        const op = rest.startsWith('\\vec') ? '→' : '^';
        this.pos += 4;
        const inner = this.parseSubExpr(this.readBalancedBraces());
        const mml = `<mover accent="true">${asSingleMathmlNode(inner)}<mo>${op}</mo></mover>`;
        return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'group');
      }
    }

    // Radical symbol √(...) or √x or ∛ or ∜
    if (ch === '√' || ch === '∛' || ch === '∜') {
      this.pos++;
      this.skipSpaces();
      let innerExpr: ParsedExpr;
      if (this.peek() === '(') {
        const innerSrc = this.readBalancedParens();
        innerExpr = this.parseSubExpr(innerSrc);
      } else if (this.peek() === '{') {
        const innerSrc = this.readBalancedBraces();
        innerExpr = this.parseSubExpr(innerSrc);
      } else {
        const single = this.readAtomWithScripts(false, 'op');
        innerExpr = single ? single.expr : { mml: '<mi></mi>', nodeCount: 1 };
      }
      const mml =
        ch === '∛'
          ? `<mroot>${asSingleMathmlNode(innerExpr)}<mn>3</mn></mroot>`
          : ch === '∜'
            ? `<mroot>${asSingleMathmlNode(innerExpr)}<mn>4</mn></mroot>`
            : `<msqrt>${asSingleMathmlNode(innerExpr)}</msqrt>`;
      return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'group');
    }

    // Grouping (...) -> check if followed cleanly by scripts or used as numerator/denominator of `/`
    if (ch === '(') {
      const innerSrc = this.readBalancedParens();
      const innerExpr = this.parseSubExpr(innerSrc);
      const parenMml = `<mo>(</mo>${innerExpr.mml}<mo>)</mo>`;
      const wrappedExpr: ParsedExpr = { mml: parenMml, nodeCount: 2 + innerExpr.nodeCount };
      const res = this.attachTrailingScripts(wrappedExpr, [parenMml], 'group');
      if (res.kind !== 'script') {
        return { ...res, wrappedParenInner: innerExpr };
      }
      return res;
    }

    // Grouping [...] or {...}
    if (ch === '[') {
      const innerSrc = this.readBalancedBrackets();
      const innerExpr = this.parseSubExpr(innerSrc);
      const mml = `<mo>[</mo>${innerExpr.mml}<mo>]</mo>`;
      return this.attachTrailingScripts({ mml, nodeCount: 2 + innerExpr.nodeCount }, [mml], 'group');
    }

    if (ch === '{') {
      const innerSrc = this.readBalancedBraces();
      const innerExpr = this.parseSubExpr(innerSrc);
      return this.attachTrailingScripts(innerExpr, [innerExpr.mml], 'group');
    }

    // Absolute value `|...|`
    if (ch === '|') {
      // Find matching '|' before end of expression
      let closeIdx = -1;
      let pDepth = 0;
      for (let i = this.pos + 1; i < this.chars.length; i++) {
        const c = this.chars[i]!;
        if (c === '(' || c === '[') pDepth++;
        else if (c === ')' || c === ']') {
          if (pDepth === 0) break;
          pDepth--;
        } else if (c === '|' && pDepth === 0) {
          closeIdx = i;
          break;
        }
      }
      if (closeIdx > this.pos + 1) {
        const innerSrc = this.chars.slice(this.pos + 1, closeIdx).join('');
        this.pos = closeIdx + 1;
        const innerExpr = this.parseSubExpr(innerSrc);
        const mml = `<mo>|</mo>${innerExpr.mml}<mo>|</mo>`;
        return this.attachTrailingScripts({ mml, nodeCount: 2 + innerExpr.nodeCount }, [mml], 'group');
      }
      this.pos++;
      const mml = '<mo>|</mo>';
      return { expr: { mml, nodeCount: 1 }, nodes: [mml], kind: 'op' };
    }

    // Vulgar fraction chars (½ ¾ ...)
    if (ch in VULGAR_FRACTIONS) {
      this.pos++;
      const [n, d] = VULGAR_FRACTIONS[ch]!;
      const mml = `<mfrac><mn>${n}</mn><mn>${d}</mn></mfrac>`;
      return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'group');
    }

    // Numeric literal (attach optional trailing subscript/superscript too, e.g. `2^3` or `10^-2`)
    if (isDigit(ch)) {
      let j = this.pos + 1;
      while (j < this.chars.length) {
        const c = this.chars[j]!;
        if (
          isDigit(c) ||
          (c === '.' && j + 1 < this.chars.length && isDigit(this.chars[j + 1]!))
        ) {
          j++;
        } else {
          break;
        }
      }
      const numStr = this.chars.slice(this.pos, j).join('');
      this.pos = j;
      const mml = `<mn>${numStr}</mn>`;
      return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'num');
    }

    // Colon in `L_1 : x + hy - 11 = 0` -> include thin space after colon to match MathCAT sample 14!
    if (ch === ':') {
      this.pos++;
      const mml = '<mo>:</mo><mspace width="0.25em"/>';
      return { expr: { mml, nodeCount: 2 }, nodes: [mml], kind: 'op' };
    }

    // Binary / comparison / punctuation operators
    if (BINARY_OPERATORS.has(ch) || PREFIX_MATH_SYMBOLS.has(ch) || ch === '…' || ch === '°' || ch === '′' || ch === '″' || ch === '%' || ch === '!') {
      this.pos++;
      // Binary `/` handled in parseAll
      const outCh = ch === '*' ? '⋅' : ch;
      const mml = `<mo>${escapeXml(outCh)}</mo>`;
      return { expr: { mml, nodeCount: 1 }, nodes: [mml], kind: 'op' };
    }

    // Greek single letter
    if (isGreekLetter(ch)) {
      this.pos++;
      const mml = `<mi>${escapeXml(ch)}</mi>`;
      return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'ident');
    }

    // Infinity symbol
    if (ch === '∞' || ch === '∅') {
      this.pos++;
      const tag = ch === '∅' ? 'mi' : 'mi';
      const mml = `<${tag}>${escapeXml(ch)}</${tag}>`;
      return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'ident');
    }

    // Latin identifiers (units, functions, geometric uppercase names, or single-letter variables)
    if (isLatinLetter(ch)) {
      // Scan contiguous mixed-case Latin letters first so SI units like `Hz`, `kPa`, `mL`, `kW`, `min`, `sec`
      // are recognized in unit contexts before MATH_FUNCTIONS or uppercase/lowercase splitting.
      let mixEnd = this.pos + 1;
      while (mixEnd < this.chars.length && isLatinLetter(this.chars[mixEnd]!)) {
        mixEnd++;
      }
      const mixedWord = this.chars.slice(this.pos, mixEnd).join('');
      const mixedLower = mixedWord.toLowerCase();

      if (UNIT_WORDS.has(mixedLower)) {
        let hasSlashToUnit = false;
        if (mixedWord.length >= 2) {
          let k = mixEnd;
          while (k < this.chars.length && (this.chars[k] === ' ' || this.chars[k] === '\t')) k++;
          if (k < this.chars.length && this.chars[k] === '/') {
            k++;
            while (k < this.chars.length && (this.chars[k] === ' ' || this.chars[k] === '\t')) k++;
            let mEnd = k;
            while (mEnd < this.chars.length && isLatinLetter(this.chars[mEnd]!)) {
              mEnd++;
            }
            const rhsUnit = this.chars.slice(k, mEnd).join('').toLowerCase();
            if (UNIT_WORDS.has(rhsUnit)) {
              hasSlashToUnit = true;
            }
          }
        }
        const isNumberThenUnit = hadSpaceBefore && prevKind === 'num';
        const isDenominatorUnit = prevKind === 'unit-slash';
        if (isNumberThenUnit || isDenominatorUnit || hasSlashToUnit) {
          this.pos = mixEnd;
          const unitMi = `<mi class="MathML-unit">${mixedWord}</mi>`;
          const scripted = this.attachTrailingScripts({ mml: unitMi, nodeCount: 1 }, [unitMi], 'ident');
          const hasLeadingSpace = isNumberThenUnit
            ? true
            : hasSlashToUnit
              ? hadSpaceBefore && prevKind !== 'none' && prevKind !== 'op'
              : false;
          return {
            ...scripted,
            isUnit: true,
            hasLeadingSpace,
          };
        }
      }

      // Check if uppercase word of >=2 letters (e.g. `ABD`, `AFD`, `AC`, `DE`)
      if (ch >= 'A' && ch <= 'Z') {
        let j = this.pos + 1;
        while (j < this.chars.length && this.chars[j]! >= 'A' && this.chars[j]! <= 'Z') {
          j++;
        }
        const word = this.chars.slice(this.pos, j).join('');
        this.pos = j;
        const mml = `<mi>${word}</mi>`;
        return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'ident');
      }

      // Lowercase run (could be function `sin`/`cos`/`log`/`ln` or implicit mult `mn`/`pq`/`bi`)
      let j = this.pos + 1;
      while (j < this.chars.length && this.chars[j]! >= 'a' && this.chars[j]! <= 'z') {
        j++;
      }
      const lowerRun = this.chars.slice(this.pos, j).join('');

      // Check prefix match for known function names (e.g. `sinx` or `log_9` or `cos`)
      const matchedFunc = Array.from(MATH_FUNCTIONS).find(
        (fn) => lowerRun === fn || lowerRun.startsWith(fn),
      );
      if (matchedFunc && (lowerRun === matchedFunc || lowerRun.length > matchedFunc.length)) {
        this.pos += matchedFunc.length;
        const mml = `<mi>${matchedFunc}</mi>`;
        return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'ident');
      }

      // Default: single lowercase variable char (`m`, `n`, `x`, `y`, `k`, `p`, `q`, `b`, `i`) so implicit mult `3mn` -> `<mn>3</mn><mi>m</mi><mi>n</mi>`
      this.pos++;
      const mml = `<mi>${ch}</mi>`;
      return this.attachTrailingScripts({ mml, nodeCount: 1 }, [mml], 'ident');
    }

    // Unknown char -> emit as `<mo>`
    this.pos++;
    const mml = `<mo>${escapeXml(ch)}</mo>`;
    return { expr: { mml, nodeCount: 1 }, nodes: [mml], kind: 'op' };
  }

  private readScriptAtom(): ParsedExpr {
    this.skipSpaces();
    const ch = this.peek();
    if (!ch) return { mml: '<mi></mi>', nodeCount: 1 };
    if (ch === '{') {
      return this.parseSubExpr(this.readBalancedBraces());
    }
    if (ch === '\\') {
      const atom = this.readAtomWithScripts(false, 'op');
      return atom ? atom.expr : { mml: '<mi></mi>', nodeCount: 1 };
    }
    if (ch === '-') {
      this.pos++;
      const next = this.readScriptAtom();
      return {
        mml: `<mo>-</mo>${next.mml}`,
        nodeCount: 1 + next.nodeCount,
      };
    }
    if (isDigit(ch)) {
      let j = this.pos + 1;
      while (j < this.chars.length && isDigit(this.chars[j]!)) j++;
      const num = this.chars.slice(this.pos, j).join('');
      this.pos = j;
      return { mml: `<mn>${num}</mn>`, nodeCount: 1 };
    }
    this.pos++;
    if (isLatinLetter(ch) || isGreekLetter(ch)) {
      return { mml: `<mi>${escapeXml(ch)}</mi>`, nodeCount: 1 };
    }
    return { mml: `<mo>${escapeXml(ch)}</mo>`, nodeCount: 1 };
  }

  private attachTrailingScripts(
    base: ParsedExpr,
    baseNodes: string[],
    baseKind: 'num' | 'ident' | 'op' | 'group' | 'script',
  ): {
    expr: ParsedExpr;
    nodes: string[];
    kind: 'num' | 'ident' | 'op' | 'group' | 'script';
  } {
    let sub: ParsedExpr | null = null;
    let sup: ParsedExpr | null = null;

    // Allow scripts like `x_1^2`, `x^2_1`, or chained `x^2` (without spaces before `_`/`^`)
    while (this.pos < this.chars.length) {
      const save = this.pos;
      this.skipSpaces();
      const sym = this.peek();
      if (sym === '_' && !sub) {
        this.pos++;
        sub = this.readScriptAtom();
      } else if (sym === '^' && !sup) {
        this.pos++;
        sup = this.readScriptAtom();
      } else {
        this.pos = save;
        break;
      }
    }

    if (!sub && !sup) {
      return { expr: base, nodes: baseNodes, kind: baseKind };
    }

    const baseNode = asSingleMathmlNode(base);
    let wrappedMml: string;
    if (sub && sup) {
      wrappedMml = `<msubsup>${baseNode}${asSingleMathmlNode(sub)}${asSingleMathmlNode(sup)}</msubsup>`;
    } else if (sub) {
      wrappedMml = `<msub>${baseNode}${asSingleMathmlNode(sub)}</msub>`;
    } else {
      wrappedMml = `<msup>${baseNode}${asSingleMathmlNode(sup!)}</msup>`;
    }

    return {
      expr: { mml: wrappedMml, nodeCount: 1 },
      nodes: [wrappedMml],
      kind: 'script',
    };
  }
}

/**
 * Convert a linear "做法 C" math expression into Presentation MathML (`<math>...</math>`).
 */
export function linearMathToMathml(linearText: string): string {
  const prepared = preprocessLinearMath(linearText);
  if (!prepared) return '<math></math>';
  const parsed = new LinearMathParser(prepared).parseAll();
  return `<math>${parsed.mml}</math>`;
}
