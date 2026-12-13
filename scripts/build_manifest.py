#!/usr/bin/env python3
"""
Generate tables-manifest.json and copy runtime assets into apps/web/public/tables/
so both Web (auto-updating tables) and Desktop (user opt-in table updates) consume
the exact same versioned manifest with SHA-256 verification.
"""

from __future__ import annotations

import datetime
import json
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
CORE_ASSETS = ROOT / "packages" / "core" / "assets"
WEB_PUBLIC = ROOT / "apps" / "web" / "public"
WEB_TABLES_DIR = WEB_PUBLIC / "tables"
WEB_LIBLOUIS_DIR = WEB_PUBLIC / "liblouis"
WEB_MATHCAT_DIR = WEB_PUBLIC / "mathcat"


def main() -> None:
    dict_meta = json.loads((CORE_ASSETS / "dimsum_dict_meta.json").read_text(encoding="utf-8"))
    en_meta = json.loads((CORE_ASSETS / "liblouis" / "english-tables-meta.json").read_text(encoding="utf-8"))
    math_meta_path = CORE_ASSETS / "mathcat" / "mathcat-meta.json"
    math_wasm_path = CORE_ASSETS / "mathcat" / "mathcat.wasm"
    math_mjs_path = CORE_ASSETS / "mathcat" / "mathcat.mjs"
    math_meta = (
        json.loads(math_meta_path.read_text(encoding="utf-8"))
        if math_meta_path.exists() and math_wasm_path.exists()
        else None
    )

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "cantonese": {
            "id": dict_meta["id"],
            "name": dict_meta["name"],
            "version": dict_meta["version"],
            "sourceVersion": dict_meta["sourceVersion"],
            "notes": dict_meta["sourceNote"],
            "entryCount": dict_meta["entryCount"],
            "uniqueSingleChars": dict_meta["uniqueSingleChars"],
            "uniqueMultiCharWords": dict_meta["uniqueMultiCharWords"],
            "url": "tables/dimsum_dict.tsv.gz",
            "sizeBytes": dict_meta["gzipSizeBytes"],
            "sha256": dict_meta["sha256"],
        },
        "english": {
            "id": en_meta["id"],
            "name": en_meta["name"],
            "version": en_meta["version"],
            "notes": f"Official liblouis v{en_meta['version']} English (UEB/US G1/G2, Comp6/8) tables",
            "tableCount": en_meta["tableCount"],
            "tables": en_meta["tables"],
            "url": "tables/english-tables.json.gz",
            "sizeBytes": en_meta["gzipSizeBytes"],
            "sha256": en_meta["sha256"],
            "wasmVersion": en_meta["version"],
            "wasmUrl": "liblouis/liblouis.wasm",
            "wasmSha256": en_meta["wasmSha256"],
            "license": en_meta["license"],
            "upstream": en_meta["upstream"],
        },
    }

    if math_meta:
        manifest["math"] = {
            "id": math_meta["id"],
            "name": math_meta["name"],
            "version": math_meta["version"],
            "wasmUrl": "mathcat/mathcat.wasm",
            "wasmSizeBytes": math_meta["wasmSizeBytes"],
            "wasmSha256": math_meta["wasmSha256"],
            "license": math_meta["license"],
            "upstream": math_meta["upstream"],
        }

    WEB_TABLES_DIR.mkdir(parents=True, exist_ok=True)
    WEB_LIBLOUIS_DIR.mkdir(parents=True, exist_ok=True)
    WEB_MATHCAT_DIR.mkdir(parents=True, exist_ok=True)

    # Copy compressed runtime assets into apps/web/public/
    shutil.copy2(CORE_ASSETS / "dimsum_dict.tsv.gz", WEB_TABLES_DIR / "dimsum_dict.tsv.gz")
    shutil.copy2(CORE_ASSETS / "liblouis" / "english-tables.json.gz", WEB_TABLES_DIR / "english-tables.json.gz")
    shutil.copy2(CORE_ASSETS / "liblouis" / "liblouis.wasm", WEB_LIBLOUIS_DIR / "liblouis.wasm")
    shutil.copy2(CORE_ASSETS / "liblouis" / "liblouis.mjs", WEB_LIBLOUIS_DIR / "liblouis.mjs")
    if math_wasm_path.exists():
        shutil.copy2(math_wasm_path, WEB_MATHCAT_DIR / "mathcat.wasm")
    if math_mjs_path.exists():
        shutil.copy2(math_mjs_path, WEB_MATHCAT_DIR / "mathcat.mjs")

    manifest_json = json.dumps(manifest, ensure_ascii=False, indent=2) + "\n"
    (CORE_ASSETS / "tables-manifest.json").write_text(manifest_json, encoding="utf-8")
    (WEB_PUBLIC / "tables-manifest.json").write_text(manifest_json, encoding="utf-8")
    print(manifest_json)


if __name__ == "__main__":
    main()
