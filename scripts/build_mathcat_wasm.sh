#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CRATE_DIR="${ROOT_DIR}/scripts/mathcat-wasm"
OUT_DIR="${ROOT_DIR}/packages/core/assets/mathcat"

mkdir -p "${OUT_DIR}"

echo "Building mathcat-wasm (wasm32-unknown-unknown, release)..."
cargo build --release --target wasm32-unknown-unknown --manifest-path "${CRATE_DIR}/Cargo.toml"

WASM_SRC="${CRATE_DIR}/target/wasm32-unknown-unknown/release/mathcat_wasm.wasm"
WASM_OUT="${OUT_DIR}/mathcat.wasm"

cp "${WASM_SRC}" "${WASM_OUT}"

if command -v wasm-opt >/dev/null 2>&1; then
  echo "Optimizing mathcat.wasm with wasm-opt -Os..."
  wasm-opt -Os "${WASM_OUT}" -o "${WASM_OUT}.opt"
  mv "${WASM_OUT}.opt" "${WASM_OUT}"
fi

python3 - "${CRATE_DIR}/Cargo.toml" "${CRATE_DIR}/Cargo.lock" "${OUT_DIR}" << 'PYEOF'
import datetime, hashlib, json, pathlib, re, sys

cargo_toml = pathlib.Path(sys.argv[1]).read_text(encoding="utf-8")
cargo_lock_path = pathlib.Path(sys.argv[2])
out_dir = pathlib.Path(sys.argv[3])

version = "0.7.8"
if cargo_lock_path.exists():
    lock_txt = cargo_lock_path.read_text(encoding="utf-8")
    m = re.search(r'name = "mathcat"\s+version = "([^"]+)"', lock_txt)
    if m:
        version = m.group(1)
else:
    m = re.search(r'mathcat\s*=\s*\{[^}]*version\s*=\s*"([^"]+)"', cargo_toml)
    if m:
        version = m.group(1)

wasm_bytes = (out_dir / "mathcat.wasm").read_bytes()
meta = {
    "id": "mathcat-ueb-math",
    "name": "DAISY MathCAT UEB 數學點字引擎",
    "version": version,
    "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "wasmSizeBytes": len(wasm_bytes),
    "wasmSha256": hashlib.sha256(wasm_bytes).hexdigest(),
    "license": "MIT",
    "upstream": "https://github.com/NSoiffer/MathCAT",
}
(out_dir / "mathcat-meta.json").write_text(
    json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
)
print(json.dumps(meta, ensure_ascii=False, indent=2))
PYEOF

ls -lh "${OUT_DIR}"
