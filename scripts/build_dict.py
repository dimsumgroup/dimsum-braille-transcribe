#!/usr/bin/env python3
"""
Build and verify the cleaned Cantonese Braille lexicon for 點心點譯工具 (Dimsum Braille Transcribe).

Primary source:
  data/sources/dimsum_cb_spaces_sorted_fixed.dict.yaml  (Dimsum Cantonese Braille Dict v7.0)

Reference source (curated HK Traditional Cantonese missing chars only; simplified chars excluded):
  data/sources/zh-hk-reference.ctb

Outputs:
  packages/core/assets/dimsum_dict.tsv.gz   (rank-ordered word<TAB>space-separated-syllables)
  packages/core/assets/dimsum_dict_meta.json
"""

from __future__ import annotations

import argparse
import collections
import datetime
import gzip
import hashlib
import json
import os
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
PRIMARY_DICT = ROOT / "data" / "sources" / "dimsum_cb_spaces_sorted_fixed.dict.yaml"
ZHHK_REF = ROOT / "data" / "sources" / "zh-hk-reference.ctb"
OUT_DIR = ROOT / "packages" / "core" / "assets"
OUT_GZ = OUT_DIR / "dimsum_dict.tsv.gz"
OUT_META = OUT_DIR / "dimsum_dict_meta.json"

VALID_NABCC_CHARS = set(
    "!\"#$%&'()*+,-./0123456789:;<=>?@[\\]^_abcdefghijklmnopqrstuvwxyz"
) - {"#"}

DOTS_TO_NABCC = {
    "0": " ",
    "1": "a", "12": "b", "14": "c", "145": "d", "15": "e", "124": "f", "1245": "g", "125": "h",
    "24": "i", "245": "j", "13": "k", "123": "l", "134": "m", "1345": "n", "135": "o", "1234": "p",
    "12345": "q", "1235": "r", "234": "s", "2345": "t", "136": "u", "1236": "v", "2456": "w",
    "1346": "x", "13456": "y", "1356": "z",
    "2": "1", "23": "2", "25": "3", "256": "4", "26": "5", "235": "6", "2356": "7", "236": "8",
    "35": "9", "356": "0",
    "2346": "!", "5": '"', "3456": "#", "1246": "$", "146": "%", "12346": "&", "3": "'",
    "12356": "(", "23456": ")", "16": "*", "346": "+", "6": ",", "36": "-", "46": ".", "34": "/",
    "156": ":", "56": ";", "126": "<", "123456": "=", "345": ">", "1456": "?", "4": "@",
    "246": "[", "1256": "\\", "12456": "]", "45": "^", "456": "_",
}

# Verified Hong Kong Cantonese / Traditional characters present in zh-hk.ctb but absent as single-char
# entries in dimsum_cb v7.0. Simplified Chinese chars (团, 帅, 师, 帐, 痨, 飨, 龙) are strictly excluded.
CURATED_ZHHK_ADDITIONS = {
    "㗳", "㗾", "㨘", "䁪", "䂻", "叾", "唥", "嗧", "嘣", "噝",
    "噼", "嚤", "嚹", "囖", "壥", "拃", "擝", "煀", "矋", "縅",
    "胩", "膥", "裇", "蹾", "躀", "釡", "鈪", "闦", "飤", "龜",
}

EXCLUDED_SIMPLIFIED = {"团", "帅", "师", "帐", "痨", "飨", "龙"}

# Explicit fixes for known anomalies detected in dimsum_cb_spaces_sorted_fixed.dict.yaml
EXPLICIT_FIXES: dict[tuple[str, str], str | None] = {
    # Typo: trailing extra syllable 'cia' on 3-char word 後腦杓
    ("後腦杓", 'h*1 nv, s[" cia'): 'h*1 nv, s["',
    # Punctuation em-dash pair handled by punctuation engine, not CJK lexicon
    ("——", "--"): None,
}


def is_pua(ch: str) -> bool:
    cp = ord(ch)
    return 0xE000 <= cp <= 0xF8FF or 0xF0000 <= cp <= 0xFFFFD or 0x100000 <= cp <= 0x10FFFD


def is_cjk(ch: str) -> bool:
    cp = ord(ch)
    return (
        0x3400 <= cp <= 0x4DBF
        or 0x4E00 <= cp <= 0x9FFF
        or 0xF900 <= cp <= 0xFAFF
        or 0x20000 <= cp <= 0x323AF
    )


def dots_to_nabcc(dot_pattern: str) -> str:
    cells = []
    for part in dot_pattern.split("-"):
        if part == "0":
            # Trailing blank cell on 1-cell zero-initial characters is added automatically
            # at output rendering time; internal lexicon stores the bare syllable.
            continue
        cells.append(DOTS_TO_NABCC[part])
    return "".join(cells)


def parse_zhhk_additions(path: pathlib.Path) -> list[tuple[str, str]]:
    result: list[tuple[str, str]] = []
    with path.open("r", encoding="utf-8") as f:
        for line in f:
            s = line.strip()
            if not s.startswith("sign \\x"):
                continue
            toks = s.split()
            ch = chr(int(toks[1][2:], 16))
            if ch in CURATED_ZHHK_ADDITIONS:
                code = dots_to_nabcc(toks[2])
                result.append((ch, code))
    return result


def split_concatenated_word(
    word: str,
    raw_code: str,
    single_map: dict[str, set[str]],
) -> list[str] | None:
    """
    Split a concatenated or partially-spaced Cantonese Braille code so that every character
    in `word` aligns 1-to-1 with its syllable.
    """
    # Special case: middle dot '·' omitted from code (e.g. 星凱·堤岸)
    if "·" in word:
        parts_w = word.split("·")
        syls = raw_code.split(" ")
        if len(syls) == sum(len(p) for p in parts_w):
            rebuilt: list[str] = []
            idx = 0
            for pi, seg in enumerate(parts_w):
                if pi > 0:
                    rebuilt.append(";2")
                rebuilt.extend(syls[idx : idx + len(seg)])
                idx += len(seg)
            return rebuilt

    # General DP alignment on the spaceless concatenation against single_map
    compact = raw_code.replace(" ", "")
    n = len(word)
    memo: dict[tuple[int, int], list[str] | None] = {}

    def dfs(wi: int, ci: int) -> list[str] | None:
        if wi == n and ci == len(compact):
            return []
        if wi == n or ci >= len(compact):
            return None
        key = (wi, ci)
        if key in memo:
            return memo[key]
        ch = word[wi]
        cands = sorted(single_map.get(ch, set()), key=len, reverse=True)
        for cand in cands:
            if compact.startswith(cand, ci):
                tail = dfs(wi + 1, ci + len(cand))
                if tail is not None:
                    res = [cand] + tail
                    memo[key] = res
                    return res
        memo[key] = None
        return None

    return dfs(0, 0)


def build(verify: bool = True) -> dict:
    raw_entries: list[tuple[str, str, int]] = []
    dict_version = "unknown"
    dict_date_comment = ""
    header_ended = False

    stats = {
        "raw_rows": 0,
        "dropped_hash_shortcuts": 0,
        "dropped_pua": 0,
        "dropped_non_cjk_punct": 0,
        "dropped_explicit": 0,
        "fixed_explicit": 0,
        "fixed_resplit": 0,
        "deduped": 0,
        "added_from_zhhk": 0,
    }

    with PRIMARY_DICT.open("r", encoding="utf-8") as f:
        for ln, line in enumerate(f, 1):
            s = line.strip()
            if not header_ended:
                if ln == 1 and s.startswith("#"):
                    dict_date_comment = s.lstrip("#").strip()
                if s.startswith("version:"):
                    dict_version = s.split(":", 1)[1].strip().strip('"').strip("'")
                if s == "...":
                    header_ended = True
                continue
            if not s or s.startswith("#"):
                continue
            parts = line.rstrip("\r\n").split("\t")
            if len(parts) < 2:
                continue
            stats["raw_rows"] += 1
            word = parts[0]
            code = parts[1].strip()
            weight = int(parts[2]) if len(parts) >= 3 and parts[2].isdigit() else 0

            # 1. Drop legacy EasyDots # shortcuts
            if "#" in code:
                stats["dropped_hash_shortcuts"] += 1
                continue

            # 2. Drop PUA entries
            if any(is_pua(ch) for ch in word):
                stats["dropped_pua"] += 1
                continue

            # 3. Apply explicit fixes
            if (word, code) in EXPLICIT_FIXES:
                replacement = EXPLICIT_FIXES[(word, code)]
                if replacement is None:
                    stats["dropped_explicit"] += 1
                    continue
                code = replacement
                stats["fixed_explicit"] += 1

            # 4. Drop pure non-CJK rows (e.g. single or multi-char punctuation handled by dedicated punctuation rules)
            if not any(is_cjk(ch) for ch in word):
                stats["dropped_non_cjk_punct"] += 1
                continue

            raw_entries.append((word, code, weight))

    # Build single-char syllable lookup for resplitting the 18 concatenated entries
    single_map: dict[str, set[str]] = collections.defaultdict(set)
    for word, code, _ in raw_entries:
        if len(word) == 1:
            single_map[word].add(code)

    # Curated additions from zh-hk-reference.ctb (e.g. 嚤, 膥, 裇, 鈪, 噼, 囖, 嘣...)
    zhhk_adds = parse_zhhk_additions(ZHHK_REF)
    for ch, code in zhhk_adds:
        if ch not in single_map:
            single_map[ch].add(code)
            raw_entries.append((ch, code, 100000))
            stats["added_from_zhhk"] += 1

    # Also add single-char readings that appear only in multi-char words if needed
    # Normalize every entry so len(code.split(' ')) == len(word)
    normalized: list[tuple[str, str, int]] = []
    unresolved: list[tuple[str, str]] = []

    for word, code, weight in raw_entries:
        syls = code.split(" ")
        if len(syls) != len(word):
            resplit = split_concatenated_word(word, code, single_map)
            if resplit is not None and len(resplit) == len(word):
                code = " ".join(resplit)
                stats["fixed_resplit"] += 1
            else:
                unresolved.append((word, code))
                continue
        normalized.append((word, code, weight))

    if unresolved:
        print(f"ERROR: {len(unresolved)} unresolved entries:", file=sys.stderr)
        for u in unresolved[:20]:
            print(" ", u, file=sys.stderr)
        sys.exit(1)

    # Sort descending by weight (stable), deduplicate exact (word, code) pairs keeping highest weight
    normalized.sort(key=lambda item: item[2], reverse=True)
    seen: set[tuple[str, str]] = set()
    final_entries: list[tuple[str, str]] = []
    single_chars: set[str] = set()
    multi_words: set[str] = set()
    single_cell_chars: set[str] = set()

    for word, code, _weight in normalized:
        key = (word, code)
        if key in seen:
            stats["deduped"] += 1
            continue
        seen.add(key)
        final_entries.append(key)
        if len(word) == 1:
            single_chars.add(word)
            if len(code) == 1:
                single_cell_chars.add(word)
        else:
            multi_words.add(word)

    # Verification checks (explicit ValueError instead of assert so `python -O` cannot bypass)
    if verify:
        def check(cond: bool, msg: str) -> None:
            if not cond:
                raise ValueError(msg)

        for word, code in final_entries:
            check("#" not in code, f"Hash shortcut leaked: {word}\t{code}")
            check(not any(is_pua(c) for c in word), f"PUA leaked: {word}\t{code}")
            if len(word) == 1:
                check(word not in EXCLUDED_SIMPLIFIED, f"Excluded simplified leaked: {word}")
            syls = code.split(" ")
            check(len(syls) == len(word), f"Syllable count mismatch: {word} ({len(word)}) vs {code} ({len(syls)})")
            for syl in syls:
                check(len(syl) >= 1, f"Empty syllable: {word}\t{code}")
                for ch in syl:
                    check(ch in VALID_NABCC_CHARS, f"Invalid NABCC char {ch!r} in {word}\t{code}")

        # Spot-check critical multi-char words & fixes
        lookup = collections.defaultdict(list)
        for w, c in final_entries:
            lookup[w].append(c)
        check(lookup["銀行"][0] == "g$' h;'", f"Unexpected 銀行: {lookup['銀行']}")
        check(lookup["行動"][0] == "hg' t81", f"Unexpected 行動: {lookup['行動']}")
        check(lookup["行街"][0] == "hc' k+", f"Unexpected 行街: {lookup['行街']}")
        check(lookup["元朗安寧路"][0] == "2' l;, n n0' lv1", f"Unexpected 元朗安寧路: {lookup['元朗安寧路']}")
        check(lookup["新屋嶺第一巷"][0] == "s$ q l0, t%1 j9 h;1", f"Unexpected 新屋嶺第一巷: {lookup['新屋嶺第一巷']}")
        check(lookup["後腦杓"][0] == 'h*1 nv, s["', f"Unexpected 後腦杓: {lookup['後腦杓']}")
        check(lookup["星凱·堤岸"][0] == "s0 h<a ;2 )%' gn1", f"Unexpected 星凱·堤岸: {lookup['星凱·堤岸']}")
        check(lookup["我"][0] == "go,", f"Unexpected 我: {lookup['我']}")
        check(lookup["的"][0] == "tr", f"Unexpected 的: {lookup['的']}")
        check(lookup["嚤"][0] == "mo", f"Unexpected 嚤: {lookup['嚤']}")
        check(lookup["膥"][0] == "xs", f"Unexpected 膥: {lookup['膥']}")
        check(lookup["裇"][0] == "sx", f"Unexpected 裇: {lookup['裇']}")
        check(lookup["鈪"][0] == 'gk"', f"Unexpected 鈪: {lookup['鈪']}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    tsv_bytes = ("\n".join(f"{w}\t{c}" for w, c in final_entries) + "\n").encode("utf-8")
    # Use deterministic mtime=0 so builds are reproducible across CI runs
    gz_bytes = gzip.compress(tsv_bytes, compresslevel=9, mtime=0)
    OUT_GZ.write_bytes(gz_bytes)

    sha256_gz = hashlib.sha256(gz_bytes).hexdigest()
    sha256_raw = hashlib.sha256(tsv_bytes).hexdigest()

    meta = {
        "id": "dimsum-cantonese-braille",
        "name": "點心粵語點字字庫",
        "version": f"{dict_version}.1",
        "sourceVersion": dict_version,
        "sourceNote": dict_date_comment,
        "builtAt": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "entryCount": len(final_entries),
        "uniqueSingleChars": len(single_chars),
        "uniqueMultiCharWords": len(multi_words),
        "singleCellZeroInitialChars": len(single_cell_chars),
        "rawSizeBytes": len(tsv_bytes),
        "gzipSizeBytes": len(gz_bytes),
        "sha256": sha256_gz,
        "rawSha256": sha256_raw,
        "stats": stats,
    }
    OUT_META.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return meta


def main() -> None:
    parser = argparse.ArgumentParser(description="Build Dimsum Cantonese Braille dictionary asset.")
    parser.add_argument("--verify", action="store_true", help="Run strict verification assertions.")
    args = parser.parse_args()
    meta = build(verify=args.verify)
    print(json.dumps(meta, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
