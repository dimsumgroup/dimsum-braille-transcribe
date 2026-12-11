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
      ...(parsed.layout ?? {}),
    },
    paragraphs: parsed.paragraphs,
    customDict: Array.isArray(parsed.customDict) ? parsed.customDict : [],
  };
}
