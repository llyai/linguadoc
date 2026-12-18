/*!
 * languages.js — 语言列表及各引擎语言代码映射
 * g: Google 代码；m: Microsoft 代码（缺省同 code）；null 表示该引擎不支持
 */
(function (root) {
  'use strict';
  var LANGS = [
    { code: 'zh-CN', name: '中文（简体）', en: 'Chinese (Simplified)', m: 'zh-Hans' },
    { code: 'zh-TW', name: '中文（繁体）', en: 'Chinese (Traditional)', m: 'zh-Hant' },
    { code: 'en', name: '英语', en: 'English' },
    { code: 'ja', name: '日语', en: 'Japanese' },
    { code: 'ko', name: '韩语', en: 'Korean' },
    { code: 'fr', name: '法语', en: 'French' },
    { code: 'de', name: '德语', en: 'German' },
    { code: 'es', name: '西班牙语', en: 'Spanish' },
    { code: 'pt', name: '葡萄牙语', en: 'Portuguese' },
    { code: 'it', name: '意大利语', en: 'Italian' },
    { code: 'ru', name: '俄语', en: 'Russian' },
    { code: 'ar', name: '阿拉伯语', en: 'Arabic', rtl: true },
    { code: 'hi', name: '印地语', en: 'Hindi' },
    { code: 'th', name: '泰语', en: 'Thai' },
    { code: 'vi', name: '越南语', en: 'Vietnamese' },
    { code: 'id', name: '印尼语', en: 'Indonesian' },
    { code: 'ms', name: '马来语', en: 'Malay' },
    { code: 'tr', name: '土耳其语', en: 'Turkish' },
    { code: 'nl', name: '荷兰语', en: 'Dutch' },
    { code: 'pl', name: '波兰语', en: 'Polish' },
    { code: 'uk', name: '乌克兰语', en: 'Ukrainian' },
    { code: 'sv', name: '瑞典语', en: 'Swedish' },
    { code: 'da', name: '丹麦语', en: 'Danish' },
    { code: 'fi', name: '芬兰语', en: 'Finnish' },
    { code: 'no', name: '挪威语', en: 'Norwegian', m: 'nb' },
    { code: 'cs', name: '捷克语', en: 'Czech' },
    { code: 'sk', name: '斯洛伐克语', en: 'Slovak' },
    { code: 'el', name: '希腊语', en: 'Greek' },
    { code: 'he', name: '希伯来语', en: 'Hebrew', g: 'iw', rtl: true },
    { code: 'hu', name: '匈牙利语', en: 'Hungarian' },
    { code: 'ro', name: '罗马尼亚语', en: 'Romanian' },
    { code: 'bg', name: '保加利亚语', en: 'Bulgarian' },
    { code: 'hr', name: '克罗地亚语', en: 'Croatian' },
    { code: 'sr', name: '塞尔维亚语', en: 'Serbian', m: 'sr-Cyrl' },
    { code: 'sl', name: '斯洛文尼亚语', en: 'Slovenian' },
    { code: 'lt', name: '立陶宛语', en: 'Lithuanian' },
    { code: 'lv', name: '拉脱维亚语', en: 'Latvian' },
    { code: 'et', name: '爱沙尼亚语', en: 'Estonian' },
    { code: 'fa', name: '波斯语', en: 'Persian', rtl: true },
    { code: 'ur', name: '乌尔都语', en: 'Urdu', rtl: true },
    { code: 'bn', name: '孟加拉语', en: 'Bengali' },
    { code: 'ta', name: '泰米尔语', en: 'Tamil' },
    { code: 'te', name: '泰卢固语', en: 'Telugu' },
    { code: 'mr', name: '马拉地语', en: 'Marathi' },
    { code: 'gu', name: '古吉拉特语', en: 'Gujarati' },
    { code: 'fil', name: '菲律宾语', en: 'Filipino', g: 'tl' },
    { code: 'km', name: '高棉语', en: 'Khmer' },
    { code: 'lo', name: '老挝语', en: 'Lao' },
    { code: 'my', name: '缅甸语', en: 'Myanmar' },
    { code: 'mn', name: '蒙古语', en: 'Mongolian', m: 'mn-Cyrl' },
    { code: 'kk', name: '哈萨克语', en: 'Kazakh' },
    { code: 'uz', name: '乌兹别克语', en: 'Uzbek' },
    { code: 'sw', name: '斯瓦希里语', en: 'Swahili' },
    { code: 'af', name: '南非荷兰语', en: 'Afrikaans' },
    { code: 'ca', name: '加泰罗尼亚语', en: 'Catalan' },
    { code: 'ga', name: '爱尔兰语', en: 'Irish' },
    { code: 'is', name: '冰岛语', en: 'Icelandic' },
    { code: 'la', name: '拉丁语', en: 'Latin', m: null }
  ];

  var AUTO = { code: 'auto', name: '检测语言', en: 'Detect language' };
  // 显示名称跟随页面语言：zh 保存中文名，name 为当前界面语言下的名称
  var uiZh = !!(root.I18N && root.I18N.lang === 'zh');
  var byCode = {};
  LANGS.concat([AUTO]).forEach(function (l) { l.zh = l.name; if (!uiZh) l.name = l.en; });
  LANGS.forEach(function (l) { byCode[l.code] = l; });

  // 引擎返回的语言代码 -> 本地代码
  var ALIASES = { 'zh-Hans': 'zh-CN', 'zh-Hant': 'zh-TW', zh: 'zh-CN', 'zh-cn': 'zh-CN', 'zh-tw': 'zh-TW', iw: 'he', tl: 'fil', nb: 'no', 'sr-Cyrl': 'sr', 'mn-Cyrl': 'mn' };

  function find(code) {
    if (!code) return null;
    if (code === 'auto') return AUTO;
    return byCode[code] || byCode[ALIASES[code]] || byCode[String(code).split('-')[0]] || null;
  }

  function toEngine(code, engine) {
    if (code === 'auto') return 'auto';
    var l = byCode[code];
    if (!l) return code;
    if (engine === 'google') return l.g || l.code;
    return l.m === undefined ? l.code : l.m;
  }

  function supports(code, engine) { return code === 'auto' || toEngine(code, engine) !== null; }

  function isCJKLang(code) { return /^(zh|ja|ko)/.test(code || ''); }

  var api = { list: LANGS, AUTO: AUTO, find: find, toEngine: toEngine, supports: supports, isCJKLang: isCJKLang };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Languages = api;
})(typeof self !== 'undefined' ? self : this);
