/*!
 * i18n.js — 界面语言（默认英文，另有中文版 zh.html）
 *
 * 页面语言由 <html lang> 决定：index.html 为英文，zh.html 为中文（由 scripts/build.js 根据本文件生成）。
 *   I18N.page  静态页面文字的中文（键 = data-i18n / data-i18n-attr 中的 id；英文原文写在 index.html 里）
 *   I18N.seo   各语言的标题、描述、关键词等（scripts/build.js 写入 <head>）
 *   I18N.ui    脚本中动态文字：键为中文原文，值为英文
 *   I18N.t(中文原文, {变量})  按当前语言返回文字，{name} 形式的变量会被替换
 */
(function (root) {
  'use strict';

  var page = {
    'brand.sub': 'Markdown 与 HTML 文档翻译',
    'nav.lang': '语言',
    'route.pill': '当前网络线路',
    'settings': '设置',
    'set.route': '网络线路',
    'set.auto': '自动',
    'set.auto.d': '优先直连，失败时自动切换到 Cloudflare 中转',
    'set.direct': '直连',
    'set.direct.d': '浏览器直接请求翻译服务（本地打开时使用）',
    'set.proxy': 'Cloudflare 中转',
    'set.proxy.d': '检测中…',
    'set.instant': '即时翻译',
    'set.instant.d': '输入停顿后自动翻译（5,000 字符以内）',
    'set.breaks': '保留原文换行',
    'set.breaks.d': '段落内的折行与原文逐行对应；关闭时合并后翻译，语义更连贯（渲染效果相同）',
    'set.terms': '保留原文的词',
    'set.terms.ph': '品牌、产品名等，用逗号或换行分隔，如：Augex, Garnier',
    'set.terms.d': 'Markdown 与 HTML 两种模式通用 · 区分大小写 · 按整词匹配',
    'hero.h1': 'Markdown 与 HTML 文件翻译',
    'hero.md': '借助谷歌翻译或必应翻译，一次翻译最多 <b>100,000</b> 字符的 Markdown 文档，标题、列表、表格、代码块与链接格式原样保留。',
    'mode.label': '文档类型',
    'mode.md': 'Markdown / 文本',
    'mode.html': 'HTML 文件',
    'engine.label': '翻译引擎',
    'engine.google': 'Google 翻译',
    'engine.bing': '必应翻译',
    'translator': '翻译器',
    'lang.from': '选择源语言',
    'lang.to': '选择目标语言',
    'lang.swap': '互换语言',
    'lang.swap.t': '互换语言（Ctrl/⌘ + Shift + S）',
    'md.ph': '输入或粘贴 Markdown 文本…',
    'md.src': '原文',
    'md.drop': '将 <b>.md</b> 文件拖放到此处，或',
    'md.pick': '选择文件上传',
    'md.drop.d': '支持 .md / .markdown / .txt · 单文件最多 100,000 字符',
    'md.release': '释放鼠标以导入文件',
    'md.upload': '上传文档',
    'md.upload.t': '上传 Markdown 文件',
    'md.clear': '清空原文',
    'file.remove': '移除文件',
    'btn.translate': '翻译',
    'btn.cancel': '取消',
    'btn.retry': '重试',
    'out.view': '译文视图',
    'out.preview': '预览',
    'out.preview.t': '译文预览',
    'out.ph': '译文',
    'out.copy': '复制',
    'out.copy.t': '复制译文',
    'out.dl.md': '下载 .md',
    'out.dl.md.t': '下载译文 Markdown 文件',
    'st.ready': '就绪',
    'hp.drop': '将 <b>.html</b> 文件拖放到此处，或',
    'hp.drop.d': '只替换页面中给人看的文字；代码、样式、数据结构与文件其余内容逐字节保持不变',
    'hp.p1': '页面文字、title / alt / placeholder 等属性',
    'hp.p2': '脚本中拼接 HTML 的界面文案',
    'hp.p3': '脚本数据里的文字字段（如 meta、title、description），可逐个勾选',
    'hp.p4': '被代码比较、查找、正则匹配引用的文字自动跳过，保证页面逻辑不变',
    'hp.analyzing': '正在分析文件结构…',
    'hp.what': '翻译内容',
    'hp.what.d': '勾选需要翻译的内容，数字为去重后的字符数',
    'hp.terms.d': '品牌、产品、公司名等保持原样不翻译',
    'hp.terms.ph': '输入词语后按回车添加',
    'hp.release': '释放鼠标以导入 HTML 文件',
    'hp.upload': '上传 HTML',
    'hp.upload.t': '上传 HTML 文件',
    'hp.compare': '原文 / 译文对照',
    'hp.empty': '翻译完成后，可在此核对原文与译文，<br />并下载与源文件结构完全一致的 HTML 文件',
    'hp.retry': '继续翻译剩余部分',
    'hp.preview.t': '在新标签页中打开译文页面',
    'hp.dl': '下载 .html',
    'hp.dl.t': '下载译文 HTML 文件',
    'why.h': '为什么用 LinguaDoc 翻译文档',
    'f1.h': '格式完整保留',
    'f1.p': '标题、列表、引用、表格、代码块、公式、链接与图片保持原样，只翻译正文文字。',
    'f2.h': '突破 5,000 字符限制',
    'f2.p': '长文档按段落智能分批、并发翻译，单个 Markdown 文件最高 10 万字符，失败批次自动重试。',
    'f3.h': '谷歌与必应双引擎 · 60 多种语言',
    'f3.p': '谷歌翻译与必应翻译一键切换，支持自动检测源语言。',
    'f4.h': '隐私优先',
    'f4.p': '文件只在浏览器中处理，仅发送给你选择的翻译服务，不会上传或保存在我们的服务器上。',
    'how.h': '如何翻译 Markdown 或 HTML 文件',
    'how.1.h': '上传或粘贴',
    'how.1.p': '把 .md、.txt 或 .html 文件拖到页面上，或直接粘贴 Markdown 文本。README、技术文档、博客文章与静态网页都适用。',
    'how.2.h': '选择语言与翻译引擎',
    'how.2.p': '选择源语言（或自动检测）、目标语言，以及谷歌翻译或必应翻译。可添加需要保留原文的品牌名。',
    'how.3.h': '翻译并下载',
    'how.3.p': '对照检查译文后，下载翻译好的 .md 或 .html 文件，结构与源文件一致，可直接发布。',
    'langs.h': '将 Markdown 与 HTML 翻译成 60 多种语言',
    'langs.p': '在中文、英语、日语、韩语、西班牙语、法语、德语等多种语言之间翻译 README、文档与网页。',
    'faq.h': '常见问题',
    'faq.1.q': 'LinguaDoc 是免费的吗？',
    'faq.1.a': '是的，LinguaDoc 免费使用，无需注册。它使用与谷歌翻译、微软必应翻译网页相同的公开翻译服务。',
    'faq.2.q': '单个文件最多能翻译多少内容？',
    'faq.2.a': 'Markdown 与文本文件最多 100,000 字符，远超谷歌、必应翻译网页约 5,000 字符的单次限制；HTML 文件最大 60 MB。长内容会自动分批翻译。',
    'faq.3.q': '翻译会破坏 Markdown 格式吗？',
    'faq.3.a': '不会。标题、列表、任务列表、表格、代码块、行内代码、链接、图片、脚注、HTML 与 YAML Front Matter 都会保留，只有给人看的文字会被发送翻译。',
    'faq.4.q': '翻译 HTML 文件时如何保证页面正常运行？',
    'faq.4.a': '只替换给人看的文字。脚本、样式、属性、数据键名与内嵌图片都不会改动，被页面代码比较、查找或正则匹配的文字也会自动跳过。',
    'faq.5.q': '能让品牌名、产品名保持原文吗？',
    'faq.5.a': '可以。把它们加入“保留原文的词”列表即可。翻译 HTML 文件时，LinguaDoc 还会在分析后自动建议可能的品牌名。',
    'faq.6.q': '应该选谷歌翻译还是必应翻译？',
    'faq.6.a': '两者都免费，可随时切换。必应通常更快；保护品牌名时谷歌的译文更自然。如果所在网络无法访问其中一个，请使用另一个。',
    'faq.7.q': '我的文档会被上传或保存吗？',
    'faq.7.a': '不会。文件在浏览器中读取，文字只发送给你选择的翻译服务，LinguaDoc 不保留任何副本。',
    'foot.note': '翻译服务由 Google Translate 与 Microsoft Translator 提供，译文仅供参考。',
    'foot.keys': '快捷键：',
    'foot.keys2': '翻译'
  };

  var seo = {
    en: {
      locale: 'en_US',
      title: 'Free Markdown & HTML File Translator Online | LinguaDoc',
      description: 'Translate Markdown (.md) and HTML files free with Google Translate or Bing. Up to 100,000 characters, code and formatting kept, 60+ languages.',
      keywords: 'markdown translator, translate markdown file, md file translator, markdown translation online, html file translator, translate html file, README translator, document translator, google translate markdown, bing translator',
      ogTitle: 'LinguaDoc – Free Markdown & HTML File Translator',
      ogDescription: 'Translate .md and .html files up to 100,000 characters with Google Translate or Bing. Formatting and code stay intact.',
      appName: 'LinguaDoc Markdown & HTML Translator',
      features: ['Translate Markdown files up to 100,000 characters', 'Translate HTML files without breaking code', 'Google Translate and Bing Translator engines', '60+ languages with auto-detection', 'Keep brand names untranslated', 'Download translated .md and .html files']
    },
    zh: {
      locale: 'zh_CN',
      title: 'Markdown 翻译工具 – 免费在线翻译 MD 与 HTML 文件 | LinguaDoc',
      description: '免费在线 Markdown / HTML 文件翻译工具，基于谷歌翻译与必应翻译，单文件最多 10 万字符，完整保留代码与格式，支持 60 多种语言，一键下载 .md / .html 译文。',
      keywords: 'Markdown 翻译, md 文件翻译, Markdown 在线翻译, HTML 文件翻译, 网页文件翻译, 文档翻译, README 翻译, 谷歌翻译 文档, 必应翻译, 免费文档翻译',
      ogTitle: 'LinguaDoc – 免费 Markdown 与 HTML 文件翻译',
      ogDescription: '借助谷歌翻译或必应翻译，翻译最多 10 万字符的 .md 与 .html 文件，格式与代码完整保留。',
      appName: 'LinguaDoc Markdown 与 HTML 翻译',
      features: ['单个 Markdown 文件最多翻译 10 万字符', '翻译 HTML 文件且不破坏代码', '谷歌翻译与必应翻译双引擎', '60 多种语言，自动检测源语言', '品牌名可保留原文', '下载翻译后的 .md 与 .html 文件']
    }
  };

  var ui = {
    // app.js
    '{engine}不支持{lang}，已切换为{fallback}': '{engine} doesn’t support {lang}; switched to {fallback}',
    '检测语言': 'Detect language',
    '搜索源语言（中文 / English / 代码）': 'Search source language (name or code)',
    '搜索目标语言（中文 / English / 代码）': 'Search target language (name or code)',
    '没有找到匹配的语言': 'No matching language',
    '不支持': 'Not supported',
    '就绪': 'Ready',
    '粘贴后将超过 100,000 字符上限，请分多次翻译': 'This paste would exceed the 100,000-character limit; please translate it in parts',
    '仅支持 .md / .markdown / .txt 文本文件': 'Only .md / .markdown / .txt text files are supported',
    '文件过大（超过 {size}）': 'File too large (over {size})',
    '文件共 {n} 字符，超过 100,000 字符上限': 'The file has {n} characters, over the 100,000-character limit',
    '已导入 {name}，点击「翻译」开始': 'Imported {name}. Click “Translate” to start',
    '已导入 {name}（{n} 字符）': 'Imported {name} ({n} characters)',
    '读取文件失败': 'Could not read the file',
    '译文已复制到剪贴板': 'Translation copied to the clipboard',
    '复制失败，请手动复制': 'Copy failed; please copy it manually',
    '已下载 {name}': 'Downloaded {name}',
    '译文预览': 'Translation preview',
    '预览组件加载失败（需要联网加载 marked.js），请切换回 Markdown 视图查看。': 'The preview could not load (marked.js needs an internet connection). Switch back to the Markdown view.',
    '翻译中': 'Translating',
    '翻译': 'Translate',
    '请先输入或上传需要翻译的内容': 'Type, paste or upload something to translate first',
    '内容超过 100,000 字符上限': 'The content exceeds the 100,000-character limit',
    '没有需要翻译的文字（代码 / 链接等已原样保留）': 'Nothing to translate (code, links and so on are kept as they are)',
    '正在准备…': 'Preparing…',
    '直连失败，已自动切换到 Cloudflare 中转线路': 'Direct access failed; switched to the Cloudflare relay',
    '正在翻译 {pct}%': 'Translating {pct}%',
    '第 {a} / {b} 批': 'batch {a} of {b}',
    '翻译完成 · 用时 {s} 秒': 'Done in {s} s',
    '自动检测': 'Auto-detected',
    '{n} 字符': '{n} characters',
    '已取消': 'Cancelled',
    '翻译失败': 'Translation failed',
    '。': '. ',
    '：': ': ',
    '若您所在网络无法访问谷歌，请切换到「必应翻译」或部署到 Cloudflare 使用中转线路': 'If Google is blocked on your network, switch to Bing Translator or use the Cloudflare relay',
    'Cloudflare 中转': 'Cloudflare relay',
    '直连': 'Direct',
    '自动': 'Auto',
    '经由本站 Cloudflare Functions 转发，适合无法直连谷歌的网络': 'Forwarded through this site’s Cloudflare Functions; useful where Google is blocked',
    '当前不可用（仅部署到 Cloudflare Pages 后可用）': 'Unavailable (only when deployed on Cloudflare Pages)',
    '上传 HTML 文件，只把页面里<b>给人看的文字</b>换成目标语言，代码、样式与数据结构逐字节保持不变。': 'Upload an HTML file and only the <b>text people read</b> is translated. Code, styles and data structures stay byte-for-byte the same.',
    // translator.js
    'Google 翻译': 'Google Translate',
    '必应翻译': 'Bing Translator',
    'Google 返回了无法解析的结果': 'Google returned an unreadable response',
    '必应返回了无法解析的结果': 'Bing returned an unreadable response',
    '请求过于频繁，已被翻译服务限流': 'Too many requests; the translation service is rate-limiting',
    '翻译服务拒绝了请求（可能是语言不受支持或内容过大）': 'The translation service rejected the request (unsupported language or content too large)',
    '翻译服务返回错误 {code}': 'Translation service error {code}',
    '请求超时': 'Request timed out',
    '无法连接翻译服务（网络错误或被拦截）': 'Can’t reach the translation service (network error or blocked)',
    '当前引擎不支持该目标语言': 'This engine doesn’t support the target language',
    '当前引擎不支持该源语言': 'This engine doesn’t support the source language',
    // html-mode.js
    '页面文字': 'Page text',
    'HTML 中直接可见的文字节点与 <title>': 'Visible text in the HTML and the <title>',
    '提示与替代文字': 'Tooltips & alt text',
    'title、alt、placeholder、aria-label、meta 描述等属性': 'title, alt, placeholder, aria-label and meta description attributes',
    '界面文案': 'Interface text',
    '脚本中拼接 HTML 的标签文字、按钮与提示语句': 'Labels, buttons and messages in HTML built by scripts',
    '请选择 .html / .htm 文件': 'Please choose an .html / .htm file',
    '已分析 {name}（{s} 秒），请确认翻译内容后开始翻译': 'Analyzed {name} in {s} s. Review what to translate, then start',
    '无法解析该文件：{msg}': 'Could not parse the file: {msg}',
    '未发现': 'None found',
    '{n} 处': '{n} items',
    '数据字段': 'Data fields',
    '脚本中 JSON / 对象数据里的文字': 'Text inside JSON / object data in scripts',
    '推荐': 'Recommended',
    '全选': 'All',
    '清空': 'None',
    '句子与段落（推荐）': 'Sentences and paragraphs (recommended)',
    '名称、标签等短文本（请确认）': 'Short text such as names and labels (please check)',
    '其他 {n} 个字段（多为日期、编号、代码值，一般无需翻译）': '{n} other fields (mostly dates, IDs and code values; usually left as is)',
    '已自动跳过 <b>{n}</b> 处被代码引用的文字（用于比较、查找或正则匹配），翻译后页面逻辑保持不变。': 'Skipped <b>{n}</b> pieces of text that the code compares, searches or matches with a regex, so the page logic stays the same.',
    '未发现被代码引用的文字。': 'No text is referenced by the code.',
    ' 代码、样式、图片数据、注释及文件中其余内容均不做任何修改。': ' Code, styles, image data, comments and everything else in the file are left untouched.',
    '已选 {n} 字符（去重后）': '{n} unique characters selected',
    '，待翻译 {n} 字符，预计约 {t}': '; {n} still to translate, about {t}',
    '{n} 秒': '{n} s',
    '{n} 分钟': '{n} min',
    '继续翻译': 'Continue',
    '请先上传 HTML 文件': 'Upload an HTML file first',
    '请至少勾选一类翻译内容': 'Select at least one kind of content to translate',
    '所选内容均已翻译': 'Everything selected is already translated',
    '正在翻译…': 'Translating…',
    '{a} / {b} 字符': '{a} / {b} characters',
    '已取消，已完成的部分会保留': 'Cancelled; finished parts are kept',
    '若无法访问谷歌，请切换到「必应翻译」或使用 Cloudflare 中转线路': 'If Google is blocked, switch to Bing Translator or use the Cloudflare relay',
    '部分内容未完成翻译': 'Some content was not translated',
    '已替换 {n} 处文字 · {size}': '{n} texts replaced · {size}',
    '页面': 'Page',
    '属性': 'Attr',
    '界面': 'UI',
    '仅显示前 {a} 条，共 {b} 条不重复的文字': 'Showing the first {a} of {b} unique texts',
    '浏览器拦截了新窗口，请允许弹出窗口后重试': 'The browser blocked the new window; allow pop-ups and try again',
    '引擎、语言或保留词已变更，点击「翻译」按新设置重新翻译': 'Engine, languages or kept words changed. Click “Translate” to redo it with the new settings',
    '移除': 'Remove',
    '建议：': 'Suggestions:',
    '在可翻译文字中出现 {n} 次': 'Appears {n} times in the translatable text',
    '全部添加': 'Add all'
  };

  var docLang = root.document && root.document.documentElement ? root.document.documentElement.lang || 'en' : 'en';
  var lang = /^zh/i.test(docLang) ? 'zh' : 'en';

  function fill(s, vars) {
    if (!vars) return s;
    return s.replace(/\{(\w+)\}/g, function (m, k) { return vars[k] !== undefined ? vars[k] : m; });
  }
  function t(zh, vars) {
    var s = lang === 'zh' ? zh : (Object.prototype.hasOwnProperty.call(ui, zh) ? ui[zh] : zh);
    return fill(s, vars);
  }

  var api = { lang: lang, page: page, seo: seo, ui: ui, t: t, fill: fill };

  /* ---------- 浏览器：语言切换链接与偏好 ---------- */
  if (root.document && root.location) {
    var PREF = 'linguadoc:lang';
    // 线上（Cloudflare Pages）使用无 .html 的地址；本地文件与本地调试服务器保留 .html
    var http = /^https?:$/.test(root.location.protocol) && !/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)$/.test(root.location.hostname);
    var ZH_URL = http ? 'zh' : 'zh.html', EN_URL = http ? './' : 'index.html';
    var pref = null;
    try { pref = root.localStorage.getItem(PREF); } catch (e) { /* ignore */ }
    // 用户曾主动选择中文：再次访问英文首页时自动进入中文版（搜索引擎不受影响）
    if (lang === 'en' && pref === 'zh' && /^https?:$/.test(root.location.protocol)) {
      root.location.replace(ZH_URL + root.location.search + root.location.hash);
    }
    root.document.addEventListener('DOMContentLoaded', function () {
      var links = root.document.querySelectorAll('[data-lang-link]');
      for (var i = 0; i < links.length; i++) {
        (function (a) {
          // 部署后使用无 .html 的规范地址：/ 与 /zh
          a.setAttribute('href', a.getAttribute('data-lang-link') === 'zh' ? ZH_URL : EN_URL);
          a.addEventListener('click', function () {
            try { root.localStorage.setItem(PREF, a.getAttribute('data-lang-link')); } catch (e) { /* ignore */ }
            a.href += root.location.hash;
          });
        })(links[i]);
      }
      var home = root.document.querySelector('[data-home]');
      if (home) home.setAttribute('href', lang === 'zh' ? ZH_URL : EN_URL);
    });
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.I18N = api;
})(typeof self !== 'undefined' ? self : this);
