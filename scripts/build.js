#!/usr/bin/env node
/**
 * scripts/build.js — 生成多语言页面与 SEO 文件（无第三方依赖）
 *
 *   SITE_URL=https://your-domain.com node scripts/build.js
 *
 * 输入：public/index.html（英文页面，同时也是模板）、public/assets/js/i18n.js（中文文字与 SEO 文案）
 * 输出：
 *   public/index.html   刷新 <head> 中的 SEO 标签、结构化数据、语言列表（英文，默认语言）
 *   public/zh.html      中文版（部署后地址为 /zh）
 *   public/sitemap.xml  含 hreflang 的站点地图
 *   public/robots.txt
 *
 * 站点地址优先取环境变量 SITE_URL，其次 site.config.json 的 siteUrl。
 * site.config.json 中的 googleSiteVerification / bingSiteVerification 会写成站长平台验证用的 <meta> 标签。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, '..', 'public');
global.self = global;
const I18N = require(path.join(PUB, 'assets/js/i18n.js'));
const LANGS = require(path.join(PUB, 'assets/js/languages.js'));

const CONFIG_PATH = path.join(__dirname, '..', 'site.config.json');
const CONFIG = fs.existsSync(CONFIG_PATH) ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')) : {};
const src = fs.readFileSync(path.join(PUB, 'index.html'), 'utf8');
const prevCanonical = (/<link rel="canonical" href="([^"]+)"/.exec(src) || [])[1];
const SITE = (process.env.SITE_URL || CONFIG.siteUrl || (prevCanonical ? new URL(prevCanonical).origin : 'https://linguadoc.pages.dev')).replace(/\/+$/, '');
const URLS = { en: SITE + '/', zh: SITE + '/zh' };
const HTML_LANG = { en: 'en', zh: 'zh-CN' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const strip = (s) => s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/* ---------------- 把 data-i18n / data-i18n-attr 替换为中文 ---------------- */
function localize(html, dict) {
  const missing = new Set();
  const openRe = /<([a-zA-Z][\w-]*)\b[^>]*\bdata-i18n(?:-attr)?="[^"]*"[^>]*>/g;
  let out = '', pos = 0, m;
  while ((m = openRe.exec(html))) {
    const tagName = m[1].toLowerCase();
    let open = m[0];
    // 属性
    const am = /\bdata-i18n-attr="([^"]*)"/.exec(open);
    if (am) {
      am[1].split(';').filter(Boolean).forEach((pair) => {
        const [attr, id] = pair.split(':');
        if (!(id in dict)) { missing.add(id); return; }
        const re = new RegExp('(\\s' + attr.replace(/[-]/g, '\\-') + '=")[^"]*(")');
        if (!re.test(open)) throw new Error(`元素缺少属性 ${attr}（${id}）：${open.slice(0, 120)}`);
        open = open.replace(re, (all, a, b) => a + esc(dict[id]) + b);
      });
    }
    out += html.slice(pos, m.index) + open;
    pos = m.index + m[0].length;
    // 内容
    const tm = /\bdata-i18n="([^"]*)"/.exec(m[0]);
    if (tm) {
      const id = tm[1];
      const end = findClose(html, pos, tagName);
      if (end < 0) throw new Error('找不到闭合标签：' + m[0]);
      if (id in dict) out += dict[id]; else { missing.add(id); out += html.slice(pos, end); }
      pos = end;
      openRe.lastIndex = end;
    }
  }
  out += html.slice(pos);
  if (missing.size) throw new Error('i18n.js 缺少中文：' + [...missing].join(', '));
  return out;
}
function findClose(html, from, name) {
  const re = new RegExp('<(/?)' + name + '\\b[^>]*>', 'gi');
  re.lastIndex = from;
  let depth = 1, m;
  while ((m = re.exec(html))) {
    if (m[1]) { if (--depth === 0) return m.index; } else if (!/\/>$/.test(m[0])) depth++;
  }
  return -1;
}

/* ---------------- <head> SEO 区块 ---------------- */
function seoBlock(lang, bodyHtml) {
  const s = I18N.seo[lang];
  const url = URLS[lang];
  const faq = [];
  const faqRe = /<summary[^>]*>([\s\S]*?)<\/summary>\s*<div class="faq-a"[^>]*>([\s\S]*?)<\/div>/g;
  let m;
  while ((m = faqRe.exec(bodyHtml))) faq.push({ q: strip(m[1]), a: strip(m[2]) });
  const ld = {
    '@context': 'https://schema.org',
    '@graph': [
      { '@type': 'WebSite', '@id': SITE + '/#website', url: URLS.en, name: 'LinguaDoc', inLanguage: ['en', 'zh-CN'] },
      {
        '@type': 'WebApplication', '@id': url + '#app', name: s.appName, url, description: s.description,
        applicationCategory: 'UtilitiesApplication', operatingSystem: 'Any', browserRequirements: 'Requires JavaScript',
        inLanguage: HTML_LANG[lang], isAccessibleForFree: true, image: SITE + '/og-image.png',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }, featureList: s.features
      },
      { '@type': 'FAQPage', '@id': url + '#faq', inLanguage: HTML_LANG[lang], mainEntity: faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) }
    ]
  };
  const other = lang === 'en' ? 'zh' : 'en';
  return [
    `<!-- seo:start（由 scripts/build.js 生成，请勿手动修改） -->`,
    `  <title>${esc(s.title)}</title>`,
    `  <meta name="description" content="${esc(s.description)}" />`,
    `  <meta name="keywords" content="${esc(s.keywords)}" />`,
    `  <meta name="robots" content="index, follow, max-image-preview:large" />`,
    ...(CONFIG.googleSiteVerification ? [`  <meta name="google-site-verification" content="${esc(CONFIG.googleSiteVerification)}" />`] : []),
    ...(CONFIG.bingSiteVerification ? [`  <meta name="msvalidate.01" content="${esc(CONFIG.bingSiteVerification)}" />`] : []),
    `  <link rel="canonical" href="${url}" />`,
    `  <link rel="alternate" hreflang="en" href="${URLS.en}" />`,
    `  <link rel="alternate" hreflang="zh-CN" href="${URLS.zh}" />`,
    `  <link rel="alternate" hreflang="x-default" href="${URLS.en}" />`,
    `  <meta property="og:type" content="website" />`,
    `  <meta property="og:site_name" content="LinguaDoc" />`,
    `  <meta property="og:title" content="${esc(s.ogTitle)}" />`,
    `  <meta property="og:description" content="${esc(s.ogDescription)}" />`,
    `  <meta property="og:url" content="${url}" />`,
    `  <meta property="og:image" content="${SITE}/og-image.png" />`,
    `  <meta property="og:image:width" content="1200" />`,
    `  <meta property="og:image:height" content="630" />`,
    `  <meta property="og:image:alt" content="${esc(s.ogTitle)}" />`,
    `  <meta property="og:locale" content="${s.locale}" />`,
    `  <meta property="og:locale:alternate" content="${I18N.seo[other].locale}" />`,
    `  <meta name="twitter:card" content="summary_large_image" />`,
    `  <meta name="twitter:title" content="${esc(s.ogTitle)}" />`,
    `  <meta name="twitter:description" content="${esc(s.ogDescription)}" />`,
    `  <meta name="twitter:image" content="${SITE}/og-image.png" />`,
    `  <script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`,
    `  <!-- seo:end -->`
  ].join('\n');
}

/* ---------------- 语言列表（静态，便于搜索引擎收录） ---------------- */
function langCloud(lang) {
  const items = LANGS.list.map((l) => {
    const name = lang === 'zh' ? l.zh || l.name : l.en;
    return `<li lang="${l.code}">${esc(name)}</li>`;
  });
  return '<!-- build:langs -->' + items.join('') + '<!-- /build:langs -->';
}

function render(lang) {
  let html = src;
  html = html.replace(/<html lang="[^"]*">/, `<html lang="${HTML_LANG[lang]}">`);
  html = html.replace(/<!-- build:langs -->[\s\S]*?(?:<!-- \/build:langs -->|(?=<\/ul>))/, langCloud(lang));
  if (lang === 'zh') {
    html = localize(html, I18N.page);
    html = html.replace(/(<a [^>]*data-lang-link="en")\s+aria-current="page"/, '$1')
      .replace(/(<a [^>]*data-lang-link="zh")/, '$1 aria-current="page"')
      .replace(/<a class="brand" href="index.html"/, '<a class="brand" href="zh.html"');
  } else {
    localize(html, Object.assign({}, I18N.page)); // 仅校验中文是否齐全
  }
  const body = html.slice(html.indexOf('<body'));
  html = html.replace(/<!-- seo:start[\s\S]*?<!-- seo:end -->/, seoBlock(lang, body));
  return html;
}

const today = new Date().toISOString().slice(0, 10);
const outputs = {
  'index.html': render('en'),
  'zh.html': render('zh'),
  'sitemap.xml': `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${['en', 'zh'].map((l) => `  <url>
    <loc>${URLS[l]}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>${l === 'en' ? '1.0' : '0.9'}</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${URLS.en}" />
    <xhtml:link rel="alternate" hreflang="zh-CN" href="${URLS.zh}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${URLS.en}" />
  </url>`).join('\n')}
</urlset>
`,
  'robots.txt': `User-agent: *
Allow: /
Disallow: /api/

Sitemap: ${SITE}/sitemap.xml
`
};

for (const [name, content] of Object.entries(outputs)) fs.writeFileSync(path.join(PUB, name), content);
console.log(`✓ built for ${SITE}: ${Object.keys(outputs).join(', ')}`);
