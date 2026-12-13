/**
 * LaTeX support for UEB Mathematics Braille.
 *
 *  - `findLatexSpans()` locates LaTeX math inside print text: `$...$`, `$$...$$`, `\(...\)`,
 *    `\[...\]` and standalone math environments (`\begin{align}...\end{align}`, `pmatrix`, `cases` ...).
 *    Currency such as `$50`, `HK$100`, `US$20 and $30` is protected (Pandoc-style rules).
 *  - `latexToMathml()` converts TeX to Presentation MathML with Temml (MIT), which MathCAT then
 *    translates to UEB Technical Braille.
 *
 * Limitation: a delimited span that contains Chinese characters is not treated as LaTeX
 * (Chinese text should be written outside the `$...$`).
 */

import temml from 'temml';

export interface LatexSpan {
  /** Inclusive start index in the input string (UTF-16 code unit offset). */
  start: number;
  /** Exclusive end index. */
  end: number;
  /** TeX source with the outer delimiters removed (environments keep their `\begin`/`\end`). */
  tex: string;
  display: boolean;
}

const CJK_RE = /[\u2e80-\u303f\u3400-\u9fff\uf900-\ufaff\uff00-\uffef\u{20000}-\u{323af}]/u;

const MATH_ENVIRONMENTS = new Set([
  'equation',
  'equation*',
  'align',
  'align*',
  'alignat',
  'alignat*',
  'aligned',
  'gather',
  'gather*',
  'gathered',
  'multline',
  'multline*',
  'flalign',
  'flalign*',
  'eqnarray',
  'eqnarray*',
  'split',
  'cases',
  'array',
  'matrix',
  'pmatrix',
  'bmatrix',
  'Bmatrix',
  'vmatrix',
  'Vmatrix',
  'smallmatrix',
  'math',
  'displaymath',
]);

function isAsciiLetter(ch: string | undefined): boolean {
  return ch !== undefined && /[A-Za-z]/.test(ch);
}

function isDigitChar(ch: string | undefined): boolean {
  return ch !== undefined && ch >= '0' && ch <= '9';
}

function isSpaceChar(ch: string | undefined): boolean {
  return ch === undefined || /\s/.test(ch);
}

function countPrecedingBackslashes(input: string, idx: number): number {
  let bs = 0;
  for (let k = idx - 1; k >= 0 && input[k] === '\\'; k--) bs++;
  return bs;
}

function findUnescaped(input: string, tag: string, from: number): number {
  let pos = from;
  while (pos < input.length) {
    const idx = input.indexOf(tag, pos);
    if (idx < 0) return -1;
    if (countPrecedingBackslashes(input, idx) % 2 === 0) return idx;
    pos = idx + 1;
  }
  return -1;
}

/** Find the closing `$` for a single-dollar span opened at `open` (Pandoc rules protect currency). */
function findInlineDollarClose(input: string, open: number): number {
  for (let j = open + 1; j < input.length; j++) {
    const ch = input[j]!;
    if (ch === '\n') return -1;
    if (ch === '\\') {
      j++;
      continue;
    }
    if (ch !== '$') continue;
    const prev = input[j - 1];
    const next = input[j + 1];
    if (isSpaceChar(prev) || isDigitChar(next) || next === '$') return -1;
    return j;
  }
  return -1;
}

function matchEnvironment(input: string, at: number): { end: number; name: string } | null {
  const m = /^\\begin\{([A-Za-z]+\*?)\}/.exec(input.slice(at, at + 40));
  if (!m) return null;
  const name = m[1]!;
  if (!MATH_ENVIRONMENTS.has(name)) return null;
  const openTag = `\\begin{${name}}`;
  const closeTag = `\\end{${name}}`;
  let depth = 1;
  let pos = at + m[0].length;
  while (pos < input.length) {
    const nextOpen = findUnescaped(input, openTag, pos);
    const nextClose = findUnescaped(input, closeTag, pos);
    if (nextClose < 0) return null;
    if (nextOpen >= 0 && nextOpen < nextClose) {
      depth++;
      pos = nextOpen + openTag.length;
    } else {
      depth--;
      pos = nextClose + closeTag.length;
      if (depth === 0) return { end: pos, name };
    }
  }
  return null;
}

/** Locate every LaTeX math span in `input` (non-overlapping, ascending). */
export function findLatexSpans(input: string): LatexSpan[] {
  const spans: LatexSpan[] = [];
  if (!input || (!input.includes('$') && !input.includes('\\'))) return spans;

  const push = (start: number, end: number, tex: string, display: boolean): boolean => {
    if (!tex.trim() || CJK_RE.test(tex)) return false;
    spans.push({ start, end, tex: tex.trim(), display });
    return true;
  };

  let i = 0;
  const n = input.length;
  while (i < n) {
    const ch = input[i]!;

    if (ch === '\\') {
      const next = input[i + 1];
      if (next === '(' || next === '[') {
        const closeTag = next === '(' ? '\\)' : '\\]';
        const closeIdx = findUnescaped(input, closeTag, i + 2);
        if (closeIdx >= i + 2) {
          push(i, closeIdx + 2, input.slice(i + 2, closeIdx), next === '[');
          i = closeIdx + 2;
          continue;
        }
      } else if (input.startsWith('\\begin{', i)) {
        const env = matchEnvironment(input, i);
        if (env) {
          push(i, env.end, input.slice(i, env.end), env.name !== 'math');
          i = env.end;
          continue;
        }
      }
      i += next === undefined ? 1 : 2; // skip escaped char (`\$`, `\\`, `\%` ...)
      continue;
    }

    if (ch === '$') {
      if (input[i + 1] === '$') {
        const closeIdx = findUnescaped(input, '$$', i + 2);
        if (closeIdx >= i + 2) {
          push(i, closeIdx + 2, input.slice(i + 2, closeIdx), true);
          i = closeIdx + 2;
          continue;
        }
        i += 2;
        continue;
      }
      const prev = input[i - 1];
      const next = input[i + 1];
      const openerOk = !isAsciiLetter(prev) && !isDigitChar(prev) && !isSpaceChar(next);
      if (openerOk) {
        const closeIdx = findInlineDollarClose(input, i);
        if (closeIdx > i + 1) {
          push(i, closeIdx + 1, input.slice(i + 1, closeIdx), false);
          i = closeIdx + 1;
          continue;
        }
      }
    }
    i++;
  }
  return spans;
}

/** `\cmd` names understood by the built-in linear parser (`linearMathToMathml.ts`). */
const LINEAR_PARSER_COMMANDS =
  'frac|sqrt|bar|overline|vec|hat|times|div|pm|mp|leq?|geq?|neq?|approx|cong|perp|parallel|angle|triangle|infty|pi|theta|alpha|beta|gamma|cdot|left|right|sin|cos|tan|csc|sec|cot|arcsin|arccos|arctan|log|ln';
const ADVANCED_LATEX_RE = new RegExp(`\\\\(?!(?:${LINEAR_PARSER_COMMANDS})(?![A-Za-z]))[A-Za-z]+`);
const UNBRACED_ACCENT_RE = /\\(?:bar|overline|vec|hat)(?![A-Za-z])(?!\s*\{)/;

/** True when un-delimited text uses LaTeX commands or environments the linear parser cannot handle. */
export function needsTemml(text: string): boolean {
  return ADVANCED_LATEX_RE.test(text) || UNBRACED_ACCENT_RE.test(text);
}

const UNSTARRED_DISPLAY_ENV_RE =
  /\\(begin|end)\{(equation|align|alignat|gather|multline|flalign)\}/g;
const DISPLAY_ENV_PRESENT_RE =
  /\\begin\{(?:equation|align|alignat|gather|multline|flalign)\*?\}/;

/** Convert TeX math source to Presentation MathML (throws on invalid TeX). */
export function latexToMathml(tex: string, display = false): string {
  let normalized = tex.trim();
  let useDisplay = display;

  const mathEnvMatch = /^\\begin\{(math|displaymath)\}([\s\S]*)\\end\{\1\}$/.exec(normalized);
  if (mathEnvMatch) {
    useDisplay = mathEnvMatch[1] === 'displaymath';
    normalized = mathEnvMatch[2]!.trim();
  }

  normalized = normalized.replace(/\\label\{[^{}]*\}/g, '');

  if (!/\\tag\*?(?![A-Za-z])/.test(normalized)) {
    normalized = normalized
      .replace(UNSTARRED_DISPLAY_ENV_RE, '\\$1{$2*}')
      .replace(/\\(begin|end)\{eqnarray\*?\}/g, '\\$1{align*}');
  }

  useDisplay = useDisplay || DISPLAY_ENV_PRESENT_RE.test(normalized);

  return temml.renderToString(normalized, {
    xml: true,
    throwOnError: true,
    strict: false,
    displayMode: useDisplay,
  });
}
