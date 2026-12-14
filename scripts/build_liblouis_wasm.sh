#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
LIBLOUIS_VERSION="${LIBLOUIS_VERSION:-3.40.0}"
CACHE_DIR="${ROOT_DIR}/.cache/liblouis"
SRC_DIR="${CACHE_DIR}/liblouis-${LIBLOUIS_VERSION}"
BUILD_DIR="${CACHE_DIR}/build-wasm-${LIBLOUIS_VERSION}"
OUT_DIR="${ROOT_DIR}/packages/core/assets/liblouis"

mkdir -p "${CACHE_DIR}" "${OUT_DIR}"

if [ ! -d "${SRC_DIR}" ]; then
  TARBALL="${CACHE_DIR}/liblouis-${LIBLOUIS_VERSION}.tar.gz"
  if [ ! -f "${TARBALL}" ]; then
    echo "Downloading liblouis ${LIBLOUIS_VERSION}..."
    curl -fsSL "https://github.com/liblouis/liblouis/releases/download/v${LIBLOUIS_VERSION}/liblouis-${LIBLOUIS_VERSION}.tar.gz" -o "${TARBALL}"
  fi
  tar -xzf "${TARBALL}" -C "${CACHE_DIR}"
fi

if [ "${1:-}" = "--clean" ] || [ ! -f "${BUILD_DIR}/liblouis/.libs/liblouis.a" ]; then
  rm -rf "${BUILD_DIR}"
  mkdir -p "${BUILD_DIR}"

  echo "Configuring liblouis ${LIBLOUIS_VERSION} with Emscripten (--enable-ucs4)..."
  (
    cd "${BUILD_DIR}"
    emconfigure "${SRC_DIR}/configure" \
      --host=wasm32-unknown-emscripten \
      --enable-ucs4 \
      --disable-shared \
      --enable-static \
      --without-yaml \
      --prefix=/usr/local \
      ac_cv_func_malloc_0_nonnull=yes \
      ac_cv_func_realloc_0_nonnull=yes \
      CFLAGS="-O3"
    JOBS="$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null || echo 4)"
    emmake make -C gnulib -j"${JOBS}"
    emmake make -C liblouis -j"${JOBS}"
  )
fi

echo "Linking liblouis.wasm + liblouis.mjs (4 MB stack for en-ueb-g2.ctb)..."
emcc -O3 \
  -I"${BUILD_DIR}/liblouis" \
  "${ROOT_DIR}/scripts/liblouis_wasm_bridge.c" \
  "${BUILD_DIR}/liblouis/.libs/liblouis.a" \
  -o "${OUT_DIR}/liblouis.mjs" \
  -sMODULARIZE=1 \
  -sEXPORT_ES6=1 \
  -sEXPORT_NAME="createLiblouisModule" \
  -sENVIRONMENT="web,worker" \
  -sALLOW_MEMORY_GROWTH=1 \
  -sINITIAL_MEMORY=16777216 \
  -sTOTAL_STACK=4194304 \
  -sFORCE_FILESYSTEM=1 \
  -sEXPORTED_FUNCTIONS='["_malloc","_free","_lou_wasm_init","_lou_wasm_version","_lou_wasm_last_error","_lou_wasm_clear_error","_lou_wasm_check_table","_lou_wasm_free","_lou_wasm_translate","_lou_wasm_back_translate"]' \
  -sEXPORTED_RUNTIME_METHODS='["FS","UTF8ToString","stringToUTF8","lengthBytesUTF8","HEAPU32","HEAP32"]'

echo "Bundling official liblouis ${LIBLOUIS_VERSION} English & Braille pattern tables..."
python3 - "${SRC_DIR}/tables" "${OUT_DIR}" "${LIBLOUIS_VERSION}" << 'PYEOF'
import datetime, gzip, hashlib, json, pathlib, re, sys

tables_dir = pathlib.Path(sys.argv[1])
out_dir = pathlib.Path(sys.argv[2])
version = sys.argv[3]

roots = [
    "en-ueb-g1.ctb",
    "en-ueb-g2.ctb",
    "en-us-g1.ctb",
    "en-us-g2.ctb",
    "en-us-comp6.ctb",
    "en-us-comp8.ctb",
    "braille-patterns.cti",
    "unicode.dis",
]

visited = set()
queue = list(roots)
while queue:
    name = queue.pop(0)
    if name in visited:
        continue
    p = tables_dir / name
    if not p.exists():
        raise FileNotFoundError(f"Missing referenced liblouis table: {name}")
    visited.add(name)
    for line in p.read_text(encoding="utf-8", errors="replace").splitlines():
        m = re.match(r"^\s*include\s+(\S+)", line)
        if m:
            inc = m.group(1)
            if inc not in visited:
                queue.append(inc)

bundle = {
    "liblouisVersion": version,
    "tables": {},
}

raw_tables_out = out_dir / "tables"
raw_tables_out.mkdir(parents=True, exist_ok=True)
for old in raw_tables_out.glob("*"):
    if old.is_file():
        old.unlink()

for name in sorted(visited):
    content = (tables_dir / name).read_text(encoding="utf-8")
    bundle["tables"][name] = content
    (raw_tables_out / name).write_text(content, encoding="utf-8")

raw_json = json.dumps(bundle, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
gz_bytes = gzip.compress(raw_json, compresslevel=9, mtime=0)
out_gz = out_dir / "english-tables.json.gz"
out_gz.write_bytes(gz_bytes)

wasm_bytes = (out_dir / "liblouis.wasm").read_bytes()
meta = {
    "id": "liblouis-english-tables",
    "name": "官方 liblouis 英文及電腦點字表",
    "version": version,
    "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "tableCount": len(visited),
    "tables": sorted(visited),
    "rawSizeBytes": len(raw_json),
    "gzipSizeBytes": len(gz_bytes),
    "sha256": hashlib.sha256(gz_bytes).hexdigest(),
    "wasmSizeBytes": len(wasm_bytes),
    "wasmSha256": hashlib.sha256(wasm_bytes).hexdigest(),
    "license": "LGPL-2.1-or-later",
    "upstream": f"https://github.com/liblouis/liblouis/releases/tag/v{version}",
}
(out_dir / "english-tables-meta.json").write_text(
    json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(json.dumps(meta, ensure_ascii=False, indent=2))
PYEOF

echo "Done! Outputs in ${OUT_DIR}:"
ls -lh "${OUT_DIR}"
