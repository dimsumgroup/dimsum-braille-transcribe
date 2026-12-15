import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
} from 'react';
import {
  BRAILLE_MODES,
  BXB_MIME_TYPE,
  asciiToUnicodeBraille,
  computeCursorInsertPlan,
  createEmptyDocument,
  documentToBrailleText,
  documentToPrintText,
  encodeBxb,
  exportBrailleDocument,
  exportBrf,
  exportPlainText,
  filterValidBrailleInput,
  formatDocument,
  insertDocumentParagraphs,
  isDocumentSingleEmptyParagraph,
  nextId,
  ommlXmlToMath,
  unicodeBrailleToAscii,
  type BrailleExportEncoding,
  type BrailleExportFormat,
  type BrailleMode,
  type BxbDocument,
  type CursorInsertContext,
  type CustomDictEntry,
  type EnglishBrailleMode,
  type InsertFilePosition,
  type PageLayout,
  type Paragraph,
  type ParagraphAlign,
  type TableUpdateCheckResult,
} from '@dimsum/core';
import {
  AboutModal,
  CustomDictModal,
  ExportBrailleModal,
  FindReplaceModal,
  GoToModal,
  HelpModal,
  InsertFileModal,
  LayoutModal,
  ManualTranslateModal,
  MathSymbolModal,
  PrintPreviewModal,
  StartupUpdateModal,
  UnsavedChangesModal,
  UpdatesModal,
  type UnsavedActionIntent,
} from './components/Dialogs';
import { MenuBar, type MenuGroup } from './components/MenuBar';
import { usePerkinsInput } from './hooks/usePerkinsInput';
import { engineService } from './services/engineService';
import {
  APP_VERSION,
  DESKTOP_DOWNLOAD_URL,
  IS_PRERELEASE,
  OFFICIAL_WEBSITE_URL,
  buildUpdateSignature,
  checkDesktopAppUpdate,
  extractFileName,
  forceCloseDesktopApp,
  getSkippedUpdateSignature,
  isMacPlatform,
  isTauriDesktop,
  openDesktopFileDialog,
  openDesktopInsertFileDialog,
  openDesktopNativeMenu,
  openExternalUrl,
  pickWebInsertFile,
  pickWebOpenFile,
  pickWebSaveFileHandle,
  saveBytesFile,
  setSkippedUpdateSignature,
  stripDocumentExtension,
  syncDesktopUnsavedChanges,
  syncDesktopUpdateBadge,
  takeDesktopStartupFile,
  writeDesktopPath,
  writeWebFileHandle,
  type DesktopAppUpdateInfo,
  type WebFileSystemFileHandle,
} from './services/platform';
import { checkForTableUpdates, type InstalledTableVersions } from './services/tableStore';

const BRAILLE_EXPORT_PREFS_KEY = 'dimsum_braille_export_prefs_v1';

function loadBrailleExportPrefs(): {
  format: BrailleExportFormat;
  encoding: BrailleExportEncoding;
} {
  try {
    const raw = localStorage.getItem(BRAILLE_EXPORT_PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { format?: string; encoding?: string };
      const format: BrailleExportFormat = parsed.format === 'brl' ? 'brl' : 'brf';
      const encoding: BrailleExportEncoding =
        parsed.encoding === 'ascii-lower' || parsed.encoding === 'unicode'
          ? parsed.encoding
          : 'ascii-upper';
      return { format, encoding };
    }
  } catch {
    // ignore storage errors
  }
  return { format: 'brf', encoding: 'ascii-upper' };
}

type ActivePane = 'text' | 'braille';
type ThemeMode = 'light' | 'dark' | 'high-contrast';
type ActiveDialog =
  | null
  | 'manual'
  | 'customDict'
  | 'mathSymbols'
  | 'find'
  | 'replace'
  | 'goto'
  | 'layout'
  | 'insertFile'
  | 'exportBraille'
  | 'print'
  | 'updates'
  | 'startupUpdate'
  | 'help'
  | 'mathGuide'
  | 'shortcuts'
  | 'about'
  | 'unsaved';

function extractClipboardMathTextFromHtml(html: string): string | null {
  if (!html || !/<m:oMath\b/i.test(html)) return null;
  let s = html;
  // Remove Word non-equation VML fallback comments
  s = s.replace(/<!--\[if !msEquation\]>[\s\S]*?<!\[endif\]-->/gi, '');
  // Extract OMML inside Word conditional blocks into readable linear 做法 C math text
  s = s.replace(
    /<!--\[if gte msEquation[^\]]*\]>([\s\S]*?)<!\[endif\]-->/gi,
    (_, inner: string) => {
      const m = /<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>/i.exec(inner);
      if (!m) return '';
      const conv = ommlXmlToMath(m[0]);
      return conv.displayText ? ` ${conv.displayText} ` : '';
    },
  );
  // Also handle unwrapped <m:oMath> blocks
  s = s.replace(/<m:oMathPara\b[\s\S]*?<\/m:oMathPara>|<m:oMath\b[\s\S]*?<\/m:oMath>/gi, (mXml) => {
    const conv = ommlXmlToMath(mXml);
    return conv.displayText ? ` ${conv.displayText} ` : '';
  });
  s = s.replace(/<style\b[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<head\b[\s\S]*?<\/head>/gi, '');
  s = s.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&(?:nbsp|lt|gt|quot|apos|amp|#x[0-9a-fA-F]+|#[0-9]+);/gi, (m) => {
    const lower = m.toLowerCase();
    switch (lower) {
      case '&nbsp;':
        return ' ';
      case '&lt;':
        return '<';
      case '&gt;':
        return '>';
      case '&quot;':
        return '"';
      case '&apos;':
        return "'";
      case '&amp;':
        return '&';
      default: {
        const cp = lower.startsWith('&#x')
          ? parseInt(lower.slice(3, -1), 16)
          : parseInt(lower.slice(2, -1), 10);
        return Number.isFinite(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
      }
    }
  });
  const lines = s
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1] !== ''));
  const result = lines.join('\n').trim();
  return result || null;
}

function getLineAndCol(value: string, offset: number): { paraIdx: number; colOffset: number } {
  const safe = Math.max(0, Math.min(offset, value.length));
  const before = value.slice(0, safe);
  const lines = before.split('\n');
  return {
    paraIdx: lines.length - 1,
    colOffset: lines[lines.length - 1]?.length ?? 0,
  };
}

function findPhraseIndexAtOffset(
  para: Paragraph | undefined,
  colOffset: number,
  inBraille: boolean,
  asciiView: boolean,
): number {
  if (!para || para.phrases.length === 0) return -1;
  let acc = 0;
  for (let i = 0; i < para.phrases.length; i++) {
    const ph = para.phrases[i]!;
    const seg = inBraille
      ? asciiView
        ? unicodeBrailleToAscii(ph.braille, false)
        : ph.braille
      : ph.text;
    const len = seg.length;
    if (colOffset <= acc + len) return i;
    acc += len;
  }
  return para.phrases.length - 1;
}

export function App() {
  const mac = isMacPlatform();
  const desktop = isTauriDesktop();
  const modLabel = mac ? 'Cmd' : 'Ctrl';
  const altLabel = mac ? 'Option' : 'Alt';
  const isBetaBuild =
    IS_PRERELEASE || (typeof window !== 'undefined' && window.location.hostname.startsWith('beta.'));

  // Engine boot state
  const [engineReady, setEngineReady] = useState(false);
  const [bootError, setBootError] = useState<string | null>(null);
  const [versions, setVersions] = useState<InstalledTableVersions | null>(null);
  const [liblouisWasmVersion, setLiblouisWasmVersion] = useState('');
  const [mathCatVersion, setMathCatVersion] = useState('');
  const [dictEntryCount, setDictEntryCount] = useState(0);

  // Document state + Undo/Redo history
  const [doc, setDoc] = useState<BxbDocument>(() => createEmptyDocument('未命名文件'));
  const [undoStack, setUndoStack] = useState<BxbDocument[]>([]);
  const [redoStack, setRedoStack] = useState<BxbDocument[]>([]);
  const [dirty, setDirty] = useState(false);
  const [currentBxbPath, setCurrentBxbPath] = useState<string | null>(null);
  const [currentWebFileHandle, setCurrentWebFileHandle] = useState<WebFileSystemFileHandle | null>(null);

  // Editor & Mode state
  const [activePane, setActivePane] = useState<ActivePane>('text');
  const [brailleMode, setBrailleMode] = useState<BrailleMode>('C');
  const [englishSubMode, setEnglishSubMode] = useState<EnglishBrailleMode>('ueb-g2');
  const [fullWidthToHalfWidth, setFullWidthToHalfWidth] = useState(true);
  const [perkinsEnabled, setPerkinsEnabled] = useState(false);
  const [mathExamMode, setMathExamMode] = useState(false);
  const [brailleAsciiView, setBrailleAsciiView] = useState(false);
  const [splitLayout, setSplitLayout] = useState<'stack' | 'side'>('stack');
  const [theme, setTheme] = useState<ThemeMode>('light');
  const [fontScale, setFontScale] = useState(100);

  // Cursor & active phrase tracking
  const [activeParaIdx, setActiveParaIdx] = useState(0);
  const [activeColOffset, setActiveColOffset] = useState(0);
  const [activePhraseIdx, setActivePhraseIdx] = useState(0);
  const [selectionMark, setSelectionMark] = useState<number | null>(null);

  // Find/Replace & Modal state
  const [findQuery, setFindQuery] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [activeDialog, setActiveDialog] = useState<ActiveDialog>(null);
  const [unsavedIntent, setUnsavedIntent] = useState<UnsavedActionIntent>('close');
  const [savingBeforeLeave, setSavingBeforeLeave] = useState(false);
  const [userCustomDict, setUserCustomDict] = useState<CustomDictEntry[]>([]);
  const [startupTableCheck, setStartupTableCheck] = useState<TableUpdateCheckResult | null>(null);
  const [startupManifestUrl, setStartupManifestUrl] = useState<string | null>(null);
  const [startupAppUpdate, setStartupAppUpdate] = useState<DesktopAppUpdateInfo | null>(null);
  const [pendingUpdateSignature, setPendingUpdateSignature] = useState('');
  const [brailleExportPrefs, setBrailleExportPrefs] = useState(loadBrailleExportPrefs);
  const [pendingInsertFile, setPendingInsertFile] = useState<{
    filename: string;
    paragraphs: Paragraph[];
    customDict: CustomDictEntry[];
    enableMathExamMode: boolean;
    summary: string;
    cursor: CursorInsertContext;
  } | null>(null);

  // ARIA live announcer state
  const [liveMessage, setLiveMessage] = useState('');
  const announceSeqRef = useRef(0);

  // Refs for editors, file input, dialog re-entrancy & non-intrusive update guards
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const brailleAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const insertFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingInsertCursorRef = useRef<CursorInsertContext | null>(null);
  const isFileDialogOpenRef = useRef(false);
  const hasUserInteractedRef = useRef(false);
  const activeDialogRef = useRef<ActiveDialog>(null);
  const dirtyRef = useRef(false);
  const hasTextContentRef = useRef(false);
  const docRef = useRef(doc);
  docRef.current = doc;
  const pendingImportedFileRef = useRef<{
    bytes: Uint8Array;
    name: string;
    path?: string;
    handle?: WebFileSystemFileHandle | null;
  } | null>(null);

  // CJK IME composition state (prevents React controlled updates from aborting Chinese IME composition)
  const isTextComposingRef = useRef(false);
  const [localTextDraft, setLocalTextDraft] = useState<string | null>(null);
  const isBrailleComposingRef = useRef(false);
  const [localBrailleDraft, setLocalBrailleDraft] = useState<string | null>(null);

  const announce = useCallback((msg: string) => {
    // Append invisible alternating space so identical consecutive announcements are still spoken by NVDA/VoiceOver
    announceSeqRef.current++;
    const suffix = announceSeqRef.current % 2 === 0 ? '\u200B' : '';
    setLiveMessage(msg + suffix);
  }, []);

  const hasAnyUpdate = Boolean(
    startupAppUpdate?.available ||
      (startupTableCheck?.cantoneseUpdateAvailable && !versions?.cantonesePinned) ||
      (startupTableCheck?.englishUpdateAvailable && !versions?.englishPinned),
  );

  useEffect(() => {
    activeDialogRef.current = activeDialog;
  }, [activeDialog]);

  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  // Keep native Desktop Help/View menu labels in sync with whether updates are available
  useEffect(() => {
    if (!desktop) return;
    void syncDesktopUpdateBadge(hasAnyUpdate);
  }, [desktop, hasAnyUpdate]);

  // Web PWA: silently apply newly activated Service Worker ONLY when user has not started typing
  useEffect(() => {
    if (desktop || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloaded = false;

    const onControllerChange = () => {
      if (!hadController || reloaded) return;
      if (
        hasUserInteractedRef.current ||
        dirtyRef.current ||
        hasTextContentRef.current ||
        activeDialogRef.current !== null
      ) {
        return;
      }
      reloaded = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => reg?.update())
      .catch(() => {
        // ignore offline SW check errors
      });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    };
  }, [desktop]);

  // Apply theme & font scale to document root
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.setProperty('--editor-font-size', `${Math.round((18 * fontScale) / 100)}px`);
    document.documentElement.style.setProperty('--braille-font-size', `${Math.round((22 * fontScale) / 100)}px`);
  }, [theme, fontScale]);

  // Boot dictionary + liblouis v3.40.0 WASM engine
  useEffect(() => {
    let cancelled = false;
    engineService
      .initialize()
      .then((res) => {
        if (cancelled) return;
        setVersions(res.versions);
        setLiblouisWasmVersion(res.liblouisWasmVersion);
        setMathCatVersion(res.mathCatVersion);
        setDictEntryCount(res.dictEntryCount);
        setUserCustomDict(engineService.loadUserCustomDict());
        setEngineReady(true);

        if (res.autoUpdatedTables.length > 0) {
          announce(`點心點譯工具已就緒，並已自動更新字表：${res.autoUpdatedTables.join('、')}`);
        } else {
          const mathNote = res.mathCatVersion ? `、MathCAT UEB 數學點字 v${res.mathCatVersion}` : '';
          announce(
            `點心點譯工具已就緒，粵語字庫 ${res.dictEntryCount.toLocaleString()} 詞，官方 liblouis v${res.liblouisWasmVersion}${mathNote} 已載入。`,
          );
        }

        // Desktop: gently check both tables AND desktop app version on launch without auto-installing!
        if (desktop) {
          Promise.allSettled([checkForTableUpdates(res.versions), checkDesktopAppUpdate()]).then(
            ([tableSettled, appSettled]) => {
              if (cancelled) return;
              const avail: string[] = [];
              let nextAppVersion: string | null = null;
              let nextZhVersion: string | null = null;
              let nextEnVersion: string | null = null;

              if (appSettled.status === 'fulfilled' && appSettled.value) {
                setStartupAppUpdate(appSettled.value);
                if (appSettled.value.available && appSettled.value.latestVersion) {
                  nextAppVersion = appSettled.value.latestVersion;
                  avail.push(`點心點譯工具主程式 v${appSettled.value.latestVersion}`);
                }
              }

              if (tableSettled.status === 'fulfilled') {
                const { check, manifestUrl } = tableSettled.value;
                setStartupTableCheck(check);
                setStartupManifestUrl(manifestUrl);
                if (check.cantoneseUpdateAvailable && !res.versions.cantonesePinned) {
                  nextZhVersion = check.latestCantoneseVersion;
                  avail.push(`點心粵語字庫 v${check.latestCantoneseVersion}`);
                }
                if (check.englishUpdateAvailable && !res.versions.englishPinned) {
                  nextEnVersion = check.latestEnglishVersion;
                  avail.push(`官方 liblouis 英文點字表 v${check.latestEnglishVersion}`);
                }
              }

              const sig = buildUpdateSignature({
                appVersion: nextAppVersion,
                cantoneseVersion: nextZhVersion,
                englishVersion: nextEnVersion,
              });
              setPendingUpdateSignature(sig);

              if (avail.length > 0 && sig) {
                const skipped = getSkippedUpdateSignature();
                if (skipped === sig) {
                  return;
                }
                // Only pop up the accessible update dialog if the user has NOT started typing / opened a file
                if (!hasUserInteractedRef.current && activeDialogRef.current === null) {
                  setActiveDialog('startupUpdate');
                  announce(`發現新版本更新：${avail.join('、')}`);
                } else {
                  const shortcutHint = mac ? 'Cmd+Shift+U' : 'Alt+H 或 Ctrl+Shift+U';
                  announce(
                    `發現新版本更新：${avail.join('、')}，您可於方便時按 ${shortcutHint} 開啟更新中心`,
                  );
                }
              }
            },
          );
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setBootError(err instanceof Error ? err.message : String(err));
      });

    return () => {
      cancelled = true;
    };
  }, [announce, desktop, mac]);

  // Derived print text, braille display text, and formatted pages
  const printText = useMemo(() => documentToPrintText(doc), [doc]);
  const brailleUnicodeText = useMemo(() => documentToBrailleText(doc), [doc]);
  const brailleDisplayText = useMemo(
    () => (brailleAsciiView ? unicodeBrailleToAscii(brailleUnicodeText, false) : brailleUnicodeText),
    [brailleUnicodeText, brailleAsciiView],
  );

  useEffect(() => {
    hasTextContentRef.current = printText.trim().length > 0;
  }, [printText]);

  const formatted = useMemo(() => formatDocument(doc), [doc]);
  const totalPages = formatted.pages.length;
  const currentParaLoc = formatted.paragraphLocations[Math.min(activeParaIdx, formatted.paragraphLocations.length - 1)] ?? {
    page: 1,
    line: 1,
    column: 1,
  };

  const commitDocument = useCallback(
    (updater: (prev: BxbDocument) => BxbDocument, markDirty = true) => {
      hasUserInteractedRef.current = true;
      const prev = docRef.current;
      const next = updater(prev);
      if (next === prev) return;
      docRef.current = next;
      setDoc(next);
      setUndoStack((s) => [...s.slice(-49), prev]);
      setRedoStack([]);
      if (markDirty) setDirty(true);
    },
    [],
  );

  const clearEditorDrafts = useCallback(() => {
    isTextComposingRef.current = false;
    setLocalTextDraft(null);
    isBrailleComposingRef.current = false;
    setLocalBrailleDraft(null);
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1]!;
    const current = docRef.current;
    clearEditorDrafts();
    docRef.current = previous;
    engineService.setDocumentCustomDict(previous.customDict);
    setUndoStack((stack) => stack.slice(0, -1));
    setRedoStack((r) => [...r, current]);
    setDoc(previous);
    setMathExamMode(Boolean(previous.metadata.mathExamMode));
    setDirty(true);
    announce('已復原上一步');
  }, [undoStack, announce, clearEditorDrafts]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1]!;
    const current = docRef.current;
    clearEditorDrafts();
    docRef.current = next;
    engineService.setDocumentCustomDict(next.customDict);
    setRedoStack((stack) => stack.slice(0, -1));
    setUndoStack((u) => [...u, current]);
    setDoc(next);
    setMathExamMode(Boolean(next.metadata.mathExamMode));
    setDirty(true);
    announce('已重做');
  }, [redoStack, announce, clearEditorDrafts]);

  // --- Forward sync: Print Text Editor -> Braille Editor ---
  const handlePrintTextChange = useCallback(
    (newText: string) => {
      if (!engineReady) return;
      const newLines = newText.split('\n');
      commitDocument((prev) => {
        let changed = newLines.length !== prev.paragraphs.length;
        const nextParas: Paragraph[] = newLines.map((lineText, idx) => {
          const existing = prev.paragraphs[idx];
          const existingText = existing ? existing.phrases.map((ph) => ph.text).join('') : null;
          if (existing && existingText === lineText) {
            return existing;
          }
          changed = true;
          const phrases = engineService.translator.translateParagraphForward(lineText, {
            mode: brailleMode,
            englishSubMode,
            fullWidthToHalfWidth,
            mathExamMode,
          });
          return {
            id: existing?.id ?? nextId('p'),
            align: existing?.align ?? 'left',
            firstLineIndent: existing?.firstLineIndent,
            hangingIndent: existing?.hangingIndent,
            pageBreakBefore: existing?.pageBreakBefore,
            phrases,
          };
        });
        if (!changed) return prev;
        return { ...prev, paragraphs: nextParas };
      });
    },
    [engineReady, brailleMode, englishSubMode, fullWidthToHalfWidth, mathExamMode, commitDocument],
  );

  // --- Reverse sync: Braille Editor -> Print Text Editor ---
  const handleBrailleTextChange = useCallback(
    (newRawBraille: string) => {
      if (!engineReady) return;
      const unicodeFull = brailleAsciiView
        ? newRawBraille
            .split('\n')
            .map((l) => asciiToUnicodeBraille(l))
            .join('\n')
        : newRawBraille;

      const newLines = unicodeFull.split('\n');
      commitDocument((prev) => {
        let changed = newLines.length !== prev.paragraphs.length;
        const nextParas: Paragraph[] = newLines.map((lineBrl, idx) => {
          const existing = prev.paragraphs[idx];
          const existingBrl = existing
            ? existing.phrases.map((ph) => (ph.braille === '$page' ? '' : ph.braille)).join('')
            : null;
          if (existing && existingBrl === lineBrl) {
            return existing;
          }
          changed = true;
          const phrases = engineService.translator.translateParagraphReverse(lineBrl, {
            mode: brailleMode,
            englishSubMode,
          });
          return {
            id: existing?.id ?? nextId('p'),
            align: existing?.align ?? 'left',
            firstLineIndent: existing?.firstLineIndent,
            hangingIndent: existing?.hangingIndent,
            pageBreakBefore: existing?.pageBreakBefore,
            phrases,
          };
        });
        if (!changed) return prev;
        return { ...prev, paragraphs: nextParas };
      });
    },
    [engineReady, brailleAsciiView, brailleMode, englishSubMode, commitDocument],
  );

  // --- Perkins 6-key chorded braille char insertion ---
  const handlePerkinsInsert = useCallback(
    (unicodeBrailleChar: string) => {
      const el = brailleAreaRef.current;
      if (!el) return;
      const insertStr = brailleAsciiView
        ? unicodeBrailleToAscii(unicodeBrailleChar, false)
        : unicodeBrailleChar;
      const start = el.selectionStart ?? brailleDisplayText.length;
      const end = el.selectionEnd ?? start;
      const updated = brailleDisplayText.slice(0, start) + insertStr + brailleDisplayText.slice(end);
      handleBrailleTextChange(updated);
      const nextCaret = start + insertStr.length;
      requestAnimationFrame(() => {
        el.setSelectionRange(nextCaret, nextCaret);
      });
    },
    [brailleAsciiView, brailleDisplayText, handleBrailleTextChange],
  );

  const perkins = usePerkinsInput(perkinsEnabled && activePane === 'braille', handlePerkinsInsert);

  // --- Cursor tracking ---
  const updateCursorState = useCallback(
    (pane: ActivePane, value: string, caretOffset: number) => {
      const { paraIdx, colOffset } = getLineAndCol(value, caretOffset);
      setActiveParaIdx(paraIdx);
      setActiveColOffset(colOffset);
      const para = doc.paragraphs[paraIdx];
      const phIdx = findPhraseIndexAtOffset(para, colOffset, pane === 'braille', brailleAsciiView);
      if (phIdx >= 0) setActivePhraseIdx(phIdx);
    },
    [doc.paragraphs, brailleAsciiView],
  );

  // --- Braille Editor Input Guard (blocks Chinese / CJK / non-Braille text in #braille-editor) ---
  const lastBrailleRejectAnnounceRef = useRef(0);
  const announceBrailleInputRejected = useCallback(() => {
    const now = Date.now();
    if (now - lastBrailleRejectAnnounceRef.current < 1500) return;
    lastBrailleRejectAnnounceRef.current = now;
    announce('點字編輯區僅接受點字字元，已略過非點字文字；請按 F6 切換至文字編輯區輸入中文');
  }, [announce]);

  const applySanitizedBrailleInput = useCallback(
    (rawValue: string, caretPos: number) => {
      if (!engineReady) return;
      const prevLines = brailleDisplayText.split('\n');
      const rawLines = rawValue.split('\n');
      let cleaned: string;
      let removedCount = 0;

      if (rawLines.length === prevLines.length) {
        const sanitizedLines = rawLines.map((line, idx) => {
          if (line === prevLines[idx]) return line;
          const res = filterValidBrailleInput(line);
          removedCount += res.removedCount;
          return res.cleaned;
        });
        cleaned = sanitizedLines.join('\n');
      } else {
        const res = filterValidBrailleInput(rawValue);
        cleaned = res.cleaned;
        removedCount = res.removedCount;
      }

      if (removedCount > 0) {
        announceBrailleInputRejected();
        const beforeCaret = rawValue.slice(0, caretPos);
        const beforeLines = beforeCaret.split('\n');
        let nextCaret = 0;
        if (rawLines.length === prevLines.length) {
          for (let i = 0; i < beforeLines.length; i++) {
            const seg = beforeLines[i]!;
            if (i > 0) nextCaret += 1; // newline
            nextCaret += rawLines[i] === prevLines[i] ? seg.length : filterValidBrailleInput(seg).cleaned.length;
          }
        } else {
          nextCaret = filterValidBrailleInput(beforeCaret).cleaned.length;
        }

        if (cleaned !== brailleDisplayText) {
          handleBrailleTextChange(cleaned);
        } else if (brailleAreaRef.current && brailleAreaRef.current.value !== cleaned) {
          brailleAreaRef.current.value = cleaned;
        }
        updateCursorState('braille', cleaned, nextCaret);
        requestAnimationFrame(() => {
          const el = brailleAreaRef.current;
          if (el && document.activeElement === el) {
            el.setSelectionRange(nextCaret, nextCaret);
          }
        });
        return;
      }

      handleBrailleTextChange(cleaned);
      updateCursorState('braille', cleaned, caretPos);
    },
    [engineReady, brailleDisplayText, handleBrailleTextChange, updateCursorState, announceBrailleInputRejected],
  );

  // --- Translation Actions (F11 / Shift+F11 / Ctrl+F11 / F12) ---
  const handleAutoRetranslate = useCallback(() => {
    if (!engineReady) return;
    commitDocument((prev) => ({
      ...prev,
      paragraphs: prev.paragraphs.map((p) =>
        engineService.translator.retranslateParagraphRespectingLocks(p, {
          mode: brailleMode,
          englishSubMode,
          fullWidthToHalfWidth,
          mathExamMode,
        }),
      ),
    }));
    announce('已完成全文自動重新翻譯（已鎖定詞元保持不變）');
  }, [
    engineReady,
    brailleMode,
    englishSubMode,
    fullWidthToHalfWidth,
    mathExamMode,
    commitDocument,
    announce,
  ]);

  const toggleMathExamMode = useCallback(() => {
    const next = !mathExamMode;
    setMathExamMode(next);
    if (engineReady) {
      commitDocument((prev) => ({
        ...prev,
        metadata: {
          ...prev.metadata,
          mathExamMode: next || undefined,
        },
        paragraphs: prev.paragraphs.map((p) =>
          engineService.translator.retranslateParagraphRespectingLocks(p, {
            mode: brailleMode,
            englishSubMode,
            fullWidthToHalfWidth,
            mathExamMode: next,
          }),
        ),
      }));
    }
    announce(
      next
        ? '已開啟數學試卷模式（算式優先，以 UEB 數學規則轉譯減號、分數、次方與下標）'
        : '已關閉數學試卷模式（恢復一般文字與年月日／比數保護）',
    );
  }, [
    mathExamMode,
    engineReady,
    brailleMode,
    englishSubMode,
    fullWidthToHalfWidth,
    commitDocument,
    announce,
  ]);

  const handleInsertMathSnippet = useCallback(
    (snippet: string, label: string, selectPlaceholder?: string) => {
      const baseText = localTextDraft ?? printText;
      const el = textAreaRef.current;
      const start = el ? (el.selectionStart ?? baseText.length) : baseText.length;
      const end = el ? (el.selectionEnd ?? start) : start;
      const nextText = baseText.slice(0, start) + snippet + baseText.slice(end);
      setLocalTextDraft(null);
      handlePrintTextChange(nextText);
      setActiveDialog(null);
      setActivePane('text');

      let selStart = start + snippet.length;
      let selEnd = selStart;
      if (selectPlaceholder) {
        const phIdx = snippet.indexOf(selectPlaceholder);
        if (phIdx >= 0) {
          selStart = start + phIdx;
          selEnd = selStart + selectPlaceholder.length;
        }
      }
      updateCursorState('text', nextText, selStart);
      requestAnimationFrame(() => {
        const target = textAreaRef.current;
        if (target) {
          target.focus();
          target.setSelectionRange(selStart, selEnd);
        }
      });
      announce(`已插入${label}`);
    },
    [localTextDraft, printText, handlePrintTextChange, updateCursorState, announce],
  );

  const handleToggleLockPhrase = useCallback(() => {
    const para = doc.paragraphs[activeParaIdx];
    const ph = para?.phrases[activePhraseIdx];
    if (!para || !ph) {
      announce('目前游標位置沒有可鎖定的詞元');
      return;
    }
    const nextLocked = !ph.locked;
    commitDocument((prev) => ({
      ...prev,
      paragraphs: prev.paragraphs.map((p, pIdx) =>
        pIdx !== activeParaIdx
          ? p
          : {
              ...p,
              phrases: p.phrases.map((item, i) =>
                i === activePhraseIdx ? { ...item, locked: nextLocked || undefined } : item,
              ),
            },
      ),
    }));
    announce(nextLocked ? `已鎖定詞元「${ph.text}」翻譯` : `已解鎖詞元「${ph.text}」翻譯`);
  }, [doc.paragraphs, activeParaIdx, activePhraseIdx, commitDocument, announce]);

  // --- Formatting Actions (Ctrl+L/E/R, F7/F8, Ctrl+Enter) ---
  const setParagraphAlign = useCallback(
    (align: ParagraphAlign) => {
      commitDocument((prev) => ({
        ...prev,
        paragraphs: prev.paragraphs.map((p, i) => (i === activeParaIdx ? { ...p, align } : p)),
      }));
      const label = align === 'left' ? '靠左對齊' : align === 'center' ? '置中對齊' : '靠右對齊';
      announce(`第 ${activeParaIdx + 1} 段已設為${label}`);
    },
    [activeParaIdx, commitDocument, announce],
  );

  const adjustParagraphIndent = useCallback(
    (field: 'firstLineIndent' | 'hangingIndent', delta: number) => {
      commitDocument((prev) => ({
        ...prev,
        paragraphs: prev.paragraphs.map((p, i) => {
          if (i !== activeParaIdx) return p;
          const fallback =
            field === 'firstLineIndent' ? prev.layout.defaultIndent : prev.layout.defaultHangingIndent;
          const current = p[field] ?? fallback;
          const nextVal = Math.max(0, Math.min(20, current + delta));
          return { ...p, [field]: nextVal };
        }),
      }));
      const name = field === 'firstLineIndent' ? '首行縮排' : '段點縮排';
      announce(`${delta > 0 ? '增加' : '減少'}${name}`);
    },
    [activeParaIdx, commitDocument, announce],
  );

  const toggleParagraphPageBreak = useCallback(() => {
    const cur = Boolean(doc.paragraphs[activeParaIdx]?.pageBreakBefore);
    commitDocument((prev) => ({
      ...prev,
      paragraphs: prev.paragraphs.map((p, i) =>
        i === activeParaIdx ? { ...p, pageBreakBefore: !cur || undefined } : p,
      ),
    }));
    announce(!cur ? `已於第 ${activeParaIdx + 1} 段前插入分頁` : `已取消第 ${activeParaIdx + 1} 段前分頁`);
  }, [doc.paragraphs, activeParaIdx, commitDocument, announce]);

  // --- Sync document title, Desktop dirty close guard, and Web beforeunload ---
  useEffect(() => {
    const cleanTitle = (doc.metadata.title || '未命名文件').replace(/\.(bxb|brt)$/i, '');
    document.title = `${cleanTitle}.bxb${dirty ? ' *' : ''} — 點心點譯工具${isBetaBuild ? '（測試版）' : ''}`;
  }, [doc.metadata.title, dirty, isBetaBuild]);

  useEffect(() => {
    if (desktop) {
      void syncDesktopUnsavedChanges(dirty);
      return;
    }
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [desktop, dirty]);

  // --- File Operations (.bxb save ONLY; open .bxb/.brt/.brf/.txt/.docx/.rtf) ---
  const doNewFile = useCallback(() => {
    const fresh = createEmptyDocument('未命名文件');
    engineService.setDocumentCustomDict([]);
    pendingImportedFileRef.current = null;
    clearEditorDrafts();
    docRef.current = fresh;
    setDoc(fresh);
    setMathExamMode(false);
    setUndoStack([]);
    setRedoStack([]);
    setDirty(false);
    setCurrentBxbPath(null);
    setCurrentWebFileHandle(null);
    setActiveParaIdx(0);
    setActivePhraseIdx(0);
    announce('已建立新的點心點譯專案檔 (.bxb)');
  }, [announce, clearEditorDrafts]);

  const handleNewFile = useCallback(() => {
    if (dirty) {
      setUnsavedIntent('new');
      setActiveDialog('unsaved');
      announce('目前文件有尚未儲存的修改，請選擇是否儲存後再建立新檔案');
      return;
    }
    doNewFile();
  }, [dirty, doNewFile, announce]);

  const loadImportedBytes = useCallback(
    (
      bytes: Uint8Array,
      filename: string,
      filePath?: string,
      webHandle?: WebFileSystemFileHandle | null,
    ) => {
      hasUserInteractedRef.current = true;
      try {
        const { doc: importedDoc, notice } = engineService.importFileBytes(
          bytes,
          filename,
          brailleMode,
          englishSubMode,
          mathExamMode,
        );
        clearEditorDrafts();
        docRef.current = importedDoc;
        setDoc(importedDoc);
        // Critical rule: .brt or other imported files MUST be saved as .bxb (never overwrite .brt)
        const isBxb = filename.toLowerCase().endsWith('.bxb');
        if (isBxb) {
          setBrailleMode(importedDoc.metadata.defaultMode);
          setEnglishSubMode(importedDoc.metadata.englishSubMode);
        }
        setMathExamMode(Boolean(importedDoc.metadata.mathExamMode));
        setUndoStack([]);
        setRedoStack([]);
        setCurrentBxbPath(isBxb && filePath ? filePath : null);
        setCurrentWebFileHandle(isBxb && webHandle ? webHandle : null);
        setDirty(!isBxb);
        setActiveParaIdx(0);
        setActivePhraseIdx(0);
        announce(notice);
      } catch (err) {
        const msg = `開啟檔案失敗：${err instanceof Error ? err.message : String(err)}`;
        window.alert(msg);
        announce(msg);
      }
    },
    [brailleMode, englishSubMode, mathExamMode, announce, clearEditorDrafts],
  );

  const requestOpenImportedFile = useCallback(
    (file: {
      bytes: Uint8Array;
      name: string;
      path?: string;
      handle?: WebFileSystemFileHandle | null;
    }) => {
      if (dirtyRef.current) {
        pendingImportedFileRef.current = file;
        setUnsavedIntent('open');
        setActiveDialog('unsaved');
        announce('目前文件有尚未儲存的修改，請選擇是否儲存後再開啟新檔案');
        return;
      }
      loadImportedBytes(file.bytes, file.name, file.path, file.handle);
    },
    [loadImportedBytes, announce],
  );

  // If Desktop app was launched or reopened by double-clicking a .bxb / .brt / .brf file, load it once ready
  const startupFileLoadedRef = useRef(false);
  const consumePendingDesktopFile = useCallback(() => {
    if (!desktop || !engineReady) return;
    takeDesktopStartupFile()
      .then((file) => {
        if (file) {
          requestOpenImportedFile({ bytes: file.bytes, name: file.name, path: file.path });
        }
      })
      .catch(() => {
        // ignore if no pending file
      });
  }, [desktop, engineReady, requestOpenImportedFile]);

  useEffect(() => {
    if (!desktop || !engineReady) return;
    if (!startupFileLoadedRef.current) {
      startupFileLoadedRef.current = true;
      consumePendingDesktopFile();
    }
    window.__dimsumOpenPendingFile = consumePendingDesktopFile;
    return () => {
      delete window.__dimsumOpenPendingFile;
    };
  }, [desktop, engineReady, consumePendingDesktopFile]);

  const doOpenFile = useCallback(async () => {
    if (desktop) {
      if (isFileDialogOpenRef.current) return;
      isFileDialogOpenRef.current = true;
      try {
        const picked = await openDesktopFileDialog();
        if (picked) {
          loadImportedBytes(picked.bytes, picked.name, picked.path);
        }
      } catch (err) {
        announce(`開啟檔案失敗：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        isFileDialogOpenRef.current = false;
        requestAnimationFrame(() => {
          if (!document.querySelector('[role="dialog"]')) {
            const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
            el?.focus();
          }
        });
      }
      return;
    }

    // On Chrome / Edge Web PWA: use File System Access API so opened `.bxb` keeps a writable handle for Ctrl+S
    if (isFileDialogOpenRef.current) return;
    isFileDialogOpenRef.current = true;
    try {
      const picked = await pickWebOpenFile();
      if (picked.status === 'picked') {
        loadImportedBytes(picked.bytes, picked.name, undefined, picked.handle);
        return;
      }
      if (picked.status === 'cancelled') {
        return;
      }
      // Fallback for Firefox / Safari
      fileInputRef.current?.click();
    } catch (err) {
      announce(`開啟檔案失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      isFileDialogOpenRef.current = false;
      requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]')) {
          const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
          el?.focus();
        }
      });
    }
  }, [desktop, loadImportedBytes, activePane, announce]);

  const handleOpenFile = useCallback(async () => {
    if (dirty) {
      setUnsavedIntent('open');
      setActiveDialog('unsaved');
      announce('目前文件有尚未儲存的修改，請選擇是否儲存後再開啟其他檔案');
      return;
    }
    await doOpenFile();
  }, [dirty, doOpenFile, announce]);

  const handleWebFileInput = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      loadImportedBytes(bytes, file.name, undefined, null);
    },
    [loadImportedBytes],
  );

  const captureCursorInsertContext = useCallback((): CursorInsertContext => {
    const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
    if (el) {
      const pos = getLineAndCol(el.value, el.selectionStart ?? 0);
      return { paraIdx: pos.paraIdx, atLineStart: pos.colOffset === 0 };
    }
    return { paraIdx: activeParaIdx, atLineStart: activeColOffset === 0 };
  }, [activePane, activeParaIdx, activeColOffset]);

  const stageInsertFileBytes = useCallback(
    (bytes: Uint8Array, filename: string, cursor: CursorInsertContext) => {
      try {
        const parsed = engineService.parseFileForInsert(
          bytes,
          filename,
          brailleMode,
          englishSubMode,
          mathExamMode,
        );
        setPendingInsertFile({
          ...parsed,
          cursor,
        });
        setActiveDialog('insertFile');
        announce(`已讀取 ${parsed.filename}，請選擇插入位置後按確認插入`);
      } catch (err) {
        const msg = `插入檔案失敗：${err instanceof Error ? err.message : String(err)}`;
        window.alert(msg);
        announce(msg);
      }
    },
    [brailleMode, englishSubMode, mathExamMode, announce],
  );

  const handleInsertFile = useCallback(async () => {
    if (!engineReady) {
      announce('點字引擎載入中，請稍候再插入檔案');
      return;
    }
    if (isFileDialogOpenRef.current) return;
    const cursor = captureCursorInsertContext();
    pendingInsertCursorRef.current = cursor;
    isFileDialogOpenRef.current = true;
    try {
      if (desktop) {
        const picked = await openDesktopInsertFileDialog();
        if (picked) {
          pendingInsertCursorRef.current = null;
          stageInsertFileBytes(picked.bytes, picked.name, cursor);
        }
        return;
      }

      const webPicked = await pickWebInsertFile();
      if (webPicked.status === 'picked') {
        pendingInsertCursorRef.current = null;
        stageInsertFileBytes(webPicked.bytes, webPicked.name, cursor);
        return;
      }
      if (webPicked.status === 'cancelled') {
        pendingInsertCursorRef.current = null;
        return;
      }

      insertFileInputRef.current?.click();
    } catch (err) {
      pendingInsertCursorRef.current = null;
      announce(`插入檔案失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      isFileDialogOpenRef.current = false;
      requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]')) {
          const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
          el?.focus();
        }
      });
    }
  }, [engineReady, desktop, captureCursorInsertContext, stageInsertFileBytes, activePane, announce]);

  const handleWebInsertFileInput = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) {
        pendingInsertCursorRef.current = null;
        return;
      }
      const cursor = pendingInsertCursorRef.current ?? captureCursorInsertContext();
      pendingInsertCursorRef.current = null;
      const bytes = new Uint8Array(await file.arrayBuffer());
      stageInsertFileBytes(bytes, file.name, cursor);
    },
    [captureCursorInsertContext, stageInsertFileBytes],
  );

  const handleConfirmInsertFile = useCallback(
    (opts: { position: InsertFilePosition; pageBreakBefore: boolean }) => {
      if (!pendingInsertFile) return;
      const item = pendingInsertFile;
      clearEditorDrafts();

      let resultMeta: { insertedStartIdx: number; insertedCount: number; locationLabel: string } | null = null;
      let mergedCustomDict: CustomDictEntry[] | null = null;
      const willTurnOnMath = item.enableMathExamMode && !mathExamMode;

      commitDocument((prev) => {
        const res = insertDocumentParagraphs(prev, item.paragraphs, {
          position: opts.position,
          cursor: item.cursor,
          pageBreakBefore: opts.pageBreakBefore,
          customDict: item.customDict,
          enableMathExamMode: item.enableMathExamMode,
        });
        resultMeta = {
          insertedStartIdx: res.insertedStartIdx,
          insertedCount: res.insertedCount,
          locationLabel: res.locationLabel,
        };
        mergedCustomDict = res.doc.customDict;
        return res.doc;
      });

      if (mergedCustomDict) {
        engineService.setDocumentCustomDict(mergedCustomDict);
      }
      if (willTurnOnMath) {
        setMathExamMode(true);
      }
      if (resultMeta) {
        const meta = resultMeta as {
          insertedStartIdx: number;
          insertedCount: number;
          locationLabel: string;
        };
        setActiveParaIdx(meta.insertedStartIdx);
        setActivePhraseIdx(0);
        const pageBreakNote = opts.pageBreakBefore && meta.insertedStartIdx > 0 ? '，已於插入首段前換頁' : '';
        const mathNote = willTurnOnMath ? '，並已自動開啟數學試卷模式' : '';
        announce(
          `已於${meta.locationLabel}插入 ${item.filename}（共 ${meta.insertedCount} 段${pageBreakNote}${mathNote}），可按 ${modLabel}+Z 復原`,
        );
      }
      setPendingInsertFile(null);
      setActiveDialog(null);
    },
    [pendingInsertFile, mathExamMode, clearEditorDrafts, commitDocument, announce, modLabel],
  );

  const handleDropFile = useCallback(
    async (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (!engineReady) return;
      // Capture File synchronously before any await, because browsers clear DataTransfer after the event turn
      const syncFile = e.dataTransfer.files?.[0] ?? null;
      let droppedHandle: WebFileSystemFileHandle | null = null;
      const firstItem = e.dataTransfer.items?.[0] as
        | (DataTransferItem & { getAsFileSystemHandle?: () => Promise<unknown> })
        | undefined;
      if (firstItem && typeof firstItem.getAsFileSystemHandle === 'function') {
        try {
          const maybeHandle = (await firstItem.getAsFileSystemHandle()) as WebFileSystemFileHandle | null;
          if (maybeHandle && maybeHandle.kind === 'file') {
            droppedHandle = maybeHandle;
          }
        } catch {
          // ignore if unsupported
        }
      }
      let file = syncFile;
      if (!file && droppedHandle) {
        try {
          file = await droppedHandle.getFile();
        } catch {
          file = null;
        }
      }
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      requestOpenImportedFile({ bytes, name: file.name, handle: droppedHandle });
    },
    [engineReady, requestOpenImportedFile],
  );

  const handleSaveBxb = useCallback(
    async (saveAs = false): Promise<boolean> => {
      const baseTitle = stripDocumentExtension(doc.metadata.title || '未命名文件');
      const suggestedName = `${baseTitle}.bxb`;
      const buildMetadata = (title: string): BxbDocument['metadata'] => ({
        ...doc.metadata,
        title,
        defaultMode: brailleMode,
        englishSubMode,
        mathExamMode: mathExamMode || undefined,
        updatedAt: new Date().toISOString(),
      });

      try {
        // 1. Desktop Quick Save directly to existing `.bxb` path
        if (desktop && !saveAs && currentBxbPath && currentBxbPath.toLowerCase().endsWith('.bxb')) {
          const realFileName = extractFileName(currentBxbPath);
          const realTitle = stripDocumentExtension(realFileName);
          const updatedDoc: BxbDocument = {
            ...doc,
            metadata: buildMetadata(realTitle),
          };
          await writeDesktopPath(currentBxbPath, encodeBxb(updatedDoc));
          docRef.current = updatedDoc;
          setDoc(updatedDoc);
          setDirty(false);
          announce(`已儲存專案檔 ${realFileName}`);
          return true;
        }

        // 2. Web Quick Save directly to existing FileSystemFileHandle (Chrome / Edge: no second Save dialog!)
        if (!desktop && !saveAs && currentWebFileHandle) {
          const realFileName = currentWebFileHandle.name || suggestedName;
          const realTitle = stripDocumentExtension(realFileName);
          const updatedDoc: BxbDocument = {
            ...doc,
            metadata: buildMetadata(realTitle),
          };
          const wrote = await writeWebFileHandle(currentWebFileHandle, encodeBxb(updatedDoc));
          if (wrote) {
            docRef.current = updatedDoc;
            setDoc(updatedDoc);
            setDirty(false);
            announce(`已儲存專案檔 ${realFileName}`);
            return true;
          }
        }

        if (isFileDialogOpenRef.current) return false;
        isFileDialogOpenRef.current = true;
        try {
          // 3. Web Save / Save As with File System Access API (gets real user-typed filename & writable handle)
          if (!desktop) {
            const picked = await pickWebSaveFileHandle(
              suggestedName,
              '點心點譯專案檔 (.bxb)',
              ['bxb'],
            );
            if (picked.status === 'cancelled') return false;
            if (picked.status === 'picked') {
              const savedFileName = picked.handle.name || suggestedName;
              const savedTitle = stripDocumentExtension(savedFileName);
              const updatedDoc: BxbDocument = {
                ...doc,
                metadata: buildMetadata(savedTitle),
              };
              const wrote = await writeWebFileHandle(picked.handle, encodeBxb(updatedDoc));
              if (!wrote) return false;
              setCurrentWebFileHandle(picked.handle);
              docRef.current = updatedDoc;
              setDoc(updatedDoc);
              setDirty(false);
              announce(`已儲存點心專案檔 ${savedFileName}`);
              return true;
            }
          }

          // 4. Desktop Save / Save As (or Firefox / Safari fallback download)
          const docToEncode: BxbDocument = {
            ...doc,
            metadata: buildMetadata(baseTitle),
          };
          const bytes = encodeBxb(docToEncode);
          const res = await saveBytesFile(
            bytes,
            suggestedName,
            BXB_MIME_TYPE,
            '點心點譯專案檔 (.bxb)',
            ['bxb'],
          );
          if (!res.saved) return false;

          const savedFileName = res.path ? extractFileName(res.path) : suggestedName;
          const savedTitle = stripDocumentExtension(savedFileName);
          const updatedDoc: BxbDocument = {
            ...docToEncode,
            metadata: {
              ...docToEncode.metadata,
              title: savedTitle,
            },
          };

          if (desktop && res.path && res.path.toLowerCase().endsWith('.bxb')) {
            setCurrentBxbPath(res.path);
            if (savedTitle !== baseTitle) {
              // Persist the actual user-chosen title inside the saved `.bxb` metadata
              await writeDesktopPath(res.path, encodeBxb(updatedDoc));
            }
          }
          docRef.current = updatedDoc;
          setDoc(updatedDoc);
          setDirty(false);
          announce(`已儲存點心專案檔 ${savedFileName}`);
          return true;
        } finally {
          isFileDialogOpenRef.current = false;
          requestAnimationFrame(() => {
            if (!document.querySelector('[role="dialog"]')) {
              const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
              el?.focus();
            }
          });
        }
      } catch (err) {
        const msg = `儲存 .bxb 失敗：${err instanceof Error ? err.message : String(err)}`;
        announce(msg);
        return false;
      }
    },
    [
      doc,
      brailleMode,
      englishSubMode,
      mathExamMode,
      desktop,
      currentBxbPath,
      currentWebFileHandle,
      activePane,
      announce,
    ],
  );

  const handleRequestClose = useCallback(() => {
    if (!desktop) return;
    if (dirty) {
      setUnsavedIntent('close');
      setActiveDialog('unsaved');
      announce('目前文件有尚未儲存的修改，請選擇是否儲存後再離開程式');
      return;
    }
    void forceCloseDesktopApp();
  }, [desktop, dirty, announce]);

  useEffect(() => {
    if (!desktop) return;
    window.__dimsumRequestClose = handleRequestClose;
    return () => {
      delete window.__dimsumRequestClose;
    };
  }, [desktop, handleRequestClose]);

  const handleExportBrf = useCallback(async () => {
    if (isFileDialogOpenRef.current) return;
    isFileDialogOpenRef.current = true;
    try {
      const bytes = exportBrf(doc, { uppercase: true, lineEnding: '\r\n', useFormFeed: true });
      const baseTitle = stripDocumentExtension(doc.metadata.title || '未命名文件');
      const res = await saveBytesFile(
        bytes,
        `${baseTitle}.brf`,
        'text/plain;charset=ascii',
        '格式化點字 (.brf)',
        ['brf'],
      );
      if (res.saved) {
        const savedName = res.path ? extractFileName(res.path) : `${baseTitle}.brf`;
        announce(`已匯出格式化點字 ${savedName}`);
      }
    } catch (err) {
      announce(`匯出格式化點字失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      isFileDialogOpenRef.current = false;
      requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]')) {
          const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
          el?.focus();
        }
      });
    }
  }, [doc, activePane, announce]);

  const handleExportBraille = useCallback(
    async (opts: { format: BrailleExportFormat; encoding: BrailleExportEncoding }) => {
      setBrailleExportPrefs(opts);
      try {
        localStorage.setItem(BRAILLE_EXPORT_PREFS_KEY, JSON.stringify(opts));
      } catch {
        // Ignore storage errors
      }
      setActiveDialog(null);
      if (isFileDialogOpenRef.current) return;
      isFileDialogOpenRef.current = true;
      try {
        const bytes = exportBrailleDocument(doc, opts);
        const baseTitle = stripDocumentExtension(doc.metadata.title || '未命名文件');
        const ext = opts.format;
        const mime =
          opts.encoding === 'unicode' ? 'text/plain;charset=utf-8' : 'text/plain;charset=ascii';
        const filterName = opts.format === 'brf' ? '已排版點字 (.brf)' : '未排版點字 (.brl)';
        const res = await saveBytesFile(bytes, `${baseTitle}.${ext}`, mime, filterName, [ext]);
        if (res.saved) {
          const savedName = res.path ? extractFileName(res.path) : `${baseTitle}.${ext}`;
          const formatLabel = opts.format === 'brf' ? '已排版點字' : '未排版點字';
          const encLabel =
            opts.encoding === 'ascii-upper'
              ? 'ASCII 大寫'
              : opts.encoding === 'ascii-lower'
                ? 'ASCII 小寫'
                : 'Unicode 點字';
          announce(`已匯出${formatLabel} ${savedName}（${encLabel}）`);
        }
      } catch (err) {
        announce(`匯出點字檔失敗：${err instanceof Error ? err.message : String(err)}`);
      } finally {
        isFileDialogOpenRef.current = false;
        requestAnimationFrame(() => {
          if (!document.querySelector('[role="dialog"]')) {
            const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
            el?.focus();
          }
        });
      }
    },
    [doc, activePane, announce],
  );

  const handleExportPlainTxt = useCallback(async () => {
    if (isFileDialogOpenRef.current) return;
    isFileDialogOpenRef.current = true;
    try {
      const bytes = exportPlainText(doc);
      const baseTitle = stripDocumentExtension(doc.metadata.title || '未命名文件');
      const res = await saveBytesFile(
        bytes,
        `${baseTitle}.txt`,
        'text/plain;charset=utf-8',
        '印刷字純文字檔 (.txt)',
        ['txt'],
      );
      if (res.saved) {
        const savedName = res.path ? extractFileName(res.path) : `${baseTitle}.txt`;
        announce(`已匯出印刷字檔 ${savedName}`);
      }
    } catch (err) {
      announce(`匯出印刷字檔失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      isFileDialogOpenRef.current = false;
      requestAnimationFrame(() => {
        if (!document.querySelector('[role="dialog"]')) {
          const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
          el?.focus();
        }
      });
    }
  }, [doc, activePane, announce]);

  // --- Find / Replace / Go To ---
  const handleFindNext = useCallback(
    (query: string, target: 'text' | 'braille') => {
      if (!query) return;
      setFindQuery(query);
      const el = target === 'text' ? textAreaRef.current : brailleAreaRef.current;
      const content = target === 'text' ? printText : brailleDisplayText;
      if (!el) return;

      const startFrom = (el.selectionEnd ?? 0);
      let pos = content.indexOf(query, startFrom);
      if (pos === -1) pos = content.indexOf(query, 0);
      if (pos === -1) {
        announce(`找不到「${query}」`);
        return;
      }
      setActivePane(target);
      el.focus();
      el.setSelectionRange(pos, pos + query.length);
      updateCursorState(target, content, pos);
      announce(`已找到「${query}」`);
    },
    [printText, brailleDisplayText, updateCursorState, announce],
  );

  const handleReplaceOne = useCallback(
    (query: string, replacement: string, target: 'text' | 'braille') => {
      if (!query) return;
      setFindQuery(query);
      setReplaceText(replacement);
      const content = target === 'text' ? printText : brailleDisplayText;
      const el = target === 'text' ? textAreaRef.current : brailleAreaRef.current;
      const pos = content.indexOf(query, el?.selectionStart ?? 0);
      if (pos === -1) {
        announce(`找不到「${query}」`);
        return;
      }
      const next = content.slice(0, pos) + replacement + content.slice(pos + query.length);
      if (target === 'text') handlePrintTextChange(next);
      else handleBrailleTextChange(next);
      announce(`已將「${query}」取代為「${replacement}」`);
    },
    [printText, brailleDisplayText, handlePrintTextChange, handleBrailleTextChange, announce],
  );

  const handleReplaceAll = useCallback(
    (query: string, replacement: string, target: 'text' | 'braille') => {
      if (!query) return;
      setFindQuery(query);
      setReplaceText(replacement);
      const content = target === 'text' ? printText : brailleDisplayText;
      const count = content.split(query).length - 1;
      if (count === 0) {
        announce(`找不到「${query}」`);
        return;
      }
      const next = content.split(query).join(replacement);
      if (target === 'text') handlePrintTextChange(next);
      else handleBrailleTextChange(next);
      announce(`已全部取代 ${count} 處「${query}」`);
    },
    [printText, brailleDisplayText, handlePrintTextChange, handleBrailleTextChange, announce],
  );

  const handleGoTo = useCallback(
    (page: number, line: number, col: number) => {
      const targetPage = formatted.pages[Math.max(0, Math.min(page - 1, formatted.pages.length - 1))];
      if (!targetPage) return;
      const targetLine = targetPage.lines[Math.max(0, Math.min(line - 1, targetPage.lines.length - 1))];
      const paraIdx =
        targetLine && targetLine.paragraphIndex >= 0
          ? targetLine.paragraphIndex
          : targetPage.lines.find((l) => l.paragraphIndex >= 0)?.paragraphIndex ?? 0;

      const el = activePane === 'text' ? textAreaRef.current : brailleAreaRef.current;
      const content = activePane === 'text' ? printText : brailleDisplayText;
      const lines = content.split('\n');
      let offset = 0;
      for (let i = 0; i < Math.min(paraIdx, lines.length); i++) {
        offset += lines[i]!.length + 1;
      }
      const targetCol = Math.min(Math.max(0, col - 1), lines[paraIdx]?.length ?? 0);
      const caret = offset + targetCol;

      setActiveParaIdx(paraIdx);
      el?.focus();
      el?.setSelectionRange(caret, caret);
      announce(`已移至第 ${targetPage.pageNumber} 頁，第 ${line} 行，第 ${col} 欄`);
    },
    [formatted.pages, activePane, printText, brailleDisplayText, announce],
  );

  // --- Mode switching helper ---
  const switchBrailleMode = useCallback(
    (nextMode: BrailleMode) => {
      setBrailleMode(nextMode);
      if (nextMode !== 'C') {
        setEnglishSubMode(nextMode);
      }
      announce(`已切換至${BRAILLE_MODES[nextMode].labelZh}`);
    },
    [announce],
  );

  const focusActiveEditor = useCallback(() => {
    const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
    if (el) {
      el.focus();
    }
  }, [activePane]);

  const toggleFocusPane = useCallback(() => {
    if (!engineReady) {
      announce(bootError ? `點字引擎載入失敗：${bootError}` : '點字引擎載入中，請稍候');
      return;
    }
    const next: ActivePane = activePane === 'text' ? 'braille' : 'text';
    setActivePane(next);
    const el = next === 'text' ? textAreaRef.current : brailleAreaRef.current;
    el?.focus();
    announce(next === 'braille' ? '已切換至點字編輯區' : '已切換至文字編輯區');
  }, [activePane, engineReady, bootError, announce]);

  const openManualDialog = useCallback(
    (phraseIdxOverride?: number) => {
      const p = docRef.current.paragraphs[activeParaIdx];
      const idx = phraseIdxOverride ?? activePhraseIdx;
      const ph = p?.phrases[idx] ?? p?.phrases[0];
      if (!ph) {
        announce('目前游標位置沒有可手動翻譯的詞元');
        return;
      }
      if (phraseIdxOverride !== undefined) {
        setActivePhraseIdx(phraseIdxOverride);
      }
      setActiveDialog('manual');
    },
    [activeParaIdx, activePhraseIdx, announce],
  );

  const openUpdatesDialog = useCallback(() => {
    if (!versions) {
      announce('字表資訊載入中，請稍候再開啟更新中心');
      return;
    }
    setActiveDialog('updates');
  }, [versions, announce]);

  // Auto-focus #text-editor once engine is ready (double-rAF lets startup layout/banner settle before TSF init)
  useEffect(() => {
    if (!engineReady) return;
    let raf2 = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (activeDialog === null) {
          textAreaRef.current?.focus();
        }
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [engineReady]);

  // Windows Desktop: forward bare Alt tap, F10, and Alt+F/E/T/O/V/H from WebView2 to the real Win32 OS menu bar
  useEffect(() => {
    if (!desktop || mac || activeDialog !== null) return;
    let altTapCandidate = false;
    const WIN_MENU_MNEMONICS = new Set(['f', 'e', 't', 'o', 'v', 'h']);

    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) {
        altTapCandidate = false;
        return;
      }
      if (e.key === 'Alt' && !e.ctrlKey && !e.metaKey && !e.shiftKey && !e.repeat) {
        altTapCandidate = true;
        return;
      }
      altTapCandidate = false;

      if (e.key === 'F10' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        e.preventDefault();
        void openDesktopNativeMenu();
        return;
      }

      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const keyLower = e.key.toLowerCase();
        const codeLetter = e.code.startsWith('Key') ? e.code.slice(3).toLowerCase() : '';
        const matched = WIN_MENU_MNEMONICS.has(keyLower)
          ? keyLower
          : WIN_MENU_MNEMONICS.has(codeLetter)
            ? codeLetter
            : null;
        if (matched) {
          e.preventDefault();
          void openDesktopNativeMenu(matched.toUpperCase());
        }
      }
    };

    const onKeyUp = (e: globalThis.KeyboardEvent) => {
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) {
        altTapCandidate = false;
        return;
      }
      if (e.key === 'Alt' && altTapCandidate && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        altTapCandidate = false;
        e.preventDefault();
        void openDesktopNativeMenu();
      }
    };

    const onBlur = () => {
      altTapCandidate = false;
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [desktop, mac, activeDialog]);

  // --- Global Keyboard Shortcut Layer ---
  useEffect(() => {
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (activeDialog !== null) return;
      if (e.isComposing || e.key === 'Process' || e.keyCode === 229) return;

      const primary = mac ? e.metaKey : e.ctrlKey;
      const keyLower = e.key.toLowerCase();

      // F1: Help & shortcuts
      if (e.key === 'F1') {
        e.preventDefault();
        setActiveDialog('help');
        return;
      }

      // F6 or Ctrl+Tab: Switch Braille <-> Text editing pane
      if (e.key === 'F6' || (e.ctrlKey && e.key === 'Tab')) {
        e.preventDefault();
        toggleFocusPane();
        return;
      }

      // F11 / Shift+F11 / Ctrl+F11 / F12
      if (e.key === 'F11') {
        e.preventDefault();
        if (primary) {
          setActiveDialog('customDict');
        } else if (e.shiftKey) {
          openManualDialog();
        } else {
          handleAutoRetranslate();
        }
        return;
      }
      if (e.key === 'F12' && !primary && !e.altKey) {
        e.preventDefault();
        handleToggleLockPhrase();
        return;
      }

      // F3 (Find next) / F4 (Replace all)
      if (e.key === 'F3') {
        e.preventDefault();
        if (findQuery) handleFindNext(findQuery, activePane);
        else setActiveDialog('find');
        return;
      }
      if (e.key === 'F4' && !e.altKey) {
        e.preventDefault();
        if (findQuery) handleReplaceAll(findQuery, replaceText, activePane);
        else setActiveDialog('replace');
        return;
      }

      // F7/Shift+F7 (hanging indent) & F8/Shift+F8 (first-line indent)
      if (e.key === 'F7') {
        e.preventDefault();
        adjustParagraphIndent('hangingIndent', e.shiftKey ? -2 : 2);
        return;
      }
      if (e.key === 'F8') {
        e.preventDefault();
        adjustParagraphIndent('firstLineIndent', e.shiftKey ? -2 : 2);
        return;
      }

      // Screen Reader status announcements (Alt+Shift+P/B/W/R)
      // Match e.code as well so macOS Option+Shift Unicode dead/symbol chars still announce
      if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) {
        if (e.code === 'KeyP' || keyLower === 'p') {
          e.preventDefault();
          announce(`第 ${currentParaLoc.page} 頁，共 ${totalPages} 頁`);
          return;
        }
        if (e.code === 'KeyB' || keyLower === 'b') {
          e.preventDefault();
          announce(
            `${BRAILLE_MODES[brailleMode].labelZh}，英文附屬模式：${BRAILLE_MODES[englishSubMode].labelZh}，Perkins 六鍵輸入${perkinsEnabled ? '已開啟' : '已關閉'}，數學試卷模式${mathExamMode ? '已開啟' : '已關閉'}`,
          );
          return;
        }
        if (e.code === 'KeyW' || keyLower === 'w') {
          e.preventDefault();
          announce(
            `目前位於${activePane === 'braille' ? '點字編輯區' : '文字編輯區'}，檔案：${doc.metadata.title}${dirty ? '（未儲存）' : '（已儲存）'}`,
          );
          return;
        }
        if (e.code === 'KeyR' || keyLower === 'r') {
          e.preventDefault();
          announce(`第 ${activeParaIdx + 1} 段，第 ${currentParaLoc.line} 行，第 ${activeColOffset + 1} 格`);
          return;
        }
      }

      // UEB / Comp8 mode shortcuts: Windows = Ctrl+Alt+1/2/3, macOS safe = Cmd+Shift+1/2/3 (avoids VoiceOver Ctrl+Opt!)
      if ((!mac && e.ctrlKey && e.altKey) || (mac && e.metaKey && e.shiftKey)) {
        if (e.code === 'Digit1') {
          e.preventDefault();
          switchBrailleMode('ueb-g1');
          return;
        }
        if (e.code === 'Digit2') {
          e.preventDefault();
          switchBrailleMode('ueb-g2');
          return;
        }
        if (e.code === 'Digit3') {
          e.preventDefault();
          switchBrailleMode('comp8');
          return;
        }
      }

      // Alt+0/1/2/3/4/6 mode shortcuts
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        if (e.code === 'Digit0') {
          e.preventDefault();
          setFullWidthToHalfWidth((v) => {
            const next = !v;
            announce(next ? '已切換為半形英數點字模式' : '已切換為保留全形英數模式');
            return next;
          });
          return;
        }
        if (e.code === 'Digit1') {
          e.preventDefault();
          switchBrailleMode('us-g1');
          return;
        }
        if (e.code === 'Digit2') {
          e.preventDefault();
          switchBrailleMode('us-g2');
          return;
        }
        if (e.code === 'Digit3') {
          e.preventDefault();
          switchBrailleMode('comp6');
          return;
        }
        if (e.code === 'Digit4') {
          e.preventDefault();
          switchBrailleMode('C');
          return;
        }
        if (e.code === 'Digit5') {
          e.preventDefault();
          toggleMathExamMode();
          return;
        }
        if (e.code === 'Digit6') {
          e.preventDefault();
          setPerkinsEnabled((v) => {
            const next = !v;
            announce(next ? '已開啟 Perkins 六鍵並擊輸入（F D S J K L）' : '已關閉 Perkins 六鍵並擊輸入');
            return next;
          });
          return;
        }
      }

      // Primary (Ctrl on Win / Cmd on Mac) shortcuts
      if (primary && !e.altKey) {
        if (keyLower === 'n') {
          e.preventDefault();
          handleNewFile();
        } else if (keyLower === 'o') {
          e.preventDefault();
          void handleOpenFile();
        } else if (keyLower === 'i' && !e.shiftKey) {
          e.preventDefault();
          void handleInsertFile();
        } else if (keyLower === 's') {
          e.preventDefault();
          void handleSaveBxb(e.shiftKey);
        } else if (keyLower === 'p') {
          e.preventDefault();
          setActiveDialog('print');
        } else if (keyLower === 'f') {
          e.preventDefault();
          setActiveDialog('find');
        } else if (keyLower === 'h') {
          e.preventDefault();
          setActiveDialog('replace');
        } else if (keyLower === 'g') {
          e.preventDefault();
          setActiveDialog('goto');
        } else if (keyLower === 'u' && e.shiftKey) {
          e.preventDefault();
          openUpdatesDialog();
        } else if (keyLower === 'm' && e.shiftKey) {
          e.preventDefault();
          setActiveDialog('mathSymbols');
        } else if (keyLower === 'l') {
          e.preventDefault();
          setParagraphAlign('left');
        } else if (keyLower === 'e') {
          e.preventDefault();
          setParagraphAlign('center');
        } else if (keyLower === 'r') {
          e.preventDefault();
          setParagraphAlign('right');
        } else if (e.key === 'Enter') {
          e.preventDefault();
          toggleParagraphPageBreak();
        } else if (keyLower === 'z' && !e.shiftKey) {
          e.preventDefault();
          handleUndo();
        } else if (keyLower === 'y' || (keyLower === 'z' && e.shiftKey)) {
          e.preventDefault();
          handleRedo();
        } else if (e.key === '[') {
          e.preventDefault();
          const el = activePane === 'text' ? textAreaRef.current : brailleAreaRef.current;
          if (el) {
            setSelectionMark(el.selectionStart ?? 0);
            announce(`已標記手動選取起點於第 ${(el.selectionStart ?? 0) + 1} 位`);
          }
        } else if (e.key === ']') {
          e.preventDefault();
          const el = activePane === 'text' ? textAreaRef.current : brailleAreaRef.current;
          if (el && selectionMark !== null) {
            const end = el.selectionStart ?? 0;
            const from = Math.min(selectionMark, end);
            const to = Math.max(selectionMark, end);
            el.setSelectionRange(from, to);
            announce(`已落實手動選取，共 ${to - from} 個字元`);
          }
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeDialog,
    mac,
    toggleFocusPane,
    openManualDialog,
    openUpdatesDialog,
    handleAutoRetranslate,
    handleToggleLockPhrase,
    findQuery,
    replaceText,
    activePane,
    handleFindNext,
    handleReplaceAll,
    adjustParagraphIndent,
    currentParaLoc,
    totalPages,
    brailleMode,
    englishSubMode,
    perkinsEnabled,
    mathExamMode,
    toggleMathExamMode,
    doc.metadata.title,
    dirty,
    activeParaIdx,
    activeColOffset,
    switchBrailleMode,
    handleNewFile,
    handleOpenFile,
    handleInsertFile,
    handleSaveBxb,
    setParagraphAlign,
    toggleParagraphPageBreak,
    handleUndo,
    handleRedo,
    selectionMark,
    announce,
  ]);

  // --- Menu Bar Definition (BRITE-compatible structure) ---
  const menuGroups: MenuGroup[] = useMemo(
    () => [
      {
        id: 'file',
        label: '檔案(F)',
        items: [
          { id: 'new', label: '開新專案檔 (.bxb)', shortcut: `${modLabel}+N`, onSelect: handleNewFile },
          {
            id: 'open',
            label: '開啟舊檔 (.bxb / .brt / .brf / .docx / .rtf / .tex / .md / .txt)…',
            shortcut: `${modLabel}+O`,
            onSelect: () => void handleOpenFile(),
          },
          {
            id: 'insert',
            label: '插入檔案 (.bxb / .docx / .rtf / .tex / .md / .brf / .brl / .txt)…',
            shortcut: `${modLabel}+I`,
            onSelect: () => void handleInsertFile(),
          },
          { id: 'sep1', label: '', separator: true },
          {
            id: 'save',
            label: '儲存專案檔 (.bxb)',
            shortcut: `${modLabel}+S`,
            onSelect: () => void handleSaveBxb(false),
          },
          {
            id: 'saveas',
            label: '另存新專案檔 (.bxb)…',
            shortcut: `${modLabel}+Shift+S`,
            onSelect: () => void handleSaveBxb(true),
          },
          { id: 'sep2', label: '', separator: true },
          { id: 'exp-braille', label: '匯出點字檔…', onSelect: () => setActiveDialog('exportBraille') },
          { id: 'exp-txt', label: '匯出印刷字檔 (.txt)…', onSelect: () => void handleExportPlainTxt() },
          { id: 'sep3', label: '', separator: true },
          {
            id: 'print',
            label: desktop ? '列印預覽 / 點字打印機 RAW 直印…' : '列印預覽 / 匯出 .brf…',
            shortcut: `${modLabel}+P`,
            onSelect: () => setActiveDialog('print'),
          },
        ],
      },
      {
        id: 'edit',
        label: '編輯(E)',
        items: [
          { id: 'undo', label: '復原', shortcut: `${modLabel}+Z`, disabled: undoStack.length === 0, onSelect: handleUndo },
          { id: 'redo', label: '重做', shortcut: `${modLabel}+Y`, disabled: redoStack.length === 0, onSelect: handleRedo },
          { id: 'sep1', label: '', separator: true },
          { id: 'find', label: '尋找…', shortcut: `${modLabel}+F`, onSelect: () => setActiveDialog('find') },
          { id: 'replace', label: '取代…', shortcut: `${modLabel}+H`, onSelect: () => setActiveDialog('replace') },
          { id: 'goto', label: '跳至頁／行／欄…', shortcut: `${modLabel}+G`, onSelect: () => setActiveDialog('goto') },
          { id: 'sep2', label: '', separator: true },
          { id: 'switch-pane', label: '切換點字 / 文字編輯區', shortcut: 'F6', onSelect: toggleFocusPane },
        ],
      },
      {
        id: 'translate',
        label: '翻譯(T)',
        items: [
          { id: 'auto', label: '自動重新翻譯（保留已鎖定）', shortcut: 'F11', onSelect: handleAutoRetranslate },
          {
            id: 'manual',
            label: '手動翻譯 / 多音同音候選…',
            shortcut: 'Shift+F11',
            onSelect: () => openManualDialog(),
          },
          {
            id: 'lock',
            label: '鎖定 / 解鎖目前詞元翻譯',
            shortcut: 'F12',
            onSelect: handleToggleLockPhrase,
          },
          {
            id: 'cdict',
            label: '管理自訂詞庫…',
            shortcut: `${modLabel}+F11`,
            onSelect: () => setActiveDialog('customDict'),
          },
          {
            id: 'math-symbols',
            label: '插入數學符號與公式（UEB）…',
            shortcut: `${modLabel}+Shift+M`,
            onSelect: () => setActiveDialog('mathSymbols'),
          },
          { id: 'sep1', label: '', separator: true },
          {
            id: 'm-c',
            label: BRAILLE_MODES.C.labelZh,
            shortcut: `${altLabel}+4`,
            checked: brailleMode === 'C',
            onSelect: () => switchBrailleMode('C'),
          },
          {
            id: 'm-us1',
            label: BRAILLE_MODES['us-g1'].labelZh,
            shortcut: `${altLabel}+1`,
            checked: brailleMode === 'us-g1',
            onSelect: () => switchBrailleMode('us-g1'),
          },
          {
            id: 'm-us2',
            label: BRAILLE_MODES['us-g2'].labelZh,
            shortcut: `${altLabel}+2`,
            checked: brailleMode === 'us-g2',
            onSelect: () => switchBrailleMode('us-g2'),
          },
          {
            id: 'm-ueb1',
            label: BRAILLE_MODES['ueb-g1'].labelZh,
            shortcut: mac ? 'Cmd+Shift+1' : 'Ctrl+Alt+1',
            checked: brailleMode === 'ueb-g1',
            onSelect: () => switchBrailleMode('ueb-g1'),
          },
          {
            id: 'm-ueb2',
            label: BRAILLE_MODES['ueb-g2'].labelZh,
            shortcut: mac ? 'Cmd+Shift+2' : 'Ctrl+Alt+2',
            checked: brailleMode === 'ueb-g2',
            onSelect: () => switchBrailleMode('ueb-g2'),
          },
          {
            id: 'm-c6',
            label: BRAILLE_MODES.comp6.labelZh,
            shortcut: `${altLabel}+3`,
            checked: brailleMode === 'comp6',
            onSelect: () => switchBrailleMode('comp6'),
          },
          {
            id: 'm-c8',
            label: BRAILLE_MODES.comp8.labelZh,
            shortcut: mac ? 'Cmd+Shift+3' : 'Ctrl+Alt+3',
            checked: brailleMode === 'comp8',
            onSelect: () => switchBrailleMode('comp8'),
          },
          { id: 'sep2', label: '', separator: true },
          {
            id: 'math-exam',
            label: '數學試卷（算式優先 / UEB 數學）',
            shortcut: `${altLabel}+5`,
            checked: mathExamMode,
            onSelect: toggleMathExamMode,
          },
          {
            id: 'perkins',
            label: 'Perkins 六鍵並擊輸入模式 (F D S J K L)',
            shortcut: `${altLabel}+6`,
            checked: perkinsEnabled,
            onSelect: () => {
              setPerkinsEnabled((v) => {
                const next = !v;
                announce(next ? '已開啟 Perkins 六鍵並擊輸入' : '已關閉 Perkins 六鍵並擊輸入');
                return next;
              });
            },
          },
          {
            id: 'halfwidth',
            label: '全形英數自動轉半形',
            shortcut: `${altLabel}+0`,
            checked: fullWidthToHalfWidth,
            onSelect: () => {
              setFullWidthToHalfWidth((v) => {
                const next = !v;
                announce(next ? '已切換為半形英數點字模式' : '已切換為保留全形英數模式');
                return next;
              });
            },
          },
        ],
      },
      {
        id: 'format',
        label: '格式(O)',
        items: [
          { id: 'al-l', label: '段落靠左對齊', shortcut: `${modLabel}+L`, onSelect: () => setParagraphAlign('left') },
          { id: 'al-c', label: '段落置中對齊', shortcut: `${modLabel}+E`, onSelect: () => setParagraphAlign('center') },
          { id: 'al-r', label: '段落靠右對齊', shortcut: `${modLabel}+R`, onSelect: () => setParagraphAlign('right') },
          { id: 'sep1', label: '', separator: true },
          { id: 'ind-inc', label: '增加首行縮排', shortcut: 'F8', onSelect: () => adjustParagraphIndent('firstLineIndent', 2) },
          { id: 'ind-dec', label: '減少首行縮排', shortcut: 'Shift+F8', onSelect: () => adjustParagraphIndent('firstLineIndent', -2) },
          { id: 'hang-inc', label: '增加段點縮排', shortcut: 'F7', onSelect: () => adjustParagraphIndent('hangingIndent', 2) },
          { id: 'hang-dec', label: '減少段點縮排', shortcut: 'Shift+F7', onSelect: () => adjustParagraphIndent('hangingIndent', -2) },
          { id: 'pbreak', label: '於本段前插入／取消分頁', shortcut: `${modLabel}+Enter`, onSelect: toggleParagraphPageBreak },
          { id: 'sep2', label: '', separator: true },
          { id: 'layout', label: '頁面版面與頁碼設定 (40×26)…', onSelect: () => setActiveDialog('layout') },
        ],
      },
      {
        id: 'tools',
        label: '工具與檢視(V)',
        items: [
          {
            id: 'brl-view',
            label: '點字區以 ASCII 機械碼檢視（視全校對用）',
            checked: brailleAsciiView,
            onSelect: () => {
              setBrailleAsciiView((v) => {
                const next = !v;
                announce(next ? '點字編輯區切換為 ASCII 機械碼檢視' : '點字編輯區切換為 Unicode 點字檢視');
                return next;
              });
            },
          },
          {
            id: 'layout-side',
            label: '左右並排顯示點字與文字區',
            checked: splitLayout === 'side',
            onSelect: () => setSplitLayout((s) => (s === 'side' ? 'stack' : 'side')),
          },
          { id: 'sep1', label: '', separator: true },
          { id: 'th-light', label: '淺色紙感主題（高對比）', checked: theme === 'light', onSelect: () => setTheme('light') },
          { id: 'th-dark', label: '深色護眼主題', checked: theme === 'dark', onSelect: () => setTheme('dark') },
          { id: 'th-hc', label: '黃黑超高對比主題（低視力）', checked: theme === 'high-contrast', onSelect: () => setTheme('high-contrast') },
          { id: 'sep2', label: '', separator: true },
          { id: 'font-up', label: '放大字體 (+15%)', onSelect: () => setFontScale((s) => Math.min(200, s + 15)) },
          { id: 'font-down', label: '縮小字體 (-15%)', onSelect: () => setFontScale((s) => Math.max(70, s - 15)) },
          { id: 'sep3', label: '', separator: true },
          {
            id: 'updates',
            label: hasAnyUpdate ? '字表與程式更新中心（有新版本）…' : '字表與程式更新中心…',
            shortcut: `${modLabel}+Shift+U`,
            onSelect: () => openUpdatesDialog(),
          },
        ],
      },
      {
        id: 'help',
        label: '說明(H)',
        items: [
          { id: 'guide', label: '使用者說明文件…', shortcut: 'F1', onSelect: () => setActiveDialog('help') },
          { id: 'mathGuide', label: '數學與 LaTeX 使用指南…', onSelect: () => setActiveDialog('mathGuide') },
          { id: 'shortcuts', label: '快捷鍵一覽表…', onSelect: () => setActiveDialog('shortcuts') },
          { id: 'sep1', label: '', separator: true },
          {
            id: 'sp-page',
            label: '語音報讀目前頁碼',
            shortcut: `${altLabel}+Shift+P`,
            onSelect: () => announce(`第 ${currentParaLoc.page} 頁，共 ${totalPages} 頁`),
          },
          {
            id: 'sp-mode',
            label: '語音報讀點字模式',
            shortcut: `${altLabel}+Shift+B`,
            onSelect: () => announce(`${BRAILLE_MODES[brailleMode].labelZh}`),
          },
          {
            id: 'sp-win',
            label: '語音報讀視窗狀態',
            shortcut: `${altLabel}+Shift+W`,
            onSelect: () => announce(`目前位於${activePane === 'braille' ? '點字編輯區' : '文字編輯區'}`),
          },
          { id: 'sep-dimsum', label: '', separator: true },
          {
            id: 'help-updates',
            label: hasAnyUpdate ? '檢查字表與程式更新（有新版本）…' : '檢查字表與程式更新…',
            shortcut: `${modLabel}+Shift+U`,
            onSelect: () => openUpdatesDialog(),
          },
          {
            id: 'about',
            label: '關於點心點譯工具與版權說明…',
            onSelect: () => setActiveDialog('about'),
          },
          {
            id: 'dimsum-home',
            label: 'Dimsum Group 官方網站（www.dimsumbrl.work）',
            onSelect: () => openExternalUrl(OFFICIAL_WEBSITE_URL),
          },
          ...(!desktop
            ? [
                {
                  id: 'download-desktop',
                  label: '下載 Windows / macOS 桌面版…',
                  onSelect: () => openExternalUrl(DESKTOP_DOWNLOAD_URL),
                },
              ]
            : []),
        ],
      },
    ],
    [
      modLabel,
      altLabel,
      mac,
      desktop,
      hasAnyUpdate,
      undoStack.length,
      redoStack.length,
      brailleMode,
      perkinsEnabled,
      fullWidthToHalfWidth,
      brailleAsciiView,
      splitLayout,
      theme,
      currentParaLoc.page,
      totalPages,
      activePane,
      handleNewFile,
      handleOpenFile,
      handleInsertFile,
      handleSaveBxb,
      handleExportBrf,
      handleExportPlainTxt,
      handleUndo,
      handleRedo,
      toggleFocusPane,
      openManualDialog,
      openUpdatesDialog,
      handleAutoRetranslate,
      handleToggleLockPhrase,
      switchBrailleMode,
      mathExamMode,
      toggleMathExamMode,
      setParagraphAlign,
      adjustParagraphIndent,
      toggleParagraphPageBreak,
      announce,
    ],
  );

  // Bridge native Windows / macOS OS Menu Bar events (from Rust menu.rs) to React handlers
  useEffect(() => {
    if (!desktop) return;
    window.__dimsumMenuAction = (id: string) => {
      if (
        activeDialogRef.current !== null &&
        !(id === 'file:quit' && activeDialogRef.current !== 'unsaved')
      ) {
        return;
      }
      switch (id) {
        case 'file:new':
          handleNewFile();
          break;
        case 'file:open':
          void handleOpenFile();
          break;
        case 'file:insert':
          void handleInsertFile();
          break;
        case 'file:save':
          void handleSaveBxb(false);
          break;
        case 'file:save-as':
          void handleSaveBxb(true);
          break;
        case 'file:export-brf':
          void handleExportBrf();
          break;
        case 'file:export-braille':
          setActiveDialog('exportBraille');
          break;
        case 'file:export-txt':
          void handleExportPlainTxt();
          break;
        case 'file:print':
          setActiveDialog('print');
          break;
        case 'file:quit':
          handleRequestClose();
          break;
        case 'edit:undo':
          handleUndo();
          break;
        case 'edit:redo':
          handleRedo();
          break;
        case 'edit:find':
          setActiveDialog('find');
          break;
        case 'edit:replace':
          setActiveDialog('replace');
          break;
        case 'edit:goto':
          setActiveDialog('goto');
          break;
        case 'edit:switch-pane':
          toggleFocusPane();
          break;
        case 'trans:auto':
          handleAutoRetranslate();
          break;
        case 'trans:manual':
          openManualDialog();
          break;
        case 'trans:lock':
          handleToggleLockPhrase();
          break;
        case 'trans:custom-dict':
          setActiveDialog('customDict');
          break;
        case 'trans:math-symbols':
          setActiveDialog('mathSymbols');
          break;
        case 'mode:C':
          switchBrailleMode('C');
          break;
        case 'mode:ueb-g2':
          switchBrailleMode('ueb-g2');
          break;
        case 'mode:ueb-g1':
          switchBrailleMode('ueb-g1');
          break;
        case 'mode:us-g2':
          switchBrailleMode('us-g2');
          break;
        case 'mode:us-g1':
          switchBrailleMode('us-g1');
          break;
        case 'mode:comp6':
          switchBrailleMode('comp6');
          break;
        case 'mode:comp8':
          switchBrailleMode('comp8');
          break;
        case 'mode:math-exam':
          toggleMathExamMode();
          break;
        case 'mode:perkins':
          setPerkinsEnabled((v) => {
            const next = !v;
            announce(next ? '已開啟 Perkins 六鍵並擊輸入（F D S J K L）' : '已關閉 Perkins 六鍵並擊輸入');
            return next;
          });
          break;
        case 'mode:halfwidth':
          setFullWidthToHalfWidth((v) => {
            const next = !v;
            announce(next ? '已切換為半形英數點字模式' : '已切換為保留全形英數模式');
            return next;
          });
          break;
        case 'fmt:left':
          setParagraphAlign('left');
          break;
        case 'fmt:center':
          setParagraphAlign('center');
          break;
        case 'fmt:right':
          setParagraphAlign('right');
          break;
        case 'fmt:indent-inc':
          adjustParagraphIndent('firstLineIndent', 2);
          break;
        case 'fmt:indent-dec':
          adjustParagraphIndent('firstLineIndent', -2);
          break;
        case 'fmt:hang-inc':
          adjustParagraphIndent('hangingIndent', 2);
          break;
        case 'fmt:hang-dec':
          adjustParagraphIndent('hangingIndent', -2);
          break;
        case 'fmt:page-break':
          toggleParagraphPageBreak();
          break;
        case 'fmt:layout':
          setActiveDialog('layout');
          break;
        case 'view:ascii':
          setBrailleAsciiView((v) => {
            const next = !v;
            announce(next ? '點字區已切換為 ASCII 檢視' : '點字區已切換為 Unicode 6 點字檢視');
            return next;
          });
          break;
        case 'view:split':
          setSplitLayout((s) => (s === 'side' ? 'stack' : 'side'));
          break;
        case 'view:theme-light':
          setTheme('light');
          break;
        case 'view:theme-dark':
          setTheme('dark');
          break;
        case 'view:theme-hc':
          setTheme('high-contrast');
          break;
        case 'view:font-up':
          setFontScale((s) => Math.min(200, s + 15));
          break;
        case 'view:font-down':
          setFontScale((s) => Math.max(70, s - 15));
          break;
        case 'view:updates':
        case 'help:updates':
          openUpdatesDialog();
          break;
        case 'help:guide':
          setActiveDialog('help');
          break;
        case 'help:math-guide':
          setActiveDialog('mathGuide');
          break;
        case 'help:shortcuts':
          setActiveDialog('shortcuts');
          break;
        case 'help:speak-page':
          announce(`第 ${currentParaLoc.page} 頁，共 ${totalPages} 頁`);
          break;
        case 'help:speak-mode':
          announce(BRAILLE_MODES[brailleMode].labelZh);
          break;
        case 'help:speak-win':
          announce(`目前位於${activePane === 'braille' ? '點字編輯區' : '文字編輯區'}`);
          break;
        case 'help:about':
          setActiveDialog('about');
          break;
        case 'help:website':
          openExternalUrl(OFFICIAL_WEBSITE_URL);
          break;
        default:
          break;
      }
    };
    return () => {
      delete window.__dimsumMenuAction;
    };
  }, [
    desktop,
    handleNewFile,
    handleOpenFile,
    handleInsertFile,
    handleSaveBxb,
    handleRequestClose,
    handleExportBrf,
    handleExportPlainTxt,
    handleUndo,
    handleRedo,
    toggleFocusPane,
    openManualDialog,
    openUpdatesDialog,
    handleAutoRetranslate,
    handleToggleLockPhrase,
    switchBrailleMode,
    toggleMathExamMode,
    setParagraphAlign,
    adjustParagraphIndent,
    toggleParagraphPageBreak,
    currentParaLoc.page,
    totalPages,
    brailleMode,
    activePane,
    announce,
  ]);

  const activeParagraph = doc.paragraphs[activeParaIdx];
  const activePhrase = activeParagraph?.phrases[activePhraseIdx] ?? activeParagraph?.phrases[0];

  return (
    <div
      className="app-shell"
      role="application"
      aria-label="點心點譯工具"
      aria-roledescription="粵語及英文雙向點字編輯應用程式"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => void handleDropFile(e)}
    >
      <a className="skip-link" href="#text-editor">
        直接跳至文字編輯區
      </a>
      <a className="skip-link" href="#braille-editor">
        直接跳至點字編輯區
      </a>

      {/* Hidden file picker for Web */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".bxb,.brt,.brf,.brl,.txt,.docx,.rtf,.tex,.md,.markdown"
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => void handleWebFileInput(e)}
      />
      <input
        ref={insertFileInputRef}
        type="file"
        accept=".bxb,.docx,.rtf,.tex,.md,.markdown,.brf,.brl,.txt"
        className="sr-only"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => void handleWebInsertFileInput(e)}
      />

      {/* ARIA Live Region for NVDA / JAWS / VoiceOver announcements */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveMessage}
      </div>

      <header className="app-header">
        <div className="menubar-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="brand-title">
              <img src="./icon.svg" alt="" aria-hidden="true" />
              點心點譯工具
              {isBetaBuild && <span className="badge">Beta</span>}
            </span>
            {!desktop && (
              <MenuBar
                groups={menuGroups}
                disabled={activeDialog !== null}
                onAnnounce={announce}
                onReturnFocus={focusActiveEditor}
              />
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="doc-title-badge" aria-label="目前文件名稱">
              {doc.metadata.title}.bxb{dirty ? ' *' : ''}
            </span>
            <button
              type="button"
              className="btn"
              onClick={openUpdatesDialog}
              title="檢視字庫與官方 liblouis 點字表版本與更新"
            >
              字表 v{versions?.cantoneseVersion ?? '…'} / EN v{versions?.englishVersion ?? '…'}
            </button>
          </div>
        </div>

        {/* Quick Toolbar */}
        <div className="toolbar" role="toolbar" aria-label="常用工具列">
          <div className="tool-group">
            <button type="button" className="btn" onClick={handleNewFile}>
              開新檔
            </button>
            <button type="button" className="btn" onClick={() => void handleOpenFile()}>
              開啟檔案
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => void handleInsertFile()}
              title={`將其他檔案內容插入目前文件 (${modLabel}+I)`}
            >
              插入檔案
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void handleSaveBxb(false)}>
              儲存 .bxb
            </button>
            <button type="button" className="btn" onClick={() => setActiveDialog('print')}>
              列印 / .brf
            </button>
          </div>

          <div className="tool-group">
            <label htmlFor="mode-select" className="sr-only">
              主要點字模式
            </label>
            <select
              id="mode-select"
              className="select-control"
              value={brailleMode}
              onChange={(e) => switchBrailleMode(e.target.value as BrailleMode)}
              aria-label="主要點字模式"
            >
              {Object.values(BRAILLE_MODES).map((m) => (
                <option key={m.mode} value={m.mode}>
                  {m.labelZh}
                </option>
              ))}
            </select>

            {brailleMode === 'C' && (
              <>
                <label htmlFor="en-submode-select" className="sr-only">
                  中英混排時的英文點字模式
                </label>
                <select
                  id="en-submode-select"
                  className="select-control"
                  value={englishSubMode}
                  onChange={(e) => {
                    const v = e.target.value as EnglishBrailleMode;
                    setEnglishSubMode(v);
                    announce(`中英混排英文模式改為${BRAILLE_MODES[v].labelZh}`);
                  }}
                  aria-label="中英混排英文點字表"
                  title="廣東話模式遇見英文字詞及數字時所採用的官方 liblouis 點字表"
                >
                  <option value="ueb-g2">混排英文：UEB 二級</option>
                  <option value="ueb-g1">混排英文：UEB 一級</option>
                  <option value="us-g2">混排英文：美式二級</option>
                  <option value="us-g1">混排英文：美式一級</option>
                  <option value="comp6">混排英文：電腦 6 點</option>
                  <option value="comp8">混排英文：電腦 8 點</option>
                </select>
              </>
            )}
          </div>

          <div className="tool-group">
            <button
              type="button"
              className="btn"
              aria-pressed={mathExamMode}
              onClick={toggleMathExamMode}
              title={`開關數學試卷（算式優先 / UEB 數學）模式 (${altLabel}+5)`}
            >
              數學試卷：{mathExamMode ? '開' : '關'}
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => setActiveDialog('mathSymbols')}
              title={`開啟數學符號與公式插入面板 (${modLabel}+Shift+M)`}
            >
              數學符號…
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={perkinsEnabled}
              onClick={() => {
                setPerkinsEnabled((v) => {
                  const next = !v;
                  announce(next ? '已開啟 Perkins 六鍵並擊輸入' : '已關閉 Perkins 六鍵並擊輸入');
                  return next;
                });
              }}
              title="開關 Perkins 六鍵並擊輸入 (Alt+6)：F D S J K L + Space"
            >
              Perkins 六鍵：{perkinsEnabled ? '開' : '關'}
            </button>
            <button
              type="button"
              className="btn"
              aria-pressed={brailleAsciiView}
              onClick={() => setBrailleAsciiView((v) => !v)}
              title="在 Unicode 點字與 ASCII 機械碼之間切換檢視"
            >
              點字顯示：{brailleAsciiView ? 'ASCII 碼' : 'Unicode 點字'}
            </button>
          </div>

          <div className="tool-group">
            <button type="button" className="btn" onClick={() => openManualDialog()} title="Shift+F11">
              手動翻譯 / 候選
            </button>
            <button type="button" className="btn" onClick={handleToggleLockPhrase} title="F12">
              鎖定詞元
            </button>
            <button type="button" className="btn" onClick={() => setActiveDialog('customDict')} title="Ctrl+F11">
              自訂詞庫 ({userCustomDict.length + doc.customDict.length})
            </button>
          </div>
        </div>
      </header>

      {/* Boot status or error */}
      {bootError && (
        <div className="update-banner warn" role="alert">
          引擎載入錯誤：{bootError}
        </div>
      )}

      {/* Main Dual-View Editor Workspace */}
      <main className={`workspace ${splitLayout === 'side' ? 'layout-side' : ''}`}>
        {/* 1. Braille Editor Pane (Top/Left — mirrors BRITE layout) */}
        <section
          className={`editor-pane ${activePane === 'braille' ? 'active-pane' : ''}`}
          aria-labelledby="braille-pane-label"
        >
          <div className="pane-header">
            <label id="braille-pane-label" htmlFor="braille-editor">
              點字編輯區（F6 切換・支援點字顯示器直接摸讀）
            </label>
            <div className="pane-badges">
              <span className="badge">{BRAILLE_MODES[brailleMode].shortLabel}</span>
              {mathExamMode && <span className="badge perkins-on">數學試卷 (UEB)</span>}
              {perkinsEnabled && (
                <span className="badge perkins-on">六鍵輸入中 (F D S J K L + Space)</span>
              )}
              <span className="badge">{brailleAsciiView ? 'ASCII' : 'Unicode 6點'}</span>
            </div>
          </div>
          <textarea
            ref={brailleAreaRef}
            id="braille-editor"
            lang="en"
            className="editor-textarea braille-textarea"
            value={localBrailleDraft ?? brailleDisplayText}
            readOnly={!engineReady}
            aria-busy={!engineReady}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            placeholder={
              engineReady
                ? perkinsEnabled
                  ? 'Perkins 六鍵模式已開啟：並擊 F D S J K L（1–6點）及空白鍵直接輸入點字，右側文字將同步反譯…'
                  : '可直接於此輸入、貼上或以點字顯示器編輯點字，系統將即時反譯成繁體中文或英文…'
                : '正在載入點心粵語字庫與官方 liblouis 英文點字引擎…'
            }
            onFocus={() => setActivePane('braille')}
            onBlur={(e) => {
              perkins.resetChord();
              if (isBrailleComposingRef.current) {
                isBrailleComposingRef.current = false;
                const committed = e.currentTarget.value;
                setLocalBrailleDraft(null);
                if (engineReady) {
                  applySanitizedBrailleInput(committed, e.currentTarget.selectionStart ?? committed.length);
                }
              }
            }}
            onBeforeInput={(e) => {
              if (!engineReady) return;
              const native = e.nativeEvent as InputEvent;
              if (native.inputType === 'insertText' && native.data) {
                const { cleaned, removedCount } = filterValidBrailleInput(native.data);
                if (removedCount > 0 && cleaned.length === 0) {
                  e.preventDefault();
                  announceBrailleInputRejected();
                }
              }
            }}
            onCompositionStart={() => {
              isBrailleComposingRef.current = true;
              setLocalBrailleDraft(brailleAreaRef.current?.value ?? brailleDisplayText);
            }}
            onCompositionEnd={(e) => {
              isBrailleComposingRef.current = false;
              const committed = e.currentTarget.value;
              setLocalBrailleDraft(null);
              if (!engineReady) return;
              applySanitizedBrailleInput(committed, e.currentTarget.selectionStart ?? committed.length);
            }}
            onKeyDown={perkins.handleKeyDown}
            onKeyUp={(e) => {
              perkins.handleKeyUp(e);
              if (isBrailleComposingRef.current || e.nativeEvent.isComposing) return;
              updateCursorState('braille', e.currentTarget.value, e.currentTarget.selectionStart ?? 0);
            }}
            onClick={(e) =>
              updateCursorState('braille', e.currentTarget.value, e.currentTarget.selectionStart ?? 0)
            }
            onChange={(e) => {
              if (!engineReady) return;
              const val = e.target.value;
              if (isBrailleComposingRef.current || (e.nativeEvent as InputEvent).isComposing) {
                setLocalBrailleDraft(val);
                return;
              }
              setLocalBrailleDraft(null);
              applySanitizedBrailleInput(val, e.target.selectionStart ?? val.length);
            }}
          />
        </section>

        {/* 2. Print Text Editor Pane (Bottom/Right — mirrors BRITE layout) */}
        <section
          className={`editor-pane ${activePane === 'text' ? 'active-pane' : ''}`}
          aria-labelledby="text-pane-label"
        >
          <div className="pane-header">
            <label id="text-pane-label" htmlFor="text-editor">
              文字編輯區（繁體中文、廣東話口語、英文即時轉譯）
            </label>
            <div className="pane-badges">
              <span className="badge">
                對齊：{activeParagraph?.align === 'center' ? '置中' : activeParagraph?.align === 'right' ? '靠右' : '靠左'}
              </span>
              {activeParagraph?.pageBreakBefore && <span className="badge">段前分頁</span>}
            </div>
          </div>
          <textarea
            ref={textAreaRef}
            id="text-editor"
            lang="zh-HK"
            className="editor-textarea"
            value={localTextDraft ?? printText}
            readOnly={!engineReady}
            aria-busy={!engineReady}
            placeholder={
              engineReady
                ? '在此輸入或貼上中文、廣東話及英文內容，點字區將即時同步翻譯（或直接拖放 .bxb / .brt / .brf / .docx / .rtf / .tex / .md / .txt 檔案至此）…'
                : '正在載入字庫…'
            }
            onFocus={() => setActivePane('text')}
            onBlur={(e) => {
              if (isTextComposingRef.current) {
                isTextComposingRef.current = false;
                const committed = e.currentTarget.value;
                setLocalTextDraft(null);
                if (engineReady) {
                  handlePrintTextChange(committed);
                }
              }
            }}
            onCompositionStart={() => {
              isTextComposingRef.current = true;
              setLocalTextDraft(textAreaRef.current?.value ?? printText);
            }}
            onCompositionEnd={(e) => {
              isTextComposingRef.current = false;
              const committed = e.currentTarget.value;
              setLocalTextDraft(null);
              if (!engineReady) return;
              handlePrintTextChange(committed);
              updateCursorState('text', committed, e.currentTarget.selectionStart ?? committed.length);
            }}
            onPaste={(e) => {
              if (!engineReady) return;
              const html = e.clipboardData?.getData('text/html') ?? '';
              const extracted = extractClipboardMathTextFromHtml(html);
              if (extracted !== null) {
                e.preventDefault();
                const el = e.currentTarget;
                const currentVal = localTextDraft ?? printText;
                const start = el.selectionStart ?? currentVal.length;
                const end = el.selectionEnd ?? start;
                const updated = currentVal.slice(0, start) + extracted + currentVal.slice(end);
                setLocalTextDraft(null);
                handlePrintTextChange(updated);
                const nextCaret = start + extracted.length;
                updateCursorState('text', updated, nextCaret);
                announce('已從剪貼簿貼上並轉換 Word 數學方程式');
                requestAnimationFrame(() => {
                  const target = textAreaRef.current;
                  if (target) {
                    target.focus();
                    target.setSelectionRange(nextCaret, nextCaret);
                  }
                });
              }
            }}
            onKeyUp={(e) => {
              if (isTextComposingRef.current || e.nativeEvent.isComposing) return;
              updateCursorState('text', e.currentTarget.value, e.currentTarget.selectionStart ?? 0);
            }}
            onClick={(e) =>
              updateCursorState('text', e.currentTarget.value, e.currentTarget.selectionStart ?? 0)
            }
            onChange={(e) => {
              if (!engineReady) return;
              const val = e.target.value;
              if (isTextComposingRef.current || (e.nativeEvent as InputEvent).isComposing) {
                setLocalTextDraft(val);
                return;
              }
              setLocalTextDraft(null);
              handlePrintTextChange(val);
              updateCursorState('text', val, e.target.selectionStart ?? val.length);
            }}
          />
        </section>

        {/* 3. Synchronized Phrase Inspector Strip (for rapid proofing, multi-pronunciation & lock toggle) */}
        <section className="phrase-inspector" aria-label="目前段落逐詞對照校對列">
          <div className="phrase-inspector-header">
            <span>
              第 {activeParaIdx + 1} 段逐詞對照（點擊詞元可按 Shift+F11 手動修改／切換多音讀音，或按 F12 鎖定）
            </span>
            {activePhrase && (
              <span>
                已選：「{activePhrase.text || '（空格）'}」→{' '}
                <code style={{ fontFamily: 'var(--font-mono)' }}>
                  {unicodeBrailleToAscii(activePhrase.braille, false)}
                </code>
                {activePhrase.locked ? ' [已鎖定]' : ''}
              </span>
            )}
          </div>
          <div className="phrase-strip" role="list">
            {activeParagraph && activeParagraph.phrases.length > 0 ? (
              activeParagraph.phrases.map((ph, idx) => (
                <button
                  key={ph.id}
                  type="button"
                  role="listitem"
                  className={`phrase-chip ${idx === activePhraseIdx ? 'selected' : ''} ${
                    ph.locked ? 'locked' : ph.manual ? 'manual' : ''
                  }`}
                  onClick={() => {
                    setActivePhraseIdx(idx);
                    announce(
                      `詞元「${ph.text}」，點字碼 ${unicodeBrailleToAscii(ph.braille, false)}${
                        ph.locked ? '，已鎖定' : ''
                      }`,
                    );
                  }}
                  onDoubleClick={() => {
                    openManualDialog(idx);
                  }}
                  title={`ASCII: ${unicodeBrailleToAscii(ph.braille, false)}（雙擊或按 Shift+F11 編輯）`}
                >
                  <span>
                    {ph.text || '␣'}
                    {ph.locked ? ' 🔒' : ''}
                    {ph.alternatives && ph.alternatives.length > 1 ? ' ▾' : ''}
                  </span>
                  <span className="phrase-chip-brl">{ph.braille}</span>
                </button>
              ))
            ) : (
              <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                （本段尚無內容，輸入文字或點字後即會顯示逐詞對照）
              </span>
            )}
          </div>
        </section>
      </main>

      {/* 4. Status Bar + Dimsum Group Copyright & Desktop Download Footer */}
      <footer className="app-footer" role="contentinfo" aria-label="狀態列與版權資訊">
        <div className="status-bar">
          <div className="status-group">
            <span>{engineReady ? '● 就緒' : '◌ 載入中…'}</span>
            <span>焦點：{activePane === 'braille' ? '點字編輯區' : '文字編輯區'}</span>
            <span>模式：{BRAILLE_MODES[brailleMode].labelZh}</span>
            <span>
              第 {currentParaLoc.page} / {totalPages} 頁 ・ 第 {activeParaIdx + 1} 段 ・ 第 {activeColOffset + 1} 格
            </span>
          </div>
          <div className="status-group">
            <span>
              版面：{doc.layout.width}×{doc.layout.height}
            </span>
            <span>
              粵語字庫 v{versions?.cantoneseVersion ?? '…'} ({dictEntryCount.toLocaleString()} 詞) ・ liblouis v
              {versions?.englishVersion ?? '…'}
              {mathCatVersion ? ` ・ MathCAT v${mathCatVersion}` : ''}
            </span>
            <span>v{APP_VERSION} ({desktop ? '桌面版' : '網頁版'})</span>
          </div>
        </div>

        <div className="copyright-bar">
          <div className="copyright-group">
            <span>
              © 2026 <strong>Dimsum Group</strong> 開發與維護（MIT 開源授權 ・ liblouis LGPL-2.1+ ・ MathCAT MIT ・ Temml MIT）
            </span>
            <button type="button" className="footer-link-btn" onClick={() => setActiveDialog('help')}>
              使用者說明
            </button>
            <button type="button" className="footer-link-btn" onClick={() => setActiveDialog('about')}>
              關於我們與版權
            </button>
            <button
              type="button"
              className="footer-link-btn"
              onClick={() => openExternalUrl(OFFICIAL_WEBSITE_URL)}
            >
              Dimsum Group 官方網站 (www.dimsumbrl.work)
            </button>
          </div>
          {!desktop && (
            <div className="copyright-group">
              <button
                type="button"
                className="footer-download-btn"
                onClick={() => openExternalUrl(DESKTOP_DOWNLOAD_URL)}
              >
                ⬇ 下載 Windows / macOS 桌面版（支援離線使用與點字機 RAW 直印）
              </button>
            </div>
          )}
        </div>
      </footer>

      {/* ==================== Accessible Modal Dialogs ==================== */}

      {activeDialog === 'manual' && activePhrase && (
        <ManualTranslateModal
          phrase={activePhrase}
          homophones={activePhrase.mode === 'C' ? engineService.lookupHomophones(activePhrase.braille) : []}
          onClose={() => setActiveDialog(null)}
          onApply={({ text, braille, locked, saveToUserDict }) => {
            commitDocument((prev) => ({
              ...prev,
              paragraphs: prev.paragraphs.map((p, pIdx) =>
                pIdx !== activeParaIdx
                  ? p
                  : {
                      ...p,
                      phrases: p.phrases.map((item, i) =>
                        i === activePhraseIdx
                          ? {
                              ...item,
                              text,
                              braille,
                              locked: locked || undefined,
                              manual: true,
                            }
                          : item,
                      ),
                    },
              ),
            }));
            if (saveToUserDict && text.trim() && braille.trim()) {
              const nextUser = [
                { word: text.trim(), braille: unicodeBrailleToAscii(braille, false) },
                ...userCustomDict.filter((e) => e.word !== text.trim()),
              ];
              setUserCustomDict(nextUser);
              engineService.saveUserCustomDict(nextUser);
            }
            setActiveDialog(null);
            announce(`已手動更新「${text}」的翻譯`);
          }}
        />
      )}

      {activeDialog === 'customDict' && (
        <CustomDictModal
          userEntries={userCustomDict}
          docEntries={doc.customDict}
          initialWord={activePhrase?.text ?? ''}
          initialBraille={activePhrase ? unicodeBrailleToAscii(activePhrase.braille, false) : ''}
          onSaveUserEntries={(entries) => {
            setUserCustomDict(entries);
            engineService.saveUserCustomDict(entries);
            announce(`已儲存個人永久詞庫（共 ${entries.length} 條）`);
          }}
          onSaveDocEntries={(entries) => {
            engineService.setDocumentCustomDict(entries);
            commitDocument((prev) => ({ ...prev, customDict: entries }));
            announce(`已更新本文件內嵌詞庫（共 ${entries.length} 條）`);
          }}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {(activeDialog === 'find' || activeDialog === 'replace') && (
        <FindReplaceModal
          initialQuery={findQuery}
          initialReplace={replaceText}
          showReplace={activeDialog === 'replace'}
          targetPane={activePane}
          onFindNext={handleFindNext}
          onReplaceOne={handleReplaceOne}
          onReplaceAll={handleReplaceAll}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'goto' && (
        <GoToModal
          totalPages={totalPages}
          currentPage={currentParaLoc.page}
          onGoTo={handleGoTo}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'layout' && (
        <LayoutModal
          layout={doc.layout}
          onSave={(nextLayout: PageLayout) => {
            commitDocument((prev) => ({ ...prev, layout: nextLayout }));
            announce(`已套用新點字版面：每行 ${nextLayout.width} 格，每頁 ${nextLayout.height} 行`);
          }}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'insertFile' && pendingInsertFile && (() => {
        const cursorPlan = computeCursorInsertPlan(doc, pendingInsertFile.cursor);
        return (
          <InsertFileModal
            filename={pendingInsertFile.filename}
            summary={pendingInsertFile.summary}
            cursorLocationLabel={cursorPlan.label}
            cursorInsertIndex={cursorPlan.insertIndex}
            isTargetDocEmpty={isDocumentSingleEmptyParagraph(doc)}
            willEnableMathExamMode={pendingInsertFile.enableMathExamMode && !mathExamMode}
            onConfirm={handleConfirmInsertFile}
            onClose={() => {
              setPendingInsertFile(null);
              setActiveDialog(null);
            }}
          />
        );
      })()}

      {activeDialog === 'exportBraille' && (
        <ExportBrailleModal
          layout={doc.layout}
          initialFormat={brailleExportPrefs.format}
          initialEncoding={brailleExportPrefs.encoding}
          onExport={(opts) => void handleExportBraille(opts)}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'print' && (
        <PrintPreviewModal
          doc={doc}
          onExportBrf={() => void handleExportBrf()}
          onAnnounce={announce}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'updates' && versions && (
        <UpdatesModal
          versions={versions}
          liblouisWasmVersion={liblouisWasmVersion}
          mathCatVersion={mathCatVersion}
          initialTableCheck={startupTableCheck}
          initialManifestUrl={startupManifestUrl}
          initialAppUpdate={startupAppUpdate}
          onCheckTables={async () => {
            const currentVersions = engineService.getVersions() ?? versions;
            const res = await checkForTableUpdates(currentVersions);
            setStartupTableCheck(res.check);
            setStartupManifestUrl(res.manifestUrl);
            return res;
          }}
          onAppUpdateChecked={setStartupAppUpdate}
          onApplyTableUpdate={async (kind) => {
            const res = await engineService.applyTableUpdate(kind);
            setVersions(res.versions);
            setDictEntryCount(engineService.dict.getStats().entryCount);
            setStartupTableCheck((prev) =>
              prev
                ? {
                    ...prev,
                    cantoneseUpdateAvailable:
                      kind === 'cantonese' ? false : prev.cantoneseUpdateAvailable,
                    englishUpdateAvailable:
                      kind === 'english' ? false : prev.englishUpdateAvailable,
                  }
                : prev,
            );
            announce(
              kind === 'cantonese'
                ? `已更新點心粵語字庫至 v${res.version}`
                : `已更新官方 liblouis 英文點字表至 v${res.version}`,
            );
          }}
          onSwitchTableToArchive={async (kind, entry, manifestUrl, pin) => {
            const res = await engineService.switchTableToArchive(kind, entry, manifestUrl, pin);
            setVersions(res.versions);
            setDictEntryCount(engineService.dict.getStats().entryCount);
            announce(
              kind === 'cantonese'
                ? `已將點心粵語字庫切換至 v${res.version}${pin ? '並固定此版本' : ''}`
                : `已將官方 liblouis 英文點字表切換至 v${res.version}${pin ? '並固定此版本' : ''}`,
            );
          }}
          onSwitchTableToBundled={async (kind, pin) => {
            const res = await engineService.switchTableToBundled(kind, pin);
            setVersions(res.versions);
            setDictEntryCount(engineService.dict.getStats().entryCount);
            announce(
              kind === 'cantonese'
                ? `已將點心粵語字庫切換至隨程式內建版本 v${res.version}`
                : `已將官方 liblouis 英文點字表切換至隨程式內建版本 v${res.version}`,
            );
          }}
          onRollbackTableToPrevious={async (kind) => {
            const res = await engineService.rollbackTableToPrevious(kind);
            setVersions(res.versions);
            setDictEntryCount(engineService.dict.getStats().entryCount);
            announce(
              kind === 'cantonese'
                ? `已將點心粵語字庫退回上一版本 v${res.version}`
                : `已將官方 liblouis 英文點字表退回上一版本 v${res.version}`,
            );
          }}
          onToggleTablePin={(kind, pinned) => {
            const nextVersions = engineService.setTableVersionPinned(kind, pinned);
            setVersions(nextVersions);
            announce(
              kind === 'cantonese'
                ? pinned
                  ? '已固定目前粵語字庫版本'
                  : '已取消固定粵語字庫版本'
                : pinned
                  ? '已固定目前英文點字表版本'
                  : '已取消固定英文點字表版本',
            );
          }}
          onRollbackTables={async () => {
            const restored = await engineService.rollbackToBundledTables();
            setVersions(restored);
            setDictEntryCount(engineService.dict.getStats().entryCount);
            announce('已將中英文點字表全部還原至隨程式內建版本');
          }}
          onClose={() => {
            setActiveDialog(null);
            requestAnimationFrame(() => {
              const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
              el?.focus();
            });
          }}
        />
      )}

      {activeDialog === 'startupUpdate' && (
        <StartupUpdateModal
          appUpdate={startupAppUpdate}
          tableCheck={startupTableCheck}
          onOpenUpdates={openUpdatesDialog}
          onRemindLater={() => {
            setActiveDialog(null);
            requestAnimationFrame(() => {
              const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
              el?.focus();
            });
          }}
          onSkipVersion={() => {
            if (pendingUpdateSignature) {
              setSkippedUpdateSignature(pendingUpdateSignature);
            }
            setActiveDialog(null);
            announce(
              `已略過此版本更新提醒，您仍可隨時由說明選單（Alt+H）或按 ${modLabel}+Shift+U 檢查更新`,
            );
            requestAnimationFrame(() => {
              const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
              el?.focus();
            });
          }}
        />
      )}

      {(activeDialog === 'help' || activeDialog === 'mathGuide' || activeDialog === 'shortcuts') && (
        <HelpModal
          initialTab={
            activeDialog === 'shortcuts'
              ? 'shortcuts'
              : activeDialog === 'mathGuide'
                ? 'math'
                : 'guide'
          }
          onOpenAbout={() => setActiveDialog('about')}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'mathSymbols' && (
        <MathSymbolModal
          onInsert={handleInsertMathSnippet}
          onOpenMathGuide={() => setActiveDialog('mathGuide')}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'about' && (
        <AboutModal
          versions={versions}
          liblouisWasmVersion={liblouisWasmVersion}
          mathCatVersion={mathCatVersion}
          dictEntryCount={dictEntryCount}
          onOpenGuide={() => setActiveDialog('help')}
          onClose={() => setActiveDialog(null)}
        />
      )}

      {activeDialog === 'unsaved' && (
        <UnsavedChangesModal
          docTitle={doc.metadata.title}
          intent={unsavedIntent}
          saving={savingBeforeLeave}
          onSaveAndContinue={() => {
            void (async () => {
              setSavingBeforeLeave(true);
              try {
                const saved = await handleSaveBxb(false);
                if (!saved) return;
                setActiveDialog(null);
                if (unsavedIntent === 'close') {
                  void forceCloseDesktopApp();
                } else if (unsavedIntent === 'new') {
                  doNewFile();
                } else if (unsavedIntent === 'open') {
                  const pending = pendingImportedFileRef.current;
                  pendingImportedFileRef.current = null;
                  if (pending) {
                    loadImportedBytes(pending.bytes, pending.name, pending.path, pending.handle);
                  } else {
                    void doOpenFile();
                  }
                }
              } finally {
                setSavingBeforeLeave(false);
              }
            })();
          }}
          onDiscardAndContinue={() => {
            setActiveDialog(null);
            if (unsavedIntent === 'close') {
              void forceCloseDesktopApp();
            } else if (unsavedIntent === 'new') {
              doNewFile();
            } else if (unsavedIntent === 'open') {
              const pending = pendingImportedFileRef.current;
              pendingImportedFileRef.current = null;
              if (pending) {
                loadImportedBytes(pending.bytes, pending.name, pending.path, pending.handle);
              } else {
                void doOpenFile();
              }
            }
          }}
          onCancel={() => {
            pendingImportedFileRef.current = null;
            setActiveDialog(null);
            requestAnimationFrame(() => {
              const el = activePane === 'braille' ? brailleAreaRef.current : textAreaRef.current;
              el?.focus();
            });
          }}
        />
      )}
    </div>
  );
}
