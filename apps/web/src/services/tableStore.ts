/**
 * Modular Table Cache, Version Switching, Pinning & Offline Rollback Manager (`tableStore.ts`).
 *
 * Implements independent per-table version control across Web (IndexedDB) and Desktop (Tauri):
 *  - Web version: automatically updates unpinned Cantonese dict & official English liblouis tables
 *    on startup (SHA-256 verified). Users can pin either table to its bundled version, previous
 *    offline backup, or any archived historical version so page reloads never force-overwrite it.
 *  - Desktop version (Windows/macOS): NEVER overwrites tables silently — users choose whether to
 *    update, switch to an archived version, pin a version (silencing startup update prompts for
 *    that table), roll back a single table to its previous version offline, or restore bundled.
 */

import {
  compareVersions,
  evaluateTableUpdates,
  verifySha256,
  type TableArchiveEntry,
  type TableUpdateCheckResult,
  type TablesManifest,
} from '@dimsum/core';
import {
  DEFAULT_REMOTE_MANIFEST_URL,
  desktopReadCachedTable,
  desktopResetCachedTable,
  desktopResetCachedTables,
  desktopWriteCachedTable,
  isTauriDesktop,
} from './platform';

const IDB_NAME = 'dimsum-braille-tables-v1';
const IDB_STORE = 'tables';
const META_STORAGE_KEY = 'dimsum_installed_tables_meta_v1';

export type TableKind = 'cantonese' | 'english';
export type TableSource = 'bundled' | 'cached';
type StorageBlobKey = 'cantonese' | 'english' | 'cantonese_prev' | 'english_prev';

export interface InstalledTableVersions {
  cantoneseVersion: string;
  cantoneseSha256: string;
  englishVersion: string;
  englishSha256: string;
  cantoneseSource: TableSource;
  englishSource: TableSource;
  bundledCantoneseVersion?: string;
  bundledEnglishVersion?: string;
  cantonesePinned?: boolean;
  englishPinned?: boolean;
  previousCantoneseVersion?: string;
  previousCantoneseSha256?: string;
  previousCantoneseSource?: TableSource;
  previousCantoneseNotes?: string;
  previousEnglishVersion?: string;
  previousEnglishSha256?: string;
  previousEnglishSource?: TableSource;
  previousEnglishNotes?: string;
  cantoneseNotes?: string;
  englishNotes?: string;
  lastCheckedAt?: string;
}

interface StoredBlobRecord {
  key: StorageBlobKey;
  version: string;
  sha256: string;
  bytes: ArrayBuffer;
  updatedAt: string;
}

function prevKeyFor(kind: TableKind): StorageBlobKey {
  return kind === 'cantonese' ? 'cantonese_prev' : 'english_prev';
}

function openIdb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB not available'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

async function idbGet(key: StorageBlobKey): Promise<StoredBlobRecord | null> {
  try {
    const db = await openIdb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key);
      req.onsuccess = () => resolve((req.result as StoredBlobRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

async function idbPut(record: StoredBlobRecord): Promise<void> {
  const db = await openIdb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(key: StorageBlobKey): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore if unavailable
  }
}

async function idbClear(): Promise<void> {
  try {
    const db = await openIdb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore if unavailable
  }
}

function loadStoredMeta(): Partial<InstalledTableVersions> {
  try {
    const raw = localStorage.getItem(META_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Partial<InstalledTableVersions>) : {};
  } catch {
    return {};
  }
}

function saveStoredMeta(meta: Partial<InstalledTableVersions>): void {
  try {
    const merged = { ...loadStoredMeta(), ...meta };
    localStorage.setItem(META_STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore storage quota errors
  }
}

export function resolveLocalAssetUrl(relPath: string): string {
  const clean = relPath.replace(/^\.?\//, '');
  return new URL(clean, window.location.href).toString();
}

export function resolveManifestAssetUrl(manifestUrl: string, assetPath: string): string {
  if (/^https?:\/\//i.test(assetPath)) return assetPath;
  const clean = assetPath.replace(/^\.?\//, '');
  return new URL(clean, manifestUrl).toString();
}

/** Fetch bundled local `tables-manifest.json` shipped alongside the app. */
export async function fetchBundledManifest(): Promise<TablesManifest> {
  const url = resolveLocalAssetUrl('tables-manifest.json');
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) {
    throw new Error(`無法讀取內建字表清單 (${res.status})`);
  }
  return (await res.json()) as TablesManifest;
}

/** Fetch remote `tables-manifest.json` (on Web: same-origin manifest with cache-bust; on Desktop: live manifest). */
export async function fetchRemoteManifest(customUrl?: string): Promise<{
  manifest: TablesManifest;
  manifestUrl: string;
}> {
  const manifestUrl =
    customUrl ||
    (isTauriDesktop() ? DEFAULT_REMOTE_MANIFEST_URL : resolveLocalAssetUrl('tables-manifest.json'));
  const sep = manifestUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${manifestUrl}${sep}t=${Date.now()}`, { cache: 'no-store' });
  if (!res.ok) {
    throw new Error(`無法連線取得最新字表清單 (${res.status})`);
  }
  const manifest = (await res.json()) as TablesManifest;
  saveStoredMeta({ lastCheckedAt: new Date().toISOString() });
  return { manifest, manifestUrl };
}

async function fetchBundledTableBytes(kind: TableKind, bundledManifest: TablesManifest): Promise<Uint8Array> {
  const url = kind === 'cantonese' ? bundledManifest.cantonese.url : bundledManifest.english.url;
  const res = await fetch(resolveLocalAssetUrl(url));
  if (!res.ok) {
    throw new Error(
      kind === 'cantonese'
        ? `無法載入點心粵語字庫 (${res.status})`
        : `無法載入官方英文點字表 (${res.status})`,
    );
  }
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * Load initial Cantonese dictionary & English liblouis tables bytes:
 * - Honors user-pinned bundled or archived versions (even if older than bundled).
 * - Otherwise prefers valid cached updated tables if present and >= bundled version.
 */
export async function loadInitialTables(): Promise<{
  cantoneseBytes: Uint8Array;
  englishBytes: Uint8Array;
  versions: InstalledTableVersions;
  bundledManifest: TablesManifest;
}> {
  const bundledManifest = await fetchBundledManifest();
  const storedMeta = loadStoredMeta();

  // 1. Cantonese dictionary
  let cantoneseBytes: Uint8Array | null = null;
  let cantoneseVersion = bundledManifest.cantonese.version;
  let cantoneseSha256 = bundledManifest.cantonese.sha256;
  let cantoneseSource: TableSource = 'bundled';
  let cantoneseNotes = bundledManifest.cantonese.notes;
  const cantonesePinned = Boolean(storedMeta.cantonesePinned);

  if (!(cantonesePinned && storedMeta.cantoneseSource === 'bundled')) {
    if (isTauriDesktop()) {
      const cached = await desktopReadCachedTable('cantonese');
      if (
        cached &&
        storedMeta.cantoneseVersion &&
        (cantonesePinned ||
          compareVersions(storedMeta.cantoneseVersion, bundledManifest.cantonese.version) >= 0)
      ) {
        cantoneseBytes = cached;
        cantoneseVersion = storedMeta.cantoneseVersion;
        cantoneseSha256 = storedMeta.cantoneseSha256 ?? '';
        cantoneseSource = 'cached';
        cantoneseNotes = storedMeta.cantoneseNotes ?? bundledManifest.cantonese.notes;
      }
    } else {
      const rec = await idbGet('cantonese');
      if (
        rec &&
        rec.bytes.byteLength > 0 &&
        (cantonesePinned || compareVersions(rec.version, bundledManifest.cantonese.version) >= 0)
      ) {
        cantoneseBytes = new Uint8Array(rec.bytes);
        cantoneseVersion = rec.version;
        cantoneseSha256 = rec.sha256;
        cantoneseSource = 'cached';
        cantoneseNotes = storedMeta.cantoneseNotes ?? bundledManifest.cantonese.notes;
      }
    }
  }

  if (!cantoneseBytes) {
    cantoneseBytes = await fetchBundledTableBytes('cantonese', bundledManifest);
  }

  // 2. Official English liblouis tables
  let englishBytes: Uint8Array | null = null;
  let englishVersion = bundledManifest.english.version;
  let englishSha256 = bundledManifest.english.sha256;
  let englishSource: TableSource = 'bundled';
  let englishNotes = bundledManifest.english.notes;
  const englishPinned = Boolean(storedMeta.englishPinned);

  if (!(englishPinned && storedMeta.englishSource === 'bundled')) {
    if (isTauriDesktop()) {
      const cached = await desktopReadCachedTable('english');
      if (
        cached &&
        storedMeta.englishVersion &&
        (englishPinned ||
          compareVersions(storedMeta.englishVersion, bundledManifest.english.version) >= 0)
      ) {
        englishBytes = cached;
        englishVersion = storedMeta.englishVersion;
        englishSha256 = storedMeta.englishSha256 ?? '';
        englishSource = 'cached';
        englishNotes = storedMeta.englishNotes ?? bundledManifest.english.notes;
      }
    } else {
      const rec = await idbGet('english');
      if (
        rec &&
        rec.bytes.byteLength > 0 &&
        (englishPinned || compareVersions(rec.version, bundledManifest.english.version) >= 0)
      ) {
        englishBytes = new Uint8Array(rec.bytes);
        englishVersion = rec.version;
        englishSha256 = rec.sha256;
        englishSource = 'cached';
        englishNotes = storedMeta.englishNotes ?? bundledManifest.english.notes;
      }
    }
  }

  if (!englishBytes) {
    englishBytes = await fetchBundledTableBytes('english', bundledManifest);
  }

  const versions: InstalledTableVersions = {
    cantoneseVersion,
    cantoneseSha256,
    englishVersion,
    englishSha256,
    cantoneseSource,
    englishSource,
    bundledCantoneseVersion: bundledManifest.cantonese.version,
    bundledEnglishVersion: bundledManifest.english.version,
    cantonesePinned,
    englishPinned,
    previousCantoneseVersion: storedMeta.previousCantoneseVersion,
    previousCantoneseSha256: storedMeta.previousCantoneseSha256,
    previousCantoneseSource: storedMeta.previousCantoneseSource,
    previousCantoneseNotes: storedMeta.previousCantoneseNotes,
    previousEnglishVersion: storedMeta.previousEnglishVersion,
    previousEnglishSha256: storedMeta.previousEnglishSha256,
    previousEnglishSource: storedMeta.previousEnglishSource,
    previousEnglishNotes: storedMeta.previousEnglishNotes,
    cantoneseNotes,
    englishNotes,
    lastCheckedAt: storedMeta.lastCheckedAt,
  };

  return { cantoneseBytes, englishBytes, versions, bundledManifest };
}

/** Check remote manifest against currently installed Cantonese & English table versions. */
export async function checkForTableUpdates(
  current: InstalledTableVersions,
  customManifestUrl?: string,
): Promise<{ check: TableUpdateCheckResult; manifestUrl: string }> {
  const { manifest, manifestUrl } = await fetchRemoteManifest(customManifestUrl);
  const check = evaluateTableUpdates(current.cantoneseVersion, current.englishVersion, manifest);
  // Also detect same-version SHA-256 refresh (e.g. dictionary hotfix)
  if (
    !check.cantoneseUpdateAvailable &&
    current.cantoneseSha256 &&
    manifest.cantonese.sha256 !== current.cantoneseSha256 &&
    compareVersions(manifest.cantonese.version, current.cantoneseVersion) >= 0
  ) {
    check.cantoneseUpdateAvailable = true;
  }
  if (
    !check.englishUpdateAvailable &&
    current.englishSha256 &&
    manifest.english.sha256 !== current.englishSha256 &&
    compareVersions(manifest.english.version, current.englishVersion) >= 0
  ) {
    check.englishUpdateAvailable = true;
  }
  return { check, manifestUrl };
}

function buildPreviousBackupMeta(
  kind: TableKind,
  current: InstalledTableVersions | undefined,
  nextVersion: string,
  nextSha256: string,
): Partial<InstalledTableVersions> {
  if (!current) return {};
  if (kind === 'cantonese') {
    if (current.cantoneseVersion === nextVersion && current.cantoneseSha256 === nextSha256) {
      return {};
    }
    return {
      previousCantoneseVersion: current.cantoneseVersion,
      previousCantoneseSha256: current.cantoneseSha256,
      previousCantoneseSource: current.cantoneseSource,
      previousCantoneseNotes: current.cantoneseNotes,
    };
  }
  if (current.englishVersion === nextVersion && current.englishSha256 === nextSha256) {
    return {};
  }
  return {
    previousEnglishVersion: current.englishVersion,
    previousEnglishSha256: current.englishSha256,
    previousEnglishSource: current.englishSource,
    previousEnglishNotes: current.englishNotes,
  };
}

/**
 * Download, SHA-256 verify, back up previous version, and persist a specific table entry
 * (either latest manifest entry or an archived historical entry).
 */
export async function installTableArchiveEntry(
  kind: TableKind,
  entry: TableArchiveEntry,
  manifestUrl: string,
  options?: {
    current?: InstalledTableVersions;
    pin?: boolean;
    label?: string;
  },
): Promise<{
  bytes: Uint8Array;
  version: string;
  sha256: string;
  notes: string;
  metaPatch: Partial<InstalledTableVersions>;
}> {
  const displayName =
    options?.label ?? (kind === 'cantonese' ? '點心粵語點字字庫' : '官方 liblouis 英文點字表');
  const assetUrl = resolveManifestAssetUrl(manifestUrl, entry.url);
  const sep = assetUrl.includes('?') ? '&' : '?';
  const res = await fetch(`${assetUrl}${sep}v=${encodeURIComponent(entry.version)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`下載 ${displayName} v${entry.version} 失敗 (${res.status})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const valid = await verifySha256(bytes, entry.sha256);
  if (!valid) {
    throw new Error(`${displayName} v${entry.version} SHA-256 安全校驗失敗，已中止切換以確保安全。`);
  }

  const prevMeta = buildPreviousBackupMeta(kind, options?.current, entry.version, entry.sha256);

  if (isTauriDesktop()) {
    // Rust write_cached_table_in automatically copies existing `<key>.bin` to `<key>_prev.bin`
    await desktopWriteCachedTable(kind, entry.version, bytes);
  } else {
    // Web IndexedDB: preserve previous cached blob before overwriting
    const existing = await idbGet(kind);
    if (existing && existing.bytes.byteLength > 0 && existing.sha256 !== entry.sha256) {
      await idbPut({
        ...existing,
        key: prevKeyFor(kind),
      });
    }
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    await idbPut({
      key: kind,
      version: entry.version,
      sha256: entry.sha256,
      bytes: ab,
      updatedAt: new Date().toISOString(),
    });
  }

  const pinned =
    options?.pin !== undefined
      ? options.pin
      : Boolean(kind === 'cantonese' ? options?.current?.cantonesePinned : options?.current?.englishPinned);

  const metaPatch: Partial<InstalledTableVersions> =
    kind === 'cantonese'
      ? {
          ...prevMeta,
          cantoneseVersion: entry.version,
          cantoneseSha256: entry.sha256,
          cantoneseSource: 'cached',
          cantonesePinned: pinned,
          cantoneseNotes: entry.notes,
        }
      : {
          ...prevMeta,
          englishVersion: entry.version,
          englishSha256: entry.sha256,
          englishSource: 'cached',
          englishPinned: pinned,
          englishNotes: entry.notes,
        };

  saveStoredMeta(metaPatch);
  return { bytes, version: entry.version, sha256: entry.sha256, notes: entry.notes, metaPatch };
}

/** Download, SHA-256 verify, and persist the latest manifest table (`cantonese` or `english`). */
export async function downloadAndStoreTable(
  kind: TableKind,
  manifest: TablesManifest,
  manifestUrl: string,
  options?: { current?: InstalledTableVersions; pin?: boolean },
): Promise<{
  bytes: Uint8Array;
  version: string;
  sha256: string;
  notes: string;
  metaPatch: Partial<InstalledTableVersions>;
}> {
  const entry = kind === 'cantonese' ? manifest.cantonese : manifest.english;
  return installTableArchiveEntry(
    kind,
    {
      version: entry.version,
      url: entry.url,
      sizeBytes: entry.sizeBytes,
      sha256: entry.sha256,
      notes: entry.notes,
    },
    manifestUrl,
    {
      current: options?.current,
      pin: options?.pin,
      label: entry.name,
    },
  );
}

/** Roll back a single table (`cantonese` or `english`) to its bundled version without touching the other table. */
export async function rollbackSingleTableToBundled(
  kind: TableKind,
  options?: { current?: InstalledTableVersions; pin?: boolean },
): Promise<{
  bytes: Uint8Array;
  metaPatch: Partial<InstalledTableVersions>;
}> {
  const bundledManifest = await fetchBundledManifest();
  const bundledEntry = kind === 'cantonese' ? bundledManifest.cantonese : bundledManifest.english;
  const bytes = await fetchBundledTableBytes(kind, bundledManifest);

  const prevMeta = buildPreviousBackupMeta(
    kind,
    options?.current,
    bundledEntry.version,
    bundledEntry.sha256,
  );

  if (isTauriDesktop()) {
    await desktopResetCachedTable(kind, true);
  } else {
    const existing = await idbGet(kind);
    if (existing && existing.bytes.byteLength > 0 && existing.sha256 !== bundledEntry.sha256) {
      await idbPut({
        ...existing,
        key: prevKeyFor(kind),
      });
    }
    await idbDelete(kind);
  }

  const pinned = options?.pin ?? !isTauriDesktop();
  const metaPatch: Partial<InstalledTableVersions> =
    kind === 'cantonese'
      ? {
          ...prevMeta,
          cantoneseVersion: bundledEntry.version,
          cantoneseSha256: bundledEntry.sha256,
          cantoneseSource: 'bundled',
          bundledCantoneseVersion: bundledEntry.version,
          cantonesePinned: pinned,
          cantoneseNotes: bundledEntry.notes,
        }
      : {
          ...prevMeta,
          englishVersion: bundledEntry.version,
          englishSha256: bundledEntry.sha256,
          englishSource: 'bundled',
          bundledEnglishVersion: bundledEntry.version,
          englishPinned: pinned,
          englishNotes: bundledEntry.notes,
        };

  saveStoredMeta(metaPatch);
  return { bytes, metaPatch };
}

/**
 * Offline rollback of a single table (`cantonese` or `english`) to its locally preserved
 * previous version (either bundled or `<key>_prev` cache). Automatically pins the restored version.
 */
export async function rollbackSingleTableToPrevious(
  kind: TableKind,
  current: InstalledTableVersions,
  options?: { pin?: boolean },
): Promise<{
  bytes: Uint8Array;
  restoredVersion: string;
  metaPatch: Partial<InstalledTableVersions>;
}> {
  const prevVersion =
    kind === 'cantonese' ? current.previousCantoneseVersion : current.previousEnglishVersion;
  const prevSha =
    kind === 'cantonese' ? current.previousCantoneseSha256 : current.previousEnglishSha256;
  const prevSource =
    kind === 'cantonese' ? current.previousCantoneseSource : current.previousEnglishSource;
  const prevNotes =
    kind === 'cantonese' ? current.previousCantoneseNotes : current.previousEnglishNotes;

  if (!prevVersion) {
    throw new Error('本機目前沒有可退回的上一版字表備份');
  }

  const pin = options?.pin ?? true;

  if (prevSource === 'bundled') {
    const res = await rollbackSingleTableToBundled(kind, { current, pin });
    return {
      bytes: res.bytes,
      restoredVersion:
        kind === 'cantonese'
          ? (res.metaPatch.cantoneseVersion ?? prevVersion)
          : (res.metaPatch.englishVersion ?? prevVersion),
      metaPatch: res.metaPatch,
    };
  }

  // Restore from offline `<key>_prev` blob
  let restoredBytes: Uint8Array | null = null;
  let restoredSha = prevSha ?? '';
  if (isTauriDesktop()) {
    restoredBytes = await desktopReadCachedTable(prevKeyFor(kind));
    if (restoredBytes && restoredBytes.byteLength > 0) {
      await desktopWriteCachedTable(kind, prevVersion, restoredBytes);
    }
  } else {
    const prevRec = await idbGet(prevKeyFor(kind));
    if (prevRec && prevRec.bytes.byteLength > 0) {
      restoredBytes = new Uint8Array(prevRec.bytes);
      restoredSha = prevRec.sha256 || restoredSha;
      const curRec = await idbGet(kind);
      if (curRec && curRec.bytes.byteLength > 0) {
        await idbPut({ ...curRec, key: prevKeyFor(kind) });
      }
      await idbPut({
        key: kind,
        version: prevVersion,
        sha256: restoredSha,
        bytes: prevRec.bytes.slice(0),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  if (!restoredBytes || restoredBytes.byteLength === 0) {
    throw new Error('找不到本機上一版字表備份檔，請改由版本清單重新下載或還原至內建字表');
  }

  const swapPrevMeta = buildPreviousBackupMeta(kind, current, prevVersion, restoredSha);
  const metaPatch: Partial<InstalledTableVersions> =
    kind === 'cantonese'
      ? {
          ...swapPrevMeta,
          cantoneseVersion: prevVersion,
          cantoneseSha256: restoredSha,
          cantoneseSource: 'cached',
          cantonesePinned: pin,
          cantoneseNotes: prevNotes,
        }
      : {
          ...swapPrevMeta,
          englishVersion: prevVersion,
          englishSha256: restoredSha,
          englishSource: 'cached',
          englishPinned: pin,
          englishNotes: prevNotes,
        };

  saveStoredMeta(metaPatch);
  return { bytes: restoredBytes, restoredVersion: prevVersion, metaPatch };
}

/** Pin or unpin a single table's version (blocks Web auto-update & Desktop startup nags when pinned). */
export function setTablePinned(kind: TableKind, pinned: boolean): Partial<InstalledTableVersions> {
  const patch: Partial<InstalledTableVersions> =
    kind === 'cantonese' ? { cantonesePinned: pinned } : { englishPinned: pinned };
  saveStoredMeta(patch);
  return patch;
}

/** Roll back BOTH tables to bundled versions and clear all cached tables & pins (safe recovery option). */
export async function resetToBundledTables(): Promise<void> {
  if (isTauriDesktop()) {
    await desktopResetCachedTables();
  } else {
    await idbClear();
  }
  try {
    localStorage.removeItem(META_STORAGE_KEY);
  } catch {
    // ignore
  }
}
