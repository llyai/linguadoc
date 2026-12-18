/*!
 * html-mode.js — “HTML 文件”模式的界面与流程
 * 依赖：HtmlEngine（html-engine.js）、Translator（translator.js）、LinguaApp（app.js 暴露的共享状态）
 */
(function () {
  'use strict';

  var H = window.HtmlEngine, T = window.Translator, App = window.LinguaApp;
  var _ = window.I18N.t;
  var $ = function (id) { return document.getElementById(id); };
  var el = {
    src: $('hpSrc'), empty: $('hpEmpty'), analyzing: $('hpAnalyzing'), scan: $('hpScan'), groups: $('hpGroups'), note: $('hpNote'),
    pick: $('hpPick'), upload: $('hpUpload'), input: $('hpInput'), chip: $('hpChip'), name: $('hpName'), clear: $('hpClear'),
    counter: $('hpCounter'), go: $('hpTranslate'),
    progress: $('hpProgress'), bar: $('hpBar'), meta: $('hpMeta'), list: $('hpList'), listEmpty: $('hpListEmpty'),
    status: $('hpStatus'), statusText: $('hpStatusText'), cancel: $('hpCancel'), retry: $('hpRetry'),
    preview: $('hpPreview'), download: $('hpDownload'),
    termBox: $('termBox'), termAdd: $('termAdd'), termSugg: $('termSugg')
  };

  var MAX_FILE = 60 * 1024 * 1024;
  var LIST_LIMIT = 300;

  var st = {
    file: null, src: '', scan: null,
    sel: { page: true, attr: true, ui: true, data: new Set() },
    translations: {},   // unit.id -> 译文（标签化 HTML）
    doneKey: '',        // 引擎 + 语言方向：变化后清空已有译文
    job: null,
    output: null,
    previewUrl: null,
    suggest: []
  };

  var CAT_INFO = {
    page: { name: _('页面文字'), desc: _('HTML 中直接可见的文字节点与 <title>') },
    attr: { name: _('提示与替代文字'), desc: _('title、alt、placeholder、aria-label、meta 描述等属性') },
    ui: { name: _('界面文案'), desc: _('脚本中拼接 HTML 的标签文字、按钮与提示语句') }
  };

  /* ---------------- 工具 ---------------- */
  function fmt(n) { return App.fmt(n); }
  function sizeText(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
  function setStatus(text, kind, html) {
    el.status.className = 'foot-left status ' + (kind || '');
    if (html) el.statusText.innerHTML = html; else el.statusText.textContent = text;
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function clip(s, n) { s = String(s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  function langKey() { return App.engine + '|' + App.from + '|' + App.to + '|' + App.keepTerms.join('\u0002'); }

  function selected(u) {
    if (u.blocked || u.html === undefined || u.mode === 'js-parent') return false;
    if (u.cat === 'data') return st.sel.data.has(u.key);
    return !!st.sel[u.cat];
  }

  /* ---------------- 读取与分析 ---------------- */
  function loadFile(file) {
    if (!file) return;
    if (!/\.(html?|xhtml)$/i.test(file.name) && !/html/.test(file.type)) { App.toast(_('请选择 .html / .htm 文件'), 'err'); return; }
    if (file.size > MAX_FILE) { App.toast(_('文件过大（超过 {size}）', { size: '60 MB' }), 'err'); return; }
    cancelJob();
    var reader = new FileReader();
    el.empty.hidden = true; el.scan.hidden = true; el.analyzing.hidden = false;
    reader.onload = function () {
      var text = String(reader.result || '');
      // 让“正在分析”先绘制出来
      setTimeout(function () {
        try {
          var t0 = performance.now();
          var scan = H.scan(text);
          st.file = file; st.src = text; st.scan = scan;
          st.translations = {}; st.doneKey = ''; st.output = null;
          defaultSelection();
          st.suggest = computeSuggestions();
          renderFile(); renderGroups(); renderTerms(); renderCounter(); resetResult();
          setStatus(_('已分析 {name}（{s} 秒），请确认翻译内容后开始翻译', { name: file.name, s: ((performance.now() - t0) / 1000).toFixed(1) }));
        } catch (e) {
          console.error(e);
          App.toast(_('无法解析该文件：{msg}', { msg: e.message }), 'err');
          clearFile();
        }
        el.analyzing.hidden = true;
      }, 30);
    };
    reader.onerror = function () { App.toast(_('读取文件失败'), 'err'); clearFile(); };
    reader.readAsText(file, 'utf-8');
  }

  function defaultSelection() {
    st.sel = { page: true, attr: true, ui: true, data: new Set() };
    var d = st.scan.groups.data;
    Object.keys(d).forEach(function (k) { if (d[k].auto) st.sel.data.add(k); });
  }

  function clearFile() {
    cancelJob();
    st.file = null; st.src = ''; st.scan = null; st.translations = {}; st.output = null;
    el.input.value = '';
    el.chip.hidden = true; el.scan.hidden = true; el.analyzing.hidden = true; el.empty.hidden = false;
    el.go.disabled = true; el.counter.textContent = '';
    resetResult();
    setStatus(_('就绪'));
  }

  function renderFile() {
    el.chip.hidden = false;
    el.name.textContent = st.file.name + ' · ' + sizeText(st.file.size);
    el.name.title = st.file.name;
    el.scan.hidden = false;
  }

  /* ---------------- 内容勾选 ---------------- */
  function renderGroups() {
    var g = st.scan.groups, html = '';
    // 统计：按去重后的字符数
    function uniq(filter) {
      var seen = new Set(), chars = 0, count = 0;
      st.scan.units.forEach(function (u) {
        if (u.blocked || u.html === undefined || u.mode === 'js-parent' || !filter(u)) return;
        count++;
        if (!seen.has(u.html)) { seen.add(u.html); chars += u.plain.length; }
      });
      return { count: count, chars: chars };
    }
    ['page', 'attr', 'ui'].forEach(function (cat) {
      var q = uniq(function (u) { return u.cat === cat; });
      var info = CAT_INFO[cat];
      var dis = !q.count;
      html += '<label class="hg-row' + (st.sel[cat] && !dis ? ' on' : '') + (dis ? ' disabled' : '') + '">' +
        '<input type="checkbox" data-cat="' + cat + '"' + (st.sel[cat] && !dis ? ' checked' : '') + (dis ? ' disabled' : '') + ' />' +
        '<div class="hg-main"><b>' + info.name + '</b><small>' + esc(info.desc) + '</small></div>' +
        '<span class="hg-num">' + (dis ? _('未发现') : _('{n} 处', { n: fmt(q.count) }) + '<em>' + _('{n} 字符', { n: fmt(q.chars) }) + '</em>') + '</span></label>';
    });

    var keys = Object.keys(g.data).map(function (k) { var x = g.data[k]; x.u = uniq(function (u) { return u.cat === 'data' && u.key === k; }); return x; })
      .filter(function (x) { return x.u.count > 0; })
      .sort(function (a, b) { return b.u.chars - a.u.chars; });
    if (keys.length) {
      html += '<div class="hg-head"><b>' + _('数据字段') + '<small>' + _('脚本中 JSON / 对象数据里的文字') + '</small></b><div class="hg-actions">' +
        '<button type="button" data-act="rec">' + _('推荐') + '</button><button type="button" data-act="all">' + _('全选') + '</button><button type="button" data-act="none">' + _('清空') + '</button></div></div>';
      var tiers = [
        { level: 'text', title: _('句子与段落（推荐）') },
        { level: 'short', title: _('名称、标签等短文本（请确认）') }
      ];
      tiers.forEach(function (t) {
        var rows = keys.filter(function (x) { return x.level === t.level; });
        if (!rows.length) return;
        html += '<div class="hg-tier">' + t.title + '</div><div class="hp-groups">' + rows.map(fieldRow).join('') + '</div>';
      });
      var other = keys.filter(function (x) { return x.level === 'other'; });
      if (other.length) {
        html += '<details class="hg-more"><summary><svg class="ic"><use href="#i-chevron" /></svg>' + _('其他 {n} 个字段（多为日期、编号、代码值，一般无需翻译）', { n: other.length }) + '</summary>' +
          '<div class="hp-groups">' + other.map(fieldRow).join('') + '</div></details>';
      }
    }
    el.groups.innerHTML = html;

    var sk = st.scan.skipped;
    var nSkip = sk.code + sk.search;
    el.note.innerHTML = '<svg class="ic"><use href="#i-shield" /></svg><span>' +
      (nSkip ? _('已自动跳过 <b>{n}</b> 处被代码引用的文字（用于比较、查找或正则匹配），翻译后页面逻辑保持不变。', { n: fmt(nSkip) }) : _('未发现被代码引用的文字。')) +
      _(' 代码、样式、图片数据、注释及文件中其余内容均不做任何修改。') + '</span>';
  }

  function fieldRow(x) {
    var on = st.sel.data.has(x.key);
    return '<label class="hg-row hg-field' + (on ? ' on' : '') + '" title="' + esc(x.samples.join('\n')) + '">' +
      '<input type="checkbox" data-key="' + esc(x.key) + '"' + (on ? ' checked' : '') + ' />' +
      '<code>' + esc(x.key) + '</code>' +
      '<span class="hg-sample">' + esc(clip(x.samples[0] || '', 80)) + '</span>' +
      '<span class="hg-num">' + _('{n} 处', { n: fmt(x.u.count) }) + '<em>' + _('{n} 字符', { n: fmt(x.u.chars) }) + '</em></span></label>';
  }

  el.groups.addEventListener('change', function (e) {
    var cb = e.target;
    if (cb.dataset.cat) st.sel[cb.dataset.cat] = cb.checked;
    else if (cb.dataset.key !== undefined) { if (cb.checked) st.sel.data.add(cb.dataset.key); else st.sel.data.delete(cb.dataset.key); }
    cb.closest('.hg-row').classList.toggle('on', cb.checked);
    selectionChanged();
  });
  el.groups.addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var d = st.scan.groups.data;
    if (b.dataset.act === 'rec') { st.sel.data = new Set(Object.keys(d).filter(function (k) { return d[k].auto; })); }
    else if (b.dataset.act === 'all') { st.sel.data = new Set(Object.keys(d).filter(function (k) { return d[k].level !== 'other'; })); }
    else st.sel.data = new Set();
    var open = el.groups.querySelector('details.hg-more') && el.groups.querySelector('details.hg-more').open;
    renderGroups();
    if (open) el.groups.querySelector('details.hg-more').open = true;
    selectionChanged();
  });

  function selectionChanged() {
    renderCounter();
    // 已有译文时，按新的勾选重新生成文件（未翻译的部分保持原文）
    if (Object.keys(st.translations).length) finishBuild(true);
  }

  function pending() {
    var seen = new Set(), need = [], chars = 0, total = 0;
    var stale = st.doneKey && st.doneKey !== langKey();
    st.scan.units.forEach(function (u) {
      if (!selected(u)) return;
      if (!seen.has(u.html)) { seen.add(u.html); total += u.plain.length; }
      if (stale || st.translations[u.id] === undefined) { need.push(u); }
    });
    var seen2 = new Set();
    need.forEach(function (u) { if (!seen2.has(u.html)) { seen2.add(u.html); chars += u.plain.length; } });
    return { units: need, chars: chars, total: total };
  }

  function renderCounter() {
    if (!st.scan) return;
    var p = pending();
    // 实测吞吐：Google 约 3 万字符/秒、必应约 5 万字符/秒（含并发），保守估算
    var secs = Math.ceil(p.chars / (App.engine === 'google' ? 20000 : 30000));
    el.counter.innerHTML = _('{n} 字符', { n: '<b>' + fmt(p.total) + '</b>' });
    el.counter.title = _('已选 {n} 字符（去重后）', { n: fmt(p.total) }) + (p.chars ? _('，待翻译 {n} 字符，预计约 {t}', { n: fmt(p.chars), t: secs < 60 ? _('{n} 秒', { n: secs }) : _('{n} 分钟', { n: Math.ceil(secs / 60) }) }) : '');
    el.go.disabled = !p.total || !!st.job;
    el.go.querySelector('.btn-label').textContent = st.job ? _('翻译中') : (p.chars < p.total && p.chars > 0 ? _('继续翻译') : _('翻译'));
  }

  /* ---------------- 翻译 ---------------- */
  function cancelJob() {
    if (st.job) { st.job.ctrl.abort(); st.job = null; }
    setBusy(false);
  }
  function setBusy(b) {
    el.go.classList.toggle('busy', b);
    el.cancel.hidden = !b;
    el.progress.classList.toggle('on', b);
    if (st.scan) renderCounter();
  }

  function translate() {
    if (!st.scan) { App.toast(_('请先上传 HTML 文件'), 'err'); return; }
    if (st.job) return;
    if (st.doneKey && st.doneKey !== langKey()) { st.translations = {}; st.output = null; }
    var p = pending();
    if (!p.total) { App.toast(_('请至少勾选一类翻译内容'), 'err'); return; }
    if (!p.units.length) { finishBuild(); setStatus('', 'ok', App.icon('check') + _('所选内容均已翻译')); return; }

    var job = { ctrl: new AbortController(), t0: performance.now(), key: langKey() };
    st.job = job; st.doneKey = job.key;
    el.retry.hidden = true;
    setBusy(true);
    el.bar.style.width = '1%';
    setStatus('', 'busy', _('正在翻译…'));

    var doc = { units: p.units };
    var lastPaint = 0;
    T.translateDocument(doc, {
      engine: App.engine, from: App.from, to: App.to, keepTerms: App.keepTerms, signal: job.ctrl.signal,
      onRoute: function () { App.renderRoute(); App.toast(_('直连失败，已自动切换到 Cloudflare 中转线路'), 'ok'); },
      onDetected: function (code) { App.setDetected(code); },
      onProgress: function (pr) {
        if (st.job !== job) return;
        var pct = pr.totalChars ? Math.round(pr.doneChars / pr.totalChars * 100) : 100;
        el.bar.style.width = Math.max(1, pct) + '%';
        setStatus('', 'busy', _('正在翻译 {pct}%', { pct: pct }) + '<span style="color:var(--muted)"> · ' + _('{a} / {b} 字符', { a: fmt(pr.doneChars), b: fmt(pr.totalChars) }) + ' · ' + _('第 {a} / {b} 批', { a: pr.doneBatches, b: pr.totalBatches }) + '</span>');
        var now = performance.now();
        if (now - lastPaint > 800) { lastPaint = now; absorb(doc, pr.translated); renderList(); }
      }
    }).then(function (tr) {
      if (st.job !== job) return;
      absorb(doc, tr);
      st.job = null; setBusy(false);
      el.bar.style.width = '100%';
      finishBuild();
      var secs = ((performance.now() - job.t0) / 1000).toFixed(1);
      setStatus('', 'ok', App.icon('check') + _('翻译完成 · 用时 {s} 秒', { s: secs }));
    }, function (err) {
      if (st.job !== job) return;
      st.job = null; setBusy(false);
      if (err && err.partial) absorb(doc, err.partial);
      if (err && err.code === 'aborted') { setStatus(_('已取消，已完成的部分会保留')); }
      else {
        var msg = (err && err.message) || _('翻译失败');
        if (err && err.code === 'network' && App.engine === 'google') msg += _('。') + _('若无法访问谷歌，请切换到「必应翻译」或使用 Cloudflare 中转线路');
        App.toast(msg, 'err');
        setStatus('', 'err', App.icon('alert') + _('部分内容未完成翻译'));
      }
      if (Object.keys(st.translations).length) { finishBuild(); el.retry.hidden = false; }
      renderCounter();
    });
  }

  function absorb(doc, arr) {
    for (var i = 0; i < doc.units.length; i++) {
      if (arr[i] !== undefined) st.translations[doc.units[i].id] = arr[i];
    }
  }

  function finishBuild(silent) {
    var res = st.scan.build(st.translations, function (u) { return selected(u) && st.translations[u.id] !== undefined; });
    st.output = res.text;
    var done = st.scan.units.filter(function (u) { return selected(u) && st.translations[u.id] !== undefined; }).length;
    el.meta.textContent = _('已替换 {n} 处文字 · {size}', { n: fmt(done), size: sizeText(new Blob([st.output]).size) });
    el.download.disabled = false;
    el.preview.disabled = false;
    renderList();
    if (!silent) renderCounter();
  }

  function resetResult() {
    el.list.innerHTML = ''; el.listEmpty.hidden = false; el.meta.textContent = '';
    el.download.disabled = true; el.preview.disabled = true; el.retry.hidden = true;
    el.bar.style.width = '0';
  }

  var TAG_LABEL = { page: _('页面'), attr: _('属性'), ui: _('界面') };
  function renderList() {
    var seen = new Set(), rows = [], total = 0;
    st.scan.units.forEach(function (u) {
      var tr = st.translations[u.id];
      if (tr === undefined || !selected(u) || seen.has(u.html)) return;
      seen.add(u.html); total++;
      if (rows.length < LIST_LIMIT) rows.push({ u: u, tr: tr });
    });
    el.listEmpty.hidden = rows.length > 0;
    el.list.innerHTML = rows.map(function (r) {
      var dst = H.decodeEntities(r.tr.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
      var tag = r.u.cat === 'data' ? r.u.key : TAG_LABEL[r.u.cat];
      return '<div class="hp-pair"><div class="src"><span class="tag">' + esc(tag) + '</span>' + esc(clip(r.u.plain, 240)) + '</div><div class="dst" dir="auto">' + esc(clip(dst, 240)) + '</div></div>';
    }).join('') + (total > rows.length ? '<div class="hp-more">' + _('仅显示前 {a} 条，共 {b} 条不重复的文字', { a: fmt(rows.length), b: fmt(total) }) + '</div>' : '');
  }

  /* ---------------- 下载 / 预览 ---------------- */
  function outName() {
    var base = st.file.name.replace(/\.(html?|xhtml)$/i, '');
    var ext = (/\.(html?|xhtml)$/i.exec(st.file.name) || ['.html'])[0];
    return base + '.' + App.to + ext;
  }
  el.download.addEventListener('click', function () {
    if (!st.output) return;
    var url = URL.createObjectURL(new Blob([st.output], { type: 'text/html;charset=utf-8' }));
    var a = document.createElement('a');
    a.href = url; a.download = outName();
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    App.toast(_('已下载 {name}', { name: outName() }), 'ok');
  });
  el.preview.addEventListener('click', function () {
    if (!st.output) return;
    if (st.previewUrl) URL.revokeObjectURL(st.previewUrl);
    st.previewUrl = URL.createObjectURL(new Blob([st.output], { type: 'text/html;charset=utf-8' }));
    var w = window.open(st.previewUrl, '_blank');
    if (!w) App.toast(_('浏览器拦截了新窗口，请允许弹出窗口后重试'), 'err');
  });

  /* ---------------- 事件 ---------------- */
  function pickFile() { el.input.value = ''; el.input.click(); }
  el.pick.addEventListener('click', pickFile);
  el.upload.addEventListener('click', pickFile);
  el.input.addEventListener('change', function () { loadFile(el.input.files[0]); });
  el.clear.addEventListener('click', clearFile);
  el.go.addEventListener('click', translate);
  el.cancel.addEventListener('click', cancelJob);
  el.retry.addEventListener('click', translate);

  var dragDepth = 0;
  el.src.addEventListener('dragenter', function (e) {
    if (!e.dataTransfer || [].indexOf.call(e.dataTransfer.types, 'Files') < 0) return;
    e.preventDefault(); dragDepth++; el.src.classList.add('dragging');
  });
  el.src.addEventListener('dragover', function (e) { if (dragDepth) e.preventDefault(); });
  el.src.addEventListener('dragleave', function () { if (--dragDepth <= 0) { dragDepth = 0; el.src.classList.remove('dragging'); } });
  el.src.addEventListener('drop', function (e) {
    if (!e.dataTransfer || !e.dataTransfer.files.length) return;
    e.preventDefault(); dragDepth = 0; el.src.classList.remove('dragging');
    loadFile(e.dataTransfer.files[0]);
  });

  // 引擎 / 语言变化：已有译文作废（下次翻译重新生成），提示用户
  var lastKey = langKey();
  setInterval(function () {
    var k = langKey();
    if (k === lastKey) return;
    lastKey = k;
    if (st.scan) {
      renderCounter();
      if (Object.keys(st.translations).length && !st.job) setStatus(_('引擎、语言或保留词已变更，点击「翻译」按新设置重新翻译'));
    }
  }, 400);

  /* ---------------- 保留原文的词 ---------------- */
  function computeSuggestions() {
    var seen = new Set(), items = [];
    st.scan.units.forEach(function (u) {
      if (u.blocked || u.html === undefined || u.mode === 'js-parent' || seen.has(u.plain)) return;
      seen.add(u.plain);
      items.push({ text: u.plain, ctx: u.cat === 'data' ? 'd:' + u.key : u.cat });
    });
    return H.suggestTerms(items, 14);
  }

  function renderTerms() {
    var terms = App.keepTerms;
    [].slice.call(el.termBox.querySelectorAll('.term-chip')).forEach(function (c) { c.remove(); });
    terms.forEach(function (t) {
      var chip = document.createElement('span');
      chip.className = 'term-chip';
      chip.innerHTML = '<span></span><button type="button" aria-label="' + _('移除') + '"><svg class="ic"><use href="#i-x" /></svg></button>';
      chip.firstChild.textContent = t;
      chip.querySelector('button').addEventListener('click', function (e) {
        e.stopPropagation();
        App.setKeepTerms(App.keepTerms.filter(function (x) { return x !== t; }));
      });
      el.termBox.insertBefore(chip, el.termAdd);
    });
    var sugg = st.suggest.filter(function (x) { return terms.indexOf(x.term) < 0; });
    el.termSugg.hidden = !sugg.length;
    el.termSugg.innerHTML = sugg.length ? '<span>' + _('建议：') + '</span>' + sugg.map(function (x) {
      return '<button type="button" data-term="' + esc(x.term) + '" title="' + _('在可翻译文字中出现 {n} 次', { n: fmt(x.count) }) + '">+ ' + esc(x.term) + ' <small>' + fmt(x.count) + '</small></button>';
    }).join('') + (sugg.length > 1 ? '<button type="button" class="add-all" data-all="1">' + _('全部添加') + '</button>' : '') : '';
  }

  el.termBox.addEventListener('click', function () { el.termAdd.focus(); });
  el.termAdd.addEventListener('keydown', function (e) {
    var v = el.termAdd.value.trim();
    if ((e.key === 'Enter' || e.key === ',' || e.key === '，') && v) {
      e.preventDefault();
      App.setKeepTerms(App.keepTerms.concat(v.split(/[,，、]/)));
      el.termAdd.value = '';
    } else if (e.key === 'Backspace' && !el.termAdd.value && App.keepTerms.length) {
      App.setKeepTerms(App.keepTerms.slice(0, -1));
    }
  });
  el.termAdd.addEventListener('blur', function () {
    var v = el.termAdd.value.trim();
    if (v) { App.setKeepTerms(App.keepTerms.concat(v.split(/[,，、]/))); el.termAdd.value = ''; }
  });
  el.termSugg.addEventListener('click', function (e) {
    var b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.all) App.setKeepTerms(App.keepTerms.concat(st.suggest.map(function (x) { return x.term; })));
    else App.setKeepTerms(App.keepTerms.concat([b.dataset.term]));
  });
  App.onTermsChange(function () { renderTerms(); if (st.scan) renderCounter(); });
  renderTerms();

  window.HtmlMode = { translate: translate, loadFile: loadFile, getOutput: function () { return st.output; } };
})();
