/**
 * DAISY MathCAT v0.7.8 WebAssembly Engine Wrapper (UEB Technical Math Braille).
 *
 * Mirrors `LiblouisEngine` so Web PWA, Tauri Desktop (WebView2 / WKWebView), and Node.js
 * all execute the exact same synchronous offline MathML -> UEB Math Braille engine once
 * initialized from `mathcat.wasm`.
 */

import { BRAILLE_BLANK } from '../braille/encoding.js';

export interface MathCatWasmInstance {
  readonly version: string;
  setUebStartMode(mode: 'Grade1' | 'Grade2'): void;
  mathmlToUeb(mathml: string): string;
}

export type MathCatModuleFactory = (options?: {
  wasmBinary?: ArrayBuffer | Uint8Array;
  wasmUrl?: string;
}) => Promise<MathCatWasmInstance>;

export interface MathTranslatorBackend {
  readonly isReady: boolean;
  getVersion(): string;
  translateMathML(mathml: string, options?: { uebGrade?: 1 | 2 }): string;
}

const MAX_CACHE_ENTRIES = 512;

export class MathCatEngine implements MathTranslatorBackend {
  private mod: MathCatWasmInstance | null = null;
  private currentGrade: 1 | 2 = 2;
  private cache = new Map<string, string>();

  async init(
    createModule: MathCatModuleFactory,
    options?: {
      wasmBinary?: ArrayBuffer | Uint8Array;
      wasmUrl?: string;
    },
  ): Promise<void> {
    this.mod = await createModule(options);
    this.currentGrade = 2;
    this.cache.clear();
  }

  get isReady(): boolean {
    return this.mod !== null;
  }

  getVersion(): string {
    return this.mod?.version ?? '';
  }

  /**
   * Synchronously translate Presentation MathML into UEB Technical Unicode Braille (`U+2800..U+28FF`).
   */
  translateMathML(mathml: string, options?: { uebGrade?: 1 | 2 }): string {
    if (!mathml) return '';
    const mod = this.requireModule();
    const uebGrade: 1 | 2 = options?.uebGrade === 1 ? 1 : 2;
    const cacheKey = `${uebGrade}\0${mathml}`;
    const cached = this.cache.get(cacheKey);
    if (cached !== undefined) {
      return cached;
    }

    if (uebGrade !== this.currentGrade) {
      mod.setUebStartMode(uebGrade === 1 ? 'Grade1' : 'Grade2');
      this.currentGrade = uebGrade;
    }

    const raw = mod.mathmlToUeb(mathml);
    // Ensure any ASCII spaces in MathCAT output become canonical Unicode Braille blank (U+2800)
    const normalized = raw.replace(/ /g, BRAILLE_BLANK);

    if (this.cache.size >= MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) {
        this.cache.delete(oldestKey);
      }
    }
    this.cache.set(cacheKey, normalized);
    return normalized;
  }

  private requireModule(): MathCatWasmInstance {
    if (!this.mod) {
      throw new Error('MathCatEngine has not been initialized. Call init() first.');
    }
    return this.mod;
  }
}
