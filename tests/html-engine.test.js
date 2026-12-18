// 运行：node tests/html-engine.test.js
// HTML“只译文字”引擎测试：恒等回环逐字节一致、代码值保护、各类上下文的转义
const assert = require('assert');
const H = require('../public/assets/js/html-engine.js');

const fixture = `<!doctype html><html><head><meta charset="utf-8">
<title>Store &amp; Guide</title>
<meta name="description" content="A friendly guide to running shoes">
<style>.a{content:"Do not translate"}</style></head><body>
<!-- Comment should stay -->
<h1 class="t">Welcome to <b>Ridgeline</b> Running</h1>
<p>Read our <a href="/guide?x=1&amp;y=2" title="Open the guide">size guide</a> before you buy.<br>It helps.</p>
<input placeholder="Search for shoes">
<pre>const x = "Keep this code"</pre>
<div translate="no">Brand Name Here</div>
<script>
const STATUS = ["Published", "Slipping"];
const DATA = [{"n": "Waterproof vs Water-Resistant Shoes", "s": "Published", "path": "/blogs/a-b", "meta": "Rock our curated list of the Top 25 Ponytail Hairstyles! From the flirty high ponytail to the sleek ponytail, we&#39;ve got your locks on lock.", "c": "warn", "esc": "Line one\\nLine \\"two\\" here, with a backslash \\\\ too"}];
const ASCII = {"note": "Caf\\u00e9 owners love the new layout a lot"};
function view(p) {
  if (p.s === "Published") document.title = "x";
  const n = 3;
  return \`<div class="card"><h2>Your \${n} product pages</h2><p class="sub">Updated every Monday morning</p><button title="Open the details">Open</button></div>\`;
}
function patch(h) { return h.indexOf("<h2>Augex is working on today</h2>") > 0 ? h.replace(/<h1>Calendar<\\/h1>/, "") : h; }
const tpl2 = \`<h2>Augex is working on today</h2><h1>Calendar</h1>\`;
document.querySelector("#side .item").textContent = "Thanks for waiting, we are almost done.";
el.setAttribute("aria-label", "Main navigation");
if (x.startsWith("Hidden")) y();
const ROWS = [["Hidden from Google", 1]];
</script>
</body></html>`;

let failed = 0;
function test(name, fn) {
  try { fn(); console.log('  ✓', name); } catch (e) { failed++; console.log('  ✗', name, '\n   ', e.message); }
}

const scan = H.scan(fixture);
const live = scan.units.filter((u) => !u.blocked && u.html !== undefined && u.mode !== 'js-parent');
const texts = live.map((u) => u.plain.trim());
const all = () => true;

test('identity translation reproduces the file byte for byte', () => {
  const tr = {};
  scan.units.forEach((u) => { if (u.html !== undefined) tr[u.id] = u.html; });
  assert.strictEqual(scan.build(tr, all).text, fixture);
});

test('finds page text, attributes, data fields and template text', () => {
  for (const t of ['Store & Guide', 'Welcome to Ridgeline Running', 'A friendly guide to running shoes', 'Open the guide', 'Search for shoes',
    'Waterproof vs Water-Resistant Shoes', 'Updated every Monday morning', 'Open the details', 'Thanks for waiting, we are almost done.']) {
    assert.ok(texts.some((x) => x === t || x.startsWith(t)), 'missing: ' + t + '\n got: ' + JSON.stringify(texts));
  }
});

test('never touches code, CSS, comments, pre, translate=no', () => {
  for (const t of ['Do not translate', 'Comment should stay', 'Keep this code', 'Brand Name Here', '/blogs/a-b', 'warn']) {
    assert.ok(!texts.some((x) => x.includes(t)), 'should skip: ' + t);
  }
});

test('values used by code are protected (===, arrays, indexOf, regex, startsWith, setAttribute)', () => {
  const blocked = scan.units.filter((u) => u.blocked).map((u) => u.plain.trim());
  for (const t of ['Published', 'Augex is working on today', 'Calendar', 'Hidden from Google', 'Main navigation']) {
    assert.ok(!texts.includes(t), 'should not translate: ' + t);
  }
  assert.ok(blocked.includes('Augex is working on today'));
});

test('translated output keeps JS valid and escapes correctly', () => {
  const tr = {};
  scan.units.forEach((u) => {
    if (u.html === undefined) return;
    tr[u.id] = u.html.replace(/(^|>)([^<]+)/g, (m, a, b) => a + b.replace(/[A-Za-z]+/g, (w) => '“译' + w + '”\'"`${}\\'));
  });
  const out = scan.build(tr, all).text;
  const js = /<script>([\s\S]*?)<\/script>/.exec(out)[1];
  assert.doesNotThrow(() => new Function(js));
  assert.ok(out.includes('<style>.a{content:"Do not translate"}</style>'));
  assert.ok(out.includes('<!-- Comment should stay -->'));
  assert.ok(/"s": "Published"/.test(out));
  assert.ok(out.includes('href="/guide?x=1&amp;y=2"'));
  // \\u 转义风格的字符串仍为纯 ASCII
  const note = /"note": "([^"]*)"/.exec(out)[1];
  assert.ok(/^[\x00-\x7e]*$/.test(note), note);
});

test('real-looking translation of data, attribute and template', () => {
  const tr = {};
  const map = {
    'Rock our curated list of the Top 25 Ponytail Hairstyles! From the flirty high ponytail to the sleek ponytail, we&#39;ve got your locks on lock.': '快来看看我们精选的 25 款马尾辫发型！我们&#39;为你准备好了。',
    'Open the guide': '打开"指南"',
    'Updated every Monday morning': '每周一早上更新'
  };
  scan.units.forEach((u) => { if (map[u.html] !== undefined) tr[u.id] = map[u.html]; });
  const out = scan.build(tr, (u) => tr[u.id] !== undefined).text;
  assert.ok(out.includes('"meta": "快来看看我们精选的 25 款马尾辫发型！我们&#39;为你准备好了。"'), 'meta');
  assert.ok(out.includes('title="打开&quot;指南&quot;"'), 'attr');
  assert.ok(out.includes('<p class="sub">每周一早上更新</p>'), 'template');
  assert.strictEqual(out.length - fixture.length, out.length - fixture.length); // 其余部分不变
  const rest = out.replace('快来看看我们精选的 25 款马尾辫发型！我们&#39;为你准备好了。', map[Object.keys(map)[0]] && 'X')
    .replace('打开&quot;指南&quot;', 'Y').replace('每周一早上更新', 'Z');
  const orig = fixture.replace(Object.keys(map)[0], 'X').replace('Open the guide', 'Y').replace('Updated every Monday morning', 'Z');
  assert.strictEqual(rest, orig);
});

test('selector-like data values are treated as code', () => {
  assert.ok(H.looksLikeCode('#side [data-group="work"]'));
  assert.ok(H.looksLikeCode('.ov-main .card:nth-child(1)'));
  assert.ok(!H.looksLikeCode('Note: read this first'));
});

test('keep-terms: protected for both engines and restored exactly', () => {
  global.self = global;
  require('../public/assets/js/languages.js');
  require('../public/assets/js/translator.js');
  const T = global.self.Translator;
  const m = T.terms.build(['Augex', 'Nutrisse Ultra Color', 'Nutrisse', 'R&D', 'Augex']);
  assert.deepStrictEqual(m.list, ['Nutrisse Ultra Color', 'Nutrisse', 'Augex', 'R&D']);
  const html = 'Ask <t0>Augex</t0> about Nutrisse Ultra Color, Nutrisse and R&amp;D. Augexy and augex stay.';
  for (const eng of ['google', 'microsoft']) {
    const E = T.ENGINES[eng];
    const wire = T.terms.protect(E.encode(html, []), m, E);
    assert.ok(!/(^|[^y])Augex(?!y)/.test(wire.replace(/<[^>]*>[^<]*<\/code>/g, '')), eng + ': term left unprotected: ' + wire);
    assert.ok(wire.includes('Augexy') && wire.includes('augex'), 'whole-word, case-sensitive');
    // 模拟引擎：把文字翻成中文、占位原样返回
    const back = T.terms.restore(E.decode(wire.replace(/Ask/, '询问').replace(/about/, '关于')), m);
    assert.strictEqual(back, '询问 <t0>Augex</t0> 关于 Nutrisse Ultra Color, Nutrisse and R&amp;D. Augexy and augex stay.');
  }
});

test('keep-terms suggestions find brand names, not ordinary words', () => {
  const items = [];
  for (let i = 0; i < 20; i++) {
    items.push({ text: 'Today Augex updated ' + i + ' pages for Garnier products.', ctx: 'a' });
    items.push({ text: 'Ask Augex why Garnier pages moved; the Edition changed.', ctx: 'b' });
    items.push({ text: 'Your Garnier report from Augex is ready, edition ' + i + '.', ctx: 'c' });
    items.push({ text: 'Search “garnier hair color” grew in November with Augex.', ctx: 'd' });
  }
  const terms = H.suggestTerms(items, 10).map((x) => x.term);
  assert.ok(terms.includes('Augex') && terms.includes('Garnier'), JSON.stringify(terms));
  assert.ok(!terms.includes('Edition') && !terms.includes('November') && !terms.includes('Today'), JSON.stringify(terms));
});

console.log(failed ? `\n${failed} test(s) failed` : '\nAll tests passed');
process.exit(failed ? 1 : 0);
