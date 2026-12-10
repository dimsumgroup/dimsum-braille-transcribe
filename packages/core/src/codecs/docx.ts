/**
 * Pure TypeScript Word (`.docx`) Importer.
 *
 * Uses `fflate.unzipSync` to extract `word/document.xml` directly (works identically in
 * browser, Web Worker, Node.js, and Tauri) while preserving paragraph structure, headings,
 * paragraph alignment (left/center/right), tabs, line breaks, and explicit page breaks.
 */

import { unzipSync } from 'fflate';
import type { ParagraphAlign } from '../document/model.js';

export interface ImportedParagraph {
  text: string;
  align: ParagraphAlign;
  pageBreakBefore?: boolean;
}

function decodeXmlEntities(str: string): string {
  return str
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

/** Parse a `.docx` file's bytes into structured paragraphs (text + alignment + page breaks). */
export function extractParagraphsFromDocx(bytes: Uint8Array): ImportedParagraph[] {
  const files = unzipSync(bytes);
  const docXmlBytes = files['word/document.xml'];
  if (!docXmlBytes) {
    throw new Error('無效的 Word (.docx) 檔案：找不到 word/document.xml');
  }

  const xml = new TextDecoder('utf-8').decode(docXmlBytes);
  const paragraphs: ImportedParagraph[] = [];

  // Match every <w:p> ... </w:p> element (non-greedy; handles <w:p/> self-closing too)
  const paraRe = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>|<w:p\b[^>]*\/>/g;
  let pm: RegExpExecArray | null;
  let pendingPageBreak = false;

  while ((pm = paraRe.exec(xml)) !== null) {
    const inner = pm[1] ?? '';

    // Alignment via <w:jc w:val="center|right|left|both"/>
    let align: ParagraphAlign = 'left';
    const jcMatch = /<w:jc\b[^>]*w:val="([^"]+)"/.exec(inner);
    if (jcMatch) {
      const val = jcMatch[1]!.toLowerCase();
      if (val === 'center') align = 'center';
      else if (val === 'right') align = 'right';
    }

    const hasPageBreakBefore = /<w:pageBreakBefore\b/.test(inner);
    const hasInlinePageBreak = /<w:br\b[^>]*w:type="page"/.test(inner);

    // Extract text runs (<w:t>), tabs (<w:tab/>), soft breaks (<w:br/>) in document order
    let text = '';
    const tokenRe = /<w:t\b[^>]*>([\s\S]*?)<\/w:t>|<w:tab\b[^>]*\/>|<w:br\b([^>]*)\/>/g;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(inner)) !== null) {
      if (tm[1] !== undefined) {
        text += decodeXmlEntities(tm[1]);
      } else if (tm[0].startsWith('<w:tab')) {
        text += ' ';
      } else if (tm[0].startsWith('<w:br')) {
        const brAttrs = tm[2] ?? '';
        if (/w:type="page"/.test(brAttrs)) {
          // Treat mid-paragraph page break as breaking to next paragraph
          if (text.length > 0) {
            paragraphs.push({
              text,
              align,
              pageBreakBefore: pendingPageBreak || hasPageBreakBefore || undefined,
            });
            text = '';
            pendingPageBreak = true;
          } else {
            pendingPageBreak = true;
          }
        } else {
          text += '\n';
        }
      }
    }

    // Split any embedded soft line breaks into paragraphs
    const subLines = text.split('\n');
    for (let si = 0; si < subLines.length; si++) {
      const sub = subLines[si]!;
      paragraphs.push({
        text: sub,
        align,
        pageBreakBefore:
          si === 0 && (pendingPageBreak || hasPageBreakBefore) ? true : undefined,
      });
      if (si === 0) pendingPageBreak = false;
    }

    if (hasInlinePageBreak && text.length === 0) {
      pendingPageBreak = true;
    }
  }

  return paragraphs.length > 0 ? paragraphs : [{ text: '', align: 'left' }];
}
