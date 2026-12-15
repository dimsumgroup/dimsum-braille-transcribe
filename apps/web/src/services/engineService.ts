/**
 * Dimsum Braille Engine Service — manages runtime lifecycle of:
 *  - CantoneseDictionary (235,172 entries + user/document custom dicts)
 *  - LiblouisEngine (official v3.40.0 WASM + hot-reloadable English tables)
 *  - MathCatEngine (DAISY MathCAT v0.7.8 WASM for UEB Technical Math Braille)
 *  - MixedBrailleTranslator (bidirectional Chinese + English + UEB Math)
 *  - Multi-format file importer (.bxb, .brt, .brf, .txt, .docx, .rtf, .tex, .md) & .bxb saver
 */

import {
  CantoneseDictionary,
  LiblouisEngine,
  MathCatEngine,
  MixedBrailleTranslator,
  createDefaultLayout,
  decodeBxb,
  decodeTextBytes,
  extractParagraphsFromRtf,
  extractRichDocx,
  importBrf,
  importBrt,
  importLatexDocument,
  lookupReverseCandidates,
  nextId,
  type BrailleMode,
  type BxbDocument,
  type CustomDictEntry,
  type EnglishBrailleMode,
  type LiblouisModuleFactory,
  type MathCatModuleFactory,
  type Paragraph,
  type ReverseCandidate,
  type TableArchiveEntry,
} from '@dimsum/core';
import {
  checkForTableUpdates,
  downloadAndStoreTable,
  installTableArchiveEntry,
  loadInitialTables,
  resetToBundledTables,
  resolveLocalAssetUrl,
  rollbackSingleTableToBundled,
  rollbackSingleTableToPrevious,
  setTablePinned,
  type InstalledTableVersions,
  type TableKind,
} from './tableStore';
import { isTauriDesktop } from './platform';

const USER_DICT_KEY = 'dimsum_user_custom_dict_v1';

export interface EngineBootResult {
  versions: InstalledTableVersions;
  liblouisWasmVersion: string;
  mathCatVersion: string;
  dictEntryCount: number;
  autoUpdatedTables: string[];
}

export class BrailleEngineService {
  readonly dict = new CantoneseDictionary();
  readonly louis = new LiblouisEngine();
  readonly math = new MathCatEngine();
  readonly translator: MixedBrailleTranslator;

  private ready = false;
  private initPromise: Promise<EngineBootResult> | null = null;
  private installedVersions: InstalledTableVersions | null = null;

  constructor() {
    this.translator = new MixedBrailleTranslator(this.dict, this.louis, this.math);
  }

  get isReady(): boolean {
    return this.ready;
  }

  getVersions(): InstalledTableVersions | null {
    return this.installedVersions;
  }

  /** Initialize dictionary + liblouis WASM + MathCAT UEB Math WASM + user custom dictionary. */
  async initialize(): Promise<EngineBootResult> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInitialize().catch((err) => {
      this.initPromise = null;
      throw err;
    });
    return this.initPromise;
  }

  private async doInitialize(): Promise<EngineBootResult> {
    const [{ cantoneseBytes, englishBytes, versions }, wasmBinary, mathWasmBinary] =
      await Promise.all([
        loadInitialTables(),
        fetch(resolveLocalAssetUrl('liblouis/liblouis.wasm')).then(async (r) => {
          if (!r.ok) throw new Error(`無法載入 liblouis.wasm (${r.status})`);
          return new Uint8Array(await r.arrayBuffer());
        }),
        fetch(resolveLocalAssetUrl('mathcat/mathcat.wasm'))
          .then(async (r) => (r.ok ? new Uint8Array(await r.arrayBuffer()) : null))
          .catch(() => null),
      ]);

    // Load Emscripten ES module dynamically from public/liblouis/liblouis.mjs
    const mjsUrl = resolveLocalAssetUrl('liblouis/liblouis.mjs');
    const mod = (await import(/* @vite-ignore */ mjsUrl)) as { default: LiblouisModuleFactory };

    await this.louis.init(mod.default, { wasmBinary });
    this.louis.mountTablesFromBytes(englishBytes);
    this.dict.loadFromBytes(cantoneseBytes);

    // Load DAISY MathCAT UEB Math WASM (non-fatal fallback so Cantonese/English always boot)
    if (mathWasmBinary) {
      try {
        const mathMjsUrl = resolveLocalAssetUrl('mathcat/mathcat.mjs');
        const mathMod = (await import(/* @vite-ignore */ mathMjsUrl)) as {
          default: MathCatModuleFactory;
        };
        await this.math.init(mathMod.default, { wasmBinary: mathWasmBinary });
      } catch {
        // Fallback: literary translation continues cleanly
      }
    }

    // Load persisted user custom dictionary (always independent of table updates)
    const userCustom = this.loadUserCustomDict();
    this.dict.setUserCustomEntries(userCustom);

    this.installedVersions = versions;
    this.ready = true;

    const autoUpdatedTables: string[] = [];

    // Web version policy: automatically check & update Cantonese and English tables silently!
    // Desktop version policy: DO NOT auto-update — user explicitly decides in Update Center!
    if (!isTauriDesktop()) {
      try {
        const updated = await this.autoUpdateTablesForWeb();
        autoUpdatedTables.push(...updated);
      } catch {
        // Offline or network issue — bundled/cached tables continue working seamlessly
      }
    }

    return {
      versions: this.installedVersions!,
      liblouisWasmVersion: this.louis.getVersion(),
      mathCatVersion: this.math.getVersion(),
      dictEntryCount: this.dict.getStats().entryCount,
      autoUpdatedTables,
    };
  }

  /** Web-only automatic background update for unpinned Cantonese dict & official English liblouis tables. */
  async autoUpdateTablesForWeb(): Promise<string[]> {
    if (!this.installedVersions) return [];
    const updatedNames: string[] = [];
    const { check, manifestUrl } = await checkForTableUpdates(this.installedVersions);

    if (check.cantoneseUpdateAvailable && !this.installedVersions.cantonesePinned) {
      const res = await downloadAndStoreTable('cantonese', check.remoteManifest, manifestUrl, {
        current: this.installedVersions,
        pin: false,
      });
      this.dict.loadFromBytes(res.bytes);
      this.installedVersions = {
        ...this.installedVersions,
        ...res.metaPatch,
        lastCheckedAt: new Date().toISOString(),
      };
      updatedNames.push(`點心粵語字庫 v${res.version}`);
    }

    if (check.englishUpdateAvailable && !this.installedVersions.englishPinned) {
      const res = await downloadAndStoreTable('english', check.remoteManifest, manifestUrl, {
        current: this.installedVersions,
        pin: false,
      });
      this.louis.mountTablesFromBytes(res.bytes);
      this.installedVersions = {
        ...this.installedVersions,
        ...res.metaPatch,
        lastCheckedAt: new Date().toISOString(),
      };
      updatedNames.push(`官方 liblouis 英文點字表 v${res.version}`);
    }

    return updatedNames;
  }

  /** Apply a user-selected update to latest remote version (unpins that table). */
  async applyTableUpdate(
    kind: TableKind,
    manifestUrl?: string,
  ): Promise<{ version: string; versions: InstalledTableVersions }> {
    if (!this.installedVersions) throw new Error('引擎尚未初始化');
    const { check, manifestUrl: resolvedUrl } = await checkForTableUpdates(
      this.installedVersions,
      manifestUrl,
    );
    const res = await downloadAndStoreTable(kind, check.remoteManifest, resolvedUrl, {
      current: this.installedVersions,
      pin: false,
    });

    if (kind === 'cantonese') {
      this.dict.loadFromBytes(res.bytes);
    } else {
      this.louis.mountTablesFromBytes(res.bytes);
    }
    this.installedVersions = {
      ...this.installedVersions,
      ...res.metaPatch,
    };
    return { version: res.version, versions: this.installedVersions };
  }

  /** Switch a single table (`cantonese` or `english`) to a specific archived version from manifest. */
  async switchTableToArchive(
    kind: TableKind,
    entry: TableArchiveEntry,
    manifestUrl: string,
    pin = true,
  ): Promise<{ version: string; versions: InstalledTableVersions }> {
    if (!this.installedVersions) throw new Error('引擎尚未初始化');
    const res = await installTableArchiveEntry(kind, entry, manifestUrl, {
      current: this.installedVersions,
      pin,
    });
    if (kind === 'cantonese') {
      this.dict.loadFromBytes(res.bytes);
    } else {
      this.louis.mountTablesFromBytes(res.bytes);
    }
    this.installedVersions = {
      ...this.installedVersions,
      ...res.metaPatch,
    };
    return { version: res.version, versions: this.installedVersions };
  }

  /** Switch a single table (`cantonese` or `english`) back to its bundled version without affecting the other. */
  async switchTableToBundled(
    kind: TableKind,
    pin = true,
  ): Promise<{ version: string; versions: InstalledTableVersions }> {
    if (!this.installedVersions) throw new Error('引擎尚未初始化');
    const res = await rollbackSingleTableToBundled(kind, {
      current: this.installedVersions,
      pin,
    });
    if (kind === 'cantonese') {
      this.dict.loadFromBytes(res.bytes);
    } else {
      this.louis.mountTablesFromBytes(res.bytes);
    }
    this.installedVersions = {
      ...this.installedVersions,
      ...res.metaPatch,
    };
    const version =
      kind === 'cantonese'
        ? this.installedVersions.cantoneseVersion
        : this.installedVersions.englishVersion;
    return { version, versions: this.installedVersions };
  }

  /** Roll back a single table (`cantonese` or `english`) to its offline local previous backup. */
  async rollbackTableToPrevious(
    kind: TableKind,
  ): Promise<{ version: string; versions: InstalledTableVersions }> {
    if (!this.installedVersions) throw new Error('引擎尚未初始化');
    const res = await rollbackSingleTableToPrevious(kind, this.installedVersions, { pin: true });
    if (kind === 'cantonese') {
      this.dict.loadFromBytes(res.bytes);
    } else {
      this.louis.mountTablesFromBytes(res.bytes);
    }
    this.installedVersions = {
      ...this.installedVersions,
      ...res.metaPatch,
    };
    return { version: res.restoredVersion, versions: this.installedVersions };
  }

  /** Toggle version pinning for a single table (pauses Web auto-update / Desktop startup prompts for that table). */
  setTableVersionPinned(kind: TableKind, pinned: boolean): InstalledTableVersions {
    if (!this.installedVersions) throw new Error('引擎尚未初始化');
    const patch = setTablePinned(kind, pinned);
    this.installedVersions = {
      ...this.installedVersions,
      ...patch,
    };
    return this.installedVersions;
  }

  /** Roll back BOTH tables to bundled versions and clear all caches & pins (preserving personal custom dictionary). */
  async rollbackToBundledTables(): Promise<InstalledTableVersions> {
    await resetToBundledTables();
    const { cantoneseBytes, englishBytes, versions } = await loadInitialTables();
    this.dict.loadFromBytes(cantoneseBytes);
    this.louis.mountTablesFromBytes(englishBytes);
    this.installedVersions = versions;
    return versions;
  }

  // --- User Custom Dictionary persistence ---

  loadUserCustomDict(): CustomDictEntry[] {
    try {
      const raw = localStorage.getItem(USER_DICT_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CustomDictEntry[]) : [];
    } catch {
      return [];
    }
  }

  saveUserCustomDict(entries: CustomDictEntry[]): void {
    this.dict.setUserCustomEntries(entries);
    try {
      localStorage.setItem(USER_DICT_KEY, JSON.stringify(entries));
    } catch {
      // ignore storage errors
    }
  }

  setDocumentCustomDict(entries: CustomDictEntry[]): void {
    this.dict.setDocumentCustomEntries(entries);
  }

  // --- Unified file importer (.bxb, .brt, .brf, .txt, .docx, .rtf, .tex, .md) ---

  importFileBytes(
    bytes: Uint8Array,
    filename: string,
    mode: BrailleMode,
    englishSubMode: EnglishBrailleMode,
    mathExamMode = false,
  ): { doc: BxbDocument; notice: string } {
    const cleanName = filename.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? filename;
    const dotIdx = cleanName.lastIndexOf('.');
    const ext = dotIdx > 0 ? cleanName.slice(dotIdx + 1).toLowerCase() : '';

    if (ext === 'bxb') {
      const doc = decodeBxb(bytes);
      const realTitle = cleanName.replace(/\.bxb$/i, '').trim();
      if (realTitle) {
        doc.metadata = { ...doc.metadata, title: realTitle };
      }
      this.setDocumentCustomDict(doc.customDict);
      return { doc, notice: `已開啟點心專案檔 ${cleanName}` };
    }

    // All non-.bxb imports start with an empty document custom dictionary so entries from
    // a previously opened `.bxb` never leak into newly imported files.
    this.setDocumentCustomDict([]);

    if (ext === 'brt') {
      const doc = importBrt(bytes, cleanName);
      return {
        doc,
        notice: `已匯入 .brt 點字檔 ${cleanName}（共 ${doc.paragraphs.length} 段）；儲存時將自動轉存為 .bxb 專案檔。`,
      };
    }

    if (ext === 'brf' || ext === 'brl') {
      const rawDoc = importBrf(bytes, cleanName, mode, englishSubMode);
      const translatedParagraphs: Paragraph[] = rawDoc.paragraphs.map((p) => {
        const lineBrl = p.phrases.map((ph) => ph.braille).join('');
        if (!lineBrl.trim()) return p;
        return {
          ...p,
          phrases: this.translator.translateParagraphReverse(lineBrl, { mode, englishSubMode }),
        };
      });
      return {
        doc: { ...rawDoc, paragraphs: translatedParagraphs },
        notice: `已匯入點字檔 ${cleanName} 並完成反向轉譯`,
      };
    }

    if (ext === 'docx') {
      const extracted = extractRichDocx(bytes);
      const effectiveMathExamMode = extracted.mathCount > 0;
      const isComputerMode = mode === 'comp6' || mode === 'comp8';
      const hasCjkText = extracted.paragraphs.some((p) =>
        /[\u3400-\u9fff\uf900-\ufaff]/.test(p.text),
      );
      const paragraphs: Paragraph[] = extracted.paragraphs.map((item) => ({
        id: nextId('p'),
        align: item.align,
        pageBreakBefore: item.pageBreakBefore,
        phrases: this.translator.translateRichParagraphForward(item.segments, {
          mode,
          englishSubMode,
          mathExamMode: effectiveMathExamMode,
        }),
      }));
      const now = new Date().toISOString();
      const equationTotal = extracted.ommlCount + extracted.mathtypeCount;
      const detailParts: string[] = [`共 ${paragraphs.length} 段`];
      if (!isComputerMode) {
        if (equationTotal > 0) {
          detailParts.push(`已轉譯 ${equationTotal} 條方程式（UEB 數學點字）並自動開啟數學試卷模式`);
        } else if (extracted.mathCount > 0) {
          detailParts.push('已偵測數學格式並自動開啟數學試卷模式');
        } else if (mathExamMode) {
          detailParts.push('未偵測到數學算式，已自動關閉數學試卷模式');
        }
      } else {
        if (equationTotal > 0) {
          detailParts.push(`偵測到 ${equationTotal} 條方程式並開啟數學試卷模式`);
        } else if (extracted.mathCount > 0) {
          detailParts.push('偵測到數學格式並開啟數學試卷模式');
        } else if (mathExamMode) {
          detailParts.push('已自動關閉數學試卷模式');
        }
        if (extracted.mathCount > 0 || hasCjkText) {
          detailParts.push(
            '提示：目前為電腦點字模式，如需轉譯中文與 UEB 數學點字，請按 Alt+4（macOS 為 Option+4）切換回廣東話模式',
          );
        }
      }
      if (extracted.diagramCount > 0) {
        detailParts.push(`另含 ${extracted.diagramCount} 幅圖片或圖形（需配合觸覺圖）`);
      }
      return {
        doc: {
          schemaVersion: 1,
          app: '點心點譯工具',
          metadata: {
            title: filename.replace(/\.docx$/i, ''),
            author: '',
            createdAt: now,
            updatedAt: now,
            defaultMode: mode,
            englishSubMode,
            importedFrom: 'docx',
            mathExamMode: effectiveMathExamMode || undefined,
          },
          layout: createDefaultLayout(),
          paragraphs,
          customDict: [],
        },
        notice: `已匯入 Word 文件 ${filename}（${detailParts.join('；')}）`,
      };
    }

    if (ext === 'rtf') {
      const imported = extractParagraphsFromRtf(bytes);
      const paragraphs: Paragraph[] = imported.map((item) => ({
        id: nextId('p'),
        align: item.align,
        pageBreakBefore: item.pageBreakBefore,
        phrases: this.translator.translateParagraphForward(item.text, {
          mode,
          englishSubMode,
          mathExamMode,
        }),
      }));
      const now = new Date().toISOString();
      return {
        doc: {
          schemaVersion: 1,
          app: '點心點譯工具',
          metadata: {
            title: filename.replace(/\.rtf$/i, ''),
            author: '',
            createdAt: now,
            updatedAt: now,
            defaultMode: mode,
            englishSubMode,
            importedFrom: 'rtf',
            mathExamMode: mathExamMode || undefined,
          },
          layout: createDefaultLayout(),
          paragraphs,
          customDict: [],
        },
        notice: `已匯入 RTF 文件 ${filename}（共 ${paragraphs.length} 段）`,
      };
    }

    if (ext === 'tex' || ext === 'md' || ext === 'markdown') {
      const kind = ext === 'tex' ? 'tex' : 'md';
      const imported = importLatexDocument(bytes, kind);
      const isComputerMode = mode === 'comp6' || mode === 'comp8';
      const hasCjkText = imported.paragraphs.some((line) =>
        /[\u3400-\u9fff\uf900-\ufaff]/.test(line),
      );
      const paragraphs: Paragraph[] = (imported.paragraphs.length > 0 ? imported.paragraphs : ['']).map(
        (line) => ({
          id: nextId('p'),
          align: 'left',
          phrases: this.translator.translateParagraphForward(line, { mode, englishSubMode, mathExamMode }),
        }),
      );
      const now = new Date().toISOString();
      const label = kind === 'tex' ? 'LaTeX' : 'Markdown';
      const mathSummary =
        imported.mathCount > 0
          ? isComputerMode
            ? `；偵測到 ${imported.mathCount} 條 LaTeX 算式`
            : `；已轉譯 ${imported.mathCount} 條 LaTeX 算式為 UEB 數學點字`
          : '';
      const modeHint =
        isComputerMode && (imported.mathCount > 0 || hasCjkText)
          ? '（提示：目前為電腦點字模式，如需轉譯中文與 UEB 數學點字，請按 Alt+4／Option+4 切換回廣東話模式）'
          : '';
      return {
        doc: {
          schemaVersion: 1,
          app: '點心點譯工具',
          metadata: {
            title: filename.replace(/\.[^.]+$/, ''),
            author: '',
            createdAt: now,
            updatedAt: now,
            defaultMode: mode,
            englishSubMode,
            importedFrom: kind,
            mathExamMode: mathExamMode || undefined,
          },
          layout: createDefaultLayout(),
          paragraphs,
          customDict: [],
        },
        notice: `已匯入 ${label} 文件 ${filename}（共 ${paragraphs.length} 段${mathSummary}）；儲存時將另存為 .bxb 專案檔。${modeHint}`,
      };
    }

    // Default: plain text (.txt or unknown text) with UTF-8 / UTF-16 / Big5-HKSCS auto-detection
    const decoded = decodeTextBytes(bytes);
    const lines = decoded.text.split(/\r?\n/);
    const paragraphs: Paragraph[] = lines.map((line) => ({
      id: nextId('p'),
      align: 'left',
      phrases: decoded.isBraille
        ? this.translator.translateParagraphReverse(line, { mode, englishSubMode })
        : this.translator.translateParagraphForward(line, { mode, englishSubMode, mathExamMode }),
    }));
    const now = new Date().toISOString();
    return {
      doc: {
        schemaVersion: 1,
        app: '點心點譯工具',
        metadata: {
          title: filename.replace(/\.[^.]+$/, ''),
          author: '',
          createdAt: now,
          updatedAt: now,
          defaultMode: mode,
          englishSubMode,
          importedFrom: 'txt',
          mathExamMode: mathExamMode || undefined,
        },
        layout: createDefaultLayout(),
        paragraphs,
        customDict: [],
      },
      notice: `已匯入純文字檔 ${filename}（偵測編碼：${decoded.encoding.toUpperCase()}${decoded.isBraille ? '，點字反譯' : ''}）`,
    };
  }

  /**
   * Parse an external file for inserting into the current `.bxb` project without mutating
   * the active project's custom dictionary, title, layout, or turning off `mathExamMode`.
   * Explicitly excludes `.brt` (use Open File to import `.brt` into a new `.bxb`).
   */
  parseFileForInsert(
    bytes: Uint8Array,
    filename: string,
    mode: BrailleMode,
    englishSubMode: EnglishBrailleMode,
    currentMathExamMode = false,
  ): {
    filename: string;
    paragraphs: Paragraph[];
    customDict: CustomDictEntry[];
    enableMathExamMode: boolean;
    summary: string;
  } {
    const cleanName = filename.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? filename;
    const dotIdx = cleanName.lastIndexOf('.');
    const ext = dotIdx > 0 ? cleanName.slice(dotIdx + 1).toLowerCase() : '';

    if (ext === 'brt') {
      throw new Error('插入檔案不支援 .brt 格式；請改用「開啟檔案」載入 .brt 並另存為 .bxb。');
    }

    if (ext === 'bxb') {
      const parsed = decodeBxb(bytes);
      const lockedCount = parsed.paragraphs.reduce(
        (acc, p) => acc + p.phrases.filter((ph) => ph.locked).length,
        0,
      );
      const parts = [`共 ${parsed.paragraphs.length} 段`];
      if (lockedCount > 0) parts.push(`保留 ${lockedCount} 個鎖定詞元`);
      if (parsed.customDict.length > 0) parts.push(`併入 ${parsed.customDict.length} 條文件詞庫`);
      return {
        filename: cleanName,
        paragraphs: parsed.paragraphs,
        customDict: parsed.customDict,
        enableMathExamMode: Boolean(parsed.metadata.mathExamMode),
        summary: `點心專案檔（${parts.join('，')}）`,
      };
    }

    if (ext === 'brf' || ext === 'brl') {
      const rawDoc = importBrf(bytes, cleanName, mode, englishSubMode);
      const paragraphs: Paragraph[] = rawDoc.paragraphs.map((p) => {
        const lineBrl = p.phrases.map((ph) => ph.braille).join('');
        if (!lineBrl.trim()) return p;
        return {
          ...p,
          phrases: this.translator.translateParagraphReverse(lineBrl, { mode, englishSubMode }),
        };
      });
      return {
        filename: cleanName,
        paragraphs,
        customDict: [],
        enableMathExamMode: false,
        summary: `點字檔（共 ${paragraphs.length} 段，已完成反向轉譯）`,
      };
    }

    if (ext === 'docx') {
      const extracted = extractRichDocx(bytes);
      const hasMath = extracted.mathCount > 0;
      const isComputerMode = mode === 'comp6' || mode === 'comp8';
      const hasCjkText = extracted.paragraphs.some((p) =>
        /[\u3400-\u9fff\uf900-\ufaff]/.test(p.text),
      );
      const paragraphs: Paragraph[] = extracted.paragraphs.map((item) => ({
        id: nextId('p'),
        align: item.align,
        pageBreakBefore: item.pageBreakBefore,
        phrases: this.translator.translateRichParagraphForward(item.segments, {
          mode,
          englishSubMode,
          mathExamMode: hasMath,
        }),
      }));
      const equationTotal = extracted.ommlCount + extracted.mathtypeCount;
      const detailParts: string[] = [`共 ${paragraphs.length} 段`];
      if (!isComputerMode) {
        if (equationTotal > 0) {
          detailParts.push(`含 ${equationTotal} 條方程式（UEB 數學點字）`);
        } else if (hasMath) {
          detailParts.push('含數學格式（UEB 數學點字）');
        }
      } else if (hasMath || hasCjkText) {
        detailParts.push('目前為電腦點字模式，如需轉譯中文與 UEB 數學請按 Alt+4／Option+4');
      }
      if (extracted.diagramCount > 0) {
        detailParts.push(`另含 ${extracted.diagramCount} 幅圖片或圖形`);
      }
      return {
        filename: cleanName,
        paragraphs,
        customDict: [],
        enableMathExamMode: hasMath,
        summary: `Word 文件（${detailParts.join('；')}）`,
      };
    }

    if (ext === 'rtf') {
      const imported = extractParagraphsFromRtf(bytes);
      const paragraphs: Paragraph[] = imported.map((item) => ({
        id: nextId('p'),
        align: item.align,
        pageBreakBefore: item.pageBreakBefore,
        phrases: this.translator.translateParagraphForward(item.text, {
          mode,
          englishSubMode,
          mathExamMode: currentMathExamMode,
        }),
      }));
      return {
        filename: cleanName,
        paragraphs,
        customDict: [],
        enableMathExamMode: false,
        summary: `RTF 文件（共 ${paragraphs.length} 段）`,
      };
    }

    if (ext === 'tex' || ext === 'md' || ext === 'markdown') {
      const kind = ext === 'tex' ? 'tex' : 'md';
      const imported = importLatexDocument(bytes, kind);
      const isComputerMode = mode === 'comp6' || mode === 'comp8';
      const paragraphs: Paragraph[] = (imported.paragraphs.length > 0 ? imported.paragraphs : ['']).map(
        (line) => ({
          id: nextId('p'),
          align: 'left',
          phrases: this.translator.translateParagraphForward(line, {
            mode,
            englishSubMode,
            mathExamMode: currentMathExamMode,
          }),
        }),
      );
      const label = kind === 'tex' ? 'LaTeX' : 'Markdown';
      const mathSummary =
        imported.mathCount > 0
          ? isComputerMode
            ? `；偵測到 ${imported.mathCount} 條 LaTeX 算式`
            : `；含 ${imported.mathCount} 條 LaTeX 算式`
          : '';
      return {
        filename: cleanName,
        paragraphs,
        customDict: [],
        enableMathExamMode: false,
        summary: `${label} 文件（共 ${paragraphs.length} 段${mathSummary}）`,
      };
    }

    // Default: plain text (.txt) with UTF-8 / UTF-16 / Big5-HKSCS auto-detection
    const decoded = decodeTextBytes(bytes);
    const lines = decoded.text.split(/\r?\n/);
    const paragraphs: Paragraph[] = lines.map((line) => ({
      id: nextId('p'),
      align: 'left',
      phrases: decoded.isBraille
        ? this.translator.translateParagraphReverse(line, { mode, englishSubMode })
        : this.translator.translateParagraphForward(line, {
            mode,
            englishSubMode,
            mathExamMode: currentMathExamMode,
          }),
    }));
    return {
      filename: cleanName,
      paragraphs,
      customDict: [],
      enableMathExamMode: false,
      summary: `純文字檔（共 ${paragraphs.length} 段，編碼 ${decoded.encoding.toUpperCase()}${decoded.isBraille ? '，點字反譯' : ''}）`,
    };
  }

  lookupHomophones(brailleSlice: string): ReverseCandidate[] {
    return lookupReverseCandidates(brailleSlice, this.dict, 20);
  }
}

export const engineService = new BrailleEngineService();
