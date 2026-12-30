# AGENTS.md — AI Coding Agent & Contributor Guide

Read this file together with [`docs/HANDOFF.md`](./docs/HANDOFF.md) before modifying any code, configuration, workflows, or release assets in **Dimsum Braille Transcribe（點心點譯工具）**.

## 1. Project Identity & Ownership
- **Product Name:** `Dimsum Braille Transcribe - 點心點譯工具` (desktop app title, Windows MSI DisplayName, and Desktop/Start Menu shortcut name MUST start with `D` so screen-reader users can press `D` on the desktop to find it).
- **Developer / Team:** **Dimsum Group**
- **Official Team Website:** `https://www.dimsumbrl.work/` — ALWAYS label neutrally as **「Dimsum Group 官方網站」** (same team behind Dimsum Braille IME).
- **Live Web PWA:** `https://transcribe.dimsumbrl.work` (hosted on Cloudflare Workers static assets; Worker name: `dimsum-braille-transcribe`).
- **Beta Web PWA (`beta.transcribe.dimsumbrl.work`):** Hosted on separate Cloudflare Worker `dimsum-braille-transcribe-beta`. Between beta cycles it runs [`infra/beta-redirect/worker.js`](./infra/beta-redirect/worker.js) (`302 Found` with `Cache-Control: no-store` + self-unregistering `/sw.js`) to route returning beta visitors smoothly to `https://transcribe.dimsumbrl.work` without permanent 301 browser caching; reopen via manual `workflow_dispatch` on [`.github/workflows/deploy-beta-web.yml`](./.github/workflows/deploy-beta-web.yml).
- **Legacy Domain Redirect:** `https://translate.dimsumbrl.work` permanently redirects (`301`) to `https://transcribe.dimsumbrl.work` via [`infra/translate-redirect/worker.js`](./infra/translate-redirect/worker.js) (Cloudflare Worker `dimsum-braille-translator`), which also serves a self-unregistering `/sw.js`.
- **GitHub Repository:** `https://github.com/dimsumgroup/dimsum-braille-transcribe`

## 2. Mandatory Documentation Sync Rule
Whenever you change architecture, GitHub Actions workflows, file formats, keyboard shortcuts, update behavior, punctuation rules, or versioned assets:
1. **Update both `AGENTS.md` and `docs/HANDOFF.md` in the same commit/PR.**
2. If the change affects user-facing behavior or shortcuts, also update [`docs/USER_GUIDE.md`](./docs/USER_GUIDE.md) and `HelpModal` inside [`apps/web/src/components/Dialogs.tsx`](./apps/web/src/components/Dialogs.tsx).
3. If the change affects **UEB Math Braille, LaTeX delimiters/environments, currency protection rules, `.docx`/`.tex`/`.md` math import, `MathSymbolModal`, or `mathExamMode`**, you MUST update BOTH [`docs/MATH_GUIDE.md`](./docs/MATH_GUIDE.md) AND [`apps/web/src/components/MathGuideContent.tsx`](./apps/web/src/components/MathGuideContent.tsx) (the `數學與 LaTeX 指南` tab in `HelpModal`) in the same commit/PR, and verify any added/modified Braille examples verbatim against the real engine (`@dimsum/core`).

## 3. Strict Forbidden Wording & Branding Rules
Check every user-facing UI string, help modal, documentation file, and release note against these rules:
- **NEVER use `空方`** — always use **`空格`** (e.g., `尾隨空格`).
- **NEVER use `壓印`** — always use **`格式化點字 (.brf)`** or **`點字打印機`**.
- **NEVER claim affiliation with or continuation of HKBU BRITE / 「亮點」** — `.brt` import exists solely for user convenience and compatibility.
- **NEVER use `打造`**.
- **NEVER expose `zh-TW` (or locale suffixes) in release filenames, UI text, or docs** — Windows MSI files MUST follow `Dimsum-Braille-Transcribe_<version>_x64_Setup.msi`. Note: `"language": "zh-TW"` in [`tauri.conf.json`](./apps/desktop/src-tauri/tauri.conf.json) and [`tauri.windows.conf.json`](./apps/desktop/src-tauri/tauri.windows.conf.json) is ONLY an internal WiX technical requirement (WiX supports `zh-TW`/CP950 and not `zh-HK`); [`.github/workflows/release.yml`](./.github/workflows/release.yml) automatically renames the uploaded `.msi` to strip the locale tag.
- **NEVER add old-version uninstall reminders** to release notes or update prompts.
- **NEVER use `明眼文字` / `明眼純文字`** — always use **`印刷字`** (e.g., `匯出印刷字檔 (.txt)`).

## 4. Core Architectural & Accessibility Invariants
1. **Screen-Reader-First Focus Mode (`NVDA` / `JAWS` / `VoiceOver`):**
   - Root container keeps `role="application"` so screen readers enter focus/application mode immediately instead of intercepting letter keys in browse mode.
   - Startup auto-focus lands on `#text-editor`. All modals MUST use `AccessibleModal` (focus trap, `Escape` close, focus restoration back to the active editor).
   - Never rely on top page banners to announce updates or actions (screen-reader users stay in focus mode inside the editors). Use accessible modals, ARIA live announcements (`announce()`), native OS menus, and explicit shortcuts.
   - Desktop native menu bars live in [`apps/desktop/src-tauri/src/menu.rs`](./apps/desktop/src-tauri/src/menu.rs) with Windows `Alt` / `F10` / `Alt+F/E/T/O/V/H` Win32 `WM_SYSCOMMAND` `SC_KEYMENU` activation and macOS `AppMenu`.
2. **CJK IME & Braille Input Guards:**
   - `#text-editor` uses uncontrolled local draft during IME composition (`isTextComposingRef` / `localTextDraft` in [`apps/web/src/App.tsx`](./apps/web/src/App.tsx)) so Chinese IME composition is never aborted.
   - `#braille-editor` rejects non-Braille text (CJK, full-width, Bopomofo, emoji) via `filterValidBrailleInput` and blocks stray non-Perkins keys when Perkins mode (`F D S J K L + Space`) is enabled.
3. **Non-Blocking Async Tauri Commands (File Dialogs & RAW Printers):**
   - `open_document_file`, `open_insert_file`, `save_binary_file`, `list_printers`, and `print_raw_braille` in [`apps/desktop/src-tauri/src/lib.rs`](./apps/desktop/src-tauri/src/lib.rs) MUST remain `#[tauri::command] async fn` using `.set_parent(&win)` (for dialogs), callback-based `.pick_file` / `.save_file`, and `tauri::async_runtime::spawn_blocking`. Never switch back to sync `fn` / `blocking_pick_file` — blocking the Win32 main UI thread freezes NVDA/JAWS.
4. **Cantonese Braille Output & Formatting Rules:**
   - Zero-initial 1st/7th tone single-cell characters store bare codes in `dimsum_dict.tsv.gz`; [`packages/core/src/cantonese/forward.ts`](./packages/core/src/cantonese/forward.ts) appends the trailing blank (`⠀`) during translation output, and [`packages/core/src/document/formatter.ts`](./packages/core/src/document/formatter.ts) wraps at 40×26 without splitting a single multi-cell CJK character across lines.
   - Cantonese Chinese punctuation rules currently live in [`packages/core/src/cantonese/punctuation.ts`](./packages/core/src/cantonese/punctuation.ts); English/computer Braille punctuation is handled by official `liblouis` WASM.
   - `data/sources/zh-hk-reference.ctb` is used ONLY by `scripts/build_dict.py` to supplement 30 curated Hong Kong Traditional Cantonese characters (`CURATED_ZHHK_ADDITIONS`, strictly excluding simplified chars). It does NOT control runtime punctuation.
5. **`.bxb` Project Format, Insert File & Filename Tracking:**
   - `.bxb` is the native project save format; `.brt` is read-only import (must always prompt/save as `.bxb`, never overwrite `.brt`, and `.brt` is excluded from `插入檔案…`).
   - **Insert File (`插入檔案…`, `Ctrl+I` / `Cmd+I`, `file:insert`):** merges `.bxb`/`.docx`/`.rtf`/`.tex`/`.md`/`.brf`/`.brl`/`.txt` paragraphs into the active project via [`insertDocumentParagraphs`](./packages/core/src/document/insert.ts), [`engineService.parseFileForInsert`](./apps/web/src/services/engineService.ts), and `InsertFileModal` (supports cursor paragraph-safe placement, document start/end, optional leading page break, and `Ctrl+Z` undo; preserves host title, layout, custom dictionary, and never disables an already-enabled `mathExamMode`).
   - Saving or opening `.bxb` MUST immediately sync the real filename (`extractFileName` / `stripDocumentExtension`), `doc.metadata.title`, `document.title`, mode metadata (`defaultMode`/`englishSubMode`/`mathExamMode`), and ARIA announcement.
   - Desktop binds `currentBxbPath` and applies `ensure_single_extension` in Rust (`lib.rs`) so dotted filenames still get `.bxb`.
   - Web PWA uses Chromium File System Access API (`showSaveFilePicker` / `showOpenFilePicker` via `currentWebFileHandle` in [`platform.ts`](./apps/web/src/services/platform.ts)) for real filename tracking and in-place `Ctrl+S`, falling back to Blob download / `<input type="file">` on Firefox/Safari.
6. **Unsaved Changes Confirmation:**
   - Desktop tracks `has_unsaved` in `AppCloseState` and intercepts `WindowEvent::CloseRequested`, `file:quit` (`CmdOrCtrl+Q`), Finder/Explorer file open (`consumePendingDesktopFile`), and drag-and-drop file opens to open `UnsavedChangesModal` (`close` / `new` / `open`). Web registers `beforeunload` when `dirty` is true and guards drag-and-drop opens too.
7. **Three-Channel Independent Update Policy (with Per-Table Pinning & Archive Rollback):**
   - **Web PWA:** Silently checks `tables-manifest.json` + SHA-256 to auto-update **unpinned** Cantonese & English tables; listens for Service Worker `controllerchange` and silently reloads ONLY when the user has not interacted (`!hasUserInteractedRef && !dirty && !hasTextContent && activeDialog === null`). Users can independently pin either table, switch to any archived version in `history[]` (`tables/archive/`), or roll back offline to `<key>_prev` so reloads never overwrite their chosen version.
   - **Desktop (Windows / macOS):** Works completely offline; NEVER auto-overwrites tables or binaries. Cached tables are loaded when explicitly pinned (`cantonesePinned`/`englishPinned`) OR when `compareVersions(cached, bundled) >= 0` (`tableStore.ts`) so upgrading the app never regresses unpinned caches. Updating a table automatically backs up `<key>.bin` to `<key>_prev.bin` in `storage.rs` for offline per-table rollback, and `reset_cached_table` resets a single table without touching the other. On launch, checks both tables and GitHub Releases (`updater.rs`). If unpinned updates exist, pops `StartupUpdateModal` (with `立即前往更新中心` / `稍後提醒` / `略過此版本`) ONLY if idle and not skipped, syncs the native `說明(H)` & `工具與檢視(V)` menu labels with `（有新版本）`, and exposes `Ctrl+Shift+U` / `Cmd+Shift+U`.
8. **Desktop CSP, No-SW & Release Rules:**
   - [`tauri.conf.json`](./apps/desktop/src-tauri/tauri.conf.json) CSP MUST retain `'wasm-unsafe-eval' 'unsafe-eval'` in `script-src` so both `liblouis.wasm` and `mathcat.wasm` can instantiate in Windows WebView2 and macOS WKWebView.
   - Desktop Vite builds (`TAURI_ENV_PLATFORM` or `DISABLE_PWA=1` in [`apps/web/vite.config.ts`](./apps/web/vite.config.ts)) MUST NOT emit `sw.js`.
   - Windows installer uses **MSI only** (NSIS `.exe` is intentionally omitted to avoid dual install paths and CSP/SmartScreen issues).
   - [`.github/workflows/release.yml`](./.github/workflows/release.yml) runs a `prepare-and-verify` preflight job (dictionary/manifest, WiX CP950, 6-file version & pre-release `wix.version`/`bundleVersion` consistency, typecheck/tests, no-SW Desktop build, and single GitHub Release creation passing `releaseId` to eliminate dual-runner `422` races), automatically sets `prerelease: true` for tags containing `-` (e.g. `v0.2.0-beta.1`) so `/releases/latest` is not hijacked, and supports `workflow_dispatch` desktop artifact builds (including macOS `.app.tar.gz`) with normalized filenames.
   - Windows `.bxb` file association uses [`wix/file-assoc.wxs`](./apps/desktop/src-tauri/wix/file-assoc.wxs) + [`tauri.windows.conf.json`](./apps/desktop/src-tauri/tauri.windows.conf.json) (non-advertised ASCII ProgID `DimsumBrailleTranscribe.bxb`). macOS `fileAssociations` live in [`tauri.macos.conf.json`](./apps/desktop/src-tauri/tauri.macos.conf.json) and `RunEvent::Opened` in `lib.rs` (kept under `#[cfg(any(target_os = "macos", target_os = "ios", target_os = "android"))]`).
9. **UEB Mathematics Braille (`MathCAT v0.7.8` WASM) Rules:**
   - Do **NOT** create a standalone isolated pure-math base mode. Unambiguous math auto-translates within Cantonese (`C`) and English (`ueb-*`/`us-*`) modes via [`packages/core/src/math/`](./packages/core/src/math/) and `MathCAT v0.7.8` WASM ([`packages/core/assets/mathcat/`](./packages/core/assets/mathcat/)).
   - Document-level toggle **`數學試卷（算式優先）` (`mathExamMode`, `Alt+5`)** defaults to `false`, persists in `.bxb` `metadata.mathExamMode`, auto-enables when importing `.docx` files containing equations (Word OMML `<m:oMath>`, MathType / Equation 3.0 OLE MTEF v3/v5, `<w:vertAlign>`, `Symbol` font / `<w:sym>`), and auto-resets to `false` when opening plain non-math `.docx` files (`mathCount === 0`). When OFF, keyboard `-`, `–`, `/`, `^`, `_` protect non-math text such as `2025-2026`, `男/女`, `3/5`, and `exam_01`. Even when ON, `isProtectedNonMathSpan` in [`mathDetector.ts`](./packages/core/src/math/mathDetector.ts) protects standard HK exam headers/metadata (academic years, dates, clock times/ranges, HKDSE/TSA/school paper codes, grade/form/question/page ranges, HK class names `6A`/`4A / 4B`, MCQ option slash lists, and HK phone numbers). Importing `.docx`/`.tex`/`.md` in `comp6`/`comp8` retains Computer Braille mode and adds an `Alt+4` switch reminder in `notice`.
   - Left-pane print text uses 做法 C hybrid representation (simple expressions inline; complex fractions/radicals with `\frac`/`√(...)`) and offers an accessible **`MathSymbolModal`** (`Ctrl/Cmd+Shift+M`). Compound SI units (`60 km/h`, `9.8 m/s^2`, `2.5 g/cm^3`) emit inline UEB solidus (`<mo>/</mo>`) rather than stacked `<mfrac>`.
   - Chinese–Math spacing inserts 1 Braille blank (`⠀`) around math runs adjacent to Chinese text and suppresses the trailing blank before non-spaced Chinese punctuation (`，`, `。`, `；`, `：`, `、` etc.); en-dash `–` inside math/coordinates (`2x^2 – 3x`, `(–4, –1)`, `–123`) translates as UEB minus (`⠐⠤`), middle dot `·` between math atoms (`a²·a³`) maps to dot operator (`⋅`, keeping Chinese names untouched), and [`normalizeSymbolPuaMath`](./packages/core/src/math/symbolFontMap.ts) normalizes pasted Windows `Symbol` PUA glyphs 1-to-1 while preserving Wingdings bullets.
   - **LaTeX support:** delimited LaTeX (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`, and math environments such as `cases`/`pmatrix`/`align`) is located by [`latex.ts`](./packages/core/src/math/latex.ts) (`findLatexSpans`), converted to Presentation MathML by **Temml** (MIT, `latexToMathml`) and then translated by MathCAT. Delimited LaTeX is explicit math and ignores `mathExamMode`; bare commands unknown to the linear parser (`\int`, `\sum`, `\begin{...}`) also go through Temml (`needsTemml`), while simple `\frac`/`\sqrt`/`^`/`_` keep the teacher-verified linear parser. Currency (`$50`, `HK$100`, `US$20`, `\$`) MUST stay protected (Pandoc rules: opener not followed by whitespace nor preceded by a letter/digit; closer not preceded by whitespace nor followed by a digit). A delimited span containing Chinese is NOT treated as LaTeX. `.tex` / `.md` import lives in [`codecs/tex.ts`](./packages/core/src/codecs/tex.ts) (text extractor only; macros are not expanded).
   - [`scripts/build_manifest.py`](./scripts/build_manifest.py) copies `mathcat.wasm` + `mathcat.mjs` into `apps/web/public/mathcat/` and emits the `"math"` entry in `tables-manifest.json`.

## 5. Directory Map
| Path | Purpose |
| :--- | :--- |
| `data/sources/` | Primary Cantonese source lexicon (`dimsum_cb_spaces_sorted_fixed.dict.yaml`) & HK ref table (`zh-hk-reference.ctb`) |
| `scripts/` | Python/Shell/C/Rust build pipeline (`build_dict.py`, `build_manifest.py`, `build_liblouis_wasm.sh`, `liblouis_wasm_bridge.c`, `build_mathcat_wasm.sh`, `mathcat-wasm/`) |
| `packages/core/` | `@dimsum/core` — pure TypeScript bidirectional Cantonese + liblouis WASM + MathCAT v0.7.8 UEB Math WASM engine, 40×26 formatter, codecs (`.bxb`, `.brt`, `.brf`, `.brl`, `.docx` with OMML/MTEF, `.rtf`, `.tex`/`.md` import, `.txt`), manifest & SHA-256 helpers |
| `apps/web/` | `@dimsum/web` — accessible React + Vite PWA UI shared by both Web (`transcribe.dimsumbrl.work`) and Tauri Desktop |
| `apps/desktop/` | `@dimsum/desktop` — Tauri v2 Rust backend (async file dialogs, native Win32/AppKit menus, RAW embosser printing, table cache, GitHub update check, WiX/macOS packaging) |
| `docs/` | `USER_GUIDE.md` (end-user manual), `MATH_GUIDE.md` (UEB math Braille & LaTeX guide), & `HANDOFF.md` (engineering + AI handoff guide) |
| `.github/workflows/` | `ci.yml` (Node 24 actions, WiX CP950 & Desktop no-SW checks), `deploy-web.yml` (`main`-guarded + tests + concurrency), `deploy-beta-web.yml` (`feat/ueb-math`-guarded + tests + concurrency), `release.yml` (`prepare-and-verify` preflight + single Release creation + normalized assets), `check-liblouis-update.yml` (monthly upstream `liblouis` + `MathCAT` crates.io update checker) |
| `infra/translate-redirect/` | Legacy `translate.dimsumbrl.work` 301 redirect Cloudflare Worker |

## 6. Verification & Build Commands
Run from repository root:
```bash
# 0. (Only when updating MathCAT Rust/WASM wrapper; requires wasm32-unknown-unknown target)
pnpm build:mathcat

# 1. Rebuild & verify Cantonese dictionary + tables manifest (set PYTHONUTF8=1 on Windows/non-UTF8 locales)
PYTHONUTF8=1 python3 scripts/build_dict.py --verify
PYTHONUTF8=1 python3 scripts/build_manifest.py

# 2. TypeScript check & all JS/TS tests
pnpm typecheck
pnpm test

# 3. Verify Desktop build has NO sw.js, and Web PWA build HAS sw.js
TAURI_ENV_PLATFORM=windows pnpm build && test ! -f apps/web/dist/sw.js
pnpm build && test -f apps/web/dist/sw.js

# 4. Rust backend tests
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml

# 5. Validate WiX XML & CP950 compatibility for Windows MSI builds
python3 -c "import xml.etree.ElementTree as ET; t=open('apps/desktop/src-tauri/wix/file-assoc.wxs', encoding='utf-8').read(); ET.fromstring(t); t.encode('cp950'); print('WiX OK')"
```

## 7. Release & Dictionary Update Checklists
- **Dictionary-only update (zero app rebuild required):**
  1. Archive the outgoing `packages/core/assets/dimsum_dict.tsv.gz` as `packages/core/assets/archive/cantonese/dimsum_dict-<old-version>.tsv.gz` and append its entry to [`packages/core/assets/archive/index.json`](./packages/core/assets/archive/index.json) (all historical versions are retained without cap so teachers can switch back to any previous version).
  2. Edit `data/sources/dimsum_cb_spaces_sorted_fixed.dict.yaml` and **increment `version:` on line 5** (e.g. `"7.0"` → `"7.1"`).
  3. Push to `main`. `deploy-web.yml` runs `build_dict.py --verify` + `build_manifest.py` and deploys to `transcribe.dimsumbrl.work`.
  4. Future Desktop installer builds (`release.yml`) also auto-compile the latest `.dict.yaml` into the installer bundle.
- **Full Desktop + Web App Release (`vX.Y.Z` or pre-release `vX.Y.Z-beta.N`):**
  1. Bump the version string in **all 6 files** consistently:
     - `package.json`
     - `apps/web/package.json`
     - `apps/desktop/package.json`
     - `apps/desktop/src-tauri/tauri.conf.json`
     - `apps/desktop/src-tauri/Cargo.toml`
     - `apps/web/src/services/platform.ts` (`APP_VERSION`)
  2. **Pre-release MSI / macOS rule:** Because Windows Installer `ProductVersion` forbids `-beta.N` suffixes, whenever `version` contains a pre-release hyphen (e.g. `0.2.0-beta.1`), MUST set a strictly monotonic numeric `bundle.windows.wix.version` in [`tauri.windows.conf.json`](./apps/desktop/src-tauri/tauri.windows.conf.json) (e.g. `"0.1.99.1"`, between `0.1.9` and `0.2.0`) and `bundle.macOS.bundleVersion` in [`tauri.macos.conf.json`](./apps/desktop/src-tauri/tauri.macos.conf.json) so WiX MSI compiles and preserves MajorUpgrade ordering. Clear/reset both overrides before shipping final stable `0.2.0`.
  3. Run Section 6 checks locally and verify Web UI behavior via browser E2E if UI changed.
  4. Update `AGENTS.md`, `docs/HANDOFF.md`, and `docs/USER_GUIDE.md` if applicable.
  5. For beta testing: push branch `feat/ueb-math` (`deploy-beta-web.yml` updates `https://beta.transcribe.dimsumbrl.work`) and push pre-release tag `vX.Y.Z-beta.N` (creates GitHub Pre-release without hijacking `/releases/latest`). For stable releases: commit & push `main`, then create annotated tag `vX.Y.Z` and push (`git tag -a vX.Y.Z -m "vX.Y.Z" && git push origin vX.Y.Z`).
  6. Note CI pitfalls: macOS runner uses bash 3.2 (do NOT use `mapfile`); Windows runner needs `python` + `PYTHONUTF8=1`.
