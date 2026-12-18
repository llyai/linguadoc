// 运行：node tests/engine.test.js
// 1) 恒等翻译回环：解析 -> 原样返回 HTML -> 还原，结果必须与原文完全一致
// 2) 模拟翻译引擎的典型扰动（标签两侧加空格、实体编码等）后仍能正确还原
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const E = require('../public/assets/js/md-engine.js');

const sample = fs.readFileSync(path.join(__dirname, 'sample.md'), 'utf8');

function roundTrip(md, mutate = (h) => h, opts = {}) {
  const doc = E.parseDocument(md, { keepSoftBreaks: true });
  const tr = doc.units.map((u) => mutate(u.html));
  return { doc, out: E.assemble(doc, tr, opts).text };
}

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); } catch (e) { failed++; console.log('  ✗', name, '\n', e.message); }
}

test('sample.md identity round-trip is lossless', () => {
  const { doc, out } = roundTrip(sample);
  if (out !== sample) {
    const a = sample.split('\n'), b = out.split('\n');
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      if (a[i] !== b[i]) { throw new Error(`line ${i + 1}\n  src: ${JSON.stringify(a[i])}\n  out: ${JSON.stringify(b[i])}`); }
    }
  }
  assert.ok(doc.units.length > 10);
});

test('CRLF + BOM preserved', () => {
  const md = '﻿# Title\r\n\r\nHello **world**\r\n';
  assert.strictEqual(roundTrip(md).out, md);
});

test('code fences and inline code are not sent for translation', () => {
  const doc = E.parseDocument('Text `a.b()` here\n\n```js\nconst x = "hello";\n```\n');
  assert.strictEqual(doc.units.length, 1);
  assert.ok(!doc.units[0].html.includes('a.b()'));
});

test('spaces added around tags are moved outside emphasis', () => {
  const doc = E.parseDocument('This is **very important** now');
  const h = doc.units[0].html.replace('<t0>', '<t0> ').replace('</t0>', ' </t0>');
  const out = E.assemble(doc, [h]).text;
  assert.strictEqual(out, 'This is  **very important**  now');
});

test('translated link keeps URL; entities decoded', () => {
  const doc = E.parseDocument('See [the docs](https://x.com/a_b) & enjoy');
  const html = doc.units[0].html;
  assert.ok(/<t0>the docs<\/t0>/.test(html), html);
  const zh = html.replace('the docs', '文档').replace('See', '查看').replace('enjoy', '享受');
  assert.strictEqual(E.assemble(doc, [zh]).text, '查看 [文档](https://x.com/a_b) & 享受');
});

test('lost atom is appended rather than dropped', () => {
  const doc = E.parseDocument('Run `npm i` first');
  const out = E.assemble(doc, ['先运行']).text;
  assert.ok(out.includes('`npm i`'), out);
});

test('soft-wrapped lines are joined by default (better translation quality)', () => {
  const doc = E.parseDocument('Line one of\nthe paragraph.\n\n- item\n  continued\n\n中文第一行\n第二行');
  assert.strictEqual(doc.units.length, 3);
  assert.strictEqual(E.assemble(doc, doc.units.map((u) => u.html)).text, 'Line one of the paragraph.\n\n- item continued\n\n中文第一行第二行');
});

test('keepSoftBreaks: one unit, original line layout kept', () => {
  const md = 'Line one of\nthe paragraph.\n\n- item\n  continued';
  const doc = E.parseDocument(md, { keepSoftBreaks: true });
  assert.strictEqual(doc.units.length, 2);
  assert.strictEqual(E.assemble(doc, doc.units.map((u) => u.html)).text, md);
  // 译文里换行标记两侧多出空格 -> 被清理；换行标记丢失 -> 合并为一行
  const h = doc.units[0].html.replace('<x0/>', ' <x0/> ');
  assert.strictEqual(E.assemble(doc, [h, '项目']).text, 'Line one of\nthe paragraph.\n\n- 项目');
});

test('hard breaks keep line structure', () => {
  const md = 'Roses are red  \nviolets are blue\\\n  sugar is sweet';
  const doc = E.parseDocument(md);
  assert.strictEqual(doc.units.length, 1);
  assert.strictEqual(E.assemble(doc, doc.units.map((u) => u.html)).text, md);
});

test('long paragraph is split into multiple units', () => {
  const para = Array.from({ length: 400 }, (_, i) => `Sentence number ${i} is here.`).join(' ');
  const doc = E.parseDocument(para);
  assert.ok(doc.units.length > 1);
  assert.ok(doc.units.every((u) => u.html.length <= E.MAX_UNIT_CHARS + 200));
  assert.strictEqual(E.assemble(doc, doc.units.map((u) => u.html)).text, para);
});

test('front matter: only title/description translated, quoting kept valid', () => {
  const md = '---\ntitle: "Hello"\ndate: 2024-01-01\ndescription: Plain text\n---\n\nBody';
  const doc = E.parseDocument(md);
  assert.strictEqual(doc.units.length, 3);
  const out = E.assemble(doc, ['Say "hi"', 'Desc: with colon', 'Body']).text;
  assert.strictEqual(out, '---\ntitle: "Say \\"hi\\""\ndate: 2024-01-01\ndescription: "Desc: with colon"\n---\n\nBody');
});

test('underscore emphasis becomes asterisk for CJK target', () => {
  const doc = E.parseDocument('An _important_ word');
  const out = E.assemble(doc, ['一个<t0>重要</t0>的词'], { cjkTarget: true }).text;
  assert.strictEqual(out, '一个*重要*的词');
});

test('snake_case and 5 * 3 are not emphasis', () => {
  const doc = E.parseDocument('Use my_var_name and 5 * 3 * 2 here');
  assert.ok(!/<t\d/.test(doc.units[0].html), doc.units[0].html);
});

test('100k character document parses fast', () => {
  let big = '';
  while (big.length < 100000) big += sample + '\n';
  const t = Date.now();
  const { out } = roundTrip(big);
  assert.strictEqual(out, big);
  const ms = Date.now() - t;
  assert.ok(ms < 1500, ms + 'ms');
  console.log('    (' + big.length + ' chars in ' + ms + 'ms)');
});

test('CJK: punctuation moved outside emphasis when glued to text', () => {
  const doc = E.parseDocument('**Note:** read this');
  const out = E.assemble(doc, ['<t0>注意：</t0>请阅读'], { cjkTarget: true }).text;
  assert.strictEqual(out, '**注意**：请阅读');
});

test('bare URL gets spaces when glued to CJK text', () => {
  const doc = E.parseDocument('Visit https://a.dev for info');
  const out = E.assemble(doc, ['访问<x0/>获取信息'], { cjkTarget: true }).text;
  assert.strictEqual(out, '访问 https://a.dev 获取信息');
});

test('stray backtick from translator is escaped', () => {
  const doc = E.parseDocument('Use `a` then `b` now');
  const out = E.assemble(doc, ['先用<x0/> ` 然后<x1/>']).text;
  assert.strictEqual(out, '先用`a` \\` 然后`b`');
});

test('collapsed reference link without definition is still a link', () => {
  const doc = E.parseDocument('as with [`fh.pull()`][] here');
  assert.ok(/<t\d+>/.test(doc.units[0].html), doc.units[0].html);
});

console.log(failed ? `\n${failed} test(s) failed` : '\nAll tests passed');
process.exit(failed ? 1 : 0);
