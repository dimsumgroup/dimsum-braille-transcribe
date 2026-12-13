/**
 * Legacy HKBU BRITE (`.brt`) Importer (Read-Only Import -> Save as `.bxb`).
 *
 * Reverse-engineered from real HKBU BRITE 2.4 files (`dimsum.brt`):
 *  - Gzip-compressed UTF-8 XML
 *  - Root: `<brt version='1.0' width='40' height='26' indent='2'>`
 *  - Children: `<section>` containing optional `<header>`, `<footer>`, and `<column>`
 *  - Each `<column>` contains `<paragraph>` elements (optional `align`, `indent`, `hangIndent`)
 *  - Each `<paragraph>` contains `<ph b='...' t='...' m='...'/>` dual-view phrase tokens
 *  - Automatically normalizes BOTH Cantonese NABCC (`@ [ \ ] ^ _`) AND BRITE liblouis
 *    shifted-lowercase English ASCII (`` ` { | } ~ ``) to canonical Unicode Braille (`U+2800..U+28FF`).
 *
 * Note: Per project specification, `.brt` is supported for OPENING/IMPORTING legacy files only;
 * saving ALWAYS writes to our native `.bxb` format.
 */

import { gunzipSync } from 'fflate';
import { asciiToUnicodeBraille, brtCodeToBrailleMode } from '../braille/encoding.js';
import {
  createDefaultLayout,
  nextId,
  type BxbDocument,
  type Paragraph,
  type ParagraphAlign,
  type PhraseToken,
} from '../document/model.js';

function decodeXmlEntities(str: string): string {
  if (!str.includes('&')) return str;
  return str.replace(/&(?:apos|quot|lt|gt|amp|#x[0-9a-fA-F]+|#[0-9]+);/g, (m) => {
    switch (m) {
      case '&apos;':
        return "'";
      case '&quot;':
        return '"';
      case '&lt;':
        return '<';
      case '&gt;':
        return '>';
      case '&amp;':
        return '&';
      default: {
        const cp = m.startsWith('&#x')
          ? parseInt(m.slice(3, -1), 16)
          : parseInt(m.slice(2, -1), 10);
        return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
    }
  });
}

function parseAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([a-zA-Z0-9_:-]+)\s*=\s*(?:'([^']*)'|"([^"]*)")/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(attrString)) !== null) {
    const key = m[1]!;
    const rawVal = m[2] !== undefined ? m[2] : (m[3] ?? '');
    attrs[key] = decodeXmlEntities(rawVal);
  }
  return attrs;
}

function parsePhrasesFromParagraphXml(innerXml: string): PhraseToken[] {
  const phrases: PhraseToken[] = [];
  const phRe = /<ph\b((?:[^"'>]|"[^"]*"|'[^']*')*)\/>/g;
  let m: RegExpExecArray | null;
  while ((m = phRe.exec(innerXml)) !== null) {
    const attrs = parseAttributes(m[1]!);
    const rawB = attrs['b'] ?? '';
    const rawT = attrs['t'] ?? '';
    const mode = brtCodeToBrailleMode(attrs['m']);
    const locked = attrs['l'] === '1' || attrs['locked'] === 'true';
    const manual = attrs['manual'] === 'true' || attrs['u'] === '1';

    const braille = rawB === '$page' ? '$page' : asciiToUnicodeBraille(rawB);
    phrases.push({
      id: nextId('ph'),
      text: rawT,
      braille,
      mode,
      locked: locked || undefined,
      manual: manual || undefined,
    });
  }
  return phrases;
}

function extractHeaderFooterColumns(blockXml: string): [string, string, string] {
  const cols: string[] = [];
  const colRe = /<column\b[^>]*>([\s\S]*?)<\/column>/g;
  let cm: RegExpExecArray | null;
  while ((cm = colRe.exec(blockXml)) !== null) {
    const phs = parsePhrasesFromParagraphXml(cm[1]!);
    const combined = phs.map((p) => (p.braille === '$page' ? '$page' : p.braille)).join('');
    cols.push(combined);
  }
  return [cols[0] ?? '', cols[1] ?? '', cols[2] ?? ''];
}

function parseAlign(val: string | undefined): ParagraphAlign {
  if (val === 'center' || val === 'C' || val === '1') return 'center';
  if (val === 'right' || val === 'R' || val === '2') return 'right';
  return 'left';
}

/**
 * Import a legacy HKBU BRITE `.brt` file (gzipped or uncompressed XML) into a `BxbDocument`.
 */
export function importBrt(bytes: Uint8Array, filename = '匯入的點字文件'): BxbDocument {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const rawBytes = isGzip ? gunzipSync(bytes) : bytes;
  const xml = new TextDecoder('utf-8').decode(rawBytes);

  const rootMatch = /<brt\b([^>]*)>/i.exec(xml);
  if (!rootMatch) {
    throw new Error('無效的 .brt 檔案：找不到 <brt> 根標籤');
  }

  const rootAttrs = parseAttributes(rootMatch[1]!);
  const layout = createDefaultLayout();
  if (rootAttrs['width']) {
    const w = parseInt(rootAttrs['width'], 10);
    if (!Number.isNaN(w) && w >= 10 && w <= 120) layout.width = w;
  }
  if (rootAttrs['height']) {
    const h = parseInt(rootAttrs['height'], 10);
    if (!Number.isNaN(h) && h >= 5 && h <= 80) layout.height = h;
  }
  if (rootAttrs['indent']) {
    const ind = parseInt(rootAttrs['indent'], 10);
    if (!Number.isNaN(ind) && ind >= 0 && ind <= 20) layout.defaultIndent = ind;
  }

  // Extract header & footer if present, then strip them before parsing body columns
  let bodyXml = xml;
  const headerMatch = /<header\b[^>]*>([\s\S]*?)<\/header>/i.exec(xml);
  if (headerMatch) {
    const [hl, hc, hr] = extractHeaderFooterColumns(headerMatch[1]!);
    layout.headerLeft = hl;
    layout.headerCenter = hc;
    layout.headerRight = hr;
    layout.showPageNumbers = hl.includes('$page') || hc.includes('$page') || hr.includes('$page');
    if (layout.showPageNumbers) layout.pageNumberPosition = 'top-right';
    bodyXml = bodyXml.replace(/<header\b[^>]*>[\s\S]*?<\/header>/gi, '');
  }

  const footerMatch = /<footer\b[^>]*>([\s\S]*?)<\/footer>/i.exec(xml);
  if (footerMatch) {
    const [fl, fc, fr] = extractHeaderFooterColumns(footerMatch[1]!);
    layout.footerLeft = fl;
    layout.footerCenter = fc;
    layout.footerRight = fr;
    if (fl.includes('$page') || fc.includes('$page') || fr.includes('$page')) {
      layout.showPageNumbers = true;
      layout.pageNumberPosition = 'bottom-right';
      if (!headerMatch) {
        layout.headerRight = '';
      }
    }
    bodyXml = bodyXml.replace(/<footer\b[^>]*>[\s\S]*?<\/footer>/gi, '');
  }

  // Parse body paragraphs across all <section>/<column> (handles self-closing `<paragraph/>`)
  const paragraphs: Paragraph[] = [];
  const paraRe = /<paragraph\b((?:[^"'>]|"[^"]*"|'[^']*')*?)(?:\/>|>([\s\S]*?)<\/paragraph>)/gi;
  let pm: RegExpExecArray | null;
  while ((pm = paraRe.exec(bodyXml)) !== null) {
    const pAttrs = parseAttributes(pm[1]!);
    const phrases = pm[2] !== undefined ? parsePhrasesFromParagraphXml(pm[2]) : [];
    const firstIndent =
      pAttrs['indent'] !== undefined ? parseInt(pAttrs['indent'], 10) : undefined;
    const hangIndent =
      pAttrs['hangIndent'] !== undefined ? parseInt(pAttrs['hangIndent'], 10) : undefined;

    paragraphs.push({
      id: nextId('p'),
      align: parseAlign(pAttrs['align']),
      firstLineIndent: firstIndent !== undefined && !Number.isNaN(firstIndent) ? firstIndent : undefined,
      hangingIndent: hangIndent !== undefined && !Number.isNaN(hangIndent) ? hangIndent : undefined,
      pageBreakBefore: pAttrs['pageBreak'] === '1' || pAttrs['pageBreak'] === 'true' || undefined,
      phrases,
    });
  }

  if (paragraphs.length === 0) {
    paragraphs.push({ id: nextId('p'), align: 'left', phrases: [] });
  }

  const cleanTitle = filename.replace(/\.(brt|bxb)$/i, '');
  const now = new Date().toISOString();

  return {
    schemaVersion: 1,
    app: '點心點譯工具',
    metadata: {
      title: cleanTitle,
      author: '',
      createdAt: now,
      updatedAt: now,
      defaultMode: 'C',
      englishSubMode: 'us-g2',
      importedFrom: 'brt',
    },
    layout,
    paragraphs,
    customDict: [],
  };
}
