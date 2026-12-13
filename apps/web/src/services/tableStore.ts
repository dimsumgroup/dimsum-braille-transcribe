/**
 * Modular Table Cache & Update Manager (`tableStore.ts`).
 *
 * Implements the two-tier update policy requested by the Dimsum team:
 *  - Web version: automatically checks `tables-manifest.json` on startup, verifies SHA-256,
 *    saves updated Cantonese dict (`dimsum_dict.tsv.gz`) and/or official English liblouis tables
 *    (`english-tables.json.gz`) into IndexedDB, and hot-reloads the engine cleanly.
 *  - Desktop version (Windows/macOS): NEVER overwrites tables silently — reports available
 *    updates separately for Cantonese dict, English liblouis tables, and Desktop app binary,
 *    allowing the user to explicitly choose what to update or roll back to bundled tables.
 */

import {
  compareVersions,
  evaluateTableUpdates,
  verifySha256,
  type TableUpdateCheckResult,
  type TablesManifest,
} from '@dimsum/core';
import {
  DEFAULT_REMOTE_MANIFEST_URL,
  desktopReadCachedTable,
  desktopResetCachedTables,
  desktopWriteCachedTable,
  isTauriDesktop,
} from './platform';

const IDB_NAME = 'dimsum-braille-tables-v1';
const IDB_STORE = 'tables';
const META_STORAGE_KEY = 'dimsum_installed_tables_meta_v1';

export interface InstalledTableVersions {
  cantoneseVersion: string;
  cantoneseSha256: string;
  englishVersion: string;
  englishSha256: string;
  cantoneseSource: 'bundled' | 'cached';
  englishSource: 'bundled' | 'cached';
  lastCheckedAt?: string;
}

interface StoredBlobRecord {
  key: 'cantonese' | 'english';
  version: string;
  sha256: string;
  bytes: ArrayBuffer;
  updatedAt: string;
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

async function idbGet(key: 'cantonese' | 'english'): Promise<StoredBlobRecord | null> {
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

/** Fetch remote `tables-manifest.json` (on Web: same-origin manifest with cache-bust; on Desktop: GitHub Pages manifest). */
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

/**
 * Load initial Cantonese dictionary & English liblouis tables bytes:
 * prefers valid cached updated tables if present and newer/equal, otherwise loads bundled assets.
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
  let cantoneseSource: 'bundled' | 'cached' = 'bundled';

  if (isTauriDesktop()) {
    const cached = await desktopReadCachedTable('cantonese');
    if (
      cached &&
      storedMeta.cantoneseVersion &&
      compareVersions(storedMeta.cantoneseVersion, bundledManifest.cantonese.version) >= 0
    ) {
      cantoneseBytes = cached;
      cantoneseVersion = storedMeta.cantoneseVersion;
      cantoneseSha256 = storedMeta.cantoneseSha256 ?? '';
      cantoneseSource = 'cached';
    }
  } else {
    const rec = await idbGet('cantonese');
    if (
      rec &&
      rec.bytes.byteLength > 0 &&
      compareVersions(rec.version, bundledManifest.cantonese.version) >= 0
    ) {
      cantoneseBytes = new Uint8Array(rec.bytes);
      cantoneseVersion = rec.version;
      cantoneseSha256 = rec.sha256;
      cantoneseSource = 'cached';
    }
  }

  if (!cantoneseBytes) {
    const res = await fetch(resolveLocalAssetUrl(bundledManifest.cantonese.url));
    if (!res.ok) throw new Error(`無法載入點心粵語字庫 (${res.status})`);
    cantoneseBytes = new Uint8Array(await res.arrayBuffer());
  }

  // 2. Official English liblouis tables
  let englishBytes: Uint8Array | null = null;
  let englishVersion = bundledManifest.english.version;
  let englishSha256 = bundledManifest.english.sha256;
  let englishSource: 'bundled' | 'cached' = 'bundled';

  if (isTauriDesktop()) {
    const cached = await desktopReadCachedTable('english');
    if (
      cached &&
      storedMeta.englishVersion &&
      compareVersions(storedMeta.englishVersion, bundledManifest.english.version) >= 0
    ) {
      englishBytes = cached;
      englishVersion = storedMeta.englishVersion;
      englishSha256 = storedMeta.englishSha256 ?? '';
      englishSource = 'cached';
    }
  } else {
    const rec = await idbGet('english');
    if (
      rec &&
      rec.bytes.byteLength > 0 &&
      compareVersions(rec.version, bundledManifest.english.version) >= 0
    ) {
      englishBytes = new Uint8Array(rec.bytes);
      englishVersion = rec.version;
      englishSha256 = rec.sha256;
      englishSource = 'cached';
    }
  }

  if (!englishBytes) {
    const res = await fetch(resolveLocalAssetUrl(bundledManifest.english.url));
    if (!res.ok) throw new Error(`無法載入官方英文點字表 (${res.status})`);
    englishBytes = new Uint8Array(await res.arrayBuffer());
  }

  const versions: InstalledTableVersions = {
    cantoneseVersion,
    cantoneseSha256,
    englishVersion,
    englishSha256,
    cantoneseSource,
    englishSource,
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
  // Also detect same-version SHA-256 refresh (e.g. dictionary hotfix on Web)
  if (!check.cantoneseUpdateAvailable && current.cantoneseSha256 && manifest.cantonese.sha256 !== current.cantoneseSha256) {
    check.cantoneseUpdateAvailable = true;
  }
  if (!check.englishUpdateAvailable && current.englishSha256 && manifest.english.sha256 !== current.englishSha256) {
    check.englishUpdateAvailable = true;
  }
  return { check, manifestUrl };
}

/** Download, SHA-256 verify, and persist an updated table (`cantonese` or `english`). */
export async function downloadAndStoreTable(
  kind: 'cantonese' | 'english',
  manifest: TablesManifest,
  manifestUrl: string,
): Promise<{ bytes: Uint8Array; version: string; sha256: string }> {
  const entry = kind === 'cantonese' ? manifest.cantonese : manifest.english;
  const assetUrl = resolveManifestAssetUrl(manifestUrl, entry.url);
  const res = await fetch(`${assetUrl}?v=${encodeURIComponent(entry.version)}`, {
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`下載 ${entry.name} 失敗 (${res.status})`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const valid = await verifySha256(bytes, entry.sha256);
  if (!valid) {
    throw new Error(`${entry.name} SHA-256 安全校驗失敗，已中止更新以確保安全。`);
  }

  if (isTauriDesktop()) {
    await desktopWriteCachedTable(kind, entry.version, bytes);
  } else {
    const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
    await idbPut({
      key: kind,
      version: entry.version,
      sha256: entry.sha256,
      bytes: ab,
      updatedAt: new Date().toISOString(),
    });
  }

  if (kind === 'cantonese') {
    saveStoredMeta({
      cantoneseVersion: entry.version,
      cantoneseSha256: entry.sha256,
      cantoneseSource: 'cached',
    });
  } else {
    saveStoredMeta({
      englishVersion: entry.version,
      englishSha256: entry.sha256,
      englishSource: 'cached',
    });
  }

  return { bytes, version: entry.version, sha256: entry.sha256 };
}

/** Roll back to the bundled Cantonese & English tables (safe recovery option). */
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
