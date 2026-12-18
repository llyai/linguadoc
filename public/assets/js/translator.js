/*!
 * translator.js — 翻译引擎适配（Google / Microsoft Bing）、分批、并发、重试、线路切换
 *
 * Google  : translate-pa.googleapis.com/v1/translateHtml   （Chrome 网页翻译所用接口，支持 CORS、批量、HTML）
 * 必应     : edge.microsoft.com/translate/translatetext     （Edge 网页翻译所用接口，免 token，支持 CORS、批量）
 *
 * 直连：浏览器直接请求上述接口（本地 file:// 打开也可用）
 * 中转：部署到 Cloudflare Pages 后，可经由 /api/google、/api/microsoft 转发（适合无法直连谷歌的网络）
 */
(function (root) {
  'use strict';

  var _ = root.I18N ? root.I18N.t : function (s, v) { return v ? s.replace(/\{(\w+)\}/g, function (m, k) { return v[k] !== undefined ? v[k] : m; }) : s; };
  var GOOGLE_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';
  var REQUEST_TIMEOUT = 45000;

  function escapeHtml(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /*
   * 标签“方言”：
   *  内部统一使用 <tN>…</tN>（成对标记）与 <xN/>（原子占位）。
   *  Google 对自家网页翻译格式 <a i=N>…</a> 的对齐效果明显更好，<code> 内文字不会被翻译，
   *  因此发往 Google 前转换为该格式，返回后再转换回来；必应对无属性标签处理良好，直接使用内部格式。
   */
  function googleEncode(html, tokens) {
    return html
      .replace(/<t(\d+)>/g, '<a i=$1>')
      .replace(/<\/t\d+>/g, '</a>')
      .replace(/<x(\d+)\/>/g, function (m, id) {
        var t = tokens && tokens[+id];
        var c = t && !t.brk && t.text.charAt(0) !== '<' && t.text.length <= 100 ? escapeHtml(t.text) : '';
        return '<code i=' + id + '>' + c + '</code>';
      });
  }
  function googleDecode(s) {
    var stack = [];
    return s
      .replace(/<code\s+i\s*=\s*["'“”]?(\d+)["'“”]?\s*>[\s\S]*?<\/code\s*>/gi, '<x$1/>')
      .replace(/<code\s+i\s*=\s*["'“”]?(\d+)["'“”]?\s*\/?>/gi, '<x$1/>')
      .replace(/<\/code\s*>/gi, '')
      .replace(/<a\s+i\s*=\s*["'“”]?(\d+)["'“”]?\s*>|<\/a\s*>/gi, function (m, id) {
        if (id !== undefined) { stack.push(id); return '<t' + id + '>'; }
        var top = stack.pop();
        return top === undefined ? '' : '</t' + top + '>';
      });
  }

  var ENGINES = {
    google: {
      id: 'google',
      name: _('Google 翻译'),
      encode: googleEncode,
      decode: googleDecode,
      // 保留不译的词：<code i=N> 内的文字 Google 不会翻译
      protect: function (esc, id) { return '<code i=' + id + '>' + esc + '</code>'; },
      batchChars: 5000,
      batchItems: 128,
      concurrency: 4,
      request: function (texts, from, to, route, signal) {
        var url = route === 'proxy' ? 'api/google' : 'https://translate-pa.googleapis.com/v1/translateHtml';
        var headers = { 'Content-Type': 'application/json+protobuf' };
        if (route !== 'proxy') headers['X-Goog-API-Key'] = GOOGLE_KEY;
        return httpJson(url, {
          method: 'POST',
          headers: headers,
          body: JSON.stringify([[texts, from || 'auto', to], 'te_lib'])
        }, signal).then(function (data) {
          if (!Array.isArray(data) || !Array.isArray(data[0]) || data[0].length !== texts.length) {
            throw new TranslateError(_('Google 返回了无法解析的结果'), 'bad-response');
          }
          return { texts: data[0], detected: Array.isArray(data[1]) ? data[1][0] : null };
        });
      }
    },
    microsoft: {
      id: 'microsoft',
      name: _('必应翻译'),
      encode: function (html) { return html; },
      decode: function (s) { return s; },
      // 保留不译的词：必应偶尔会翻译 class / translate 等属性名并把文字挪进标签，
      // 因此使用无属性的原子占位 <xN/>（实测在数万处替换中从未损坏）
      protect: function (esc, id) { return '<x' + id + '/>'; },
      batchChars: 9000,
      batchItems: 100,
      concurrency: 3,
      request: function (texts, from, to, route, signal) {
        var qs = 'to=' + encodeURIComponent(to) + (from && from !== 'auto' ? '&from=' + encodeURIComponent(from) : '') + '&isEnterpriseClient=false';
        var url = route === 'proxy' ? 'api/microsoft?' + qs : 'https://edge.microsoft.com/translate/translatetext?' + qs;
        return httpJson(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(texts)
        }, signal).then(function (data) {
          if (!Array.isArray(data) || data.length !== texts.length) {
            throw new TranslateError(_('必应返回了无法解析的结果'), 'bad-response');
          }
          var detected = data[0] && data[0].detectedLanguage ? data[0].detectedLanguage.language : null;
          return {
            texts: data.map(function (d) { return d && d.translations && d.translations[0] ? d.translations[0].text : ''; }),
            detected: detected
          };
        });
      }
    }
  };

  function TranslateError(message, code, status) {
    this.name = 'TranslateError';
    this.message = message;
    this.code = code;
    this.status = status;
  }
  TranslateError.prototype = Object.create(Error.prototype);

  function httpJson(url, init, signal) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, REQUEST_TIMEOUT);
    var onAbort = function () { ctrl.abort(); };
    if (signal) {
      if (signal.aborted) ctrl.abort();
      signal.addEventListener('abort', onAbort);
    }
    init.signal = ctrl.signal;
    init.credentials = 'omit';
    init.referrerPolicy = 'no-referrer';
    return fetch(url, init).then(function (res) {
      if (!res.ok) {
        return res.text().catch(function () { return ''; }).then(function (t) {
          var msg = res.status === 429 ? _('请求过于频繁，已被翻译服务限流') :
            res.status === 400 ? _('翻译服务拒绝了请求（可能是语言不受支持或内容过大）') :
            _('翻译服务返回错误 {code}', { code: res.status });
          throw new TranslateError(msg + (t && t.length < 200 ? _('：') + t : ''), 'http', res.status);
        });
      }
      return res.json();
    }, function (err) {
      if (signal && signal.aborted) throw new TranslateError(_('已取消'), 'aborted');
      if (err && err.name === 'AbortError') throw new TranslateError(_('请求超时'), 'network');
      throw new TranslateError(_('无法连接翻译服务（网络错误或被拦截）'), 'network');
    }).finally(function () {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    });
  }

  function sleep(ms, signal) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(resolve, ms);
      if (signal) signal.addEventListener('abort', function () { clearTimeout(t); reject(new TranslateError(_('已取消'), 'aborted')); }, { once: true });
    });
  }

  /* ------------------------------------------------------------------ *
   * 线路：auto 模式下优先直连，直连网络失败且 Cloudflare 中转可用时自动切换
   * ------------------------------------------------------------------ */
  var RouteManager = {
    mode: 'auto',          // auto | direct | proxy
    proxyAvailable: false,
    active: 'direct',
    probe: function () {
      var self = this;
      if (!/^https?:$/.test(location.protocol)) { self.proxyAvailable = false; return Promise.resolve(false); }
      return fetch('api/ping', { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; })
        .then(function (j) { self.proxyAvailable = !!(j && j.ok); return self.proxyAvailable; })
        .catch(function () { self.proxyAvailable = false; return false; });
    },
    setMode: function (mode) {
      this.mode = mode;
      this.active = mode === 'proxy' ? 'proxy' : 'direct';
    }
  };

  /* ------------------------------------------------------------------ *
   * 文档翻译主流程
   * ------------------------------------------------------------------ */

  // 结果缓存：同一引擎 + 语言方向 + 文本，不重复请求
  var cache = new Map();
  var CACHE_LIMIT = 20000;
  function cacheKey(engine, from, to, html, sig) { return engine + '|' + from + '|' + to + '|' + (sig || '') + '|' + html; }

  /* ------------------------------------------------------------------ *
   * 保留不译的词（术语表）
   *   发送前：把文字部分中出现的词包进各引擎“不翻译”的标记里
   *   返回后：去掉标记，恢复为原词
   * ------------------------------------------------------------------ */
  var TERM_BASE = 9000;
  function escHtml(t) { return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  function escRe(t) { return t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function buildTermMatcher(terms) {
    var list = (terms || []).map(function (t) { return String(t).trim(); }).filter(Boolean);
    // 去重并按长度降序，长词优先（如 “Nutrisse Ultra Color” 先于 “Nutrisse”）
    list = list.filter(function (t, i) { return list.indexOf(t) === i; }).sort(function (a, b) { return b.length - a.length; });
    if (!list.length) return null;
    var parts = list.map(function (t) {
      var e = escRe(escHtml(t));
      var pre = /^[\p{L}\p{N}]/u.test(t) ? '(?<![\\p{L}\\p{N}_])' : '';
      var post = /[\p{L}\p{N}]$/u.test(t) ? '(?![\\p{L}\\p{N}_])' : '';
      return pre + e + post;
    });
    return { list: list, re: new RegExp(parts.join('|'), 'gu'), sig: list.join('\u0001') };
  }
  // 只替换标签之外的文字
  function protectTerms(wire, m, engine) {
    if (!m) return wire;
    return wire.replace(/(<[^>]*>)|([^<]+)/g, function (all, tag, text) {
      if (tag) return tag;
      return text.replace(m.re, function (hit) {
        var j = m.list.indexOf(decodeBasic(hit));
        if (j < 0) j = 0;
        return engine.protect(hit, TERM_BASE + j);
      });
    });
  }
  function decodeBasic(s) { return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&'); }
  // 返回（已 decode 为内部格式）的译文中恢复原词
  function restoreTerms(html, m) {
    if (!m) return html;
    return html
      .replace(/<\s*x\s*(\d+)\s*\/\s*>/g, function (all, id) {
        var j = +id - TERM_BASE;
        return j >= 0 && j < m.list.length ? escHtml(m.list[j]) : all;
      })
      .replace(/<span\s+class\s*=\s*["'“”]?notranslate["'“”]?\s*>([\s\S]*?)<\/span\s*>/gi, '$1');
  }
  function cacheSet(k, v) {
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value);
    cache.set(k, v);
  }

  function buildBatches(items, engine) {
    var batches = [], cur = [], size = 0;
    for (var i = 0; i < items.length; i++) {
      var len = items[i].wire.length;
      if (cur.length && (size + len > engine.batchChars || cur.length >= engine.batchItems)) {
        batches.push(cur); cur = []; size = 0;
      }
      cur.push(items[i]); size += len;
    }
    if (cur.length) batches.push(cur);
    return batches;
  }

  function requestWithRetry(engine, texts, from, to, signal, onRoute) {
    var attempt = 0;
    function run() {
      var route = RouteManager.active;
      return engine.request(texts, from, to, route, signal).catch(function (err) {
        if (err.code === 'aborted') throw err;
        // 直连失败 -> 自动切换到 Cloudflare 中转
        if (err.code === 'network' && route === 'direct' && RouteManager.mode === 'auto' && RouteManager.proxyAvailable) {
          RouteManager.active = 'proxy';
          if (onRoute) onRoute('proxy');
          return run();
        }
        attempt++;
        var retriable = err.code === 'network' || err.code === 'bad-response' || (err.status && (err.status === 429 || err.status >= 500));
        if (!retriable || attempt > 4) throw err;
        var delay = Math.min(12000, 800 * Math.pow(2, attempt)) + Math.random() * 400;
        return sleep(delay, signal).then(run);
      });
    }
    return run();
  }

  /**
   * 翻译整篇文档
   * @param {object} doc     MdEngine.parseDocument 结果
   * @param {object} opts    {engine, from, to, signal, onProgress(done,total,translated), onRoute, onDetected}
   * @returns {Promise<Array<string>>} 每个单元的译文 HTML
   */
  function translateDocument(doc, opts) {
    var engine = ENGINES[opts.engine];
    var terms = buildTermMatcher(opts.keepTerms);
    var termSig = terms ? terms.sig : '';
    var from = root.Languages.toEngine(opts.from, opts.engine);
    var to = root.Languages.toEngine(opts.to, opts.engine);
    if (to === null) return Promise.reject(new TranslateError(_('当前引擎不支持该目标语言'), 'lang'));
    if (from === null) return Promise.reject(new TranslateError(_('当前引擎不支持该源语言'), 'lang'));

    var units = doc.units;
    var translated = new Array(units.length);
    var groups = new Map(); // html -> {idx:[unit idx], tokens}（相同内容只翻译一次）
    var totalChars = 0, doneChars = 0;

    for (var i = 0; i < units.length; i++) {
      var h = units[i].html;
      var hit = cache.get(cacheKey(engine.id, from, to, h, termSig));
      if (hit !== undefined) { translated[i] = hit; continue; }
      if (!groups.has(h)) groups.set(h, { idx: [], tokens: units[i].tokens });
      groups.get(h).idx.push(i);
    }
    var items = [];
    groups.forEach(function (g, html) {
      items.push({ html: html, idx: g.idx, wire: protectTerms(engine.encode(html, g.tokens), terms, engine) });
      totalChars += html.length;
    });

    var batches = buildBatches(items, engine);
    var next = 0, doneBatches = 0, failed = null, detectedReported = false;

    function progress() {
      if (opts.onProgress) opts.onProgress({ doneChars: doneChars, totalChars: totalChars, doneBatches: doneBatches, totalBatches: batches.length, translated: translated });
    }
    progress();

    function worker() {
      if (failed || next >= batches.length) return Promise.resolve();
      var batch = batches[next++];
      var texts = batch.map(function (b) { return b.wire; });
      return requestWithRetry(engine, texts, from, to, opts.signal, opts.onRoute).then(function (res) {
        if (!detectedReported && res.detected && opts.onDetected) { detectedReported = true; opts.onDetected(res.detected); }
        for (var k = 0; k < batch.length; k++) {
          var t = res.texts[k];
          t = typeof t === 'string' ? restoreTerms(engine.decode(t), terms) : batch[k].html;
          cacheSet(cacheKey(engine.id, from, to, batch[k].html, termSig), t);
          for (var u = 0; u < batch[k].idx.length; u++) translated[batch[k].idx[u]] = t;
          doneChars += batch[k].html.length;
        }
        doneBatches++;
        progress();
        return worker();
      }, function (err) { failed = failed || err; });
    }

    var pool = [];
    for (var w = 0; w < Math.min(engine.concurrency, batches.length); w++) pool.push(worker());
    return Promise.all(pool).then(function () {
      if (failed) { failed.partial = translated; throw failed; }
      return translated;
    });
  }

  root.Translator = {
    ENGINES: ENGINES,
    RouteManager: RouteManager,
    translateDocument: translateDocument,
    TranslateError: TranslateError,
    terms: { build: buildTermMatcher, protect: protectTerms, restore: restoreTerms }
  };
})(typeof self !== 'undefined' ? self : this);
