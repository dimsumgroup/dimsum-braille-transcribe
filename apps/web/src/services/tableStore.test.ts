import { beforeEach, describe, expect, it, vi } from 'vitest';
import { computeSha256Hex, type TablesManifest } from '@dimsum/core';
import {
  installTableArchiveEntry,
  loadInitialTables,
  resetToBundledTables,
  rollbackSingleTableToBundled,
  rollbackSingleTableToPrevious,
  setTablePinned,
} from './tableStore';

// Minimal in-memory IndexedDB & localStorage shims for Node test environment
const memoryStorage = new Map<string, string>();
const memoryIdb = new Map<string, unknown>();

function installBrowserShims() {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: { href: 'https://beta.transcribe.dimsumbrl.work/' } },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => memoryStorage.get(k) ?? null,
      setItem: (k: string, v: string) => {
        memoryStorage.set(k, v);
      },
      removeItem: (k: string) => {
        memoryStorage.delete(k);
      },
      clear: () => memoryStorage.clear(),
    },
  });
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      open: () => {
        const req: Record<string, unknown> = {};
        const db = {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          transaction: () => {
            const tx: Record<string, unknown> = {
              objectStore: () => ({
                get: (key: string) => {
                  const getReq: Record<string, unknown> = {};
                  queueMicrotask(() => {
                    getReq.result = memoryIdb.get(key);
                    (getReq.onsuccess as (() => void) | undefined)?.();
                  });
                  return getReq;
                },
                put: (rec: { key: string }) => {
                  memoryIdb.set(rec.key, rec);
                  queueMicrotask(() => {
                    (tx.oncomplete as (() => void) | undefined)?.();
                  });
                },
                delete: (key: string) => {
                  memoryIdb.delete(key);
                  queueMicrotask(() => {
                    (tx.oncomplete as (() => void) | undefined)?.();
                  });
                },
                clear: () => {
                  memoryIdb.clear();
                  queueMicrotask(() => {
                    (tx.oncomplete as (() => void) | undefined)?.();
                  });
                },
              }),
            };
            return tx;
          },
        };
        queueMicrotask(() => {
          req.result = db;
          (req.onsuccess as (() => void) | undefined)?.();
        });
        return req;
      },
    },
  });
}

describe('tableStore version switching, pinning, and offline previous-version rollback', () => {
  const bytesV70 = new TextEncoder().encode('cantonese-v7.0.1');
  const bytesV71 = new TextEncoder().encode('cantonese-v7.1.1');
  const bytesV69 = new TextEncoder().encode('cantonese-v6.9.0');
  const bytesEn340 = new TextEncoder().encode('english-v3.40.0');
  const bytesEn341 = new TextEncoder().encode('english-v3.41.0');

  let shaV70 = '';
  let shaV71 = '';
  let shaV69 = '';
  let shaEn340 = '';
  let shaEn341 = '';

  beforeEach(async () => {
    memoryStorage.clear();
    memoryIdb.clear();
    installBrowserShims();

    shaV70 = await computeSha256Hex(bytesV70);
    shaV71 = await computeSha256Hex(bytesV71);
    shaV69 = await computeSha256Hex(bytesV69);
    shaEn340 = await computeSha256Hex(bytesEn340);
    shaEn341 = await computeSha256Hex(bytesEn341);

    const bundledManifest: TablesManifest = {
      schemaVersion: 1,
      generatedAt: '2026-12-13T00:00:00Z',
      cantonese: {
        id: 'dimsum-cantonese-braille',
        name: '點心粵語點字字庫',
        version: '7.0.1',
        sourceVersion: '7.0',
        notes: '內建 7.0.1',
        entryCount: 1,
        uniqueSingleChars: 1,
        uniqueMultiCharWords: 0,
        url: 'tables/dimsum_dict.tsv.gz',
        sizeBytes: bytesV70.length,
        sha256: shaV70,
      },
      english: {
        id: 'liblouis-english-tables',
        name: '官方 liblouis 英文及電腦點字表',
        version: '3.40.0',
        notes: '內建 3.40.0',
        tableCount: 1,
        tables: ['en-ueb-g2.ctb'],
        url: 'tables/english-tables.json.gz',
        sizeBytes: bytesEn340.length,
        sha256: shaEn340,
        wasmVersion: '3.40.0',
        wasmUrl: 'liblouis/liblouis.wasm',
        wasmSha256: shaEn340,
        license: 'LGPL-2.1-or-later',
        upstream: 'https://github.com/liblouis/liblouis',
      },
    };

    const urlPayload = new Map<string, Uint8Array>([
      ['tables/dimsum_dict.tsv.gz', bytesV70],
      ['tables/archive/dimsum_dict-7.1.1.tsv.gz', bytesV71],
      ['tables/archive/dimsum_dict-6.9.0.tsv.gz', bytesV69],
      ['tables/english-tables.json.gz', bytesEn340],
      ['tables/archive/english-tables-3.41.0.json.gz', bytesEn341],
    ]);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: string) => {
        const cleanUrl = input.split('?')[0]!;
        if (cleanUrl.endsWith('tables-manifest.json')) {
          return {
            ok: true,
            status: 200,
            json: async () => bundledManifest,
          };
        }
        for (const [suffix, payload] of urlPayload.entries()) {
          if (cleanUrl.endsWith(suffix)) {
            return {
              ok: true,
              status: 200,
              arrayBuffer: async () =>
                payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength),
            };
          }
        }
        return { ok: false, status: 404 };
      }),
    );
  });

  it('allows switching to an older archived version when pinned, while rejecting unpinned stale cache on upgrade', async () => {
    const initial = await loadInitialTables();
    expect(initial.versions.cantoneseVersion).toBe('7.0.1');
    expect(initial.versions.cantoneseSource).toBe('bundled');

    // Switch Cantonese to archived older v6.9.0 with pin=true
    const res = await installTableArchiveEntry(
      'cantonese',
      {
        version: '6.9.0',
        url: 'tables/archive/dimsum_dict-6.9.0.tsv.gz',
        sizeBytes: bytesV69.length,
        sha256: shaV69,
        notes: '歷史舊版 6.9.0',
      },
      'https://beta.transcribe.dimsumbrl.work/tables-manifest.json',
      { current: initial.versions, pin: true },
    );
    expect(res.version).toBe('6.9.0');

    // Reloading honors pinned older cached version (6.9.0 < bundled 7.0.1)
    const reloadedPinned = await loadInitialTables();
    expect(reloadedPinned.versions.cantoneseVersion).toBe('6.9.0');
    expect(reloadedPinned.versions.cantonesePinned).toBe(true);
    expect(new TextDecoder().decode(reloadedPinned.cantoneseBytes)).toBe('cantonese-v6.9.0');

    // Once unpinned, stale older cached version is bypassed in favor of newer bundled 7.0.1
    setTablePinned('cantonese', false);
    const reloadedUnpinned = await loadInitialTables();
    expect(reloadedUnpinned.versions.cantoneseVersion).toBe('7.0.1');
    expect(reloadedUnpinned.versions.cantoneseSource).toBe('bundled');
  });

  it('supports independent single-table rollback and offline rollback to previous version', async () => {
    const initial = await loadInitialTables();

    // Update BOTH Cantonese (7.0.1 -> 7.1.1) and English (3.40.0 -> 3.41.0)
    const cRes = await installTableArchiveEntry(
      'cantonese',
      {
        version: '7.1.1',
        url: 'tables/archive/dimsum_dict-7.1.1.tsv.gz',
        sizeBytes: bytesV71.length,
        sha256: shaV71,
        notes: '新版 7.1.1',
      },
      'https://beta.transcribe.dimsumbrl.work/tables-manifest.json',
      { current: initial.versions, pin: false },
    );
    const afterC = { ...initial.versions, ...cRes.metaPatch };

    const eRes = await installTableArchiveEntry(
      'english',
      {
        version: '3.41.0',
        url: 'tables/archive/english-tables-3.41.0.json.gz',
        sizeBytes: bytesEn341.length,
        sha256: shaEn341,
        notes: '新版 3.41.0',
      },
      'https://beta.transcribe.dimsumbrl.work/tables-manifest.json',
      { current: afterC, pin: false },
    );
    const afterBoth = { ...afterC, ...eRes.metaPatch };
    expect(afterBoth.previousCantoneseVersion).toBe('7.0.1');
    expect(afterBoth.previousEnglishVersion).toBe('3.40.0');

    // Roll back ONLY Cantonese to bundled: English MUST stay on 3.41.0
    await rollbackSingleTableToBundled('cantonese', { current: afterBoth, pin: true });
    const afterCantoRollback = await loadInitialTables();
    expect(afterCantoRollback.versions.cantoneseVersion).toBe('7.0.1');
    expect(afterCantoRollback.versions.cantoneseSource).toBe('bundled');
    expect(afterCantoRollback.versions.cantonesePinned).toBe(true);
    expect(afterCantoRollback.versions.englishVersion).toBe('3.41.0');
    expect(afterCantoRollback.versions.englishSource).toBe('cached');

    // Roll back Cantonese offline to its previous version (7.1.1 cached in cantonese_prev)
    const prevRes = await rollbackSingleTableToPrevious('cantonese', afterCantoRollback.versions);
    expect(prevRes.restoredVersion).toBe('7.1.1');
    expect(new TextDecoder().decode(prevRes.bytes)).toBe('cantonese-v7.1.1');

    // Full reset restores both to bundled & clears pins
    await resetToBundledTables();
    const afterFullReset = await loadInitialTables();
    expect(afterFullReset.versions.cantoneseVersion).toBe('7.0.1');
    expect(afterFullReset.versions.englishVersion).toBe('3.40.0');
    expect(afterFullReset.versions.cantonesePinned).toBe(false);
    expect(afterFullReset.versions.englishPinned).toBe(false);
  });

  it('rejects archived table downloads when SHA-256 verification fails', async () => {
    const initial = await loadInitialTables();
    await expect(
      installTableArchiveEntry(
        'cantonese',
        {
          version: '7.1.1',
          url: 'tables/archive/dimsum_dict-7.1.1.tsv.gz',
          sizeBytes: bytesV71.length,
          sha256: '0'.repeat(64),
          notes: '壞雜湊',
        },
        'https://beta.transcribe.dimsumbrl.work/tables-manifest.json',
        { current: initial.versions, pin: true },
      ),
    ).rejects.toThrow('SHA-256');
  });
});
