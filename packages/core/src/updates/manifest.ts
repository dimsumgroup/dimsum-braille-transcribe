/**
 * Modular Table Update Manifest & SHA-256 Verification Helpers.
 *
 * Decouples updates into 3 independent channels:
 *  1. Cantonese Braille Dictionary (`dimsum_dict.tsv.gz`) — Web auto-updates; Desktop user opt-in.
 *  2. Official English liblouis Tables (`english-tables.json.gz`) — Web auto-updates; Desktop user opt-in.
 *  3. Desktop Application Binary (Windows/macOS via Tauri updater) — Desktop user opt-in only.
 */

export interface TableArchiveEntry {
  version: string;
  url: string;
  sizeBytes: number;
  sha256: string;
  notes: string;
  releasedAt?: string;
}

export interface CantoneseTableManifestEntry {
  id: string;
  name: string;
  version: string;
  sourceVersion: string;
  notes: string;
  entryCount: number;
  uniqueSingleChars: number;
  uniqueMultiCharWords: number;
  url: string;
  sizeBytes: number;
  sha256: string;
  history?: TableArchiveEntry[];
}

export interface EnglishTableManifestEntry {
  id: string;
  name: string;
  version: string;
  notes: string;
  tableCount: number;
  tables: string[];
  url: string;
  sizeBytes: number;
  sha256: string;
  wasmVersion: string;
  wasmUrl: string;
  wasmSha256: string;
  license: string;
  upstream: string;
  history?: TableArchiveEntry[];
}

export interface MathEngineManifestEntry {
  id: string;
  name: string;
  version: string;
  wasmUrl: string;
  wasmSizeBytes: number;
  wasmSha256: string;
  license: string;
  upstream: string;
}

export interface TablesManifest {
  schemaVersion: 1;
  generatedAt: string;
  cantonese: CantoneseTableManifestEntry;
  english: EnglishTableManifestEntry;
  math?: MathEngineManifestEntry;
}

export interface TableUpdateCheckResult {
  cantoneseUpdateAvailable: boolean;
  englishUpdateAvailable: boolean;
  currentCantoneseVersion: string;
  latestCantoneseVersion: string;
  currentEnglishVersion: string;
  latestEnglishVersion: string;
  remoteManifest: TablesManifest;
}

function splitSemver(v: string): { core: number[]; pre: string[] | null } {
  const cleaned = v.trim().replace(/^[vV]/, '');
  const dashIdx = cleaned.indexOf('-');
  const coreStr = dashIdx >= 0 ? cleaned.slice(0, dashIdx) : cleaned;
  const preStr = dashIdx >= 0 ? cleaned.slice(dashIdx + 1).trim() : '';
  const core = coreStr.split('.').map((x) => {
    const n = parseInt(x, 10);
    return Number.isFinite(n) ? n : 0;
  });
  const pre = preStr ? preStr.split('.').filter(Boolean) : null;
  return { core, pre };
}

/** Compare SemVer strings (handles `v` prefix and pre-release ordering: `3.41.0-beta.1 < 3.41.0`). */
export function compareVersions(a: string, b: string): number {
  const sa = splitSemver(a);
  const sb = splitSemver(b);
  const len = Math.max(sa.core.length, sb.core.length);
  for (let i = 0; i < len; i++) {
    const va = sa.core[i] ?? 0;
    const vb = sb.core[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
  }
  if (!sa.pre && !sb.pre) return 0;
  if (!sa.pre && sb.pre) return 1;
  if (sa.pre && !sb.pre) return -1;
  const pa = sa.pre!;
  const pb = sb.pre!;
  const preLen = Math.max(pa.length, pb.length);
  for (let i = 0; i < preLen; i++) {
    const ia = pa[i];
    const ib = pb[i];
    if (ia === undefined) return -1;
    if (ib === undefined) return 1;
    const numA = /^\d+$/.test(ia) ? Number(ia) : null;
    const numB = /^\d+$/.test(ib) ? Number(ib) : null;
    if (numA !== null && numB !== null) {
      if (numA !== numB) return numA > numB ? 1 : -1;
    } else if (numA !== null) {
      return -1;
    } else if (numB !== null) {
      return 1;
    } else if (ia !== ib) {
      return ia > ib ? 1 : -1;
    }
  }
  return 0;
}

/** Compute lowercase hex SHA-256 hash using Web Crypto API (works in Browser, Worker & Node 22). */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is not available for SHA-256 verification.');
  }
  // Ensure clean ArrayBuffer slice for SubtleCrypto typing
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const digest = await subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Verify downloaded asset bytes match expected SHA-256 checksum. */
export async function verifySha256(bytes: Uint8Array, expectedHex: string): Promise<boolean> {
  const actual = await computeSha256Hex(bytes);
  return actual.toLowerCase() === expectedHex.trim().toLowerCase();
}

/**
 * Return all downloadable versions (latest + archived history) for a Cantonese or English manifest entry,
 * deduplicated by version and sorted newest-first.
 */
export function listAvailableTableVersions(
  entry: CantoneseTableManifestEntry | EnglishTableManifestEntry,
): TableArchiveEntry[] {
  const byVersion = new Map<string, TableArchiveEntry>();
  byVersion.set(entry.version, {
    version: entry.version,
    url: entry.url,
    sizeBytes: entry.sizeBytes,
    sha256: entry.sha256,
    notes: entry.notes,
  });
  for (const item of entry.history ?? []) {
    if (!item || !item.version || !item.url || !item.sha256) continue;
    if (!byVersion.has(item.version)) {
      byVersion.set(item.version, item);
    }
  }
  return Array.from(byVersion.values()).sort((a, b) => compareVersions(b.version, a.version));
}

/** Evaluate whether Cantonese and/or English table updates are available. */
export function evaluateTableUpdates(
  currentCantoneseVersion: string,
  currentEnglishVersion: string,
  remoteManifest: TablesManifest,
): TableUpdateCheckResult {
  return {
    cantoneseUpdateAvailable:
      compareVersions(remoteManifest.cantonese.version, currentCantoneseVersion) > 0,
    englishUpdateAvailable:
      compareVersions(remoteManifest.english.version, currentEnglishVersion) > 0,
    currentCantoneseVersion,
    latestCantoneseVersion: remoteManifest.cantonese.version,
    currentEnglishVersion,
    latestEnglishVersion: remoteManifest.english.version,
    remoteManifest,
  };
}
