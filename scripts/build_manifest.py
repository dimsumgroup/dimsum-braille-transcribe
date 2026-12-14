#!/usr/bin/env python3
"""
Generate tables-manifest.json (with optional archived version history) and copy
runtime assets into apps/web/public/tables/ so both Web and Desktop consume the
exact same versioned manifest with SHA-256 verification.

Archived previous versions (when preserved under `packages/core/assets/archive/`)
are published under `apps/web/public/tables/archive/` and listed in `history[]`
so users can safely switch back to a previous Cantonese or English table version.
"""

from __future__ import annotations

import datetime
import hashlib
import json
import pathlib
import shutil

ROOT = pathlib.Path(__file__).resolve().parent.parent
CORE_ASSETS = ROOT / "packages" / "core" / "assets"
CORE_ARCHIVE_DIR = CORE_ASSETS / "archive"
WEB_PUBLIC = ROOT / "apps" / "web" / "public"
WEB_TABLES_DIR = WEB_PUBLIC / "tables"
WEB_ARCHIVE_DIR = WEB_TABLES_DIR / "archive"
WEB_LIBLOUIS_DIR = WEB_PUBLIC / "liblouis"
WEB_MATHCAT_DIR = WEB_PUBLIC / "mathcat"
MAX_HISTORY_ENTRIES = 5


def build_history_entries(
    kind: str,
    current_version: str,
    current_src: pathlib.Path,
    current_sha256: str,
    current_size: int,
    current_notes: str,
    current_released_at: str,
) -> list[dict]:
    """
    Publish versioned archive copies into apps/web/public/tables/archive/ and return
    up to MAX_HISTORY_ENTRIES manifest entries (current version + any preserved older
    versions under packages/core/assets/archive/<kind>/).
    """
    WEB_ARCHIVE_DIR.mkdir(parents=True, exist_ok=True)
    prefix = "dimsum_dict" if kind == "cantonese" else "english-tables"
    suffix = ".tsv.gz" if kind == "cantonese" else ".json.gz"

    entries: list[dict] = []
    seen_versions: set[str] = set()

    # 1. Always stage a versioned copy of the current table under public/tables/archive/
    cur_archive_name = f"{prefix}-{current_version}{suffix}"
    shutil.copy2(current_src, WEB_ARCHIVE_DIR / cur_archive_name)
    entries.append(
        {
            "version": current_version,
            "url": f"tables/archive/{cur_archive_name}",
            "sizeBytes": current_size,
            "sha256": current_sha256,
            "notes": current_notes,
            "releasedAt": current_released_at,
        }
    )
    seen_versions.add(current_version)

    # 2. Include any preserved older archive bundles listed in packages/core/assets/archive/index.json
    index_path = CORE_ARCHIVE_DIR / "index.json"
    if index_path.exists():
        index_data = json.loads(index_path.read_text(encoding="utf-8"))
        for item in index_data.get(kind, []):
            ver = str(item.get("version", "")).strip()
            rel_file = str(item.get("file", "")).strip()
            if not ver or not rel_file or ver in seen_versions:
                continue
            src_file = CORE_ARCHIVE_DIR / rel_file
            if not src_file.exists():
                continue
            raw = src_file.read_bytes()
            sha = hashlib.sha256(raw).hexdigest()
            dest_name = src_file.name
            shutil.copy2(src_file, WEB_ARCHIVE_DIR / dest_name)
            entries.append(
                {
                    "version": ver,
                    "url": f"tables/archive/{dest_name}",
                    "sizeBytes": len(raw),
                    "sha256": sha,
                    "notes": str(item.get("notes", "")).strip() or f"歷史穩定版本 v{ver}",
                    "releasedAt": item.get("releasedAt"),
                }
            )
            seen_versions.add(ver)
            if len(entries) >= MAX_HISTORY_ENTRIES:
                break

    return entries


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

    canto_notes = dict_meta["sourceNote"]
    en_notes = f"Official liblouis v{en_meta['version']} English (UEB/US G1/G2, Comp6/8) tables"

    canto_history = build_history_entries(
        kind="cantonese",
        current_version=dict_meta["version"],
        current_src=CORE_ASSETS / "dimsum_dict.tsv.gz",
        current_sha256=dict_meta["sha256"],
        current_size=dict_meta["gzipSizeBytes"],
        current_notes=canto_notes,
        current_released_at=dict_meta.get("builtAt", ""),
    )
    en_history = build_history_entries(
        kind="english",
        current_version=en_meta["version"],
        current_src=CORE_ASSETS / "liblouis" / "english-tables.json.gz",
        current_sha256=en_meta["sha256"],
        current_size=en_meta["gzipSizeBytes"],
        current_notes=en_notes,
        current_released_at=en_meta.get("builtAt", ""),
    )

    manifest = {
        "schemaVersion": 1,
        "generatedAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "cantonese": {
            "id": dict_meta["id"],
            "name": dict_meta["name"],
            "version": dict_meta["version"],
            "sourceVersion": dict_meta["sourceVersion"],
            "notes": canto_notes,
            "entryCount": dict_meta["entryCount"],
            "uniqueSingleChars": dict_meta["uniqueSingleChars"],
            "uniqueMultiCharWords": dict_meta["uniqueMultiCharWords"],
            "url": "tables/dimsum_dict.tsv.gz",
            "sizeBytes": dict_meta["gzipSizeBytes"],
            "sha256": dict_meta["sha256"],
            "history": canto_history,
        },
        "english": {
            "id": en_meta["id"],
            "name": en_meta["name"],
            "version": en_meta["version"],
            "notes": en_notes,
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
            "history": en_history,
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
