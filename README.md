# 點心點譯工具（Dimsum Braille Transcribe）

**點心點譯工具**是由 **[Dimsum Group](https://www.dimsumbrl.work/)** 開發的開源跨平台（**網頁版 PWA + Windows + macOS**）粵語及英文雙向點字轉譯編輯工具，與同團隊開發的 **[點心粵語點字輸入法（Dimsum Braille IME）](https://github.com/dimsumgroup/dimsum-braille-ime)** 一脈相承，共享同一套經香港視障社群反覆校對的粵語點字核心字庫。

- **網頁免安裝版（PWA）**：<https://transcribe.dimsumbrl.work>（舊網址 `translate.dimsumbrl.work` 已設為永久自動導向）
- **網頁測試版（Beta PWA）**：<https://beta.transcribe.dimsumbrl.work>（搶先測試 UEB 數學點字與 Word 公式匯入功能）
- **Dimsum Group 官方網站**：<https://www.dimsumbrl.work/>
- **桌面版下載（Windows / macOS）**：見 [GitHub Releases](https://github.com/dimsumgroup/dimsum-braille-transcribe/releases)
- **使用者說明手冊**：見 [`docs/USER_GUIDE.md`](./docs/USER_GUIDE.md)（桌面版與網頁版程式內亦可按 `F1` 直接離線查閱）
- **AI 協作與工程交接文件**：見 [`AGENTS.md`](./AGENTS.md) 與 [`docs/HANDOFF.md`](./docs/HANDOFF.md)（供協作開發者與 AI Coding Agents 快速掌握架構、字庫更新與發布流程）

本專案由 **Dimsum Group** 獨立研發，結合 23.5 萬詞**點心粵語點字字庫**、最新官方 **liblouis v3.40.0** 英文／電腦點字引擎與 **DAISY MathCAT v0.7.8** UEB 數學點字引擎，並全面針對螢幕閱讀器（NVDA、JAWS、VoiceOver）及點字顯示器（Refreshable Braille Display）優化。

> **English Summary**: *Dimsum Braille Transcribe* (independently developed by **Dimsum Group**, creators of [Dimsum Braille IME](https://www.dimsumbrl.work/)) is an open-source, screen-reader-first Cantonese, English & UEB Mathematics Braille translation editor for **Web (PWA at https://transcribe.dimsumbrl.work), Windows, and macOS**, powered by the curated Dimsum Cantonese Braille dictionary (235,172 entries), official `liblouis v3.40.0` (UEB G1/G2, US G1/G2, Comp6, Comp8), and DAISY `MathCAT v0.7.8` (UEB Technical Math) compiled to WebAssembly.

---

## 核心特色

- **精準粵語雙向點字引擎（點心字庫）**
  - 收錄 **235,172 條**經點心團隊校對的香港粵語點字單字與詞組（完整清除舊版 `#` 快捷碼、PUA 造字區殘留與簡體字）。
  - 嚴格遵循香港粵語點字摸讀規範：**零聲母第一／七聲單格字**（如「安 `⠝`」、「屋 `⠟`」、「伊 `⠊`」、「於 `⠹`」等 312 字）在點字輸出與列印排版中自動保留一個尾隨空格（`⠀`），同時於內部保留逐字對齊資訊，自動換行絕不拆斷單一中文字。
  - 內建多音詞、專有名詞修正與**個人／文件自訂詞庫**（最高優先級，獨立儲存，永不被字表更新覆蓋）。
- **最新官方英文與電腦點字引擎（liblouis v3.40.0 WASM）**
  - 完整引入官方 `liblouis v3.40.0` 及全部相依表檔，支援 **UEB Grade 1 / Grade 2**、**US English Grade 1 / Grade 2**、**6 點電腦點字（Comp6）**與**8 點電腦點字（Comp8）**雙向轉譯。
- **UEB 統一英文數學點字引擎（DAISY MathCAT v0.7.8 WASM）**
  - 支援直接匯入含 **Word 內建公式（OMML）**、**MathType / Equation 3.0 方程式（OLE MTEF v3/v5）**、上下標與 `Symbol` 字型的 `.docx` 試卷，以及由 Word 剪貼簿直接複製貼上方程式。
  - 支援 **LaTeX 算式**（`$...$`、`$$...$$`、`\(...\)`、`\[...\]`、矩陣、聯立方程、積分、求和等，底層使用 MIT 授權 Temml 轉 MathML），並保護 `$50`、`HK$100` 等港元金額；可開啟匯入 **`.tex`** 及含 LaTeX 的 **`.md`** 文件。
  - 無須切換至獨立數學基底模式：廣東話／英文模式下遇到數學符號即自動轉譯，並提供文件級「**數學試卷（算式優先）**」切換（`Alt+5` / `.bxb` 自動記住）與無障礙「**插入數學符號與公式**」視窗（`Ctrl+Shift+M`）。
  - 嚴格執行中數混排空格規範：數學算式與中文字之間自動保留一個點字空格（`⠀`），遇非空格中文標點（如 `，。；：`）則不重複留空；關閉數學試卷模式時自動保護日期（`2025-2026`）、比數（`3/5`）及一般文字不被誤譯。詳見 [《UEB 數學點字與 LaTeX 使用指南》](./docs/MATH_GUIDE.md)。
- **雙視窗即時同步 ＋ Perkins 六鍵點字輸入**
  - **文字編輯區**與**點字編輯區**（預設輸出標準 **Unicode 點字 `U+2800–U+28FF`**，點字顯示器直接精準摸讀，亦可切換 NABCC ASCII 檢視）雙向即時同步。
  - 內建 **Perkins 六鍵點字輸入模式**（`Alt+6` 開關：`F / D / S` 對應 1/2/3 點，`J / K / L` 對應 4/5/6 點，`Space` 空格），在無點字鍵盤的一般筆電上也能高速輸入 6 點點字。
- **專屬 `.bxb` 專案檔 ＋ 支援多種常見檔案匯入**
  - 支援直接開啟並匯入 **`.brt`** 點字檔案（方便使用者讀取既有文件），**儲存時一律儲存為 `.bxb` 專案檔**，不覆蓋原檔。
  - 同時支援匯入 **`.docx`（Word）**、**`.rtf`**、**`.tex`**、**`.md` / `.markdown`**、**`.brf`（已排版點字）**、**`.brl`（未排版點字）**、**`.txt`（UTF-8 / UTF-16 / Big5-HKSCS）**，以及統一透過「**匯出點字檔…**」匯出**已排版點字 `.brf`**（依目前格式設定斷行分頁）或**未排版點字 `.brl`**（ASCII 大寫／ASCII 小寫／Unicode 點字），並可直接**匯出印刷字檔 `.txt`**。
- **雙重列印方式（點字打印機 RAW 直印 ＋ 格式化點字 `.brf` 匯出）**
  - 內建點字自動斷行分頁預覽（預設 40 格 × 26 行、首行縮排 2 格、頁首右上角頁碼，可自由自訂）。
  - **Windows / macOS 桌面版**支援直接以 **RAW 模式**傳送 7-bit ASCII BRF 至點字打印機（Windows 使用原生 Win32 `winspool.drv`，macOS 使用 CUPS `lp -o raw`），亦支援匯出格式化點字 `.brf` 交由 Index BrailleApp 或 Duxbury 列印。
- **模組化獨立更新機制（網頁自動、桌面自主）**
  - **網頁版（PWA）**：每次開啟自動檢查 `tables-manifest.json`，背景下載並經 SHA-256 校驗後自動更新最新的點心粵語字庫與官方 liblouis 英文點字表，並支援離線快取使用。
  - **桌面版（Windows / macOS）**：點心粵語字庫、官方 liblouis 英文點字表與主程式版本皆**不會強制覆蓋**，使用者可於「**字表與程式更新中心**」（`Alt+H`／`Ctrl+Shift+U`）逐項自由選擇更新，並可隨時一鍵還原至內建出廠字表。

---

## 常用快捷鍵（Windows / macOS）

| 功能 | Windows | macOS |
| :--- | :--- | :--- |
| 開啟系統原生功能表列 | `Alt` / `F10` / `Alt+F/E/T/O/V/H` | `VO+M`（頂部選單列） |
| 切換文字編輯區 ↔ 點字編輯區 | `F6` 或 `Ctrl+Tab` | `F6` 或 `Ctrl+Tab` |
| 切換廣東話／英文／電腦點字模式（半形／US 1級／US 2級／Comp6／粵語） | `Alt+0` / `1` / `2` / `3` / `4` | `Option+0` – `Option+4` |
| 切換 UEB 1級 / UEB 2級 / 8點電腦點字（Comp8） | `Ctrl+Alt+1` / `2` / `3` | `Cmd+Shift+1` / `2` / `3` |
| 開關數學試卷模式（算式優先 / UEB 數學） | `Alt+5` | `Option+5` |
| 切換 Perkins 六鍵點字輸入模式 | `Alt+6` | `Option+6` |
| 插入 UEB 數學符號與公式 | `Ctrl+Shift+M` | `Cmd+Shift+M` |
| 開新檔案 / 開啟檔案 / 儲存 `.bxb` / 另存 `.bxb` | `Ctrl+N` / `O` / `S` / `Ctrl+Shift+S` | `Cmd+N` / `O` / `S` / `Cmd+Shift+S` |
| 列印預覽與點字列印（RAW / 格式化點字 `.brf`） | `Ctrl+P` | `Cmd+P` |
| 段落對齊（靠左 / 置中 / 靠右） | `Ctrl+L` / `Ctrl+E` / `Ctrl+R` | `Cmd+L` / `Cmd+E` / `Cmd+R` |
| 增加 / 減少段點（懸掛）縮排 | `F7` / `Shift+F7` | `F7` / `Shift+F7` |
| 增加 / 減少首行縮排 | `F8` / `Shift+F8` | `F8` / `Shift+F8` |
| 插入或取消段前分頁 | `Ctrl+Enter` | `Cmd+Enter` |
| 自動重新翻譯（保留已鎖定） / 手動翻譯與候選 / 自訂詞庫 | `F11` / `Shift+F11` / `Ctrl+F11` | `F11` / `Shift+F11` / `Cmd+F11` |
| 鎖定 / 解鎖目前詞元翻譯 | `F12` | `F12` |
| 標記手動選取起點 / 落實選取範圍 | `Ctrl+[` / `Ctrl+]` | `Cmd+[` / `Cmd+]` |
| 尋找 / 尋找下一個 / 取代 / 全部取代 / 前往頁行欄 | `Ctrl+F` / `F3` / `Ctrl+H` / `F4` / `Ctrl+G` | `Cmd+F` / `F3` / `Cmd+H` / `F4` / `Cmd+G` |
| 開啟字表與程式更新中心 | `Ctrl+Shift+U`（或 `Alt+H`） | `Cmd+Shift+U` |
| 報讀目前頁碼 / 點字模式 / 視窗狀態 / 段落行列位置 | `Alt+Shift+P` / `B` / `W` / `R` | `Option+Shift+P` / `B` / `W` / `R` |
| 使用者說明文件與快捷鍵 | `F1` | `F1` |

---

## 專案架構（Monorepo）

```text
dimsum-braille-transcribe/
├── AGENTS.md                      # AI Coding Agent 專用協作規範與必讀準則
├── docs/
│   ├── USER_GUIDE.md              # 完整使用者說明手冊（對應程式內 F1 說明）
│   ├── MATH_GUIDE.md              # UEB 數學點字與 LaTeX 詳細使用指南及實例對照
│   └── HANDOFF.md                 # 工程師與 AI 協作交接指南（架構、SOP 與歷史設計脈絡）
├── data/sources/                  # 點心粵語字庫原始檔與香港參考字表（Web 與桌面版發行流程皆自動由此重編）
├── scripts/
│   ├── build_dict.py              # 粵語字庫清洗、單格字空格校驗與 Gzip 編譯管線
│   ├── build_liblouis_wasm.sh     # 官方 liblouis v3.40.0 Emscripten WASM 編譯腳本
│   ├── liblouis_wasm_bridge.c     # UCS-4 Unicode 點字雙向轉譯 C Bridge
│   ├── build_mathcat_wasm.sh      # DAISY MathCAT v0.7.8 UEB 數學點字 WASM 編譯腳本
│   ├── mathcat-wasm/              # MathCAT WASM Rust/C-ABI 封裝模組
│   └── build_manifest.py          # 產生 SHA-256 校驗之 tables-manifest.json
├── packages/core/                 # @dimsum/core：純 TypeScript 雙向引擎、排版與檔案編解碼器
│   ├── src/cantonese/             # 點心粵語正向／反向轉譯引擎、標點與單格字處理
│   ├── src/english/               # liblouis WASM 英文與電腦點字引擎
│   ├── src/math/                  # MathCAT WASM UEB 數學點字、LaTeX、OMML/MTEF(MathType) 與算式解析器
│   ├── src/translator/            # 中英數混排智慧分詞與雙向同步協調器
│   ├── src/document/              # .bxb 文件模型與 40×26 點字自動換行分頁引擎
│   ├── src/codecs/                # .bxb / .brt（僅讀取）/ .brf / .brl / .txt / .docx(含公式) / .rtf / .tex / .md
│   └── src/updates/               # 字表版本比對與 WebCrypto SHA-256 驗證
├── apps/web/                      # @dimsum/web：無障礙 React + Vite PWA 網頁版前端
├── apps/desktop/                  # @dimsum/desktop：Tauri v2 Windows / macOS 原生桌面包裝
│   └── src-tauri/
│       ├── wix/file-assoc.wxs     # Windows MSI .bxb / .brt / .brf / .brl 檔案關聯註冊表
│       └── src/
│           ├── menu.rs            # Windows / macOS 原生系統選單列與動態更新提示
│           ├── printer.rs         # Win32 winspool.drv & macOS/Linux CUPS RAW 點字直印
│           ├── storage.rs         # 桌面字表快取原子寫入與安全還原
│           ├── updater.rs         # GitHub Releases 自主檢查更新模組
│           └── lib.rs             # 非同步檔案對話框、.bxb 關聯啟動、未儲存關閉防護與 IPC
└── infra/translate-redirect/      # 舊網址 translate.dimsumbrl.work 永久導向 Worker
```

---

## 開發與建置指南

### 環境需求
- **Node.js 22+** 與 **pnpm 10+**
- **Python 3.12+**（建置粵語字庫與 manifest）
- **Rust 1.77+**（建置桌面版或重新編譯 `MathCAT` WASM 時需要）
- **Emscripten**（僅更新並重新編譯官方 `liblouis` WASM 時需要）

### 快速啟動（網頁版）

```bash
pnpm install
pnpm typecheck
pnpm test
pnpm build
pnpm dev
```

### 重新建置字庫與引擎資產（當點心字庫、官方 liblouis 或 MathCAT 更新時）

```bash
# 1. 清洗並驗證點心粵語字庫
pnpm build:dict

# 2. （可選）從官方來源重新編譯最新 liblouis WASM 與英文點字表
LIBLOUIS_VERSION=3.40.0 pnpm build:liblouis

# 3. （可選）重新編譯 MathCAT v0.7.8 UEB 數學點字 WASM（需安裝 wasm32-unknown-unknown target）
pnpm build:mathcat

# 4. 更新 SHA-256 tables-manifest.json 並同步至網頁版 public/
pnpm build:manifest
```

### 建置 Windows / macOS 桌面版（Tauri v2）

```bash
# 執行 Rust 單元測試
pnpm --filter @dimsum/desktop test:rust

# 啟動桌面開發模式
pnpm --filter @dimsum/desktop dev

# 建置本機平台安裝檔（Windows .msi 或 macOS .dmg）
pnpm --filter @dimsum/desktop build
```

### 部署網頁版至 Cloudflare Workers（正式版 `transcribe.dimsumbrl.work` ／ 測試版 `beta.transcribe.dimsumbrl.work`）

```bash
pnpm build
CLOUDFLARE_API_TOKEN=<token> CLOUDFLARE_ACCOUNT_ID=<account_id> pnpm --filter @dimsum/web run cf:deploy

# 部署 UEB 數學測試版（Beta PWA）
CLOUDFLARE_API_TOKEN=<token> CLOUDFLARE_ACCOUNT_ID=<account_id> pnpm --filter @dimsum/web run cf:deploy:beta
```

> 推送至 `main` 分支時，若已於 GitHub Repository Secrets 設定 `CLOUDFLARE_API_TOKEN` 與 `CLOUDFLARE_ACCOUNT_ID`，`.github/workflows/deploy-web.yml` 會自動建置 PWA 並部署至 `https://transcribe.dimsumbrl.work`；推送至測試分支 `feat/ueb-math` 時，`.github/workflows/deploy-beta-web.yml` 則會部署至 `https://beta.transcribe.dimsumbrl.work`。

---

## 授權與第三方聲明

- 本專案程式碼以 **MIT License** 開源（詳見 [`LICENSE`](./LICENSE)）。
- 內嵌之英文與電腦點字轉譯引擎 **[liblouis](https://github.com/liblouis/liblouis)**（獨立編譯為 `liblouis.wasm` 動態載入模組）及其官方點字表採用 **GNU LGPL v2.1 or later** 授權；您可依 LGPL 條款自由替換或重新編譯 `liblouis.wasm`。
- 內嵌之 UEB 數學點字轉譯引擎 **[MathCAT](https://github.com/NSoiffer/MathCAT)**（v0.7.8，獨立編譯為 `mathcat.wasm` 動態載入模組）採用 **MIT License** 授權。
- 點心粵語點字字庫由 **[Dimsum Group](https://www.dimsumbrl.work/)**（點心粵語點字輸入法團隊）維護。
