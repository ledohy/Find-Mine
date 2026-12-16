'use strict';
// JBNU 분실물 찾기 — 화면(단일 페이지). 권한·상태 규칙의 최종 검사는 서버가 한다.

const TOKEN_KEY = 'jbnu-lost-token';
const state = { user: null, today: null, categories: [] };
const $view = document.getElementById('view');

// ---------- 유틸 ----------
// h('div', { class: 'x', onclick: fn }, 자식...) 으로 요소를 만든다. 문자열은 텍스트로 넣어 XSS를 막는다.
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

async function api(method, url, body) {
  const opt = { method, headers: {} };
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) opt.headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
  const res = await fetch(url, opt);
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data.error || {};
    const detail = e.fields ? ' ' + Object.values(e.fields).join(' ') : '';
    throw new Error((e.message || `요청 실패 (${res.status})`) + detail);
  }
  return data;
}

// ---------- 라우터 ----------
const routes = [];
const page = (pattern, view) => routes.push([pattern, view]);

async function route() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const query = new URLSearchParams(qs || '');
  for (const [pattern, view] of routes) {
    const m = path.match(pattern);
    if (!m) continue;
    try {
      $view.replaceChildren(await view(query, ...m.slice(1)));
    } catch (e) {
      $view.replaceChildren(h('div', { class: 'card empty' }, e.message));
    }
    return;
  }
  $view.replaceChildren(h('div', { class: 'card empty' }, '없는 페이지입니다.'));
}

window.addEventListener('hashchange', route);
(async () => {
  const me = await api('GET', '/api/auth/me').catch(() => ({}));
  Object.assign(state, { user: me.user || null, today: me.today, categories: me.categories || [] });
  route();
})();
