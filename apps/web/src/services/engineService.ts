/**
 * Dimsum Braille Engine Service — manages runtime lifecycle of:
 *  - CantoneseDictionary (235,172 entries + user/document custom dicts)
 *  - LiblouisEngine (official v3.40.0 WASM + hot-reloadable English tables)
 *  - MixedBrailleTranslator (bidirectional Chinese + English)
 *  - Multi-format file importer (.bxb, .brt, .brf, .txt, .docx, .rtf) & .bxb saver
 */

import {
  CantoneseDictionary,
  LiblouisEngine,
  MixedBrailleTranslator,
  createDefaultLayout,
  decodeBxb,
  decodeTextBytes,
  extractParagraphsFromDocx,
  extractParagraphsFromRtf,
  importBrf,
  importBrt,
  lookupReverseCandidates,
  nextId,
  type BrailleMode,
  type BxbDocument,
  type CustomDictEntry,
  type EnglishBrailleMode,
  type LiblouisModuleFactory,
  type Paragraph,
  type ReverseCandidate,
} from '@dimsum/core';
import {
  checkForTableUpdates,
  downloadAndStoreTable,
  loadInitialTables,
  resetToBundledTables,
  resolveLocalAssetUrl,
  type InstalledTableVersions,
} from './tableStore';
import { isTauriDesktop } from './platform';

const USER_DICT_KEY = 'dimsum_user_custom_dict_v1';

export interface EngineBootResult {
  versions: InstalledTableVersions;
  liblouisWasmVersion: string;
  dictEntryCount: number;
  autoUpdatedTables: string[];
}

export class BrailleEngineService {
  readonly dict = new CantoneseDictionary();
  readonly louis = new LiblouisEngine();
  readonly translator: MixedBrailleTranslator;

  private ready = false;
  private initPromise: Promise<EngineBootResult> | null = null;
  private installedVersions: InstalledTableVersions | null = null;

  constructor() {
    this.translator = new MixedBrailleTranslator(this.dict, this.louis);
  }

  get isReady(): boolean {
    return this.ready;
  }

  getVersions(): InstalledTableVersions | null {
    return this.installedVersions;
  }

  /** Initialize dictionary + liblouis WASM + user custom dictionary. */
  async initialize(): Promise<EngineBootResult> {
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInitialize();
    return this.initPromise;
  }

  private async doInitialize(): Promise<EngineBootResult> {
    const [{ cantoneseBytes, englishBytes, versions }, wasmBinary] = await Promise.all([
      loadInitialTables(),
      fetch(resolveLocalAssetUrl('liblouis/liblouis.wasm')).then(async (r) => {
        if (!r.ok) throw new Error(`無法載入 liblouis.wasm (${r.status})`);
        return new Uint8Array(await r.arrayBuffer());
      }),
    ]);

    // Load Emscripten ES module dynamically from public/liblouis/liblouis.mjs
    const mjsUrl = resolveLocalAssetUrl('liblouis/liblouis.mjs');
    const mod = (await import(/* @vite-ignore */ mjsUrl)) as { default: LiblouisModuleFactory };

    await this.louis.init(mod.default, { wasmBinary });
    this.louis.mountTablesFromBytes(englishBytes);
    this.dict.loadFromBytes(cantoneseBytes);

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
      dictEntryCount: this.dict.getStats().entryCount,
      autoUpdatedTables,
    };
  }

  /** Web-only automatic background update for both Cantonese dict & official English liblouis tables. */
  async autoUpdateTablesForWeb(): Promise<string[]> {
    if (!this.installedVersions) return [];
    const updatedNames: string[] = [];
    const { check, manifestUrl } = await checkForTableUpdates(this.installedVersions);

    if (check.cantoneseUpdateAvailable) {
      const res = await downloadAndStoreTable('cantonese', check.remoteManifest, manifestUrl);
      this.dict.loadFromBytes(res.bytes);
      this.installedVersions = {
        ...this.installedVersions,
        cantoneseVersion: res.version,
        cantoneseSha256: res.sha256,
        cantoneseSource: 'cached',
        lastCheckedAt: new Date().toISOString(),
      };
      updatedNames.push(`點心粵語字庫 v${res.version}`);
    }

    if (check.englishUpdateAvailable) {
      const res = await downloadAndStoreTable('english', check.remoteManifest, manifestUrl);
      this.louis.mountTablesFromBytes(res.bytes);
      this.installedVersions = {
        ...this.installedVersions,
        englishVersion: res.version,
        englishSha256: res.sha256,
        englishSource: 'cached',
        lastCheckedAt: new Date().toISOString(),
      };
      updatedNames.push(`官方 liblouis 英文點字表 v${res.version}`);
    }

    return updatedNames;
  }

  /** Apply a user-selected table update (Desktop opt-in or manual Web refresh). */
  async applyTableUpdate(
    kind: 'cantonese' | 'english',
    manifestUrl?: string,
  ): Promise<{ version: string; versions: InstalledTableVersions }> {
    if (!this.installedVersions) throw new Error('引擎尚未初始化');
    const { check, manifestUrl: resolvedUrl } = await checkForTableUpdates(
      this.installedVersions,
      manifestUrl,
    );
    const res = await downloadAndStoreTable(kind, check.remoteManifest, resolvedUrl);

    if (kind === 'cantonese') {
      this.dict.loadFromBytes(res.bytes);
      this.installedVersions = {
        ...this.installedVersions,
        cantoneseVersion: res.version,
        cantoneseSha256: res.sha256,
        cantoneseSource: 'cached',
      };
    } else {
      this.louis.mountTablesFromBytes(res.bytes);
      this.installedVersions = {
        ...this.installedVersions,
        englishVersion: res.version,
        englishSha256: res.sha256,
        englishSource: 'cached',
      };
    }
    return { version: res.version, versions: this.installedVersions };
  }

  /** Roll back to bundled tables (preserving personal custom dictionary). */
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

  // --- Unified file importer (.bxb, .brt, .brf, .brl, .txt, .docx, .rtf) ---

  importFileBytes(
    bytes: Uint8Array,
    filename: string,
    mode: BrailleMode,
    englishSubMode: EnglishBrailleMode,
  ): { doc: BxbDocument; notice: string } {
    const ext = filename.split('.').pop()?.toLowerCase() ?? '';

    if (ext === 'bxb') {
      const doc = decodeBxb(bytes);
      const cleanName = filename.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? filename;
      const realTitle = cleanName.replace(/\.bxb$/i, '').trim();
      if (realTitle) {
        doc.metadata = { ...doc.metadata, title: realTitle };
      }
      this.setDocumentCustomDict(doc.customDict);
      return { doc, notice: `已開啟點心專案檔 ${cleanName}` };
    }

    if (ext === 'brt') {
      const doc = importBrt(bytes, filename);
      this.setDocumentCustomDict([]);
      return {
        doc,
        notice: `已匯入 .brt 點字檔 ${filename}（共 ${doc.paragraphs.length} 段）；儲存時將自動轉存為 .bxb 專案檔。`,
      };
    }

    if (ext === 'brf' || ext === 'brl') {
      const rawDoc = importBrf(bytes, filename, mode);
      // Automatically back-translate imported Braille lines so both panes are populated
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
        notice: `已匯入點字檔 ${filename} 並完成反向轉譯`,
      };
    }

    if (ext === 'docx') {
      const imported = extractParagraphsFromDocx(bytes);
      const paragraphs: Paragraph[] = imported.map((item) => ({
        id: nextId('p'),
        align: item.align,
        pageBreakBefore: item.pageBreakBefore,
        phrases: this.translator.translateParagraphForward(item.text, { mode, englishSubMode }),
      }));
      const now = new Date().toISOString();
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
          },
          layout: createDefaultLayout(),
          paragraphs,
          customDict: [],
        },
        notice: `已匯入 Word 文件 ${filename}（共 ${paragraphs.length} 段）`,
      };
    }

    if (ext === 'rtf') {
      const imported = extractParagraphsFromRtf(bytes);
      const paragraphs: Paragraph[] = imported.map((item) => ({
        id: nextId('p'),
        align: item.align,
        pageBreakBefore: item.pageBreakBefore,
        phrases: this.translator.translateParagraphForward(item.text, { mode, englishSubMode }),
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
          },
          layout: createDefaultLayout(),
          paragraphs,
          customDict: [],
        },
        notice: `已匯入 RTF 文件 ${filename}（共 ${paragraphs.length} 段）`,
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
        : this.translator.translateParagraphForward(line, { mode, englishSubMode }),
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
        },
        layout: createDefaultLayout(),
        paragraphs,
        customDict: [],
      },
      notice: `已匯入純文字檔 ${filename}（偵測編碼：${decoded.encoding.toUpperCase()}${decoded.isBraille ? '，點字反譯' : ''}）`,
    };
  }

  lookupHomophones(brailleSlice: string): ReverseCandidate[] {
    return lookupReverseCandidates(brailleSlice, this.dict, 20);
  }
}

export const engineService = new BrailleEngineService();
