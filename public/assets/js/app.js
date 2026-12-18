/*!
 * app.js — 界面交互
 */
(function () {
  'use strict';

  var MAX_CHARS = 100000;
  var INSTANT_LIMIT = 5000;
  var STORE_KEY = 'linguadoc:v1';
  var L = window.Languages, E = window.MdEngine, T = window.Translator;
  var _ = window.I18N.t;

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    src: $('srcText'), dst: $('dstText'), preview: $('preview'),
    srcPane: $('srcPane'), srcHint: $('srcHint'),
    fromTabs: $('fromTabs'), toTabs: $('toTabs'), langPanel: $('langPanel'), langGrid: $('langGrid'), langSearch: $('langSearch'),
    swap: $('swapBtn'), translate: $('translateBtn'), counter: $('counter'),
    upload: $('uploadBtn'), hintUpload: $('hintUpload'), fileInput: $('fileInput'), fileChip: $('fileChip'), fileName: $('fileName'), fileClear: $('fileClear'), clear: $('clearBtn'),
    progress: $('progress'), bar: $('progressBar'), status: $('status'), statusText: $('statusText'), cancel: $('cancelBtn'), retry: $('retryBtn'),
    copy: $('copyBtn'), download: $('downloadBtn'), dstMeta: $('dstMeta'),
    engineSwitch: $('engineSwitch'), settingsBtn: $('settingsBtn'), settingsPop: $('settingsPop'),
    routePill: $('routePill'), routeLabel: $('routeLabel'), proxyOption: $('proxyOption'), proxyHint: $('proxyHint'), instant: $('instantToggle'), keepBreaks: $('keepBreaksToggle'),
    toasts: $('toasts')
  };

  /* ---------------- 状态 ---------------- */
  var state = {
    engine: 'google',
    from: 'auto',
    to: 'zh-CN',
    recentFrom: ['en', 'zh-CN'],
    recentTo: ['zh-CN', 'en', 'ja'],
    route: 'auto',
    instant: true,
    keepBreaks: false,
    mode: 'md',
    keepTerms: [],
    view: 'source',
    fileName: '',
    detected: null,
    job: null,
    lastJobKey: ''
  };

  try {
    var saved = JSON.parse(localStorage.getItem(STORE_KEY) || '{}');
    ['engine', 'from', 'to', 'recentFrom', 'recentTo', 'route', 'instant', 'keepBreaks', 'mode', 'keepTerms'].forEach(function (k) {
      if (saved[k] !== undefined) state[k] = saved[k];
    });
  } catch (e) { /* ignore */ }
  if (!T.ENGINES[state.engine]) state.engine = 'google';
  if (!L.find(state.from)) state.from = 'auto';
  if (!L.find(state.to) || state.to === 'auto') state.to = 'zh-CN';

  function persist() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({
        engine: state.engine, from: state.from, to: state.to, recentFrom: state.recentFrom,
        recentTo: state.recentTo, route: state.route, instant: state.instant, keepBreaks: state.keepBreaks, mode: state.mode, keepTerms: state.keepTerms
      }));
    } catch (e) { /* ignore */ }
  }

  /* ---------------- 工具 ---------------- */
  function fmt(n) { return n.toLocaleString('en-US'); }
  function langName(code) { var l = L.find(code); return l ? l.name : code; }
  function icon(name) { return '<svg class="ic"><use href="#i-' + name + '" /></svg>'; }

  function toast(msg, type) {
    var t = document.createElement('div');
    t.className = 'toast ' + (type || '');
    t.innerHTML = icon(type === 'err' ? 'alert' : 'check') + '<span></span>';
    t.querySelector('span').textContent = msg;
    el.toasts.appendChild(t);
    setTimeout(function () { t.classList.add('out'); setTimeout(function () { t.remove(); }, 300); }, type === 'err' ? 4200 : 2400);
  }

  function setStatus(text, kind, html) {
    el.status.className = 'foot-left status ' + (kind || '');
    if (html) el.statusText.innerHTML = html; else el.statusText.textContent = text;
  }

  /* ---------------- 引擎切换 ---------------- */
  function renderEngine() {
    var btns = el.engineSwitch.querySelectorAll('button');
    var glider = el.engineSwitch.querySelector('.engine-glider');
    btns.forEach(function (b) {
      var on = b.dataset.engine === state.engine;
      b.setAttribute('aria-selected', on ? 'true' : 'false');
      if (on) {
        glider.style.width = b.offsetWidth + 'px';
        glider.style.transform = 'translateX(' + (b.offsetLeft - 4) + 'px)';
      }
    });
  }
  el.engineSwitch.addEventListener('click', function (e) {
    var b = e.target.closest('button[data-engine]');
    if (!b || b.dataset.engine === state.engine) return;
    state.engine = b.dataset.engine;
    ['from', 'to'].forEach(function (side) {
      if (!L.supports(state[side], state.engine)) {
        var fallback = side === 'from' ? 'auto' : 'en';
        toast(_('{engine}不支持{lang}，已切换为{fallback}', { engine: T.ENGINES[state.engine].name, lang: langName(state[side]), fallback: langName(fallback) }), 'err');
        state[side] = fallback;
      }
    });
    persist(); renderEngine(); renderLangTabs(); renderPanel();
    maybeRetranslate();
  });
  window.addEventListener('resize', renderEngine);

  /* ---------------- 语言选择 ---------------- */
  function pushRecent(side, code) {
    if (code === 'auto') return;
    var key = side === 'from' ? 'recentFrom' : 'recentTo';
    var list = state[key].filter(function (c) { return c !== code; });
    list.unshift(code);
    state[key] = list.slice(0, side === 'from' ? 2 : 3);
  }

  function tabsFor(side) {
    var cur = state[side];
    var list = side === 'from' ? ['auto'].concat(state.recentFrom) : state.recentTo.slice();
    if (list.indexOf(cur) < 0) {
      if (side === 'from') list.splice(1, 0, cur); else list.unshift(cur);
    }
    var max = side === 'from' ? 3 : 3;
    return list.filter(function (c, i, a) { return a.indexOf(c) === i && L.find(c); }).slice(0, max);
  }

  function renderLangTabs() {
    ['from', 'to'].forEach(function (side) {
      var wrap = side === 'from' ? el.fromTabs : el.toTabs;
      wrap.innerHTML = '';
      wrap.setAttribute('role', 'tablist');
      tabsFor(side).forEach(function (code) {
        var b = document.createElement('button');
        b.className = 'lang-tab';
        b.dataset.code = code;
        b.setAttribute('role', 'tab');
        b.setAttribute('aria-selected', state[side] === code ? 'true' : 'false');
        b.textContent = code === 'auto' ? _('检测语言') : langName(code);
        if (code === 'auto' && state.detected && state.from === 'auto') {
          var s = document.createElement('span');
          s.className = 'detected';
          s.textContent = '· ' + langName(state.detected);
          b.appendChild(s);
        }
        if (!L.supports(code, state.engine)) b.disabled = true;
        b.addEventListener('click', function () { chooseLang(side, code); });
        wrap.appendChild(b);
      });
    });
    el.swap.disabled = state.from === 'auto' && !state.detected;
  }

  function chooseLang(side, code) {
    var other = side === 'from' ? 'to' : 'from';
    if (code === state[other]) {
      // 与另一侧相同：直接互换
      swapLangs();
      closePanel();
      return;
    }
    if (state[side] === code) { closePanel(); return; }
    state[side] = code;
    if (side === 'from' && code !== 'auto') state.detected = null;
    pushRecent(side, code);
    persist(); renderLangTabs(); closePanel();
    maybeRetranslate();
  }

  var panelSide = null, kbIndex = -1;
  function openPanel(side) {
    panelSide = side;
    el.langPanel.hidden = false;
    document.querySelectorAll('.lang-more').forEach(function (b) { b.setAttribute('aria-expanded', b.dataset.side === side ? 'true' : 'false'); });
    el.langSearch.value = '';
    el.langSearch.placeholder = side === 'from' ? _('搜索源语言（中文 / English / 代码）') : _('搜索目标语言（中文 / English / 代码）');
    renderPanel();
    setTimeout(function () { el.langSearch.focus(); }, 30);
  }
  function closePanel() {
    panelSide = null;
    el.langPanel.hidden = true;
    document.querySelectorAll('.lang-more').forEach(function (b) { b.setAttribute('aria-expanded', 'false'); });
  }
  function renderPanel() {
    if (!panelSide) return;
    var q = el.langSearch.value.trim().toLowerCase();
    var list = (panelSide === 'from' ? [L.AUTO] : []).concat(L.list);
    var items = list.filter(function (l) {
      return !q || l.name.toLowerCase().indexOf(q) >= 0 || l.en.toLowerCase().indexOf(q) >= 0 || (l.zh || '').indexOf(q) >= 0 || l.code.toLowerCase().indexOf(q) === 0;
    });
    el.langGrid.innerHTML = '';
    if (!items.length) { el.langGrid.innerHTML = '<div class="lang-empty">' + _('没有找到匹配的语言') + '</div>'; return; }
    kbIndex = q ? 0 : -1;
    items.forEach(function (l, i) {
      var b = document.createElement('button');
      b.className = 'lang-opt' + (i === kbIndex ? ' kb' : '');
      b.setAttribute('role', 'option');
      b.dataset.code = l.code;
      b.setAttribute('aria-selected', state[panelSide] === l.code ? 'true' : 'false');
      var supported = L.supports(l.code, state.engine);
      b.disabled = !supported;
      b.innerHTML = icon('check') + '<span></span>' + (supported ? '' : '<small>' + _('不支持') + '</small>');
      b.querySelector('span').textContent = l.name;
      b.title = l.en;
      b.addEventListener('click', function () { chooseLang(panelSide, l.code); });
      el.langGrid.appendChild(b);
    });
  }
  document.querySelectorAll('.lang-more').forEach(function (b) {
    b.addEventListener('click', function (e) {
      e.stopPropagation();
      if (panelSide === b.dataset.side) closePanel(); else openPanel(b.dataset.side);
    });
  });
  el.langSearch.addEventListener('input', renderPanel);
  el.langSearch.addEventListener('keydown', function (e) {
    var opts = [].slice.call(el.langGrid.querySelectorAll('.lang-opt:not(:disabled)'));
    if (e.key === 'Escape') { closePanel(); return; }
    if (!opts.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      kbIndex = (kbIndex + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length;
      opts.forEach(function (o, i) { o.classList.toggle('kb', i === kbIndex); });
      opts[kbIndex].scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter') {
      e.preventDefault();
      (opts[Math.max(0, kbIndex)] || opts[0]).click();
    }
  });
  document.addEventListener('click', function (e) {
    if (panelSide && !el.langPanel.contains(e.target)) closePanel();
    if (!el.settingsPop.hidden && !el.settingsPop.contains(e.target) && e.target !== el.settingsBtn && !el.settingsBtn.contains(e.target)) toggleSettings(false);
  });

  function swapLangs() {
    var from = state.from === 'auto' ? state.detected : state.from;
    if (!from) return;
    var oldTo = state.to;
    state.to = from; state.from = oldTo; state.detected = null;
    pushRecent('from', state.from); pushRecent('to', state.to);
    var out = el.dst.value;
    if (state.mode === 'html') { persist(); renderLangTabs(); return; }
    if (out.trim()) {
      el.src.value = out;
      setOutput('');
      onSourceChanged(true);
    }
    persist(); renderLangTabs();
    if (el.src.value.trim()) translate();
  }
  el.swap.addEventListener('click', swapLangs);

  /* ---------------- 原文输入 ---------------- */
  var instantTimer = null;
  function onSourceChanged(fromUser) {
    var n = el.src.value.length;
    el.counter.innerHTML = '<b>' + fmt(n) + '</b> / ' + fmt(MAX_CHARS);
    el.counter.classList.toggle('over', n > MAX_CHARS);
    el.translate.disabled = n === 0 || n > MAX_CHARS;
    el.srcHint.classList.toggle('hide', n > 0);
    el.src.classList.toggle('has-text', n > 0);
    el.clear.hidden = n === 0;
    if (!fromUser) return;
    clearTimeout(instantTimer);
    if (state.instant && n > 0 && n <= INSTANT_LIMIT) {
      instantTimer = setTimeout(function () { translate({ auto: true }); }, 900);
    }
    if (n === 0) { cancelJob(); setOutput(''); setStatus(_('就绪')); state.detected = null; renderLangTabs(); }
  }
  el.src.addEventListener('input', function () { onSourceChanged(true); });
  el.src.addEventListener('paste', function (e) {
    var t = (e.clipboardData || window.clipboardData).getData('text');
    if (t && el.src.value.length - (el.src.selectionEnd - el.src.selectionStart) + t.length > MAX_CHARS) {
      toast(_('粘贴后将超过 100,000 字符上限，请分多次翻译'), 'err');
    }
  });

  function setFile(name) {
    state.fileName = name || '';
    el.fileChip.hidden = !name;
    el.fileName.textContent = name || '';
    el.fileName.title = name || '';
  }

  function loadFile(file) {
    if (!file) return;
    if (!/\.(md|markdown|mdown|mkd|mdx|txt)$/i.test(file.name) && !/^text\//.test(file.type)) {
      toast(_('仅支持 .md / .markdown / .txt 文本文件'), 'err'); return;
    }
    if (file.size > 4 * 1024 * 1024) { toast(_('文件过大（超过 {size}）', { size: '4 MB' }), 'err'); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var text = String(reader.result || '');
      if (text.length > MAX_CHARS) {
        toast(_('文件共 {n} 字符，超过 100,000 字符上限', { n: fmt(text.length) }), 'err'); return;
      }
      cancelJob();
      el.src.value = text;
      setFile(file.name);
      setOutput('');
      setStatus(_('已导入 {name}，点击「翻译」开始', { name: file.name }));
      onSourceChanged(false);
      el.src.scrollTop = 0;
      toast(_('已导入 {name}（{n} 字符）', { name: file.name, n: fmt(text.length) }), 'ok');
    };
    reader.onerror = function () { toast(_('读取文件失败'), 'err'); };
    reader.readAsText(file, 'utf-8');
  }

  function pickFile() { el.fileInput.value = ''; el.fileInput.click(); }
  el.upload.addEventListener('click', pickFile);
  el.hintUpload.addEventListener('click', pickFile);
  el.fileInput.addEventListener('change', function () { loadFile(el.fileInput.files[0]); });
  el.fileClear.addEventListener('click', function () { setFile(''); });
  el.clear.addEventListener('click', function () {
    cancelJob();
    el.src.value = ''; setFile(''); setOutput(''); setStatus(_('就绪'));
    state.detected = null; renderLangTabs();
    onSourceChanged(false); el.src.focus();
  });

  // 拖放
  var dragDepth = 0;
  el.srcPane.addEventListener('dragenter', function (e) {
    if (!e.dataTransfer || [].indexOf.call(e.dataTransfer.types, 'Files') < 0) return;
    e.preventDefault(); dragDepth++; el.srcPane.classList.add('dragging');
  });
  el.srcPane.addEventListener('dragover', function (e) { if (dragDepth) e.preventDefault(); });
  el.srcPane.addEventListener('dragleave', function () { if (--dragDepth <= 0) { dragDepth = 0; el.srcPane.classList.remove('dragging'); } });
  el.srcPane.addEventListener('drop', function (e) {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault(); dragDepth = 0; el.srcPane.classList.remove('dragging');
    loadFile(e.dataTransfer.files[0]);
  });
  window.addEventListener('dragover', function (e) { e.preventDefault(); });
  window.addEventListener('drop', function (e) { e.preventDefault(); });

  /* ---------------- 译文输出 ---------------- */
  function setOutput(text) {
    el.dst.value = text;
    var has = text.length > 0;
    el.dst.classList.toggle('has-text', has);
    el.copy.disabled = !has;
    el.download.disabled = !has;
    var lang = L.find(state.to);
    el.dst.setAttribute('dir', lang && lang.rtl ? 'rtl' : 'auto');
    if (state.view === 'preview') schedulePreview();
  }
  el.dst.addEventListener('input', function () {
    el.copy.disabled = el.download.disabled = !el.dst.value;
    if (state.view === 'preview') schedulePreview();
  });

  el.copy.addEventListener('click', function () {
    var text = el.dst.value;
    var done = function () { toast(_('译文已复制到剪贴板'), 'ok'); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallbackCopy);
    } else fallbackCopy();
    function fallbackCopy() {
      el.dst.focus(); el.dst.select();
      try { document.execCommand('copy'); done(); } catch (e) { toast(_('复制失败，请手动复制'), 'err'); }
      el.dst.setSelectionRange(0, 0);
    }
  });

  el.download.addEventListener('click', function () {
    var text = el.dst.value;
    if (!text) return;
    var base = state.fileName ? state.fileName.replace(/\.(md|markdown|mdown|mkd|mdx|txt)$/i, '') : 'translation';
    var name = base + '.' + state.to + '.md';
    var blob = new Blob([text], { type: 'text/markdown;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    toast(_('已下载 {name}', { name: name }), 'ok');
  });

  /* ---------------- 预览 ---------------- */
  var markedPromise = null;
  function loadMarked() {
    if (window.marked) return Promise.resolve(window.marked);
    if (markedPromise) return markedPromise;
    var srcs = ['https://cdn.jsdelivr.net/npm/marked@12.0.2/marked.min.js', 'https://unpkg.com/marked@12.0.2/marked.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/marked/12.0.2/marked.min.js'];
    markedPromise = srcs.reduce(function (p, src) {
      return p.catch(function () {
        return new Promise(function (resolve, reject) {
          var s = document.createElement('script');
          s.src = src; s.async = true;
          s.onload = function () { window.marked ? resolve(window.marked) : reject(); };
          s.onerror = function () { s.remove(); reject(); };
          document.head.appendChild(s);
        });
      });
    }, Promise.reject()).catch(function () { markedPromise = null; throw new Error('marked'); });
    return markedPromise;
  }
  var PREVIEW_CSS = 'body{font:15px/1.75 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#0f1b2d;margin:0;padding:22px 28px 40px;word-wrap:break-word}' +
    'h1,h2,h3,h4{line-height:1.3;margin:1.4em 0 .6em}h1{font-size:1.8em;border-bottom:1px solid #e2e8f0;padding-bottom:.3em}h2{font-size:1.45em;border-bottom:1px solid #e2e8f0;padding-bottom:.25em}' +
    'a{color:#134b8a}code{font:13px/1.6 "SF Mono",Menlo,Consolas,monospace;background:#eef3fa;padding:.15em .4em;border-radius:5px}pre{background:#0f1b2d;color:#e2e8f0;padding:14px 16px;border-radius:10px;overflow:auto}pre code{background:none;padding:0;color:inherit}' +
    'blockquote{margin:1em 0;padding:.2em 1em;border-left:4px solid #b9cff0;color:#46556b;background:#f4f8fd;border-radius:0 8px 8px 0}table{border-collapse:collapse;margin:1em 0;display:block;overflow:auto}th,td{border:1px solid #dbe3ee;padding:7px 12px}th{background:#f4f8fd}img{max-width:100%}hr{border:0;border-top:1px solid #e2e8f0;margin:2em 0}';
  var previewTimer = null;
  function schedulePreview() { clearTimeout(previewTimer); previewTimer = setTimeout(renderPreview, 200); }
  function renderPreview() {
    var text = el.dst.value;
    var lang = L.find(state.to);
    var dir = lang && lang.rtl ? 'rtl' : 'ltr';
    if (!text) { el.preview.srcdoc = '<style>' + PREVIEW_CSS + '</style><p style="color:#a9b4c4;font-size:20px">' + _('译文预览') + '</p>'; return; }
    loadMarked().then(function (marked) {
      var body = marked.parse(text.replace(/^---\n[\s\S]*?\n---\n/, ''), { gfm: true, breaks: false });
      el.preview.srcdoc = '<!doctype html><html dir="' + dir + '"><head><meta charset="utf-8"><base target="_blank"><style>' + PREVIEW_CSS + '</style></head><body>' + body + '</body></html>';
    }, function () {
      el.preview.srcdoc = '<style>' + PREVIEW_CSS + '</style><p style="color:#c2410c">' + _('预览组件加载失败（需要联网加载 marked.js），请切换回 Markdown 视图查看。') + '</p>';
    });
  }
  document.querySelectorAll('.seg button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.view = b.dataset.view;
      document.querySelectorAll('.seg button').forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
      var pv = state.view === 'preview';
      el.preview.hidden = !pv;
      el.dst.hidden = pv;
      if (pv) renderPreview();
    });
  });

  /* ---------------- 翻译 ---------------- */
  function cancelJob() {
    if (state.job) { state.job.ctrl.abort(); state.job = null; }
    setBusy(false);
  }

  function setBusy(busy) {
    el.translate.classList.toggle('busy', busy);
    el.translate.querySelector('.btn-label').textContent = busy ? _('翻译中') : _('翻译');
    el.cancel.hidden = !busy;
    el.progress.classList.toggle('on', busy);
    if (!busy) setTimeout(function () { if (!state.job) el.bar.style.width = '0'; }, 400);
  }

  function maybeRetranslate() {
    if (state.mode === 'html') return;
    if (el.src.value.trim() && (el.dst.value || state.instant) && el.src.value.length <= MAX_CHARS) translate({ auto: true });
  }

  function jobKey() { return [state.engine, state.from, state.to, state.keepBreaks, state.keepTerms.join('\u0002'), el.src.value].join('\u0001'); }

  function translate(opts) {
    opts = opts || {};
    var text = el.src.value;
    if (!text.trim()) { if (!opts.auto) toast(_('请先输入或上传需要翻译的内容'), 'err'); return; }
    if (text.length > MAX_CHARS) { toast(_('内容超过 100,000 字符上限'), 'err'); return; }
    if (opts.auto && state.lastJobKey === jobKey() && el.dst.value) return;
    clearTimeout(instantTimer);
    cancelJob();
    closePanel();

    var doc = E.parseDocument(text, { keepSoftBreaks: state.keepBreaks });
    var engine = T.ENGINES[state.engine];
    var job = { ctrl: new AbortController(), key: jobKey(), started: performance.now() };
    state.job = job;
    el.retry.hidden = true;

    if (!doc.units.length) {
      setOutput(text);
      setStatus(_('没有需要翻译的文字（代码 / 链接等已原样保留）'), 'ok');
      state.job = null; return;
    }

    setBusy(true);
    el.bar.style.width = '2%';
    setStatus('', 'busy', _('正在准备…'));
    if (!opts.keepOutput) setOutput('');
    var cjk = L.isCJKLang(state.to);
    var lastPaint = 0;

    T.translateDocument(doc, {
      engine: state.engine,
      from: state.from,
      to: state.to,
      keepTerms: state.keepTerms,
      signal: job.ctrl.signal,
      onRoute: function () { renderRoute(); toast(_('直连失败，已自动切换到 Cloudflare 中转线路'), 'ok'); },
      onDetected: function (code) {
        if (state.job !== job || state.from !== 'auto') return;
        var l = L.find(code);
        state.detected = l && l.code !== 'auto' ? l.code : null;
        renderLangTabs();
      },
      onProgress: function (p) {
        if (state.job !== job) return;
        var pct = p.totalChars ? Math.round(p.doneChars / p.totalChars * 100) : 100;
        el.bar.style.width = Math.max(2, pct) + '%';
        setStatus('', 'busy', _('正在翻译 {pct}%', { pct: pct }) + '<span style="color:var(--muted)"> · ' + _('第 {a} / {b} 批', { a: p.doneBatches, b: p.totalBatches }) + '</span>');
        var now = performance.now();
        if (now - lastPaint > 250 && p.doneBatches > 0 && p.doneBatches < p.totalBatches) {
          lastPaint = now;
          var partial = E.assemble(doc, p.translated, { cjkTarget: cjk, partial: true }).text;
          if (partial.length > el.dst.value.length) setOutput(partial);
        }
      }
    }).then(function (translated) {
      if (state.job !== job) return;
      var out = E.assemble(doc, translated, { cjkTarget: cjk }).text;
      setOutput(out);
      state.job = null; state.lastJobKey = job.key;
      setBusy(false);
      el.bar.style.width = '100%';
      var secs = ((performance.now() - job.started) / 1000).toFixed(1);
      setStatus('', 'ok', icon('check') + _('翻译完成 · 用时 {s} 秒', { s: secs }));
      el.dstMeta.textContent = engine.name + ' · ' + (state.from === 'auto' ? (state.detected ? langName(state.detected) : _('自动检测')) : langName(state.from)) + ' → ' + langName(state.to) + ' · ' + _('{n} 字符', { n: fmt(out.length) });
    }, function (err) {
      if (state.job !== job) return;
      state.job = null;
      setBusy(false);
      if (err && err.code === 'aborted') { setStatus(_('已取消')); return; }
      if (err && err.partial) {
        var partial = E.assemble(doc, err.partial, { cjkTarget: cjk, partial: true }).text;
        if (partial) setOutput(partial);
      }
      var msg = (err && err.message) || _('翻译失败');
      if (err && err.code === 'network' && state.engine === 'google' && !T.RouteManager.proxyAvailable) {
        msg += _('。') + _('若您所在网络无法访问谷歌，请切换到「必应翻译」或部署到 Cloudflare 使用中转线路');
      }
      setStatus('', 'err', icon('alert') + _('翻译失败'));
      el.retry.hidden = false;
      toast(msg, 'err');
    });
  }

  el.translate.addEventListener('click', function () { translate(); });
  el.cancel.addEventListener('click', function () { cancelJob(); setStatus(_('已取消')); });
  el.retry.addEventListener('click', function () { translate({ keepOutput: true }); });

  document.addEventListener('keydown', function (e) {
    var mod = e.metaKey || e.ctrlKey;
    if (mod && e.key === 'Enter') {
      e.preventDefault();
      if (state.mode === 'html') { if (window.HtmlMode) window.HtmlMode.translate(); }
      else translate();
    }
    else if (mod && e.shiftKey && (e.key === 'S' || e.key === 's')) { e.preventDefault(); swapLangs(); }
    else if (e.key === 'Escape') { closePanel(); toggleSettings(false); }
  });

  /* ---------------- 设置 / 线路 ---------------- */
  function toggleSettings(open) {
    if (open === undefined) open = el.settingsPop.hidden;
    el.settingsPop.hidden = !open;
    el.settingsBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }
  el.settingsBtn.addEventListener('click', function (e) { e.stopPropagation(); toggleSettings(); });

  function renderRoute() {
    var R = T.RouteManager;
    var proxy = R.active === 'proxy';
    var label = proxy ? _('Cloudflare 中转') : _('直连');
    if (state.route === 'auto') label = _('自动') + ' · ' + label;
    el.routeLabel.textContent = label;
    el.routePill.classList.toggle('proxy', proxy);
    el.proxyOption.classList.toggle('disabled', !R.proxyAvailable);
    el.proxyOption.querySelector('input').disabled = !R.proxyAvailable;
    el.proxyHint.textContent = R.proxyAvailable ? _('经由本站 Cloudflare Functions 转发，适合无法直连谷歌的网络') : _('当前不可用（仅部署到 Cloudflare Pages 后可用）');
    document.querySelectorAll('input[name="route"]').forEach(function (r) { r.checked = r.value === state.route; });
  }
  document.querySelectorAll('input[name="route"]').forEach(function (r) {
    r.addEventListener('change', function () {
      state.route = r.value;
      T.RouteManager.setMode(r.value);
      persist(); renderRoute();
    });
  });
  el.instant.checked = !!state.instant;
  el.instant.addEventListener('change', function () { state.instant = el.instant.checked; persist(); });
  // 保留原文的词
  var termsInput = $('keepTermsInput'), termListeners = [];
  function parseTerms(text) {
    var out = [];
    String(text).split(/[,，、;；\n]+/).forEach(function (t) { t = t.trim(); if (t && out.indexOf(t) < 0) out.push(t); });
    return out;
  }
  function setKeepTerms(list, fromInput) {
    var clean = parseTerms(list.join('\n'));
    var changed = clean.join('\u0002') !== state.keepTerms.join('\u0002');
    state.keepTerms = clean;
    if (!fromInput) termsInput.value = clean.join(', ');
    if (!changed) return;
    persist();
    termListeners.forEach(function (fn) { fn(clean); });
  }
  if (!Array.isArray(state.keepTerms)) state.keepTerms = [];
  termsInput.value = state.keepTerms.join(', ');
  termsInput.addEventListener('input', function () { setKeepTerms(parseTerms(termsInput.value), true); });
  termsInput.addEventListener('blur', function () { termsInput.value = state.keepTerms.join(', '); maybeRetranslate(); });
  el.keepBreaks.checked = !!state.keepBreaks;
  el.keepBreaks.addEventListener('change', function () { state.keepBreaks = el.keepBreaks.checked; persist(); maybeRetranslate(); });

  /* ---------------- 模式切换：Markdown / HTML ---------------- */
  var HERO = {
    md: $('heroDesc').innerHTML,
    html: _('上传 HTML 文件，只把页面里<b>给人看的文字</b>换成目标语言，代码、样式与数据结构逐字节保持不变。')
  };
  function setMode(mode) {
    state.mode = mode === 'html' ? 'html' : 'md';
    document.querySelectorAll('#modeTabs button').forEach(function (b) { b.setAttribute('aria-selected', b.dataset.mode === state.mode ? 'true' : 'false'); });
    $('mdPanes').hidden = state.mode !== 'md';
    $('htmlPanes').hidden = state.mode !== 'html';
    $('heroDesc').innerHTML = HERO[state.mode];
    closePanel();
    persist();
  }
  document.querySelectorAll('#modeTabs button').forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.dataset.mode); });
  });

  // 供 HTML 模式（html-mode.js）使用的共享接口
  window.LinguaApp = {
    get engine() { return state.engine; },
    get from() { return state.from; },
    get to() { return state.to; },
    get mode() { return state.mode; },
    toast: toast,
    langName: langName,
    icon: icon,
    fmt: fmt,
    get keepTerms() { return state.keepTerms.slice(); },
    setKeepTerms: function (list) { setKeepTerms(list, false); },
    onTermsChange: function (fn) { termListeners.push(fn); },
    setDetected: function (code) {
      if (state.from !== 'auto') return;
      var l = L.find(code);
      state.detected = l && l.code !== 'auto' ? l.code : null;
      renderLangTabs();
    },
    renderRoute: renderRoute
  };

  /* ---------------- 初始化 ---------------- */
  setMode(/^#html\b/.test(location.hash) ? 'html' : (/^#(md|markdown)\b/.test(location.hash) ? 'md' : state.mode));
  renderEngine();
  renderLangTabs();
  onSourceChanged(false);
  setOutput('');
  T.RouteManager.setMode(state.route);
  renderRoute();
  T.RouteManager.probe().then(function (ok) {
    if (!ok && state.route === 'proxy') { state.route = 'auto'; T.RouteManager.setMode('auto'); }
    renderRoute();
  });
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(renderEngine);
})();
