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

function flash(msg, isError = false) {
  const box = document.getElementById('flash');
  box.replaceChildren(h('div', { class: 'msg' + (isError ? ' error' : '') }, msg));
  clearTimeout(flash.t);
  flash.t = setTimeout(() => box.replaceChildren(), 6000);
}

// 폼 제출: 기본 동작을 막고 입력값을 객체로 넘긴다. 오류는 안내 메시지로 보여 준다.
function onSubmit(form, fn) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    try { await fn(Object.fromEntries(new FormData(form).entries())); }
    catch (err) { flash(err.message, true); }
  });
  return form;
}
const field = (label, input) => h('label', {}, label, input);
const isRole = (...roles) => state.user && roles.includes(state.user.role);
const home = () => (isRole('STAFF', 'ADMIN') ? '#/office' : '#/items');

// ---------- 로그인·회원가입 ----------
function viewLogin() {
  const form = onSubmit(h('form', { class: 'stack' },
    field('학번 또는 학교 이메일', h('input', { name: 'id', required: true, autocomplete: 'username', placeholder: '202412345 또는 id@jbnu.ac.kr' })),
    field('비밀번호', h('input', { name: 'password', type: 'password', required: true, autocomplete: 'current-password' })),
    h('button', { type: 'submit' }, '로그인')), async (data) => {
    const { token, user } = await api('POST', '/api/auth/login', data);
    localStorage.setItem(TOKEN_KEY, token);
    state.user = user;
    location.hash = home();
  });
  return h('div', { class: 'card', style: 'max-width:460px;margin:0 auto' },
    h('h1', {}, '로그인'), form,
    h('p', { class: 'muted' }, '계정이 없나요? ', h('a', { href: '#/signup' }, '회원가입')));
}
page(/^\/login$/, viewLogin);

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
