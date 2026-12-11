/**
 * Modular Table Update Manifest & SHA-256 Verification Helpers.
 *
 * Decouples updates into 3 independent channels:
 *  1. Cantonese Braille Dictionary (`dimsum_dict.tsv.gz`) — Web auto-updates; Desktop user opt-in.
 *  2. Official English liblouis Tables (`english-tables.json.gz`) — Web auto-updates; Desktop user opt-in.
 *  3. Desktop Application Binary (Windows/macOS via Tauri updater) — Desktop user opt-in only.
 */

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

/** Compare dotted semantic version strings (e.g. "7.0.2" > "7.0.1", "3.41.0" > "3.40.0"). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((x) => parseInt(x, 10) || 0);
  const pb = b.split('.').map((x) => parseInt(x, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va > vb ? 1 : -1;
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
