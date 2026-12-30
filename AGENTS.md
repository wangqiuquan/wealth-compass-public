# 明镜 · 全球市场与个人理财日报 — 开发者与 Codex 协作约定

本文件供后续开发（包括 Codex）自动读取，记录「明镜」当前稳定版本架构、审美红线、已踩过的技术坑和验收标准。

## 1. 项目定位与隔离红线

- **线上地址**：https://wangqiuquan.github.io/wealth-compass-public/
- **Git 仓库**：https://github.com/wangqiuquan/wealth-compass-public（稳定基线标签：`v2.0-stable`，对应主提交 `862b5ec`）
- **部署形态**：纯静态 React + TypeScript + Vite 前端托管在 GitHub Pages，行情/研报/公告/新闻由浏览器直连公开 CORS 接口；每日快照与近 7 天全文由 GitHub Actions 自动更新。
- **严格隔离**：所有修改仅限本目录 `apps/wealth-compass-public/` 内。**严禁**修改父目录 ETF 主仓库的任何 tracked 文件或其他子应用（`x-digest-public`、`ashare-thermometer-public`、`gv100-public`）。提交推送前必须确认父目录 `git status -s` 仅包含 `?? apps/`。
- **合规红线**：仅做公开信息整理、研究分析与教育工具，不托管资金、不构成买卖推荐/荐股；**严禁绕过任何反爬或验证码挑战**（如 SiteGround `sg-captcha` 必须合规跳过）。

## 2. 8 大导航与核心文件索引

- **入口与路由**：`src/App.tsx`（Hash 路由：`#overview` / `#chart` / `#pro` / `#news` / `#markets` / `#stocks` / `#books` / `#tools`）
- **类型与本地存储**：`src/types.ts`、`src/storage.ts`、`src/format.ts`
- **实时数据服务层**：
  - `src/services/eastmoney.ts`：腾讯主源 + 东财备源（搜索、实时报价、分时、日/周/月/分钟 K 线、`fetchFullKline` 上市至今分段全历史 K 线）、东财 F10 财报/现金流/分红、`zzshare` 全市场 5Y PE/PB、`fundgz` ETF 估净值，以及同花顺风格三合一实时接口（`fetchStockReports` / `fetchStockNotices` / `fetchStockNews`）。
  - `src/services/analysis.ts`：均线/BOLL/MACD/RSI、技术体检、动态实时 5Y 估值分位、ETF 分析指标。
  - `src/services/masters.ts`：深度财务健康（扣非/OCF/FCF/净现比/ROIC/杜邦三因子/真实股息率 vs 10Y国债/红黄绿排雷/估值价锚）、自定义买入价安全边际与盈亏比测算、6 大师（个股）与 3 大师（ETF）蒸馏会诊引擎及 4 档风格权重。
  - `src/services/smc.ts`：LuxAlgo Smart Money Concepts（CC BY-NC-SA 4.0）TypeScript 中文汉化版。
- **主要页面组件**：
  - `src/components/ChartTerminalTab.tsx`：「看盘」（`lightweight-charts` v5.4.0，含「全部历史」、深度体检、6/3 大师圆桌、杜邦/分红、成本测算、同花顺研报/公告白话排雷/实时资讯 3 分页）。
  - `src/components/ProChartTab.tsx`：「专业看盘」（懒加载 `klinecharts` v10.1.1，含画线、SMC、个人成本线、多图分屏、全历史 K 线、TradingView 盲测回放练习 + `¥100,000` 虚拟买卖计分板、右侧栏「SMC 解读 / 大师会诊 / 自选」）。
  - `src/components/NewsHubTab.tsx`：「全网精选」（双轨切换：**每日深度精选**含「只看深度长文」开关 + **12 篇常驻大师文库与实战语录**）。
  - `src/components/ReaderDrawer.tsx`：站内全文精读抽屉（`中文精读 / 逐段双语 / 英文原文`、`A-/A/A+` 字号、`宽屏`、7 天有效期提示、常驻文库与本地长文剪藏）。
  - `src/components/ManualClipModal.tsx`：多平台剪藏（抖音/淘股吧/雪球/X/专栏，支持 20,000 字长文与 FxTwitter X 链接直抓）。
  - `src/components/CompaniesTab.tsx`：「公司与价值」（50 家精选档案，集成零延迟大师初诊共识）。
- **常驻知识库与样式**：
  - `src/data/mastersLibrary.ts`：12 篇原创结构化深度精读（每篇 1,427–1,702 汉字，永久保存不受 7 天清理）。
  - `src/styles.css`：全站暖白纸墨与深/浅看盘终端样式。
- **后台自动更新管道（GitHub Actions）**：
  - `scripts/update_news.py` + `scripts/sources.json` + `scripts/requirements.txt`（已接入 `trafilatura>=1.12.0` Apache-2.0 做长文干净正文抽取 + 橡树资本备忘录抓取 + 7 天内 `<600` 字符短水文过滤 + 1 对 1 段落中译）。
  - `scripts/update_global.py` + `scripts/_ashare_core.py`：全球双温度计、15 项资产、24 只指数估值与 50 家核心企业快照。
  - `.github/workflows/daily-update.yml`：每日北京时间 08:00 / 17:30 / 21:00 自动更新并提交 `public/data/global-snapshot.json`、`public/data/news-snapshot.json` 与 `public/data/articles`。

## 3. 视觉与审美红线（禁止破坏）

- **默认主题（报刊编辑风）**：暖白纸底 `#FAF8F4`、墨黑主字 `#141413`、暖灰辅助字 `#767168`、克制印泥朱红 `#8C2D19`；A 股涨跌语义保持红涨 `#B83227` / 绿跌 `#1B6B4F`。
- **禁用模板化“AI 味”**：严禁滥用 Emoji、玻璃拟态胶囊、厚重阴影与大圆角卡片堆叠；统一使用 `0px`/`2px` 锐利边角、`2px` 粗墨线页眉与 `1px solid var(--rule)` 细分割线。
- **专业看盘（`ProChartTab`）**：保留默认深色终端 `#141619` + 浅色切换双主题。
- **移动端适配**：所有新布局必须在 `390px` 宽度下保持 **0px 横向溢出**。
- **样式作用域提醒**：`ChartTerminalTab`（大师圆桌）与 `NewsHubTab`（大师文库）都存在 `.master-card`，新增样式注意限定父选择器（如 `.master-grid .master-card`）避免串样式。

## 4. 关键技术避坑清单（修改前必读）

1. **腾讯早期前复权负价**：`web.ifzq.gtimg.cn` 对高分红老白马（如 `600519` 2001 年）返回负的前复权价（如 `-339.715`）。`fetchFullKline` **绝不可用 `close > 0` 过滤**，只校验 `Number.isFinite(close)`，算涨跌幅分母用 `Math.abs(prevClose) > 1e-6`。模拟盘买入时若当前价 `<= 0`，提示用户切不复权/后复权。
2. **EastMoney `datacenter` 与 WAF `Referer` 陷阱**：
   - `RPT_F10_FINANCE_MAINFINADATA` 的 `columns` 只要包含任意一个不存在的列名（例如曾踩坑的 `ZZCZZL`），接口会整包返回 `result: null`。新增列必须先实测！且 `JYXJLYYSR`（收现比）与 `NCO_NETPROFIT`（净现比）原值已是小数比率，**不要再除以 100**。
   - `reportapi.eastmoney.com` 与 `np-anotice-stock.eastmoney.com` 对非东财外站 `Referer` 返回 **`HTTP 567`**（脚本测试不发 `Referer` 会误以为正常，浏览器访问 GitHub Pages 自动带 `Referer` 就全挂！）。所有浏览器 `fetch` 与 JSONP `<script>` 必须设置 **`referrerPolicy: 'no-referrer'`**。
3. **KLineChart v10.1.1 API 差异与回放零未来函数**：
   - 使用 `setDataLoader` + `setSymbol` + `setPeriod`（不是旧版 `applyNewData`）；`tooltip.title` / `tooltip.legend`（不是 `tooltip.text`）。
   - 回放步进用 `DataLoader.subscribeBar` callback 逐根追加避免闪屏与重置缩放；**每步只允许对可见切片 `fullBars.slice(0, replayIdx + 1)` 重算 `computeSmc`**，严禁泄漏未来 K 线或盲测日期（通过 `setFormatter({ formatDate })` 遮罩日期）。
4. **7 天文章全文与内存控制**：
   - 正文全文必须按篇拆分为 `public/data/articles/{id}.json`，首页只读轻量 `news-snapshot.json`，**切勿将全文塞回主快照**。
   - `FULL_ARTICLE_RETENTION_DAYS = 7` 自动清理超期文件；需要永久保留的经典长文统一放 `src/data/mastersLibrary.ts`。
   - 新增或修改 `scripts/update_news.py` 后若需保留已翻译内容，复用翻译缓存；`public/data/articles/` 总大小尽量保持 `< 1.5 MB`。
5. **Windows PowerShell 5.1**：命令中禁止使用 `&&` 或 `||`，统一用 `;` 并检查 `$LASTEXITCODE`。

## 5. 标准验收与发布流程

1. **前端构建**：
   ```powershell
   npm run build   # 等价于 tsc --noEmit && vite build，必须 exit 0
   ```
   确保 `dist/data/articles/*.json` 被 Vite 原样复制。
2. **改了数据抓取脚本时**：
   ```powershell
   python scripts/update_news.py
   ```
   检查 `public/data/articles/*.json` 无空段、无 HTML 残留、英文文章 `paragraphs_zh` 与 `paragraphs` 长度 100% 一致。
3. **改了行情/研报/全历史 K 线时**：用 `esbuild` 打包相关 service 到临时目录（勿留在仓库）实测 `600519` / `600036` / `000002` / `510300` 真实响应。
4. **提交与线上核验**：
   - 仅在本目录 `apps/wealth-compass-public` 执行 `git add`、`git commit`、`git push origin main`。
   - 核对父目录 `git status -s` 严格仅为 `?? apps/`。
   - 等待约 55 秒后检查 `https://wangqiuquan.github.io/wealth-compass-public/` 及新生成的 JS/CSS/JSON 均返回 HTTP `200` 且 `index.html` 引用新哈希。
   - 如遇到线上问题需要快速回退，可直接基于 `v2.0-stable` 标签恢复。

## 6. 专业看盘扩展（2026-12）

- 保持 React + KLineChart v10。调研了 Apache-2.0 的 [官方 Pro](https://github.com/klinecharts/pro)、[SiMahfud](https://github.com/SiMahfud/klinechartpro)、[extension](https://github.com/klinecharts/extension) 和 [v10 文档](https://github.com/klinecharts/KLineChart/tree/main/docs/api)。参考交互和 API，未引入外部 UI 或复制其源码。
- `src/services/proOverlays.ts` 注册多空仓位、区间尺、矩形、文字、箭头和预警。仓位四点依次为入场、目标、止损、右边界。风险试算取账户购买力与最大风险约束中较小值，按 100 股取整，不含费用和滑点。
- `src/components/useDrawings.tsx` 统一处理创建、恢复、选中、样式、锁定、Delete / Backspace、撤销重做、Shift 拖动、预警。旧版 `proDrawings` 仍可读取。预警仅在打开该标的或刷新行情时检查，系统通知按需授权。回放不写入实盘画线。
- `src/components/ProIndicators.tsx` 管理指标芯片与参数，参数和窗格列表分别保存至 `mingjing.pro.indicators.v1`、`mingjing.pro.panes`。ProChartTab 管理原生全屏与视口回退、纯图、坐标、PNG 和 HA。HA 仅转换显示数据，SMC 和模拟成交用原始可见切片，禁止预先计算未来值。
- 专业看盘大屏与交互增强（2026-12）：桌面画布 `>= 70dvh`、手机画布 `>= 64dvh`；手机端折叠次要工具栏与画线栏并默认单副图 `VOL`，副图底部提供 `.pro-sub-strip` 一键替换/关闭/叠加切换；图上文字支持三态切换（展开 `always` / 随光标 `follow_cross` / 收起 `none`，存 `mingjing.pro.legend.v1`，手机默认 `follow_cross`）；模拟回放保留完整交易记录并在 `SMC` 自定义绘制钩子（独立于 SMC 开关）绘制 `B`/`S` 买卖点、动态持仓成本线与浮盈浮亏标签，以及已平仓买卖虚线连线。

## 7. 普通看盘扩展（2026-12）

- `src/services/eastmoney.ts` 的 LiveQuote.book 复用腾讯字段 7 / 8（外盘、内盘）和 9–28（买一至买五、卖一至卖五，单位手）。仅盘口不完整时补查 push2。若备源缺档，保留缺失状态，禁止以 0 填充或混合两组价量算委比。
- `src/services/marketDepth.ts` 复用 no-referrer 请求封装。资金流按日期合并分时累计值与近十日数据，同日不重复计算，开盘前回退最近交易日。原始顺序为主力、小单、中单、大单、超大单。五日和十日合计均要求完整窗口。
- 流通股东取 RPT_F10_EH_FREEHOLDERS。同一报告期按 HOLDER_RANK 排序。户数实测使用 RPT_HOLDERNUM_DET（带 AIL 后缀的表无配置）。主营 RPT_F10_FN_MAINOP 用类型 2 / 3 区分产品和地区。MBI_RATIO 与 GROSS_RPOFIT_RATIO 是小数比例，FREE_HOLDNUM_RATIO 和 HOLDER_NUM_RATIO 已为百分数。简介和概念来自 RPT_F10_ORG_BASICINFO。
- `src/components/MarketDepth.tsx` 按标的独立加载盘口、资金、筹码与主营，ETF 跳过公司模块。`src/components/ChartEvents.tsx` 使用 NOTICE_DATE、EX_DIVIDEND_DATE 在日周月 K 线底部对齐披露和除权事件，随时间轴平移、缩放并合并相邻标记，详情保留实际日期。不要用 REPORT_DATE 替代披露日。
- 资金流请求全部无数据时可用同一标签页内该标的 24 小时以内最后一次成功快照，必须标注缓存时间。不得把缓存当作当前报价计算占比。

## 8. 全网精选与 X 长文（news-v6）

- `scripts/sources.json` 中 `x_handles` 配置跟踪作者，`long_only` 仅收录长文。已核实但可能滚出时间线的文章可列在 `x_article_picks`，附原始状态链接、真实标题、UTC 发布时间、阅读时间和独立中文导读。链接去掉分享参数，以配置中的作者名统一大小写。
- `scripts/update_news.py` 的 `curate_x_posts` 统一处理三种时间线来源，先解析文章再限额。优先读取 `tweet.article.content.blocks`，正文至少 800 字符且至少命中两个财经关键词才自动归为长文。不能用导语、预览或分享链接冒充全文。遇 403、429、验证挑战停止补取，设置 `NEWS_SKIP_FX=1` 可主动跳过。保留 7 天全文规则，超期或仅有人工导读时只提供原文入口。
- `NewsHubTab.tsx` 的综合精选优先中文可读内容，前六条最多穿插两位不同作者的近期 X 长文。X 长文筛选包含导读，按链接 ID 检索，全列表逐页加载。`ManualClipModal.tsx` 的上限改为 60,000 字符，支持从多个链接选择一篇和读取文字块，个人剪藏仍仅保存在本地。图表请对照原站。
- 运行 `python -m pytest tests/test_news.py -q`，覆盖原生文章块、链接去重、旧导语升级、过期清理、验证挑战与导读降级。

## 9. 同花顺扶摇 Financial-API 集成（A1–A4，2026-12）

- **密钥与安全红线**：统一使用环境变量 / Secret 名 `HITHINK_FINANCE_API_KEY`（绝不写入任何仓库文件、配置、日志或前端包）。在 GitHub Repo Settings → Secrets → Actions 与 Cloudflare Worker `mingjing-fuyao-proxy` → Variables & Secrets 各配置一次（建议使用轮换后的新密钥）。
- **A1 客户端与工作流**：
  - `scripts/fuyao_client.py`：`FuyaoClient` 统一封装 `https://fuyao.aicubes.cn`（`X-api-key` 请求头），内置 `0.22s` 节流、`rate_limited` / 5xx 指数退避重试、`daily_limited` 立即熔断（不浪费重试次数），保留 `null` 不转 `0`，报错自动脱敏密钥。单测见 `tests/test_fuyao_client.py`。
  - `.github/workflows/daily-update.yml`：已向 `news`、`ths_pulse`、`etf_profiles` 注入 `HITHINK_FINANCE_API_KEY`，缺失密钥时采集脚本优雅退出 `0` 并保留旧快照。
- **A2 短线情绪脉冲与机构龙虎榜**：
  - `scripts/update_ths_pulse.py` -> `public/data/ths-pulse.json`（涨停统计、连板梯队、跌停池、机构龙虎榜、`all` 回退、同花顺热股、异动原因、深度专题，自动计算 `max_continue_days` 与大白话 `mood_label`/`mood_note`）。
  - `src/components/ThsPulseSection.tsx` 嵌入 `GlobalMarketsTab.tsx`（含 5 格情绪栏、4 个子分页、`看盘`/`专业` 一键跳转），`OverviewTab.tsx` 在温度计下方渲染紧凑 `.overview-ths-strip`。
- **A3 30 只主流 ETF 穿透档案**：
  - `scripts/update_etf_profiles.py` -> `public/data/etf-profiles.json`（30 只主流 ETF 的重仓股与持有人结构；遇到 `daily_limited` 或局部失败时保留其余标的旧档案）。
- **A4 只读 Cloudflare Worker 代理**：
  - 源码 `worker/wrangler.jsonc` + `worker/src/index.ts`，部署名 `mingjing-fuyao-proxy`（`https://mingjing-fuyao-proxy.wangqiuquan.workers.dev`）。
  - 路由：`/health`、`/api/stock-intel?thscode=`、`/api/notice-detail?seq=`、`/api/etf-profile?thscode=`；严格 Origin 白名单（`https://wangqiuquan.github.io` + `localhost`/`127.0.0.1`）、参数正则校验、`caches.default` 边缘缓存（`ctx.waitUntil`）、`daily_limited` 120s 缓存降级。
  - 前端 `src/services/fuyaoProxy.ts` 接入 `ChartTerminalTab.tsx`：ETF 穿透持仓卡片（快照优先，代理回退，点击成分股直达看盘）+ 个股实时 `.ths-anomaly-banner` + `官方公告` 内按需展开同花顺公告摘要与正文。

## 10. 全栈审计与长期稳定性加固（2026-12-26）

- **数据管道与 Worker 安全**：`update_ths_pulse.py` 跨零点/周末按模块保留旧数据并从 `page_boards` 反推连板；`update_etf_profiles.py` 字段级合并、CST+8 报告期、7 天周更省额（`FORCE_ETF_REFRESH=1` 可强制刷新）及 `518880` 商品 ETF 非误降级；两套快照与 Worker 统一输出 `0–100` 百分数（`meta.pct_unit = "pct"`）；`worker/src/index.ts` 对 `/api/*` 强制校验 Origin、规范化缓存键、`AbortSignal.timeout(8000)`、`degraded` 60s 短 TTL；`update_global.py` 解耦 `BTC-USD` 日期回退并继承降级广度/情绪；`update_news.py` 启用 `defusedxml` 与 `RSSHUB_BASE_URL` 多实例回退；`daily-update.yml` 移除冗余扶摇密钥注入并改为暂存+重置重试推送消除 JSON rebase 冲突。
- **大师圆桌、策略与实证**：亏损/负 PB 股不再回填陈旧历史 PE；`profitYi <= 0` 时 `ncoToProfit` 置 `null` 防负负得正；`research.ts` 升级 `RULE = 'evidence-1.2'`（`safety` 子分先截断、`momentum` 无趋势弃权）；非自然年财年港股（如 `09988.HK`）ROE 正确年化；ETF 隔离 A 股温度计并校准 `ETF_INDEX_RULES`；TTM 股息率按去重/完整年度口径并区分未实施预案；`scan.py` 补查 A 股负债率与港股真实行业；`observe.mjs`/`verify.mjs` 将逐日明细与 `settled.json` 归档至 `data/research-archive/`，线上 `public/data/research/` 仅保留精简 `latest.json` 与 `validation.json`（并生成 `same_pool_empirical` 消除前端硬编码）。
- **看盘、专业看盘与前端容错**：全站与 Tab 级包裹 `ErrorBoundary`；7 大非首屏 Tab 改用 `React.lazy()` 代码分割；`.chart-terminal.is-dark` 补齐全部新增区块高对比度暗黑适配并清理 `styles.css` 12 处顶层重复选择器；`useDrawings` 修复 `keydown` 监听依赖/判空/闭包与预警穿越同步；`ProChartTab` 回放默认后复权、逐根更新最大回撤、盲测改写 `#pro/blind` 防穿帮；`smc.ts` OB 防倒挂且采用固定配置周期；`storage.ts` 拆分剪藏/画线独立 Key + LRU 上限与 `QuotaExceededError` 告警；`live.ts`/`eastmoney.ts` 透传 `AbortSignal`、Smartbox 串行队列、周 K 10 年分段；`fuyaoProxy.ts`/`ReaderDrawer.tsx` 瞬时失败不再永久缓存 `null`；`CompaniesTab` 修复亏损公司负利润柱状图。

## 11. 财报深度讲读室、TradingView 式侧边回测与二次复检收口（2026-12-26）

- **第 9 顶栏导航「财报讲读」（`#report` / `#report/:code`）**：
  - `src/services/financialReader.ts`：双轨加载（优先 `./data/financials/{code}.json`，缺失/过期则直连东财 `datacenter` 分行业 F10 完整三表 `RPT_F10_FINANCE_{G|B|I|S}{BALANCE|INCOME|CASHFLOW}` + `RPT_PUBLIC_OP_NEWPREDICT` 业绩预告 + 港股竖表 `RPT_HKF10_FN_*_PC`，严格 `referrerPolicy: 'no-referrer'`、20min TTL LRU）。`LEND_FUND` 计入广义现金；`LTDRR` 保持原值小数比率。
  - `src/services/financialNarrator.ts`：六步老师带读规则引擎（Step 0 行业路由 + `#books` 引用、Step 1 利润表 + Sankey/亏损水平瀑布图、Step 2 资产负债表 + 广义现金 vs 有息负债 + 存贷双高辨伪 + 排雷、Step 3 现金流 8 种肖像 + FCF + 巴菲特所有者盈余 + 分红覆盖、Step 4 五项三表勾稽 + 公式溯源、Step 5 5 年趋势 + 银行/保险/券商专属模板）。
  - `src/components/IncomeSankeySvg.tsx`（零依赖报刊风纯 SVG，亏损/金融股自动降级水平瀑布图）与 `src/components/FinancialReaderRoom.tsx`（懒加载独立讲读室，支持任意 A 股/港股搜索、最新期/5 年年报切换与公式展开）；`ChartTerminalTab` 与 `CompaniesTab` 均提供「财报深度讲读 →」入口。
  - `scripts/update_financials.py`：150 家精选公司增量分片快照更新器（`public/data/financials/index.json` + `{code}.json`），已接入 `.github/workflows/daily-update.yml`。
- **TradingView 式侧边回测面板（`ProChartTab.tsx`）**：上方压缩为 40px 极简 1 行 `.pro-replay-transport` 播放控制条；模拟下单、权益/收益/最大回撤/胜率/持仓均价/浮盈亏、盲测揭晓及交易流水全部迁入右侧栏 `.pro-side-panel` 新增的 `回测演练` tab（`.pro-replay-side`），开启回放自动展开。
- **二次复检收口**：旧研究归档文件（`2026-12/2026-12-23.json`、`state.json`、`settled.json`）已 `git mv` 迁出 `public/` 至 `data/research-archive/`；修复实时 ETF 兜底 `pct_unit` 二次 ×100、`ChartTerminalTab` 完整接入 `validationStats.ts` 与 `calcRSIAligned`、`storage.ts` 主 Key 独立 `try/catch` 保拆分数据、`marketDepth.ts` `fflow` 3 分钟退避、`buildFinancialOneLiner` 减亏措辞、`ThsPulseSection` 中文 `stale_sections`、`ManualClipModal` 中文不双写、`deploy-pages.yml` `git ls-remote` fail-open、以及 `.chart-terminal.is-dark` 残余黑底黑字/白块对比度。
- **同花顺扶摇财报 `-batch` 备源与增量复核（Option A，2026-12-26）**：`scripts/fuyao_client.py` 新增 `income_statements_batch` / `balance_sheets_batch` / `cash_flow_statements_batch`（每批最多 10 只，`period` 限 `annual`/`quarterly`，`limit` 限 `1..20`）；`scripts/update_financials.py` 与 `.github/workflows/daily-update.yml` 接入 `HITHINK_FINANCE_API_KEY`——仅在东财 A 股抓取失败时自动回退扶摇备源（`source: 'fuyao_fallback'`），仅对本轮新更新的 A 股快照执行零浪费增量交叉复核（`crossCheck`: `matched`/`minor_diff`/`mismatch`，非财报期零额外请求；`--no-fuyao-crosscheck` 可关闭）；`financialReader.ts` 保留 `'fuyao_fallback'` 来源标识，`FinancialReaderRoom.tsx` 页眉展示精简复核状态标签。
- **`Market Research Scan` 港股通多源回退、重试与 `observe.mjs` 兜底修复（2026-12-30）**：针对 GitHub Actions 海外机房访问 `www.szse.cn` 触发 TLS `Errno 104` 复位的问题，`scripts/scan.py` 新增 `_get_retry` 指数退避重试与 `fetch_hk_connect_ids` 三级回退（东财 `push2delay`/`push2` `Connection: close` → 深交所 Excel → 仓库持久化缓存 `data/research-archive/hk-connect-ids.json` → `global-snapshot.json` 最小兜底）；`scripts/history.py` 补齐浏览器 `User-Agent` 与请求重试；`scripts/observe.mjs` 修复港股细分行业不足 15 只回退 `'港股通'` 时未建桶导致 `TypeError` 的潜伏缺陷（按 `Set` 去重防止重复计入），单测见 `tests/test_scan.py`。
