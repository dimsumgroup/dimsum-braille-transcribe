/**
 * Platform Adapter: seamlessly bridges Web Browser (PWA) and Tauri v2 Desktop (Windows/macOS).
 *
 * - On Web: uses File Input / Blob downloads, IndexedDB table caching (auto-update enabled),
 *   and localStorage for custom dictionary & preferences.
 * - On Desktop (Tauri v2): invokes Rust commands for native file dialogs, Win32/CUPS RAW
 *   braille embosser printing, user-approved table updates with rollback, and Tauri app updater.
 */

export interface TauriInvoke {
  <T>(cmd: string, args?: Record<string, unknown>): Promise<T>;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: {
      invoke: TauriInvoke;
    };
    __dimsumMenuAction?: (menuId: string) => void;
    __dimsumRequestClose?: () => void;
    __dimsumOpenPendingFile?: () => void;
  }
}

export interface PrinterInfo {
  name: string;
  isDefault: boolean;
  driver?: string;
}

export interface DesktopAppUpdateInfo {
  available: boolean;
  currentVersion: string;
  latestVersion?: string;
  notes?: string;
}

export const APP_VERSION = '0.2.0-beta.5';
export const IS_PRERELEASE = APP_VERSION.includes('-');

/** Official Dimsum Group website (hub for Dimsum Braille IME, Dimsum Braille Transcribe, etc.). */
export const OFFICIAL_WEBSITE_URL = 'https://www.dimsumbrl.work/';
export const WEB_APP_URL = 'https://transcribe.dimsumbrl.work';
export const BETA_WEB_APP_URL = 'https://beta.transcribe.dimsumbrl.work';
export const REPO_URL = 'https://github.com/dimsumgroup/dimsum-braille-transcribe';
export const DESKTOP_DOWNLOAD_URL = IS_PRERELEASE
  ? `${REPO_URL}/releases/tag/v${APP_VERSION}`
  : `${REPO_URL}/releases/latest`;

/** Remote manifest URL hosted on Dimsum Group's transcribe.dimsumbrl.work for table updates. */
export const DEFAULT_REMOTE_MANIFEST_URL =
  'https://transcribe.dimsumbrl.work/tables-manifest.json';

/** Extract the bare filename from a Windows (`\`) or POSIX (`/`) file path. */
export function extractFileName(filePath: string): string {
  const cleaned = filePath.trim().replace(/[\\/]+$/, '');
  const idx = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'));
  return idx >= 0 ? cleaned.slice(idx + 1) : cleaned;
}

/** Strip a known document extension (`.bxb`, `.brt`, `.brf`, `.brl`, `.docx`, `.rtf`, `.txt`, `.tex`, `.md`, `.markdown`) for display title. */
export function stripDocumentExtension(fileName: string): string {
  const bare = extractFileName(fileName);
  const stripped = bare.replace(/\.(bxb|brt|brf|brl|docx|rtf|txt|tex|md|markdown)$/i, '').trim();
  return stripped || '未命名文件';
}

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__?.invoke);
}

/** Sync current dirty state to Tauri Rust backend so window close can prompt to save unsaved changes. */
export async function syncDesktopUnsavedChanges(dirty: boolean): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    await tauriInvoke<void>('set_unsaved_changes', { dirty });
  } catch {
    // ignore if unavailable
  }
}

/** Force-exit Desktop app after user confirms Save & Quit or Discard & Quit. */
export async function forceCloseDesktopApp(): Promise<void> {
  if (!isTauriDesktop()) return;
  await tauriInvoke<void>('force_close_app');
}

/** Open an external https:// URL cleanly in both Web and Tauri Desktop (system default browser). */
export function openExternalUrl(url: string): void {
  if (isTauriDesktop()) {
    void tauriInvoke<void>('open_external_url', { url }).catch(() => {
      window.open(url, '_blank', 'noopener,noreferrer');
    });
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Activate the native Windows OS Menu Bar via Win32 WM_SYSCOMMAND SC_KEYMENU (Alt, F10, Alt+F/E/T/O/V/H). */
export async function openDesktopNativeMenu(mnemonic?: string): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    await tauriInvoke<void>('open_native_menu', { mnemonic: mnemonic ?? null });
  } catch {
    // non-fatal on platforms without native Win32 menu trigger
  }
}

/** Sync native Desktop Help/View menu item text to indicate when app or table updates are available. */
export async function syncDesktopUpdateBadge(available: boolean): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    await tauriInvoke<void>('set_update_available_badge', { available });
  } catch {
    // ignore if unavailable
  }
}

const SKIPPED_UPDATE_STORAGE_KEY = 'dimsum.skippedUpdateSignature.v1';

/** Build a stable signature for currently available app/table updates so "Skip this version" only suppresses identical updates. */
export function buildUpdateSignature(opts: {
  appVersion?: string | null;
  cantoneseVersion?: string | null;
  englishVersion?: string | null;
}): string {
  const parts: string[] = [];
  if (opts.appVersion) parts.push(`app:${opts.appVersion}`);
  if (opts.cantoneseVersion) parts.push(`zh:${opts.cantoneseVersion}`);
  if (opts.englishVersion) parts.push(`en:${opts.englishVersion}`);
  return parts.join('|');
}

export function getSkippedUpdateSignature(): string {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(SKIPPED_UPDATE_STORAGE_KEY) || '' : '';
  } catch {
    return '';
  }
}

export function setSkippedUpdateSignature(signature: string): void {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!signature) {
      localStorage.removeItem(SKIPPED_UPDATE_STORAGE_KEY);
    } else {
      localStorage.setItem(SKIPPED_UPDATE_STORAGE_KEY, signature);
    }
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export function isMacPlatform(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!window.__TAURI_INTERNALS__?.invoke) {
    throw new Error('此功能僅支援桌面版（Windows / macOS）');
  }
  return window.__TAURI_INTERNALS__.invoke<T>(cmd, args);
}

export interface WebFileSystemWritableFileStream {
  write: (data: BlobPart | ArrayBufferView | ArrayBuffer) => Promise<void>;
  close: () => Promise<void>;
}

export interface WebFileSystemFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile: () => Promise<File>;
  createWritable: () => Promise<WebFileSystemWritableFileStream>;
  queryPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (descriptor?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

interface FilePickerAcceptType {
  description?: string;
  accept: Record<string, string[]>;
}

interface WebFilePickerWindow extends Window {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerAcceptType[];
  }) => Promise<WebFileSystemFileHandle>;
  showOpenFilePicker?: (options?: {
    multiple?: boolean;
    excludeAcceptAllOption?: boolean;
    types?: FilePickerAcceptType[];
  }) => Promise<WebFileSystemFileHandle[]>;
}

function isAbortError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'name' in err &&
    (err as { name?: unknown }).name === 'AbortError'
  );
}

/** Whether the browser supports File System Access API `showSaveFilePicker` (Chrome / Edge). */
export function supportsWebSaveFilePicker(): boolean {
  return (
    !isTauriDesktop() &&
    typeof window !== 'undefined' &&
    typeof (window as WebFilePickerWindow).showSaveFilePicker === 'function'
  );
}

/** Whether the browser supports File System Access API `showOpenFilePicker` (Chrome / Edge). */
export function supportsWebOpenFilePicker(): boolean {
  return (
    !isTauriDesktop() &&
    typeof window !== 'undefined' &&
    typeof (window as WebFilePickerWindow).showOpenFilePicker === 'function'
  );
}

/** Build Chromium-compatible FilePickerAcceptType entries (avoids custom vendor MIME rejection). */
function buildWebPickerTypes(filterLabel: string, extensions: string[]): FilePickerAcceptType[] {
  const dotExts = extensions.map((ext) => (ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`));
  if (dotExts.length === 0) return [];
  const allText = dotExts.every(
    (e) =>
      e === '.txt' ||
      e === '.brf' ||
      e === '.brl' ||
      e === '.rtf' ||
      e === '.tex' ||
      e === '.md' ||
      e === '.markdown',
  );
  const mime = allText ? 'text/plain' : 'application/octet-stream';
  return [
    {
      description: filterLabel,
      accept: { [mime]: dotExts },
    },
  ];
}

/** Open browser native Save As dialog and return the writable file handle with the real chosen filename. */
export async function pickWebSaveFileHandle(
  suggestedName: string,
  filterLabel: string,
  extensions: string[],
): Promise<
  | { status: 'picked'; handle: WebFileSystemFileHandle }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
> {
  if (!supportsWebSaveFilePicker()) return { status: 'unsupported' };
  const picker = (window as WebFilePickerWindow).showSaveFilePicker!;
  try {
    const handle = await picker({
      suggestedName,
      types: buildWebPickerTypes(filterLabel, extensions),
    });
    return { status: 'picked', handle };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    // e.g. SecurityError inside restricted iframe -> fall back gracefully
    return { status: 'unsupported' };
  }
}

/** Write binary bytes directly into a Web FileSystemFileHandle (in-place Ctrl+S quick save). */
export async function writeWebFileHandle(
  handle: WebFileSystemFileHandle,
  bytes: Uint8Array,
): Promise<boolean> {
  if (typeof handle.queryPermission === 'function') {
    const current = await handle.queryPermission({ mode: 'readwrite' });
    if (current !== 'granted') {
      if (typeof handle.requestPermission !== 'function') return false;
      const requested = await handle.requestPermission({ mode: 'readwrite' });
      if (requested !== 'granted') return false;
    }
  }
  const writable = await handle.createWritable();
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    await writable.write(copy);
    await writable.close();
    return true;
  } catch (err) {
    try {
      await writable.close();
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

/** Open browser native Open File dialog and return file bytes + handle (for in-place .bxb Ctrl+S). */
export async function pickWebOpenFile(): Promise<
  | { status: 'picked'; name: string; bytes: Uint8Array; handle: WebFileSystemFileHandle }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
> {
  if (!supportsWebOpenFilePicker()) return { status: 'unsupported' };
  const picker = (window as WebFilePickerWindow).showOpenFilePicker!;
  try {
    const [handle] = await picker({
      multiple: false,
      types: [
        {
          description: '點字及文字檔案',
          accept: {
            'application/octet-stream': ['.bxb', '.brt', '.docx'],
            'text/plain': ['.brf', '.brl', '.txt', '.rtf', '.tex', '.md', '.markdown'],
          },
        },
        {
          description: '點心點譯專案檔 (.bxb)',
          accept: { 'application/octet-stream': ['.bxb'] },
        },
      ],
    });
    if (!handle) return { status: 'cancelled' };
    const file = await handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { status: 'picked', name: file.name || handle.name, bytes, handle };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    return { status: 'unsupported' };
  }
}

/** Save binary bytes to disk (native save dialog on Desktop; File System Access API or Blob download on Web). */
export async function saveBytesFile(
  bytes: Uint8Array,
  suggestedName: string,
  mimeType: string,
  filterLabel: string,
  extensions: string[],
): Promise<{ saved: boolean; path?: string; handle?: WebFileSystemFileHandle }> {
  if (isTauriDesktop()) {
    const savedPath = await tauriInvoke<string | null>('save_binary_file', {
      defaultName: suggestedName,
      filterName: filterLabel,
      extensions,
      data: Array.from(bytes),
    });
    return { saved: Boolean(savedPath), path: savedPath ?? undefined };
  }

  // Prefer Chromium File System Access API so we know the real chosen filename & cancel state
  const picked = await pickWebSaveFileHandle(suggestedName, filterLabel, extensions);
  if (picked.status === 'cancelled') {
    return { saved: false };
  }
  if (picked.status === 'picked') {
    const written = await writeWebFileHandle(picked.handle, bytes);
    return written
      ? { saved: true, path: picked.handle.name, handle: picked.handle }
      : { saved: false };
  }

  // Fallback for Firefox / Safari: classic browser download
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = suggestedName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true, path: suggestedName };
}

/** Open a file via native Desktop dialog (returns null on cancel; Web uses File System Access API or <input type="file">). */
export async function openDesktopFileDialog(): Promise<{
  name: string;
  path: string;
  bytes: Uint8Array;
} | null> {
  if (!isTauriDesktop()) return null;
  const res = await tauriInvoke<{ name: string; path: string; data: number[] } | null>(
    'open_document_file',
  );
  if (!res) return null;
  return { name: res.name, path: res.path, bytes: new Uint8Array(res.data) };
}

/** Open a file for inserting into the current project via native Desktop dialog (excludes `.brt`). */
export async function openDesktopInsertFileDialog(): Promise<{
  name: string;
  path: string;
  bytes: Uint8Array;
} | null> {
  if (!isTauriDesktop()) return null;
  const res = await tauriInvoke<{ name: string; path: string; data: number[] } | null>(
    'open_insert_file',
  );
  if (!res) return null;
  return { name: res.name, path: res.path, bytes: new Uint8Array(res.data) };
}

/** Pick a file for inserting into the current project on Web via File System Access API (excludes `.brt`). */
export async function pickWebInsertFile(): Promise<
  | { status: 'picked'; name: string; bytes: Uint8Array }
  | { status: 'cancelled' }
  | { status: 'unsupported' }
> {
  if (!supportsWebOpenFilePicker()) return { status: 'unsupported' };
  const picker = (window as WebFilePickerWindow).showOpenFilePicker!;
  try {
    const [handle] = await picker({
      multiple: false,
      types: [
        {
          description: '可插入的檔案（不含 .brt）',
          accept: {
            'application/octet-stream': ['.bxb', '.docx'],
            'text/plain': ['.brf', '.brl', '.txt', '.rtf', '.tex', '.md', '.markdown'],
          },
        },
        {
          description: '點心點譯專案檔 (.bxb)',
          accept: { 'application/octet-stream': ['.bxb'] },
        },
      ],
    });
    if (!handle) return { status: 'cancelled' };
    const file = await handle.getFile();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { status: 'picked', name: file.name || handle.name, bytes };
  } catch (err) {
    if (isAbortError(err)) return { status: 'cancelled' };
    return { status: 'unsupported' };
  }
}

/** Check if Desktop app was launched via OS file association (double-clicking .bxb / .brt / .brf). */
export async function takeDesktopStartupFile(): Promise<{
  name: string;
  path: string;
  bytes: Uint8Array;
} | null> {
  if (!isTauriDesktop()) return null;
  const res = await tauriInvoke<{ name: string; path: string; data: number[] } | null>(
    'take_startup_file',
  );
  if (!res) return null;
  return { name: res.name, path: res.path, bytes: new Uint8Array(res.data) };
}

/** Write `.bxb` directly to an already-known Desktop file path (Ctrl+S quick save). */
export async function writeDesktopPath(path: string, bytes: Uint8Array): Promise<void> {
  await tauriInvoke<void>('write_binary_path', { path, data: Array.from(bytes) });
}

/** List installed OS printers / Braille embossers (Desktop only). */
export async function listSystemPrinters(): Promise<PrinterInfo[]> {
  if (!isTauriDesktop()) return [];
  return tauriInvoke<PrinterInfo[]>('list_printers');
}

/** Send raw ASCII `.brf` bytes directly to a Braille embosser (Win32 RAW / macOS CUPS RAW). */
export async function sendRawToEmbosser(
  printerName: string,
  jobName: string,
  brfBytes: Uint8Array,
): Promise<void> {
  await tauriInvoke<void>('print_raw_braille', {
    printerName,
    jobName,
    data: Array.from(brfBytes),
  });
}

/** Desktop-only persistent table cache helpers (kept separate from bundled tables for safe rollback). */
export async function desktopReadCachedTable(key: string): Promise<Uint8Array | null> {
  if (!isTauriDesktop()) return null;
  const arr = await tauriInvoke<number[] | null>('read_cached_table', { key });
  return arr ? new Uint8Array(arr) : null;
}

export async function desktopWriteCachedTable(
  key: string,
  version: string,
  bytes: Uint8Array,
): Promise<void> {
  if (!isTauriDesktop()) return;
  await tauriInvoke<void>('write_cached_table', { key, version, data: Array.from(bytes) });
}

export async function desktopResetCachedTable(
  key: 'cantonese' | 'english',
  keepBackup = true,
): Promise<void> {
  if (!isTauriDesktop()) return;
  await tauriInvoke<void>('reset_cached_table', { key, keepBackup });
}

export async function desktopResetCachedTables(): Promise<void> {
  if (!isTauriDesktop()) return;
  await tauriInvoke<void>('reset_cached_tables');
}

/** Check GitHub Releases for a newer Desktop app version (user-initiated only!). */
export async function checkDesktopAppUpdate(): Promise<DesktopAppUpdateInfo> {
  if (!isTauriDesktop()) {
    return { available: false, currentVersion: APP_VERSION };
  }
  return tauriInvoke<DesktopAppUpdateInfo>('check_app_update');
}

/** Install a user-approved Desktop app update (Desktop only). */
export async function installDesktopAppUpdate(): Promise<void> {
  await tauriInvoke<void>('install_app_update');
}
