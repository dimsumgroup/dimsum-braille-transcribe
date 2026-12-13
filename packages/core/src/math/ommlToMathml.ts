/**
 * Word OOXML Equation (OMML `<m:oMath>` / `<m:oMathPara>`) converter.
 *
 * Converts Microsoft Word equations into:
 *  1. Clean Presentation MathML (for DAISY MathCAT UEB Math Braille)
 *  2. Intuitive hybrid print display text ("做法 C": `7/12`, `y = -2x^2 - 5x + k` for simple
 *     expressions; `\frac{...}{...}` and `√(...)` for complex nested expressions)
 */

import {
  decodeSymbolFontString,
  decodeWordSymElement,
  normalizeMathUnicodeAlnum,
} from './symbolFontMap.js';
import {
  escapeXml,
  findChild,
  findChildren,
  getAttr,
  getTextContent,
  parseXml,
  type XmlElementNode,
} from './xmlMiniDom.js';

export interface ConvertedMath {
  mathml: string;
  displayText: string;
}

const KNOWN_FUNCTIONS = new Set([
  'sin',
  'cos',
  'tan',
  'csc',
  'sec',
  'cot',
  'arcsin',
  'arccos',
  'arctan',
  'sinh',
  'cosh',
  'tanh',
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

const KNOWN_UNITS = new Set([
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
  'deg',
  'pa',
  'kpa',
]);

const OPERATOR_CHARS = new Set([
  '+',
  '-',
  '−',
  '–',
  '=',
  '<',
  '>',
  '≤',
  '≥',
  '≠',
  '≈',
  '≡',
  '≅',
  '∼',
  '∝',
  '±',
  '∓',
  '×',
  '÷',
  '⋅',
  '∗',
  '⊥',
  '∥',
  '∠',
  '△',
  '▽',
  '∴',
  '∵',
  '∈',
  '∉',
  '⊂',
  '⊆',
  '⊄',
  '⊃',
  '⊇',
  '∪',
  '∩',
  '∅',
  '→',
  '←',
  '↔',
  '⇒',
  '⇐',
  '⇔',
  '(',
  ')',
  '[',
  ']',
  '{',
  '}',
  '|',
  '‖',
  ',',
  ';',
  ':',
  '!',
  '°',
  '′',
  '″',
  '%',
  '…',
  '∂',
  '∇',
  '√',
  '∞',
]);

interface Fragment {
  mml: string;
  disp: string;
}

function wrapMrowIfMulti(mml: string): string {
  const trimmed = mml.trim();
  if (!trimmed) return '<mrow></mrow>';
  const openMatch = /^<([a-zA-Z0-9:-]+)(?:\s[^>]*)?(\/?)>/.exec(trimmed);
  if (!openMatch) return `<mrow>${trimmed}</mrow>`;
  if (openMatch[2] === '/') {
    return openMatch[0].length === trimmed.length ? trimmed : `<mrow>${trimmed}</mrow>`;
  }
  let depth = 1;
  let i = openMatch[0].length;
  while (i < trimmed.length) {
    const lt = trimmed.indexOf('<', i);
    if (lt < 0) break;
    if (trimmed.startsWith('<!--', lt)) {
      const endComment = trimmed.indexOf('-->', lt + 4);
      if (endComment < 0) return `<mrow>${trimmed}</mrow>`;
      i = endComment + 3;
      continue;
    }
    const gt = trimmed.indexOf('>', lt + 1);
    if (gt < 0) return `<mrow>${trimmed}</mrow>`;
    if (trimmed[lt + 1] === '/') {
      depth--;
      if (depth === 0) {
        return gt === trimmed.length - 1 ? trimmed : `<mrow>${trimmed}</mrow>`;
      }
    } else if (trimmed[lt + 1] !== '!' && trimmed[lt + 1] !== '?' && trimmed[gt - 1] !== '/') {
      depth++;
    }
    i = gt + 1;
  }
  return `<mrow>${trimmed}</mrow>`;
}

function tokenizeInlineMathText(
  rawText: string,
  options: { isNormalText?: boolean; isSymbolFont?: boolean } = {},
): Fragment {
  let text = options.isSymbolFont ? decodeSymbolFontString(rawText) : rawText;
  text = normalizeMathUnicodeAlnum(text).replace(/\r\n?|\n/g, ' ');

  if (!text) return { mml: '', disp: '' };

  if (options.isNormalText) {
    const trimmed = text.trim();
    if (!trimmed) return { mml: '', disp: text };
    // Detect standalone unit in `<m:rPr><m:nor/></m:rPr><m:t xml:space="preserve"> cm</m:t>`
    const lower = trimmed.toLowerCase();
    if (
      /^[a-zA-Z]+$/.test(trimmed) &&
      (KNOWN_UNITS.has(lower) || trimmed === 'm' || trimmed === 'g' || trimmed === 's' || trimmed === 'L')
    ) {
      return {
        mml: `<mspace width="0.25em"/><mi class="MathML-unit">${escapeXml(trimmed)}</mi>`,
        disp: text.startsWith(' ') ? ` ${trimmed}` : trimmed,
      };
    }
    if (KNOWN_FUNCTIONS.has(trimmed)) {
      return { mml: `<mi>${escapeXml(trimmed)}</mi>`, disp: trimmed };
    }
    // Mixed operators + normal letters
    if (/^[0-9]+(?:\.[0-9]+)?$/.test(trimmed)) {
      return { mml: `<mn>${escapeXml(trimmed)}</mn>`, disp: text };
    }
    if (/^[^\s]+$/.test(trimmed) && OPERATOR_CHARS.has(trimmed)) {
      const mmlOp = trimmed === '−' || trimmed === '–' ? '-' : trimmed;
      return { mml: `<mo>${escapeXml(mmlOp)}</mo>`, disp: trimmed === '−' ? '-' : trimmed };
    }
  }

  let mml = '';
  let disp = '';
  let i = 0;

  while (i < text.length) {
    const ch = text[i]!;

    if (ch === ' ' || ch === '\u00a0' || ch === '\u2009' || ch === '\u202f') {
      if (disp.length > 0 && !disp.endsWith(' ')) {
        disp += ' ';
      }
      i++;
      continue;
    }

    // Ellipsis ...
    if (text.startsWith('...', i)) {
      mml += '<mo>…</mo>';
      disp += '...';
      i += 3;
      continue;
    }

    // Multi-char operators >= <= != == etc. (rare in OMML, just in case)
    if (text.startsWith('>=', i)) {
      mml += '<mo>≥</mo>';
      disp += ' ≥ ';
      i += 2;
      continue;
    }
    if (text.startsWith('<=', i)) {
      mml += '<mo>≤</mo>';
      disp += ' ≤ ';
      i += 2;
      continue;
    }

    // Number literal
    if (ch >= '0' && ch <= '9') {
      let j = i + 1;
      while (j < text.length) {
        const c = text[j]!;
        if ((c >= '0' && c <= '9') || (c === '.' && j + 1 < text.length && text[j + 1]! >= '0' && text[j + 1]! <= '9')) {
          j++;
        } else {
          break;
        }
      }
      const num = text.slice(i, j);
      mml += `<mn>${num}</mn>`;
      disp += num;
      i = j;
      continue;
    }

    // Latin letters
    if ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z')) {
      let j = i + 1;
      while (
        j < text.length &&
        ((text[j]! >= 'A' && text[j]! <= 'Z') || (text[j]! >= 'a' && text[j]! <= 'z'))
      ) {
        j++;
      }
      const word = text.slice(i, j);
      if (KNOWN_FUNCTIONS.has(word)) {
        mml += `<mi>${word}</mi>`;
        disp += word;
      } else if (/^[A-Z]{2,}$/.test(word)) {
        // Geometric segments / points like AC, DE, ABD, AFD
        mml += `<mi>${word}</mi>`;
        disp += word;
      } else if (KNOWN_UNITS.has(word.toLowerCase()) && /\d\s*$/.test(disp)) {
        mml += `<mspace width="0.25em"/><mi class="MathML-unit">${word}</mi>`;
        disp += (disp.endsWith(' ') ? '' : ' ') + word;
      } else {
        // Split mixed/lowercase identifiers per symbol (`mn` -> `<mi>m</mi><mi>n</mi>`, `ABc` -> `<mi>AB</mi><mi>c</mi>`)
        let k = 0;
        while (k < word.length) {
          if (word[k]! >= 'A' && word[k]! <= 'Z') {
            let u = k + 1;
            while (u < word.length && word[u]! >= 'A' && word[u]! <= 'Z') u++;
            mml += `<mi>${word.slice(k, u)}</mi>`;
            k = u;
          } else {
            mml += `<mi>${word[k]}</mi>`;
            k++;
          }
        }
        disp += word;
      }
      i = j;
      continue;
    }

    // Greek / Cyrillic symbols
    if ((ch >= '\u0370' && ch <= '\u03ff') || (ch >= '\u0400' && ch <= '\u04ff')) {
      mml += `<mi>${escapeXml(ch)}</mi>`;
      disp += ch;
      i++;
      continue;
    }

    // Minus / en-dash
    if (ch === '-' || ch === '−' || ch === '–') {
      mml += '<mo>-</mo>';
      disp += '-';
      i++;
      continue;
    }

    // Other operators & symbols
    if (OPERATOR_CHARS.has(ch)) {
      mml += `<mo>${escapeXml(ch)}</mo>`;
      disp += ch;
      i++;
      continue;
    }

    // Fallback text/symbol
    mml += `<mo>${escapeXml(ch)}</mo>`;
    disp += ch;
    i++;
  }

  return { mml, disp };
}

function isSimpleFractionAtom(disp: string): boolean {
  return /^[A-Za-z0-9α-ωΑ-Ω.]{1,8}$/.test(disp);
}

function formatScriptArgDisplay(subDisp: string): string {
  const trimmed = subDisp.trim();
  if (/^[A-Za-z0-9]$/.test(trimmed) || /^[α-ωΑ-Ω]$/.test(trimmed)) {
    return trimmed;
  }
  return `{${trimmed}}`;
}

function prettyLinearMathSpacing(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  // Binary / comparison operators get single surrounding spaces; keep unary minus tight
  s = s.replace(/\s*(=|≠|≤|≥|≈|≅|≡|∝|<|>|±|×|÷|\+)\s*/g, ' $1 ');
  s = s.replace(/\s*:\s*/g, ' : ');
  // Hyphen/minus: space around binary minus, keep tight after =, <, >, (, [, {, :, start, or operators
  s = s.replace(/([A-Za-z0-9)\]}°α-ωΑ-Ω′″])\s*-\s*([A-Za-z0-9(\[{√α-ωΑ-Ω\\])/g, '$1 - $2');
  s = s.replace(/\s+/g, ' ').trim();
  // Tighten inside exponent/subscript braces like `^{-2}` or `{n + 1}` -> `^{-2}`
  s = s.replace(/\^\{\s*-\s+/g, '^{-');
  s = s.replace(/_\{\s*-\s+/g, '_{-');
  // Tighten parens immediately around inner operators: `( x )` -> `(x)`, `, ` preserved
  s = s.replace(/\(\s+/g, '(').replace(/\s+\)/g, ')');
  s = s.replace(/\[\s+/g, '[').replace(/\s+\]/g, ']');
  return s;
}

function convertOmmlChildren(nodes: XmlElementNode['children']): Fragment {
  let mml = '';
  let disp = '';
  for (const ch of nodes) {
    if (ch.kind !== 'element') continue;
    const part = convertOmmlElement(ch);
    mml += part.mml;
    disp += part.disp;
  }
  return { mml, disp };
}

function convertOmmlRun(el: XmlElementNode): Fragment {
  const rPrs = findChildren(el, 'rPr');
  const isNormal = rPrs.some((r) => Boolean(findChild(r, 'nor')));
  let isSymbolFont = false;
  for (const rPr of rPrs) {
    const fonts = findChild(rPr, 'rFonts');
    if (fonts) {
      const ascii = getAttr(fonts, 'w:ascii') ?? getAttr(fonts, 'ascii') ?? '';
      const hAnsi = getAttr(fonts, 'w:hAnsi') ?? getAttr(fonts, 'hAnsi') ?? '';
      if (ascii.toLowerCase() === 'symbol' || hAnsi.toLowerCase() === 'symbol') {
        isSymbolFont = true;
        break;
      }
    }
  }

  let mml = '';
  let disp = '';
  for (const child of el.children) {
    if (child.kind !== 'element') continue;
    if (child.localName === 't') {
      const txt = getTextContent(child);
      const part = tokenizeInlineMathText(txt, { isNormalText: isNormal, isSymbolFont });
      mml += part.mml;
      disp += part.disp;
    } else if (child.localName === 'sym') {
      const sym = decodeWordSymElement(
        getAttr(child, 'w:font') ?? getAttr(child, 'font'),
        getAttr(child, 'w:char') ?? getAttr(child, 'char'),
      );
      if (sym) {
        const part = tokenizeInlineMathText(sym, { isNormalText: isNormal });
        mml += part.mml;
        disp += part.disp;
      }
    }
  }
  return { mml, disp };
}

function convertOmmlElement(el: XmlElementNode): Fragment {
  switch (el.localName) {
    case 'oMath':
    case 'oMathPara':
    case 'e':
    case 'num':
    case 'den':
    case 'sup':
    case 'sub':
    case 'deg':
    case 'fName':
    case 'lim':
    case 'box': {
      return convertOmmlChildren(el.children);
    }

    case 'r':
      return convertOmmlRun(el);

    case 'f': {
      const numEl = findChild(el, 'num');
      const denEl = findChild(el, 'den');
      const num = numEl ? convertOmmlChildren(numEl.children) : { mml: '<mi></mi>', disp: '' };
      const den = denEl ? convertOmmlChildren(denEl.children) : { mml: '<mi></mi>', disp: '' };
      const mml = `<mfrac>${wrapMrowIfMulti(num.mml)}${wrapMrowIfMulti(den.mml)}</mfrac>`;
      const numDisp = num.disp.trim();
      const denDisp = den.disp.trim();
      const disp =
        isSimpleFractionAtom(numDisp) && isSimpleFractionAtom(denDisp)
          ? `${numDisp}/${denDisp}`
          : `\\frac{${numDisp}}{${denDisp}}`;
      return { mml, disp };
    }

    case 'sSup': {
      const baseEl = findChild(el, 'e');
      const supEl = findChild(el, 'sup');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '<mi></mi>', disp: '' };
      const sup = supEl ? convertOmmlChildren(supEl.children) : { mml: '<mn></mn>', disp: '' };
      const mml = `<msup>${wrapMrowIfMulti(base.mml)}${wrapMrowIfMulti(sup.mml)}</msup>`;
      const baseDisp = base.disp.trim();
      const supDisp = sup.disp.trim();
      return {
        mml,
        disp: `${baseDisp}^${formatScriptArgDisplay(supDisp)}`,
      };
    }

    case 'sSub': {
      const baseEl = findChild(el, 'e');
      const subEl = findChild(el, 'sub');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '<mi></mi>', disp: '' };
      const sub = subEl ? convertOmmlChildren(subEl.children) : { mml: '<mn></mn>', disp: '' };
      const mml = `<msub>${wrapMrowIfMulti(base.mml)}${wrapMrowIfMulti(sub.mml)}</msub>`;
      const baseDisp = base.disp.trim();
      const subDisp = sub.disp.trim();
      return {
        mml,
        disp: `${baseDisp}_${formatScriptArgDisplay(subDisp)}`,
      };
    }

    case 'sSubSup': {
      const baseEl = findChild(el, 'e');
      const subEl = findChild(el, 'sub');
      const supEl = findChild(el, 'sup');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '<mi></mi>', disp: '' };
      const sub = subEl ? convertOmmlChildren(subEl.children) : { mml: '<mn></mn>', disp: '' };
      const sup = supEl ? convertOmmlChildren(supEl.children) : { mml: '<mn></mn>', disp: '' };
      const mml = `<msubsup>${wrapMrowIfMulti(base.mml)}${wrapMrowIfMulti(sub.mml)}${wrapMrowIfMulti(sup.mml)}</msubsup>`;
      return {
        mml,
        disp: `${base.disp.trim()}_${formatScriptArgDisplay(sub.disp)}^${formatScriptArgDisplay(sup.disp)}`,
      };
    }

    case 'sPre': {
      const baseEl = findChild(el, 'e');
      const subEl = findChild(el, 'sub');
      const supEl = findChild(el, 'sup');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '<mi></mi>', disp: '' };
      const sub = subEl ? convertOmmlChildren(subEl.children) : { mml: '', disp: '' };
      const sup = supEl ? convertOmmlChildren(supEl.children) : { mml: '', disp: '' };
      const mml = `<mmultiscripts>${wrapMrowIfMulti(base.mml)}<mprescripts/>${sub.mml ? wrapMrowIfMulti(sub.mml) : '<none/>'}${sup.mml ? wrapMrowIfMulti(sup.mml) : '<none/>'}</mmultiscripts>`;
      const pre =
        (sub.disp.trim() ? `_${formatScriptArgDisplay(sub.disp)}` : '') +
        (sup.disp.trim() ? `^${formatScriptArgDisplay(sup.disp)}` : '');
      return { mml, disp: `${pre}${base.disp.trim()}` };
    }

    case 'rad': {
      const degEl = findChild(el, 'deg');
      const baseEl = findChild(el, 'e');
      const deg = degEl ? convertOmmlChildren(degEl.children) : { mml: '', disp: '' };
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '<mi></mi>', disp: '' };
      const baseDisp = base.disp.trim();
      if (deg.mml && deg.disp.trim()) {
        return {
          mml: `<mroot>${wrapMrowIfMulti(base.mml)}${wrapMrowIfMulti(deg.mml)}</mroot>`,
          disp: `\\sqrt[${deg.disp.trim()}]{${baseDisp}}`,
        };
      }
      return {
        mml: `<msqrt>${wrapMrowIfMulti(base.mml)}</msqrt>`,
        disp: `√(${baseDisp})`,
      };
    }

    case 'd': {
      const dPr = findChild(el, 'dPr');
      const begEl = dPr ? findChild(dPr, 'begChr') : undefined;
      const endEl = dPr ? findChild(dPr, 'endChr') : undefined;
      const sepEl = dPr ? findChild(dPr, 'sepChr') : undefined;
      const beg = (begEl ? getAttr(begEl, 'm:val') : undefined) ?? '(';
      const end = (endEl ? getAttr(endEl, 'm:val') : undefined) ?? ')';
      const sep = (sepEl ? getAttr(sepEl, 'm:val') : undefined) ?? '|';
      const args = findChildren(el, 'e').map((eNode) => convertOmmlChildren(eNode.children));
      const innerMml = args
        .map((a) => a.mml)
        .join(sep ? `<mo>${escapeXml(sep)}</mo>` : '');
      const innerDisp = args.map((a) => a.disp.trim()).join(sep);
      return {
        mml: `<mrow>${beg ? `<mo>${escapeXml(beg)}</mo>` : ''}${innerMml}${end ? `<mo>${escapeXml(end)}</mo>` : ''}</mrow>`,
        disp: `${beg}${innerDisp}${end}`,
      };
    }

    case 'func': {
      const fNameEl = findChild(el, 'fName');
      const baseEl = findChild(el, 'e');
      const fName = fNameEl ? convertOmmlChildren(fNameEl.children) : { mml: '', disp: '' };
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '', disp: '' };
      const fDisp = fName.disp.trim();
      const bDisp = base.disp.trim();
      const needsSpace =
        bDisp.length > 0 && !bDisp.startsWith('(') && !bDisp.startsWith('[') && !bDisp.startsWith('{');
      return {
        mml: `${fName.mml}${base.mml}`,
        disp: `${fDisp}${needsSpace ? ' ' : ''}${bDisp}`,
      };
    }

    case 'nary': {
      const pr = findChild(el, 'naryPr');
      const chrEl = pr ? findChild(pr, 'chr') : undefined;
      const op = (chrEl ? getAttr(chrEl, 'm:val') : undefined) || '∫';
      const subEl = findChild(el, 'sub');
      const supEl = findChild(el, 'sup');
      const baseEl = findChild(el, 'e');
      const sub = subEl ? convertOmmlChildren(subEl.children) : { mml: '', disp: '' };
      const sup = supEl ? convertOmmlChildren(supEl.children) : { mml: '', disp: '' };
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '', disp: '' };
      let opMml = `<mo>${escapeXml(op)}</mo>`;
      let opDisp = op;
      if (sub.mml && sup.mml) {
        opMml = `<msubsup>${opMml}${wrapMrowIfMulti(sub.mml)}${wrapMrowIfMulti(sup.mml)}</msubsup>`;
        opDisp += `_{${sub.disp.trim()}}^{${sup.disp.trim()}}`;
      } else if (sub.mml) {
        opMml = `<msub>${opMml}${wrapMrowIfMulti(sub.mml)}</msub>`;
        opDisp += `_${formatScriptArgDisplay(sub.disp)}`;
      } else if (sup.mml) {
        opMml = `<msup>${opMml}${wrapMrowIfMulti(sup.mml)}</msup>`;
        opDisp += `^${formatScriptArgDisplay(sup.disp)}`;
      }
      return {
        mml: `${opMml}${base.mml}`,
        disp: `${opDisp} ${base.disp.trim()}`.trim(),
      };
    }

    case 'limLow': {
      const baseEl = findChild(el, 'e');
      const limEl = findChild(el, 'lim');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '', disp: '' };
      const lim = limEl ? convertOmmlChildren(limEl.children) : { mml: '', disp: '' };
      return {
        mml: `<munder>${wrapMrowIfMulti(base.mml)}${wrapMrowIfMulti(lim.mml)}</munder>`,
        disp: `${base.disp.trim()}_{${lim.disp.trim()}}`,
      };
    }

    case 'limUpp': {
      const baseEl = findChild(el, 'e');
      const limEl = findChild(el, 'lim');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '', disp: '' };
      const lim = limEl ? convertOmmlChildren(limEl.children) : { mml: '', disp: '' };
      return {
        mml: `<mover>${wrapMrowIfMulti(base.mml)}${wrapMrowIfMulti(lim.mml)}</mover>`,
        disp: `${base.disp.trim()}^{${lim.disp.trim()}}`,
      };
    }

    case 'bar': {
      const barPr = findChild(el, 'barPr');
      const posEl = barPr ? findChild(barPr, 'pos') : undefined;
      const pos = (posEl ? getAttr(posEl, 'm:val') : undefined) ?? 'top';
      const baseEl = findChild(el, 'e');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '', disp: '' };
      if (pos === 'bot') {
        return {
          mml: `<munder accentunder="true">${wrapMrowIfMulti(base.mml)}<mo>_</mo></munder>`,
          disp: base.disp.trim(),
        };
      }
      return {
        mml: `<mover accent="true">${wrapMrowIfMulti(base.mml)}<mo>‾</mo></mover>`,
        disp: `${base.disp.trim()}\u0304`,
      };
    }

    case 'acc': {
      const accPr = findChild(el, 'accPr');
      const chrEl = accPr ? findChild(accPr, 'chr') : undefined;
      const chr = (chrEl ? getAttr(chrEl, 'm:val') : undefined) ?? '̂';
      const baseEl = findChild(el, 'e');
      const base = baseEl ? convertOmmlChildren(baseEl.children) : { mml: '', disp: '' };
      return {
        mml: `<mover accent="true">${wrapMrowIfMulti(base.mml)}<mo>${escapeXml(chr)}</mo></mover>`,
        disp: base.disp.trim(),
      };
    }

    case 'm': {
      const rows = findChildren(el, 'mr').map((mr) =>
        findChildren(mr, 'e').map((cell) => convertOmmlChildren(cell.children)),
      );
      const rowMml = rows
        .map((r) => `<mtr>${r.map((c) => `<mtd>${c.mml}</mtd>`).join('')}</mtr>`)
        .join('');
      const rowDisp = rows.map((r) => r.map((c) => c.disp.trim()).join(', ')).join('; ');
      return {
        mml: `<mtable>${rowMml}</mtable>`,
        disp: `[${rowDisp}]`,
      };
    }

    case 'eqArr': {
      const eqs = findChildren(el, 'e').map((eNode) => convertOmmlChildren(eNode.children));
      return {
        mml: `<mtable>${eqs.map((q) => `<mtr><mtd>${q.mml}</mtd></mtr>`).join('')}</mtable>`,
        disp: eqs.map((q) => q.disp.trim()).join('; '),
      };
    }

    default:
      return convertOmmlChildren(el.children);
  }
}

/** Convert an `<m:oMath>` or `<m:oMathPara>` XML element node into MathML + "做法 C" display text. */
export function ommlNodeToMath(node: XmlElementNode): ConvertedMath {
  if (node.localName === 'oMathPara') {
    const oMaths = findChildren(node, 'oMath');
    if (oMaths.length === 1) {
      return ommlNodeToMath(oMaths[0]!);
    }
    const parts = oMaths.map((om) => convertOmmlChildren(om.children)).filter((p) => p.mml.trim().length > 0);
    if (parts.length === 0) {
      return { mathml: '', displayText: '' };
    }
    return {
      mathml: `<math>${parts.map((p) => p.mml).join('<mspace width="1em"/>')}</math>`,
      displayText: prettyLinearMathSpacing(parts.map((p) => p.disp).join(' ; ')),
    };
  }

  const frag = convertOmmlChildren(node.children);
  if (!frag.mml.trim()) {
    return { mathml: '', displayText: '' };
  }
  return {
    mathml: `<math>${frag.mml}</math>`,
    displayText: prettyLinearMathSpacing(frag.disp),
  };
}

/** Convert an OMML XML string snippet (`<m:oMath>...</m:oMath>`) into MathML + "做法 C" display text. */
export function ommlXmlToMath(xml: string): ConvertedMath {
  const root = parseXml(xml);
  if (!root) {
    return { mathml: '', displayText: '' };
  }
  return ommlNodeToMath(root);
}
