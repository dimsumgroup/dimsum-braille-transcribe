/**
 * Pure TypeScript Word (`.docx`) Importer with OMML, MathType OLE, Superscript/Subscript,
 * and Symbol-Font Support.
 *
 * Uses `fflate.unzipSync` + `xmlMiniDom` to extract `word/document.xml`, `word/_rels/document.xml.rels`,
 * and `word/embeddings/oleObject*.bin` completely offline (Browser, WebView2, WKWebView, Node.js):
 *  - Word built-in equations (`<m:oMath>` / `<m:oMathPara>`) -> MathML + "做法 C" display text
 *  - MathType / Equation Editor 3.0 OLE objects (`<w:object><o:OLEObject ...>`) -> MTEF v3/v5 -> MathML + "做法 C"
 *  - Word `<w:vertAlign w:val="superscript|subscript"/>` -> `^...` / `_...`
 *  - Word `Symbol`-font runs and `<w:sym>` -> canonical Unicode math / Greek symbols
 *  - Counts embedded non-equation figures/diagrams (`diagramCount`) for user feedback
 */

import { unzipSync } from 'fflate';
import type { ParagraphAlign } from '../document/model.js';
import { mtefBytesToMath, extractEquationNativeStream } from '../math/mtefToMathml.js';
import { ommlNodeToMath } from '../math/ommlToMathml.js';
import { decodeSymbolFontString, decodeWordSymElement } from '../math/symbolFontMap.js';
import { hasUnambiguousMathChar } from '../math/mathDetector.js';
import {
  findChild,
  findChildren,
  getAttr,
  getTextContent,
  parseXml,
  type XmlElementNode,
} from '../math/xmlMiniDom.js';

export interface ImportedParagraph {
  text: string;
  align: ParagraphAlign;
  pageBreakBefore?: boolean;
}

export type ImportedSegment =
  | { kind: 'text'; text: string }
  | { kind: 'math'; text: string; mathml: string };

export interface RichImportedParagraph extends ImportedParagraph {
  segments: ImportedSegment[];
}

export interface ExtractedDocxResult {
  paragraphs: RichImportedParagraph[];
  mathCount: number;
  ommlCount: number;
  mathtypeCount: number;
  diagramCount: number;
}

function normalizeRelTarget(target: string): string {
  const clean = target.replace(/^\/+/, '').replace(/^\.\//, '');
  if (clean.startsWith('word/')) return clean;
  if (clean.startsWith('../')) return clean.replace(/^\.\.\//, '');
  return `word/${clean}`;
}

function buildRelationshipsMap(files: Record<string, Uint8Array>): Map<string, string> {
  const rels = new Map<string, string>();
  const relBytes = files['word/_rels/document.xml.rels'];
  if (!relBytes) return rels;
  const relXml = new TextDecoder('utf-8').decode(relBytes);
  const root = parseXml(relXml);
  if (!root) return rels;
  for (const child of root.children) {
    if (child.kind === 'element' && child.localName === 'Relationship') {
      const id = getAttr(child, 'Id');
      const target = getAttr(child, 'Target');
      if (id && target) {
        rels.set(id, normalizeRelTarget(target));
      }
    }
  }
  return rels;
}

function getRunFormatting(runEl: XmlElementNode): {
  isSymbolFont: boolean;
  vertAlign: 'superscript' | 'subscript' | 'baseline' | null;
} {
  const rPr = findChild(runEl, 'rPr');
  if (!rPr) return { isSymbolFont: false, vertAlign: null };

  let isSymbolFont = false;
  const fonts = findChild(rPr, 'rFonts');
  if (fonts) {
    const ascii = (getAttr(fonts, 'w:ascii') ?? getAttr(fonts, 'ascii') ?? '').toLowerCase();
    const hAnsi = (getAttr(fonts, 'w:hAnsi') ?? getAttr(fonts, 'hAnsi') ?? '').toLowerCase();
    if (ascii === 'symbol' || hAnsi === 'symbol') {
      isSymbolFont = true;
    }
  }

  let vertAlign: 'superscript' | 'subscript' | 'baseline' | null = null;
  const vaEl = findChild(rPr, 'vertAlign');
  if (vaEl) {
    const val = (getAttr(vaEl, 'w:val') ?? getAttr(vaEl, 'val') ?? '').toLowerCase();
    if (val === 'superscript' || val === 'subscript' || val === 'baseline') {
      vertAlign = val;
    }
  }

  return { isSymbolFont, vertAlign };
}

function formatVertAlignText(
  kind: 'superscript' | 'subscript',
  rawText: string,
  prevText: string,
): { formatted: string; isMath: boolean } {
  if (!rawText) return { formatted: '', isMath: false };
  const lead = /^\s*/.exec(rawText)?.[0] ?? '';
  const trail = /\s*$/.exec(rawText)?.[0] ?? '';
  const core = rawText.trim();
  if (!core) return { formatted: rawText, isMath: false };

  // Keep ordinary English ordinal suffixes (`1st`, `2nd`, `3rd`, `4th`) as plain text
  if (kind === 'superscript' && /\d$/.test(prevText) && /^(st|nd|rd|th)$/i.test(core)) {
    return { formatted: rawText, isMath: false };
  }

  const op = kind === 'superscript' ? '^' : '_';
  const body = /^[A-Za-z0-9]$/.test(core) ? core : `{${core}}`;
  return {
    formatted: `${lead}${op}${body}${trail}`,
    isMath: true,
  };
}

function findOleObjectDescendant(el: XmlElementNode): XmlElementNode | null {
  for (const child of el.children) {
    if (child.kind !== 'element') continue;
    if (child.localName === 'OLEObject') return child;
    const nested = findOleObjectDescendant(child);
    if (nested) return nested;
  }
  return null;
}

function pushTextSegment(segments: ImportedSegment[], txt: string): void {
  if (!txt) return;
  const last = segments[segments.length - 1];
  if (last && last.kind === 'text') {
    last.text += txt;
  } else {
    segments.push({ kind: 'text', text: txt });
  }
}

function segmentsToText(segments: ImportedSegment[]): string {
  return segments.map((s) => s.text).join('');
}

function getLastTextTail(segments: ImportedSegment[]): string {
  const last = segments[segments.length - 1];
  return last ? last.text : '';
}

function cloneAndMergeParagraphSegments(segments: ImportedSegment[]): ImportedSegment[] {
  const out: ImportedSegment[] = [];
  for (const seg of segments) {
    if (seg.kind === 'text') {
      pushTextSegment(out, seg.text);
    } else {
      out.push({ ...seg });
    }
  }
  return out;
}

/**
 * Extract rich structured paragraphs from a `.docx` file, decoding Word OMML equations,
 * MathType / Equation 3.0 OLE embeddings, superscript/subscript runs, and Symbol-font characters.
 */
export function extractRichDocx(bytes: Uint8Array): ExtractedDocxResult {
  const files = unzipSync(bytes);
  const docXmlBytes = files['word/document.xml'];
  if (!docXmlBytes) {
    throw new Error('無效的 Word (.docx) 檔案：找不到 word/document.xml');
  }

  const xml = new TextDecoder('utf-8').decode(docXmlBytes);
  const root = parseXml(xml);
  if (!root) {
    throw new Error('無法解析 Word (.docx) 文件結構');
  }

  const relMap = buildRelationshipsMap(files);
  const oleCache = new Map<string, ReturnType<typeof mtefBytesToMath>>();

  const decodeOleRel = (rId: string) => {
    const zipPath = relMap.get(rId);
    if (!zipPath) return null;
    if (oleCache.has(zipPath)) return oleCache.get(zipPath) ?? null;
    const oleBytes = files[zipPath];
    if (!oleBytes) {
      oleCache.set(zipPath, null);
      return null;
    }
    try {
      const mtef = extractEquationNativeStream(oleBytes);
      const decoded = mtef ? mtefBytesToMath(mtef) : null;
      oleCache.set(zipPath, decoded);
      return decoded;
    } catch {
      oleCache.set(zipPath, null);
      return null;
    }
  };

  let mathCount = 0;
  let ommlCount = 0;
  let mathtypeCount = 0;
  let diagramCount = 0;
  let pendingPageBreak = false;
  const paragraphs: RichImportedParagraph[] = [];

  // Collect `<w:p>` blocks in document order without descending into alternate fallback branches
  const paraElements: XmlElementNode[] = [];
  const collectParagraphs = (node: XmlElementNode, insideParagraph: boolean) => {
    for (const child of node.children) {
      if (child.kind !== 'element') continue;
      if (child.localName === 'del' || child.localName === 'moveFrom') continue;
      if (child.localName === 'AlternateContent') {
        const choice = findChild(child, 'Choice');
        if (choice) {
          collectParagraphs(choice, insideParagraph);
        } else {
          const fallback = findChild(child, 'Fallback');
          if (fallback) collectParagraphs(fallback, insideParagraph);
        }
        continue;
      }
      if (child.localName === 'p') {
        paraElements.push(child);
        collectParagraphs(child, true);
      } else {
        collectParagraphs(child, insideParagraph);
      }
    }
  };
  collectParagraphs(root, false);

  for (const pEl of paraElements) {
    const pPr = findChild(pEl, 'pPr');
    let align: ParagraphAlign = 'left';
    const jcEl = pPr ? findChild(pPr, 'jc') : undefined;
    const jcVal = (jcEl ? getAttr(jcEl, 'w:val') ?? getAttr(jcEl, 'val') : undefined)?.toLowerCase();
    if (jcVal === 'center') align = 'center';
    else if (jcVal === 'right') align = 'right';

    const pbEl = pPr ? findChild(pPr, 'pageBreakBefore') : undefined;
    const pbVal = (pbEl ? getAttr(pbEl, 'w:val') ?? getAttr(pbEl, 'val') : undefined)?.toLowerCase();
    let hasPageBreakBefore = Boolean(pbEl && pbVal !== '0' && pbVal !== 'false' && pbVal !== 'off');

    let curSegments: ImportedSegment[] = [];
    let hasInlinePageBreakEmpty = false;

    const flushLine = (forcePageBreakBefore: boolean) => {
      const merged = cloneAndMergeParagraphSegments(curSegments);
      paragraphs.push({
        text: segmentsToText(merged),
        align,
        pageBreakBefore: forcePageBreakBefore ? true : undefined,
        segments: merged,
      });
      hasPageBreakBefore = false;
      curSegments = [];
    };

    const walkInline = (el: XmlElementNode) => {
      for (const child of el.children) {
        if (child.kind !== 'element') continue;
        const ln = child.localName;

        // Skip nested paragraphs (e.g. textbox content inside drawing — already collected independently)
        // and skip Track Changes deleted/moved-from runs
        if (ln === 'p' || ln === 'del' || ln === 'moveFrom') continue;

        if (ln === 'AlternateContent') {
          const choice = findChild(child, 'Choice');
          if (choice) walkInline(choice);
          else {
            const fallback = findChild(child, 'Fallback');
            if (fallback) walkInline(fallback);
          }
          continue;
        }

        if (ln === 'oMathPara' || ln === 'oMath') {
          const converted = ommlNodeToMath(child);
          if (converted.displayText || converted.mathml) {
            ommlCount++;
            mathCount++;
            curSegments.push({
              kind: 'math',
              text: converted.displayText,
              mathml: converted.mathml,
            });
          }
          continue;
        }

        if (ln === 'drawing') {
          diagramCount++;
          continue;
        }

        if (ln === 'pict') {
          const ole = findOleObjectDescendant(child);
          if (ole) {
            const rId = getAttr(ole, 'r:id') ?? getAttr(ole, 'id');
            const decoded = rId ? decodeOleRel(rId) : null;
            if (decoded) {
              mathtypeCount++;
              mathCount++;
              curSegments.push({
                kind: 'math',
                text: decoded.displayText,
                mathml: decoded.mathml,
              });
              continue;
            }
          }
          diagramCount++;
          continue;
        }

        if (ln === 'object') {
          const ole = findOleObjectDescendant(child);
          if (ole) {
            const rId = getAttr(ole, 'r:id') ?? getAttr(ole, 'id');
            const decoded = rId ? decodeOleRel(rId) : null;
            if (decoded) {
              mathtypeCount++;
              mathCount++;
              curSegments.push({
                kind: 'math',
                text: decoded.displayText,
                mathml: decoded.mathml,
              });
              continue;
            }
          }
          diagramCount++;
          continue;
        }

        if (ln === 'r') {
          const fmt = getRunFormatting(child);
          for (const rChild of child.children) {
            if (rChild.kind !== 'element') continue;
            const rln = rChild.localName;

            if (rln === 't') {
              let txt = getTextContent(rChild);
              if (fmt.isSymbolFont) {
                txt = decodeSymbolFontString(txt);
                for (const c of txt) {
                  if (hasUnambiguousMathChar(c)) {
                    mathCount++;
                    break;
                  }
                }
              }
              if (fmt.vertAlign === 'superscript' || fmt.vertAlign === 'subscript') {
                const { formatted, isMath } = formatVertAlignText(
                  fmt.vertAlign,
                  txt,
                  getLastTextTail(curSegments),
                );
                if (isMath) mathCount++;
                pushTextSegment(curSegments, formatted);
              } else {
                pushTextSegment(curSegments, txt);
              }
            } else if (rln === 'sym') {
              const sym = decodeWordSymElement(
                getAttr(rChild, 'w:font') ?? getAttr(rChild, 'font'),
                getAttr(rChild, 'w:char') ?? getAttr(rChild, 'char'),
              );
              if (sym) {
                if (hasUnambiguousMathChar(sym)) mathCount++;
                pushTextSegment(curSegments, sym);
              }
            } else if (rln === 'tab') {
              pushTextSegment(curSegments, ' ');
            } else if (rln === 'br') {
              const brType = (getAttr(rChild, 'w:type') ?? getAttr(rChild, 'type') ?? '').toLowerCase();
              if (brType === 'page') {
                if (curSegments.length > 0 && segmentsToText(curSegments).length > 0) {
                  flushLine(pendingPageBreak || hasPageBreakBefore);
                  pendingPageBreak = true;
                } else {
                  pendingPageBreak = true;
                  hasInlinePageBreakEmpty = true;
                }
              } else {
                flushLine(pendingPageBreak || hasPageBreakBefore);
                pendingPageBreak = false;
              }
            } else if (
              rln === 'drawing' ||
              rln === 'pict' ||
              rln === 'object' ||
              rln === 'oMath' ||
              rln === 'oMathPara' ||
              rln === 'AlternateContent'
            ) {
              // Reuse same element handlers via wrapper
              walkInline({
                kind: 'element',
                name: 'wrap',
                localName: 'wrap',
                prefix: '',
                attrs: {},
                children: [rChild],
              });
            }
          }
          continue;
        }

        // Recurse into `<w:hyperlink>`, `<w:smartTag>`, `<w:sdtContent>`, `<w:ins>`, etc.
        if (ln !== 'pPr' && ln !== 'rPr') {
          walkInline(child);
        }
      }
    };

    walkInline(pEl);

    if (curSegments.length > 0 || !hasInlinePageBreakEmpty) {
      const merged = cloneAndMergeParagraphSegments(curSegments);
      const isFirstOnPara = paragraphs.length === 0 || segmentsToText(merged).length > 0 || !hasInlinePageBreakEmpty;
      if (isFirstOnPara) {
        paragraphs.push({
          text: segmentsToText(merged),
          align,
          pageBreakBefore: pendingPageBreak || hasPageBreakBefore ? true : undefined,
          segments: merged,
        });
        pendingPageBreak = false;
      }
    }
  }

  return {
    paragraphs:
      paragraphs.length > 0
        ? paragraphs
        : [{ text: '', align: 'left', pageBreakBefore: undefined, segments: [] }],
    mathCount,
    ommlCount,
    mathtypeCount,
    diagramCount,
  };
}

/** Parse a `.docx` file's bytes into structured paragraphs (text + alignment + page breaks). */
export function extractParagraphsFromDocx(bytes: Uint8Array): ImportedParagraph[] {
  const { paragraphs } = extractRichDocx(bytes);
  return paragraphs.map((p) => ({
    text: p.text,
    align: p.align,
    pageBreakBefore: p.pageBreakBefore,
  }));
}
