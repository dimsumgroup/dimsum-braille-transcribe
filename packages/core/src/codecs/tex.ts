/**
 * LaTeX (`.tex`) and Markdown (`.md`) importer.
 *
 * Produces plain print-text paragraphs that keep every math span verbatim (`$..$`, `$$..$$`,
 * `\(..\)`, `\[..\]`, `\begin{align}..`) collapsed onto one line, so the normal translator
 * pipeline converts them to UEB Math Braille. Layout commands (preamble, `\section`, `\textbf`,
 * list environments, comments ...) are reduced to readable text. This is a pragmatic text
 * extractor, not a TeX engine: custom macros (`\newcommand`) are not expanded.
 */

import { decodeTextBytes } from './txt.js';
import { findLatexSpans } from '../math/latex.js';

export type LatexDocumentKind = 'tex' | 'md';

export interface ImportedLatexDocument {
  paragraphs: string[];
  /** Number of math spans found (used for the import notice). */
  mathCount: number;
}

const PARA_BREAK = '\u0001';
const LINE_BREAK = '\u0002';

function collapseMath(tex: string): string {
  return tex.replace(/\s*\r?\n\s*/g, ' ');
}

/** Apply `transform` to text outside math spans; math spans are kept verbatim on one line. */
function mapOutsideMath(
  input: string,
  transform: (segment: string) => string,
): { text: string; mathCount: number } {
  const spans = findLatexSpans(input);
  let out = '';
  let cursor = 0;
  for (const span of spans) {
    out += transform(input.slice(cursor, span.start));
    out += collapseMath(input.slice(span.start, span.end));
    cursor = span.end;
  }
  out += transform(input.slice(cursor));
  return { text: out, mathCount: spans.length };
}

function stripTexComments(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => {
      let bs = 0;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i]!;
        if (ch === '\\') {
          bs++;
        } else {
          if (ch === '%' && bs % 2 === 0) {
            return line.slice(0, i);
          }
          bs = 0;
        }
      }
      return line;
    })
    .join('\n');
}

function extractTexBody(text: string): string {
  const begin = text.indexOf('\\begin{document}');
  if (begin < 0) return text;
  const bodyStart = begin + '\\begin{document}'.length;
  const end = text.indexOf('\\end{document}', bodyStart);
  return end < 0 ? text.slice(bodyStart) : text.slice(bodyStart, end);
}

function cleanTexSegment(seg: string): string {
  let s = seg;
  // Keep text of simple formatting commands (innermost first, repeat for nesting)
  for (let k = 0; k < 4; k++) {
    s = s.replace(
      /\\(?:textbf|textit|textsl|textsc|emph|underline|textrm|textsf|texttt|text|mbox|uppercase|lowercase)\s*\{([^{}]*)\}/g,
      '$1',
    );
  }
  s = s
    // headings become their own paragraph
    .replace(
      /\\(?:part|chapter|section|subsection|subsubsection|paragraph|title|author|date)\*?\s*(?:\[[^\]]*\])?\s*\{([^{}]*)\}/g,
      `${PARA_BREAK}$1${PARA_BREAK}`,
    )
    // Strip metadata/preamble/layout commands together with their arguments before generic stripping
    .replace(
      /\\(?:setlength|addtolength)\s*\{[^{}]*\}\s*\{[^{}]*\}/g,
      ' ',
    )
    .replace(
      /\\(?:cite|usepackage|documentclass|includegraphics)\*?\s*(?:\[[^\]]*\])?\s*\{[^{}]*\}/g,
      ' ',
    )
    .replace(
      /\\(?:label|ref|eqref|pageref|pagestyle|thispagestyle|bibliography|bibliographystyle)\s*\{[^{}]*\}/g,
      ' ',
    )
    .replace(/\\item\b\s*(?:\[([^\]]*)\])?/g, (_m, label: string | undefined) =>
      `${PARA_BREAK}${label ? `${label} ` : '• '}`,
    )
    .replace(
      /\\begin\{[A-Za-z]+\*?\}\s*(?:\[[^\]]*\])?\s*(?:\{[^{}]*\})?/g,
      PARA_BREAK,
    )
    .replace(/\\end\{[A-Za-z]+\*?\}/g, PARA_BREAK)
    .replace(/\\(?:newpage|clearpage|pagebreak|maketitle|noindent|centering|medskip|bigskip|smallskip|hfill|vfill|par|tableofcontents)\b/g, PARA_BREAK)
    .replace(/\\(?:vspace|hspace)\*?\s*\{[^{}]*\}/g, ' ')
    .replace(/\\\\(?:\[[^\]]*\])?\*?/g, LINE_BREAK)
    .replace(/\\([%&#_{}$])/g, '$1')
    .replace(/\\,|\\;|\\:|\\!|\\ /g, ' ')
    .replace(/~/g, ' ')
    .replace(/\\(?:[A-Za-z]+)\*?\s*(?:\[[^\]]*\])?(?=[\s{]|$)/g, (m) => (m.startsWith('\\item') ? m : ' '));
  return s;
}

function splitIntoParagraphs(joined: string, lineIsParagraph: boolean, stripBraces: boolean): string[] {
  const result: string[] = [];
  const blocks = joined.split(new RegExp(`${PARA_BREAK}|\\n\\s*\\n`));
  for (const block of blocks) {
    const lines = block.split(new RegExp(`${LINE_BREAK}${lineIsParagraph ? '|\\n' : ''}`));
    for (const line of lines) {
      let normalized = (lineIsParagraph ? line : line.replace(/\s*\n\s*/g, ' '))
        .replace(/[ \t]+/g, ' ');
      if (stripBraces) {
        normalized = normalized.replace(/[{}]/g, (c, idx, str) => (isInsideMath(str, idx) ? c : ''));
      }
      normalized = normalized.trim();
      if (normalized) result.push(normalized);
    }
  }
  return result;
}

function isInsideMath(str: string, idx: number): boolean {
  for (const span of findLatexSpans(str)) {
    if (idx >= span.start && idx < span.end) return true;
  }
  return false;
}

function cleanMarkdownSegment(seg: string): string {
  return seg
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?=[^\w*]|$)/g, '$1$2')
    .replace(/`([^`\n]*)`/g, '$1');
}

function cleanMarkdownLine(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s+/, '')
    .replace(/^\s*>\s?/, '')
    .replace(/^\s*[-*+]\s+/, '• ')
    .replace(/^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/, '')
    .replace(/\s+#+\s*$/, '');
}

/** Extract print-text paragraphs from `.tex` / `.md` source bytes. */
export function importLatexDocument(bytes: Uint8Array, kind: LatexDocumentKind): ImportedLatexDocument {
  const decoded = decodeTextBytes(bytes).text.replace(/^\uFEFF/, '');

  if (kind === 'tex') {
    const body = extractTexBody(stripTexComments(decoded));
    const { text, mathCount } = mapOutsideMath(body, cleanTexSegment);
    return { paragraphs: splitIntoParagraphs(text, false, true), mathCount };
  }

  // Markdown: protect math first (it may span lines), then clean markup line by line.
  const { text: collapsed, mathCount } = mapOutsideMath(decoded, cleanMarkdownSegment);
  const paragraphs = splitIntoParagraphs(
    collapsed
      .split(/\r?\n/)
      .map(cleanMarkdownLine)
      .join('\n'),
    true,
    false,
  );
  return { paragraphs, mathCount };
}
