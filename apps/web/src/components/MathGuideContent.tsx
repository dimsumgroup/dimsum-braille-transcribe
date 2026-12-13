export function MathGuideContent({ mod, alt }: { mod: string; alt: string }) {
  return (
    <div
      className="guide-content"
      role="document"
      tabIndex={0}
      aria-label="UEB 數學點字與 LaTeX 使用指南內容"
    >
      <div className="card-box">
        <strong>UEB 統一英文數學點字（MathCAT v0.7.8）與 LaTeX（Temml）離線轉譯</strong>
        <p style={{ margin: 0, fontSize: 13.5 }}>
          本工具將 <strong>ICEB UEB 統一英文數學點字</strong> 直接整合進廣東話（{alt}+4）及英文（UEB／US 一級與二級）模式，無須切換至獨立數學基底模式即可編譯中英數混排試卷。切至電腦點字模式（Comp6／Comp8）時則刻意關閉數學轉譯，以原樣保留程式碼與跳脫字元。
        </p>
      </div>

      <section className="guide-section">
        <h3>三種使用途徑速查</h3>
        <div className="table-scroll">
          <table className="data-table math-guide-table">
            <thead>
              <tr>
                <th style={{ width: '25%' }}>使用途徑</th>
                <th style={{ width: '48%' }}>適用情況</th>
                <th style={{ width: '27%' }}>數學試卷（{alt}+5）</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <strong>一、Word .docx 匯入／貼上</strong>
                </td>
                <td>
                  已有 Microsoft Word 試卷（含 Word 內建方程式 OMML、MathType／Equation 3.0 物件、Word 上下標或 Symbol 字體）
                </td>
                <td>
                  匯入含公式 <code>.docx</code> 時<strong>自動開啟</strong>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>
                    二、直接輸入與符號面板（{mod}+Shift+M）
                  </strong>
                </td>
                <td>
                  於文字編輯區鍵入算式，或透過無障礙符號面板插入分數、根號、希臘字母與幾何集合符號
                </td>
                <td>
                  專屬數學符號<strong>自動識別</strong>；純鍵盤 <code>-</code>、<code>/</code>、<code>^</code>、<code>_</code>{' '}
                  <strong>建議開啟</strong>
                </td>
              </tr>
              <tr>
                <td>
                  <strong>
                    三、LaTeX 算式與 .tex／.md 匯入
                  </strong>
                </td>
                <td>
                  貼上含 <code>{'$...$'}</code>、<code>{'$$...$$'}</code>、<code>{'\\(...\\)'}</code>、<code>{'\\[...\\]'}</code>、矩陣或聯立方程的文字，或直接開啟{' '}
                  <code>.tex</code>／<code>.md</code> 檔
                </td>
                <td>
                  <strong>不需開啟</strong>（有定界符即明確識別；並保護 <code>$50</code>、<code>HK$100</code> 金額）
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="guide-section">
        <h3>一、日常模式 vs「數學試卷（算式優先）」模式（{alt}+5）</h3>
        <ul>
          <li>
            <strong>為何設有這個開關</strong>：日常文件中的 <code>-</code>、<code>/</code>、<code>^</code>、<code>_</code> 常用作比數（<code>3/5</code>）、選項或檔案名稱（<code>exam_01</code>）。預設關閉可避免誤譯；可按{' '}
            <strong>{alt}+5</strong> 或工具列「數學試卷」按鈕開關，並會隨 <code>.bxb</code> 專案檔保存。
          </li>
          <li>
            <strong>永遠自動轉譯（開關關閉也生效）</strong>：專屬數學符號（<code>×</code>、<code>÷</code>、<code>±</code>、<code>≠</code>、<code>≤</code>、<code>≥</code>、<code>≈</code>、<code>≅</code>、<code>∠</code>、<code>△</code>、<code>⊥</code>、<code>∥</code>、<code>°</code>、<code>π</code>、<code>θ</code>、<code>α</code>、<code>β</code>、<code>²</code>、<code>³</code>、<code>½</code>、<code>√</code> 等）、明確 LaTeX 定界符／環境、明確 LaTeX 指令（<code>{'\\frac'}</code>、<code>{'\\sqrt'}</code>、<code>{'\\int'}</code>、<code>{'\\sum'}</code>、<code>{'\\binom'}</code>），以及 <code>.docx</code> 方程式物件。
          </li>
          <li>
            <strong>開啟「數學試卷（{alt}+5）」後優先轉譯</strong>：純鍵盤算式中的減號 <code>-</code>／<code>–</code>、斜線分數 <code>7/12</code>、次方 <code>x^2</code>、<code>cm^3</code>、下標 <code>log_9</code>、<code>a_1</code>、運算比較 <code>+</code>／<code>=</code>／<code>{'<'}</code>／<code>{'>'}</code>、函數 <code>f(x)</code>／<code>sin x</code>、隱式乘法 <code>2x</code>、<code>3mn</code>，以及廣東話模式下的單字母未知數（如「求 m 的最小值」）。
          </li>
          <li>
            <strong>永遠保持普通文字（開關開啟也受保護）</strong>：題號標籤（<code>1.</code>、<code>4. (a)</code>、<code>(b)</code>、<code>A.</code>）、試卷標題與行政欄位——學年（<code>2025-2026</code>、<code>2026/2027</code>、<code>2026-27</code>、<code>25-26 中四級</code>）、日期時間（<code>2026-12-13</code>、<code>13/12/2026</code>、<code>8:30 - 10:00</code>）、公開試／校內試卷編號（<code>2022-DSE</code>、<code>HKDSE 2026-MATH-CP 1</code>、<code>2022-TSA-MATH-9MC1(Q)-5</code>）、級別頁數範圍（<code>P1 - P6</code>、<code>S.1 - S.3</code>、<code>第 1-3 頁</code>、<code>第 1 / 12 頁</code>、<code>p. 1 / 8</code>）、班別與選項列表（<code>6A 班</code>、<code>4A / 4B</code>、<code>A / B / C / D</code>、<code>T / F</code>）、電話號碼（<code>電話：2345-6789</code>），以及網址、電郵、英文連字詞與純字母底線識別字（<code>e-mail</code>、<code>well-known</code>、<code>file_name</code>）。
          </li>
        </ul>
        <div className="table-scroll" style={{ marginTop: 8 }}>
          <table className="data-table math-guide-table">
            <thead>
              <tr>
                <th style={{ width: '24%' }}>原文內容</th>
                <th style={{ width: '28%' }}>數學試卷：關（預設）</th>
                <th style={{ width: '28%' }}>數學試卷：開（{alt}+5）</th>
                <th style={{ width: '20%' }}>差異說明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>2025-2026 學年</code>
                </td>
                <td className="math-guide-mono">
                  ⠼⠃⠚⠃⠑⠤⠼⠃⠚⠃⠋⠀⠓⠻⠄⠝⠲⠄
                  <br />
                  （ASCII：<code>#bjbe-#bjbf h]&apos;n4&apos;</code>）
                </td>
                <td className="math-guide-mono">
                  ⠼⠃⠚⠃⠑⠤⠼⠃⠚⠃⠋⠀⠓⠻⠄⠝⠲⠄
                  <br />
                  （ASCII：<code>#bjbe-#bjbf h]&apos;n4&apos;</code>）
                </td>
                <td>
                  <strong>開關兩者皆自動保護為學年</strong>，不會誤譯為減號 ⠐⠤
                </td>
              </tr>
              <tr>
                <td>
                  <code>性別：男/女</code>
                </td>
                <td className="math-guide-mono">
                  ⠎⠴⠈⠏⠾⠄⠒⠀⠝⠜⠄⠀⠸⠌⠀⠝⠚⠠
                  <br />
                  （ASCII：<code>s0@p)&apos;3 n&gt;&apos; _/ nj,</code>）
                </td>
                <td className="math-guide-mono">
                  ⠎⠴⠈⠏⠾⠄⠒⠀⠝⠜⠄⠀⠸⠌⠀⠝⠚⠠
                  <br />
                  （ASCII：<code>s0@p)&apos;3 n&gt;&apos; _/ nj,</code>）
                </td>
                <td>日常文書保持中文字與斜線 ⠸⠌</td>
              </tr>
              <tr>
                <td>
                  <code>佔全班 3/5 的同學</code>
                </td>
                <td className="math-guide-mono">
                  ⠉⠖⠭⠆⠄⠏⠘⠀⠼⠉⠸⠌⠼⠑⠀⠞⠗⠾⠦⠄⠓⠻⠄
                  <br />
                  （ASCII：<code>c6x2&apos;p^ #c_/#e tr)8&apos;h]&apos;</code>）
                </td>
                <td className="math-guide-mono">
                  ⠉⠖⠭⠆⠄⠏⠘⠀⠼⠉⠌⠑⠀⠞⠗⠾⠦⠄⠓⠻⠄
                  <br />
                  （ASCII：<code>c6x2&apos;p^ #c/e tr)8&apos;h]&apos;</code>）
                </td>
                <td>關閉維持斜線 ⠸⠌；開啟譯為 UEB 數值分數 ⠼⠉⠌⠑</td>
              </tr>
              <tr>
                <td>
                  <code>概率相等於 7/12。</code>
                </td>
                <td className="math-guide-mono">
                  ⠗⠣⠈⠇⠭⠄⠎⠒⠞⠛⠁⠹⠀⠼⠛⠸⠌⠼⠁⠃⠿
                  <br />
                  （ASCII：<code>r&lt;@lx&apos;s3tga? #g_/#ab=</code>）
                </td>
                <td className="math-guide-mono">
                  ⠗⠣⠈⠇⠭⠄⠎⠒⠞⠛⠁⠹⠀⠼⠛⠌⠁⠃⠿
                  <br />
                  （ASCII：<code>r&lt;@lx&apos;s3tga? #g/ab=</code>）
                </td>
                <td>關閉維持斜線 ⠸⠌；開啟譯為 UEB 簡單數值分數 ⠼⠛⠌⠁⠃</td>
              </tr>
              <tr>
                <td>
                  <code>3. 圖中所示為 y = -2x^2 - 5x + k 的圖像。</code>
                </td>
                <td className="math-guide-mono">
                  ⠼⠉⠲⠀⠾⠧⠄⠉⠦⠎⠕⠁⠎⠊⠂⠺⠩⠄⠀⠰⠽⠀⠐⠶⠀⠤⠼⠃⠭⠈⠢⠼⠃⠀⠤⠀⠼⠑⠭⠀⠐⠖⠀⠰⠅⠀⠞⠗⠾⠧⠄⠉⠒⠂⠿
                </td>
                <td className="math-guide-mono">
                  ⠼⠉⠲⠀⠾⠧⠄⠉⠦⠎⠕⠁⠎⠊⠂⠺⠩⠄⠀⠰⠽⠀⠐⠶⠀⠐⠤⠼⠃⠭⠔⠼⠃⠐⠤⠼⠑⠭⠐⠖⠅⠀⠞⠗⠾⠧⠄⠉⠒⠂⠿
                </td>
                <td>兩者皆保留題號 3.；開啟後將負號 ⠐⠤、次方 ⠔ 與變數 k 統一為 UEB 數學點字</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="guide-section">
        <h3>二、匯入 Microsoft Word（.docx）與 MathType 試卷</h3>
        <ul>
          <li>
            <strong>支援解析 4 類 Word 數學內容</strong>：Word 內建方程式（OMML）、MathType／舊版 Equation 3.0 物件（離線讀取 OLE MTEF v3／v5）、Word 格式上下標（<code>x²</code>、<code>a₁</code>），以及 <code>Symbol</code> 字型／<code>MT Extra</code> 插入的希臘字母與符號（從 Word 或 PDF 直接複製貼上的 PUA 運算符號與希臘字母亦會自動標準化，同時保留一般項目符號）。
          </li>
          <li>
            <strong>整份開啟（{mod}+O 或直接拖放）</strong>：自動保留段落、對齊與分頁，左欄以清晰線性寫法（如 <code>{'\\frac{...}{...}'}</code>、<code>√(...)</code>）呈現，背景同時保存完整 MathML 確保點字精度；偵測到公式時會自動開啟「數學試卷（{alt}+5）」，若開啟的是<strong>不含數學公式的純文字 <code>.docx</code></strong> 則會自動將 {alt}+5 重設為關閉；若匯入時停留在 Comp6／Comp8 模式，通知列會提示按 <code>{alt}+4</code> 切回廣東話模式；存檔一律另存為 <code>.bxb</code>，絕不覆蓋原 <code>.docx</code>。
          </li>
          <li>
            <strong>局部貼上</strong>：在 Word 選取含方程式的段落按複製，直接貼進文字編輯區即可自動抽取轉換（並支援含短破折號 <code>–</code> 的算式／坐標如 <code>(–4, –1)</code> 及乘法中圓點 <code>a²·a³</code>）。
          </li>
          <li>
            <strong>圖片式算式與幾何圖形提醒</strong>：若試卷含有貼圖算式或幾何圖形，匯入通知會報讀「另含 N 幅圖片或圖形（需配合觸覺圖）」。純截圖無法直接識別成數學點字，建議改用公式物件、OCR 轉 LaTeX 或配合觸覺圖。
          </li>
        </ul>
      </section>

      <section className="guide-section">
        <h3>三、手動輸入算式與「數學符號面板」（{mod}+Shift+M）</h3>
        <ul>
          <li>
            <strong>無障礙符號面板（{mod}+Shift+M）</strong>：分設「四則與比較」、「分數、次方與根號」、「幾何與希臘字母」、「函數與集合」四個分頁，可全程以鍵盤操作。插入 <code>{'\\frac{分子}{分母}'}</code>、<code>√(x)</code>、<code>{'log_{10}(x)'}</code> 等模板時會自動反白第一個佔位字，直接輸入即可替換。
          </li>
          <li>
            <strong>左欄線性輸入貼士</strong>：繁分數寫 <code>{'\\frac{1}{(p^2q)^3(pq^4)^{-2}}'}</code>（多字元次方／下標請加 <code>{'{}'}</code> 如 <code>{'^{-2}'}</code>、<code>{'_{10}'}</code>）；平方根寫 <code>√(x + 1)</code> 或 <code>{'\\sqrt{x + 1}'}</code>，立方根寫 <code>{'\\sqrt[3]{27}'}</code> 或 <code>∛27</code>；絕對值用一對直線符號夾住內容。
          </li>
        </ul>
      </section>

      <section className="guide-section">
        <h3>四、LaTeX 算式與 .tex／.md 文件匯入</h3>
        <ul>
          <li>
            <strong>支援定界符與數學環境（不受 {alt}+5 開關影響）</strong>：行內 <code>{'$...$'}</code>、<code>{'\\(...\\)'}</code>、<code>{'\\begin{math}...\\end{math}'}</code>；獨立算式 <code>{'$$...$$'}</code>、<code>{'\\[...\\]'}</code>、<code>{'\\begin{displaymath}...\\end{displaymath}'}</code>；結構環境 <code>cases</code>、<code>pmatrix</code>／<code>bmatrix</code>／<code>vmatrix</code>、<code>align</code>／<code>align*</code>／<code>aligned</code>、<code>equation</code>、<code>gather</code>、<code>multline</code>。
          </li>
          <li>
            <strong>進階數學指令</strong>：支援積分 <code>{'\\int_0^1 x^2\\,dx'}</code>、求和 <code>{'\\sum_{i=1}^{n}'}</code>、連乘 <code>{'\\prod'}</code>、極限 <code>{'\\lim_{x\\to 0}'}</code>、二項式 <code>{'\\binom{n}{k}'}</code>、集合與數系 <code>{'\\in'}</code>／<code>{'\\cup'}</code>／<code>{'\\cap'}</code>／<code>{'\\mathbb{R}'}</code>、向量 <code>{'\\overrightarrow{AB}'}</code> 及化學式 <code>{'\\ce{2H2 + O2 -> 2H2O}'}</code>。
          </li>
          <li>
            <strong>算式括號內切勿夾雜中文</strong>：UEB 數學引擎無法編譯漢字，含中文的區段（如 <code>{'$x = 3 厘米$'}</code>）不會視為 LaTeX。請改寫成 <code>{'$x = 3$ 厘米'}</code> 或 <code>{'面積 $= 5\\text{ cm}^2$'}</code>。
          </li>
          <li>
            <strong>匯入 .tex 與 .md 檔案</strong>：<code>.tex</code> 會自動擷取正文、去除註解同時保留 <code>50%</code>（<code>{'50\\%'}</code>）、清理 <code>{'\\label'}</code>／<code>{'\\ref'}</code>／<code>{'\\cite'}</code>／<code>{'\\includegraphics'}</code>／<code>{'\\begin{proof}'}</code> 等標籤並把多行公式摺疊到單行；<code>.md</code> 會清理標題與粗斜體同時保留一般文字大括號與多行 <code>{'$$...$$'}</code>。注意：<code>{'\\newcommand'}</code> 自訂巨集暫不展開，大型表格或繪圖需人工配合觸覺圖校對。
          </li>
        </ul>
        <div className="table-scroll" style={{ marginTop: 8 }}>
          <table className="data-table math-guide-table">
            <thead>
              <tr>
                <th style={{ width: '34%' }}>港元金額與算式保護示例</th>
                <th style={{ width: '24%' }}>程式判斷</th>
                <th style={{ width: '42%' }}>實測點字輸出 / 說明</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>
                  <code>{'求 $x^2 + 3x - 5 = 0$ 的解。'}</code>
                </td>
                <td>
                  <strong>LaTeX 算式</strong>
                </td>
                <td className="math-guide-mono">
                  ⠗⠡⠄⠀⠭⠰⠔⠼⠃⠐⠖⠼⠉⠭⠐⠤⠼⠑⠀⠐⠶⠀⠼⠚⠀⠞⠗⠓⠬⠂⠿
                </td>
              </tr>
              <tr>
                <td>
                  <code>入場費 $50，成人票 $80。</code>
                </td>
                <td>
                  <strong>金額（受保護）</strong>
                </td>
                <td className="math-guide-mono">
                  ⠚⠢⠄⠭⠒⠄⠋⠩⠈⠀⠈⠎⠼⠑⠚⠤⠎⠴⠄⠚⠫⠄⠯⠽⠈⠀⠈⠎⠼⠓⠚⠿
                  <br />
                  （兩處金額之間的中文不會被吞進算式）
                </td>
              </tr>
              <tr>
                <td>
                  <code>{'門票 HK$100，若買 $x$ 張則共需 $100x$ 元。'}</code>
                </td>
                <td>
                  <strong>HK$ 受保護，後兩處為算式</strong>
                </td>
                <td className="math-guide-mono">
                  ⠍⠮⠄⠯⠽⠈⠀⠠⠠⠓⠅⠈⠎⠼⠁⠚⠚⠤⠚⠪⠄⠍⠬⠠⠀⠰⠭⠀⠉⠒⠉⠨⠅⠦⠂⠎⠚⠀⠼⠁⠚⠚⠭⠀⠆⠄⠿
                </td>
              </tr>
              <tr>
                <td>
                  <code>{'Price is $50, and $x+1$ is the answer.'}</code>
                </td>
                <td>
                  <strong>前為金額，後為算式</strong>
                </td>
                <td>
                  <code>$50</code> 受保護為金額，只將後方的 <code>{'$x+1$'}</code> 譯為數學
                </td>
              </tr>
              <tr>
                <td>
                  <code>{'售價 \\$50。'}</code>
                </td>
                <td>
                  <strong>強制輸出普通 $</strong>
                </td>
                <td className="math-guide-mono">
                  ⠎⠡⠂⠅⠃⠈⠀⠈⠎⠼⠑⠚⠿
                  <br />
                  （與 <code>售價 $50。</code> 輸出完全相同，無殘留反斜線；若在 Comp6／Comp8 則保留原貌）
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="guide-section">
        <h3>五、中數混排空格、級別連動與校對列印</h3>
        <ul>
          <li>
            <strong>中數混排空格規範</strong>：算式與中文字相鄰時會自動補齊 1 個點字空格（<code>⠀</code>），遇非空格中文標點（如 <code>，。；：、</code>）則不重複加空：
            <br />
            <code>{'求$x^2+1$的值'}</code> →{' '}
            <span className="math-guide-mono">⠗⠡⠄⠀⠭⠰⠔⠼⠃⠐⠖⠼⠁⠀⠞⠗⠉⠗⠄</span>（ASCII：
            <code>{'r*\' x;9#b"6#a trcr\''}</code>）
            <br />
            <code>{'求$x^2+1$。'}</code> →{' '}
            <span className="math-guide-mono">⠗⠡⠄⠀⠭⠰⠔⠼⠃⠐⠖⠼⠁⠿</span>（ASCII：
            <code>{'r*\' x;9#b"6#a='}</code>）
          </li>
          <li>
            <strong>UEB 一級／二級切換</strong>：廣東話模式下隨「混排英文」下拉選單切換；純英文模式下隨當前模式切換。例（UEB 二級）：<code>{'Solve $x^2 - 4 = 0$ for $x$.'}</code> →{' '}
            <span className="math-guide-mono">⠠⠎⠕⠇⠧⠑⠀⠭⠰⠔⠼⠃⠐⠤⠼⠙⠀⠐⠶⠀⠼⠚⠀⠿⠀⠰⠭⠲</span>（ASCII：
            <code>{',solve x;9#b"-#d "7 #j = ;x4'}</code>）。
          </li>
          <li>
            <strong>校對鎖定與列印（{mod}+P）</strong>：於下方「逐詞對照列」可檢視 Unicode 與 ASCII 碼，按 <code>Shift+F11</code> 可手動修改單條結果並按 <code>F12</code> 鎖定；按 <code>{mod}+P</code> 可預覽 40×26 斷行分頁、匯出格式化點字（<code>.brf</code>）或於桌面版 RAW 直印。
          </li>
        </ul>
      </section>

      <section className="guide-section">
        <h3>六、香港中小學數學實戰範例雙照總表</h3>
        <p style={{ margin: '0 0 8px', fontSize: 13, color: 'var(--text-muted)' }}>
          以下全部輸出均經本工具實機引擎逐字驗證，同時附上 Unicode 點字與 NABCC ASCII 碼供點字顯示器及列印校對使用。
        </p>
        <div className="table-scroll">
          <table className="data-table math-guide-table">
            <thead>
              <tr>
                <th style={{ width: '14%' }}>題型</th>
                <th style={{ width: '28%' }}>左欄輸入範例</th>
                <th style={{ width: '8%' }}>{alt}+5</th>
                <th style={{ width: '28%' }}>Unicode 點字輸出</th>
                <th style={{ width: '22%' }}>NABCC ASCII</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>四則運算</td>
                <td>
                  <code>計算 3 × 4 ÷ 2 = 6。</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠅⠩⠈⠎⠆⠈⠀⠼⠉⠐⠦⠼⠙⠐⠌⠼⠃⠀⠐⠶⠀⠼⠋⠿
                </td>
                <td className="math-guide-mono">{'k%@s2@ #c"8#d"/#b "7 #f='}</td>
              </tr>
              <tr>
                <td>繁分數與負指數</td>
                <td>
                  <code>{'1. 化簡 \\frac{1}{(p^2q)^3(pq^4)^{-2}}，並以正指數表示答案。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠼⠁⠲⠀⠋⠃⠈⠅⠘⠁⠀⠰⠷⠼⠁⠨⠌⠐⠣⠏⠔⠼⠃⠟⠐⠜⠔⠼⠉⠐⠣⠏⠟⠔⠼⠙⠐⠜⠔⠣⠐⠤⠼⠃⠜⠾⠤⠏⠴⠂⠊⠠⠉⠴⠉⠊⠁⠎⠧⠈⠏⠽⠁⠎⠊⠂⠞⠏⠐⠝⠈⠿
                </td>
                <td className="math-guide-mono">
                  {'#a4 fb@k^a ;(#a./"<p9#bq">9#c"<pq9#d">9<"-#b>)-p01i,c0ciasv@pyasi1tp"n@='}
                </td>
              </tr>
              <tr>
                <td>根式與立方根</td>
                <td>
                  <code>{'求 √(x + 1) 及 \\sqrt[3]{27} 的值。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠗⠡⠄⠀⠰⠩⠭⠐⠖⠼⠁⠬⠀⠗⠢⠄⠀⠰⠰⠩⠔⠼⠉⠼⠃⠛⠬⠀⠞⠗⠉⠗⠄⠿
                </td>
                <td className="math-guide-mono">{"r*' ;%x\"6#a+ r5' ;;%9#c#bg+ trcr'="}</td>
              </tr>
              <tr>
                <td>主項變換</td>
                <td>
                  <code>2. 令 v 成為公式 1/u + 2/v = 3/f 的主項。</code>
                </td>
                <td>開</td>
                <td className="math-guide-mono">
                  ⠼⠃⠲⠀⠇⠴⠂⠀⠰⠧⠀⠎⠴⠄⠺⠩⠄⠅⠦⠎⠗⠀⠰⠷⠼⠁⠨⠌⠥⠾⠐⠖⠷⠼⠃⠨⠌⠧⠾⠀⠐⠶⠀⠰⠷⠼⠉⠨⠌⠋⠾⠀⠞⠗⠉⠹⠁⠓⠰⠂⠿
                </td>
                <td className="math-guide-mono">
                  {'#b4 l01 ;v s0\'w%\'k8sr ;(#a./u)"6(#b./v) "7 ;(#c./f) trc?ah;1='}
                </td>
              </tr>
              <tr>
                <td>對數與函數</td>
                <td>
                  <code>求 m 的最小值使得 log_9(P(1)P(2)...P(m)) {'<'} -100。</code>
                </td>
                <td>開</td>
                <td className="math-guide-mono">
                  ⠗⠡⠄⠀⠰⠍⠀⠞⠗⠉⠚⠈⠎⠽⠁⠉⠗⠄⠎⠊⠁⠞⠨⠀⠇⠕⠛⠰⠢⠼⠊⠐⠣⠠⠏⠐⠣⠼⠁⠐⠜⠠⠏⠐⠣⠼⠃⠐⠜⠲⠲⠲⠠⠏⠐⠣⠍⠐⠜⠐⠜⠀⠈⠣⠀⠐⠤⠼⠁⠚⠚⠿
                </td>
                <td className="math-guide-mono">
                  {'r*\' ;m trcj@syacr\'siat. log;5#i"<,p"<#a">,p"<#b">444,p"<m">"> @< "-#ajj='}
                </td>
              </tr>
              <tr>
                <td>幾何與角度</td>
                <td>
                  <code>已知 ∠ABD = 35°。</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">⠊⠠⠉⠊⠀⠸⠪⠠⠠⠁⠃⠙⠀⠐⠶⠀⠼⠉⠑⠘⠚⠿</td>
                <td className="math-guide-mono">{'i,ci _[,,abd "7 #ce^j='}</td>
              </tr>
              <tr>
                <td>幾何垂直與全等</td>
                <td>
                  <code>8. 已知 AC⊥DE 及 AC 為 ∠DAE 的角平分線。(a) 證明 △AFD ≅ △AFE。</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠼⠓⠲⠀⠊⠠⠉⠊⠀⠰⠠⠠⠁⠉⠀⠼⠤⠀⠠⠠⠙⠑⠀⠗⠢⠄⠀⠰⠠⠠⠁⠉⠀⠺⠩⠄⠀⠸⠪⠠⠠⠙⠁⠑⠀⠞⠗⠅⠻⠐⠯⠴⠄⠋⠫⠎⠲⠈⠿⠀⠐⠣⠁⠐⠜⠀⠉⠴⠈⠍⠴⠄⠀⠰⠫⠼⠉⠱⠠⠠⠁⠋⠙⠀⠐⠸⠔⠀⠰⠫⠼⠉⠱⠠⠠⠁⠋⠑⠿
                </td>
                <td className="math-guide-mono">
                  {'#h4 i,ci ;,,ac #- ,,de r5\' ;,,ac w%\' _[,,dae trk]"&0\'f$s4@= "<a"> c0@m0\' ;$#c:,,afd "_9 ;$#c:,,afe='}
                </td>
              </tr>
              <tr>
                <td>體積與單位次方</td>
                <td>
                  <code>已知四面體 ABCD 的體積為 45 cm^3。</code>
                </td>
                <td>開</td>
                <td className="math-guide-mono">
                  ⠊⠠⠉⠊⠎⠓⠈⠍⠲⠂⠾⠩⠁⠀⠠⠠⠁⠃⠉⠙⠀⠞⠗⠾⠩⠁⠉⠗⠺⠩⠄⠀⠼⠙⠑⠀⠉⠍⠰⠔⠼⠉⠿
                </td>
                <td className="math-guide-mono">{"i,cish@m41)%a ,,abcd tr)%acrw%' #de cm;9#c="}</td>
              </tr>
              <tr>
                <td>複合度量單位</td>
                <td>
                  <code>速率為 60 km/h，加速度為 9.8 m/s^2。</code>
                </td>
                <td>開</td>
                <td className="math-guide-mono">
                  ⠭⠟⠇⠭⠄⠺⠩⠄⠀⠼⠋⠚⠀⠅⠍⠸⠌⠓⠤⠅⠃⠭⠟⠞⠧⠂⠺⠩⠄⠀⠼⠊⠲⠓⠀⠍⠸⠌⠎⠰⠔⠼⠃⠿
                </td>
                <td className="math-guide-mono">{"xqlx'w%' #fj km_/h-kbxqtv1w%' #i4h m_/s;9#b="}</td>
              </tr>
              <tr>
                <td>坐標與短破折號</td>
                <td>
                  <code>點 A 及點 B 的坐標分別為 (–4, –1) 及 (9, –1)。</code>
                </td>
                <td>開</td>
                <td className="math-guide-mono">
                  ⠞⠖⠁⠀⠠⠁⠀⠗⠢⠄⠞⠖⠁⠀⠰⠠⠃⠀⠞⠗⠉⠕⠂⠏⠽⠋⠫⠏⠾⠄⠺⠩⠂⠀⠐⠣⠐⠤⠼⠙⠂⠀⠐⠤⠼⠁⠐⠜⠀⠗⠢⠄⠀⠐⠣⠼⠊⠂⠀⠐⠤⠼⠁⠐⠜⠿
                </td>
                <td className="math-guide-mono">
                  {'t6a ,a r5\'t6a ;,b trco1pyf$p)\'w%1 "<"-#d1 "-#a"> r5\' "<#i1 "-#a">='}
                </td>
              </tr>
              <tr>
                <td>乘法中圓點</td>
                <td>
                  <code>化簡 a²·a³ = a⁵。</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠋⠃⠈⠅⠘⠁⠀⠁⠰⠔⠼⠃⠐⠲⠁⠔⠼⠉⠀⠐⠶⠀⠁⠰⠔⠼⠑⠿
                </td>
                <td className="math-guide-mono">{'fb@k^a a;9#b"4a9#c "7 a;9#e='}</td>
              </tr>
              <tr>
                <td>試卷標題保護</td>
                <td>
                  <code>2022-DSE 數學試卷（6A 班，8:30 - 10:00）</code>
                </td>
                <td>開</td>
                <td className="math-guide-mono">
                  ⠼⠃⠚⠃⠃⠤⠠⠠⠙⠎⠑⠀⠎⠧⠈⠓⠻⠄⠎⠊⠈⠅⠆⠁⠀⠶⠀⠼⠋⠠⠁⠀⠏⠘⠤⠀⠼⠓⠒⠼⠉⠚⠀⠤⠀⠼⠁⠚⠒⠼⠚⠚⠶
                </td>
                <td className="math-guide-mono">
                  {'#bjbb-,,dse sv@h]\'si@k2a 7 #f,a p^- #h3#cj - #aj3#jj7'}
                </td>
              </tr>
              <tr>
                <td>一元二次方程</td>
                <td>
                  <code>{'求 $x^2 + 3x - 5 = 0$ 的解。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">⠗⠡⠄⠀⠭⠰⠔⠼⠃⠐⠖⠼⠉⠭⠐⠤⠼⠑⠀⠐⠶⠀⠼⠚⠀⠞⠗⠓⠬⠂⠿</td>
                <td className="math-guide-mono">{'r*\' x;9#b"6#cx"-#e "7 #j trh+1='}</td>
              </tr>
              <tr>
                <td>定積分</td>
                <td>
                  <code>{'計算 $\\int_0^1 x^2\\,dx$ 的值。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">⠅⠩⠈⠎⠆⠈⠀⠰⠰⠮⠢⠼⠚⠔⠼⠁⠭⠔⠼⠃⠰⠙⠭⠀⠞⠗⠉⠗⠄⠿</td>
                <td className="math-guide-mono">{"k%@s2@ ;;!5#j9#ax9#b;dx trcr'="}</td>
              </tr>
              <tr>
                <td>求和公式</td>
                <td>
                  <code>{'公式：$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠅⠦⠎⠗⠒⠀⠠⠨⠎⠨⠢⠰⠣⠊⠐⠶⠼⠁⠜⠨⠔⠝⠊⠀⠐⠶⠀⠰⠷⠝⠐⠣⠝⠐⠖⠼⠁⠐⠜⠨⠌⠼⠃⠾
                </td>
                <td className="math-guide-mono">{'k8sr3 ,.s.5;<i"7#a>.9ni "7 ;(n"<n"6#a">./#b)'}</td>
              </tr>
              <tr>
                <td>聯立方程</td>
                <td>
                  <code>{'解聯立方程 \\begin{cases} x+y=3 \\\\ x-y=1 \\end{cases}。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠓⠬⠂⠇⠆⠄⠇⠢⠄⠋⠰⠭⠴⠄⠀⠸⠣⠠⠀⠭⠐⠖⠽⠀⠐⠶⠀⠼⠉⠠⠀⠸⠀⠠⠀⠭⠐⠤⠽⠀⠐⠶⠀⠼⠁⠠⠀⠿
                </td>
                <td className="math-guide-mono">{'h+1l2\'l5\'f;x0\' _<, x"6y "7 #c, _ , x"-y "7 #a, ='}</td>
              </tr>
              <tr>
                <td>矩陣</td>
                <td>
                  <code>{'矩陣 $A = \\begin{pmatrix} 1 & 2 \\\\ 3 & 4 \\end{pmatrix}$。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠅⠚⠁⠉⠫⠂⠀⠠⠁⠀⠐⠶⠀⠠⠐⠣⠼⠁⠀⠼⠃⠠⠐⠜⠸⠀⠠⠐⠣⠼⠉⠀⠼⠙⠠⠐⠜⠿
                </td>
                <td className="math-guide-mono">{'kjac$1 ,a "7 ,"<#a #b,">_ ,"<#c #d,">='}</td>
              </tr>
              <tr>
                <td>極限與二項式</td>
                <td>
                  <code>{'求 \\(\\lim_{x\\to 0} \\frac{\\sin x}{x} = 1\\) 及 \\(\\binom{n}{k}\\)。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠗⠡⠄⠀⠰⠰⠇⠊⠍⠢⠣⠭⠳⠕⠼⠚⠜⠷⠎⠊⠝⠭⠨⠌⠭⠾⠀⠐⠶⠀⠼⠁⠀⠗⠢⠄⠀⠰⠰⠐⠣⠷⠝⠨⠌⠅⠾⠐⠜⠿
                </td>
                <td className="math-guide-mono">{'r*\' ;;lim5<x\\o#j>(sinx./x) "7 #a r5\' ;;"<(n./k)">='}</td>
              </tr>
              <tr>
                <td>集合與實數集</td>
                <td>
                  <code>{'若 $x \\in \\mathbb{R}$ 且 $A \\cup B$ 非空。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">⠚⠪⠄⠀⠰⠭⠀⠘⠑⠀⠈⠆⠰⠠⠗⠀⠭⠑⠁⠀⠠⠁⠨⠖⠠⠃⠀⠋⠓⠓⠦⠿</td>
                <td className="math-guide-mono">{"j[' ;x ^e @2;,r xea ,a.6,b fhh8="}</td>
              </tr>
              <tr>
                <td>金額與代數混排</td>
                <td>
                  <code>{'門票 HK$100，若買 $x$ 張則共需 $100x$ 元。'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">
                  ⠍⠮⠄⠯⠽⠈⠀⠠⠠⠓⠅⠈⠎⠼⠁⠚⠚⠤⠚⠪⠄⠍⠬⠠⠀⠰⠭⠀⠉⠒⠉⠨⠅⠦⠂⠎⠚⠀⠼⠁⠚⠚⠭⠀⠆⠄⠿
                </td>
                <td className="math-guide-mono">{"m!'&y@ ,,hk@s#ajj-j['m+, ;x c3c.k81sj #ajjx 2'="}</td>
              </tr>
              <tr>
                <td>純英文 UEB 二級</td>
                <td>
                  <code>{'Solve $x^2 - 4 = 0$ for $x$.'}</code>
                </td>
                <td>關</td>
                <td className="math-guide-mono">⠠⠎⠕⠇⠧⠑⠀⠭⠰⠔⠼⠃⠐⠤⠼⠙⠀⠐⠶⠀⠼⠚⠀⠿⠀⠰⠭⠲</td>
                <td className="math-guide-mono">{',solve x;9#b"-#d "7 #j = ;x4'}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section className="guide-section">
        <h3>七、常見問題排解（FAQ）</h3>
        <ul>
          <li>
            <strong>貼上純文字 2x + 3 = 7 沒有按數學規則轉譯？</strong>請按 <strong>{alt}+5</strong> 開啟「數學試卷（算式優先）」，或用 <code>{'$2x + 3 = 7$'}</code> 包住。
          </li>
          <li>
            <strong>開啟 {alt}+5 後，學年 2025-2026、時間 8:30 - 10:00、試卷編號 2022-DSE 或 6A 班會不會誤譯？</strong>不會。常見試卷行政標題、學年日期、時間、試卷編號、級別／頁數範圍、班別與多選列表即使開啟 {alt}+5 亦受保護；只有具歧義的短比數或識別字（如 <code>佔全班 3/5 的同學</code>、<code>exam_01</code>）會跟隨開關切換。
          </li>
          <li>
            <strong>寫了 {'$x = 3 厘米$'} 卻沒有轉成數學？</strong>算式定界符內夾雜中文字不會視為 LaTeX，請將中文字寫在外面（<code>{'$x = 3$ 厘米'}</code>）。
          </li>
          <li>
            <strong>為什麼極少數情況金額前仍要加 \$？</strong>自動規則已保護 <code>$50</code>、<code>HK$100</code>、<code>US$20</code>；如遇極端寫法（例如 <code>{'$5 及 6$'}</code>），於前面寫成 <code>{'\\$'}</code> 即可強制輸出普通 <code>$</code>。
          </li>
          <li>
            <strong>輸入 LaTeX 到一半未打完結尾符號會否當機？</strong>不會，打完補齊右大括號或結尾 <code>$</code> 即會自動轉正。
          </li>
          <li>
            <strong>Word 內用截圖貼上的圖片公式能轉譯嗎？</strong>純圖片無法直接轉成數學點字（匯入時會提示圖片數量），需改用公式物件、OCR 轉 LaTeX 或配合觸覺圖。
          </li>
          <li>
            <strong>為什麼切到 Comp6／Comp8 模式後 LaTeX 不再轉譯？</strong>電腦點字模式用於精確呈現程式碼與符號，如需轉譯數學請切回廣東話或 UEB／US 英文模式。
          </li>
          <li>
            <strong>目前有支援 Typst 語法嗎？</strong>現階段（測試版）尚未支援 Typst 的 <code>.typ</code> 檔案與 <code>frac(a, b)</code> 寫法。
          </li>
        </ul>
      </section>
    </div>
  );
}
