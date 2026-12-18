# LinguaDoc · Markdown 文档翻译

基于 **Google 翻译** 与 **必应（Microsoft）翻译** 的 Markdown 文档翻译网站。

- 单文件最多 **100,000 字符**，自动分批、并发翻译，不受网页版翻译单次约 5,000 字符的限制
- **完整保留 Markdown 格式**：标题、列表 / 任务列表、引用、表格、代码块、行内代码、公式、链接、图片、脚注、HTML、YAML Front Matter
- 谷歌 / 必应 **一键切换**，60 种语言，支持自动检测源语言
- 支持 **上传 .md 文件**（点击或拖放）或 **直接粘贴**，译文可编辑、预览、复制、**下载为 .md**
- **HTML 文件翻译**：只把页面中给人看的文字换成目标语言，代码、样式、数据结构及文件其余内容**逐字节不变**（详见下文）
- 纯前端实现，**双击 `index.html` 即可本地使用**；也可零配置部署到 **Cloudflare Pages**（附带可选的中转线路）

---

## 目录结构

```
md-translator/
├── public/                     # 网站根目录（本地打开 / Cloudflare 部署的就是它）
│   ├── index.html              # 英文首页（默认语言，也是页面模板）
│   ├── zh.html                 # 中文首页（由 scripts/build.js 生成，部署后地址为 /zh）
│   ├── sitemap.xml / robots.txt# 由 scripts/build.js 生成
│   ├── og-image.png            # 社交分享图（1200×630）
│   ├── apple-touch-icon.png
│   ├── favicon.svg
│   ├── _headers                # Cloudflare 安全响应头
│   └── assets/
│       ├── css/app.css
│       └── js/
│           ├── i18n.js         # 界面中英文文案、SEO 文案
│           ├── languages.js    # 语言列表与各引擎语言代码映射
│           ├── md-engine.js    # Markdown 结构保持：分段 → 标签化 → 还原
│           ├── html-engine.js  # HTML 文件：识别可翻译文字、保护代码值、按区间回写
│           ├── html-mode.js    # “HTML 文件”模式的界面
│           ├── translator.js   # 引擎适配、分批、并发、重试、线路切换
│           └── app.js          # 界面交互
├── scripts/build.js            # 生成中文页、SEO 标签、结构化数据、sitemap、robots
├── functions/api/[[path]].js   # Cloudflare Pages Functions：可选的翻译中转
├── tests/
│   ├── engine.test.js          # Markdown 引擎单元测试
│   ├── html-engine.test.js     # HTML 引擎单元测试
│   ├── sample.md               # 覆盖各类 Markdown 语法的样例
│   └── file-protocol.html      # file:// 本地模式联网验证页
├── wrangler.toml
└── package.json
```

## 使用方式一：本地直接打开

直接用浏览器（Chrome / Edge / Safari / Firefox）打开 `public/index.html` 即可，无需安装任何依赖、无需启动服务。

> 本地模式下浏览器直接请求翻译接口。若所在网络无法访问谷歌，请切换为「必应翻译」，或使用下文的 Cloudflare 部署（中转线路）。

## 使用方式二：部署到 Cloudflare Pages

**方法 A：控制台上传（最简单）**

0. 先在本机执行 `SITE_URL=https://你的域名 npm run build`，生成带正确域名的页面与 sitemap
1. 登录 Cloudflare 控制台 → *Workers & Pages* → *Create* → *Pages* → *Upload assets*
2. 上传 `public` 文件夹即可得到静态站点（直连线路）

> 控制台直接上传不会包含 `functions/` 中转函数。如需中转线路，请用方法 B 或 C。

**方法 B：Git 集成（推荐）**

1. 将本项目推送到 GitHub / GitLab
2. Cloudflare → *Workers & Pages* → *Create* → *Pages* → *Connect to Git*
3. 构建设置：Framework preset 选 `None`，**Build command 填 `node scripts/build.js`**，**Build output directory 填 `public`**
4. 在 *Settings → Environment variables* 中添加 `SITE_URL`，值为网站正式地址（如 `https://linguadoc.pages.dev` 或你的自定义域名，不带末尾斜杠）
5. 部署完成后，`functions/` 目录会自动生效为 `/api/*` 接口

**方法 C：命令行**

```bash
npx wrangler login
npm run deploy        # 等价于 npx wrangler pages deploy public --project-name linguadoc
```

本地预览（含中转函数）：

```bash
npm run dev           # http://localhost:8788
```

### 网络线路

右上角「设置」中可选择：

| 线路 | 说明 |
|---|---|
| 自动（默认） | 优先浏览器直连；直连失败且检测到中转可用时自动切换 |
| 直连 | 浏览器直接请求 Google / 必应接口（本地打开时唯一可用的方式） |
| Cloudflare 中转 | 经本站 `/api/google`、`/api/microsoft` 转发，适合无法直连谷歌的网络 |

中转函数只允许转发到上述两个固定翻译接口，并限制请求体大小（64 KB），不是通用代理。

## 多语言与 SEO

网站默认英文（`/`），右上角 **EN / 中文** 可切换到中文版（`/zh`）。两个版本都是完整的静态页面，搜索引擎可以分别收录。用户选择过中文后，再次访问英文首页会自动进入中文版（只依据浏览器本地记录，不影响搜索引擎）。

**修改文案后需要重新生成页面**：

```bash
SITE_URL=https://你的域名 npm run build
```

- 英文文字直接写在 `public/index.html` 中；中文写在 `public/assets/js/i18n.js` 的 `page`（按 `data-i18n` 编号）里；脚本中的提示语在 `ui` 里（键为中文、值为英文）
- 标题、描述、关键词等写在 `i18n.js` 的 `seo` 中；`<head>` 里 `seo:start` 与 `seo:end` 之间的内容由脚本生成，请勿手改
- `SITE_URL` 只需设置一次，之后会沿用 `index.html` 中 canonical 的域名；部署到 Cloudflare 时在环境变量中设置即可
- 若某个 `data-i18n` 编号缺少中文，构建会直接报错，避免漏翻

**首页已做的 SEO 优化**：

| 项目 | 内容 |
|---|---|
| 标题与描述 | 英文 “Free Markdown & HTML File Translator Online”，中文 “Markdown 翻译工具 – 免费在线翻译 MD 与 HTML 文件”，长度控制在搜索结果可完整显示的范围内 |
| 关键词布局 | markdown translator、translate markdown file、md file translator、html file translator、README translator 等写入标题、H1、H2、正文与 FAQ |
| 多语言 | `hreflang`（en / zh-CN / x-default）、各自的 canonical、`<html lang>`、`og:locale` |
| 结构化数据 | JSON-LD：`WebSite`、`WebApplication`（免费、功能列表）、`FAQPage`（与页面上的常见问题一致，可获得搜索结果富摘要） |
| 页面内容 | 单一 H1，新增“为什么选择”“使用步骤”“支持的语言”“常见问题”四个板块，语言列表为静态 HTML，便于收录 |
| 社交分享 | Open Graph 与 Twitter Card，分享图 `og-image.png` |
| 抓取 | `sitemap.xml`（含 hreflang）、`robots.txt`（屏蔽 `/api/`） |
| 性能 | 无框架、无外部字体，预连接两个翻译接口 |
| 深链接 | `/#html` 直接打开 HTML 文件翻译模式 |

**上线后建议**：在 [Google Search Console](https://search.google.com/search-console) 添加网站并提交 `https://你的域名/sitemap.xml`；在 README、GitHub、技术社区等处放置链接，外链对排名的帮助远大于页面本身的优化。

## 实现原理

### 翻译接口

| 引擎 | 接口 | 特点 |
|---|---|---|
| Google | `POST https://translate-pa.googleapis.com/v1/translateHtml` | Chrome 网页翻译所用接口；支持批量、HTML 标签对齐、CORS |
| 必应 | `POST https://edge.microsoft.com/translate/translatetext?to=..&from=..` | Edge 网页翻译所用接口；免 token、支持批量、CORS |

> 注：旧的 `edge.microsoft.com/translate/auth` 取 token 方案已于 2026 年 8 月失效（返回 404），本项目使用的是目前仍可用的 `translatetext` 接口。
> 这两个都是浏览器内置翻译功能使用的**非官方公开接口**，无需密钥、免费，但服务商可能随时调整。若需要商用级稳定性，可将 `translator.js` 中的请求替换为官方付费 API（Google Cloud Translation / Azure Translator），其余逻辑无需改动。

### 如何突破字数限制

1. `md-engine.js` 按 Markdown 块结构把文档拆成若干「翻译单元」（段落、标题、列表项、表格单元格……）
2. 超过 2,400 字符的长段落在句末标点处再切分
3. `translator.js` 把单元打包成批次（Google 每批 ≤ 5,000 字符、4 路并发；必应每批 ≤ 9,000 字符、3 路并发），相同内容只翻译一次
4. 失败批次按指数退避自动重试（限流 429 / 5xx / 网络错误），翻译结果在页面内缓存，重试或切换回来时无需重复请求

### 如何保持格式

- **原样保留、不发送翻译**：代码块（围栏 / 缩进）、`$$` 公式块、HTML 注释、`<pre>/<script>/<style>`、链接定义、分隔线、表格分隔行、Front Matter 中除 `title/description/summary` 外的字段
- **结构前缀剥离**：`#`、`>`、`-`/`*`/`+`、`1.`、`- [x]`、表格竖线和缩进先剥离，只翻译后面的文字，译完再拼回
- **行内标记标签化**：
  - 行内代码、URL、图片、HTML 标签、转义符、行内公式 → 原子占位符（不翻译）
  - 加粗、斜体、删除线、链接 → 成对标签（标签内文字参与翻译，语序可随译文调整）
  - Google 使用其原生的 `<a i=N>…</a>` / `<code i=N>` 格式，必应使用无属性的 `<tN>…</tN>` / `<xN/>` 格式（实测这两种写法在各自引擎上的译文质量最好）
- **还原时的容错**：引擎丢失的占位符会补回、多余空格会挪到强调标记外侧、中文标点处自动修正 CommonMark 强调规则、裸链接两侧补空格、残留反引号转义，保证译文能被正确渲染
- **段落内换行**：默认把段落内的软换行合并后翻译（渲染效果与原文完全相同，译文更连贯）；在设置中打开「保留原文换行」可让译文与原文逐行对应。行尾两个空格 / 反斜杠的硬换行始终保留
- 保留原文的换行符风格（LF / CRLF）与 UTF-8 BOM

## HTML 文件翻译

切换到「HTML 文件」，上传 .html 文件后，网站会先分析文件结构，列出可翻译的内容供勾选，然后只替换这些文字所在的位置，生成的文件其余部分与源文件逐字节一致。

**可翻译的内容**

| 类别 | 说明 | 默认 |
|---|---|---|
| 页面文字 | HTML 中直接可见的文字节点、`<title>` | 勾选 |
| 提示与替代文字 | `title`、`alt`、`placeholder`、`aria-label` 属性及 `<meta name="description">` 等 | 勾选 |
| 界面文案 | 脚本中拼接 HTML 的字符串 / 模板字符串里位于标签之间的文字，以及 `textContent = "…"` 之类明显是句子的文案 | 勾选 |
| 数据字段 | 脚本里 JSON / 对象数据的字段值（如 `"meta": "…"`），**按字段名分组逐个勾选** | 句子与段落类字段自动勾选；名称、标签等短文本字段请自行确认；日期、编号、路径等字段默认不选 |

**一定不会改动的内容**：JS 代码本身、对象的键名、CSS、注释、base64 图片与字体、`<code>` `<pre>` `<kbd>`、`translate="no"` / `class="notranslate"` 的元素、URL / 路径 / 选择器 / 颜色 / 数字等非自然语言的值。

**为保证页面逻辑不变，下列文字会自动跳过**（界面中会显示跳过的数量）：

- 被代码当作值使用的字符串：`x === "Published"`、`case "…"`、`obj["…"]`、对象的键、`querySelector("…")` 等函数参数，以及代码中出现的同名字符串（如 `FILTERS = ["All", "Published"]`）
- 被代码搜索的文字：`indexOf("<h2>…</h2>")`、`startsWith("Hidden")`、`.replace("…", …)`
- 被正则匹配的文字：作用于 HTML 的正则（如 `/<h1>Calendar<\/h1>/`）中的所有文字片段，及其他正则中的多词短语

相同的原文总是得到相同的译文，因此数据之间的相等关系（分组、去重、互相引用）在翻译后依然成立。

**转义与编码**：JS 字符串按原引号风格转义；原文用 `\uXXXX` 写的字符串译文同样输出为 ASCII 转义；原文用 `&#39;` 等实体编码的字符，译文中保持同样的写法；模板字符串中的 `${…}` 表达式原样保留。

**实测**（示例文件 `augex-lofi-navigation-p35.html`，9.3 MB）：分析约 1.6 秒；默认勾选约 83 万字符（去重后），必应翻译约 27 秒完成，替换 38,087 处文字。对原文件与译文文件的两个项目（Garnier / Ridgeline）逐页、逐标签页渲染对比，页面结构完全一致、无脚本错误。

**保留原文的词**（品牌、产品、公司名等）：在 HTML 面板「保留原文的词」中添加，或在右上角「设置」里填写（逗号或换行分隔，Markdown 与 HTML 两种模式通用，保存在浏览器中）。上传 HTML 后会自动给出建议（如 Augex、Garnier、Google），点击即可添加。匹配区分大小写、按整词进行，长词优先（“Nutrisse Ultra Color” 先于 “Nutrisse”）。实现上，Google 用 `<code i=N>词</code>` 包裹（引擎不翻译其中文字），必应用无属性占位 `<xN/>`（必应会翻译 `class="notranslate"` 之类的属性名，不可靠），返回后还原为原词。实测示例文件添加 8 个品牌词后，各词在译文中的出现次数与原文完全一致，无音译。

**已知局限**：若页面逻辑依赖“文字里的关键词”决定行为（例如按设计说明里的英文单词选择图标、按聊天输入里的英文关键词选择回复），翻译后这些位置会走默认分支（显示默认图标 / 通用回复），但不会报错。

## 测试

```bash
npm test
```

`tests/html-engine.test.js` 覆盖：恒等回环逐字节一致、页面 / 属性 / 数据 / 模板文字的识别、代码值与搜索文字保护、JS 转义与实体保持。

Markdown 测试覆盖：恒等回环无损（解析 → 还原与原文逐字节一致）、CRLF/BOM、代码不外发、空格/实体处理、占位符丢失兜底、软/硬换行、长段落切分、Front Matter 转义、CJK 强调规则、10 万字符性能（约 10 ms 完成解析与还原）。

本地 `file://` 模式联网验证（需本机安装 Chrome）：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --virtual-time-budget=15000 --dump-dom "file://$PWD/tests/file-protocol.html"
```

## 快捷键

| 操作 | 快捷键 |
|---|---|
| 翻译 | `Ctrl/⌘ + Enter` |
| 互换语言 | `Ctrl/⌘ + Shift + S` |
| 关闭弹层 | `Esc` |

## 隐私

网站本身不收集、不存储任何文本。原文仅从你的浏览器发送至所选翻译服务（或经你自己部署的 Cloudflare 中转函数转发）。偏好设置（引擎、语言、线路）保存在浏览器 `localStorage` 中。
