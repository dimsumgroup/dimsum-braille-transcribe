/**
 * Liblouis v3.40.0 WebAssembly Engine Wrapper (Dual-Environment: Browser/Worker & Node.js).
 *
 * Supports:
 *  - All 6 official English & Computer braille tables:
 *    en-ueb-g1.ctb, en-ueb-g2.ctb, en-us-g1.ctb, en-us-g2.ctb, en-us-comp6.ctb, en-us-comp8.ctb
 *  - Bidirectional translation using UCS-4 + Unicode Braille Patterns (dotsIO | ucBrl = 68)
 *  - Dynamic runtime table mounting & hot-reloading (`mountTables`) for independent English
 *    table updates without recompiling the WASM binary!
 */

import { gunzipSync } from 'fflate';
import {
  BRAILLE_MODES,
  type EnglishBrailleMode,
  normalizeToUnicodeBraille,
} from '../braille/encoding.js';

// Liblouis translationModes bitflags from liblouis.h
const MODE_DOTS_IO = 4;
const MODE_UC_BRL = 64;
const UNICODE_BRAILLE_MODE = MODE_DOTS_IO | MODE_UC_BRL;

export interface LiblouisWasmModule {
  _malloc(size: number): number;
  _free(ptr: number): void;
  _lou_wasm_init(dataPathPtr: number): void;
  _lou_wasm_version(): number;
  _lou_wasm_last_error(): number;
  _lou_wasm_clear_error(): void;
  _lou_wasm_check_table(tableListPtr: number): number;
  _lou_wasm_free(): void;
  _lou_wasm_translate(
    tableListPtr: number,
    inbufPtr: number,
    inlen: number,
    outbufPtr: number,
    outlenPtr: number,
    mode: number,
  ): number;
  _lou_wasm_back_translate(
    tableListPtr: number,
    inbufPtr: number,
    inlen: number,
    outbufPtr: number,
    outlenPtr: number,
    mode: number,
  ): number;
  FS: {
    mkdir(path: string): void;
    analyzePath(path: string): { exists: boolean };
    writeFile(path: string, data: string | Uint8Array): void;
    readdir(path: string): string[];
  };
  UTF8ToString(ptr: number): string;
  stringToUTF8(str: string, outPtr: number, maxBytesToWrite: number): void;
  lengthBytesUTF8(str: string): number;
  HEAPU32: Uint32Array;
  HEAP32: Int32Array;
}

export interface EnglishTablesBundle {
  liblouisVersion: string;
  tables: Record<string, string>;
}

export type LiblouisModuleFactory = (options?: {
  locateFile?: (path: string, scriptDirectory: string) => string;
  wasmBinary?: ArrayBuffer | Uint8Array;
}) => Promise<LiblouisWasmModule>;

export class LiblouisEngine {
  private mod: LiblouisWasmModule | null = null;
  private mountedTableVersion = '';
  private mountedTableNames: string[] = [];

  async init(
    createModule: LiblouisModuleFactory,
    options?: {
      locateFile?: (path: string, scriptDirectory: string) => string;
      wasmBinary?: ArrayBuffer | Uint8Array;
    },
  ): Promise<void> {
    this.mod = await createModule(options);
    const fs = this.mod.FS;
    if (!fs.analyzePath('/usr').exists) fs.mkdir('/usr');
    if (!fs.analyzePath('/usr/local').exists) fs.mkdir('/usr/local');
    if (!fs.analyzePath('/usr/local/share').exists) fs.mkdir('/usr/local/share');
    if (!fs.analyzePath('/usr/local/share/liblouis').exists) fs.mkdir('/usr/local/share/liblouis');
    if (!fs.analyzePath('/usr/local/share/liblouis/tables').exists) {
      fs.mkdir('/usr/local/share/liblouis/tables');
    }

    const pathPtr = this.allocCString('/usr/local/share');
    try {
      this.mod._lou_wasm_init(pathPtr);
    } finally {
      this.mod._free(pathPtr);
    }
  }

  get isReady(): boolean {
    return this.mod !== null && this.mountedTableNames.length > 0;
  }

  getVersion(): string {
    if (!this.mod) return '';
    return this.mod.UTF8ToString(this.mod._lou_wasm_version());
  }

  getTablesVersion(): string {
    return this.mountedTableVersion;
  }

  /** Mount or hot-reload English tables from a gzipped or plain JSON EnglishTablesBundle. */
  mountTablesFromBytes(bytes: Uint8Array): EnglishTablesBundle {
    const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
    const raw = isGzip ? gunzipSync(bytes) : bytes;
    const bundle = JSON.parse(new TextDecoder('utf-8').decode(raw)) as EnglishTablesBundle;
    this.mountTables(bundle);
    return bundle;
  }

  /** Mount or hot-reload table contents directly into Emscripten's virtual filesystem. */
  mountTables(bundle: EnglishTablesBundle): void {
    const mod = this.requireModule();
    // Free cached compiled tables before replacing files so updated rules take effect immediately
    mod._lou_wasm_free();
    mod._lou_wasm_clear_error();

    const baseDir = '/usr/local/share/liblouis/tables';
    const names = Object.keys(bundle.tables);
    for (const name of names) {
      const safeName = name.replace(/^.*[\\/]/, '');
      mod.FS.writeFile(`${baseDir}/${safeName}`, bundle.tables[name]!);
    }
    this.mountedTableVersion = bundle.liblouisVersion;
    this.mountedTableNames = names;
  }

  checkTable(tableName: string): boolean {
    const mod = this.requireModule();
    const ptr = this.allocCString(tableName);
    try {
      return mod._lou_wasm_check_table(ptr) !== 0;
    } finally {
      mod._free(ptr);
    }
  }

  /** Forward translate English / Computer text into Unicode Braille Patterns (U+2800..U+28FF). */
  translate(text: string, mode: EnglishBrailleMode): string {
    if (!text) return '';
    const tableName = BRAILLE_MODES[mode].liblouisTable!;
    return this.runLou(tableName, text, false);
  }

  /** Back-translate Unicode Braille (or ASCII Braille) into English / Computer print text. */
  backTranslate(braille: string, mode: EnglishBrailleMode): string {
    if (!braille) return '';
    const tableName = BRAILLE_MODES[mode].liblouisTable!;
    const unicodeBrl = normalizeToUnicodeBraille(braille);
    return this.runLou(tableName, unicodeBrl, true);
  }

  /** Translate using an explicit liblouis table filename (e.g. `en-ueb-g2.ctb`). */
  translateWithTable(text: string, tableName: string): string {
    if (!text) return '';
    return this.runLou(tableName, text, false);
  }

  /** Back-translate using an explicit liblouis table filename. */
  backTranslateWithTable(braille: string, tableName: string): string {
    if (!braille) return '';
    const unicodeBrl = normalizeToUnicodeBraille(braille);
    return this.runLou(tableName, unicodeBrl, true);
  }

  dispose(): void {
    if (this.mod) {
      this.mod._lou_wasm_free();
    }
  }

  private requireModule(): LiblouisWasmModule {
    if (!this.mod) {
      throw new Error('LiblouisEngine has not been initialized. Call init() first.');
    }
    return this.mod;
  }

  private allocCString(str: string): number {
    const mod = this.requireModule();
    const len = mod.lengthBytesUTF8(str) + 1;
    const ptr = mod._malloc(len);
    if (!ptr) {
      throw new Error('Liblouis WASM memory allocation failed (out of memory).');
    }
    mod.stringToUTF8(str, ptr, len);
    return ptr;
  }

  private runLou(tableName: string, input: string, reverse: boolean): string {
    const mod = this.requireModule();
    const codePoints = Array.from(input, (ch) => ch.codePointAt(0)!);
    const inlen = codePoints.length;
    if (inlen === 0) return '';

    const tablePtr = this.allocCString(tableName);
    const inPtr = mod._malloc(inlen * 4);
    const outLenPtr = mod._malloc(4);
    if (!inPtr || !outLenPtr) {
      if (tablePtr) mod._free(tablePtr);
      if (inPtr) mod._free(inPtr);
      if (outLenPtr) mod._free(outLenPtr);
      throw new Error('Liblouis WASM memory allocation failed (out of memory).');
    }

    try {
      const inIndex = inPtr >>> 2;
      for (let i = 0; i < inlen; i++) {
        mod.HEAPU32[inIndex + i] = codePoints[i]!;
      }

      // Unmapped CJK/emoji can expand up to ~9 cells per code point; start at 12x + 128
      // and retry with a larger buffer if output fills capacity to prevent silent truncation.
      let maxOutLen = Math.max(512, inlen * 12 + 128);
      const MAX_ATTEMPTS = 4;

      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const outPtr = mod._malloc(maxOutLen * 4);
        if (!outPtr) {
          throw new Error('Liblouis WASM output buffer allocation failed (out of memory).');
        }
        try {
          mod.HEAP32[outLenPtr >>> 2] = maxOutLen;
          mod._lou_wasm_clear_error();
          const ok = reverse
            ? mod._lou_wasm_back_translate(tablePtr, inPtr, inlen, outPtr, outLenPtr, UNICODE_BRAILLE_MODE)
            : mod._lou_wasm_translate(tablePtr, inPtr, inlen, outPtr, outLenPtr, UNICODE_BRAILLE_MODE);

          if (!ok) {
            const err = mod.UTF8ToString(mod._lou_wasm_last_error());
            throw new Error(
              `liblouis ${reverse ? 'backTranslate' : 'translate'} failed for table "${tableName}": ${err || 'unknown error'}`,
            );
          }

          const outLen = mod.HEAP32[outLenPtr >>> 2]!;
          if (outLen >= maxOutLen - 1 && attempt + 1 < MAX_ATTEMPTS) {
            maxOutLen *= 2;
            continue;
          }

          const outIndex = outPtr >>> 2;
          const outChars: string[] = new Array(outLen);
          for (let i = 0; i < outLen; i++) {
            outChars[i] = String.fromCodePoint(mod.HEAPU32[outIndex + i]!);
          }
          return outChars.join('');
        } finally {
          mod._free(outPtr);
        }
      }
      return '';
    } finally {
      mod._free(tablePtr);
      mod._free(inPtr);
      mod._free(outLenPtr);
    }
  }
}
