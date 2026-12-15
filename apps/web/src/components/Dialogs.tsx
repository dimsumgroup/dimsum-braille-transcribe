import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  asciiToUnicodeBraille,
  compareVersions,
  formatDocument,
  formatDocumentToBrf,
  listAvailableTableVersions,
  unicodeBrailleToAscii,
  type BrailleExportEncoding,
  type BrailleExportFormat,
  type BxbDocument,
  type CustomDictEntry,
  type InsertFilePosition,
  type PageLayout,
  type PhraseToken,
  type ReverseCandidate,
  type TableArchiveEntry,
  type TableUpdateCheckResult,
} from '@dimsum/core';
import {
  APP_VERSION,
  DESKTOP_DOWNLOAD_URL,
  OFFICIAL_WEBSITE_URL,
  REPO_URL,
  WEB_APP_URL,
  checkDesktopAppUpdate,
  installDesktopAppUpdate,
  isMacPlatform,
  isTauriDesktop,
  listSystemPrinters,
  openExternalUrl,
  saveBytesFile,
  sendRawToEmbosser,
  type DesktopAppUpdateInfo,
  type PrinterInfo,
} from '../services/platform';
import type { InstalledTableVersions, TableKind } from '../services/tableStore';
import { MathGuideContent } from './MathGuideContent';

interface ModalProps {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function AccessibleModal({ title, onClose, children, footer }: ModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const prevFocused = document.activeElement as HTMLElement | null;
    // Focus first focusable control inside dialog on mount only
    const focusable = dialogRef.current?.querySelector<HTMLElement>(
      'input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled]):not([data-close-icon])',
    );
    (focusable ?? dialogRef.current)?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const root = dialogRef.current;
        if (!root) return;
        const nodes = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
          (el) => el.offsetParent !== null || el === document.activeElement,
        );
        if (nodes.length === 0) {
          e.preventDefault();
          root.focus();
          return;
        }
        const first = nodes[0]!;
        const last = nodes[nodes.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !root.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !root.contains(active)) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (prevFocused && document.contains(prevFocused)) {
        prevFocused.focus();
      }
    };
  }, []);

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        className="modal-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        tabIndex={-1}
      >
        <div className="modal-header">
          <h2 id="modal-title">{title}</h2>
          <button
            type="button"
            data-close-icon="true"
            className="btn"
            aria-label="關閉對話框"
            onClick={onClose}
          >
            ✕ 關閉
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-footer">{footer}</div>}
      </div>
    </div>
  );
}

/* ==================== 1. Manual Translate / Homophone Picker (Shift+F11) ==================== */

interface ManualTranslateModalProps {
  phrase: PhraseToken;
  homophones: ReverseCandidate[];
  onApply: (updated: {
    text: string;
    braille: string;
    locked: boolean;
    saveToUserDict: boolean;
  }) => void;
  onClose: () => void;
}

export function ManualTranslateModal({
  phrase,
  homophones,
  onApply,
  onClose,
}: ManualTranslateModalProps) {
  const [text, setText] = useState(phrase.text);
  const [brailleAscii, setBrailleAscii] = useState(unicodeBrailleToAscii(phrase.braille, false));
  const [locked, setLocked] = useState(Boolean(phrase.locked));
  const [saveToUserDict, setSaveToUserDict] = useState(false);

  const previewUnicode = asciiToUnicodeBraille(brailleAscii);

  return (
    <AccessibleModal
      title="手動翻譯與同音候選（Shift+F11）"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() =>
              onApply({
                text,
                braille: previewUnicode,
                locked,
                saveToUserDict,
              })
            }
          >
            套用修改
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="field">
          <label htmlFor="mt-text">中／英文原文</label>
          <input id="mt-text" value={text} onChange={(e) => setText(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="mt-ascii">點字（可輸入 NABCC ASCII 或直接貼上 Unicode 點字）</label>
          <input
            id="mt-ascii"
            value={brailleAscii}
            onChange={(e) => setBrailleAscii(e.target.value)}
            style={{ fontFamily: 'var(--font-mono)' }}
          />
        </div>
      </div>

      <div className="card-box">
        <strong>點字預覽（點字顯示器摸讀效果）：</strong>
        <div style={{ fontFamily: 'var(--font-mono)', fontSize: 24 }}>{previewUnicode || '（空）'}</div>
      </div>

      {phrase.alternatives && phrase.alternatives.length > 1 && (
        <div className="card-box">
          <strong>此字詞其他字典讀音（點擊即選用）：</strong>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {phrase.alternatives.map((alt) => (
              <button
                key={alt}
                type="button"
                className="btn"
                onClick={() => setBrailleAscii(unicodeBrailleToAscii(alt, false))}
              >
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 16 }}>{alt}</span>
                <span>({unicodeBrailleToAscii(alt, false)})</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {homophones.length > 0 && (
        <div className="card-box">
          <strong>同音中文字詞候選（反向轉譯校對）：</strong>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {homophones.map((c) => (
              <button
                key={c.word}
                type="button"
                className="btn"
                onClick={() => setText(c.word)}
              >
                {c.word}
              </button>
            ))}
          </div>
        </div>
      )}

      <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap' }}>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={locked}
            onChange={(e) => setLocked(e.target.checked)}
          />
          鎖定此詞元（F12：自動翻譯時不被覆蓋）
        </label>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
          <input
            type="checkbox"
            checked={saveToUserDict}
            onChange={(e) => setSaveToUserDict(e.target.checked)}
          />
          同時儲存至個人自訂詞庫（不受字表更新影響）
        </label>
      </div>
    </AccessibleModal>
  );
}

/* ==================== 2. Custom Dictionary Manager (Ctrl+F11) ==================== */

interface CustomDictModalProps {
  userEntries: CustomDictEntry[];
  docEntries: CustomDictEntry[];
  initialWord?: string;
  initialBraille?: string;
  onSaveUserEntries: (entries: CustomDictEntry[]) => void;
  onSaveDocEntries: (entries: CustomDictEntry[]) => void;
  onClose: () => void;
}

export function CustomDictModal({
  userEntries,
  docEntries,
  initialWord = '',
  initialBraille = '',
  onSaveUserEntries,
  onSaveDocEntries,
  onClose,
}: CustomDictModalProps) {
  const [scope, setScope] = useState<'user' | 'doc'>('user');
  const [word, setWord] = useState(initialWord);
  const [braille, setBraille] = useState(initialBraille);
  const [note, setNote] = useState('');

  const list = scope === 'user' ? userEntries : docEntries;
  const saveList = scope === 'user' ? onSaveUserEntries : onSaveDocEntries;

  const handleAdd = () => {
    const w = word.trim();
    const b = braille.trim();
    if (!w || !b) return;
    const next = [{ word: w, braille: b, note: note.trim() || undefined }, ...list.filter((e) => e.word !== w)];
    saveList(next);
    setWord('');
    setBraille('');
    setNote('');
  };

  const handleExportJson = async () => {
    const bytes = new TextEncoder().encode(JSON.stringify(list, null, 2));
    const fileName =
      scope === 'user' ? 'dimsum-user-custom-dict.json' : 'dimsum-doc-custom-dict.json';
    try {
      await saveBytesFile(bytes, fileName, 'application/json', '自訂詞庫檔 (.json)', ['json']);
    } catch {
      // ignore cancelled/failed export
    }
  };

  return (
    <AccessibleModal
      title="自訂詞庫管理（Ctrl+F11）"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={handleExportJson}>
            匯出 JSON
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            完成
          </button>
        </>
      }
    >
      <div className="row-between">
        <div role="tablist" aria-label="詞庫範圍" style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'user'}
            className={`btn ${scope === 'user' ? 'btn-primary' : ''}`}
            onClick={() => setScope('user')}
          >
            個人永久詞庫（{userEntries.length}）
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={scope === 'doc'}
            className={`btn ${scope === 'doc' ? 'btn-primary' : ''}`}
            onClick={() => setScope('doc')}
          >
            本文件內嵌詞庫（{docEntries.length}）
          </button>
        </div>
        <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          優先順序：本文件詞庫 &gt; 個人永久詞庫 &gt; 點心主字庫（字表更新絕不覆蓋自訂詞庫）
        </span>
      </div>

      <div className="card-box">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="cd-word">字詞（例：廣東話）</label>
            <input id="cd-word" value={word} onChange={(e) => setWord(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="cd-brl">點字（逐字空格分隔 NABCC 或 Unicode 點字，例：q;a t8 wba）</label>
            <input
              id="cd-brl"
              value={braille}
              onChange={(e) => setBraille(e.target.value)}
              style={{ fontFamily: 'var(--font-mono)' }}
            />
          </div>
          <div className="field">
            <label htmlFor="cd-note">備註（選填）</label>
            <input id="cd-note" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div>
          <button type="button" className="btn btn-primary" onClick={handleAdd}>
            ＋ 新增／更新詞條
          </button>
        </div>
      </div>

      {list.length === 0 ? (
        <p style={{ color: 'var(--text-muted)', margin: 0 }}>目前尚未加入任何自訂詞條。</p>
      ) : (
        <table className="data-table">
          <thead>
            <tr>
              <th>字詞</th>
              <th>點字編碼</th>
              <th>點字預覽</th>
              <th>備註</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {list.map((entry, idx) => (
              <tr key={`${entry.word}-${idx}`}>
                <td>{entry.word}</td>
                <td style={{ fontFamily: 'var(--font-mono)' }}>{entry.braille}</td>
                <td style={{ fontFamily: 'var(--font-mono)', fontSize: 18 }}>
                  {asciiToUnicodeBraille(entry.braille.replace(/\s+/g, ''))}
                </td>
                <td>{entry.note ?? ''}</td>
                <td>
                  <button
                    type="button"
                    className="btn"
                    onClick={() => saveList(list.filter((_, i) => i !== idx))}
                  >
                    刪除
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </AccessibleModal>
  );
}

/* ==================== 3. Find & Replace (Ctrl+F / Ctrl+H) ==================== */

interface FindReplaceModalProps {
  initialQuery: string;
  initialReplace: string;
  showReplace: boolean;
  targetPane: 'text' | 'braille';
  onFindNext: (query: string, target: 'text' | 'braille') => void;
  onReplaceOne: (query: string, replaceWith: string, target: 'text' | 'braille') => void;
  onReplaceAll: (query: string, replaceWith: string, target: 'text' | 'braille') => void;
  onClose: () => void;
}

export function FindReplaceModal({
  initialQuery,
  initialReplace,
  showReplace,
  targetPane,
  onFindNext,
  onReplaceOne,
  onReplaceAll,
  onClose,
}: FindReplaceModalProps) {
  const [query, setQuery] = useState(initialQuery);
  const [replaceWith, setReplaceWith] = useState(initialReplace);
  const [target, setTarget] = useState<'text' | 'braille'>(targetPane);

  return (
    <AccessibleModal
      title={showReplace ? '尋找與取代（Ctrl+H）' : '尋找（Ctrl+F）'}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={() => onFindNext(query, target)}>
            尋找下一個（F3）
          </button>
          {showReplace && (
            <>
              <button
                type="button"
                className="btn"
                onClick={() => onReplaceOne(query, replaceWith, target)}
              >
                取代
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onReplaceAll(query, replaceWith, target)}
              >
                全部取代（F4）
              </button>
            </>
          )}
          <button type="button" className="btn" onClick={onClose}>
            關閉
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor="fr-target">搜尋區域</label>
        <select
          id="fr-target"
          value={target}
          onChange={(e) => setTarget(e.target.value as 'text' | 'braille')}
        >
          <option value="text">文字編輯區</option>
          <option value="braille">點字編輯區</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="fr-query">尋找內容</label>
        <input
          id="fr-query"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              onFindNext(query, target);
            }
          }}
        />
      </div>
      {showReplace && (
        <div className="field">
          <label htmlFor="fr-replace">取代為</label>
          <input
            id="fr-replace"
            value={replaceWith}
            onChange={(e) => setReplaceWith(e.target.value)}
          />
        </div>
      )}
    </AccessibleModal>
  );
}

/* ==================== 4. Go To Page / Line / Column (Ctrl+G) ==================== */

interface GoToModalProps {
  totalPages: number;
  currentPage: number;
  onGoTo: (page: number, line: number, col: number) => void;
  onClose: () => void;
}

export function GoToModal({ totalPages, currentPage, onGoTo, onClose }: GoToModalProps) {
  const [page, setPage] = useState(currentPage);
  const [line, setLine] = useState(1);
  const [col, setCol] = useState(1);

  return (
    <AccessibleModal
      title="跳頁（Ctrl+G）"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onGoTo(page, line, col);
              onClose();
            }}
          >
            前往
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="field">
          <label htmlFor="gt-page">頁數（1 – {totalPages}）</label>
          <input
            id="gt-page"
            type="number"
            min={1}
            max={Math.max(1, totalPages)}
            value={page}
            onChange={(e) => setPage(Math.max(1, parseInt(e.target.value, 10) || 1))}
          />
        </div>
        <div className="field">
          <label htmlFor="gt-line">行數</label>
          <input
            id="gt-line"
            type="number"
            min={1}
            value={line}
            onChange={(e) => setLine(Math.max(1, parseInt(e.target.value, 10) || 1))}
          />
        </div>
        <div className="field">
          <label htmlFor="gt-col">欄／格數</label>
          <input
            id="gt-col"
            type="number"
            min={1}
            value={col}
            onChange={(e) => setCol(Math.max(1, parseInt(e.target.value, 10) || 1))}
          />
        </div>
      </div>
    </AccessibleModal>
  );
}

/* ==================== 5. Page Layout Settings ==================== */

interface LayoutModalProps {
  layout: PageLayout;
  onSave: (layout: PageLayout) => void;
  onClose: () => void;
}

export function LayoutModal({ layout, onSave, onClose }: LayoutModalProps) {
  const [draft, setDraft] = useState<PageLayout>({ ...layout });

  return (
    <AccessibleModal
      title="點字頁面與排版設定"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              onSave(draft);
              onClose();
            }}
          >
            儲存版面設定
          </button>
        </>
      }
    >
      <div className="form-grid">
        <div className="field">
          <label htmlFor="ly-width">每行格數（常見：40 或 32）</label>
          <input
            id="ly-width"
            type="number"
            min={16}
            max={80}
            value={draft.width}
            onChange={(e) =>
              setDraft({ ...draft, width: Math.min(80, Math.max(16, parseInt(e.target.value, 10) || 40)) })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ly-height">每頁行數（常見：26 或 25）</label>
          <input
            id="ly-height"
            type="number"
            min={8}
            max={50}
            value={draft.height}
            onChange={(e) =>
              setDraft({ ...draft, height: Math.min(50, Math.max(8, parseInt(e.target.value, 10) || 26)) })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ly-indent">預設首行縮排格數（常見：2）</label>
          <input
            id="ly-indent"
            type="number"
            min={0}
            max={16}
            value={draft.defaultIndent}
            onChange={(e) =>
              setDraft({ ...draft, defaultIndent: Math.min(16, Math.max(0, parseInt(e.target.value, 10) || 0)) })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ly-hang">預設段點（懸掛）縮排格數</label>
          <input
            id="ly-hang"
            type="number"
            min={0}
            max={16}
            value={draft.defaultHangingIndent}
            onChange={(e) =>
              setDraft({
                ...draft,
                defaultHangingIndent: Math.min(16, Math.max(0, parseInt(e.target.value, 10) || 0)),
              })
            }
          />
        </div>
        <div className="field">
          <label htmlFor="ly-pgpos">頁碼位置</label>
          <select
            id="ly-pgpos"
            value={draft.pageNumberPosition}
            onChange={(e) => {
              const pos = e.target.value as PageLayout['pageNumberPosition'];
              setDraft({
                ...draft,
                pageNumberPosition: pos,
                showPageNumbers: pos !== 'none',
                headerRight: pos === 'top-right' ? '$page' : '',
                footerRight: pos === 'bottom-right' ? '$page' : '',
              });
            }}
          >
            <option value="top-right">頁首右上角（預設）</option>
            <option value="bottom-right">頁尾右下角</option>
            <option value="none">不顯示頁碼</option>
          </select>
        </div>
      </div>

      <div className="form-grid">
        <div className="field">
          <label htmlFor="ly-hl">頁首左側（可用 $page 插入頁碼）</label>
          <input
            id="ly-hl"
            value={draft.headerLeft}
            onChange={(e) => setDraft({ ...draft, headerLeft: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="ly-hc">頁首置中</label>
          <input
            id="ly-hc"
            value={draft.headerCenter}
            onChange={(e) => setDraft({ ...draft, headerCenter: e.target.value })}
          />
        </div>
        <div className="field">
          <label htmlFor="ly-hr">頁首右側</label>
          <input
            id="ly-hr"
            value={draft.headerRight}
            onChange={(e) => setDraft({ ...draft, headerRight: e.target.value })}
          />
        </div>
      </div>
    </AccessibleModal>
  );
}

/* ==================== 5b. Export Braille Modal ==================== */

export interface ExportBrailleModalProps {
  layout: PageLayout;
  initialFormat: BrailleExportFormat;
  initialEncoding: BrailleExportEncoding;
  onExport: (opts: { format: BrailleExportFormat; encoding: BrailleExportEncoding }) => void;
  onClose: () => void;
}

export function ExportBrailleModal({
  layout,
  initialFormat,
  initialEncoding,
  onExport,
  onClose,
}: ExportBrailleModalProps) {
  const [format, setFormat] = useState<BrailleExportFormat>(initialFormat);
  const [encoding, setEncoding] = useState<BrailleExportEncoding>(initialEncoding);

  const encodingHint =
    encoding === 'ascii-upper'
      ? '國際點字打印機、Duxbury、BrailleApp 及點字顯示器最通用的 6 點標準碼。'
      : encoding === 'ascii-lower'
        ? '以小寫字母對應 6 點點位，供偏好小寫 ASCII 的系統或字型使用。'
        : 'UTF-8 標準 6 點 Unicode 點字，適合於手機、電腦或讀屏直接閱讀，不受 8 點電腦點字大小寫影響。';

  return (
    <AccessibleModal
      title="匯出點字檔"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" form="export-braille-form" className="btn btn-primary">
            匯出 .{format}
          </button>
        </>
      }
    >
      <form
        id="export-braille-form"
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          onExport({ format, encoding });
        }}
      >
        <fieldset className="card-box export-fieldset" aria-describedby="exp-fmt-hint">
          <legend>檔案格式</legend>
          <div className="radio-group">
            <label className="radio-option">
              <input
                type="radio"
                name="braille-export-format"
                value="brf"
                checked={format === 'brf'}
                onChange={() => setFormat('brf')}
              />
              <span>已排版點字 (.brf)</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="braille-export-format"
                value="brl"
                checked={format === 'brl'}
                onChange={() => setFormat('brl')}
              />
              <span>未排版點字 (.brl)</span>
            </label>
          </div>
          <p id="exp-fmt-hint" className="hint-text">
            {format === 'brf'
              ? `依目前格式設定（每行 ${layout.width} 格、每頁 ${layout.height} 行、對齊、縮排與頁首頁尾）斷行分頁。`
              : '保留原有段落，不強制斷行或加入頁碼分頁。'}
          </p>
        </fieldset>

        <fieldset className="card-box export-fieldset" aria-describedby="exp-enc-hint">
          <legend>點字編碼</legend>
          <div className="radio-group">
            <label className="radio-option">
              <input
                type="radio"
                name="braille-export-encoding"
                value="ascii-upper"
                checked={encoding === 'ascii-upper'}
                onChange={() => setEncoding('ascii-upper')}
              />
              <span>ASCII 點字碼（大寫，標準 BRF）</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="braille-export-encoding"
                value="ascii-lower"
                checked={encoding === 'ascii-lower'}
                onChange={() => setEncoding('ascii-lower')}
              />
              <span>ASCII 點字碼（小寫）</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="braille-export-encoding"
                value="unicode"
                checked={encoding === 'unicode'}
                onChange={() => setEncoding('unicode')}
              />
              <span>Unicode 點字</span>
            </label>
          </div>
          <p id="exp-enc-hint" className="hint-text">
            {encodingHint}
          </p>
        </fieldset>
      </form>
    </AccessibleModal>
  );
}

/* ==================== 5c. Insert External File into Current Project (Ctrl+I) ==================== */

export interface InsertFileModalProps {
  filename: string;
  summary: string;
  cursorLocationLabel: string;
  cursorInsertIndex: number;
  isTargetDocEmpty: boolean;
  willEnableMathExamMode: boolean;
  onConfirm: (opts: { position: InsertFilePosition; pageBreakBefore: boolean }) => void;
  onClose: () => void;
}

export function InsertFileModal({
  filename,
  summary,
  cursorLocationLabel,
  cursorInsertIndex,
  isTargetDocEmpty,
  willEnableMathExamMode,
  onConfirm,
  onClose,
}: InsertFileModalProps) {
  const [position, setPosition] = useState<InsertFilePosition>('cursor');
  const [pageBreakBefore, setPageBreakBefore] = useState(false);

  const willBeAtDocStart =
    isTargetDocEmpty || position === 'start' || (position === 'cursor' && cursorInsertIndex === 0);

  return (
    <AccessibleModal
      title="插入檔案至目前文件"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onClose}>
            取消
          </button>
          <button type="submit" form="insert-file-form" className="btn btn-primary">
            確認插入
          </button>
        </>
      }
    >
      <form
        id="insert-file-form"
        style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        onSubmit={(e) => {
          e.preventDefault();
          onConfirm({
            position,
            pageBreakBefore: willBeAtDocStart ? false : pageBreakBefore,
          });
        }}
      >
        <div className="card-box" style={{ padding: '10px 12px' }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>已選擇檔案：{filename}</div>
          <div className="hint-text" style={{ margin: 0 }}>
            {summary}
          </div>
          {willEnableMathExamMode && (
            <div className="hint-text" style={{ marginTop: 6, fontWeight: 600 }}>
              偵測到數學算式或方程式，確認插入後將自動為本專案開啟「數學試卷（算式優先）」模式。
            </div>
          )}
        </div>

        <fieldset className="card-box export-fieldset" aria-describedby="insert-pos-hint">
          <legend>插入位置</legend>
          <div className="radio-group">
            <label className="radio-option">
              <input
                type="radio"
                name="insert-file-position"
                value="cursor"
                checked={position === 'cursor'}
                onChange={() => setPosition('cursor')}
              />
              <span>目前游標位置（{cursorLocationLabel}）</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="insert-file-position"
                value="start"
                checked={position === 'start'}
                onChange={() => setPosition('start')}
              />
              <span>文件最開頭（第 1 段之前）</span>
            </label>
            <label className="radio-option">
              <input
                type="radio"
                name="insert-file-position"
                value="end"
                checked={position === 'end'}
                onChange={() => setPosition('end')}
              />
              <span>文件最尾端（最後一段之後）</span>
            </label>
          </div>
          <p id="insert-pos-hint" className="hint-text">
            插入後會保留原專案檔名、40×26 版面設定與已校對的段落，並支援復原（Ctrl+Z / Cmd+Z）。
          </p>
        </fieldset>

        <div className="card-box" style={{ padding: '10px 12px' }}>
          <label className="checkbox-label" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={!willBeAtDocStart && pageBreakBefore}
              disabled={willBeAtDocStart}
              onChange={(e) => setPageBreakBefore(e.target.checked)}
            />
            <span>插入內容前自動換頁（於插入首段設定段前分頁）</span>
          </label>
          {willBeAtDocStart && (
            <p className="hint-text" style={{ marginTop: 6, marginBottom: 0 }}>
              將插入於文件最開頭，無須於內容前換頁。
            </p>
          )}
        </div>
      </form>
    </AccessibleModal>
  );
}

/* ==================== 6. Print Preview & Embosser RAW Print (Ctrl+P) ==================== */

interface PrintPreviewModalProps {
  doc: BxbDocument;
  onExportBrf: () => void;
  onAnnounce: (msg: string) => void;
  onClose: () => void;
}

export function PrintPreviewModal({
  doc,
  onExportBrf,
  onAnnounce,
  onClose,
}: PrintPreviewModalProps) {
  const { pages } = formatDocument(doc);
  const [pageIdx, setPageIdx] = useState(0);
  const [viewMode, setViewMode] = useState<'unicode' | 'ascii' | 'dual'>('unicode');
  const [printers, setPrinters] = useState<PrinterInfo[]>([]);
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [printing, setPrinting] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');

  const desktop = isTauriDesktop();

  useEffect(() => {
    if (!desktop) return;
    listSystemPrinters()
      .then((list) => {
        setPrinters(list);
        const def = list.find((p) => p.isDefault) ?? list[0];
        if (def) setSelectedPrinter(def.name);
      })
      .catch((err) => setStatusMsg(`無法取得打印機清單：${String(err)}`));
  }, [desktop]);

  const currentPage = pages[Math.min(pageIdx, pages.length - 1)]!;

  const handleDirectRawPrint = async () => {
    if (!selectedPrinter) return;
    setPrinting(true);
    setStatusMsg('');
    try {
      const brfStr = formatDocumentToBrf(doc, { uppercase: true, lineEnding: '\r\n', useFormFeed: true });
      const bytes = new TextEncoder().encode(brfStr);
      await sendRawToEmbosser(selectedPrinter, doc.metadata.title || '點心點譯文件', bytes);
      const msg = `已傳送 ${pages.length} 頁點字至打印機「${selectedPrinter}」`;
      setStatusMsg(msg);
      onAnnounce(msg);
    } catch (err) {
      const msg = `點字機列印失敗：${err instanceof Error ? err.message : String(err)}`;
      setStatusMsg(msg);
      onAnnounce(msg);
    } finally {
      setPrinting(false);
    }
  };

  return (
    <AccessibleModal
      title={`列印預覽與點字列印（共 ${pages.length} 頁，${doc.layout.width} 格 × ${doc.layout.height} 行）`}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onExportBrf}>
            匯出格式化點字 (.brf)
          </button>
          <button type="button" className="btn" onClick={() => window.print()}>
            系統一般列印
          </button>
          {desktop && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={!selectedPrinter || printing}
              onClick={handleDirectRawPrint}
            >
              {printing ? '傳送中…' : '直接傳送 RAW 至點字打印機'}
            </button>
          )}
          <button type="button" className="btn" onClick={onClose}>
            關閉
          </button>
        </>
      }
    >
      <div className="row-between">
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <button
            type="button"
            className="btn"
            disabled={pageIdx <= 0}
            onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
          >
            ◀ 上一頁
          </button>
          <span aria-live="polite" style={{ fontWeight: 700 }}>
            第 {pageIdx + 1} / {pages.length} 頁
          </span>
          <button
            type="button"
            className="btn"
            disabled={pageIdx >= pages.length - 1}
            onClick={() => setPageIdx((p) => Math.min(pages.length - 1, p + 1))}
          >
            下一頁 ▶
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          <button
            type="button"
            className={`btn ${viewMode === 'unicode' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('unicode')}
          >
            Unicode 點字
          </button>
          <button
            type="button"
            className={`btn ${viewMode === 'ascii' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('ascii')}
          >
            BRF ASCII 碼
          </button>
          <button
            type="button"
            className={`btn ${viewMode === 'dual' ? 'btn-primary' : ''}`}
            onClick={() => setViewMode('dual')}
          >
            雙視對照
          </button>
        </div>
      </div>

      {desktop ? (
        <div className="card-box">
          <div className="field">
            <label htmlFor="embosser-select">選擇點字打印機（RAW 直印）</label>
            <select
              id="embosser-select"
              value={selectedPrinter}
              onChange={(e) => setSelectedPrinter(e.target.value)}
            >
              {printers.length === 0 && <option value="">（未偵測到打印機）</option>}
              {printers.map((p) => (
                <option key={p.name} value={p.name}>
                  {p.name} {p.isDefault ? '（預設）' : ''}
                </option>
              ))}
            </select>
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
            支援 Index Basic-D、Juliet Pro、Braillo 等 RAW 點字打印機；亦可按下方「匯出格式化點字 (.brf)」交給 Index BrailleApp 或 Duxbury 列印。
          </span>
        </div>
      ) : (
        <div className="card-box">
          <span style={{ fontSize: 13 }}>
            網頁版請按「匯出格式化點字 (.brf)」交給 Index BrailleApp / Duxbury 列印；如需直接傳送 RAW 至 USB／網絡點字打印機，請使用 Windows / macOS 桌面版。
          </span>
        </div>
      )}

      {statusMsg && (
        <div className="card-box" role="status" aria-live="polite">
          {statusMsg}
        </div>
      )}

      <div className="preview-page-box" tabIndex={0} aria-label={`第 ${pageIdx + 1} 頁點字預覽`}>
        {currentPage.lines
          .map((line, i) => {
            const num = String(i + 1).padStart(2, ' ');
            if (viewMode === 'ascii') {
              return `${num}| ${unicodeBrailleToAscii(line.braille, true)}`;
            }
            if (viewMode === 'dual') {
              return `${num}| ${line.braille}\n   ${line.printPreview}`;
            }
            return `${num}| ${line.braille}`;
          })
          .join('\n')}
      </div>
    </AccessibleModal>
  );
}

/* ==================== 7. Modular Table & App Update Center ==================== */

interface UpdatesModalProps {
  versions: InstalledTableVersions;
  liblouisWasmVersion: string;
  mathCatVersion?: string;
  initialTableCheck?: TableUpdateCheckResult | null;
  initialManifestUrl?: string | null;
  initialAppUpdate?: DesktopAppUpdateInfo | null;
  onCheckTables: () => Promise<{ check: TableUpdateCheckResult; manifestUrl: string }>;
  onAppUpdateChecked?: (info: DesktopAppUpdateInfo) => void;
  onApplyTableUpdate: (kind: TableKind) => Promise<void>;
  onSwitchTableToArchive: (
    kind: TableKind,
    entry: TableArchiveEntry,
    manifestUrl: string,
    pin: boolean,
  ) => Promise<void>;
  onSwitchTableToBundled: (kind: TableKind, pin: boolean) => Promise<void>;
  onRollbackTableToPrevious: (kind: TableKind) => Promise<void>;
  onToggleTablePin: (kind: TableKind, pinned: boolean) => void;
  onRollbackTables: () => Promise<void>;
  onClose: () => void;
}

export function UpdatesModal({
  versions,
  liblouisWasmVersion,
  mathCatVersion,
  initialTableCheck = null,
  initialManifestUrl = null,
  initialAppUpdate = null,
  onCheckTables,
  onAppUpdateChecked,
  onApplyTableUpdate,
  onSwitchTableToArchive,
  onSwitchTableToBundled,
  onRollbackTableToPrevious,
  onToggleTablePin,
  onRollbackTables,
  onClose,
}: UpdatesModalProps) {
  const desktop = isTauriDesktop();
  const [checking, setChecking] = useState(false);
  const [updatingKind, setUpdatingKind] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<TableUpdateCheckResult | null>(initialTableCheck);
  const [manifestUrl, setManifestUrl] = useState<string | null>(initialManifestUrl);
  const [appUpdate, setAppUpdate] = useState<DesktopAppUpdateInfo | null>(initialAppUpdate);
  const [message, setMessage] = useState('');
  const [selectedCantoTarget, setSelectedCantoTarget] = useState<string>('__bundled__');
  const [selectedEnTarget, setSelectedEnTarget] = useState<string>('__bundled__');

  const cantoAvailableVersions = checkResult
    ? listAvailableTableVersions(checkResult.remoteManifest.cantonese)
    : [];
  const enAvailableVersions = checkResult
    ? listAvailableTableVersions(checkResult.remoteManifest.english)
    : [];

  useEffect(() => {
    if (cantoAvailableVersions.length > 0) {
      const curMatch = cantoAvailableVersions.find((v) => v.version === versions.cantoneseVersion);
      setSelectedCantoTarget(
        versions.cantoneseSource === 'bundled'
          ? '__bundled__'
          : curMatch
            ? `archive:${curMatch.version}`
            : `archive:${cantoAvailableVersions[0]!.version}`,
      );
    } else {
      setSelectedCantoTarget('__bundled__');
    }
  }, [checkResult, versions.cantoneseVersion, versions.cantoneseSource]);

  useEffect(() => {
    if (enAvailableVersions.length > 0) {
      const curMatch = enAvailableVersions.find((v) => v.version === versions.englishVersion);
      setSelectedEnTarget(
        versions.englishSource === 'bundled'
          ? '__bundled__'
          : curMatch
            ? `archive:${curMatch.version}`
            : `archive:${enAvailableVersions[0]!.version}`,
      );
    } else {
      setSelectedEnTarget('__bundled__');
    }
  }, [checkResult, versions.englishVersion, versions.englishSource]);

  const handleCheckAll = async () => {
    setChecking(true);
    setMessage('');
    try {
      const [tableSettled, appSettled] = await Promise.allSettled([
        onCheckTables(),
        desktop ? checkDesktopAppUpdate() : Promise.resolve(null),
      ]);

      const tableRes = tableSettled.status === 'fulfilled' ? tableSettled.value : null;
      const appRes = appSettled.status === 'fulfilled' ? appSettled.value : null;
      if (tableRes) {
        setCheckResult(tableRes.check);
        setManifestUrl(tableRes.manifestUrl);
      }
      if (appRes) {
        setAppUpdate(appRes);
        onAppUpdateChecked?.(appRes);
      }

      if (!tableRes && !appRes) {
        const reason =
          tableSettled.status === 'rejected'
            ? tableSettled.reason
            : appSettled.status === 'rejected'
              ? appSettled.reason
              : '無法連線至更新伺服器';
        setMessage(`檢查更新失敗：${reason instanceof Error ? reason.message : String(reason)}`);
        return;
      }

      const anyTable = Boolean(
        tableRes?.check.cantoneseUpdateAvailable || tableRes?.check.englishUpdateAvailable,
      );
      const anyApp = Boolean(appRes?.available);

      if (!anyTable && !anyApp) {
        setMessage(desktop ? '中英文點字表與主程式目前均為最新版本。' : '所有中英文點字表目前均為最新版本。');
      } else if (anyApp && anyTable) {
        setMessage(`已偵測到主程式新版 v${appRes?.latestVersion} 及字表更新，請選擇需要更新的項目。`);
      } else if (anyApp) {
        setMessage(`已偵測到主程式新版 v${appRes?.latestVersion}（中英文點字表已是最新），可按下方按鈕下載安裝。`);
      } else {
        setMessage('已偵測到可用字表更新，您可檢視變更摘要後再決定是否更新或切換版本。');
      }
    } finally {
      setChecking(false);
    }
  };

  const handleUpdateTable = async (kind: TableKind) => {
    setUpdatingKind(kind);
    setMessage('');
    try {
      await onApplyTableUpdate(kind);
      setMessage(
        kind === 'cantonese'
          ? '點心粵語點字字庫已完成更新並即時生效（舊版已自動備份，可隨時退回）！'
          : '官方 liblouis 英文點字表已完成更新並即時生效（舊版已自動備份，可隨時退回）！',
      );
      const res = await onCheckTables();
      setCheckResult(res.check);
      setManifestUrl(res.manifestUrl);
    } catch (err) {
      setMessage(`更新失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdatingKind(null);
    }
  };

  const handleSwitchVersion = async (kind: TableKind) => {
    const selected = kind === 'cantonese' ? selectedCantoTarget : selectedEnTarget;
    const label = kind === 'cantonese' ? '點心粵語點字字庫' : '官方 liblouis 英文點字表';
    setUpdatingKind(`switch-${kind}`);
    setMessage('');
    try {
      if (selected === '__bundled__') {
        await onSwitchTableToBundled(kind, true);
        setMessage(`已將${label}切換並固定為隨程式內建版本（不影響另一張字表）。`);
      } else if (selected.startsWith('archive:')) {
        const targetVer = selected.slice('archive:'.length);
        const list = kind === 'cantonese' ? cantoAvailableVersions : enAvailableVersions;
        const entry = list.find((item) => item.version === targetVer);
        if (!entry || !manifestUrl) {
          throw new Error('請先按「立即檢查更新」載入雲端版本清單');
        }
        const latestVer =
          kind === 'cantonese'
            ? checkResult?.latestCantoneseVersion
            : checkResult?.latestEnglishVersion;
        const isOlder = Boolean(latestVer && compareVersions(entry.version, latestVer) < 0);
        await onSwitchTableToArchive(kind, entry, manifestUrl, isOlder);
        setMessage(
          isOlder
            ? `已將${label}切換至歷史版本 v${entry.version} 並自動固定（重新開啟不會被自動覆蓋）。`
            : `已將${label}切換至 v${entry.version} 並即時生效。`,
        );
      }
      try {
        const res = await onCheckTables();
        setCheckResult(res.check);
        setManifestUrl(res.manifestUrl);
      } catch {
        // Offline switch to bundled still succeeded
      }
    } catch (err) {
      setMessage(`切換版本失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdatingKind(null);
    }
  };

  const handleRollbackPrevious = async (kind: TableKind) => {
    const label = kind === 'cantonese' ? '點心粵語點字字庫' : '官方 liblouis 英文點字表';
    setUpdatingKind(`prev-${kind}`);
    setMessage('');
    try {
      await onRollbackTableToPrevious(kind);
      setMessage(`已離線將${label}退回上一版本並固定此版本（不影響另一張字表與個人自訂詞庫）。`);
    } catch (err) {
      setMessage(`退回上一版失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdatingKind(null);
    }
  };

  const handleRollbackAll = async () => {
    setUpdatingKind('rollback');
    setMessage('');
    try {
      await onRollbackTables();
      setMessage('已將中英文點字表全部還原至隨程式內建版本並取消固定（您的個人自訂詞庫已完整保留）。');
    } catch (err) {
      setMessage(`還原失敗：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setUpdatingKind(null);
    }
  };

  const renderTableCard = (kind: TableKind, indexLabel: string, title: string) => {
    const isCanto = kind === 'cantonese';
    const currentVersion = isCanto ? versions.cantoneseVersion : versions.englishVersion;
    const bundledVersion =
      (isCanto ? versions.bundledCantoneseVersion : versions.bundledEnglishVersion) ?? currentVersion;
    const source = isCanto ? versions.cantoneseSource : versions.englishSource;
    const pinned = Boolean(isCanto ? versions.cantonesePinned : versions.englishPinned);
    const prevVersion = isCanto ? versions.previousCantoneseVersion : versions.previousEnglishVersion;
    const currentNotes = isCanto ? versions.cantoneseNotes : versions.englishNotes;
    const remoteEntry = checkResult
      ? isCanto
        ? checkResult.remoteManifest.cantonese
        : checkResult.remoteManifest.english
      : null;
    const updateAvailable = checkResult
      ? isCanto
        ? checkResult.cantoneseUpdateAvailable
        : checkResult.englishUpdateAvailable
      : false;
    const availableVersions = isCanto ? cantoAvailableVersions : enAvailableVersions;
    const selectedTarget = isCanto ? selectedCantoTarget : selectedEnTarget;
    const setSelectedTarget = isCanto ? setSelectedCantoTarget : setSelectedEnTarget;
    const canRollbackPrev = Boolean(prevVersion && prevVersion !== currentVersion);

    return (
      <div className="card-box">
        <div className="row-between" style={{ alignItems: 'flex-start', gap: 12 }}>
          <div style={{ flex: 1 }}>
            <strong>
              {indexLabel}. {title}
            </strong>
            <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
              目前版本：v{currentVersion}
              {!isCanto && `（WASM 引擎 v${liblouisWasmVersion}）`}・來源：
              {source === 'cached' ? '本機快取' : '隨程式內建'}
              {pinned ? ' ・ 已固定此版本' : ''}
              {remoteEntry ? ` ・ 遠端最新：v${remoteEntry.version}` : ''}
            </div>
            {currentNotes && (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', marginTop: 4 }}>
                目前版本說明：{currentNotes}
              </div>
            )}
            {remoteEntry &&
              remoteEntry.notes &&
              (updateAvailable || remoteEntry.notes !== currentNotes) && (
                <div style={{ fontSize: 12.5, marginTop: 4 }}>
                  <strong>遠端新版 v{remoteEntry.version} 變更摘要：</strong>
                  {remoteEntry.notes}
                </div>
              )}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={updatingKind !== null || (checkResult !== null && !updateAvailable)}
            onClick={() => void handleUpdateTable(kind)}
          >
            {updatingKind === kind
              ? '更新中…'
              : isCanto
                ? '更新粵語字庫'
                : '更新英文點字表'}
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 8,
            marginTop: 10,
            paddingTop: 8,
            borderTop: '1px solid var(--border-color)',
          }}
        >
          <label htmlFor={`table-ver-${kind}`} style={{ fontSize: 13 }}>
            版本切換：
          </label>
          <select
            id={`table-ver-${kind}`}
            aria-label={`${title}版本切換`}
            value={selectedTarget}
            disabled={updatingKind !== null}
            onChange={(e) => setSelectedTarget(e.target.value)}
            style={{ fontSize: 13, maxWidth: 280 }}
          >
            <option value="__bundled__">隨程式內建（v{bundledVersion}）</option>
            {availableVersions.map((item) => (
              <option key={item.version} value={`archive:${item.version}`}>
                v{item.version}
                {remoteEntry && item.version === remoteEntry.version ? '（雲端最新）' : '（歷史歸檔）'}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={updatingKind !== null}
            onClick={() => void handleSwitchVersion(kind)}
          >
            {updatingKind === `switch-${kind}` ? '切換中…' : '切換至此版本'}
          </button>
          {canRollbackPrev && (
            <button
              type="button"
              className="btn"
              disabled={updatingKind !== null}
              onClick={() => void handleRollbackPrevious(kind)}
            >
              {updatingKind === `prev-${kind}` ? '退回中…' : `退回上一版 (v${prevVersion})`}
            </button>
          )}
        </div>

        <div style={{ marginTop: 8 }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 13,
              cursor: 'pointer',
            }}
          >
            <input
              type="checkbox"
              checked={pinned}
              disabled={updatingKind !== null}
              onChange={(e) => {
                const nextPinned = e.target.checked;
                onToggleTablePin(kind, nextPinned);
                setMessage(
                  nextPinned
                    ? `已固定${title}於 v${currentVersion}（${
                        desktop ? '啟動時不會主動提醒此字表更新' : '重新開啟網頁不會自動覆蓋'
                      }）。`
                    : `已取消固定${title}（恢復正常更新檢查）。`,
                );
              }}
            />
            <span>
              {desktop
                ? '固定目前版本（啟動時不主動提醒此字表更新）'
                : '固定目前版本（暫停此字表背景自動更新）'}
            </span>
          </label>
        </div>
      </div>
    );
  };

  return (
    <AccessibleModal
      title="字表與程式更新中心"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" disabled={updatingKind !== null} onClick={handleRollbackAll}>
            全部還原至內建字表
          </button>
          <button type="button" className="btn btn-primary" disabled={checking} onClick={handleCheckAll}>
            {checking ? '檢查中…' : '立即檢查更新'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            關閉
          </button>
        </>
      }
    >
      <div className="card-box">
        <strong>更新與退版保護說明：</strong>
        {desktop ? (
          <span>
            目前為<strong>桌面版（v{APP_VERSION}）</strong>：點心粵語字庫、官方 liblouis 英文點字表及主程式皆<strong>不會強制自動覆蓋</strong>。兩張字表皆可獨立更新、固定版本、切換歷史歸檔或離線退回上一版；已存檔的 <code>.bxb</code> 內容與個人自訂詞庫永遠保留。
          </span>
        ) : (
          <span>
            目前為<strong>網頁版（PWA v{APP_VERSION}）</strong>：未固定的字表會於啟動時背景檢查並經 SHA-256 校驗安全更新。若您暫時習慣舊版點法，可對個別字表勾選「固定目前版本」、切換回歷史歸檔或退回上一版。
          </span>
        )}
      </div>

      {message && (
        <div className="card-box" role="status" aria-live="polite">
          {message}
        </div>
      )}

      {renderTableCard('cantonese', '1', '點心粵語點字字庫（中文）')}
      {renderTableCard('english', '2', '官方 liblouis 英文及電腦點字表（UEB / US / Comp6 / Comp8）')}

      <div className="card-box" style={{ fontSize: 13, color: 'var(--text-muted)' }}>
        <strong>UEB 數學點字引擎（DAISY MathCAT v{mathCatVersion || '0.7.8'}）：</strong>
        數學規則隨主程式版本經香港試卷測試後統一發佈；如僅需調整個別粵語詞組點法，可隨時使用「管理自訂詞庫（Ctrl+F11）」（最高優先級，永不被字表更新覆蓋）。
      </div>

      {desktop && (
        <div className="card-box">
          <div className="row-between">
            <div>
              <strong>3. 點心點譯工具主程式（Windows / macOS）</strong>
              <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                目前版本：v{APP_VERSION}
                {appUpdate
                  ? appUpdate.available
                    ? ` ・ 發現新版：v${appUpdate.latestVersion}`
                    : ' ・ 已是最新版本'
                  : ' ・ 請按「立即檢查更新」查詢'}
              </div>
            </div>
            {appUpdate?.available && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={async () => {
                  try {
                    await installDesktopAppUpdate();
                  } catch (err) {
                    setMessage(`程式更新失敗：${err instanceof Error ? err.message : String(err)}`);
                  }
                }}
              >
                下載並安裝新版程式
              </button>
            )}
          </div>
        </div>
      )}
    </AccessibleModal>
  );
}

/* ==================== 8. User Manual & Keyboard Shortcuts (F1) ==================== */

interface HelpModalProps {
  initialTab?: 'guide' | 'math' | 'shortcuts';
  onOpenAbout?: () => void;
  onClose: () => void;
}

export function HelpModal({ initialTab = 'guide', onOpenAbout, onClose }: HelpModalProps) {
  const mac = isMacPlatform();
  const desktop = isTauriDesktop();
  const mod = mac ? 'Cmd' : 'Ctrl';
  const alt = mac ? 'Option' : 'Alt';
  const [tab, setTab] = useState<'guide' | 'math' | 'shortcuts'>(initialTab);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  const shortcutSections: Array<{ title: string; rows: Array<[string, string]> }> = [
    {
      title: '編輯區與點字輸入模式',
      rows: [
        ['F6 / Ctrl+Tab', '切換點字編輯區 / 文字編輯區'],
        [`${alt}+4`, '廣東話點字模式（支援中英數自動混排）'],
        [`${alt}+1`, '一級美國英文點字模式 (US Grade 1)'],
        [`${alt}+2`, '二級美國英文點字模式 (US Grade 2)'],
        [mac ? 'Cmd+Shift+1' : 'Ctrl+Alt+1', '一級統一英文點字模式 (UEB Grade 1)'],
        [mac ? 'Cmd+Shift+2' : 'Ctrl+Alt+2', '二級統一英文點字模式 (UEB Grade 2)'],
        [`${alt}+3`, '電腦點字模式 (6 點)'],
        [mac ? 'Cmd+Shift+3' : 'Ctrl+Alt+3', '電腦點字模式 (8 點)'],
        [`${alt}+0`, '切換半形 / 全形英數轉換'],
        [`${alt}+5`, '開關數學試卷（算式優先）模式（支援 UEB 數學點字及貼上算式）'],
        [`${alt}+6`, '開關 Perkins 六鍵並擊輸入（F=1 D=2 S=3 J=4 K=5 L=6 Space=空格）'],
        [`${mod}+Shift+M`, '開啟 UEB 數學符號與公式插入面板'],
        ...(!mac ? [['Alt / F10 / Alt+F', '開啟系統原生功能表列（檔案／編輯／翻譯／格式／工具與檢視／說明）'] as [string, string]] : []),
      ],
    },
    {
      title: '翻譯與校對',
      rows: [
        ['F11', '自動重新翻譯（保留已鎖定詞元）'],
        ['Shift+F11', '手動翻譯 / 切換多音字與同音詞候選'],
        [`${mod}+F11`, '加入／管理自訂詞庫（個人永久詞庫與本文件詞庫）'],
        ['F12', '鎖定／解鎖目前詞元翻譯'],
        [`${mod}+[ / ${mod}+]`, '標記手動選取起點 / 落實手動選取'],
      ],
    },
    {
      title: '排版與檔案操作',
      rows: [
        [`${mod}+N / O / S`, '開新檔案 / 開啟舊檔 (.bxb/.brt/.brf/.brl/.txt/.docx/.rtf/.tex/.md) / 儲存 .bxb'],
        [`${mod}+I`, '插入檔案至目前專案（支援 .bxb/.docx/.rtf/.tex/.md/.brf/.brl/.txt，不含 .brt）'],
        [`${mod}+Shift+S`, '另存新 .bxb 專案檔'],
        [`${mod}+P`, '列印預覽 / 點字打印機 RAW 直印 / 匯出格式化點字 (.brf)'],
        [`${mod}+L / E / R`, '段落靠左 / 置中 / 靠右對齊'],
        ['F8 / Shift+F8', '增加 / 減少首行縮排'],
        ['F7 / Shift+F7', '增加 / 減少段點（懸掛）縮排'],
        [`${mod}+Enter`, '於目前段落前插入／取消分頁'],
        [`${mod}+F / H / G`, '尋找 / 取代 / 跳至指定頁、行、欄'],
        ['F3 / F4', '尋找下一個 / 全部取代'],
        [`${mod}+Shift+U`, '開啟字表與程式更新中心（亦可由 Alt+H 說明選單開啟）'],
      ],
    },
    {
      title: '讀屏語音狀態報讀（NVDA / JAWS / VoiceOver）',
      rows: [
        [`${alt}+Shift+P`, '語音報讀目前頁碼與總頁數'],
        [`${alt}+Shift+B`, '語音報讀目前點字模式、數學試卷模式與六鍵狀態'],
        [`${alt}+Shift+W`, '語音報讀目前焦點編輯區與檔名'],
        [`${alt}+Shift+R`, '語音報讀目前段落、行與格數'],
      ],
    },
  ];

  const guideSections: Array<{ title: string; items: string[] }> = [
    {
      title: '1. 快速上手與雙視窗同步',
      items: [
        '點心點譯工具設有「點字編輯區」與「文字編輯區」，兩者即時雙向同步：在文字區輸入繁體中文、廣東話口語或英文會立即轉譯成點字；在點字區輸入點字亦會即時反譯回文字。',
        '按 F6（或 Ctrl+Tab）即可在兩個編輯區之間快速切換焦點；在 Windows 可按 Alt、F10 或 Alt+F / E / T / O / V / H 直接叫出傳統系統選單列。點字編輯區預設輸出標準 Unicode 六點點字（U+2800–U+28FF），接上點字顯示器即可直接摸讀，亦可於工具列切換為 NABCC ASCII 檢視。',
      ],
    },
    {
      title: '2. 粵語點字特色與零聲母單格字空格規則',
      items: [
        '內建 Dimsum Group 團隊反覆校對的 23.5 萬詞香港粵語點字字庫，自動分辨多音詞（如「銀行／行動／行街」、「音樂／快樂」、「方便／便宜」），並支援最新官方 liblouis 英文點字（UEB / US 1 級與 2 級、Comp6、Comp8）。',
        '凡屬零聲母第一／七聲的單格中文字（例如「安 ⠝」、「屋 ⠟」、「伊 ⠊」、「於 ⠹」等），點字輸出與列印排版均會自動於該字後方保留一個空格（⠀），方便摸讀分辨；40 格自動換行時亦絕不會將任何中文字拆斷至兩行。',
      ],
    },
    {
      title: '3. 統一英文數學點字（UEB Math）與試卷匯入',
      items: [
        '內建 DAISY MathCAT UEB 數學點字引擎（支援離線運作）。無需切換獨立純數學模式：在廣東話或英文模式下，匯入 Word (.docx) 內置方程式 (OMML)、MathType／Equation 3.0 物件、Word 上下標、Symbol 字體符號，或輸入專屬數學符號（如 ×、÷、±、≠、≤、≥、∠、△、⊥、≅、°、²、√(x)、\\frac{分子}{分母}）均會自動轉譯為 UEB 數學點字，並於中文前後自動補齊空格。',
        `按 ${alt}+5（或點擊工具列「數學試卷」按鈕）可開關「數學試卷（算式優先）」模式：開啟後純鍵盤算式（如 -2x^2 - 5x + k、7/12、log_9(x)、60 km/h）會優先按 UEB 數學規則轉譯，而常見試卷學年（2025-2026）、時間（8:30 - 10:00）、試卷編號（2022-DSE）與班別（6A 班）仍自動受保護；匯入含公式 .docx 會自動開啟，開啟純文字無公式 .docx 則自動重設為關閉。`,
        '支援 LaTeX 算式：用 $...$、$$...$$、\\(...\\)、\\[...\\] 或 \\begin{cases}...\\end{cases} 等環境包住的內容，會直接轉譯為 UEB 數學點字（支援分數、根式、上下標、積分、求和、矩陣、聯立方程、集合與希臘字母等），並且不受「數學試卷」開關影響。港元金額如 $50、HK$100 不會被誤當算式；如需強制寫成普通 $，可輸入 \\$。算式括號內暫不可夾雜中文，中文請寫在算式外面。',
        `按 ${mod}+Shift+M 可開啟「數學符號與公式插入面板」，無障礙鍵盤操作即可分類插入常用算術、分式、次方根號、幾何與希臘字母，無須死記輸入語法。`,
        '完整規則（含三種輸入途徑、港元金額保護原則、中數混排空格、實戰雙照範例表及常見問題排解），請切換至上方「數學與 LaTeX 指南」分頁查閱。',
      ],
    },
    {
      title: '4. 逐詞校對、鎖定與自訂詞庫',
      items: [
        '畫面下方的「逐詞對照列」會列出目前段落每個詞語的對應點字。選取任意詞元後按 Shift+F11 可手動修改點字或挑選同音候選字；按 F12 可鎖定該詞元，防止重新翻譯時被覆蓋。',
        `按 ${mod}+F11 可開啟「自訂詞庫」，分為「個人永久詞庫」（本機所有文件通用，永不被字表更新覆蓋）與「本文件詞庫」（隨 .bxb 專案檔一同儲存及分享）。`,
      ],
    },
    {
      title: '5. Perkins 六鍵點字輸入模式',
      items: [
        `按 ${alt}+6（或按工具列「Perkins 六鍵」按鈕）即可於一般電腦鍵盤使用六鍵並擊打點字：左手 F=1、D=2、S=3；右手 J=4、K=5、L=6；Space（空白鍵）= 輸入空格。`,
        '請先按 F6 將焦點移至「點字編輯區」，同時按下所需點位再放開即可輸入一格點字，同時即時反譯成中文或英文。',
      ],
    },
    {
      title: '6. 專案檔 .bxb 與多格式檔案匯入匯出',
      items: [
        '支援開啟 .bxb（本工具專案檔）、.brt 點字檔、Word (.docx，含 Word 方程式及 MathType 數學物件)、.rtf、LaTeX (.tex)、Markdown (.md，內含 LaTeX 算式)、點字檔 (.brf／.brl，相容 ASCII 點字碼與 Unicode 點字) 及純文字 (.txt，自動偵測 UTF-8 / UTF-16 / Big5-HKSCS)。',
        `透過「檔案(F) → 插入檔案…」（${mod}+I）可將其他 .bxb、.docx、.rtf、.tex、.md、.brf、.brl 或 .txt 檔案內容直接合併至目前專案（不支援 .brt），可選擇插於目前游標位置、文件最開頭或最尾端，並可勾選「插入內容前自動換頁」，不覆蓋原有檔名與版面設定，且支援 ${mod}+Z 復原。`,
        '為保護原有檔案，開啟 .brt 等其他格式檔案後，按儲存一律會另存為 .bxb 專案檔，不會覆蓋或損壞原有檔案。',
        '透過「檔案(F)」選單可選擇「匯出點字檔…」（支援已排版 .brf、未排版 .brl，及 ASCII 大寫／小寫或 Unicode 點字編碼）或「匯出印刷字檔 (.txt)…」。',
      ],
    },
    {
      title: '7. 點字排版、預覽與點字列印',
      items: [
        `於「格式(O) → 點字頁面與排版設定…」可設定每行格數（預設 40 格）、每頁行數（預設 26 行）、首行縮排、段點縮排與頁首頁碼（$page）。`,
        desktop
          ? `按 ${mod}+P 開啟「列印預覽與點字列印」，支援逐頁預覽 Unicode／ASCII／雙視對照，並可直接以 RAW 模式直印至 Windows / macOS 點字打印機（如 Index、Juliet、Braillo），或匯出格式化點字 (.brf) 交由 Index BrailleApp / Duxbury 列印。`
          : `按 ${mod}+P 可逐頁預覽並匯出格式化點字 (.brf) 交由 Index BrailleApp / Duxbury 列印；如需透過 USB／網絡直接 RAW 傳送至點字打印機，建議下載 Windows / macOS 桌面版。`,
      ],
    },
    {
      title: '8. 字表與程式更新說明（支援獨立切換與退回舊版）',
      items: [
        `於「工具與檢視(V) → 字表與程式更新中心…」（${mod}+Shift+U）可獨立管理粵語字庫與官方 liblouis 英文點字表，更新前可先閱讀變更摘要。`,
        '網頁版預設會於背景自動安全更新未固定的字表；若暫時習慣舊版點法，可對個別字表勾選「固定目前版本」、切換至雲端歷史歸檔版本或離線一鍵「退回上一版」（互不影響另一張字表）。',
        'Windows / macOS 桌面版絕不會強制覆蓋字表或主程式，同樣支援獨立切換版本、固定版本與離線退回上一版；已存檔的 .bxb 內容與「管理自訂詞庫」永遠獨立保留。',
      ],
    },
    {
      title: '9. 螢幕閱讀器（NVDA / JAWS / VoiceOver）貼士',
      items: [
        `可使用 ${alt}+Shift+P / B / W / R 隨時語音報讀目前頁碼、點字模式、數學試卷模式、焦點編輯區與游標格數。`,
        '低視力使用者可於「工具與檢視(V)」切換「淺色紙感」、「深色護眼」或「黃黑超高對比」主題，並可自由放大或縮小介面字體。',
      ],
    },
  ];

  return (
    <AccessibleModal
      title="點心點譯工具 — 使用者說明文件與快捷鍵（F1）"
      onClose={onClose}
      footer={
        <>
          {onOpenAbout && (
            <button type="button" className="btn" onClick={onOpenAbout}>
              關於我們與版權說明
            </button>
          )}
          <button
            type="button"
            className="btn"
            onClick={() => openExternalUrl(OFFICIAL_WEBSITE_URL)}
          >
            Dimsum Group 官方網站
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            關閉說明
          </button>
        </>
      }
    >
      <div className="tab-row" role="tablist" aria-label="說明文件分頁">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'guide'}
          className={`btn ${tab === 'guide' ? 'btn-primary' : ''}`}
          onClick={() => setTab('guide')}
        >
          完整使用者說明文件
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'math'}
          className={`btn ${tab === 'math' ? 'btn-primary' : ''}`}
          onClick={() => setTab('math')}
        >
          數學與 LaTeX 指南
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'shortcuts'}
          className={`btn ${tab === 'shortcuts' ? 'btn-primary' : ''}`}
          onClick={() => setTab('shortcuts')}
        >
          快捷鍵一覽表（{mac ? 'macOS' : 'Windows'}）
        </button>
      </div>

      {tab === 'guide' ? (
        <div
          className="guide-content"
          role="document"
          tabIndex={0}
          aria-label="完整使用者說明文件內容"
        >
          <div className="card-box">
            <strong>歡迎使用點心點譯工具（Dimsum Braille Transcribe）</strong>
            <p style={{ margin: 0, fontSize: 13.5 }}>
              本工具由 <strong>Dimsum Group</strong> 獨立開發與維護，與同團隊的點心粵語點字輸入法共享核心粵語點字字庫，專為香港視障人士、點字轉譯員、教師及開發者設計。
            </p>
          </div>
          {guideSections.map((sec) => (
            <section key={sec.title} className="guide-section">
              <h3>{sec.title}</h3>
              <ul>
                {sec.items.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : tab === 'math' ? (
        <MathGuideContent mod={mod} alt={alt} />
      ) : (
        <div role="document" tabIndex={0} aria-label="快捷鍵一覽表內容">
          {shortcutSections.map((sec) => (
            <div key={sec.title} style={{ marginBottom: 10 }}>
              <h3 style={{ margin: '8px 0 6px', fontSize: 15 }}>{sec.title}</h3>
              <table className="data-table">
                <thead>
                  <tr>
                    <th style={{ width: '34%' }}>快捷鍵</th>
                    <th>功能說明</th>
                  </tr>
                </thead>
                <tbody>
                  {sec.rows.map(([k, desc]) => (
                    <tr key={k}>
                      <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{k}</td>
                      <td>{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </AccessibleModal>
  );
}

/* ==================== 9. About Us & Copyright Dialog ==================== */

interface AboutModalProps {
  versions: InstalledTableVersions | null;
  liblouisWasmVersion: string;
  mathCatVersion?: string;
  dictEntryCount: number;
  onOpenGuide: () => void;
  onClose: () => void;
}

export function AboutModal({
  versions,
  liblouisWasmVersion,
  mathCatVersion,
  dictEntryCount,
  onOpenGuide,
  onClose,
}: AboutModalProps) {
  const desktop = isTauriDesktop();

  return (
    <AccessibleModal
      title="關於點心點譯工具與版權說明"
      onClose={onClose}
      footer={
        <>
          <button type="button" className="btn" onClick={onOpenGuide}>
            開啟使用者說明文件
          </button>
          <button type="button" className="btn btn-primary" onClick={onClose}>
            關閉
          </button>
        </>
      }
    >
      <div role="document" tabIndex={0} aria-label="關於點心點譯工具與版權說明內容" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div className="card-box">
          <div className="row-between">
            <div>
              <strong style={{ fontSize: 16 }}>點心點譯工具（Dimsum Braille Transcribe）</strong>
              <div style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>
                版本 v{APP_VERSION}（{desktop ? 'Windows / macOS 桌面版' : '網頁免安裝版 PWA'}）
              </div>
            </div>
            <span className="doc-title-badge">Dimsum Group 開發</span>
          </div>
          <p style={{ margin: '4px 0 0', fontSize: 13.5 }}>
            由 <strong>Dimsum Group</strong> 團隊獨立設計、開發及持續維護。本工具與同團隊開發的「點心粵語點字輸入法」一脈相承，共享同一套經香港視障社群反覆校對的粵語點字核心字庫，致力為香港視障人士提供免費、開源、跨平台且高無障礙相容的點字編輯與轉譯體驗。
          </p>
        </div>

        <div className="card-box">
          <strong>目前載入之引擎與字表資訊</strong>
          <ul className="about-list">
            <li>
              點心粵語點字字庫：v{versions?.cantoneseVersion ?? '載入中'}（
              {dictEntryCount > 0 ? `${dictEntryCount.toLocaleString()} 詞` : '載入中'}）
            </li>
            <li>
              官方 liblouis 英文／電腦點字引擎：v{liblouisWasmVersion || versions?.englishVersion || '載入中'}（UEB 1/2 級、US 1/2 級、Comp6、Comp8）
            </li>
            <li>
              DAISY MathCAT 統一英文數學點字引擎（UEB Math）：v{mathCatVersion || '載入中'}（支援 Word OMML、MathType 與 LaTeX 公式轉譯）
            </li>
            <li>專案檔格式：點心點譯專案檔（<code>.bxb</code>，亦支援匯入 <code>.brt</code> 點字檔）</li>
          </ul>
        </div>

        <div className="card-box">
          <strong>官方網站與相關連結</strong>
          <div className="about-links">
            <button
              type="button"
              className="btn"
              onClick={() => openExternalUrl(OFFICIAL_WEBSITE_URL)}
            >
              Dimsum Group 官方網站（www.dimsumbrl.work）
            </button>
            <button type="button" className="btn" onClick={() => openExternalUrl(WEB_APP_URL)}>
              線上網頁版（transcribe.dimsumbrl.work）
            </button>
            <button
              type="button"
              className="btn"
              onClick={() => openExternalUrl(DESKTOP_DOWNLOAD_URL)}
            >
              下載 Windows / macOS 桌面版（GitHub Releases）
            </button>
            <button type="button" className="btn" onClick={() => openExternalUrl(REPO_URL)}>
              GitHub 開源原始碼與問題回報
            </button>
          </div>
        </div>

        <div className="card-box">
          <strong>版權聲明與開源授權</strong>
          <p style={{ margin: 0, fontSize: 13 }}>
            Copyright © 2026 <strong>Dimsum Group</strong>. All rights reserved.
          </p>
          <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
            本應用程式原始碼以 <strong>MIT License</strong> 免費開源；內嵌之英文與電腦點字轉譯引擎{' '}
            <strong>liblouis</strong>（以獨立 WebAssembly 模組與官方點字表載入）依據{' '}
            <strong>GNU Lesser General Public License v2.1 or later（LGPL-2.1+）</strong> 授權；UEB 數學點字轉譯引擎{' '}
            <strong>DAISY MathCAT</strong>（獨立 WebAssembly 模組）及 <strong>Temml</strong>（LaTeX 轉 MathML）均依據 <strong>MIT License</strong> 授權。感謝香港視障社群及歷代粵語點字工具推動者的貢獻。
          </p>
        </div>
      </div>
    </AccessibleModal>
  );
}

/* ==================== 10. Unsaved Changes Confirmation Dialog ==================== */

export type UnsavedActionIntent = 'close' | 'new' | 'open';

interface UnsavedChangesModalProps {
  docTitle: string;
  intent: UnsavedActionIntent;
  saving: boolean;
  onSaveAndContinue: () => void;
  onDiscardAndContinue: () => void;
  onCancel: () => void;
}

export function UnsavedChangesModal({
  docTitle,
  intent,
  saving,
  onSaveAndContinue,
  onDiscardAndContinue,
  onCancel,
}: UnsavedChangesModalProps) {
  const displayName = `${(docTitle || '未命名文件').replace(/\.(bxb|brt)$/i, '')}.bxb`;
  const actionLabel =
    intent === 'close' ? '離開程式' : intent === 'new' ? '建立新檔案' : '開啟其他檔案';

  return (
    <AccessibleModal
      title="尚未儲存的變更"
      onClose={onCancel}
      footer={
        <>
          <button
            type="button"
            className="btn btn-primary"
            disabled={saving}
            onClick={onSaveAndContinue}
          >
            {saving ? '儲存中…' : `儲存並${actionLabel}`}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            disabled={saving}
            onClick={onDiscardAndContinue}
          >
            不儲存直接{actionLabel}
          </button>
          <button type="button" className="btn" disabled={saving} onClick={onCancel}>
            取消
          </button>
        </>
      }
    >
      <div role="document" tabIndex={0} aria-label="尚未儲存變更提示內容">
        <p style={{ margin: '4px 0 8px', fontSize: 15 }}>
          專案檔「<strong>{displayName}</strong>」有尚未儲存的修改。是否要在{actionLabel}前先儲存？
        </p>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
          若選擇「不儲存」，剛才所做的文字或點字修改將會遺失。按 <code>Esc</code> 可取消並返回編輯區。
        </p>
      </div>
    </AccessibleModal>
  );
}

/* ==================== 11. Desktop Startup Update Notification Dialog ==================== */

interface StartupUpdateModalProps {
  appUpdate: DesktopAppUpdateInfo | null;
  tableCheck: TableUpdateCheckResult | null;
  onOpenUpdates: () => void;
  onRemindLater: () => void;
  onSkipVersion: () => void;
}

export function StartupUpdateModal({
  appUpdate,
  tableCheck,
  onOpenUpdates,
  onRemindLater,
  onSkipVersion,
}: StartupUpdateModalProps) {
  const mac = isMacPlatform();
  const shortcutLabel = mac ? 'Cmd+Shift+U' : 'Ctrl+Shift+U';
  const items: string[] = [];

  if (appUpdate?.available && appUpdate.latestVersion) {
    items.push(`點心點譯工具主程式：v${appUpdate.latestVersion}（目前為 v${APP_VERSION}）`);
  }
  if (tableCheck?.cantoneseUpdateAvailable) {
    items.push(`點心粵語點字字庫：v${tableCheck.latestCantoneseVersion}`);
  }
  if (tableCheck?.englishUpdateAvailable) {
    items.push(`官方 liblouis 英文點字表：v${tableCheck.latestEnglishVersion}`);
  }

  return (
    <AccessibleModal
      title="發現新版本更新"
      onClose={onRemindLater}
      footer={
        <>
          <button type="button" className="btn btn-primary" onClick={onOpenUpdates}>
            立即前往更新中心
          </button>
          <button type="button" className="btn" onClick={onRemindLater}>
            稍後提醒
          </button>
          <button type="button" className="btn" onClick={onSkipVersion}>
            略過此版本
          </button>
        </>
      }
    >
      <div role="document" tabIndex={0} aria-label="新版本更新通知內容">
        <p style={{ margin: '4px 0 8px', fontSize: 15 }}>
          偵測到以下可用更新（桌面版不會自動覆蓋，您可自由選擇是否更新）：
        </p>
        <ul style={{ margin: '0 0 10px', paddingLeft: 20, fontSize: 14.5, lineHeight: 1.7 }}>
          {items.map((item) => (
            <li key={item}>
              <strong>{item}</strong>
            </li>
          ))}
        </ul>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--text-muted)' }}>
          按 <code>Esc</code> 可關閉並直接回到編輯區；日後亦可隨時透過「說明（Alt+H）→ 檢查字表與程式更新」或按{' '}
          <code>{shortcutLabel}</code> 開啟更新中心。
        </p>
      </div>
    </AccessibleModal>
  );
}

/* ==================== 12. UEB Math Symbol & Formula Inserter (Ctrl+Shift+M) ==================== */

type MathCategoryId = 'basic' | 'frac' | 'geom' | 'func';

interface MathSymbolItem {
  snippet: string;
  label: string;
  selectPlaceholder?: string;
}

const MATH_SYMBOL_CATEGORIES: Array<{
  id: MathCategoryId;
  title: string;
  items: MathSymbolItem[];
}> = [
  {
    id: 'basic',
    title: '四則與比較',
    items: [
      { snippet: '+', label: '加號 +' },
      { snippet: '−', label: '減號／負號 −' },
      { snippet: '×', label: '乘號 ×' },
      { snippet: '÷', label: '除號 ÷' },
      { snippet: '±', label: '正負號 ±' },
      { snippet: '=', label: '等號 =' },
      { snippet: '≠', label: '不等於 ≠' },
      { snippet: '<', label: '小於 <' },
      { snippet: '>', label: '大於 >' },
      { snippet: '≤', label: '小於或等於 ≤' },
      { snippet: '≥', label: '大於或等於 ≥' },
      { snippet: '≈', label: '約等於 ≈' },
      { snippet: '≡', label: '恆等於 ≡' },
      { snippet: '∝', label: '正比於 ∝' },
    ],
  },
  {
    id: 'frac',
    title: '分數、次方與根號',
    items: [
      { snippet: '\\frac{分子}{分母}', label: '繁分數模板 \\frac{分子}{分母}', selectPlaceholder: '分子' },
      { snippet: 'a/b', label: '簡單分數 a/b', selectPlaceholder: 'a' },
      { snippet: '^2', label: '平方 ^2' },
      { snippet: '^3', label: '立方 ^3' },
      { snippet: '^{n}', label: '任意次方 ^{n}', selectPlaceholder: 'n' },
      { snippet: '^{-1}', label: '負一次方 ^{-1}' },
      { snippet: '_1', label: '下標 _1' },
      { snippet: '_{n}', label: '任意下標 _{n}', selectPlaceholder: 'n' },
      { snippet: '√(x)', label: '平方根 √(x)', selectPlaceholder: 'x' },
      { snippet: '\\sqrt[3]{x}', label: '立方根／N次方根', selectPlaceholder: 'x' },
      { snippet: '|x|', label: '絕對值 |x|', selectPlaceholder: 'x' },
    ],
  },
  {
    id: 'geom',
    title: '幾何與希臘字母',
    items: [
      { snippet: '∠', label: '角記號 ∠' },
      { snippet: '△', label: '三角形 △' },
      { snippet: '⊥', label: '垂直於 ⊥' },
      { snippet: '∥', label: '平行於 ∥' },
      { snippet: '≅', label: '全等於 ≅' },
      { snippet: '∼', label: '相似於 ∼' },
      { snippet: '°', label: '度數符號 °' },
      { snippet: 'π', label: '圓周率 π' },
      { snippet: 'α', label: '希臘字母 Alpha α' },
      { snippet: 'β', label: '希臘字母 Beta β' },
      { snippet: 'γ', label: '希臘字母 Gamma γ' },
      { snippet: 'θ', label: '希臘字母 Theta θ' },
      { snippet: 'λ', label: '希臘字母 Lambda λ' },
      { snippet: 'μ', label: '希臘字母 Mu μ' },
      { snippet: 'σ', label: '希臘字母 Sigma σ' },
      { snippet: 'φ', label: '希臘字母 Phi φ' },
      { snippet: 'ω', label: '希臘字母 Omega ω' },
      { snippet: 'Γ', label: '大寫希臘字母 Gamma Γ' },
      { snippet: 'Δ', label: '大寫希臘字母 Delta Δ' },
      { snippet: 'Σ', label: '大寫希臘字母 Sigma Σ' },
      { snippet: 'Ω', label: '大寫希臘字母 Omega Ω' },
    ],
  },
  {
    id: 'func',
    title: '函數與集合',
    items: [
      { snippet: 'sin ', label: '正弦函數 sin' },
      { snippet: 'cos ', label: '餘弦函數 cos' },
      { snippet: 'tan ', label: '正切函數 tan' },
      { snippet: 'log_{10}(x)', label: '對數函數 log_{10}(x)', selectPlaceholder: 'x' },
      { snippet: 'ln(x)', label: '自然對數 ln(x)', selectPlaceholder: 'x' },
      { snippet: 'f(x)', label: '函數 f(x)', selectPlaceholder: 'x' },
      { snippet: '∴', label: '所以 ∴' },
      { snippet: '∵', label: '因為 ∵' },
      { snippet: '∞', label: '無窮大 ∞' },
      { snippet: '∈', label: '屬於 ∈' },
      { snippet: '∉', label: '不屬於 ∉' },
      { snippet: '⊂', label: '真子集 ⊂' },
      { snippet: '⊆', label: '子集 ⊆' },
      { snippet: '∪', label: '聯集／並集 ∪' },
      { snippet: '∩', label: '交集 ∩' },
      { snippet: '∅', label: '空集 ∅' },
      { snippet: '⇒', label: '推出 ⇒' },
      { snippet: '⇔', label: '若且唯若 ⇔' },
    ],
  },
];

interface MathSymbolModalProps {
  onInsert: (snippet: string, label: string, selectPlaceholder?: string) => void;
  onOpenMathGuide?: () => void;
  onClose: () => void;
}

export function MathSymbolModal({ onInsert, onOpenMathGuide, onClose }: MathSymbolModalProps) {
  const mac = isMacPlatform();
  const [tab, setTab] = useState<MathCategoryId>('basic');
  const activeGroup = MATH_SYMBOL_CATEGORIES.find((c) => c.id === tab) ?? MATH_SYMBOL_CATEGORIES[0]!;

  return (
    <AccessibleModal
      title={`插入 UEB 數學符號與公式（${mac ? 'Cmd+Shift+M' : 'Ctrl+Shift+M'}）`}
      onClose={onClose}
      footer={
        <>
          {onOpenMathGuide && (
            <button type="button" className="btn" onClick={onOpenMathGuide}>
              查看數學與 LaTeX 指南
            </button>
          )}
          <button type="button" className="btn btn-primary" onClick={onClose}>
            關閉
          </button>
        </>
      }
    >
      <div className="tab-row" role="tablist" aria-label="數學符號分類">
        {MATH_SYMBOL_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={tab === cat.id}
            className={`btn ${tab === cat.id ? 'btn-primary' : ''}`}
            onClick={() => setTab(cat.id)}
          >
            {cat.title}
          </button>
        ))}
      </div>

      <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
        點擊或按 Enter 即會插入至文字編輯區游標位置，並自動以 UEB 統一英文數學點字規則轉譯。
      </p>

      <div className="math-symbol-grid" role="tabpanel" aria-label={activeGroup.title}>
        {activeGroup.items.map((item) => (
          <button
            key={item.snippet}
            type="button"
            className="math-symbol-btn"
            aria-label={`插入${item.label}`}
            onClick={() => onInsert(item.snippet, item.label, item.selectPlaceholder)}
          >
            <span className="math-symbol-glyph">{item.snippet.trim()}</span>
            <span className="math-symbol-name">{item.label}</span>
          </button>
        ))}
      </div>
    </AccessibleModal>
  );
}

