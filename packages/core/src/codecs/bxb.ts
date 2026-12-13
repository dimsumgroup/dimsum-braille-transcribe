/**
 * `.bxb` Project File Codec for 點心點譯工具 (Dimsum Braille Transcribe).
 *
 * Format: Gzip-compressed UTF-8 JSON storing complete BxbDocument state
 * (metadata, page layout, paragraphs, dual-view phrases, cellsPerChar,
 *  locked/manual flags, and document-embedded custom dictionary).
 */

import { gunzipSync, gzipSync } from 'fflate';
import { createDefaultLayout, type BxbDocument } from '../document/model.js';

export const BXB_EXTENSION = '.bxb';
export const BXB_MIME_TYPE = 'application/vnd.dimsum.bxb+gzip';

/** Serialize a BxbDocument to Gzip-compressed `.bxb` bytes. */
export function encodeBxb(doc: BxbDocument): Uint8Array {
  const payload: BxbDocument = {
    ...doc,
    schemaVersion: 1,
    app: '點心點譯工具',
    metadata: {
      ...doc.metadata,
      updatedAt: new Date().toISOString(),
    },
  };
  const jsonBytes = new TextEncoder().encode(JSON.stringify(payload));
  return gzipSync(jsonBytes, { level: 6 });
}

/** Decode `.bxb` bytes (supports both Gzip-compressed and plain JSON fallback) into a BxbDocument. */
export function decodeBxb(bytes: Uint8Array): BxbDocument {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  const rawBytes = isGzip ? gunzipSync(bytes) : bytes;
  const text = new TextDecoder('utf-8').decode(rawBytes);
  const parsed = JSON.parse(text) as Partial<BxbDocument>;

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.paragraphs)) {
    throw new Error('無效的 .bxb 專案檔案格式');
  }

  const defaultLayout = createDefaultLayout();
  const rawLayout: Partial<BxbDocument['layout']> =
    parsed.layout && typeof parsed.layout === 'object' ? parsed.layout : {};
  const finiteInt = (v: unknown, fallback: number, min: number, max: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.max(min, Math.min(max, Math.floor(v)))
      : fallback;

  const paragraphs = parsed.paragraphs
    .filter((p): p is BxbDocument['paragraphs'][number] => Boolean(p && typeof p === 'object'))
    .map((p, idx) => ({
      ...p,
      id: typeof p.id === 'string' && p.id ? p.id : `p_${idx + 1}`,
      align: p.align === 'center' || p.align === 'right' ? p.align : ('left' as const),
      phrases: Array.isArray(p.phrases) ? p.phrases : [],
    }));

  const width = finiteInt(rawLayout.width, defaultLayout.width, 10, 120);
  const height = finiteInt(rawLayout.height, defaultLayout.height, 5, 80);
  const maxIndent = Math.min(20, width - 1);

  return {
    schemaVersion: 1,
    app: '點心點譯工具',
    metadata: {
      title: parsed.metadata?.title ?? '未命名文件',
      author: parsed.metadata?.author ?? '',
      createdAt: parsed.metadata?.createdAt ?? new Date().toISOString(),
      updatedAt: parsed.metadata?.updatedAt ?? new Date().toISOString(),
      defaultMode: parsed.metadata?.defaultMode ?? 'C',
      englishSubMode: parsed.metadata?.englishSubMode ?? 'ueb-g2',
      importedFrom: parsed.metadata?.importedFrom,
      mathExamMode: parsed.metadata?.mathExamMode,
    },
    layout: {
      ...defaultLayout,
      ...rawLayout,
      width,
      height,
      defaultIndent: finiteInt(rawLayout.defaultIndent, defaultLayout.defaultIndent, 0, maxIndent),
      defaultHangingIndent: finiteInt(
        rawLayout.defaultHangingIndent,
        defaultLayout.defaultHangingIndent,
        0,
        maxIndent,
      ),
    },
    paragraphs: paragraphs.length > 0 ? paragraphs : [{ id: 'p_1', align: 'left', phrases: [] }],
    customDict: Array.isArray(parsed.customDict) ? parsed.customDict : [],
  };
}
