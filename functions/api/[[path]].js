/**
 * Cloudflare Pages Functions —— 翻译接口中转（可选）
 *
 *   GET  /api/ping                    健康检查，前端据此判断“中转线路”是否可用
 *   POST /api/google                  转发到 Google translateHtml
 *   POST /api/microsoft?to=..&from=.. 转发到 Microsoft Edge translatetext
 *
 * 仅允许转发到以上两个固定地址，不是通用代理。
 */
const GOOGLE_URL = 'https://translate-pa.googleapis.com/v1/translateHtml';
const GOOGLE_KEY = 'AIzaSyATBXajvzQLTDHEQbcpq0Ihe0vWDHmO520';
const MS_URL = 'https://edge.microsoft.com/translate/translatetext';
const MAX_BODY = 64 * 1024;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS }
  });
}

async function readBody(request) {
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_BODY) throw Object.assign(new Error('Payload too large'), { status: 413 });
  const text = await request.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error('Payload too large'), { status: 413 });
  return text;
}

async function forward(url, init) {
  const res = await fetch(url, init);
  const body = await res.text();
  return new Response(body, {
    status: res.status,
    headers: { 'Content-Type': res.headers.get('Content-Type') || 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...CORS }
  });
}

export async function onRequest({ request, params }) {
  const route = Array.isArray(params.path) ? params.path.join('/') : params.path || '';

  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });

  try {
    if (route === 'ping') return json({ ok: true, service: 'linguadoc-proxy', time: Date.now() });

    if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

    if (route === 'google') {
      const body = await readBody(request);
      return forward(GOOGLE_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json+protobuf', 'X-Goog-API-Key': GOOGLE_KEY },
        body
      });
    }

    if (route === 'microsoft') {
      const src = new URL(request.url);
      const qs = new URLSearchParams();
      const to = src.searchParams.get('to');
      const from = src.searchParams.get('from');
      if (!to || !/^[A-Za-z-]{2,10}$/.test(to)) return json({ error: 'Invalid "to"' }, 400);
      qs.set('to', to);
      if (from && /^[A-Za-z-]{2,10}$/.test(from)) qs.set('from', from);
      qs.set('isEnterpriseClient', 'false');
      const body = await readBody(request);
      // 必应接口会校验浏览器版本：转发访问者自己浏览器的 User-Agent
      const headers = { 'Content-Type': 'application/json' };
      const ua = request.headers.get('User-Agent');
      if (ua) headers['User-Agent'] = ua;
      return forward(`${MS_URL}?${qs}`, { method: 'POST', headers, body });
    }

    return json({ error: 'Not found' }, 404);
  } catch (err) {
    return json({ error: err.message || 'Proxy error' }, err.status || 502);
  }
}
