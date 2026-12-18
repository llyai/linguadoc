/*!
 * md-engine.js — Markdown 结构保持型分段 / 还原引擎
 *
 * 思路：
 *  1. 按块级结构拆分文档（标题、列表、引用、表格、段落……），代码块 / 公式 / 链接定义 / 分隔线等原样保留；
 *  2. 每个可翻译单元的行内 Markdown 被转换为极简 HTML：
 *       - 不可翻译的原子（行内代码、URL、HTML 标签、转义符、公式、图片……） => <xN/>
 *       - 成对标记（加粗、斜体、删除线、链接……）                         => <tN>…</tN>
 *     这种“无属性标签”在谷歌 / 必应翻译中都能被完整保留，同时其中的文字仍可被正常翻译；
 *  3. 译文返回后再把标签还原成原始 Markdown 语法，并按原有块结构拼回文档。
 */
(function (root) {
  'use strict';

  var CJK_RE = /[⺀-⿟぀-ヿ㄀-ㄯ㐀-䶿一-鿿豈-﫿가-힯＀-￯]/;
  var LETTER_RE = /\p{L}/u;
  var ALNUM_RE = /[\p{L}\p{N}]/u;
  var SPACE_RE = /\s/;
  var ASCII_PUNCT_RE = /[!-\/:-@\[-`{-~]/;
  var BREAK = ''; // 段内硬换行占位符

  var MAX_UNIT_CHARS = 2400; // 单个翻译单元（段落）超过该长度时按句子切分

  function isCJK(ch) { return !!ch && CJK_RE.test(ch); }
  function encodeText(s) { return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  var NAMED_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
  function decodeEntities(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d*);/gi, function (m, e) {
      var k = e.toLowerCase();
      if (k.charAt(0) === '#') {
        var code = k.charAt(1) === 'x' ? parseInt(k.slice(2), 16) : parseInt(k.slice(1), 10);
        if (!isFinite(code) || code <= 0 || code > 0x10ffff) return m;
        if (code === 160) return ' ';
        return String.fromCodePoint(code);
      }
      return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, k) ? NAMED_ENTITIES[k] : m;
    });
  }

  /* ------------------------------------------------------------------ *
   * 行内：Markdown -> 标签化 HTML
   * ------------------------------------------------------------------ */

  function normalizeLabel(s) { return s.trim().replace(/\s+/g, ' ').toLowerCase(); }

  // 从 pos(位于 '[' 上) 找到匹配的 ']'，跳过转义与行内代码；失败返回 -1
  function findBracketClose(s, pos) {
    var depth = 0;
    for (var i = pos; i < s.length; i++) {
      var c = s[i];
      if (c === '\\') { i++; continue; }
      if (c === '`') { var e = skipCode(s, i); if (e > i) { i = e - 1; continue; } }
      if (c === '[') depth++;
      else if (c === ']') { depth--; if (depth === 0) return i; }
    }
    return -1;
  }

  // 从 pos(位于 '(' 上) 找到匹配的 ')'
  function findParenClose(s, pos) {
    var depth = 0, inAngle = false;
    for (var i = pos; i < s.length; i++) {
      var c = s[i];
      if (c === '\\') { i++; continue; }
      if (inAngle) { if (c === '>') inAngle = false; continue; }
      if (c === '<' && i === pos + 1) { inAngle = true; continue; }
      if (c === '(') depth++;
      else if (c === ')') { depth--; if (depth === 0) return i; }
    }
    return -1;
  }

  // 若 i 处是一个完整的行内代码段，返回其结束位置（不含），否则返回 i
  function skipCode(s, i) {
    var m = /^`+/.exec(s.slice(i));
    if (!m) return i;
    var len = m[0].length, j = i + len;
    while (j < s.length) {
      var k = s.indexOf('`', j);
      if (k < 0) return i;
      var r = /^`+/.exec(s.slice(k))[0].length;
      if (r === len) return k + r;
      j = k + r;
    }
    return i;
  }

  // 解析 s[pos] = '[' 起始的链接；返回 {textStart, textEnd, end} 或 null
  function parseLink(s, pos, refs) {
    var close = findBracketClose(s, pos);
    if (close < 0) return null;
    var next = s[close + 1];
    if (next === '(') {
      var pc = findParenClose(s, close + 1);
      if (pc < 0) return null;
      return { textStart: pos + 1, textEnd: close, end: pc + 1 };
    }
    if (next === '[') {
      var rc = s.indexOf(']', close + 2);
      if (rc < 0) return null;
      // 完整 / 折叠式引用链接：即使引用定义不在当前文本中，也按链接处理（保持原样输出）
      return { textStart: pos + 1, textEnd: close, end: rc + 1 };
    }
    if (refs && refs.has(normalizeLabel(s.slice(pos + 1, close)))) {
      return { textStart: pos + 1, textEnd: close, end: close + 1 };
    }
    return null;
  }

  // 寻找强调符号的闭合位置
  function findEmphClose(s, from, ch, len) {
    for (var k = from; k < s.length; k++) {
      var c = s[k];
      if (c === '\\') { k++; continue; }
      if (c === '`') { var e = skipCode(s, k); if (e > k) { k = e - 1; continue; } }
      if (c === '[') {
        var bc = findBracketClose(s, k);
        if (bc > 0 && s[bc + 1] === '(') { var pc = findParenClose(s, bc + 1); if (pc > 0) { k = pc; continue; } }
      }
      if (c !== ch) continue;
      var r = 0;
      while (s[k + r] === ch) r++;
      if (r === len && k > from && !SPACE_RE.test(s[k - 1]) &&
          (ch !== '_' || !ALNUM_RE.test(s[k + r] || ' '))) {
        return k;
      }
      k += r - 1;
    }
    return -1;
  }

  var RE_AUTOLINK = /^<(?:[a-zA-Z][a-zA-Z0-9+.-]{1,31}:[^\s<>]*|[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+)>/;
  var RE_HTML_COMMENT = /^<!--[\s\S]*?-->/;
  var RE_HTML_TAG = /^<\/?[A-Za-z][A-Za-z0-9-]*(?:\s+[^<>]*?)?\s*\/?>/;
  var RE_ENTITY = /^&(?:#\d{1,7}|#[xX][0-9a-fA-F]{1,6}|[A-Za-z][A-Za-z0-9]{1,31});/;
  var RE_URL = /^(?:https?:\/\/|ftp:\/\/|www\.)[A-Za-z0-9\-._~:\/?#\[\]@!$&'()*+,;=%]+/;

  function trimUrl(u) {
    for (;;) {
      var last = u.charAt(u.length - 1);
      if (/[.,;:!?'"*_~]/.test(last)) { u = u.slice(0, -1); continue; }
      if (last === ')') {
        var o = (u.match(/\(/g) || []).length, c = (u.match(/\)/g) || []).length;
        if (c > o) { u = u.slice(0, -1); continue; }
      }
      if (last === ']') {
        var o2 = (u.match(/\[/g) || []).length, c2 = (u.match(/\]/g) || []).length;
        if (c2 > o2) { u = u.slice(0, -1); continue; }
      }
      return u;
    }
  }

  /**
   * 把一段行内 Markdown 转换为标签化 HTML
   * @param {string} src
   * @param {{refs:Set<string>, breaks?:string[]}} env
   * @returns {{html:string, tokens:Array}}
   */
  function inlineToHtml(src, env) {
    var tokens = [];
    var breakIdx = 0;

    function atom(text) { tokens.push({ t: 'a', text: text }); return '<x' + (tokens.length - 1) + '/>'; }
    function pair(open, close, inner, kind, raw) {
      tokens.push({ t: 'p', open: open, close: close, kind: kind, raw: raw });
      var id = tokens.length - 1;
      return '<t' + id + '>' + inner + '</t' + id + '>';
    }

    function scan(s) {
      var out = '', buf = '', i = 0, n = s.length;
      function flush() { if (buf) { out += encodeText(buf); buf = ''; } }
      while (i < n) {
        var c = s[i];
        var rest;

        if (c === BREAK) {
          flush();
          tokens.push({ t: 'a', text: (env.breaks && env.breaks[breakIdx++]) || '\n', brk: true });
          out += '<x' + (tokens.length - 1) + '/>';
          i++; continue;
        }

        if (c === '\\' && i + 1 < n && ASCII_PUNCT_RE.test(s[i + 1])) {
          flush(); out += atom(s.slice(i, i + 2)); i += 2; continue;
        }

        if (c === '`') {
          var ce = skipCode(s, i);
          if (ce > i) { flush(); out += atom(s.slice(i, ce)); i = ce; continue; }
          var run = /^`+/.exec(s.slice(i))[0];
          buf += run; i += run.length; continue;
        }

        if (c === '$') {
          if (s[i + 1] === '$') {
            var dj = s.indexOf('$$', i + 2);
            if (dj > i + 2) { flush(); out += atom(s.slice(i, dj + 2)); i = dj + 2; continue; }
          } else if (i + 1 < n && !SPACE_RE.test(s[i + 1]) && !/\d/.test(s[i + 1])) {
            var mj = -1;
            for (var q = i + 1; q < n; q++) {
              if (s[q] === '\\') { q++; continue; }
              if (s[q] === '$') {
                if (!SPACE_RE.test(s[q - 1]) && !/\d/.test(s[q + 1] || '') && q > i + 1) mj = q;
                break;
              }
            }
            if (mj > 0) { flush(); out += atom(s.slice(i, mj + 1)); i = mj + 1; continue; }
          }
          buf += c; i++; continue;
        }

        if (c === '<') {
          rest = s.slice(i);
          var hm = RE_AUTOLINK.exec(rest) || RE_HTML_COMMENT.exec(rest) || RE_HTML_TAG.exec(rest);
          if (hm) { flush(); out += atom(hm[0]); i += hm[0].length; continue; }
          buf += c; i++; continue;
        }

        if (c === '&') {
          var em = RE_ENTITY.exec(s.slice(i));
          if (em) { flush(); out += atom(em[0]); i += em[0].length; continue; }
          buf += c; i++; continue;
        }

        if (c === '!' && s[i + 1] === '[') {
          var img = parseLink(s, i + 1, null) || parseLink(s, i + 1, env.refs);
          if (img) { flush(); out += atom(s.slice(i, img.end)); i = img.end; continue; }
          buf += c; i++; continue;
        }

        if (c === '[') {
          if (s[i + 1] === '^') {
            var fc = s.indexOf(']', i);
            if (fc > i + 2) { flush(); out += atom(s.slice(i, fc + 1)); i = fc + 1; continue; }
          }
          var lk = parseLink(s, i, env.refs);
          if (lk) {
            flush();
            var innerText = s.slice(lk.textStart, lk.textEnd);
            var innerHtml = scan(innerText);
            out += pair('[', s.slice(lk.textEnd, lk.end), innerHtml, 'link', s.slice(i, lk.end));
            i = lk.end; continue;
          }
          buf += c; i++; continue;
        }

        if ((c === 'h' || c === 'f' || c === 'w') && (i === 0 || !/[A-Za-z0-9@\/.]/.test(s[i - 1]))) {
          var um = RE_URL.exec(s.slice(i));
          if (um && (um[0].length > 8)) {
            var url = trimUrl(um[0]);
            flush(); out += atom(url); tokens[tokens.length - 1].url = true; i += url.length; continue;
          }
        }

        if (c === '*' || c === '_' || c === '~') {
          var rm = /^(\*+|_+|~+)/.exec(s.slice(i))[0];
          var len = rm.length;
          var prev = i > 0 ? s[i - 1] : ' ';
          var next = s[i + len] || ' ';
          var canOpen = len <= 3 && !SPACE_RE.test(next) &&
            (c !== '_' || !ALNUM_RE.test(prev)) &&
            (c !== '~' || len === 2);
          if (canOpen) {
            var cj = findEmphClose(s, i + len, c, len);
            if (cj > 0) {
              flush();
              var inner = scan(s.slice(i + len, cj));
              out += pair(rm, rm, inner, 'em', s.slice(i, cj + len));
              i = cj + len; continue;
            }
          }
          buf += rm; i += len; continue;
        }

        if (c === '>') { buf += c; i++; continue; }

        buf += c; i++;
      }
      flush();
      return out;
    }

    var html = scan(src);
    return { html: html, tokens: tokens };
  }

  function htmlHasText(html) {
    var t = html.replace(/<[^>]*>/g, '').replace(/&(?:#\d+|#x[0-9a-f]+|[a-z]+);/gi, '');
    return LETTER_RE.test(t);
  }

  /* ------------------------------------------------------------------ *
   * 行内：标签化 HTML（译文） -> Markdown
   * ------------------------------------------------------------------ */

  function htmlToMd(html, tokens, opts) {
    opts = opts || {};
    var re = /<\s*(\/?)\s*([tx])\s*(\d+)\s*(\/?)\s*>|<br\s*\/?>/gi;
    var root = { children: [] };
    var stack = [root];
    var used = {};
    var last = 0, m;

    function cur() { return stack[stack.length - 1]; }
    function pushText(t) {
      if (!t) return;
      t = decodeEntities(t);
      if (opts.cjkTarget) t = t.replace(/[ \t]+(?=[，。；：！？、）」』】》])/g, '');
      // 译文中的反引号只可能是翻译引擎“漏出”的残留（真正的行内代码都已被占位保护），
      // 转义后可防止它与后续代码段错误配对
      t = t.replace(/\\?`/g, '\\`');
      cur().children.push({ text: t });
    }

    while ((m = re.exec(html))) {
      pushText(html.slice(last, m.index));
      last = re.lastIndex;
      if (!m[2]) { pushText(' '); continue; }
      var id = parseInt(m[3], 10);
      var tok = tokens[id];
      if (!tok) continue;
      if (tok.t === 'a') {
        if (!m[1] && !used[id]) { cur().children.push({ atom: id }); used[id] = true; }
        continue;
      }
      if (m[1]) { // 闭合标签
        for (var k = stack.length - 1; k > 0; k--) {
          if (stack[k].id === id) { stack.length = k; break; }
        }
        continue;
      }
      if (used[id]) continue;
      used[id] = true;
      var node = { id: id, children: [] };
      cur().children.push(node);
      if (!m[4]) stack.push(node);
    }
    pushText(html.slice(last));

    // 被翻译引擎丢失的原子 / 链接：追加在末尾，避免内容丢失
    for (var i = 0; i < tokens.length; i++) {
      if (used[i]) continue;
      var t = tokens[i];
      if (t.t === 'a') {
        if (/^\\.$/.test(t.text)) continue; // 丢失的转义符无关紧要
        if (t.brk) continue;                 // 丢失的换行：合并为一行即可
        root.children.push({ text: ' ' }, { atom: i });
      } else if (t.kind === 'link') {
        root.children.push({ text: ' ' }, { rawText: t.raw });
      }
    }

    function firstChar(n) {
      if (!n) return '';
      if (n.text !== undefined) return n.text.charAt(0);
      if (n.rawText !== undefined) return n.rawText.charAt(0);
      if (n.atom !== undefined) return tokens[n.atom].text.charAt(0);
      return tokens[n.id] ? tokens[n.id].open.charAt(0) : '';
    }

    function serialize(node) {
      var out = '';
      var afterBreak = false;
      var spaceNext = false;
      for (var j = 0; j < node.children.length; j++) {
        var ch = node.children[j];
        var wasBreak = afterBreak;
        afterBreak = false;
        if (wasBreak && ch.text !== undefined) afterBreak = true;
        if (spaceNext) {
          spaceNext = false;
          var fc = firstChar(ch);
          if (fc && !/[\s.,;:!?)\]}'"]/.test(fc)) out += ' ';
        }
        if (ch.text !== undefined) out += afterBreak ? ch.text.replace(/^[ \t]+/, '') : ch.text;
        else if (ch.rawText !== undefined) out += ch.rawText;
        else if (ch.atom !== undefined && tokens[ch.atom].url) {
          // 裸链接两侧必须是空白（GFM 自动链接规则），否则会与相邻文字粘连
          if (out && !/[\s*_~(]$/.test(out)) out += ' ';
          out += tokens[ch.atom].text;
          spaceNext = true;
        }
        else if (ch.atom !== undefined && tokens[ch.atom].brk) {
          out = out.replace(/[ \t]+$/, '') + tokens[ch.atom].text;
          afterBreak = true; continue;
        }
        else if (ch.atom !== undefined) out += tokens[ch.atom].text;
        else {
          var tk = tokens[ch.id];
          var inner = serialize(ch);
          var mm = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
          if (!mm[2] && tk.kind === 'em') { out += inner; continue; }
          var open = tk.open, close = tk.close;
          var lead = mm[1], body = mm[2], tail = mm[3];
          if (tk.kind === 'em') {
            if (open.charAt(0) === '_' && opts.cjkTarget) {
              open = open.replace(/_/g, '*'); close = close.replace(/_/g, '*');
            }
            // CommonMark 侧翼规则：强调内容首尾是标点、外侧紧贴文字时，强调会失效 —— 把标点移到标记外侧
            var before = (out + lead).slice(-1);
            var after = tail ? ' ' : firstChar(node.children[j + 1]);
            var pm1 = /^[\p{P}\p{S}]+/u.exec(body);
            if (pm1 && pm1[0].length < body.length && before && !/[\s\p{P}\p{S}]/u.test(before)) {
              lead += pm1[0]; body = body.slice(pm1[0].length);
            }
            var pm2 = /[\p{P}\p{S}]+$/u.exec(body);
            if (pm2 && pm2[0].length < body.length && after && !/[\s\p{P}\p{S}]/u.test(after)) {
              tail = pm2[0] + tail; body = body.slice(0, -pm2[0].length);
            }
          }
          out += lead + open + body + close + tail;
        }
      }
      return out;
    }
    return serialize(root);
  }

  /* ------------------------------------------------------------------ *
   * 块级：文档切分
   * ------------------------------------------------------------------ */

  var RE_FENCE = /^(\s*(?:>\s?)*\s*)(`{3,}|~{3,})(.*)$/;
  var RE_HR = /^\s{0,3}(?:>\s?)*\s*([-*_])(?:\s*\1){2,}\s*$/;
  var RE_SETEXT = /^\s{0,3}(?:>\s?)*\s*=+\s*$/;
  var RE_REFDEF = /^\s{0,3}\[(?!\^)([^\]]+)\]:\s*\S/;
  var RE_TABLE_SEP = /^\s*(?:>\s?)*\s*\|?\s*:?-{1,}:?\s*(?:\|\s*:?-{1,}:?\s*)*\|?\s*$/;
  var RE_PREFIX = /^(\s*(?:>\s?)*)(\s*)(#{1,6}(?=\s|$)\s*|[-*+](?:\s+|$)(?:\[[ xX]\]\s+)?|\d{1,9}[.)](?:\s+|$)(?:\[[ xX]\]\s+)?|\[\^[^\]]+\]:\s*)?/;
  var RE_RAW_HTML_BLOCK = /^\s{0,3}<(pre|script|style|textarea)(?:\s|>|$)/i;
  var FM_KEYS = /^(\s*(?:title|description|summary|excerpt|subtitle|abstract)\s*:\s*)(.*)$/i;

  function bqDepth(prefix) { return (prefix.match(/>/g) || []).length; }

  function collectRefs(lines) {
    var refs = new Set();
    for (var i = 0; i < lines.length; i++) {
      var m = RE_REFDEF.exec(lines[i]);
      if (m) refs.add(normalizeLabel(m[1]));
    }
    return refs;
  }

  // 拆分表格行：返回单元格数组（不含竖线），用 '|' 重新拼接即可还原
  function splitTableRow(s) {
    var cells = [], cur = '', i = 0;
    while (i < s.length) {
      var c = s[i];
      if (c === '\\' && i + 1 < s.length) { cur += s.slice(i, i + 2); i += 2; continue; }
      if (c === '`') {
        var e = skipCode(s, i);
        if (e > i) { cur += s.slice(i, e); i = e; continue; }
      }
      if (c === '|') { cells.push(cur); cur = ''; i++; continue; }
      cur += c; i++;
    }
    cells.push(cur);
    return cells;
  }

  // 在顶层（非代码 / 非链接）的句末标点处切分长段落
  function splitLongText(text, maxLen) {
    if (text.length <= maxLen) return [text];
    var parts = [], start = 0, lastCut = -1, depth = 0;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (c === '\\') { i++; continue; }
      if (c === '`') { var e = skipCode(text, i); if (e > i) { i = e - 1; continue; } }
      if (c === '[' || c === '(') depth++;
      else if ((c === ']' || c === ')') && depth > 0) depth--;
      if (depth === 0) {
        if (/[.!?;]/.test(c) && /\s/.test(text[i + 1] || '')) lastCut = i + 1;
        else if (/[。！？；…]/.test(c)) lastCut = i + 1;
      }
      if (i - start >= maxLen) {
        var cut = lastCut > start ? lastCut : text.lastIndexOf(' ', i);
        if (cut <= start) cut = i;
        parts.push(text.slice(start, cut));
        start = cut;
        while (start < text.length && text[start] === ' ') start++;
        lastCut = -1;
      }
    }
    if (start < text.length) parts.push(text.slice(start));
    return parts;
  }

  /**
   * 解析文档
   * @returns {{bom:string, eol:string, pieces:Array, units:Array, stats:Object}}
   *   pieces: 字符串 | {u:单元下标} | {j:true}（长段落切分处的连接符）
   *   units:  {html, tokens, fallback, post?}
   */
  function parseDocument(md, options) {
    var keepSoftBreaks = !!(options && options.keepSoftBreaks);
    var bom = '';
    if (md.charCodeAt(0) === 0xfeff) { bom = '﻿'; md = md.slice(1); }
    var eol = md.indexOf('\r\n') >= 0 ? '\r\n' : '\n';
    var lines = md.split(/\r?\n/);
    var refs = collectRefs(lines);

    var pieces = [];
    var units = [];
    var lineOut = 0;
    var para = null;      // 正在累积的段落
    var prevBlank = true;
    var listCtx = false;

    function newLine() { if (lineOut++ > 0) pieces.push(eol); }
    function emitRaw(line) { newLine(); pieces.push(line); }

    function addUnit(text, breaks, post) {
      var env = { refs: refs, breaks: breaks };
      var r = inlineToHtml(text, env);
      var bi = 0;
      var fallback = text.replace(new RegExp(BREAK, 'g'), function () { return (breaks && breaks[bi++]) || '\n'; });
      if (!htmlHasText(r.html)) return fallback;
      units.push({ html: r.html, tokens: r.tokens, fallback: fallback, post: post });
      return { u: units.length - 1 };
    }

    // 把一段文本（可能很长）转成 pieces
    function textPieces(text, breaks, post) {
      var chunks = splitLongText(text, MAX_UNIT_CHARS);
      var out = [], bi = 0;
      for (var c = 0; c < chunks.length; c++) {
        var cnt = (chunks[c].match(new RegExp(BREAK, 'g')) || []).length;
        var br = breaks ? breaks.slice(bi, bi + cnt) : [];
        bi += cnt;
        if (c > 0) out.push({ j: true });
        out.push(addUnit(chunks[c], br, post));
      }
      return out;
    }

    function closePara() {
      if (!para) return;
      newLine();
      pieces.push(para.prefix);
      var tp = textPieces(para.text, para.breaks);
      for (var k = 0; k < tp.length; k++) pieces.push(tp[k]);
      pieces.push(para.suffix + para.trail);
      para = null;
    }

    function emitTableRow(line) {
      var pm = /^(\s*(?:>\s?)*)([\s\S]*)$/.exec(line);
      newLine();
      pieces.push(pm[1]);
      var cells = splitTableRow(pm[2]);
      for (var c = 0; c < cells.length; c++) {
        if (c > 0) pieces.push('|');
        var cm = /^(\s*)([\s\S]*?)(\s*)$/.exec(cells[c]);
        pieces.push(cm[1]);
        if (cm[2]) {
          var tp = textPieces(cm[2], []);
          for (var k = 0; k < tp.length; k++) pieces.push(tp[k]);
        }
        pieces.push(cm[3]);
      }
    }

    function emitFrontMatterLine(line) {
      var m = FM_KEYS.exec(line);
      if (!m || !m[2].trim() || /^[|>\[{]/.test(m[2].trim())) { emitRaw(line); return; }
      var val = m[2], q = '', trail = '';
      var vm = /^(["'])([\s\S]*)\1(\s*)$/.exec(val);
      if (vm) { q = vm[1]; val = vm[2]; trail = vm[3]; }
      else { var tm = /^([\s\S]*?)(\s*)$/.exec(val); val = tm[1]; trail = tm[2]; }
      var post = function (t) {
        t = t.replace(/[\r\n]+/g, ' ');
        if (q === '"') return t.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
        if (q === "'") return t.replace(/'/g, "''");
        if (/: |\s#|^[\[\]{}&*!|>'"%@`,?:-]/.test(t)) return '"' + t.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
        return t;
      };
      newLine();
      pieces.push(m[1] + q);
      var u = addUnit(val, [], post);
      pieces.push(u);
      pieces.push(q + trail);
    }

    var i = 0;
    while (i < lines.length) {
      var line = lines[i];

      // YAML Front Matter
      if (i === 0 && /^---\s*$/.test(line)) {
        var fe = -1;
        for (var f = 1; f < lines.length; f++) { if (/^(?:---|\.\.\.)\s*$/.test(lines[f])) { fe = f; break; } }
        if (fe > 0) {
          emitRaw(line);
          for (var g = 1; g < fe; g++) emitFrontMatterLine(lines[g]);
          emitRaw(lines[fe]);
          i = fe + 1; prevBlank = true; continue;
        }
      }

      // 围栏代码块
      var fm = RE_FENCE.exec(line);
      if (fm && !(fm[2].charAt(0) === '`' && fm[3].indexOf('`') >= 0)) {
        closePara();
        emitRaw(line);
        var fch = fm[2].charAt(0), flen = fm[2].length;
        var closeRe = new RegExp('^\\' + fch + '{' + flen + ',}\\s*$');
        i++;
        while (i < lines.length) {
          var cl = lines[i];
          emitRaw(cl); i++;
          if (closeRe.test(cl.replace(/^\s*(?:>\s?)*\s*/, ''))) break;
        }
        prevBlank = false; continue;
      }

      // 公式块 $$ ... $$
      if (/^\s*(?:>\s?)*\s*\$\$/.test(line)) {
        closePara();
        emitRaw(line);
        var body = line.replace(/^\s*(?:>\s?)*\s*\$\$/, '');
        i++;
        if (body.indexOf('$$') < 0) {
          while (i < lines.length) { var ml = lines[i]; emitRaw(ml); i++; if (ml.indexOf('$$') >= 0) break; }
        }
        prevBlank = false; continue;
      }

      // HTML 注释 / <pre> <script> <style> 等原样块
      if (/^\s*<!--/.test(line)) {
        closePara();
        emitRaw(line); i++;
        if (line.indexOf('-->') < 0) {
          while (i < lines.length) { var hl = lines[i]; emitRaw(hl); i++; if (hl.indexOf('-->') >= 0) break; }
        }
        prevBlank = false; continue;
      }
      var rb = RE_RAW_HTML_BLOCK.exec(line);
      if (rb) {
        closePara();
        var endTag = new RegExp('</' + rb[1] + '\\s*>', 'i');
        emitRaw(line); i++;
        if (!endTag.test(line)) {
          while (i < lines.length) { var rl = lines[i]; emitRaw(rl); i++; if (endTag.test(rl)) break; }
        }
        prevBlank = false; continue;
      }

      // 空行
      if (!line.trim()) {
        closePara(); emitRaw(line); i++; prevBlank = true; continue;
      }

      // 表格
      if (line.indexOf('|') >= 0 && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1]) && lines[i + 1].indexOf('-') >= 0) {
        closePara();
        emitTableRow(line);
        emitRaw(lines[i + 1]);
        i += 2;
        while (i < lines.length && lines[i].trim() && lines[i].indexOf('|') >= 0) { emitTableRow(lines[i]); i++; }
        prevBlank = false; continue;
      }

      // 分隔线 / Setext 标题下划线 / 链接定义
      if (RE_HR.test(line) || (RE_SETEXT.test(line) && para) || RE_REFDEF.test(line)) {
        closePara(); emitRaw(line); i++; prevBlank = false; continue;
      }

      // 缩进代码块
      if (/^( {4,}|\t)/.test(line) && prevBlank && !listCtx && !para) {
        while (i < lines.length && (/^( {4,}|\t)/.test(lines[i]) || (!lines[i].trim() && i + 1 < lines.length && /^( {4,}|\t)/.test(lines[i + 1])))) {
          emitRaw(lines[i]); i++;
        }
        prevBlank = false; continue;
      }

      // 普通文本行：拆出结构前缀
      var pm = RE_PREFIX.exec(line);
      var prefix = pm[0];
      var marker = pm[3] || '';
      var isHeading = marker.charAt(0) === '#';
      var bodyText = line.slice(prefix.length);

      if (marker && !isHeading) listCtx = true;
      else if (!marker && prevBlank && !/^\s/.test(line)) listCtx = false;
      if (isHeading) listCtx = false;

      if (!bodyText.trim()) {
        closePara(); emitRaw(line); i++; prevBlank = false; continue;
      }

      // 行尾：硬换行（两个以上空格或反斜杠）
      var tm2 = /^([\s\S]*?)((?: {2,}|\\)?)(\s*)$/.exec(bodyText);
      var content = tm2[1], hard = tm2[2], trailWs = tm2[3];
      if (!content && hard === '\\') { content = '\\'; hard = ''; }

      // 段落延续
      if (para && !marker && !para.heading && bqDepth(pm[1]) === para.bq && !prevBlank) {
        if (para.hard || keepSoftBreaks) {
          // 硬换行（行尾两个空格 / 反斜杠）或用户要求保留原文换行：换行作为受保护的占位符
          para.breaks.push(para.trail + eol + prefix);
          para.text += BREAK + content;
        } else {
          // 软换行：渲染效果等同空格，合并为一行翻译，译文质量更好
          var lc = para.text.charAt(para.text.length - 1);
          para.text += (isCJK(lc) && isCJK(content.charAt(0)) ? '' : ' ') + content;
        }
        para.hard = hard;
        para.trail = hard + trailWs;
        i++; prevBlank = false; continue;
      }

      closePara();
      var suffix = '';
      if (isHeading) {
        var hm2 = /^([\s\S]*?)(\s+#+\s*)$/.exec(content);
        if (hm2) { content = hm2[1]; suffix = hm2[2]; }
      }
      para = {
        prefix: prefix, text: content, breaks: [], suffix: suffix,
        hard: isHeading ? '' : hard, trail: hard + trailWs,
        heading: isHeading, bq: bqDepth(pm[1])
      };
      if (isHeading) closePara();
      i++; prevBlank = false;
    }
    closePara();

    var chars = 0;
    for (var u = 0; u < units.length; u++) chars += units[u].html.length;
    return { bom: bom, eol: eol, pieces: pieces, units: units, stats: { units: units.length, chars: chars } };
  }

  /**
   * 用译文拼回文档
   * @param doc parseDocument 的结果
   * @param {Array<string|undefined>} translated 每个单元的译文 HTML（未完成的为 undefined）
   * @param {{cjkTarget:boolean, partial:boolean}} opts
   */
  function assemble(doc, translated, opts) {
    opts = opts || {};
    var out = '';
    for (var i = 0; i < doc.pieces.length; i++) {
      var p = doc.pieces[i];
      if (typeof p === 'string') { out += p; continue; }
      if (p.j) { out += opts.cjkTarget ? '' : ' '; continue; }
      var unit = doc.units[p.u];
      var html = translated[p.u];
      if (html === undefined) {
        if (opts.partial) return { text: doc.bom + out, complete: false };
        out += unit.fallback; continue;
      }
      var md = htmlToMd(html, unit.tokens, opts);
      if (unit.post) md = unit.post(md);
      out += md;
    }
    return { text: doc.bom + out, complete: true };
  }

  var api = {
    parseDocument: parseDocument,
    assemble: assemble,
    inlineToHtml: inlineToHtml,
    htmlToMd: htmlToMd,
    decodeEntities: decodeEntities,
    isCJK: isCJK,
    MAX_UNIT_CHARS: MAX_UNIT_CHARS
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MdEngine = api;
})(typeof self !== 'undefined' ? self : this);
