/**
 * Smart Dual-Trigger Math Expression Detector (`mathDetector.ts`).
 *
 * Allows teachers to stay in Cantonese (`C`) or English (`ueb-g1`/`ueb-g2`) mode WITHOUT
 * ever switching modes manually for formulas:
 *  - Rule A (Always active in non-computer modes): Unambiguous math (explicit `\frac{...}{...}`,
 *    `\sqrt{...}`, dedicated Unicode math symbols `× ÷ ± − ≠ ≤ ≥ ≈ ≅ √ ∠ △ ⊥ ∥ ° π α β Γ ² ³ ½ ...`)
 *    and their surrounding formula tokens are routed to UEB Math.
 *  - Rule B (Active when `mathExamMode: true`): Keyboard linear math syntax (`-`, `–`, `/`, `^`, `_`,
 *    `=`, `<`, `>`, `+`, `f(x)`, `sin`/`cos`/`log`/`ln`, `45 cm^3`, isolated single-letter variables
 *    in Cantonese mode) routes to UEB Math, while literary question numbering (`1.`, `(a)`, `(b)`)
 *    and URLs/emails stay normal literary UEB.
 *  - When `mathExamMode: false`, ambiguous ASCII tokens (`2025-2026`, `男/女`, `3/5`, `exam_01`)
 *    remain ordinary literary/Cantonese text.
 *
 * Guarantee: `runs.map(r => r.text).join('') === input` ALWAYS holds verbatim.
 */

import type { BrailleMode } from '../braille/encoding.js';
import { isCjkChar } from '../cantonese/forward.js';
import { CANTONESE_PUNCTUATION } from '../cantonese/punctuation.js';
import { findLatexSpans } from './latex.js';

export type TextRunKind = 'cantonese' | 'english' | 'math';

export interface ClassifiedRun {
  kind: TextRunKind;
  /** Verbatim substring of the input (including any LaTeX delimiters). */
  text: string;
  /** TeX source (delimiters removed) when this math run came from a delimited LaTeX span. */
  latex?: string;
  /** True for display-style delimiters (`$$...$$`, `\[...\]`, `\begin{...}`). */
  latexDisplay?: boolean;
}

const UNAMBIGUOUS_MATH_CHARS = new Set([
  '×',
  '÷',
  '±',
  '∓',
  '−',
  '≠',
  '≤',
  '≥',
  '≈',
  '≅',
  '≡',
  '∝',
  '∼',
  '∞',
  '∠',
  '△',
  '▽',
  '⊥',
  '∥',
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
  '∂',
  '∇',
  '∑',
  '∏',
  '∫',
  '√',
  '∛',
  '∜',
  '°',
  '′',
  '″',
  '⋅',
  '∗',
  '⁰',
  '¹',
  '²',
  '³',
  '⁴',
  '⁵',
  '⁶',
  '⁷',
  '⁸',
  '⁹',
  '⁺',
  '⁻',
  '⁼',
  '⁽',
  '⁾',
  'ⁿ',
  'ⁱ',
  '₀',
  '₁',
  '₂',
  '₃',
  '₄',
  '₅',
  '₆',
  '₇',
  '₈',
  '₉',
  '₊',
  '₋',
  'ₙ',
  '½',
  '⅓',
  '⅔',
  '¼',
  '¾',
  '⅕',
  '⅖',
  '⅗',
  '⅘',
  '⅙',
  '⅚',
  '⅛',
  '⅜',
  '⅝',
  '⅞',
  'π',
  'θ',
  'α',
  'β',
  'γ',
  'δ',
  'ε',
  'λ',
  'μ',
  'ρ',
  'σ',
  'τ',
  'φ',
  'ω',
  'Γ',
  'Δ',
  'Θ',
  'Λ',
  'Σ',
  'Φ',
  'Ψ',
  'Ω',
]);

function isMathStyledCodepoint(cp: number): boolean {
  return (cp >= 0x1d400 && cp <= 0x1d7ff) || (cp >= 0x0391 && cp <= 0x03c9);
}

export function hasUnambiguousMathChar(ch: string): boolean {
  if (!ch) return false;
  if (UNAMBIGUOUS_MATH_CHARS.has(ch)) return true;
  const cp = ch.codePointAt(0)!;
  return isMathStyledCodepoint(cp);
}

function isNonCjkAtomChar(ch: string): boolean {
  if (!ch) return false;
  if (UNAMBIGUOUS_MATH_CHARS.has(ch)) return true;
  const cp = ch.codePointAt(0)!;
  if (isMathStyledCodepoint(cp)) return true;
  if ((cp >= 0x21 && cp <= 0x7e) || (cp >= 0x00c0 && cp <= 0x024f)) return true;
  if (ch === '\u2013' || ch === '…') {
    // Keep en-dash or ellipsis inside an active non-CJK expression if flanked later; caller handles prose `…`
    return true;
  }
  return false;
}

function isStrictNonCjkAtom(ch: string): boolean {
  return (
    Boolean(ch) &&
    !isCjkChar(ch) &&
    !(ch in CANTONESE_PUNCTUATION) &&
    isNonCjkAtomChar(ch) &&
    ch !== '\u2013' &&
    ch !== '…'
  );
}

function isUrlOrEmail(segment: string): boolean {
  return /^(https?:\/\/|www\.|[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/i.test(
    segment.trim(),
  );
}

const QUESTION_LABEL_PREFIX_RE =
  /^((?:\d{1,3}\.|[A-D]\.|[IVXivx]{1,4}\.|\((?:[a-z]{1,4}|[ivx]{1,4}|\d{1,3})\))(?:\s+(?=\((?:[a-z]{1,4}|[ivx]{1,4}|\d{1,3})\))|\s+|$))+/;

const TRAILING_PUNCT_RE = /([.,;:!?]+)$/;

const PURE_HYPHENATED_ENGLISH_WORD_RE = /^[a-z]{2,}(?:-[a-z]{2,})+$/i;
const PURE_SNAKE_CASE_RE = /^[a-z]{2,}(?:_[a-z]{2,})+$/i;

function isLiteraryProseToken(token: string, mathExamMode: boolean, mode: BrailleMode): boolean {
  const t = token.trim();
  if (!t) return true;
  if (isUrlOrEmail(t)) return true;
  if (containsUnambiguousMath(t)) return false;

  // Literary question / sub-question / MCQ labels
  if (/^(?:\d{1,3}\.|[A-D]\.|\((?:[a-z]{1,4}|[ivx]{1,4}|\d{1,3})\))$/i.test(t)) {
    return true;
  }

  // When mathExamMode is OFF, all remaining plain ASCII spans are non-math
  if (!mathExamMode) {
    return true;
  }

  // Plain whole English word (>= 2 letters) without math operators/scripts/units
  if (/^[A-Za-z]{2,}$/.test(t)) {
    // Function word followed by nothing is literary unless trig/log followed by argument elsewhere
    return true;
  }

  // Pure integers or decimals without operators (e.g. `2026`, `3.14`) are literary unless part of an equation
  if (/^\d+(?:\.\d+)?$/.test(t)) {
    return true;
  }

  // Hyphenated multi-letter English prose (`e-mail`, `well-known`, `multi-step`) -> literary
  if (PURE_HYPHENATED_ENGLISH_WORD_RE.test(t) && !/^(sin|cos|tan|log|ln)-/i.test(t)) {
    return true;
  }

  // `snake_case` multi-letter lowercase identifiers (`file_name`, `test_case`) -> literary
  if (PURE_SNAKE_CASE_RE.test(t) && !/^(log|lim)_/i.test(t)) {
    return true;
  }

  // Single ASCII letter: math variable ONLY in Cantonese mode (`C`) when not a literary `A.` etc.
  if (/^[A-Za-z]$/.test(t)) {
    return mode !== 'C';
  }

  // Check if contains math syntax/operators
  if (containsExamModeMath(t)) {
    return false;
  }

  return true;
}

function containsUnambiguousMath(text: string): boolean {
  if (/\\(?:frac|sqrt|times|div|pm|leq?|geq?|neq?|approx|cong|perp|parallel|angle|triangle|pi|theta|alpha|beta|bar|vec|hat|overline)\b/.test(text)) {
    return true;
  }
  // Advanced LaTeX (\int, \sum, \binom, \begin{cases}, \mathbb ...) handled by Temml
  if (
    /\\(?:int|iint|oint|sum|prod|lim|binom|dfrac|tfrac|cdots?|ldots|in|notin|subset|subseteq|supset|supseteq|cup|cap|emptyset|varnothing|forall|exists|infty|to|rightarrow|leftarrow|Rightarrow|Leftarrow|Leftrightarrow|mathbb|mathbf|mathrm|operatorname|overrightarrow|underline|widehat|widetilde|partial|nabla|delta|Delta|epsilon|varepsilon|lambda|Lambda|mu|sigma|Sigma|phi|varphi|Phi|omega|Omega|rho|tau|neg|land|lor|therefore|because|circ|degree|equiv|sim|propto)(?![A-Za-z])/.test(
      text,
    ) ||
    /\\begin\{[A-Za-z]+\*?\}/.test(text)
  ) {
    return true;
  }
  if (/√\s*[\(\{A-Za-z0-9\\]/.test(text)) {
    return true;
  }
  for (const ch of text) {
    if (hasUnambiguousMathChar(ch)) return true;
  }
  return false;
}

function containsExamModeMath(text: string): boolean {
  if (/[=<>^]/.test(text)) return true;
  if (/\\(?:frac|sqrt)\{/.test(text)) return true;
  // Subscripts like `L_1`, `log_9`, `x_n`, `a_{10}` (exclude lowercase snake_case handled separately)
  if (/(?:[A-Za-z0-9]|\\[A-Za-z]+)_(?:\{[^}]+\}|[A-Za-z0-9]+)/.test(text) && !PURE_SNAKE_CASE_RE.test(text)) {
    return true;
  }
  // Fractions/ratios `a/b` or `7/12` or `y/2` (not URL)
  if (!isUrlOrEmail(text) && /[A-Za-z0-9)\]}]\s*\/\s*[A-Za-z0-9(\[{]/.test(text)) {
    return true;
  }
  // Addition or subtraction (`+`, `-`, `–`) in math expression (not pure hyphenated prose word)
  if (/[+]/.test(text)) return true;
  if (/[-–]/.test(text) && !PURE_HYPHENATED_ENGLISH_WORD_RE.test(text)) {
    if (
      /(?:^|[(,[\s=<>])[-–]\d/.test(text) ||
      /[0-9)\]}A-Za-z°]\s*[-–]\s*[0-9(\[{A-Za-z√\\]/.test(text) ||
      /[-–][A-Za-z]/.test(text)
    ) {
      return true;
    }
  }
  // Function call notation `f(x)`, `P(1)`, `f(20/9)`, `log_9(...)`
  if (/\b[A-Za-z][A-Za-z0-9_]*\([^)]+\)/.test(text)) {
    return true;
  }
  // Trig/log followed by argument `sin x`, `cos θ`, `tan 45`
  if (/\b(?:sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|log|ln|lg)\b/i.test(text) && /\b(?:sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|log|ln|lg)\s+[A-Za-z0-9(\\]/i.test(text)) {
    return true;
  }
  // Implicit multiplication like `2x`, `3mn` (digit + single letters, not ordinal `1st`/`2nd`/`3rd`/`4th`)
  if (/\b\d+[A-Za-z]+\b/.test(text) && !/^\d+(?:st|nd|rd|th)$/i.test(text)) {
    return true;
  }
  return false;
}

function unwrapSingleOuterBracketPair(text: string): string {
  const s = text.trim();
  if (s.length < 2) return s;
  const open = s[0]!;
  const close = s[s.length - 1]!;
  if (!((open === '(' && close === ')') || (open === '[' && close === ']'))) {
    return s;
  }
  let depth = 0;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]!;
    if (ch === open) depth++;
    else if (ch === close) {
      depth--;
      if (depth === 0 && i < s.length - 1) {
        return s;
      }
    }
  }
  return depth === 0 ? s.slice(1, -1).trim() : s;
}

/**
 * High-priority whitelist protecting ordinary HK school / public exam header metadata
 * (academic years, dates, clock times, paper codes, class names, option lists, page/grade ranges,
 * phone numbers) from being misclassified as math even when `mathExamMode` is ON.
 */
function isProtectedNonMathSpan(
  text: string,
  prevCjkTail = '',
  nextCjkHead = '',
): boolean {
  let core = text.trim();
  if (!core) return false;
  if (!/\bpp?\.$/i.test(core)) {
    core = core.replace(/[.,;:!?]+$/, '').trim();
  }
  core = unwrapSingleOuterBracketPair(core);
  if (!/\bpp?\.$/i.test(core)) {
    core = core.replace(/[.,;:!?]+$/, '').trim();
  }
  if (!core) return false;

  if (/[=<>+^\\]/.test(core)) return false;

  // 1. Academic years (4-digit start): `2026-2027`, `2026–2027`, `2025/2026`, `2026-27`, `2022-23/`, `2026 - 2027`
  const tightYear = /^((?:19|20)\d{2})[-–/]((?:19|20)\d{2}|\d{2})\/?$/.exec(core);
  if (tightYear) {
    const startY = Number(tightYear[1]);
    let endY =
      tightYear[2]!.length === 2
        ? Math.floor(startY / 100) * 100 + Number(tightYear[2])
        : Number(tightYear[2]);
    if (tightYear[2]!.length === 2 && endY < startY) {
      endY += 100;
    }
    if (endY > startY && endY - startY <= 10) {
      return true;
    }
  }
  const spacedYear = /^((?:19|20)\d{2})\s+[-–/]\s+((?:19|20)\d{2})$/.exec(core);
  if (spacedYear) {
    const startY = Number(spacedYear[1]);
    const endY = Number(spacedYear[2]);
    if (endY > startY && endY - startY <= 5 && !/[算求簡解值等於為]$/.test(prevCjkTail)) {
      return true;
    }
  }

  // 2. 2-digit school academic years in CJK header/title context (`25-26 中四級`, `24/25 學年`)
  const shortYear = /^(\d{2})([-–/])(\d{2})(\/?)$/.exec(core);
  if (shortYear) {
    const sep = shortYear[2]!;
    const hasTrailSlash = shortYear[4] === '/';
    const diff = (Number(shortYear[3]) - Number(shortYear[1]) + 100) % 100;
    if (diff >= 1 && diff <= 2) {
      if (sep === '/') {
        if (
          hasTrailSlash ||
          /^(?:學?年|年度|學期)/.test(nextCjkHead) ||
          /(?:學?年|年度)$/.test(prevCjkTail)
        ) {
          return true;
        }
      } else if (/^[年學中小上下期考測卷]/.test(nextCjkHead) || /[年學度]$/.test(prevCjkTail)) {
        return true;
      }
    }
  }

  // 3. Calendar dates (`2026-12-13`, `2026/12/13`, `13/12/2026`, `08-05-2026`, plus `日期：13/12`)
  const ymdDate = /^((?:19|20)\d{2})([-/])(\d{1,2})\2(\d{1,2})$/.exec(core);
  if (ymdDate) {
    const month = Number(ymdDate[3]);
    const day = Number(ymdDate[4]);
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return true;
    }
  }
  const dmyDate = /^(\d{1,2})([-/])(\d{1,2})\2((?:19|20)\d{2})$/.exec(core);
  if (dmyDate) {
    const a = Number(dmyDate[1]);
    const b = Number(dmyDate[3]);
    if (a >= 1 && a <= 31 && b >= 1 && b <= 31 && (a <= 12 || b <= 12)) {
      return true;
    }
  }
  const shortDate = /^(\d{1,2})\/(\d{1,2})$/.exec(core);
  if (shortDate && /日期[:：︰]?$/.test(prevCjkTail)) {
    const a = Number(shortDate[1]);
    const b = Number(shortDate[2]);
    if (a >= 1 && a <= 31 && b >= 1 && b <= 31 && (a <= 12 || b <= 12)) {
      return true;
    }
  }

  // 4. Clock times & exam time ranges (`8:30 - 10:00`, `08:30–10:00`, `8:30 a.m. - 10:30 a.m.`)
  if (
    /^(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:a\.?m\.?|p\.?m\.?))?(?:\s*[-–~]\s*(?:[01]?\d|2[0-3]):[0-5]\d(?:\s*(?:a\.?m\.?|p\.?m\.?))?)?$/i.test(
      core,
    )
  ) {
    return true;
  }

  // 5. HK public & school exam paper codes (`2022-DSE`, `HKDSE 2026-MATH-CP 1`, `2022-TSA-MATH-9MC1(Q)-5`, `S4-MATH`)
  if (
    /(?:^|\s)(?:19|20)\d{2}-[A-Z]{2,}/.test(core) ||
    /^[PSFQ]\.?\d{1,2}-[A-Z]{2,}/i.test(core) ||
    /\b[A-Z]{3,}-(?:\d|[A-Z]{2,})/.test(core)
  ) {
    return true;
  }

  // 6. Grade / Form / Question ranges, page prefixes & CJK-quantified ranges
  const rangeCode = /^([PSFQ])\.?(\d{1,2})\s*[-–]\s*([PSFQ])\.?(\d{1,2})$/i.exec(core);
  if (
    rangeCode &&
    rangeCode[1]!.toUpperCase() === rangeCode[3]!.toUpperCase() &&
    Number(rangeCode[4]) > Number(rangeCode[2])
  ) {
    return true;
  }
  if (/^(?:pp?\.|Pages?)\s*\d+(?:\s*[-–/]\s*\d+)?$/i.test(core)) {
    return true;
  }
  const cjkRange = /^(\d{1,4})\s*([-–/])\s*(\d{1,4})$/.exec(core);
  if (cjkRange) {
    const a = Number(cjkRange[1]);
    const b = Number(cjkRange[3]);
    const sep = cjkRange[2]!;
    if (sep === '/') {
      if (
        a <= b &&
        ((prevCjkTail.endsWith('第') && /^[頁張版]/.test(nextCjkHead)) ||
          /頁數?[:：︰]?$/.test(prevCjkTail))
      ) {
        return true;
      }
    } else if (
      b > a &&
      ((prevCjkTail.endsWith('第') && /^[頁題段行章節條部組課]/.test(nextCjkHead)) ||
        /(?:頁數?|題號?|題目)[:：︰]?$/.test(prevCjkTail))
    ) {
      return true;
    }
  }

  // 7. HK class names (`6A 班`, `班別：4A`, `4A / 4B`) & MCQ / option slash lists (`A / B / C / D`, `T / F`)
  if (/^[1-6][A-H]$/.test(core)) {
    if (
      /^[班組室號]/.test(nextCjkHead) ||
      /(?:班[別級]?|中[一二三四五六]|小[一二三四五六])[:：︰]?$/.test(prevCjkTail)
    ) {
      return true;
    }
  }
  if (/^[1-6][A-H](?:\s*\/\s*[1-6][A-H])+$/.test(core)) {
    const tokens = core.split(/\s*\/\s*/);
    const sameGrade = tokens.every((tok) => tok[0] === tokens[0]![0]);
    if (
      tokens.length >= 3 ||
      sameGrade ||
      /^[班組室號]/.test(nextCjkHead) ||
      /班[別級]?[:：︰]?$/.test(prevCjkTail)
    ) {
      return true;
    }
  }
  if (
    /^[A-F](?:\s*\/\s*[A-F]){2,}$/.test(core) ||
    /^(?:T\s*\/\s*F|Y\s*\/\s*N|Yes\s*\/\s*No|True\s*\/\s*False|M\s*\/\s*F)$/i.test(core)
  ) {
    return true;
  }

  // 8. HK phone / fax numbers (`電話：2345-6789`, `Tel: 2345-6789`)
  if (
    /^(?:(?:Tel|Fax)\.?:?\s*)?\d{4}[-–]\d{4}$/i.test(core) &&
    (/^(?:Tel|Fax)/i.test(core) || /(?:電話|傳真|聯絡)[:：︰]?$/.test(prevCjkTail))
  ) {
    return true;
  }

  return false;
}

/**
 * Split a non-CJK segment (which may look like `(a) m^2 + 3mn - 28n^2` or `3. ` or `L_1 : x + hy - 11 = 0`)
 * into sub-runs (`english` vs `math`), preserving EVERY character verbatim (including spaces).
 */
function classifyNonCjkSpan(
  span: string,
  mode: BrailleMode,
  mathExamMode: boolean,
  prevCjkTail = '',
  nextCjkHead = '',
): ClassifiedRun[] {
  if (!span) return [];

  const runs: ClassifiedRun[] = [];
  let rest = span;

  // 1. Preserve leading question label (`3.`, `1.`, `(a)`, `4. (a)`, `(b)`) as literary English,
  //    but never strip parenthesized operands directly before a binary math operator (e.g. `(a) + b = c`, `(2) × 3 = 6`)
  if (!containsUnambiguousMath(rest.slice(0, 6)) || /^\d+\.\s+/.test(rest) || /^\([a-z0-9]+\)\s+/i.test(rest)) {
    const lm = QUESTION_LABEL_PREFIX_RE.exec(rest);
    if (lm && lm[0].trim().length > 0) {
      const fullLabel = lm[0];
      const trimmedLabel = fullLabel.replace(/\s+$/, '');
      const afterLabel = rest.slice(fullLabel.length);
      const isParenMathOperand =
        trimmedLabel.endsWith(')') && /^[+\-–−×÷=<>≤≥≠≈≡^/⋅·]/.test(afterLabel);
      if (!isParenMathOperand) {
        const trailingWs = fullLabel.slice(trimmedLabel.length);
        runs.push({ kind: 'english', text: trimmedLabel });
        if (trailingWs) {
          runs.push({ kind: 'cantonese', text: trailingWs });
        }
        rest = afterLabel;
        if (!rest) return runs;
      }
    }
  }

  // 2. If URL or Email, keep entire token as English
  if (isUrlOrEmail(rest)) {
    runs.push({ kind: 'english', text: rest });
    return runs;
  }

  // 3. Protect ordinary exam-header / administrative tokens even when `mathExamMode` is ON
  const hasExplicit = containsUnambiguousMath(rest);
  if (!hasExplicit && isProtectedNonMathSpan(rest, prevCjkTail, nextCjkHead)) {
    runs.push({ kind: 'english', text: rest });
    return runs;
  }

  // 4. Check if remaining span has Rule-A unambiguous math OR Rule-B exam math
  const hasExam = mathExamMode && containsExamModeMath(rest);

  if (!hasExplicit && !hasExam) {
    // No binary math operators or explicit markup; check literary vs isolated single letter in Cantonese mode
    if (!isLiteraryProseToken(rest, mathExamMode, mode)) {
      runs.push({ kind: 'math', text: rest });
    } else {
      runs.push({ kind: 'english', text: rest });
    }
    return runs;
  }

  // Preserve leading and outermost trailing whitespace BEFORE stripping trailing punctuation
  // so `x = 1 ,` preserves exact verbatim character order (`x = 1` + ` ` + `,`).
  const leadMatch = /^(\s+)/.exec(rest);
  if (leadMatch) {
    runs.push({ kind: 'cantonese', text: leadMatch[1]! });
    rest = rest.slice(leadMatch[1]!.length);
  }
  let trailWs = '';
  const outerTailMatch = /(\s+)$/.exec(rest);
  if (outerTailMatch) {
    trailWs = outerTailMatch[1]!;
    rest = rest.slice(0, rest.length - trailWs.length);
  }

  // Strip trailing sentence punctuation like `.` or `,` ONLY if not part of decimal/ellipsis like `...P(m)`
  let trailingPunct = '';
  const pm = TRAILING_PUNCT_RE.exec(rest);
  if (pm && !rest.endsWith('...') && !/\.\d+$/.test(rest)) {
    if (pm[1] === ',' || pm[1] === ';') {
      trailingPunct = pm[1];
      rest = rest.slice(0, rest.length - trailingPunct.length);
    } else if (pm[1] === '.' && rest.includes('=')) {
      trailingPunct = '.';
      rest = rest.slice(0, rest.length - 1);
    }
  }

  let beforePunctWs = '';
  if (trailingPunct) {
    const innerTailMatch = /(\s+)$/.exec(rest);
    if (innerTailMatch) {
      beforePunctWs = innerTailMatch[1]!;
      rest = rest.slice(0, rest.length - beforePunctWs.length);
    }
  }

  if (rest) {
    // In mixed English+Math sentences (e.g. `Solve y = 2x + 1 for x`), if mode !== 'C' and spaces separate
    // plain English words from math equation, split on word runs when plain words appear around equation!
    if (mode !== 'C' && /\s/.test(rest) && /[A-Za-z]{3,}\s+/.test(rest)) {
      splitEnglishProseAndMath(rest, mathExamMode, runs);
    } else {
      runs.push({ kind: 'math', text: rest });
    }
  }
  if (beforePunctWs) {
    runs.push({ kind: 'cantonese', text: beforePunctWs });
  }
  if (trailingPunct) {
    runs.push({ kind: 'english', text: trailingPunct });
  }
  if (trailWs) {
    runs.push({ kind: 'cantonese', text: trailWs });
  }

  return runs;
}

/**
 * Inside English modes (`ueb-g1`/`ueb-g2`) or multi-word ASCII spans, separate English prose words
 * (e.g. `Find the value of ` / ` where ` / `and `) from adjacent math formulas (`y = 2x + 1`).
 */
function splitEnglishProseAndMath(
  text: string,
  mathExamMode: boolean,
  out: ClassifiedRun[],
): void {
  // Split preserving whitespace tokens
  const parts = text.split(/(\s+)/);
  let bufKind: 'english' | 'math' | null = null;
  let buf = '';

  const flush = () => {
    if (!buf || !bufKind) return;
    out.push({ kind: bufKind, text: buf });
    bufKind = null;
    buf = '';
  };

  const isMathNeighbor = (tok: string | undefined): boolean => {
    if (!tok) return false;
    return /^[=<>+\-–−×÷±⊥∥≅≈≤≥≠]$/.test(tok) || containsExamModeMath(tok) || containsUnambiguousMath(tok);
  };

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]!;
    if (!part) continue;
    if (/^\s+$/.test(part)) {
      buf += part;
      continue;
    }

    const corePart = part.replace(/[.,;:!?]+$/, '');
    const explicit = containsUnambiguousMath(part);
    const protectedNonMath = !explicit && isProtectedNonMathSpan(part);
    const nextTok = parts[i + 2];
    const prevTok = parts[i - 2];

    const isMathToken =
      !protectedNonMath &&
      (explicit ||
        (mathExamMode &&
          (containsExamModeMath(part) ||
            /^[=<>+\-–−×÷±⊥∥≅≈≤≥≠]$/.test(corePart) ||
            (/^[A-Za-z]$/.test(corePart) && (isMathNeighbor(nextTok) || isMathNeighbor(prevTok))) ||
            (/^\d+(?:\.\d+)?$/.test(corePart) &&
              (isMathNeighbor(nextTok) ||
                isMathNeighbor(prevTok) ||
                (nextTok !== undefined && /^cm\^|km\^|m\^/i.test(nextTok)))))));

    const tokKind: 'english' | 'math' = isMathToken ? 'math' : 'english';
    if (bufKind === null) {
      bufKind = tokKind;
      buf = part;
    } else if (bufKind === tokKind) {
      buf += part;
    } else {
      // Keep separating whitespace between bufKind and tokKind outside the math run
      const wsTail = /(\s+)$/.exec(buf);
      if (wsTail) {
        buf = buf.slice(0, buf.length - wsTail[1]!.length);
        flush();
        out.push({ kind: 'english', text: wsTail[1]! });
        bufKind = tokKind;
        buf = part;
      } else {
        flush();
        bufKind = tokKind;
        buf = part;
      }
    }
  }
  flush();
}

/**
 * Split a full paragraph print string into contiguous `cantonese`, `english`, and `math` runs,
 * guaranteeing `runs.map(r => r.text).join('') === input`.
 */
export function splitTextIntoMathRuns(
  input: string,
  opts: { mode: BrailleMode; mathExamMode: boolean },
): ClassifiedRun[] {
  if (!input) return [];

  if (opts.mode === 'comp6' || opts.mode === 'comp8') {
    return [{ kind: 'english', text: input }];
  }

  // Delimited LaTeX (`$x^2$`, `\(..\)`, `\[..\]`, `\begin{cases}..`) is explicit math, regardless of
  // `mathExamMode`. Currency such as `$50` / `HK$100` is protected inside `findLatexSpans`.
  const spans = findLatexSpans(input);
  if (spans.length === 0) {
    return splitPlainTextIntoMathRuns(input, opts);
  }

  const out: ClassifiedRun[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start > cursor) {
      out.push(...splitPlainTextIntoMathRuns(input.slice(cursor, span.start), opts));
    }
    out.push({
      kind: 'math',
      text: input.slice(span.start, span.end),
      latex: span.tex,
      latexDisplay: span.display,
    });
    cursor = span.end;
  }
  if (cursor < input.length) {
    out.push(...splitPlainTextIntoMathRuns(input.slice(cursor), opts));
  }
  return out;
}

function splitPlainTextIntoMathRuns(
  input: string,
  opts: { mode: BrailleMode; mathExamMode: boolean },
): ClassifiedRun[] {
  if (!input) return [];

  // First pass: segment into raw CJK/Cantonese spans vs non-CJK spans
  // Note: `\u2026` (`…`) inside a math formula like `P(1)P(2)…P(m)` stays inside the non-CJK span
  // if preceded by ASCII/math chars and followed by ASCII/math chars!
  const chars = Array.from(input);
  const n = chars.length;
  const rawSpans: Array<{ isCjk: boolean; text: string }> = [];

  const isPartOfNonCjk = (idx: number): boolean => {
    const ch = chars[idx]!;
    if (isCjkChar(ch)) return false;
    if (ch in CANTONESE_PUNCTUATION) {
      // Allow `…` inside math like `P(2)…P(m)`
      if (ch === '…') {
        const prev = idx > 0 ? chars[idx - 1]! : '';
        const next = idx + 1 < n ? chars[idx + 1]! : '';
        return isNonCjkAtomChar(prev) && !isCjkChar(prev) && isNonCjkAtomChar(next) && !isCjkChar(next);
      }
      // Keep en-dash `–` inside math expressions, coords, negative numbers, and year/time ranges
      if (ch === '\u2013') {
        let p = idx - 1;
        while (p >= 0 && (chars[p] === ' ' || chars[p] === '\t')) p--;
        let q = idx + 1;
        while (q < n && (chars[q] === ' ' || chars[q] === '\t')) q++;
        const prevNonWs = p >= 0 ? chars[p]! : '';
        const nextNonWs = q < n ? chars[q]! : '';
        if (isStrictNonCjkAtom(prevNonWs) && isStrictNonCjkAtom(nextNonWs)) {
          return true;
        }
        if (opts.mathExamMode && idx + 1 < n && /[0-9A-Za-z(\\]/.test(chars[idx + 1]!)) {
          return true;
        }
        return false;
      }
      // Keep middle dot `·` inside math multiplication (`a²·a³`), never in Chinese names (`約翰·史密夫`)
      if (ch === '\u00B7') {
        const prev = idx > 0 ? chars[idx - 1]! : '';
        const next = idx + 1 < n ? chars[idx + 1]! : '';
        return isStrictNonCjkAtom(prev) && isStrictNonCjkAtom(next);
      }
      return false;
    }
    return isNonCjkAtomChar(ch);
  };

  let i = 0;
  while (i < n) {
    if (isPartOfNonCjk(i)) {
      let j = i + 1;
      while (j < n) {
        if (isPartOfNonCjk(j)) {
          j++;
        } else if (chars[j] === ' ' || chars[j] === '\t') {
          let k = j + 1;
          while (k < n && (chars[k] === ' ' || chars[k] === '\t')) k++;
          if (k < n && isPartOfNonCjk(k)) {
            j = k;
          } else {
            break;
          }
        } else {
          break;
        }
      }
      rawSpans.push({ isCjk: false, text: chars.slice(i, j).join('') });
      i = j;
    } else {
      let j = i + 1;
      while (j < n && !isPartOfNonCjk(j)) {
        j++;
      }
      rawSpans.push({ isCjk: true, text: chars.slice(i, j).join('') });
      i = j;
    }
  }

  // Second pass: classify each non-CJK span cleanly
  const out: ClassifiedRun[] = [];
  const pushRun = (r: ClassifiedRun) => {
    if (!r.text) return;
    const prev = out[out.length - 1];
    if (prev && prev.kind === r.kind) {
      prev.text += r.text;
    } else {
      out.push({ ...r });
    }
  };

  for (let idx = 0; idx < rawSpans.length; idx++) {
    const span = rawSpans[idx]!;
    if (span.isCjk) {
      pushRun({
        kind: opts.mode === 'C' ? 'cantonese' : 'english',
        text: span.text,
      });
    } else {
      const prevCjkTail =
        idx > 0 && rawSpans[idx - 1]!.isCjk
          ? rawSpans[idx - 1]!.text.trimEnd().slice(-4)
          : '';
      const nextCjkHead =
        idx + 1 < rawSpans.length && rawSpans[idx + 1]!.isCjk
          ? rawSpans[idx + 1]!.text.trimStart().slice(0, 4)
          : '';
      const sub = classifyNonCjkSpan(
        span.text,
        opts.mode,
        opts.mathExamMode,
        prevCjkTail,
        nextCjkHead,
      );
      for (const s of sub) {
        if (s.kind === 'cantonese' && opts.mode !== 'C') {
          pushRun({ kind: 'english', text: s.text });
        } else {
          pushRun(s);
        }
      }
    }
  }

  return out;
}
