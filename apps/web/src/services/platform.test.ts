import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildUpdateSignature,
  extractFileName,
  pickWebSaveFileHandle,
  stripDocumentExtension,
  writeWebFileHandle,
  type WebFileSystemFileHandle,
} from './platform';

describe('platform filename helpers', () => {
  it('extracts filenames from Windows and POSIX paths', () => {
    expect(extractFileName('C:\\Users\\dimsum\\Documents\\會議記錄.bxb')).toBe('會議記錄.bxb');
    expect(extractFileName('/Users/dimsum/Desktop/notes.bxb')).toBe('notes.bxb');
    expect(extractFileName('plain.brt')).toBe('plain.brt');
    expect(extractFileName('C:\\Users\\dimsum\\2026.12.報告.BXB')).toBe('2026.12.報告.BXB');
  });

  it('strips supported document extensions and preserves multi-dot names', () => {
    expect(stripDocumentExtension('C:\\Users\\dimsum\\會議記錄.bxb')).toBe('會議記錄');
    expect(stripDocumentExtension('/tmp/demo.BRT')).toBe('demo');
    expect(stripDocumentExtension('2026.12.報告.bxb')).toBe('2026.12.報告');
    expect(stripDocumentExtension('export.brf')).toBe('export');
    expect(stripDocumentExtension('braille.brl')).toBe('braille');
    expect(stripDocumentExtension('sheet.tex')).toBe('sheet');
    expect(stripDocumentExtension('notes.md')).toBe('notes');
    expect(stripDocumentExtension('.bxb')).toBe('未命名文件');
    expect(stripDocumentExtension('')).toBe('未命名文件');
  });

  it('builds stable update signatures for skip-this-version logic', () => {
    expect(buildUpdateSignature({})).toBe('');
    expect(buildUpdateSignature({ appVersion: '0.1.9' })).toBe('app:0.1.9');
    expect(
      buildUpdateSignature({
        appVersion: '0.1.9',
        cantoneseVersion: '2026.12.15',
        englishVersion: '3.41.0',
      }),
    ).toBe('app:0.1.9|zh:2026.12.15|en:3.41.0');
  });
});

describe('Web File System Access API helpers', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      Object.defineProperty(globalThis, 'window', { value: originalWindow, configurable: true });
    }
  });

  it('returns picked handle with real user filename and writes in-place', async () => {
    const writtenChunks: Uint8Array[] = [];
    let closed = false;
    const fakeHandle: WebFileSystemFileHandle = {
      kind: 'file',
      name: '我的會議記錄.bxb',
      getFile: async () => new File([], '我的會議記錄.bxb'),
      createWritable: async () => ({
        write: async (data) => {
          if (data instanceof Uint8Array) writtenChunks.push(data);
        },
        close: async () => {
          closed = true;
        },
      }),
      queryPermission: async () => 'granted',
    };

    const showSaveFilePicker = vi.fn(async () => fakeHandle);
    Object.defineProperty(globalThis, 'window', {
      value: { showSaveFilePicker },
      configurable: true,
    });

    const picked = await pickWebSaveFileHandle('未命名文件.bxb', '點心點譯專案檔 (.bxb)', ['bxb']);
    expect(picked.status).toBe('picked');
    if (picked.status === 'picked') {
      expect(picked.handle.name).toBe('我的會議記錄.bxb');
      const ok = await writeWebFileHandle(picked.handle, new Uint8Array([1, 2, 3]));
      expect(ok).toBe(true);
      expect(closed).toBe(true);
      expect(writtenChunks).toHaveLength(1);
      expect(Array.from(writtenChunks[0]!)).toEqual([1, 2, 3]);
    }
  });

  it('distinguishes user cancel (AbortError) from unsupported browser', async () => {
    const abortErr = Object.assign(new Error('The user aborted a request.'), { name: 'AbortError' });
    Object.defineProperty(globalThis, 'window', {
      value: { showSaveFilePicker: vi.fn(async () => { throw abortErr; }) },
      configurable: true,
    });

    const res = await pickWebSaveFileHandle('未命名文件.bxb', '點心點譯專案檔 (.bxb)', ['bxb']);
    expect(res.status).toBe('cancelled');
  });
});
