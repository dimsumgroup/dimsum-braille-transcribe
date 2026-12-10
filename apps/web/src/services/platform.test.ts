import { describe, expect, it } from 'vitest';
import { extractFileName, stripDocumentExtension } from './platform';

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
    expect(stripDocumentExtension('.bxb')).toBe('未命名文件');
    expect(stripDocumentExtension('')).toBe('未命名文件');
  });
});
