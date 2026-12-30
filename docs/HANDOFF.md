# 點心點譯工具（Dimsum Braille Transcribe）工程交接與 AI 協作指南

本文件提供給未來接手維護本專案的工程師、點心團隊成員，以及協助開發的 AI Coding Agents（配合根目錄 [`AGENTS.md`](../AGENTS.md) 一同使用）。

> **同步維護規則（重要）**：每次對程式架構、工作流程、檔案格式、快捷鍵、字庫規則、標點設定或自動部署流程做出變動時，**必須於同一次 Commit 一併更新本文件與 [`AGENTS.md`](../AGENTS.md)**；涉及使用者操作或快捷鍵時，亦須同步更新 [`docs/USER_GUIDE.md`](./USER_GUIDE.md) 與 [`Dialogs.tsx`](../apps/web/src/components/Dialogs.tsx) 內的 `HelpModal`。

---

## 1. 專案現況與線上資源

| 項目 | 說明 |
| :--- | :--- |
| **團隊名稱** | Dimsum Group |
| **官方團隊網站** | <https://www.dimsumbrl.work/>（介面與文件中一律標示為「Dimsum Group 官方網站」） |
| **線上網頁版（PWA）** | <https://transcribe.dimsumbrl.work>（Cloudflare Workers 靜態資產託管，Worker 名稱：`dimsum-braille-transcribe`） |
| **線上網頁測試版（Beta PWA）** | <https://beta.transcribe.dimsumbrl.work>（獨立測試 Worker 名稱：`dimsum-braille-transcribe-beta`，隨 `feat/ueb-math` 自動部署） |
| **舊網址永久導向** | `https://translate.dimsumbrl.work` → `301` 永久導向至 `https://transcribe.dimsumbrl.work`（Worker 名稱：`dimsum-braille-translator`，程式碼位於 [`infra/translate-redirect/worker.js`](../infra/translate-redirect/worker.js)，並提供自我反註冊的 `/sw.js` 清理舊快取） |
| **GitHub 倉庫** | <https://github.com/dimsumgroup/dimsum-braille-transcribe> |
| **桌面版產品與捷徑名稱** | `Dimsum Braille Transcribe - 點心點譯工具`（以 `D` 開頭，方便讀屏使用者於桌面按 `D` 鍵快速定位） |
| **Windows 安裝包格式** | 僅發佈 `.msi`（`Dimsum-Braille-Transcribe_<version>_x64_Setup.msi`），統一安裝於 `Program Files` |
| **macOS 安裝包格式** | 通用 `.dmg`（Apple Silicon `aarch64` + Intel `x86_64`） |
| **GitHub Actions 所需 Secrets** | `CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`（設定於 GitHub Repository Secrets，**切勿將任何真實 Token 寫入程式碼或文件**） |

---

## 2. 專案架構與完整檔案地圖

本專案為 pnpm Monorepo，**網頁版（React + Vite）與桌面版（Tauri v2）共用同一套核心引擎與前端介面**：

### 2.1 根目錄與文件
- [`package.json`](../package.json)、[`pnpm-workspace.yaml`](../pnpm-workspace.yaml)、[`pnpm-lock.yaml`](../pnpm-lock.yaml)：管理整體 Monorepo 套件與建置／測試腳本。
- [`tsconfig.base.json`](../tsconfig.base.json)、[`.gitignore`](../.gitignore)：TypeScript 基礎設定與版本控制忽略清單。
- [`AGENTS.md`](../AGENTS.md)：AI Coding Agent 專用開發規範、禁忌用語清單與驗證指令。
- [`docs/HANDOFF.md`](./HANDOFF.md)：本工程與 AI 交接文件。
- [`docs/USER_GUIDE.md`](./USER_GUIDE.md)：使用者操作說明書（對應程式內按 `F1` 開啟的指南）。
- [`README.md`](../README.md)、[`LICENSE`](../LICENSE)：專案首頁簡介與 MIT 開源授權條款。

### 2.2 `packages/core/`（`@dimsum/core` — 純 TypeScript 轉譯與排版核心）
- `src/braille/`
  - [`encoding.ts`](../packages/core/src/braille/encoding.ts)：Unicode 六點點字（`U+2800–U+28FF`）與 NABCC ASCII 碼雙向轉換，以及點字編輯區合法字元過濾（`isValidBrailleInputChar` / `filterValidBrailleInput`）。
- `src/cantonese/`
  - [`dictionary.ts`](../packages/core/src/cantonese/dictionary.ts)：載入壓縮字庫 `dimsum_dict.tsv.gz`，提供詞條查找與個人／文件自訂詞庫合併查詢。
  - [`syllables.ts`](../packages/core/src/cantonese/syllables.ts)：粵語聲母、韻母、聲調與零聲母第一／七聲單格字判斷。
  - [`punctuation.ts`](../packages/core/src/cantonese/punctuation.ts)：中文全形標點、括號引號、常用符號及上下文前後空格規則（含雙向對照）。
  - [`forward.ts`](../packages/core/src/cantonese/forward.ts)：粵語最長詞正向轉譯引擎、多音字候選與零聲母單格字尾隨空格輸出。
  - [`reverse.ts`](../packages/core/src/cantonese/reverse.ts)：粵語點字反向轉譯回繁體中文。
- `src/english/`
  - [`liblouisEngine.ts`](../packages/core/src/english/liblouisEngine.ts)：封裝官方 `liblouis` WebAssembly 模組，支援 UEB G1/G2、US G1/G2、Comp6、Comp8 英文與電腦點字雙向轉譯。
- `src/math/`
  - [`mathcatEngine.ts`](../packages/core/src/math/mathcatEngine.ts)：封裝 DAISY `MathCAT v0.7.8` WebAssembly 模組，將 Presentation MathML 轉譯為 ICEB UEB 數學點字（Grade 1 / Grade 2）。
  - [`xmlMiniDom.ts`](../packages/core/src/math/xmlMiniDom.ts)：零依賴輕量級命名空間 XML 解析器（供 `.docx` 與 OMML 抽取共用）。
  - [`symbolFontMap.ts`](../packages/core/src/math/symbolFontMap.ts)：Windows `Symbol` 字型／PUA（`0xF020..0xF0FF`）、`MT Extra`、`w:sym` 與 Unicode 數學粗斜體正規化對照表。
  - [`ommlToMathml.ts`](../packages/core/src/math/ommlToMathml.ts)：Microsoft Word OMML（`<m:oMath>` / `<m:oMathPara>`）轉 MathML 與做法 C 可讀算式文字轉換器。
  - [`mtefToMathml.ts`](../packages/core/src/math/mtefToMathml.ts)：純 TypeScript OLE2 / CFB `Equation Native` 萃取器與 MathType / Equation 3.0（MTEF v3 & v5）二進位解析器。
  - [`linearMathToMathml.ts`](../packages/core/src/math/linearMathToMathml.ts)：將左欄做法 C 線性算式（`\frac`、`\sqrt`、`√(...)`、`^`、`_`、`–` 減號、單位與三角／對數）解析為 MathML。
  - [`latex.ts`](../packages/core/src/math/latex.ts)：`findLatexSpans()` 找出 `$...$`／`$$...$$`／`\(...\)`／`\[...\]`／數學環境（`cases`、`pmatrix`、`align` 等）並以 Pandoc 規則保護 `$50`、`HK$100`、`US$20`、`\$`；`latexToMathml()` 以 **Temml v0.14.1（MIT）** 轉標準 MathML 交 MathCAT；`needsTemml()` 判斷未包定界符的進階指令（`\int`、`\sum`、`\begin{...}`）。包含中文的定界範圍不視為 LaTeX。
  - [`mathDetector.ts`](../packages/core/src/math/mathDetector.ts)：在廣東話／英文模式下分段辨識數學算式、區分日常模式與 `mathExamMode`（保護日期、比數與識別字）、保留題號標籤並確保原始文字無損不變。
- `src/translator/`
  - [`mixedTranslator.ts`](../packages/core/src/translator/mixedTranslator.ts)：中英數混排分段協調器，自動分流中文交粵語引擎、英數交 `liblouis`、數學交 `MathCAT`，管理中數前後空格、鎖定詞元與手動選取保護。
- `src/document/`
  - [`model.ts`](../packages/core/src/document/model.ts)：`.bxb` 文件資料模型（段落、詞元及可選 `mathml`、鎖定狀態、縮排、對齊、分頁、文件自訂詞庫與 `mathExamMode` 旗標）。
  - [`formatter.ts`](../packages/core/src/document/formatter.ts)：預設 `40×26` 點字版面斷行、縮排、對齊與分頁排版引擎（保證絕不將單一中文字拆斷到兩行）。
- `src/codecs/`
  - [`bxb.ts`](../packages/core/src/codecs/bxb.ts)：點心點譯專屬專案檔（`.bxb`）讀寫編解碼器。
  - [`brt.ts`](../packages/core/src/codecs/brt.ts)：相容讀取 `.brt` 檔案（僅供匯入，儲存時一律轉存 `.bxb`）。
  - [`brf.ts`](../packages/core/src/codecs/brf.ts)：點字編解碼器（`exportBrailleDocument` 支援 `.brf` 已排版／`.brl` 未排版 × ASCII 大寫／ASCII 小寫／Unicode 點字；讀取相容 ASCII 與 Unicode）。
  - [`docx.ts`](../packages/core/src/codecs/docx.ts)、[`rtf.ts`](../packages/core/src/codecs/rtf.ts)、[`tex.ts`](../packages/core/src/codecs/tex.ts)、[`txt.ts`](../packages/core/src/codecs/txt.ts)：匯入 `.docx`（`extractRichDocx` 支援 Word OMML、MathType MTEF OLE、`<w:vertAlign>` 上下標、`Symbol` 字型及圖片計數）、`.rtf`、`.tex`／`.md` 與多種編碼純文字 `.txt`，以及匯出印刷字純文字。使用者數學操作教學與實例總表見 [`docs/MATH_GUIDE.md`](./MATH_GUIDE.md)。
- `src/updates/`
  - [`manifest.ts`](../packages/core/src/updates/manifest.ts)：比對遠端 `tables-manifest.json` 版本號與 WebCrypto SHA-256 校驗碼驗證（含選用 `"math"` 引擎欄位）。
- `assets/` 與 `tests/`
  - [`assets/dimsum_dict.tsv.gz`](../packages/core/assets/dimsum_dict.tsv.gz)、[`assets/dimsum_dict_meta.json`](../packages/core/assets/dimsum_dict_meta.json)：由 `scripts/build_dict.py` 編譯輸出的壓縮粵語字庫與中繼資料。
  - `assets/liblouis/`：`liblouis.wasm`、`liblouis.mjs`、`english-tables.json.gz` 與底層官方點字表。
  - `assets/mathcat/`：`mathcat.wasm`、`mathcat.mjs` 與 `mathcat-meta.json`。
  - `tests/`：核心轉譯、UEB 數學點字、排版與格式單元測試（Vitest）。

### 2.3 `apps/web/`（`@dimsum/web` — 網頁 PWA 與桌面共用的 React 前端）
- [`src/App.tsx`](../apps/web/src/App.tsx)：核心工作台狀態機、雙視窗編輯同步、CJK IME 組字保護（`isTextComposingRef`／`localTextDraft`）、點字區輸入過濾、Word `<m:oMath>` HTML 剪貼簿貼上與全域快捷鍵（含 `Alt+5` `mathExamMode` 與 `Ctrl/Cmd+Shift+M`）、開檔／存檔與未儲存確認、桌面更新視窗與 PWA 自動靜默重載控制。
- [`src/components/MenuBar.tsx`](../apps/web/src/components/MenuBar.tsx)：網頁版無障礙下拉選單列（桌面版則使用系統原生選單列）。
- [`src/components/Dialogs.tsx`](../apps/web/src/components/Dialogs.tsx)：所有無障礙彈出視窗（手動翻譯、自訂詞庫、插入數學符號與公式 `MathSymbolModal`（附一鍵開啟指南按鈕）、尋找／取代、跳至頁行欄、版面設定、匯出點字檔 `ExportBrailleModal`、列印預覽、字表與程式更新中心、啟動更新通知、未儲存變更提醒、使用者說明 `HelpModal`（含「完整使用者說明文件／數學與 LaTeX 指南／快捷鍵一覽表」三分頁）、關於與版權）。
- [`src/components/MathGuideContent.tsx`](../apps/web/src/components/MathGuideContent.tsx)：程式內建離線「數學與 LaTeX 指南」分頁內容（與 [`docs/MATH_GUIDE.md`](./MATH_GUIDE.md) 保持雙向同步，所有 Unicode／ASCII 點字範例須經實機 `@dimsum/core` 引擎驗證）。
- [`src/hooks/usePerkinsInput.ts`](../apps/web/src/hooks/usePerkinsInput.ts)：Perkins 六鍵並擊輸入法（`F D S J K L + Space`）狀態機與測試。
- [`src/services/engineService.ts`](../apps/web/src/services/engineService.ts)：管理字典、`liblouis` 與 `MathCatEngine` 初始化、各格式檔案匯入（`.docx` 自動偵測公式並開啟 `mathExamMode`，同時同步 `.bxb` 標題），以及線上套用／還原字表更新。
- [`src/services/platform.ts`](../apps/web/src/services/platform.ts)：跨平台適配層（封裝 Tauri `invoke`、瀏覽器 File System Access API 原位存檔與檔名追蹤、傳統下載後備機制與更新略過簽章存取）。
- [`src/services/tableStore.ts`](../apps/web/src/services/tableStore.ts)：網頁版 IndexedDB 與桌面版獨立快取目錄的讀寫、遠端 manifest 檢查與安全還原機制。
- [`vite.config.ts`](../apps/web/vite.config.ts)、[`cloudflare.config.ts`](../apps/web/cloudflare.config.ts)、[`public/_headers`](../apps/web/public/_headers)：Vite 與 PWA 設定（桌面建置時由環境變數停用 `sw.js`）、Cloudflare Workers 網域與靜態資源設定。

### 2.4 `apps/desktop/`（`@dimsum/desktop` — Tauri v2 桌面外殼）
- `src-tauri/src/`
  - [`main.rs`](../apps/desktop/src-tauri/src/main.rs)：Windows／macOS 可執行檔進入點。
  - [`lib.rs`](../apps/desktop/src-tauri/src/lib.rs)：Tauri 核心指令，含非同步無阻塞開啟／儲存對話框（`open_document_file`／`save_binary_file`）、自動補齊 `.bxb` 副檔名（`ensure_single_extension`）、未儲存視窗關閉攔截（`AppCloseState`）、雙擊關聯檔案載入（CLI 參數與 macOS `RunEvent::Opened`），以及選單更新標記命令。
  - [`menu.rs`](../apps/desktop/src-tauri/src/menu.rs)：建置 Windows／macOS 原生選單列（含「插入數學符號與公式（UEB）…」`CmdOrCtrl+Shift+M`、「數學試卷（算式優先）」`Alt+5` 及「說明(H) → 數學與 LaTeX 使用指南…」`help:math-guide`）、Windows `WM_SYSCOMMAND SC_KEYMENU` 原生選單喚起，以及動態更新「（有新版本）」文字（`set_updates_menu_badge`）。
  - [`printer.rs`](../apps/desktop/src-tauri/src/printer.rs)：列出系統打印機並透過 Windows Win32 `winspool.drv` 或 macOS CUPS `lp -o raw` 直接傳送 `.brf` 點字碼。
  - [`storage.rs`](../apps/desktop/src-tauri/src/storage.rs)：桌面版更新字表本機快取原子寫入與還原出廠字表。
  - [`updater.rs`](../apps/desktop/src-tauri/src/updater.rs)：向 GitHub Releases API 查詢最新桌面版版本並比對語意化版本。
- `src-tauri/` 設定與安裝檔打包：
  - [`tauri.conf.json`](../apps/desktop/src-tauri/tauri.conf.json)：共用桌面設定（程式名稱、版本、CSP 安全策略、視窗大小）。
  - [`tauri.windows.conf.json`](../apps/desktop/src-tauri/tauri.windows.conf.json) 與 [`wix/file-assoc.wxs`](../apps/desktop/src-tauri/wix/file-assoc.wxs)：Windows `.msi` 專用 WiX 設定，註冊非廣告式（non-advertised）ASCII ProgID（`DimsumBrailleTranscribe.bxb`）將 `.bxb` 預設關聯至本程式，並將 `.brt`、`.brf`、`.brl` 加入右鍵「開啟檔案」清單。
  - [`tauri.macos.conf.json`](../apps/desktop/src-tauri/tauri.macos.conf.json)：macOS `Info.plist` 專用檔案關聯清單。

### 2.5 資料來源、建置腳本與 GitHub Actions
- [`data/sources/dimsum_cb_spaces_sorted_fixed.dict.yaml`](../data/sources/dimsum_cb_spaces_sorted_fixed.dict.yaml)：點心粵語點字原始字庫（唯一的中文詞條編輯來源）。
- [`data/sources/zh-hk-reference.ctb`](../data/sources/zh-hk-reference.ctb)：參考點字表，目前僅供 `build_dict.py` 補齊 30 個香港粵語繁體漢字之用。
- [`scripts/build_dict.py`](../scripts/build_dict.py)：清理、驗證並壓縮粵語字庫成 `packages/core/assets/dimsum_dict.tsv.gz`。
- [`scripts/build_liblouis_wasm.sh`](../scripts/build_liblouis_wasm.sh) & [`scripts/liblouis_wasm_bridge.c`](../scripts/liblouis_wasm_bridge.c)：從官方 C 原始碼編譯 `liblouis.wasm` 與 `english-tables.json.gz`。
- [`scripts/build_mathcat_wasm.sh`](../scripts/build_mathcat_wasm.sh) & `scripts/mathcat-wasm/`：將 DAISY `MathCAT v0.7.8`（Rust + C-ABI）編譯為 `packages/core/assets/mathcat/mathcat.wasm`。
- [`scripts/build_manifest.py`](../scripts/build_manifest.py)：產生 SHA-256 驗證清單 `tables-manifest.json`（含 `"math"` 引擎欄位），並複製 `liblouis/`、`mathcat/` 與詞庫資產至 `apps/web/public/`。
- [`.github/workflows/ci.yml`](../.github/workflows/ci.yml)：每次推播執行字庫與 manifest 驗證、TypeScript 檢查、Vitest 與三平台 Rust 測試。
- [`.github/workflows/deploy-web.yml`](../.github/workflows/deploy-web.yml)：推播至 `main` 時自動重編字庫與 manifest、建置 PWA 並部署至 `transcribe.dimsumbrl.work`。
- [`.github/workflows/deploy-beta-web.yml`](../.github/workflows/deploy-beta-web.yml)：推播至 `feat/ueb-math` 測試分支時自動建置 PWA 並部署至 `beta.transcribe.dimsumbrl.work`。
- [`.github/workflows/release.yml`](../.github/workflows/release.yml)：建立 `v*` 標籤時，自動重編最新字庫與 manifest、編譯 Windows `.msi` 與 macOS `.dmg` 並統一重新命名安裝檔上傳至 GitHub Releases（若標籤含 `-`，例如 `v0.2.0-beta.1`，則自動標記為 Pre-release 以免覆蓋 `/releases/latest`）；另支援 `workflow_dispatch` 手動建置並上傳正規化命名的測試安裝檔 Artifact。
- [`.github/workflows/check-liblouis-update.yml`](../.github/workflows/check-liblouis-update.yml)：每月 1 日自動檢查上游 `liblouis` 是否有新版，若有則自動建立提醒 Issue。

---

## 3. 粵語字庫、單格字空格與標點規則

1. **詞庫來源與編譯管道**：
   - `build_dict.py` 會從 `dimsum_cb_spaces_sorted_fixed.dict.yaml` 過濾掉 Rime `#` 快捷選字碼、PUA 造字區字元、重複詞條，並從 `zh-hk-reference.ctb` 補入 30 個點心字庫缺少單字條目的香港粵語漢字（嚴格排除簡體字）。
   - 字庫壓縮檔內儲存的是不含尾隨空格的裸音節；「零聲母第一／七聲單格字」（如 `安 ⠝`、`屋 ⠟`、`伊 ⠊`、`於 ⠹`）的尾隨空格（`⠀`），是在 [`forward.ts`](../packages/core/src/cantonese/forward.ts) 輸出階段動態補上，同時確保排版器 [`formatter.ts`](../packages/core/src/document/formatter.ts) 在 40 格斷行時不會將任何一個中文字拆成兩半。
2. **標點符號與數學符號分流位置**：
   - **中文全形標點與常見符號**目前集中定義在 [`packages/core/src/cantonese/punctuation.ts`](../packages/core/src/cantonese/punctuation.ts)（並非由 `zh-hk-reference.ctb` 即時讀取），結合了點心字庫既有標點碼、`dimsum.brt` 空格規則與部分符號參考對照（含直排冒號 `︰` U+FE30）。
   - **數學運算符號、比較符號與希臘字母**（如 `×`、`÷`、`±`、`°`、`α`、`β`、`θ`、`π`、`Ω` 等）已從 `punctuation.ts` 移交 [`packages/core/src/math/`](../packages/core/src/math/) 與 **MathCAT UEB 數學點字引擎**統一處理（並於與中文相鄰時依規則自動前後補一個空格，後接非空格中文標點如 `，。；：` 時自動省略空格）。
   - **英文／電腦點字標點**則由 `liblouis` 官方點字表處理。

---

## 4. 日常維運標準流程（SOP）

### SOP 1：更新點心粵語點字字庫（免重裝桌面程式）
1. 編輯 [`data/sources/dimsum_cb_spaces_sorted_fixed.dict.yaml`](../data/sources/dimsum_cb_spaces_sorted_fixed.dict.yaml) 新增或修正詞條。
2. **務必調高檔案第 5 行的 `version:` 版本號**（例如 `"7.0"` → `"7.1"`），否則前端與桌面端的 [`compareVersions`](../packages/core/src/updates/manifest.ts#L59-L69) 不會判定為新版本。
3. 提交並推送到 `main` 分支：
   - [`deploy-web.yml`](../.github/workflows/deploy-web.yml) 會自動執行 `build_dict.py --verify` 與 `build_manifest.py`，約 1 分鐘內部署更新版字庫至 `transcribe.dimsumbrl.work`。
   - 網頁版使用者下次打開會自動靜默更新字庫；已安裝的桌面版使用者下次連網開啟時會收到更新通知並可一鍵更新。
   - 之後每次建立新版桌面標籤（`v*`）時，[`release.yml`](../.github/workflows/release.yml) 也會自動從 `.dict.yaml` 重新編譯最新字庫包進安裝檔，確保新安裝檔出廠即是最新字庫。

### SOP 2：更新官方 liblouis 英文點字表
1. 當 [`check-liblouis-update.yml`](../.github/workflows/check-liblouis-update.yml) 自動開出新版通知 Issue 時，於本機（需已安裝 Emscripten / `emcc`）執行：
   ```bash
   LIBLOUIS_VERSION=<新版號> pnpm build:liblouis
   pnpm build:manifest
   pnpm test && pnpm build
   ```
2. 提交更新後的 `packages/core/assets/liblouis/`、`apps/web/public/` 與 `tables-manifest.json` 並推上 `main`。

### SOP 3：發布新版主程式（Web PWA + Windows `.msi` + macOS `.dmg`）
1. 同步更新以下 **6 個檔案**的版本號：
   - `package.json`
   - `apps/web/package.json`
   - `apps/desktop/package.json`
   - `apps/desktop/src-tauri/tauri.conf.json`
   - `apps/desktop/src-tauri/Cargo.toml`
   - `apps/web/src/services/platform.ts`（`APP_VERSION` 常數）
2. 於本機執行完整驗證：
   ```bash
   PYTHONUTF8=1 python3 scripts/build_dict.py --verify
   PYTHONUTF8=1 python3 scripts/build_manifest.py
   pnpm typecheck
   pnpm test
   TAURI_ENV_PLATFORM=windows pnpm build && test ! -f apps/web/dist/sw.js
   pnpm build && test -f apps/web/dist/sw.js
   cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
   ```
3. 提交並推上 `main`，接著建立並推送版本標籤：
   ```bash
   git tag -a vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```
4. 等待 GitHub Actions 的 `Deploy Web PWA`、`CI` 與 `Release Desktop Installers` 全數完成後，確認 Release 頁面顯示：
   - `Dimsum-Braille-Transcribe_<version>_x64_Setup.msi`
   - `Dimsum-Braille-Transcribe_<version>_universal.dmg`

---

## 5. 關鍵技術細節與曾遇過的坑（Known Gotchas）

1. **WebView2 / WKWebView CSP 限制 `liblouis.wasm`**：
   - `tauri.conf.json` 的 `script-src` **必須包含 `'unsafe-eval'`**，否則瀏覽器核心在載入 `liblouis.wasm` 時會觸發 `CompileError`。
2. **Windows 安裝檔必須只發佈 `.msi` 且檔名不含 `zh-TW`**：
   - NSIS `.exe` 安裝於 `AppData\Local` 曾有路徑與 CSP 差異問題，統一只出 `.msi` 安裝於 `Program Files`。
   - WiX 僅支援 `"language": "zh-TW"`（CP950 編碼，不支援 `zh-HK`），因此設定檔內部保留 `"zh-TW"` 供 WiX 編譯繁體中文 UI，再由 `release.yml` 自動將資產重新命名為 `Dimsum-Braille-Transcribe_<version>_x64_Setup.msi`。
   - **Pre-release 版號限制**：Windows Installer `ProductVersion` 不可含 `-beta.1` 字串（僅限純數字 `major.minor.patch.build`）。建置如 `0.2.0-beta.1` 的測試版 `.msi` 時，必須於 [`tauri.windows.conf.json`](../apps/desktop/src-tauri/tauri.windows.conf.json) 設定遞增純數字 `bundle.windows.wix.version`（例如 `"0.1.99.1"`，介於 `0.1.9` 與 `0.2.0` 之間）及 [`tauri.macos.conf.json`](../apps/desktop/src-tauri/tauri.macos.conf.json) `bundle.macOS.bundleVersion`，確保能正常打包並無縫升級至正式版 `0.2.0`。
   - `wix/file-assoc.wxs` 所有中文內容亦必須能被 CP950 編碼，修改後務必用 Python 檢查 `.encode('cp950')`。
3. **Windows `.bxb` 檔案關聯不可使用 Tauri 預設 `fileAssociations`**：
   - Tauri 預設 WiX 模板會產生含中文與空白的舊式 `Advertise="yes"` ProgID，在 Windows 10/11 無法正確關聯。故改為 Windows 使用 `wix/file-assoc.wxs`（`tauri.windows.conf.json`），macOS 獨立使用 `tauri.macos.conf.json`。
4. **Windows 開啟／儲存對話框與打印機指令避免 NVDA 靜音**：
   - `tauri-plugin-dialog` 若從同步 Tauri 指令（執行於 Win32 主執行緒）呼叫 `blocking_pick_file`，或網路打印機在主執行緒呼叫 `EnumPrintersW`／`WritePrinter`，皆會鎖死 UI 訊息迴圈導致 NVDA 超時無聲。`open_document_file`、`save_binary_file`、`list_printers` 與 `print_raw_braille` 必須保持 `async fn` + `spawn_blocking`（檔案對話框亦保留 `.set_parent(&win)` + callback）。
5. **雙平台 GitHub Actions Runner 相容性**：
   - `macos-latest` 預設使用 bash 3.2，不支援 bash 4 的 `mapfile`，因此 `release.yml` 必須維持 POSIX `while IFS='|' read` 寫法。
   - `windows-latest` 上的 Python 執行指令為 `python`（非 `python3`），且須設定 `PYTHONUTF8: '1'`，避免印出繁體中文 JSON 時發生 CP950／CP1252 `UnicodeEncodeError`。
6. **網頁版與桌面版的存檔路徑追蹤**：
   - 網頁版在 Chrome／Edge 優先透過 **File System Access API**（`showSaveFilePicker`／`showOpenFilePicker`）取得可寫入的 `FileSystemFileHandle` 並即時顯示實際檔名、支援 `Ctrl+S` 原位覆寫；Firefox／Safari 自動退回標準下載。
7. **無障礙更新設計（避免瀏覽模式頁首橫幅）**：
   - 讀屏使用者進入程式後即在焦點模式編輯區操作，因此不應依賴頁首橫幅。桌面版採「未開始輸入時彈出 `StartupUpdateModal` + 原生選單 `（有新版本）` 標記 + `Ctrl+Shift+U`／`Alt+H`」；網頁版則於未輸入狀態下背景自動套用新版 PWA 與字庫。
8. **UEB 數學點字與 `MathCAT` WASM 引擎**：
   - `scripts/mathcat-wasm/` 將 `mathcat v0.7.8` 編譯為單獨 `mathcat.wasm`，由 [`mathcat.mjs`](../packages/core/assets/mathcat/mathcat.mjs) 載入；為相容傳遞依賴 `zip` → `getrandom/wasm_js` 的編譯匯入表，[`mathcat.mjs`](../packages/core/assets/mathcat/mathcat.mjs) 保留無副作用的 `__wbindgen_placeholder__` 與 `__wbindgen_externref_xform__` 空殼定義。
   - **LaTeX 支援**：定界 LaTeX 屬明確算式，不受 `mathExamMode` 影響，`ClassifiedRun.latex` 帶 TeX 原文、`text` 保持逐字不變；簡單 `\frac`／`\sqrt`／`^`／`_` 繼續走經老師核對的線性解析器，不改動原有 15 個樣本輸出。`.tex` / `.md` 匯入見 [`codecs/tex.ts`](../packages/core/src/codecs/tex.ts)（只抽取文字，不展開 `\newcommand`）。
   - **不另立獨立數學基底模式**：所有算式均於目前模式（廣東話／UEB／US）內自動識別轉譯，另設「數學試卷（算式優先）」文件切換（`Alt+5`，存入 `.bxb` `metadata.mathExamMode`；匯入純文字無公式 `.docx` 時會自動重設為關閉），開啟後才將 `-`/`–`、`/`、`^`、`_` 視為數學算式，平時則保護比數（`3/5`）、檔案識別字等不被誤譯。即使開啟 `Alt+5`，[`mathDetector.ts`](../packages/core/src/math/mathDetector.ts) 的 `isProtectedNonMathSpan` 仍會保護香港試卷行政標題（學年、日期、鐘點時間、公開試／校內試卷編號 `2022-DSE`／`2022-TSA-MATH-9MC1(Q)-5`、級別與頁數範圍、班別 `6A 班`／`4A / 4B`、多選列表 `A / B / C / D` 與電話）；[`linearMathToMathml.ts`](../packages/core/src/math/linearMathToMathml.ts) 將複合度量單位（`60 km/h`、`9.8 m/s^2`、`2.5 g/cm^3`）輸出為行內斜線 `⠸⠌`，短破折號 `–` 與數學原子間中圓點 `·` 分別正確轉為 `⠐⠤` 與 `⋅`；[`normalizeSymbolPuaMath`](../packages/core/src/math/symbolFontMap.ts) 1 比 1 標準化貼上的 Windows `Symbol` PUA 符號而保留 Wingdings 項目符號；於 `comp6`/`comp8` 匯入 `.docx`/`.tex`/`.md` 會保留電腦點字模式並顯示 `Alt+4` 切換提示。

---

## 6. 版本演進簡史

- **v0.1.0 – v0.1.2**：建立 Monorepo 核心引擎、374k→清理後 235k 詞粵語字庫、官方 `liblouis v3.40.0` WASM、Perkins 六鍵輸入、40×26 排版器、RAW 列印、`.bxb`／`.brt`／`.brf`／`.docx`／`.rtf` 支援與無障礙說明手冊。
- **v0.1.3**：修復 `#text-editor` 中文輸入法組字中斷問題、保持 `mixedTranslator` 空白原貌與 Alt+Shift 保護。
- **v0.1.4**：加入 `#braille-editor` 非點字字元輸入阻擋與 Perkins 模式防誤觸過濾。
- **v0.1.5 – v0.1.6**：品牌定名為 **Dimsum Braille Transcribe - 點心點譯工具**、網站遷至 `transcribe.dimsumbrl.work` 並設 `translate.dimsumbrl.work` 永久 301 導向、Windows 統一 `.msi` 安裝檔並去掉 `zh-TW` 檔名、桌面啟動同時檢查主程式與字庫更新。
- **v0.1.7**：新增未儲存變更確認視窗（新建與開啟 `.bxb` 關閉均保護）、修正 Windows `.bxb` 自動檔案關聯與 macOS Finder 雙擊開啟、修正存檔／開檔後真實檔名更新與讀屏報讀、修正 Win32 開啟／儲存對話框導致 NVDA 無聲問題。
- **v0.1.8**：網頁版導入 File System Access API 解決另存後停留在未命名狀態與重複提示的問題；桌面版補齊小數點檔名自動加 `.bxb` 保護。
- **v0.1.9**：實作讀屏優先更新體驗（桌面版智慧啟動更新對話框、`Alt+H` 檢查更新選單與 `Ctrl+Shift+U` 快捷鍵、原生選單動態標記、移除頁首橫幅、網頁版空閒時靜默套用新版 PWA）。
- **v0.2.0-beta.1（`feat/ueb-math` 測試版）**：整合 **DAISY MathCAT v0.7.8 WASM** 支援 **UEB 統一英文數學點字**；支援匯入 Word OMML 公式、MathType / Equation 3.0（OLE MTEF v3/v5）、Word 上下標、`Symbol` 字型與剪貼簿公式貼上；新增「數學試卷（算式優先）」切換（`Alt+5`）與 `MathSymbolModal`（`Ctrl/Cmd+Shift+M`）；推出獨立網頁測試版 `beta.transcribe.dimsumbrl.work`（Worker `dimsum-braille-transcribe-beta`）及 GitHub Pre-release 測試通道。
- **v0.2.0-beta.2（`feat/ueb-math` 測試版）**：透過 **Temml v0.14.1（MIT）** 完整支援定界 LaTeX（`$...$`、`$$...$$`、`\(...\)`、`\[...\]`、矩陣／聯立方程／對齊展示環境、`math`/`displaymath`、積分、求和、極限、集合與化學式）及裸露進階指令，按 Pandoc 規則保護港元金額（`$50`、`HK$100`、`US$20`）並在非電腦點字模式將 `\$` 還原為 `$`；新增 `.tex`／`.md` 文件匯入（[`codecs/tex.ts`](../packages/core/src/codecs/tex.ts)）、獨立教學手冊 [`docs/MATH_GUIDE.md`](./MATH_GUIDE.md)，以及程式內 `HelpModal` 第三分頁 [`MathGuideContent.tsx`](../apps/web/src/components/MathGuideContent.tsx)（含說明選單與 `MathSymbolModal` 快速入口）。
- **v0.2.0-beta.3（`feat/ueb-math` 測試版）**：大幅強化香港中小學／HKDSE／TSA 數學試卷相容性——即使開啟 `Alt+5` 亦自動保護學年（含 `25-26` 等兩位數學年與 `2022-23/`）、日期與時段、公開試／校內試卷編號（`2022-DSE`、`2022-TSA-MATH-9MC1(Q)-5`）、級別／頁數／題號範圍（`S.1 - S.3`、`第 1-3 頁`、`第 1 / 12 頁`）、班別（`6A 班`、`4A / 4B`）、多選列表（`A / B / C / D`）及電話；修正複合度量單位（`60 km/h`、`9.8 m/s^2`、`2.5 g/cm^3`）改以行內斜線輸出、Word 短破折號 `–`（`(–4, –1)`、`2x^3 + ax^2 – 38x + b`、`–123`）、乘法中圓點 `·`（`a²·a³`）及貼上 Windows `Symbol` PUA 符號標準化（排除 Wingdings 項目符號）；修正純文字無公式 `.docx` 自動重設 `Alt+5` 關閉與 `Comp6`/`Comp8` 匯入提示，並同步更新手冊及程式內實戰雙照範例表。
- **v0.2.0-beta.4（`feat/ueb-math` 測試版）**：重構匯出流程並整合「匯出點字檔…」視窗（`ExportBrailleModal` 支援「已排版點字 `.brf`」依目前格式設定斷行分頁與「未排版點字 `.brl`」保留原段落，以及 ASCII 大寫標準 BRF［預設］、ASCII 小寫與 Unicode 點字三種編碼，並自動記住上次設定）；「匯出印刷字檔 (.txt)…」改為直接開啟存檔對話框；將「印刷字」正名納入 [`AGENTS.md`](../AGENTS.md) 規範並全面統一介面、說明視窗與 [`docs/USER_GUIDE.md`](./USER_GUIDE.md) 用語。
- **v0.2.0-beta.5（`feat/ueb-math` 測試版）**：全專案深度健檢與全面強化——修復前端 `AccessibleModal` 真正 `Tab`/`Shift+Tab` 焦點循環與避免重繪搶焦、空文件按 `Shift+F11` 或未載入時開更新中心的安全防護、`.bxb` 讀寫同步模式中繼資料、Undo/Redo 狀態與文件詞庫同步、拖放開檔與 macOS Finder 雙擊開檔的未儲存保護、macOS `Option+Shift+P/B/W/R` 報讀、桌面原生選單於彈窗開啟時鎖定、自訂詞庫跨平台 JSON 匯出與快取字表版號保護；修復 OMML 多子節點分數 `<mrow>` 包裝與 `<w:rPr>` Symbol 偵測、MTEF `.` 邊界無窮迴圈／OLE2 CFB 防禦／v5 Unicode `×` 與 `RULER` 解析、LaTeX 拒譯中文後指標推進與巢狀環境／跳脫結束符、線性解析器分母括號與混合大小寫 SI 單位（`min`/`mL`/`Hz`/`kW`）、`mathDetector` 英文混排與括號運算元及 `–x`、`.docx` 修訂刪除文字與 `<w:pageBreakBefore w:val="0"/>` 處理、`.tex` 保留 `\$`、`Comp6`/`Comp8` 匯入 `.docx` 不誤走 MathCAT；修復粵語反向 `、` 頓號與空白保留、屋苑中圓點前瞻、Astral CJK 自訂詞條、`liblouis` 動態緩衝防截斷、排版器滿頁行號與 `decodeBxb`/RTF/BRT 邊界；強化桌面 Rust `list_printers`/`print_raw_braille` 非同步化、Win32 `EnumPrintersW` 重試與 `AbortPrinter` 清理、CUPS 防殭屍行程、`.markdown` 支援、WiX/macOS `.brf`/`.brl` 標籤同步、`mathcat-wasm` `std::alloc` 配置器修正、`build_dict.py` 純符號濾除與 `README.md` 快捷鍵全面校對。後續補齊 GitHub Actions 全流程強化：全部 Actions 升級至原生 Node 24（`checkout@v7`、`setup-node@v7`、`setup-python@v7`、`upload-artifact@v7`、`pnpm/action-setup@v6`）、補上最小權限 `permissions` 與 `concurrency`、`ci.yml` 納入 WiX CP950 與桌面無 `sw.js` 驗證、`deploy-web.yml`／`deploy-beta-web.yml` 加上分支防誤部署保護與部署前測試、`release.yml` 拆出 `prepare-and-verify` 前置驗證與單次建 Release（消除雙平台 `422` 競態並補齊手動建置 `.app.tar.gz`）、`check-liblouis-update.yml` 改用認證 `gh api`／正確重複檢查與零縮排 Markdown 並新增 `MathCAT`（crates.io）上游版本更新檢查，以及強化 `build_liblouis_wasm.sh` macOS 核心數偵測與 `build_dict.py` 防 `python -O` 略過驗證。
- **字表版本切換、釘選與離線退回上一版（`feat/ueb-math` 待併入 `v0.2.0`）**：於 [`manifest.ts`](../packages/core/src/updates/manifest.ts) 與 [`build_manifest.py`](../scripts/build_manifest.py) 新增 `history[]` 與 `tables/archive/` 歷史字表歸檔（不設版本數量上限，凡登錄於 `packages/core/assets/archive/index.json` 之歷史版均永久保留，全部 SHA-256 校驗；首批已收錄粵語 `7.0-20261019`、`7.0-20260914` 與官方 `liblouis` `3.39.0`、`3.38.0` 歷史版本）；於桌面端 [`storage.rs`](../apps/desktop/src-tauri/src/storage.rs) 與網頁端 [`tableStore.ts`](../apps/web/src/services/tableStore.ts) 實作粵語／英文各自獨立的版本切換、版本固定（網頁暫停自動覆蓋／桌面靜音啟動提醒）與更新自動留存 `<key>_prev` 離線退回備份；全面升級 `UpdatesModal` 顯示變更摘要、版本選單、離線退回上一版按鈕與固定核取方塊，並同步更新 `HelpModal` 與 [`docs/USER_GUIDE.md`](./USER_GUIDE.md)。
- **插入檔案功能（`feat/ueb-math` 併入 `v0.2.0`）**：於「檔案(F)」選單與工具列新增「插入檔案…」（`Ctrl+I`／`Cmd+I`；桌面原生選單 `file:insert` 與非阻塞 `open_insert_file` 指令），支援將 `.bxb`、`.docx`（保留 OMML／MathType 方程式轉譯）、`.rtf`、`.tex`、`.md`、`.brf`、`.brl`、`.txt`（不含 `.brt`）安全合併至目前專案；新增 [`insert.ts`](../packages/core/src/document/insert.ts)、`engineService.parseFileForInsert` 與無障礙 `InsertFileModal`（預設以段落為單位插於游標位置不腰斬原句，並可改選文件最開頭／最尾端與「插入內容前自動換頁」），保留原檔名、版面與詞庫，不誤關已開啟的 `mathExamMode`，支援 `Ctrl+Z` 復原，並同步更新 `HelpModal` 與 [`docs/USER_GUIDE.md`](./USER_GUIDE.md)。
- **v0.2.0 正式版（2026-12-30）**：正式合併 `feat/ueb-math` 至 `main` 並發布網頁版（`transcribe.dimsumbrl.work`）與 Windows／macOS 桌面正式版；清除 `tauri.windows.conf.json` 與 `tauri.macos.conf.json` 測試版版號覆寫；歸檔舊版粵語字庫 `v7.0.1` 並升級內建粵語字庫至 **v8.0.1（2026-12-30，235,267 條詞目）**；將 `beta.transcribe.dimsumbrl.work`（Worker `dimsum-braille-transcribe-beta`）切換至 [`infra/beta-redirect/worker.js`](../infra/beta-redirect/worker.js)（`302` 暫時重導向至正式版並自動註銷舊 Beta `/sw.js`，`deploy-beta-web.yml` 改為手動觸發以便日後重開測試通道）。
