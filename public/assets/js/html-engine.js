/*!
 * html-engine.js — HTML 文件“只译文字、不动代码”引擎
 *
 * 扫描整个 HTML 文件，找出确定是给人看的文字，翻译后只替换这些文字所在的字节区间，
 * 文件其余部分（代码、样式、base64、注释、空白……）逐字节保持不变。
 *
 * 可翻译内容分四类：
 *   page   页面 HTML 中的文字节点（含 <title>）
 *   attr   页面 / 脚本 HTML 中的 title、alt、placeholder、aria-label 属性及 <meta name=description> 等
 *   data   脚本里数据对象的字段值，如 {"meta": "Rock our curated list…"}，按字段名分组，由用户勾选
 *   ui     脚本中拼接 HTML 的字符串 / 模板字符串里位于标签之间的文字，以及明显是句子的界面文案
 *
 * 安全规则（宁可少译，不可改坏逻辑）：
 *   - 被代码用作比较 / 查找 / 对象键 / 选择器的字符串（=== "x"、case "x"、indexOf("x")、{x: …} 的键……）
 *     一律视为“代码值”，与之相同或被其包含的文字不翻译；
 *   - 包含代码中用于搜索的片段（includes / indexOf / 正则里的词）的文字不翻译；
 *   - <code> <pre> <kbd> <script> <style> 及 translate="no" / class="notranslate" 的内容不翻译；
 *   - 相同原文始终得到相同译文，数据之间的相等关系保持不变。
 */
(function (root) {
  'use strict';

  var PUA = 0xe000; // 模板表达式 ${…} 在扁平文本中的占位字符起点（私用区）

  /* ================================================================ *
   * 基础工具
   * ================================================================ */

  var LETTER_WORD_RE = /\p{L}{2,}/gu;
  var CJK_RE = /[぀-ヿ㐀-䶿一-鿿가-힯]/;

  var NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', copy: '©', reg: '®', trade: '™', middot: '·', bull: '•', rarr: '→', larr: '←', times: '×' };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, function (m, e) {
      if (e.charAt(0) === '#') {
        var c = e.charAt(1).toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : m;
      }
      var k = e.toLowerCase();
      return Object.prototype.hasOwnProperty.call(NAMED, k) ? NAMED[k] : m;
    });
  }
  function escWire(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  // 去掉标签与实体后的纯文字
  function plainOf(s) {
    return decodeEntities(s.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<\/?[a-zA-Z][^>]*>/g, ' ')).replace(/[-]/g, ' ');
  }
  function wordCount(s) { var m = s.match(LETTER_WORD_RE); return m ? m.length : 0; }
  function hasWords(s) { return wordCount(s) > 0 || CJK_RE.test(s); }

  // 看起来像代码 / 路径 / URL / 标识符等非自然语言的值
  function looksLikeCode(t) {
    var s = t.trim();
    if (!s) return true;
    if (/^(?:https?:|mailto:|tel:|data:|javascript:|\/\/|www\.)/i.test(s)) return true;
    if (/^[.#]?[\w$-]+(?:[.\/:#-][\w$-]+)*\/?$/.test(s) && !/\s/.test(s)) return true; // 标识符、路径、文件名、选择器
    if (/^\/[\w\-./%?=&#~]*$/.test(s)) return true;                                      // 站内路径
    if (/\b(?:var\(--|calc\(|rgba?\(|url\()|^#[0-9a-f]{3,8}$|^\d+(?:\.\d+)?(?:px|em|rem|%|vh|vw|ms|s)?$/i.test(s)) return true;
    if (/^[\s\d.,:;%+\-–—\/()$€£¥#×→←·*]+$/.test(s)) return true;                         // 纯数字 / 符号
    if (/[{};]\s*$|^\s*[{[]|=>|\bfunction\b|\breturn\b|===|!==|&&|\|\|/.test(s)) return true;
    if (looksLikeSelector(s)) return true;
    return false;
  }

  // CSS 选择器：每个以空白 / 逗号 / 组合符分隔的部分都由 #id .class [attr] :pseudo tag * 组成
  var SEL_PART = /^(?:[a-zA-Z][\w-]*|\*)?(?:[#.][\w-]+|\[[^\]]+\]|::?[\w-]+(?:\([^)]*\))?)*$/;
  function looksLikeSelector(s) {
    if (!/[#.\[:>]/.test(s)) return false;
    var parts = s.replace(/\[[^\]]*\]/g, function (m) { return m.replace(/\s/g, ''); }).split(/\s*[\s,>+~]\s*/).filter(Boolean);
    if (!parts.length) return false;
    var special = false;
    for (var i = 0; i < parts.length; i++) {
      if (!SEL_PART.test(parts[i])) return false;
      if (/[#.\[:]/.test(parts[i])) special = true;
    }
    return special;
  }

  /* ================================================================ *
   * 第一层：HTML 文件扫描（只识别结构，不建 DOM，线性时间）
   * ================================================================ */

  var VOID = { area: 1, base: 1, br: 1, col: 1, embed: 1, hr: 1, img: 1, input: 1, link: 1, meta: 1, param: 1, source: 1, track: 1, wbr: 1 };
  var INLINE_PAIR = { a: 1, abbr: 1, b: 1, bdi: 1, bdo: 1, cite: 1, del: 1, dfn: 1, em: 1, font: 1, i: 1, ins: 1, label: 1, mark: 1, q: 1, s: 1, small: 1, span: 1, strike: 1, strong: 1, sub: 1, sup: 1, time: 1, u: 1, tt: 1, big: 1 };
  var INLINE_ATOM = { br: 1, img: 1, wbr: 1, input: 1, svg: 1, math: 1 };
  var SKIP_CONTENT = { code: 1, pre: 1, kbd: 1, samp: 1, var: 1, script: 1, style: 1, textarea: 1, svg: 1, math: 1, template: 0, noscript: 1, select: 0 };
  var TEXT_ATTRS = { title: 1, alt: 1, placeholder: 1, 'aria-label': 1, 'aria-description': 1, 'aria-placeholder': 1, 'aria-roledescription': 1 };
  var META_NAMES = /^(?:description|keywords|og:title|og:description|og:site_name|og:image:alt|twitter:title|twitter:description|twitter:image:alt|application-name|apple-mobile-web-app-title)$/i;

  // 解析一个标签（s[i] === '<'），返回 {end, name, closing, selfClose, attrs:[{name, vStart, vEnd, quote}]} 或 null
  function parseTag(s, i, limit) {
    var m = /^<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)/.exec(s.slice(i, Math.min(limit, i + 80)));
    if (!m) return null;
    var j = i + m[0].length, attrs = [];
    while (j < limit) {
      var c = s[j];
      if (c === '>') return { end: j + 1, name: m[2].toLowerCase(), closing: !!m[1], selfClose: s[j - 1] === '/', attrs: attrs };
      if (/\s|\//.test(c)) { j++; continue; }
      var nm = /^[^\s"'>\/=]+/.exec(s.slice(j, j + 200));
      if (!nm) { j++; continue; }
      var an = nm[0].toLowerCase(); j += nm[0].length;
      while (j < limit && /\s/.test(s[j])) j++;
      if (s[j] !== '=') { attrs.push({ name: an }); continue; }
      j++;
      while (j < limit && /\s/.test(s[j])) j++;
      var q = s[j];
      if (q === '"' || q === "'") {
        var e = s.indexOf(q, j + 1);
        if (e < 0 || e >= limit) return null;
        attrs.push({ name: an, vStart: j + 1, vEnd: e, quote: q });
        j = e + 1;
      } else {
        var u = /^[^\s>]*/.exec(s.slice(j, j + 2000))[0];
        attrs.push({ name: an, vStart: j, vEnd: j + u.length, quote: '' });
        j += u.length;
      }
    }
    return null;
  }

  function attrVal(s, tag, name) {
    for (var k = 0; k < tag.attrs.length; k++) if (tag.attrs[k].name === name && tag.attrs[k].vStart !== undefined) return s.slice(tag.attrs[k].vStart, tag.attrs[k].vEnd);
    return null;
  }
  function isNoTranslate(s, tag) {
    var tr = attrVal(s, tag, 'translate'), cls = attrVal(s, tag, 'class');
    return (tr && tr.toLowerCase() === 'no') || (cls && /(?:^|\s)notranslate(?:\s|$)/.test(cls));
  }

  /* ================================================================ *
   * 第二层：JavaScript 词法扫描（字符串 / 模板 / 注释 / 正则）
   * ================================================================ */

  var REGEX_PREV_KW = { 'return': 1, 'typeof': 1, 'instanceof': 1, 'in': 1, 'of': 1, 'new': 1, 'delete': 1, 'void': 1, 'throw': 1, 'case': 1, 'do': 1, 'else': 1, 'yield': 1, 'await': 1 };
  var SEARCH_FNS = { includes: 1, indexOf: 1, lastIndexOf: 1, startsWith: 1, endsWith: 1, match: 1, matchAll: 1, search: 1, replace: 1, replaceAll: 1, split: 1, test: 1 };
  var CODE_FNS = {
    querySelector: 1, querySelectorAll: 1, getElementById: 1, getElementsByClassName: 1, getElementsByTagName: 1, getElementsByName: 1, closest: 1, matches: 1,
    addEventListener: 1, removeEventListener: 1, dispatchEvent: 1, setAttribute: 1, getAttribute: 1, removeAttribute: 1, hasAttribute: 1, toggleAttribute: 1,
    add: 1, remove: 1, toggle: 1, contains: 1, createElement: 1, createElementNS: 1, createTextNode: 0, getItem: 1, setItem: 1, removeItem: 1, get: 1, set: 1, has: 1,
    fetch: 1, require: 1, 'import': 1, postMessage: 1, getPropertyValue: 1, setProperty: 1, insertAdjacentHTML: 0, log: 1, warn: 1, error: 1, info: 1, debug: 1,
    Date: 1, RegExp: 1, Intl: 1, toLocaleString: 1, toLocaleDateString: 1, toLocaleTimeString: 1, NumberFormat: 1, DateTimeFormat: 1, replaceState: 1, pushState: 1, open: 1,
    scrollTo: 1, scrollIntoView: 1, animate: 1, getComputedStyle: 1, matchMedia: 1, Event: 1, CustomEvent: 1, Symbol: 1, padStart: 1, padEnd: 1, join: 1, localeCompare: 1
  };

  /**
   * 扫描 JS 源码 code（在文件中的偏移为 base）
   * 返回 { strings: [...], templates: [...], regexWords: [...] }
   *  string:   {start,end(内容区间，不含引号), quote, raw, ctx:{kind:'key'|'value'|'elem'|'code', key, compare, search, codeFn}}
   *  template: {start,end(内容区间，不含反引号), parts:[{t:'q',start,end} | {t:'e',start,end}], ctx}
   */
  function scanJs(code, base) {
    var strings = [], templates = [], regexWords = [], keyIds = [];
    var sig = [];          // 最近的有效 token：{t:'p'|'id'|'s'|'n'|'kw', v}
    var brackets = [];     // 括号栈：{ch, key, isObj}
    var pendingCtx = [];   // 等待“下一个 token”来确认的字符串（用于 x === "a" 之后看到的比较等）
    var n = code.length;

    function last(k) { return sig[sig.length - 1 - (k || 0)]; }
    function push(tok) {
      // 字符串后面紧跟比较运算符 => 代码值
      if (tok.t === 'p' && /^(?:===|!==|==|!=)$/.test(tok.v)) {
        var p = last();
        if (p && p.t === 's') p.ref.ctx.compare = true;
      }
      if (tok.t === 'p' && tok.v === ':') {
        // 刚才的字符串若处在 { 或 , 之后，则它是对象的键
        var p1 = last(), p2 = last(1);
        if (p1 && p1.t === 's' && p2 && p2.t === 'p' && (p2.v === '{' || p2.v === ',') && topIsObj()) p1.ref.ctx.kind = 'key';
        if (p1 && p1.t === 'id' && p2 && p2.t === 'p' && (p2.v === '{' || p2.v === ',') && topIsObj()) keyIds.push(p1.v);
      }
      if (tok.t === 'p' && tok.v === ',') {
        var tb = brackets[brackets.length - 1];
        if (tb && tb.ch === '(') tb.arg = (tb.arg || 0) + 1;
      }
      if (tok.t === 'id' && (tok.v === 'in' || tok.v === 'of')) {
        var p3 = last();
        if (p3 && p3.t === 's') p3.ref.ctx.compare = true;
      }
      sig.push(tok);
      if (sig.length > 8) sig.shift();
    }
    function topIsObj() { var b = brackets[brackets.length - 1]; return !!(b && b.ch === '{' && b.isObj); }
    function regexAllowed() {
      var p = last();
      if (!p) return true;
      if (p.t === 'n' || p.t === 's') return false;
      if (p.t === 'id') return !!REGEX_PREV_KW[p.v];
      if (p.t === 'p') return !/^[)\]]$/.test(p.v);
      return true;
    }

    // 计算当前位置的字符串上下文
    function contextHere() {
      var p1 = last(), p2 = last(1), p3 = last(2);
      var ctx = { kind: 'code', key: null, compare: false, search: false, codeFn: null };
      if (p1 && p1.t === 'p' && p1.v === ':' && p2 && (p2.t === 'id' || p2.t === 's' || p2.t === 'n') && p3 && p3.t === 'p' && (p3.v === '{' || p3.v === ',') && topIsObj()) {
        ctx.kind = 'value'; ctx.key = p2.t === 's' ? p2.ref.value : p2.v;
        return ctx;
      }
      var top = brackets[brackets.length - 1];
      if (top && top.ch === '[' && top.key && p1 && p1.t === 'p' && (p1.v === '[' || p1.v === ',')) {
        ctx.kind = 'elem'; ctx.key = top.key; return ctx;
      }
      if (p1 && p1.t === 'p' && /^(?:===|!==|==|!=)$/.test(p1.v)) ctx.compare = true;
      if (p1 && p1.t === 'id' && p1.v === 'case') ctx.compare = true;
      if (p1 && p1.t === 'p' && p1.v === '[' && p2 && (p2.t === 'id' || (p2.t === 'p' && (p2.v === ')' || p2.v === ']')))) ctx.compare = true; // obj["x"]
      // 函数参数：f("x") 或 obj.f(a, "x")
      if (top && top.ch === '(' && top.fn && !(top.arg > 0)) {
        if (SEARCH_FNS[top.fn]) ctx.search = top.fn;
        if (CODE_FNS[top.fn] || SEARCH_FNS[top.fn]) ctx.codeFn = top.fn;
      }
      return ctx;
    }

    function readString(i, q) {
      var j = i + 1;
      while (j < n) {
        var c = code.charCodeAt(j);
        if (c === 92) { j += 2; continue; }      // 反斜杠
        if (c === q.charCodeAt(0)) break;
        if (c === 10 || c === 13) break;          // 未闭合
        j++;
      }
      return j;
    }

    function readTemplate(i) {
      // i 指向 `；返回 {end(闭合反引号位置), parts}
      var parts = [], j = i + 1, qs = j;
      while (j < n) {
        var c = code[j];
        if (c === '\\') { j += 2; continue; }
        if (c === '`') { parts.push({ t: 'q', start: qs, end: j }); return { end: j, parts: parts }; }
        if (c === '$' && code[j + 1] === '{') {
          parts.push({ t: 'q', start: qs, end: j });
          var e = skipExpr(j + 2);
          parts.push({ t: 'e', start: j, end: e + 1 });
          j = e + 1; qs = j; continue;
        }
        j++;
      }
      parts.push({ t: 'q', start: qs, end: n });
      return { end: n, parts: parts };
    }

    // 在 ${ 表达式内递归扫描，返回匹配的 } 位置
    function skipExpr(j) {
      var depth = 0;
      var saveSig = sig; sig = [{ t: 'p', v: '(' }];
      var saveBr = brackets; brackets = [];
      while (j < n) {
        var c = code[j];
        if (c === '}' && depth === 0) { sig = saveSig; brackets = saveBr; return j; }
        var r = step(j);
        if (r.open) depth++;
        if (r.close) depth--;
        j = r.next;
      }
      sig = saveSig; brackets = saveBr;
      return n - 1;
    }

    function step(i) {
      var c = code[i], c2 = code[i + 1];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r') return { next: i + 1 };
      if (c === '/' && c2 === '/') { var e1 = code.indexOf('\n', i); return { next: e1 < 0 ? n : e1 }; }
      if (c === '/' && c2 === '*') { var e2 = code.indexOf('*/', i + 2); return { next: e2 < 0 ? n : e2 + 2 }; }
      if (c === '"' || c === "'") {
        var e3 = readString(i, c);
        var s = { start: base + i + 1, end: base + e3, quote: c, raw: code.slice(i + 1, e3), ctx: contextHere() };
        s.value = unescapeJs(s.raw);
        strings.push(s);
        push({ t: 's', ref: s });
        return { next: e3 + 1 };
      }
      if (c === '`') {
        var ctx = contextHere();
        var tp = { start: base + i + 1, ctx: ctx, parts: null };
        templates.push(tp);
        var r = readTemplate(i);
        tp.end = base + r.end;
        tp.parts = r.parts.map(function (p) { return { t: p.t, start: base + p.start, end: base + p.end }; });
        push({ t: 's', ref: { ctx: ctx, value: null } });
        return { next: r.end + 1 };
      }
      if (c === '/' && regexAllowed()) {
        var j = i + 1, inCls = false;
        while (j < n) {
          var d = code[j];
          if (d === '\\') { j += 2; continue; }
          if (d === '\n') break;
          if (d === '[') inCls = true; else if (d === ']') inCls = false;
          else if (d === '/' && !inCls) break;
          j++;
        }
        var body = code.slice(i + 1, j);
        j++;
        var fl = /^[a-z]*/i.exec(code.slice(j, j + 8))[0];
        j += fl.length;
        regexWords.push.apply(regexWords, regexPieces(body, fl.indexOf('i') >= 0));
        push({ t: 'n', v: 're' });
        return { next: j };
      }
      if (/[A-Za-z_$À-￿]/.test(c)) {
        var m = /^[A-Za-z0-9_$À-￿]+/.exec(code.slice(i, i + 64));
        push({ t: 'id', v: m[0] });
        return { next: i + m[0].length };
      }
      if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(c2))) {
        var m2 = /^(?:0[xob][0-9a-f_]+|[0-9_]*\.?[0-9_]+(?:e[+-]?\d+)?)n?/i.exec(code.slice(i, i + 64));
        push({ t: 'n', v: m2[0] });
        return { next: i + Math.max(1, m2[0].length) };
      }
      if (c === '{' || c === '(' || c === '[') {
        var p1 = last(), p2 = last(1), p3 = last(2), fr = { ch: c };
        if (c === '{') {
          // 对象字面量：前一个 token 是 ( , : = [ ? return => 或位于开头
          fr.isObj = !p1 || (p1.t === 'p' && /^(?:\(|,|:|=|\[|\?|=>|\|\||&&|\?\?|\.\.\.)$/.test(p1.v)) || (p1.t === 'id' && p1.v === 'return');
        } else if (c === '(') {
          if (p1 && p1.t === 'id' && !REGEX_PREV_KW[p1.v] && !/^(?:if|for|while|switch|catch|function)$/.test(p1.v)) fr.fn = p1.v;
        } else if (c === '[') {
          if (p1 && p1.t === 'p' && p1.v === ':' && p2 && (p2.t === 'id' || p2.t === 's') && p3 && p3.t === 'p' && (p3.v === '{' || p3.v === ',')) fr.key = p2.t === 's' ? p2.ref.value : p2.v;
          else { var top = brackets[brackets.length - 1]; if (top && top.ch === '[' && top.key && p1 && p1.t === 'p' && (p1.v === '[' || p1.v === ',')) fr.key = top.key; }
        }
        brackets.push(fr);
        push({ t: 'p', v: c });
        return { next: i + 1, open: c === '{' };
      }
      if (c === '}' || c === ')' || c === ']') {
        brackets.pop();
        push({ t: 'p', v: c });
        return { next: i + 1, close: c === '}' };
      }
      var op = /^(?:===|!==|\*\*=|\.\.\.|=>|==|!=|<=|>=|&&|\|\||\?\?|\?\.|\+\+|--|[-+*\/%&|^]=|[-+*\/%=<>!&|^~?:;,.])/.exec(code.slice(i, i + 4));
      var v = op ? op[0] : c;
      push({ t: 'p', v: v });
      return { next: i + v.length };
    }

    var i = 0;
    while (i < n) i = step(i).next;
    return { strings: strings, templates: templates, regexWords: regexWords, keyIds: keyIds };
  }

  /**
   * 从正则源码提取“文字片段”，返回 [{words:[…], i}]
   *  - 作用于 HTML 的正则（含标签）：标签之间、通配符之间的每段文字都是一条规则（单词也算），
   *    如 /<h1>Calendar<\/h1>/、/\d+ campaigns? suggested[\s\S]*?Decide in Strategy →<\/button>/
   *  - 其他正则（多用于匹配用户输入）：仅取 | 分隔后至少两个词的短语，避免误伤
   * 判定时要求译文单元按顺序包含这些词（可选字母 s? 被忽略）
   */
  function regexPieces(body, ci) {
    var out = [];
    var isHtml = /<\\?\/?[a-zA-Z][^<>]*>/.test(body);
    var s = body
      .replace(/<\\?\/?[a-zA-Z][^<>]*>/g, '\u0000')                                   // 标签
      .replace(/\[\^?[^\]]*\][*+?]*\??|\.[*+]\??|\\[sSdDwW][*+]?\??|\{\d+(?:,\d*)?\}\??/g, function (m) { return /^\\s$|^\\s\+$/.test(m) ? ' ' : '\u0000'; })
      .replace(/(\p{L})\?/gu, '')                                                      // 可选字母
      .replace(/\\[bB]/g, '')
      .replace(/\\(.)/g, '$1');
    s.split(/\u0000/).forEach(function (piece) {
      var alts = isHtml ? [piece] : piece.split('|');
      alts.forEach(function (alt) {
        var words = alt.replace(/[()^$|*+?{}]/g, ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
        if (!words) return;
        words = words.filter(function (w) { return /\p{L}{2,}/u.test(w); });
        if (!words.length) return;
        if (!isHtml && words.length < 2) return;
        if (words.length === 1 && words[0].length < 4) return; // 单个短词（如 of）过于宽泛
        out.push({ words: words, i: ci });
      });
    });
    return out;
  }

  function unescapeJs(raw) {
    if (raw.indexOf('\\') < 0) return raw;
    return raw.replace(/\\(u\{[0-9a-fA-F]+\}|u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[0-7]{1,3}|\r\n|[\s\S])/g, function (m, e) {
      var c = e.charAt(0);
      if (c === 'u') return String.fromCodePoint(parseInt(e.charAt(1) === '{' ? e.slice(2, -1) : e.slice(1), 16));
      if (c === 'x') return String.fromCharCode(parseInt(e.slice(1), 16));
      if (/[0-7]/.test(c)) return e === '0' ? '\0' : String.fromCharCode(parseInt(e, 8));
      if (c === 'n') return '\n'; if (c === 't') return '\t'; if (c === 'r') return '\r';
      if (c === 'b') return '\b'; if (c === 'f') return '\f'; if (c === 'v') return '\v';
      if (c === '\n' || c === '\r') return '';
      return e;
    });
  }

  // 按原字符串的风格重新编码为 JS 字符串内容
  function escapeJs(value, quote, asciiOnly) {
    var out = '';
    for (var i = 0; i < value.length; i++) {
      var ch = value[i], code = value.charCodeAt(i);
      if (ch === '\\') out += '\\\\';
      else if (ch === quote) out += '\\' + quote;
      else if (ch === '\n') out += '\\n';
      else if (ch === '\r') out += '\\r';
      else if (ch === '\t') out += '\\t';
      else if (code === 0x2028) out += '\\u2028';
      else if (code === 0x2029) out += '\\u2029';
      else if (code < 0x20) out += '\\u' + ('000' + code.toString(16)).slice(-4);
      else if (asciiOnly && code > 0x7e) out += '\\u' + ('000' + code.toString(16)).slice(-4);
      else if (ch === '<' && value.slice(i, i + 8).toLowerCase() === '</script') out += '<\\/';
      else out += ch;
      if (ch === '<' && out.slice(-3) === '<\\/') i++;
    }
    return out;
  }
  function escapeTpl(text) { return text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${'); }
  function cookTpl(raw) { return unescapeJs(raw); }

  /* ================================================================ *
   * 第三层：行内分段（把一段可能含标签的文字切成翻译单元）
   * ================================================================ */

  /**
   * 将“扁平文本”（标签原样、${} 已被私用区字符替换）切分为若干翻译片段
   * 返回 [{ items:[{k:'t',s} | {k:'open',raw,name} | {k:'close',raw,name} | {k:'atom',raw}], attrs:[...] }]
   * 每个片段是一段连续的行内内容；块级标签、跳过区域会切断片段
   * attrs: 标签内可翻译属性 [{vs, ve, text}]（相对 flat 的偏移）
   */
  function segmentInline(flat, opts) {
    opts = opts || {};
    var runs = [], cur = null, attrs = [];
    var n = flat.length, i = 0, skipDepth = 0, skipName = null;
    function newRun() { if (!cur) { cur = { items: [], start: i }; } }
    function endRun(at) { if (cur) { cur.end = at; runs.push(cur); cur = null; } }
    function addText(s, a, b) {
      if (skipDepth) return;
      newRun();
      var last = cur.items[cur.items.length - 1];
      if (last && last.k === 't') { last.s += s; last.b = b; } else cur.items.push({ k: 't', s: s, a: a, b: b });
    }
    while (i < n) {
      var lt = flat.indexOf('<', i);
      // 文本中的 ${} 占位
      var textEnd = lt < 0 ? n : lt;
      if (textEnd > i) {
        var seg = flat.slice(i, textEnd), segStart = i, k0 = 0;
        for (var k = 0; k < seg.length; k++) {
          var cc = seg.charCodeAt(k);
          if (cc >= PUA && cc < PUA + 6000) {
            if (k > k0) addText(seg.slice(k0, k), segStart + k0, segStart + k);
            if (!skipDepth) { newRun(); cur.items.push({ k: 'atom', raw: seg[k], a: segStart + k, b: segStart + k + 1 }); }
            k0 = k + 1;
          }
        }
        if (k0 < seg.length) addText(seg.slice(k0), segStart + k0, textEnd);
        i = textEnd;
      }
      if (i >= n) break;
      // 注释
      if (flat.startsWith('<!--', i)) {
        var ce = flat.indexOf('-->', i + 4); ce = ce < 0 ? n : ce + 3;
        if (!skipDepth && cur) cur.items.push({ k: 'atom', raw: flat.slice(i, ce), a: i, b: ce });
        i = ce; continue;
      }
      if (flat[i + 1] === '!' || flat[i + 1] === '?') { // <!doctype> / <![CDATA[ / <?xml
        var de = flat.indexOf('>', i); de = de < 0 ? n : de + 1;
        endRun(i); i = de; continue;
      }
      var tag = parseTag(flat, i, n);
      if (!tag) { addText('<', i, i + 1); i++; continue; }
      var raw = flat.slice(i, tag.end), name = tag.name;

      // 收集可翻译属性
      if (!skipDepth && !tag.closing) {
        for (var a = 0; a < tag.attrs.length; a++) {
          var at = tag.attrs[a];
          if (at.vStart === undefined) continue;
          var isMetaContent = name === 'meta' && at.name === 'content' && META_NAMES.test(attrVal(flat, tag, 'name') || attrVal(flat, tag, 'property') || '');
          if (TEXT_ATTRS[at.name] || isMetaContent) {
            var vtext = flat.slice(at.vStart, at.vEnd);
            if (!/[-]/.test(vtext)) attrs.push({ vs: at.vStart, ve: at.vEnd, text: vtext, quote: at.quote });
          }
        }
      }

      if (skipDepth) {
        if (!tag.closing && name === skipName && !VOID[name] && !tag.selfClose) skipDepth++;
        else if (tag.closing && name === skipName) skipDepth--;
        i = tag.end; continue;
      }
      if (!tag.closing && (SKIP_CONTENT[name] || isNoTranslate(flat, tag)) && !VOID[name] && !tag.selfClose) {
        // 不翻译的元素整体作为原子（若处在片段中）或切断片段
        if (INLINE_PAIR[name] || name === 'code' || name === 'kbd' || name === 'samp' || name === 'var' || name === 'svg' || name === 'math') {
          var close = findClose(flat, tag.end, name);
          if (close >= 0) {
            newRun(); cur.items.push({ k: 'atom', raw: flat.slice(i, close), a: i, b: close });
            i = close; continue;
          }
        }
        endRun(i); skipDepth = 1; skipName = name; i = tag.end; continue;
      }
      if (INLINE_PAIR[name] && !tag.selfClose) {
        newRun(); cur.items.push({ k: tag.closing ? 'close' : 'open', raw: raw, name: name, a: i, b: tag.end });
      } else if (INLINE_ATOM[name] || (opts.inlineAll && !tag.closing)) {
        newRun(); cur.items.push({ k: 'atom', raw: raw, a: i, b: tag.end });
      } else {
        endRun(i); // 块级 / 未知标签：切断
      }
      i = tag.end;
    }
    endRun(n);
    return { runs: runs, attrs: attrs };
  }

  function findClose(s, from, name) {
    var re = new RegExp('<(/?)' + name + '\\b[^>]*>', 'gi'), depth = 1, m;
    re.lastIndex = from;
    while ((m = re.exec(s))) {
      if (m[1]) { if (--depth === 0) return m.index + m[0].length; } else depth++;
    }
    return -1;
  }

  /**
   * 把一个行内片段转成翻译单元：去掉首尾空白（保留原样），配对标签，生成标签化 HTML
   * textFn(itemText) => 发送给引擎的文字（已转义为 HTML 文本）
   * 返回 null 表示没有需要翻译的文字
   */
  function buildUnit(items, cookText) {
    // 去掉首尾的纯空白文本与原子（它们原样保留在单元之外）
    var lo = 0, hi = items.length - 1;
    while (lo <= hi && isEdge(items[lo])) lo++;
    while (hi >= lo && isEdge(items[hi])) hi--;
    if (lo > hi) return null;
    // 未配对的开 / 闭标签降级为原子；首尾若是“包裹整段”的配对标签，保留在单元内即可
    var core = items.slice(lo, hi + 1);
    var stack = [], pairOf = {};
    for (var k = 0; k < core.length; k++) {
      var it = core[k];
      if (it.k === 'open') stack.push(k);
      else if (it.k === 'close') {
        for (var s = stack.length - 1; s >= 0; s--) {
          if (core[stack[s]].name === it.name) { pairOf[stack[s]] = k; pairOf[k] = stack[s]; stack.length = s; break; }
        }
      }
    }
    // 首部 / 尾部空白文字分离
    var leadWs = '', tailWs = '';
    var first = core[0], lastIt = core[core.length - 1];
    var tokens = [], html = '', plain = '', idOf = {};
    for (var q = 0; q < core.length; q++) {
      var item = core[q];
      if (item.k === 't') {
        var txt = item.s;
        if (q === 0) { var lm = /^\s*/.exec(txt)[0]; leadWs = lm; txt = txt.slice(lm.length); }
        if (q === core.length - 1) { var tm = /\s*$/.exec(txt)[0]; tailWs = tm; txt = txt.slice(0, txt.length - tm.length); }
        var cooked = cookText(txt);
        html += cooked.wire; plain += cooked.plain;
      } else if ((item.k === 'open' || item.k === 'close') && pairOf[q] !== undefined) {
        if (item.k === 'open') {
          tokens.push({ t: 'p', open: item.raw, close: core[pairOf[q]].raw, kind: 'html' });
          idOf[q] = tokens.length - 1;
          html += '<t' + idOf[q] + '>';
        } else {
          html += '</t' + idOf[pairOf[q]] + '>';
        }
      } else {
        tokens.push({ t: 'a', text: '', raw: item.raw });
        html += '<x' + (tokens.length - 1) + '/>';
        plain += ' ';
      }
    }
    if (!hasWords(plain)) return null;
    return { html: html, tokens: tokens, plain: plain, leadWs: leadWs, tailWs: tailWs, lo: lo, hi: hi, core: core };
  }
  function isEdge(it) { return it.k === 't' ? !/\S/.test(it.s) : false; }

  /* ================================================================ *
   * 第四层：译文还原
   * ================================================================ */

  // 把引擎返回的标签化 HTML 还原为：[{text} | {tok:id, close?}] 序列（容错：丢失的原子补到末尾）
  function parseTranslated(html, tokens) {
    var re = /<\s*(\/?)\s*([tx])\s*(\d+)\s*(\/?)\s*>|<br\s*\/?>/gi;
    var out = [], used = {}, last = 0, m, open = [];
    while ((m = re.exec(html))) {
      if (m.index > last) out.push({ text: html.slice(last, m.index) });
      last = re.lastIndex;
      if (!m[2]) { out.push({ text: ' ' }); continue; }
      var id = +m[3], tk = tokens[id];
      if (!tk) continue;
      if (tk.t === 'a') { if (!used[id]) { used[id] = 1; out.push({ tok: id }); } continue; }
      if (m[1]) {
        var ix = open.lastIndexOf(id);
        if (ix >= 0) { open.splice(ix, 1); out.push({ tok: id, close: true }); }
        continue;
      }
      if (used[id]) continue;
      used[id] = 1; open.push(id);
      out.push({ tok: id });
      if (m[4]) { open.pop(); out.push({ tok: id, close: true }); }
    }
    if (last < html.length) out.push({ text: html.slice(last) });
    while (open.length) out.push({ tok: open.pop(), close: true });
    for (var i = 0; i < tokens.length; i++) {
      if (used[i]) continue;
      if (tokens[i].t === 'a') { out.push({ text: ' ' }, { tok: i }); }
    }
    return out;
  }

  // 统计原文中被实体编码的字符，译文中同样编码
  function entityStyle(rawTexts) {
    var st = { amp: false, chars: {} };
    rawTexts.forEach(function (t) {
      var re = /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, m;
      while ((m = re.exec(t))) {
        var ch = decodeEntities(m[0]);
        if (ch === '&') st.amp = true;
        else if (ch !== m[0] && !st.chars[ch]) st.chars[ch] = m[0];
      }
    });
    return st;
  }
  function encodeHtmlText(s, st, isHtml) {
    if (!isHtml) return s;
    var out = s.replace(/&(?=#?\w+;)/g, '&amp;');
    if (st.amp) out = out.replace(/&(?!amp;|#?\w+;)/g, '&amp;');
    out = out.replace(/</g, '&lt;');
    for (var ch in st.chars) if (ch !== '<') out = out.split(ch).join(st.chars[ch]);
    return out;
  }

  /* ================================================================ *
   * 主流程：扫描文件，产出翻译单元
   * ================================================================ */

  /**
   * @param {string} src  整个 HTML 文件内容
   * @returns {{units, groups, stats, apply}}
   *   units:  [{id, cat, key, html, tokens, plain, render(translatedHtml)=>string, range:[a,b], parent?}]
   *   groups: {page:{count,chars}, attr:{…}, ui:{…}, data:{key:{count,chars,avgWords,prose,sample,auto}}}
   */
  function scan(src) {
    var units = [];
    var codeLits = [];     // 代码值（比较 / 键 / 函数参数等）
    var searchLits = [];   // 代码中用于搜索的片段
    var regexWords = [];
    var jsBlocks = [];     // {start,end}

    /* ---------- 1. 页面 HTML ---------- */
    var pageFlatParts = [];
    var i = 0, n = src.length;
    var segStart = 0;
    // 找出所有 <script>/<style>/<textarea> 区块；其余作为页面 HTML 交给行内分段
    var rawRe = /<(script|style|textarea|title)\b/gi, m;
    var pageRanges = [], cursor = 0;
    while ((m = rawRe.exec(src))) {
      if (m.index < cursor) continue;
      // 跳过注释内部
      var cmt = src.lastIndexOf('<!--', m.index);
      if (cmt >= cursor && src.indexOf('-->', cmt) > m.index) { rawRe.lastIndex = src.indexOf('-->', cmt) + 3; continue; }
      var tag = parseTag(src, m.index, Math.min(n, m.index + 4000));
      if (!tag) continue;
      var name = tag.name;
      var closeIdx = src.toLowerCase().indexOf('</' + name, tag.end);
      if (closeIdx < 0) closeIdx = n;
      var closeEnd = src.indexOf('>', closeIdx); closeEnd = closeEnd < 0 ? n : closeEnd + 1;
      pageRanges.push([cursor, tag.end]);
      if (name === 'script') {
        var type = (attrVal(src, tag, 'type') || '').toLowerCase();
        var body = src.slice(tag.end, closeIdx);
        if (/json/.test(type) || !type || /javascript|ecmascript|module|babel|jsx/.test(type) || (/text\/plain|template/.test(type) && /\b(?:const|let|var|function|=>|window\.|document\.)/.test(body.slice(0, 5000)))) {
          jsBlocks.push({ start: tag.end, end: closeIdx });
        }
      } else if (name === 'title' || name === 'textarea') {
        // RCDATA：整体作为一段文字
        if (name === 'title') pageRanges.push([tag.end, closeIdx]);
      }
      pageRanges.push([closeIdx, closeEnd]);
      cursor = closeEnd;
      rawRe.lastIndex = closeEnd;
    }
    pageRanges.push([cursor, n]);

    // 页面 HTML：把各段（不含脚本 / 样式内容）分别分段
    pageRanges.forEach(function (r) {
      if (r[1] <= r[0]) return;
      var flat = src.slice(r[0], r[1]);
      var seg = segmentInline(flat);
      seg.runs.forEach(function (run) { addRunUnit(run, 'page', null, 'html', r[0], flat, null); });
      seg.attrs.forEach(function (at) { addAttrUnit(at, r[0], 'html'); });
    });

    /* ---------- 2. 脚本 ---------- */
    var jsStrings = [], jsTemplates = [];
    jsBlocks.forEach(function (b) {
      var res = scanJs(src.slice(b.start, b.end), b.start);
      jsStrings.push.apply(jsStrings, res.strings);
      jsTemplates.push.apply(jsTemplates, res.templates);
      regexWords.push.apply(regexWords, res.regexWords);
      codeLits.push.apply(codeLits, res.keyIds);
    });

    // 2.1 收集代码值
    jsStrings.forEach(function (s) {
      var c = s.ctx;
      if (c.kind === 'key' || c.compare || c.codeFn) codeLits.push(s.value);
      if (c.search) searchLits.push({ v: s.value, fn: c.search });
    });
    jsTemplates.forEach(function (t) {
      var c = t.ctx;
      if (c.compare || c.codeFn) {
        // 模板作为代码值：取其静态文字
        t.parts.forEach(function (p) { if (p.t === 'q') codeLits.push(cookTpl(src.slice(p.start, p.end))); });
      }
      if (c.search) t.parts.forEach(function (p) { if (p.t === 'q') searchLits.push({ v: cookTpl(src.slice(p.start, p.end)), fn: c.search }); });
    });
    // 2.2 数据字段
    jsStrings.forEach(function (s) {
      var c = s.ctx;
      if (c.kind === 'key' || c.compare || c.codeFn) return;
      var v = s.value;
      if (!v || v.length < 2 || v.length > 20000) return;
      if (v.length > 2000 && !/\s/.test(v.slice(0, 2000))) return; // base64 等
      var isData = c.kind === 'value' || c.kind === 'elem';
      var htmlish = /<[a-zA-Z\/!][^>]*>|&(?:#\d+|#x[0-9a-f]+|[a-z]+\d*);/i.test(v);
      if (!isData && !htmlish && !isUiSentence(v)) return;
      var before = units.length;
      addStringUnits(s, isData ? 'data' : 'ui', isData ? String(c.key) : null, htmlish);
      s.used = units.length > before;
    });

    // 2.3 模板字符串
    jsTemplates.forEach(function (t) {
      var c = t.ctx;
      if (c.compare || c.codeFn) return;
      var before = units.length;
      addTemplateUnits(t);
      t.used = units.length > before;
    });

    // 2.4 代码位置上、未被识别为文案的字符串（如 FILTERS = ["All", "Published"]）也视为代码值：
    //     与之相同的数据不翻译，以免 a.s === FILTERS[i] 之类的比较失效
    jsStrings.forEach(function (s) {
      if (s.ctx.kind === 'code' && !s.used && s.value && s.value.length < 200) codeLits.push(s.value);
    });
    jsTemplates.forEach(function (t) {
      if (t.used || t.ctx.compare || t.ctx.codeFn) return;
      if (t.parts.length === 1) { var v = cookTpl(src.slice(t.parts[0].start, t.parts[0].end)); if (v.length < 200 && !/</.test(v)) codeLits.push(v); }
    });

    var codeSet = new Set(codeLits.map(function (v) { return normText(plainOf(v)); }).filter(Boolean));
    var codeHay = '\u0000' + codeLits.map(function (v) { return normText(plainOf(v)); }).filter(function (v) { return v.length >= 3; }).join('\u0000') + '\u0000';
    // 搜索规则：startsWith/endsWith 按前后缀匹配；其他搜索函数仅对“短语”（≥2 词或 ≥12 字符）做包含匹配
    var rules = [];
    searchLits.forEach(function (x) {
      var v = normText(plainOf(x.v));
      if (!v || v.length < 3 || !/\p{L}/u.test(v)) return;
      if (x.fn === 'startsWith') rules.push({ term: v, test: function (t) { return t.indexOf(v) === 0; } });
      else if (x.fn === 'endsWith') rules.push({ term: v, test: function (t) { return t.slice(-v.length) === v; } });
      else if (/\s/.test(v) || v.length >= 12) rules.push({ term: v, test: function (t) { return t.indexOf(v) >= 0; } });
    });
    // 正则：按“有序词序列”匹配（见 regexPieces）
    regexWords.forEach(function (x) {
      var words = x.i ? x.words.map(function (w) { return w.toLowerCase(); }) : x.words;
      rules.push({ term: x.words.join(' '), test: function (t) {
        if (x.i) t = t.toLowerCase();
        var pos = 0;
        for (var q = 0; q < words.length; q++) { pos = t.indexOf(words[q], pos); if (pos < 0) return false; pos += words[q].length; }
        return true;
      } });
    });


    /* ---------- 3. 安全过滤 ---------- */
    var skipped = { code: 0, search: 0 };
    units.forEach(function (u) {
      var norm = normText(u.plain);
      if (!norm) { u.blocked = 'empty'; return; }
      if (codeSet.has(norm) || (norm.length >= 4 && codeHay.indexOf(norm) >= 0)) { u.blocked = 'code'; skipped.code++; return; }
      for (var k = 0; k < rules.length; k++) {
        if (rules[k].test(norm)) { u.blocked = 'search'; u.blockedBy = rules[k].term; skipped.search++; return; }
      }
    });

    /* ---------- 4. 分组统计 ---------- */
    var groups = { page: { count: 0, chars: 0 }, attr: { count: 0, chars: 0 }, ui: { count: 0, chars: 0 }, data: {} };
    units.forEach(function (u) {
      if (u.blocked) return;
      if (u.cat === 'data') {
        var g = groups.data[u.key] || (groups.data[u.key] = { key: u.key, count: 0, chars: 0, words: 0, prose: 0, samples: [] });
        g.count++; g.chars += u.plain.length;
        var wc = wordCount(u.plain) + (CJK_RE.test(u.plain) ? Math.ceil(u.plain.length / 4) : 0);
        g.words += wc;
        if (isProse(u.plain)) g.prose++;
        if (g.samples.length < 3 && g.samples.indexOf(u.plain.trim()) < 0) g.samples.push(u.plain.trim());
      } else {
        groups[u.cat].count++; groups[u.cat].chars += u.plain.length;
      }
    });
    Object.keys(groups.data).forEach(function (k) {
      var g = groups.data[k];
      g.avgWords = g.words / g.count;
      g.proseShare = g.prose / g.count;
      g.auto = g.proseShare >= 0.6 && g.avgWords >= 3.5 && !CODE_KEY_RE.test(k);
      g.level = g.auto ? 'text' : (g.proseShare >= 0.5 && !CODE_KEY_RE.test(k) ? 'short' : 'other');
    });

    return {
      units: units,
      groups: groups,
      skipped: skipped,
      stats: { size: src.length, jsBlocks: jsBlocks.length, strings: jsStrings.length, templates: jsTemplates.length },
      build: function (translations, selection) { return build(src, units, translations, selection); }
    };

    /* ---------- 内部：生成单元 ---------- */

    function cookHtmlText(txt) { return { wire: txt, plain: decodeEntities(txt) }; }

    // 页面 / 模板中的一个行内片段
    // mode: 'html'（页面）| 'tpl'（模板，flat 中的私用区字符对应 tplExprs）
    function addRunUnit(run, cat, key, mode, offset, flat, tplCtx) {
      var u0 = buildUnit(run.items, mode === 'tpl'
        ? function (t) { var c = cookTpl(t); return { wire: c, plain: decodeEntities(c) }; }
        : cookHtmlText);
      if (!u0) return;
      var lo = u0.core[0], hi = u0.core[u0.core.length - 1];
      var a = lo.a + u0.leadWs.length, b = hi.b - u0.tailWs.length;
      var rawTexts = u0.core.filter(function (it) { return it.k === 't'; }).map(function (it) { return it.s; });
      var st = entityStyle(rawTexts);
      var unit = {
        id: units.length, cat: cat, key: key, html: u0.html, tokens: u0.tokens, plain: u0.plain,
        range: [offset + a, offset + b], mode: mode,
        render: function (tr, renderAtom) {
          var seq = parseTranslated(tr, u0.tokens), out = '';
          seq.forEach(function (p) {
            if (p.text !== undefined) {
              var t = encodeHtmlText(decodeEntities(p.text), st, true);
              out += mode === 'tpl' ? escapeTpl(t) : t;
            } else {
              var tk = u0.tokens[p.tok];
              var raw = tk.t === 'a' ? tk.raw : (p.close ? tk.close : tk.open);
              out += renderAtom(expandFlat(raw, tplCtx, offset));
            }
          });
          return out;
        }
      };
      units.push(unit);
    }

    // 把 flat 中的私用区字符还原为原文件区间
    function expandFlat(raw, tplCtx, offset) {
      if (!tplCtx) return { text: raw };
      var segs = [], k0 = 0;
      for (var k = 0; k < raw.length; k++) {
        var cc = raw.charCodeAt(k);
        if (cc >= PUA && cc < PUA + 6000) {
          if (k > k0) segs.push(raw.slice(k0, k));
          segs.push({ range: tplCtx.exprs[cc - PUA] });
          k0 = k + 1;
        }
      }
      if (k0 < raw.length) segs.push(raw.slice(k0));
      return { segs: segs };
    }

    function addAttrUnit(at, offset, mode) {
      var raw = at.text;
      var plain = decodeEntities(raw);
      if (!hasWords(plain) || looksLikeCode(plain)) return;
      var st = entityStyle([raw]);
      units.push({
        id: units.length, cat: 'attr', key: null, html: escWire(plain), tokens: [], plain: plain,
        range: [offset + at.vs, offset + at.ve], mode: mode,
        render: function (tr) {
          var t = decodeEntities(tr.replace(/<[^>]*>/g, ''));
          var q = at.quote || '"';
          t = t.replace(/&/g, '&amp;');
          if (q === '"' || !at.quote) t = t.replace(/"/g, '&quot;');
          if (q === "'") t = t.replace(/'/g, '&#39;');
          if (!at.quote) t = t.replace(/\s/g, '&#32;');
          for (var ch in st.chars) if (ch !== '"' && ch !== "'") t = t.split(ch).join(st.chars[ch]);
          return mode === 'tpl' ? escapeTpl(t) : t;
        }
      });
    }

    // JS 字符串：整体是一个单元（纯文字），或含 HTML 时按片段切分（片段之外的标签保持原样）
    function addStringUnits(s, cat, key, htmlish) {
      var v = s.value;
      var asciiOnly = /\\u[0-9a-fA-F]{4}/.test(s.raw) && !/[^\x00-\x7e]/.test(s.raw);
      if (!htmlish) {
        if (cat === 'ui' && looksLikeCode(v)) return;
        if (cat === 'data' && (looksLikeCode(v) || !hasWords(v))) return;
        // 首尾空白保留
        var lm = /^\s*/.exec(v)[0], tm = /\s*$/.exec(v)[0];
        var core = v.slice(lm.length, v.length - tm.length);
        units.push({
          id: units.length, cat: cat, key: key, html: escWire(core), tokens: [], plain: core,
          range: [s.start, s.end], mode: 'js',
          render: function (tr) {
            var t = decodeEntities(tr.replace(/<[^>]*>/g, ''));
            return escapeJs(lm + t + tm, s.quote, asciiOnly);
          }
        });
        return;
      }
      // 含 HTML：对值做行内分段；整个字符串作为一个“父单元”，其渲染由各片段拼成
      var seg = segmentInline(v);
      var parts = [];
      seg.runs.forEach(function (run) {
        var u0 = buildUnit(run.items, cookHtmlText);
        if (!u0) return;
        var a = u0.core[0].a + u0.leadWs.length, b = u0.core[u0.core.length - 1].b - u0.tailWs.length;
        var st = entityStyle(u0.core.filter(function (it) { return it.k === 't'; }).map(function (it) { return it.s; }));
        parts.push({ a: a, b: b, u0: u0, st: st });
      });
      seg.attrs.forEach(function (at) {
        var plain = decodeEntities(at.text);
        if (!hasWords(plain) || looksLikeCode(plain)) return;
        parts.push({ a: at.vs, b: at.ve, attr: at, plain: plain });
      });
      if (!parts.length) return;
      parts.sort(function (x, y) { return x.a - y.a; });
      var sub = parts.map(function (p) {
        var unit = {
          id: units.length, cat: p.attr ? 'attr' : cat, key: key, mode: 'js-part', parentRange: [s.start, s.end],
          html: p.attr ? escWire(p.plain) : p.u0.html, tokens: p.attr ? [] : p.u0.tokens, plain: p.attr ? p.plain : p.u0.plain,
          piece: p
        };
        units.push(unit);
        return unit;
      });
      // 父级：负责把片段拼回整个字符串
      units.push({
        id: units.length, cat: '_parent', key: key, children: sub, range: [s.start, s.end], mode: 'js-parent', plain: '',
        renderParent: function (getTr) {
          var out = '', pos = 0;
          sub.forEach(function (u) {
            var p = u.piece;
            out += v.slice(pos, p.a);
            var tr = getTr(u);
            if (tr === undefined) out += v.slice(p.a, p.b);
            else if (p.attr) {
              var t = decodeEntities(tr.replace(/<[^>]*>/g, '')).replace(/&/g, '&amp;');
              t = p.attr.quote === "'" ? t.replace(/'/g, '&#39;') : t.replace(/"/g, '&quot;');
              out += t;
            } else {
              var seq = parseTranslated(tr, p.u0.tokens);
              seq.forEach(function (q) {
                if (q.text !== undefined) out += encodeHtmlText(decodeEntities(q.text), p.st, true);
                else { var tk = p.u0.tokens[q.tok]; out += tk.t === 'a' ? tk.raw : (q.close ? tk.close : tk.open); }
              });
            }
            pos = p.b;
          });
          out += v.slice(pos);
          return escapeJs(out, s.quote, asciiOnly);
        }
      });
    }

    function addTemplateUnits(t) {
      // 扁平化：表达式 -> 私用区字符
      var flat = '', exprs = [], offs = []; // offs: flat 下标 -> 文件偏移 （分段记录）
      var map = [];
      t.parts.forEach(function (p) {
        if (p.t === 'q') { map.push({ f: flat.length, s: p.start, len: p.end - p.start }); flat += src.slice(p.start, p.end); }
        else { map.push({ f: flat.length, s: p.start, len: 1, expr: true }); exprs.push([p.start, p.end]); flat += String.fromCharCode(PUA + exprs.length - 1); }
      });
      if (exprs.length >= 6000) return;
      var hasTag = /<[a-zA-Z\/][^>]*>/.test(flat);
      var tplCtx = { exprs: exprs };
      function toFile(fi) {
        for (var k = map.length - 1; k >= 0; k--) {
          if (fi >= map[k].f) return map[k].expr ? (fi === map[k].f ? exprs[flat.charCodeAt(fi) - PUA][0] : exprs[flat.charCodeAt(map[k].f) - PUA][1]) : map[k].s + (fi - map[k].f);
        }
        return t.start;
      }
      if (!hasTag) {
        var cooked = cookTpl(flat.replace(/[-]/g, ' '));
        if (!isUiSentence(cooked) || looksLikeCode(cooked)) return;
        if (/[<>{};=]/.test(cooked)) return;
      }
      var seg = segmentInline(flat);
      seg.runs.forEach(function (run) {
        var u0 = buildUnit(run.items, function (tx) { var c = cookTpl(tx); return { wire: escapeIfPlain(c, hasTag), plain: decodeEntities(c) }; });
        if (!u0) return;
        var lo = u0.core[0], hi = u0.core[u0.core.length - 1];
        var fa = toFile(lo.a + u0.leadWs.length), fb = toFile(hi.b - u0.tailWs.length);
        // 片段跨越表达式时 toFile 需要映射到表达式边界
        if (hi.k === 'atom' && hi.raw.length === 1 && hi.raw.charCodeAt(0) >= PUA) fb = exprs[hi.raw.charCodeAt(0) - PUA][1];
        if (lo.k === 'atom' && lo.raw.length === 1 && lo.raw.charCodeAt(0) >= PUA) fa = exprs[lo.raw.charCodeAt(0) - PUA][0];
        var st = entityStyle(u0.core.filter(function (it) { return it.k === 't'; }).map(function (it) { return it.s; }));
        units.push({
          id: units.length, cat: 'ui', key: null, html: u0.html, tokens: u0.tokens, plain: u0.plain,
          range: [fa, fb], mode: 'tpl',
          render: function (tr, renderAtom) {
            var seq = parseTranslated(tr, u0.tokens), out = '';
            seq.forEach(function (p) {
              if (p.text !== undefined) out += escapeTpl(encodeHtmlText(decodeEntities(p.text), st, hasTag));
              else {
                var tk = u0.tokens[p.tok];
                var raw = tk.t === 'a' ? tk.raw : (p.close ? tk.close : tk.open);
                out += renderAtom(expandFlat(raw, tplCtx));
              }
            });
            return out;
          }
        });
      });
      if (hasTag) seg.attrs.forEach(function (at) {
        var plain = decodeEntities(cookTpl(at.text));
        if (!hasWords(plain) || looksLikeCode(plain)) return;
        var fa = toFile(at.vs), fb = toFile(at.ve);
        units.push({
          id: units.length, cat: 'attr', key: null, html: escWire(plain), tokens: [], plain: plain, range: [fa, fb], mode: 'tpl',
          render: function (tr) {
            var x = decodeEntities(tr.replace(/<[^>]*>/g, '')).replace(/&/g, '&amp;');
            x = at.quote === "'" ? x.replace(/'/g, '&#39;') : x.replace(/"/g, '&quot;');
            return escapeTpl(x);
          }
        });
      });
    }
  }

  function escapeIfPlain(c, hasTag) { return hasTag ? c : escWire(c); }

  var CODE_KEY_RE = /^(?:id|ids|key|keys|path|paths|url|urls|href|src|img|image|icon|type|kind|class|cls|c|color|colour|route|slug|code|lang|locale|date|time|ts|pub|mod|on|at|ref|refs|sku|handle|tag|tags|var|css|style|font|file|ext|mime|status|state|mode|level|lvl|tone|theme)$/i;

  function normText(s) { return String(s || '').replace(/\s+/g, ' ').trim(); }
  function isProse(s) { return (wordCount(s) >= 2 && /\s/.test(s.trim())) || (CJK_RE.test(s) && s.trim().length >= 2); }
  function isUiSentence(s) {
    var t = s.trim();
    if (!/\s/.test(t) && !CJK_RE.test(t)) return false;
    var w = wordCount(t);
    if (CJK_RE.test(t)) return t.length >= 4 && !looksLikeCode(t);
    return (w >= 4 || (w >= 3 && /[.?!…:]$/.test(t))) && !looksLikeCode(t) && /^[\p{Lu}\p{N}"“'‘(¿¡]/u.test(t);
  }

  /* ================================================================ *
   * 生成译文文件：只替换选中单元的区间
   * ================================================================ */

  /**
   * @param translations  Map/obj: unit.id -> 译文 HTML（标签化）
   * @param selection     function(unit) => boolean
   */
  function build(src, units, translations, selection) {
    var getTr = function (u) {
      if (u.blocked || !selection(u)) return undefined;
      return translations[u.id];
    };
    // 1) 生成每个单元的替换文本（内层优先，外层原子中嵌套的替换会被展开）
    var reps = [];
    units.forEach(function (u) {
      if (u.mode === 'js-part') return;
      if (u.mode === 'js-parent') {
        var any = u.children.some(function (c) { return getTr(c) !== undefined; });
        if (any) reps.push({ a: u.range[0], b: u.range[1], u: u, parent: true });
        return;
      }
      if (getTr(u) !== undefined) reps.push({ a: u.range[0], b: u.range[1], u: u });
    });
    reps.sort(function (x, y) { return (x.b - x.a) - (y.b - y.a) || x.a - y.a; });
    var done = []; // 已渲染的替换，按长度升序
    function applyIn(a, b) {
      // 原文 [a,b) 中，套用已渲染的、完全落在其中的最外层替换
      var inside = done.filter(function (r) { return r.a >= a && r.b <= b; });
      inside = inside.filter(function (r) { return !inside.some(function (o) { return o !== r && o.a <= r.a && o.b >= r.b && (o.b - o.a) > (r.b - r.a); }); });
      inside.sort(function (x, y) { return x.a - y.a; });
      var out = '', pos = a;
      inside.forEach(function (r) { if (r.a < pos) return; out += src.slice(pos, r.a) + r.text; pos = r.b; });
      return out + src.slice(pos, b);
    }
    function renderAtom(x) {
      if (x.text !== undefined) return x.text;
      return x.segs.map(function (sg) { return typeof sg === 'string' ? sg : applyIn(sg.range[0], sg.range[1]); }).join('');
    }
    reps.forEach(function (r) {
      try {
        r.text = r.parent ? r.u.renderParent(getTr) : r.u.render(getTr(r.u), renderAtom);
        done.push(r);
      } catch (e) { /* 渲染失败：保留原文 */ }
    });
    // 2) 只应用最外层替换
    var top = done.slice().sort(function (x, y) { return x.a - y.a || (y.b - y.a) - (x.b - x.a); });
    var out = '', pos = 0, count = 0;
    top.forEach(function (r) {
      if (r.a < pos) return; // 被外层覆盖（其内容已通过 renderAtom 展开）
      out += src.slice(pos, r.a) + r.text; pos = r.b; count++;
    });
    out += src.slice(pos);
    return { text: out, replaced: count };
  }

  /* ================================================================ *
   * 建议“保留原文”的词：品牌、产品、公司等专有名词
   *   - 句中位置（非句首）以大写字母开头；
   *   - 全文从未以小写形式单独出现；
   *   - 排除月份、星期、语言名等常见专有名词与全大写缩写
   * ================================================================ */
  var COMMON_PROPER = /^(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday|Mon|Tue|Wed|Thu|Fri|Sat|Sun|English|Spanish|French|German|Chinese|Japanese|Korean|Italian|Portuguese|Russian|Arabic|American|European|Asian|Christmas|Easter|I|OK|Mr|Mrs|Ms|Dr|St)$/;
  // items: [{text, ctx}]（ctx 为字段名 / 类别，用于要求词语出现在多个不同位置）
  function suggestTerms(items, limit) {
    var caps = new Map(), lower = new Map();
    var lowRe = /[\p{L}][\p{L}\p{N}’']*/gu;
    var re = /[\p{L}][\p{L}\p{N}’'&-]*/gu;
    items.forEach(function (it) {
      var t = typeof it === 'string' ? it : it.text, ctx = typeof it === 'string' ? '' : it.ctx;
      var allLower = !/\p{Lu}/u.test(t); // 全小写文本（如搜索关键词）不作为“小写用法”的证据
      var m;
      // 小写用法：忽略引号中的搜索词（“garnier 53”）与路径 / 网址中的片段
      if (!allLower) {
        var t2 = t.replace(/“[^”]*”|"[^"]*"|\S*[\/_.@]\S*/g, ' ');
        lowRe.lastIndex = 0;
        while ((m = lowRe.exec(t2))) {
          var lw = m[0];
          if (lw.charAt(0) === lw.charAt(0).toLowerCase() && lw.charAt(0) !== lw.charAt(0).toUpperCase()) lower.set(lw, (lower.get(lw) || 0) + 1);
        }
      }
      re.lastIndex = 0;
      while ((m = re.exec(t))) {
        var w = m[0].replace(/[’'-]+$/, '').replace(/[’']s$/, '');
        if (w.length < 3) continue;
        var c = w.charAt(0);
        if (c !== c.toUpperCase() || c === c.toLowerCase()) continue;
        if (w === w.toUpperCase()) continue; // 全大写缩写
        var before = t.slice(0, m.index).replace(/\s+$/, '');
        var sentenceStart = !before || /[.!?:;。！？：“"(\[\-–—•·|>]$/.test(before);
        var e = caps.get(w) || { w: w, n: 0, mid: 0, ctx: new Set() };
        e.n++; if (!sentenceStart) e.mid++;
        e.ctx.add(ctx);
        caps.set(w, e);
      }
    });
    var out = [];
    caps.forEach(function (e) {
      // 小写形式常见（超过大写次数的 15%）说明是普通词，如 Edition / edition
      if (e.mid < 2 || (lower.get(e.w.toLowerCase()) || 0) > e.n * 0.15 || COMMON_PROPER.test(e.w)) return;
      if (e.ctx.size < 3 && items.length > 50) return; // 只出现在少数字段里的（如颜色名、版本名）多为产品名的一部分
      out.push(e);
    });
    out.sort(function (a, b) { return (b.ctx.size - a.ctx.size) || (b.n - a.n); });
    return out.slice(0, limit || 12).map(function (e) { return { term: e.w, count: e.n }; });
  }

  var api = { suggestTerms: suggestTerms, scan: scan, scanJs: scanJs, segmentInline: segmentInline, escapeJs: escapeJs, unescapeJs: unescapeJs, decodeEntities: decodeEntities, looksLikeCode: looksLikeCode };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.HtmlEngine = api;
})(typeof self !== 'undefined' ? self : this);
