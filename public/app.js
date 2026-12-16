'use strict';
// Find Mine(전북대 분실물 찾기) — 화면(단일 페이지). 권한·상태 규칙의 최종 검사는 서버가 한다.

const TOKEN_KEY = 'jbnu-lost-token';
const state = { user: null, today: null, categories: [] };
const $view = document.getElementById('view');

// 화면 등록표: page(경로 정규식, 화면 함수). 각 화면 정의 바로 아래에서 등록하므로 맨 위에 둔다.
const routes = [];
const page = (pattern, view) => routes.push([pattern, view]);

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
  // 배열 안의 배열(예: [안내문, [목록, 더보기]])도 모두 펼쳐서 붙인다.
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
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
    // 토큰이 만료되었거나 계정이 사라졌으면 로그인 화면으로 보낸다.
    if (res.status === 401 && state.user) logout();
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

// 누르는 동안 버튼을 비활성화해 같은 요청이 두 번 가지 않게 한다(서버도 중복을 막는다).
function action(label, fn, cls) {
  const b = h('button', { class: cls, type: 'button' }, label);
  b.addEventListener('click', async () => {
    b.disabled = true;
    try { await fn(); } catch (e) { flash(e.message, true); } finally { b.disabled = false; }
  });
  return b;
}

function logout() {
  localStorage.removeItem(TOKEN_KEY);
  state.user = null;
  location.hash = '#/login';
}

// 역할별 메뉴
function renderHeader() {
  const links = !state.user ? [] : isRole('STAFF', 'ADMIN')
    ? [['#/office', '사무실 업무'], ['#/items', '습득물 보기'], ...(isRole('ADMIN') ? [['#/admin', '관리']] : [])]
    : [['#/items', '습득물 찾기'], ['#/deposit', '주운 물건 맡기기'], ['#/reports', '분실 신고'], ['#/my', '내 신청'], ['#/my-deposits', '내가 맡긴 물건'], ['#/offices', '사무실 안내']];
  // '#/my'가 '#/my-deposits'까지 켜지지 않도록 경로 단위로 비교한다.
  const cur = location.hash.split('?')[0];
  const isActive = (href) => cur === href || cur.startsWith(href + '/');
  document.getElementById('nav').replaceChildren(...links.map(([href, t]) =>
    h('a', { href, class: isActive(href) ? 'active' : null, 'aria-current': isActive(href) ? 'page' : null }, t)));
  const roleName = { USER: '학생', STAFF: '사무실 담당자', ADMIN: '관리자' };
  document.getElementById('who').replaceChildren(...(state.user ? [
    h('a', { href: '#/me', class: 'me' }, `${state.user.name} (${roleName[state.user.role]})`),
    action('로그아웃', async () => logout(), 'secondary'),
  ] : []));
}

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

function viewSignup() {
  const form = onSubmit(h('form', { class: 'stack' },
    field('학번 (9자리)', h('input', { name: 'student_no', required: true, pattern: '[0-9]{9}', inputmode: 'numeric', placeholder: '202412345' })),
    field('학교 이메일', h('input', { name: 'email', type: 'email', required: true, placeholder: 'id@jbnu.ac.kr' })),
    field('이름', h('input', { name: 'name', required: true, maxlength: 30 })),
    field('비밀번호 (8자 이상)', h('input', { name: 'password', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    h('button', { type: 'submit' }, '가입하기')), async (data) => {
    await api('POST', '/api/auth/signup', data);
    flash('가입했습니다. 학번이나 이메일로 로그인하세요.');
    location.hash = '#/login';
  });
  return h('div', { class: 'card', style: 'max-width:460px;margin:0 auto' },
    h('h1', {}, '회원가입'),
    h('p', { class: 'muted' }, '전북대 학번과 @jbnu.ac.kr 이메일로 가입합니다.'), form,
    h('p', { class: 'muted' }, h('a', { href: '#/login' }, '← 로그인')));
}
page(/^\/signup$/, viewSignup);

// ---------- 습득물 찾기 (목록) ----------
const ITEM_STATUS = {
  DEPOSIT_REQUESTED: '접수 대기', DEPOSIT_REJECTED: '접수 거절', DEPOSIT_CANCELED: '맡기기 취소',
  STORED: '보관 중', RESERVED: '반환 예정', RETURNED: '반환 완료', DISPOSED: '폐기',
};
const itemBadge = (s) => h('span', { class: `badge i-${s}` }, ITEM_STATUS[s] || s);

// 습득일로부터 며칠 지났는지(보관 기간 안내)
function daysSince(date) {
  return Math.round((Date.parse(state.today + 'T00:00:00Z') - Date.parse(date + 'T00:00:00Z')) / 86400000);
}

function itemCard(it) {
  const d = daysSince(it.found_at);
  return h('div', { class: 'card item' },
    h('div', { class: 'muted' }, `${it.category} · ${it.found_at} 습득 · ${d === 0 ? '오늘' : `${d}일 전`}`),
    h('h2', { style: 'margin:2px 0 4px' }, it.title),
    h('p', { class: 'muted', style: 'margin:0' }, `${it.found_place}에서 발견`),
    h('p', {}, it.public_desc || ''),
    h('p', { class: 'muted' }, '보관: ', h('b', {}, it.office_name)),
    it.already_claimed ? h('p', { class: 'hint' }, '✓ 이미 신청한 물건') : null,
    h('a', { href: `#/items/${it.id}` }, '자세히 보기 →'));
}

// 분류 칩: 누르면 그 분류만 보인다.
function categoryChips(current, toHash) {
  return h('div', { class: 'chips' },
    [['', '전체'], ...state.categories.map((c) => [c, c])].map(([v, t]) =>
      h('a', { href: toHash(v), class: 'chip' + (v === current ? ' active' : '') }, t)));
}

// ---------- 지도 보기 ----------
// 팝업: 사무실 정보와 분류별 개수, 그 사무실 물건만 목록으로 보기 링크
function officePopup(o) {
  const cats = Object.entries(o.categories || {});
  return h('div', { class: 'popup' },
    h('b', {}, o.name), h('div', { class: 'muted' }, `${o.building} ${o.room} · ☎ ${o.phone || '-'}`),
    h('div', { class: 'muted' }, o.hours),
    cats.length ? h('ul', {}, cats.map(([c, n]) => h('li', {}, `${c} ${n}개`))) : h('p', {}, '보관 중인 물건이 없습니다.'),
    h('a', { href: `#/items?office_id=${o.id}` }, `목록으로 보기 (${o.stored_count}개) →`));
}
const CAMPUS_CENTER = [35.8465, 127.1310]; // 전북대 전주캠퍼스

// 한 지점만 보여 주는 작은 지도(상세 화면의 보관 위치)
function miniMap(lat, lng, label) {
  if (lat == null) return null;
  return MapKit.draw(h('div', { class: 'map mini' }), { center: [lat, lng], spot: true, scroll: false },
    (m) => m.label({ lat, lng, text: label }));
}

// 사무실마다 마커를 놓고, 보관 중인 물건 수를 표시한다.
function officeMap(offices, { category } = {}) {
  return MapKit.draw(h('div', { id: 'map', class: 'map' }), { center: CAMPUS_CENTER }, (m) => {
    // 익산 특성화캠퍼스까지 한 화면에 넣으면 너무 작아지므로 전주캠퍼스 사무실에 맞춘다(없으면 전체).
    const near = offices.filter((o) => Math.abs(o.lat - CAMPUS_CENTER[0]) < 0.03 && Math.abs(o.lng - CAMPUS_CENTER[1]) < 0.03);
    m.fit((near.length ? near : offices).map((o) => [o.lat, o.lng]));
    for (const o of offices) {
      const n = category ? (o.categories[category] || 0) : o.stored_count;
      m.countPin({ lat: o.lat, lng: o.lng, n, title: o.name, popup: officePopup(o) });
    }
  });
}
function withParam(query, key, value) {
  const q = new URLSearchParams(query);
  if (value) q.set(key, value); else q.delete(key);
  const s = q.toString();
  return `#/items${s ? '?' + s : ''}`;
}

async function viewItems(query) {
  const category = query.get('category') || '';
  const params = new URLSearchParams();
  for (const k of ['category', 'q', 'office_id', 'sort']) if (query.get(k)) params.set(k, query.get(k));
  const [{ items }, { offices }] = await Promise.all([api('GET', `/api/items?${params}`), api('GET', '/api/offices')]);
  const toHash = (v) => withParam(query, 'category', v);
  const search = h('form', { class: 'search' },
    h('input', { name: 'q', placeholder: '물품명·설명·습득 장소 검색', value: query.get('q') || '' }),
    h('select', { name: 'office_id' }, h('option', { value: '' }, '모든 사무실'),
      offices.map((o) => h('option', { value: o.id, selected: String(o.id) === query.get('office_id') }, `${o.name} (${o.stored_count})`))),
    h('select', { name: 'sort' }, h('option', { value: '' }, '최근 습득순'), h('option', { value: 'old', selected: query.get('sort') === 'old' }, '오래된 순')),
    h('button', { type: 'submit' }, '검색'));
  search.addEventListener('submit', (e) => {
    e.preventDefault();
    const d = new FormData(search);
    const q = new URLSearchParams(query);
    for (const k of ['q', 'office_id', 'sort']) { if (d.get(k)) q.set(k, d.get(k)); else q.delete(k); }
    location.hash = `#/items${q.toString() ? '?' + q : ''}`;
  });
  return h('div', {},
    h('h1', {}, '습득물 찾기'),
    h('p', { class: 'muted' }, '학부사무실에 맡겨진 물건입니다. 내 물건이면 자세히 보기에서 신청하세요.'),
    search,
    categoryChips(category, toHash),
    viewTabs(query),
    query.get('view') === 'map'
      ? [officeMap(offices, { category }), h('p', { class: 'muted' }, '숫자는 사무실에 보관 중인 물건 수입니다. 마커를 누르면 분류별 개수를 볼 수 있습니다. 익산 특성화캠퍼스는 지도를 축소하면 보입니다.')]
      : items.length
        ? [h('p', { class: 'muted' }, `보관 중인 습득물 ${items.length}건${items.length === PAGE ? ' 이상' : ''}`),
          moreList(params, items)]
        : h('div', { class: 'card empty' }, '조건에 맞는 습득물이 없습니다.'));
}

// 60개씩 받아 오고, 더 있으면 '더 보기' 버튼으로 이어서 불러온다.
const PAGE = 60;
function moreList(params, first) {
  const grid = h('div', { class: 'grid' }, first.map(itemCard));
  let offset = first.length;
  const more = action('더 보기', async () => {
    const p = new URLSearchParams(params);
    p.set('offset', offset);
    const { items } = await api('GET', `/api/items?${p}`);
    grid.append(...items.map(itemCard));
    offset += items.length;
    if (items.length < PAGE) more.remove();
  }, 'secondary');
  return [grid, first.length === PAGE ? h('p', { style: 'text-align:center' }, more) : null];
}

// 목록으로 보기 / 지도로 보기 탭
function viewTabs(query) {
  const cur = query.get('view') === 'map' ? 'map' : 'list';
  return h('div', { class: 'tabs' },
    h('a', { href: withParam(query, 'view', ''), class: cur === 'list' ? 'active' : null }, '☰ 목록으로 보기'),
    h('a', { href: withParam(query, 'view', 'map'), class: cur === 'map' ? 'active' : null }, '🗺 지도로 보기'));
}
page(/^\/items$/, viewItems);

// ---------- 습득물 상세 ----------
async function viewItemDetail(_q, id) {
  const { item } = await api('GET', `/api/items/${id}`);
  return h('div', {},
    h('p', {}, h('a', { href: '#/items' }, '← 습득물 찾기')),
    h('h1', {}, item.title, ' ', itemBadge(item.status)),
    h('div', { class: 'grid' },
      h('div', { class: 'card' },
        h('p', {}, h('b', {}, '분류 '), item.category),
        h('p', {}, h('b', {}, '습득 '), `${item.found_at} · ${item.found_place}`),
        h('p', {}, item.public_desc || ''),
        item.secret_note ? h('p', { class: 'secret' }, h('b', {}, '비공개 특징(담당자만) '), item.secret_note) : null),
      h('div', { class: 'card' },
        h('h2', { style: 'margin-top:0' }, '보관 장소'),
        h('p', {}, h('b', {}, item.office_name)),
        h('p', { class: 'muted' }, `${item.office_building} ${item.office_room || ''}`),
        h('p', { class: 'muted' }, `☎ ${item.office_phone || '-'} · ${item.office_hours}`),
        miniMap(item.lat, item.lng, item.office_name)),
      item.secret_note !== undefined || item.is_finder ? await itemHistoryCard(item.id) : null,
      item.my_claim && ['REQUESTED', 'APPROVED'].includes(item.my_claim.status)
        ? h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, '이미 신청한 물건입니다'),
          h('p', {}, '내 신청 상태: ', claimBadge(item.my_claim.status)),
          h('a', { href: `#/claims/${item.my_claim.id}` }, '내 신청 보기 →'))
        : item.is_finder ? h('div', { class: 'card empty' }, '내가 맡긴 물건입니다.')
          : item.status === 'STORED' && isRole('USER') ? await claimForm(item) : null));
}

// 담당자·습득자에게만 보이는 물품 이력
async function itemHistoryCard(id) {
  const { history } = await api('GET', `/api/items/${id}/history`);
  return h('div', { class: 'card wide' }, h('h2', { style: 'margin-top:0' }, '물품 처리 이력'), historyTable(history));
}

// 소유 신청 폼: 본인만 아는 특징을 적는다. 진행 중인 내 분실 신고가 있으면 연결할 수 있다.
async function claimForm(item) {
  const { reports } = await api('GET', '/api/reports/me');
  const open = reports.filter((r) => r.status === 'OPEN');
  const form = onSubmit(h('form', { class: 'stack' },
    field('본인만 아는 특징 (10자 이상)', h('textarea', { name: 'proof_text', required: true, minlength: 10, maxlength: 500, rows: 4,
      placeholder: '예: 케이스 안쪽에 노란 별 스티커가 붙어 있어요' })),
    field('연락처', h('input', { name: 'contact', required: true, maxlength: 100, placeholder: '전화번호 또는 이메일' })),
    open.length ? field('내 분실 신고와 연결 (선택)', h('select', { name: 'lost_report_id' }, h('option', { value: '' }, '연결 안 함'),
      open.map((r) => h('option', { value: r.id }, `${r.lost_at} ${r.title}`)))) : null,
    h('button', { type: 'submit' }, '내 물건이에요 (소유 신청)')), async (data) => {
    await api('POST', `/api/items/${item.id}/claims`, data);
    flash('신청했습니다. 사무실 담당자가 특징을 확인한 뒤 승인합니다.');
    location.hash = '#/my';
  });
  return h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, '내 물건인가요?'),
    h('p', { class: 'muted' }, '공개되지 않은 특징을 적어 주세요. 담당자가 실제 물건과 비교합니다.'), form);
}
page(/^\/items\/(\d+)$/, viewItemDetail);

// ---------- 내 신청 ----------
const CLAIM_STATUS = { REQUESTED: '확인 대기', APPROVED: '승인 · 수령하러 오세요', COMPLETED: '수령 완료', REJECTED: '거절', CANCELED: '취소' };
const claimBadge = (s) => h('span', { class: `badge c-${s}` }, CLAIM_STATUS[s] || s);

function table(heads, rows, emptyText) {
  if (!rows.length) return h('div', { class: 'card empty' }, emptyText);
  return h('div', { class: 'table-wrap' },
    h('table', {}, h('thead', {}, h('tr', {}, heads.map((t) => h('th', {}, t)))), h('tbody', {}, rows)));
}

async function viewMy() {
  const { claims } = await api('GET', '/api/claims/me');
  const rows = claims.map((c) => h('tr', {},
    h('td', {}, h('a', { href: `#/claims/${c.id}` }, `#${c.id}`)),
    h('td', {}, c.item_title),
    h('td', {}, c.office_name),
    h('td', {}, claimBadge(c.status), c.reject_reason ? h('div', { class: 'muted' }, `사유: ${c.reject_reason}`) : null,
      c.status === 'APPROVED'
        ? h('div', { class: 'pickup' }, `${c.office_building} ${c.office_room || ''} · ${c.office_hours} · ☎ ${c.office_phone || '-'}에서 학생증을 들고 수령하세요.`)
        : null),
    h('td', {}, h('div', { class: 'actions' }, c.status === 'REQUESTED' ? [
      action('연락처 수정', async () => {
        const contact = window.prompt('새 연락처', c.contact); if (contact === null) return;
        await api('PATCH', `/api/claims/${c.id}`, { contact }); flash('수정했습니다.'); route();
      }, 'secondary'),
      action('취소', async () => {
        if (!window.confirm('신청을 취소할까요?')) return;
        await api('POST', `/api/claims/${c.id}/cancel`, {}); flash('취소했습니다.'); route();
      }, 'danger'),
    ] : []))));
  return h('div', {}, h('h1', {}, '내 소유 신청'),
    table(['번호', '물품', '보관 사무실', '상태', ''], rows, '신청 내역이 없습니다.'));
}
page(/^\/my$/, viewMy);

// ---------- 이력 표 (물품·신청·신고 공통) ----------
const ACTION = {
  DEPOSIT: '맡기기 등록', REGISTER: '담당자 등록', RECEIVE: '접수', REJECT_DEPOSIT: '접수 거절', CANCEL_DEPOSIT: '맡기기 취소',
  DISPOSE: '폐기', RESERVE: '반환 예정', RETURN: '반환', RESTORE: '다시 보관',
  APPLY: '소유 신청', CANCEL: '취소', APPROVE: '승인', REJECT: '거절', AUTO_REJECT: '자동 거절', COMPLETE: '수령 확인', REVOKE: '회수',
  REPORT: '분실 신고', CLOSE: '신고 종료', RESOLVE: '찾음',
};
const kst = (iso) => new Date(iso).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', hour12: false });
function historyTable(list) {
  return table(['시각', '처리', '처리자', '사유'], list.map((x) => h('tr', {},
    h('td', {}, kst(x.created_at)), h('td', {}, ACTION[x.action] || x.action),
    h('td', {}, x.actor_name), h('td', {}, x.reason || ''))), '이력이 없습니다.');
}

async function viewClaim(_q, id) {
  const { claim: c, history } = await api('GET', `/api/claims/${id}`);
  return h('div', {},
    h('p', {}, h('a', { href: isRole('USER') ? '#/my' : '#/office/claims' }, '← 목록')),
    h('h1', {}, `소유 신청 #${c.id} · ${c.item_title}`),
    h('div', { class: 'card' },
      h('p', {}, '상태: ', claimBadge(c.status), ' · 물품: ', itemBadge(c.item_status)),
      h('p', {}, '보관: ', c.office_name),
      h('p', {}, '신청자: ', `${c.user_name} (${c.user_student_no}) · 연락처 ${c.contact}`),
      h('p', {}, '신청자가 적은 특징: ', c.proof_text),
      c.item_secret_note ? h('p', { class: 'secret' }, '물품의 비공개 특징: ', c.item_secret_note) : null,
      c.reject_reason ? h('p', {}, '거절 사유: ', c.reject_reason) : null),
    h('h2', {}, '처리 이력'), historyTable(history));
}
page(/^\/claims\/(\d+)$/, viewClaim);

// ---------- 주운 물건 맡기기 ----------
function itemFields(offices, v = {}) {
  return [
    field('물품명', h('input', { name: 'title', required: true, maxlength: 50, value: v.title || '', placeholder: '예: 검은색 무선 이어폰 케이스' })),
    field('분류', h('select', { name: 'category', required: true },
      state.categories.map((c) => h('option', { value: c, selected: c === v.category }, c)))),
    field('주운 장소', h('input', { name: 'found_place', required: true, maxlength: 100, value: v.found_place || '', placeholder: '예: 공대 7호관 2층 복도' })),
    field('주운 날짜', h('input', { name: 'found_at', type: 'date', required: true, max: state.today, value: v.found_at || state.today })),
    offices ? field('맡길 학부사무실', h('select', { name: 'office_id', required: true },
      offices.map((o) => h('option', { value: o.id }, `${o.name} (${o.building})`)))) : null,
    field('공개 설명', h('input', { name: 'public_desc', maxlength: 500, value: v.public_desc || '', placeholder: '누구나 볼 수 있는 설명' })),
  ];
}

// 학과 이름을 입력하면 그 학과의 단과대학 사무실을 골라 준다(datalist 자동완성).
function deptPicker(departments, onPick) {
  const listId = 'dept-list';
  const input = h('input', { list: listId, placeholder: '학과 이름 입력 (예: 전자공학부)', autocomplete: 'off' });
  const hint = h('div', { class: 'hint' });
  input.addEventListener('change', () => {
    const d = departments.find((x) => x.name === input.value.trim());
    if (!d) { hint.textContent = '목록에 있는 학과 이름을 골라 주세요.'; return; }
    if (!d.office_id) { hint.textContent = `${d.name}은(는) 단과대학 사무실이 없어요. 가까운 사무실을 직접 골라 주세요.`; return; }
    onPick(d.office_id);
    hint.textContent = `${d.college} → ${d.office_name}`;
  });
  return h('div', {}, field('학과로 사무실 찾기 (선택)', input),
    h('datalist', { id: listId }, departments.map((d) => h('option', { value: d.name }, d.college))), hint);
}

async function viewDeposit() {
  const [{ offices }, { departments }] = await Promise.all([api('GET', '/api/offices'), api('GET', '/api/departments')]);
  const pickOffice = (id) => { form.querySelector('[name=office_id]').value = String(id); };
  const form = onSubmit(h('form', { class: 'stack' },
    deptPicker(departments, (id) => pickOffice(id)),
    ...itemFields(offices),
    field('주인만 알 만한 특징 (선택, 담당자만 봄)', h('input', { name: 'secret_note', maxlength: 500, placeholder: '예: 안쪽에 스티커' })),
    h('button', { type: 'submit' }, '맡기기 등록')), async (data) => {
    await api('POST', '/api/items/deposits', data);
    flash('등록했습니다. 선택한 사무실에 물건을 가져다 주세요. 담당자가 접수하면 목록에 공개됩니다.');
    location.hash = '#/my-deposits';
  });
  return h('div', {}, h('h1', {}, '주운 물건 맡기기'),
    h('p', { class: 'muted' }, '가까운 학부사무실을 골라 등록한 뒤 물건을 가져다 주세요. 학과와 상관없이 맡길 수 있습니다.'),
    h('div', { class: 'card' }, form));
}
page(/^\/deposit$/, viewDeposit);

async function viewMyDeposits() {
  const { items } = await api('GET', '/api/items/deposits/me');
  const rows = items.map((it) => h('tr', {},
    h('td', {}, h('a', { href: `#/items/${it.id}` }, it.title)),
    h('td', {}, it.office_name),
    h('td', {}, it.found_at),
    h('td', {}, itemBadge(it.status), it.reject_reason ? h('div', { class: 'muted' }, `사유: ${it.reject_reason}`) : null),
    h('td', {}, it.status === 'DEPOSIT_REQUESTED' ? action('취소', async () => {
      if (!window.confirm('맡기기를 취소할까요?')) return;
      await api('POST', `/api/items/${it.id}/cancel-deposit`, {}); flash('취소했습니다.'); route();
    }, 'danger') : null)));
  return h('div', {}, h('h1', {}, '내가 맡긴 물건'),
    h('p', {}, h('a', { href: '#/deposit' }, '+ 새로 맡기기')),
    table(['물품', '사무실', '주운 날짜', '상태', ''], rows, '맡긴 물건이 없습니다.'));
}
page(/^\/my-deposits$/, viewMyDeposits);

// ---------- 분실 신고 ----------
const REPORT_STATUS = { OPEN: '찾는 중', RESOLVED: '찾음', CLOSED: '종료' };
const reportBadge = (s) => h('span', { class: `badge r-${s}` }, REPORT_STATUS[s] || s);

async function viewReports() {
  const { reports } = await api('GET', '/api/reports/me');
  const form = onSubmit(h('form', { class: 'stack' },
    field('무엇을 잃어버렸나요?', h('input', { name: 'title', required: true, maxlength: 50, placeholder: '예: 갈색 가죽 카드지갑' })),
    field('분류', h('select', { name: 'category' }, state.categories.map((c) => h('option', { value: c }, c)))),
    field('언제', h('input', { name: 'lost_at', type: 'date', required: true, max: state.today, value: state.today })),
    field('어디서', h('input', { name: 'lost_place', required: true, maxlength: 100, placeholder: '예: 중앙도서관 2층 열람실' })),
    field('설명 (선택)', h('textarea', { name: 'description', maxlength: 500, rows: 3 })),
    h('button', { type: 'submit' }, '분실 신고 등록')), async (data) => {
    const { report } = await api('POST', '/api/reports', data);
    flash('등록했습니다. 비슷한 습득물을 확인해 보세요.');
    location.hash = `#/reports/${report.id}`;
  });
  const rows = reports.map((r) => h('tr', {},
    h('td', {}, h('a', { href: `#/reports/${r.id}` }, r.title)),
    h('td', {}, r.category), h('td', {}, r.lost_at), h('td', {}, r.lost_place),
    h('td', {}, reportBadge(r.status), r.match_count ? h('div', {}, h('a', { href: `#/reports/${r.id}`, class: 'hint' }, `비슷한 물건 ${r.match_count}건 →`)) : null)));
  return h('div', {}, h('h1', {}, '분실 신고'),
    h('p', { class: 'muted' }, '언제, 어디서, 무엇을 잃어버렸는지 남겨 두면 비슷한 습득물을 찾아 드립니다.'),
    h('div', { class: 'grid' }, h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, '새 분실 신고'), form),
      h('div', {}, h('h2', { style: 'margin-top:0' }, '내 분실 신고'), table(['무엇', '분류', '언제', '어디서', '상태'], rows, '등록한 분실 신고가 없습니다.'))));
}
page(/^\/reports$/, viewReports);

async function viewReport(_q, id) {
  const [{ report: r, history }, { items }] = await Promise.all([
    api('GET', `/api/reports/${id}`), api('GET', `/api/reports/${id}/matches`),
  ]);
  return h('div', {},
    h('p', {}, h('a', { href: '#/reports' }, '← 분실 신고')),
    h('h1', {}, r.title, ' ', reportBadge(r.status)),
    h('div', { class: 'card' },
      h('p', {}, h('b', {}, '언제 '), r.lost_at, ' · ', h('b', {}, '어디서 '), r.lost_place, ' · ', h('b', {}, '분류 '), r.category),
      r.description ? h('p', {}, r.description) : null,
      r.status === 'OPEN' ? h('div', { class: 'actions' },
        action('찾았어요 / 그만 찾기', async () => {
          if (!window.confirm('분실 신고를 종료할까요?')) return;
          await api('POST', `/api/reports/${r.id}/close`, {}); flash('종료했습니다.'); route();
        }, 'secondary')) : null),
    r.status === 'OPEN' ? [
      h('h2', {}, `비슷한 습득물 ${items.length}건`),
      h('p', { class: 'muted' }, '같은 분류에서 잃어버린 날 이후 30일 안에 들어온 물건입니다. 내 물건이면 신청하세요.'),
      items.length ? h('div', { class: 'grid' }, items.map(itemCard)) : h('div', { class: 'card empty' }, '아직 비슷한 습득물이 없습니다. 새 물건이 들어오면 다시 확인해 주세요.'),
    ] : null,
    h('h2', {}, '이력'), historyTable(history));
}
page(/^\/reports\/(\d+)$/, viewReport);

// ---------- 사무실 업무 (담당자) ----------
// 담당자 메뉴: 처리할 일이 몇 건 있는지 숫자로 보여 준다.
function officeMenu(cur) {
  const nav = h('div', { class: 'tabs' }, [['#/office', '물품 접수·보관', 'deposit'], ['#/office/claims', '소유 신청 처리', 'claim'], ['#/office/register', '직접 등록']]
    .map(([href, t, key]) => h('a', { href, class: href === cur ? 'active' : null }, t, key ? h('span', { class: 'count', 'data-key': key }) : null)));
  Promise.all([api('GET', '/api/office/items?status=DEPOSIT_REQUESTED'), api('GET', '/api/claims?status=REQUESTED')])
    .then(([d, c]) => {
      for (const [key, n] of [['deposit', d.items.length], ['claim', c.claims.length]]) {
        const el = nav.querySelector(`[data-key=${key}]`);
        if (el && n) el.textContent = String(n);
      }
    })
    .catch(() => {});
  return nav;
}

async function viewOffice(query) {
  const status = query.get('status') ?? 'DEPOSIT_REQUESTED';
  const qs = new URLSearchParams();
  if (status) qs.set('status', status);
  if (query.get('older_than')) qs.set('older_than', query.get('older_than'));
  const { items } = await api('GET', `/api/office/items?${qs}`);
  const old = query.get('older_than') || '';
  const tabs = h('div', { class: 'tabs sub' }, [['DEPOSIT_REQUESTED', '접수 대기'], ['STORED', '보관 중'], ['RESERVED', '반환 예정'], ['', '전체']]
    .map(([s, t]) => h('a', { href: `#/office?status=${s}`, class: s === status && !old ? 'active' : null }, t)),
    h('a', { href: '#/office?status=STORED&older_than=180', class: old ? 'active' : null }, '보관 6개월 경과(폐기 후보)'));
  const rows = items.map((it) => h('tr', {},
    h('td', {}, h('a', { href: `#/items/${it.id}` }, it.title), h('div', { class: 'muted' }, `${it.category} · ${it.found_at} · ${it.found_place}`)),
    h('td', {}, it.finder_name ? `${it.finder_name} (${it.finder_student_no})` : '담당자 등록'),
    h('td', {}, it.secret_note || '-'),
    h('td', {}, itemBadge(it.status),
      it.pending_claims ? h('div', {}, h('a', { href: `#/office/claims?status=REQUESTED&item_id=${it.id}`, class: 'hint' }, `확인 대기 신청 ${it.pending_claims}건 →`)) : null),
    h('td', {}, h('div', { class: 'actions' }, officeItemActions(it)))));
  return h('div', {}, h('h1', {}, '사무실 업무'), officeMenu('#/office'), tabs,
    table(['물품', '습득자', '비공개 특징', '상태', '처리'], rows, '해당 상태의 물품이 없습니다.'));
}

function officeItemActions(it) {
  const post = async (path, body, msg) => { await api('POST', `/api/items/${it.id}/${path}`, body); flash(msg); route(); };
  if (it.status === 'DEPOSIT_REQUESTED') return [
    action('접수', async () => {
      const secret = window.prompt('물건을 받았나요? 주인 확인용 비공개 특징을 적어 두세요(선택)', it.secret_note || '');
      if (secret === null) return;
      await post('receive', { secret_note: secret }, '접수했습니다. 목록에 공개됩니다.');
    }),
    action('접수 거절', async () => {
      const reason = window.prompt('거절 사유'); if (reason === null) return;
      await post('reject-deposit', { reason }, '접수를 거절했습니다.');
    }, 'danger'),
  ];
  if (it.status === 'STORED') return [
    action('수정', async () => {
      const public_desc = window.prompt('공개 설명', it.public_desc); if (public_desc === null) return;
      const secret_note = window.prompt('비공개 특징', it.secret_note); if (secret_note === null) return;
      await api('PATCH', `/api/items/${it.id}`, { public_desc, secret_note }); flash('수정했습니다.'); route();
    }, 'secondary'),
    action('폐기', async () => {
      const reason = window.prompt('폐기 사유 (대기 중인 소유 신청은 모두 거절됩니다)', '보관 기한 경과'); if (reason === null) return;
      await post('dispose', { reason }, '폐기했습니다.');
    }, 'danger'),
    action('삭제', async () => {
      if (!window.confirm('오등록이라 삭제할까요? 신청 기록이 있으면 삭제되지 않습니다.')) return;
      await api('DELETE', `/api/items/${it.id}`); flash('삭제했습니다.'); route();
    }, 'danger'),
  ];
  return [];
}
page(/^\/office$/, viewOffice);

async function viewOfficeClaims(query) {
  const status = query.get('status') ?? 'REQUESTED';
  const qs = new URLSearchParams();
  if (status) qs.set('status', status);
  if (query.get('item_id')) qs.set('item_id', query.get('item_id'));
  const { claims } = await api('GET', `/api/claims?${qs}`);
  const post = async (c, act, body, msg) => { const r = await api('POST', `/api/claims/${c.id}/${act}`, body); flash(msg(r)); route(); };
  const tabs = h('div', { class: 'tabs sub' }, [['REQUESTED', '확인 대기'], ['APPROVED', '수령 대기'], ['', '전체']]
    .map(([s, t]) => h('a', { href: `#/office/claims?status=${s}`, class: s === status ? 'active' : null }, t)));
  const rows = claims.map((c) => {
    const btns = [];
    if (c.status === 'REQUESTED') {
      btns.push(action('승인', () => post(c, 'approve', {}, (r) =>
        `#${c.id} 승인했습니다.` + (r.autoRejected.length ? ` 같은 물품의 다른 신청 ${r.autoRejected.length}건은 자동 거절되었습니다.` : ''))));
      btns.push(action('거절', async () => {
        const reason = window.prompt('거절 사유'); if (reason === null) return;
        await post(c, 'reject', { reason }, () => `#${c.id} 거절했습니다.`);
      }, 'danger'));
    }
    if (c.status === 'APPROVED') {
      btns.push(action('수령 확인', () => post(c, 'complete', {}, () => `#${c.id} 반환을 완료했습니다.`)));
      btns.push(action('회수', async () => {
        const reason = window.prompt('회수 사유 (예: 2주간 찾아가지 않음)'); if (reason === null) return;
        await post(c, 'revoke', { reason }, () => `#${c.id} 회수했습니다. 물품이 다시 보관 중이 됩니다.`);
      }, 'danger'));
    }
    return h('tr', {},
      h('td', {}, h('a', { href: `#/claims/${c.id}` }, `#${c.id}`)),
      h('td', {}, c.item_title, h('div', {}, itemBadge(c.item_status))),
      h('td', {}, `${c.user_name}`, h('div', { class: 'muted' }, `${c.user_student_no} · ${c.contact}`)),
      h('td', {}, h('div', { class: 'compare' },
        h('div', {}, h('b', {}, '신청자 설명'), c.proof_text),
        h('div', {}, h('b', {}, '비공개 특징'), c.item_secret_note || '-'))),
      h('td', {}, claimBadge(c.status)),
      h('td', {}, h('div', { class: 'actions' }, btns)));
  });
  return h('div', {}, h('h1', {}, '사무실 업무'), officeMenu('#/office/claims'),
    h('p', { class: 'muted' }, '신청자 설명과 비공개 특징을 비교해 승인하세요. 승인하면 같은 물품의 다른 대기 신청은 자동 거절됩니다.'),
    tabs, table(['번호', '물품', '신청자', '특징 비교', '상태', '처리'], rows, '해당 상태의 신청이 없습니다.'));
}
page(/^\/office\/claims$/, viewOfficeClaims);

async function viewOfficeRegister() {
  const offices = isRole('ADMIN') ? (await api('GET', '/api/offices')).offices : null;
  const form = onSubmit(h('form', { class: 'stack' },
    ...itemFields(offices),
    field('비공개 특징 (주인 확인용, 담당자만 봄)', h('input', { name: 'secret_note', maxlength: 500 })),
    h('button', { type: 'submit' }, '보관 물품으로 등록')), async (data) => {
    await api('POST', '/api/items', data);
    flash('등록했습니다. 바로 목록에 공개됩니다.');
    location.hash = '#/office?status=STORED';
  });
  return h('div', {}, h('h1', {}, '사무실 업무'), officeMenu('#/office/register'),
    h('p', { class: 'muted' }, '사무실로 직접 들어온 물건을 등록합니다. 담당자는 자기 사무실에만 등록됩니다.'),
    h('div', { class: 'card' }, form));
}
page(/^\/office\/register$/, viewOfficeRegister);

// ---------- 관리 (관리자) ----------
function adminMenu(cur) {
  return h('div', { class: 'tabs' }, [['#/admin/stats', '현황'], ['#/admin', '학부사무실'], ['#/admin/users', '사용자·담당자']]
    .map(([href, t]) => h('a', { href, class: href === cur ? 'active' : null }, t)));
}

async function viewAdminOffices() {
  const { offices } = await api('GET', '/api/offices?all=1');
  const latIn = h('input', { name: 'lat', required: true, readonly: true, placeholder: '지도를 클릭하세요' });
  const lngIn = h('input', { name: 'lng', required: true, readonly: true });
  const form = onSubmit(h('form', { class: 'stack' },
    field('사무실 이름', h('input', { name: 'name', required: true, maxlength: 50, placeholder: '예: 공과대학 학부사무실' })),
    field('건물', h('input', { name: 'building', required: true, maxlength: 50 })),
    field('호실', h('input', { name: 'room', maxlength: 30 })),
    field('전화번호', h('input', { name: 'phone', maxlength: 30 })),
    field('운영 시간', h('input', { name: 'hours', maxlength: 50, value: '평일 09:00~18:00' })),
    h('div', { class: 'actions' }, field('위도', latIn), field('경도', lngIn)),
    h('button', { type: 'submit' }, '사무실 등록')), async (data) => {
    await api('POST', '/api/offices', data); flash('사무실을 등록했습니다.'); route();
  });
  // 지도를 클릭해 좌표를 고른다.
  const pick = MapKit.draw(h('div', { class: 'map small' }), { center: CAMPUS_CENTER }, (m) => {
    for (const o of offices) m.dot({ lat: o.lat, lng: o.lng, title: o.name });
    m.onPick(async (lat, lng) => {
      // '위치 고치기'를 누른 사무실이 있으면 그 사무실 좌표를 바로 저장한다.
      if (relocating) {
        const o = relocating; relocating = null;
        try { await api('PATCH', `/api/offices/${o.id}`, { lat, lng }); flash(`${o.name} 위치를 저장했습니다.`); route(); }
        catch (e) { flash(e.message, true); }
        return;
      }
      latIn.value = lat.toFixed(6); lngIn.value = lng.toFixed(6);
    });
  });
  let relocating = null;
  const rows = offices.map((o) => h('tr', {},
    h('td', {}, o.name, h('div', { class: 'muted' }, `${o.building} ${o.room}`)),
    h('td', {}, o.phone || '-', h('div', { class: 'muted' }, o.hours)),
    h('td', {}, String(o.stored_count)),
    h('td', {}, o.is_active ? '운영 중' : h('span', { class: 'badge i-DEPOSIT_CANCELED' }, '운영 중지')),
    h('td', {}, h('div', { class: 'actions' },
      action('수정', async () => {
        const room = window.prompt('호실', o.room); if (room === null) return;
        const phone = window.prompt('전화번호', o.phone); if (phone === null) return;
        const hours = window.prompt('운영 시간', o.hours); if (hours === null) return;
        await api('PATCH', `/api/offices/${o.id}`, { room, phone, hours }); flash('수정했습니다.'); route();
      }, 'secondary'),
      action('위치 고치기', async () => {
        relocating = o;
        flash(`아래 지도에서 ${o.name}의 실제 위치를 눌러 주세요.`);
        pick.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 'secondary'),
      o.is_active
        ? action('운영 중지', async () => { await api('POST', `/api/offices/${o.id}/deactivate`, {}); flash('운영을 중지했습니다.'); route(); }, 'danger')
        : action('운영 재개', async () => { await api('POST', `/api/offices/${o.id}/activate`, {}); flash('운영을 재개했습니다.'); route(); }, 'secondary')))));
  return h('div', {}, h('h1', {}, '관리'), adminMenu('#/admin'),
    table(['사무실', '연락처', '보관 중', '상태', ''], rows, '등록된 사무실이 없습니다.'),
    h('h2', {}, '새 사무실 등록 · 위치 고치기'),
    h('p', { class: 'muted' }, "지도를 눌러 새 사무실 좌표를 고르거나, 목록의 '위치 고치기'를 누른 뒤 지도에서 실제 위치를 누르세요."),
    h('div', { class: 'grid' }, h('div', { class: 'card' }, form), pick));
}
page(/^\/admin$/, viewAdminOffices);

async function viewAdminUsers(query) {
  const q = query.get('q') || '';
  const [{ users }, { offices }] = await Promise.all([
    api('GET', `/api/admin/users?q=${encodeURIComponent(q)}`), api('GET', '/api/offices'),
  ]);
  const search = h('form', { class: 'search' }, h('input', { name: 'q', value: q, placeholder: '학번·이름·이메일' }), h('button', { type: 'submit' }, '검색'));
  search.addEventListener('submit', (e) => { e.preventDefault(); location.hash = `#/admin/users?q=${encodeURIComponent(new FormData(search).get('q'))}`; });
  const officeName = (id) => (offices.find((o) => o.id === id) || {}).name || '';
  const rows = users.map((u) => {
    const sel = h('select', {}, ['USER', 'STAFF', 'ADMIN'].map((r) => h('option', { value: r, selected: r === u.role }, r)));
    const off = h('select', {}, h('option', { value: '' }, '-'), offices.map((o) => h('option', { value: o.id, selected: o.id === u.office_id }, o.name)));
    return h('tr', {},
      h('td', {}, u.student_no), h('td', {}, u.name, h('div', { class: 'muted' }, u.email)),
      h('td', {}, u.role, u.office_id ? h('div', { class: 'muted' }, officeName(u.office_id)) : null),
      h('td', {}, h('div', { class: 'actions' }, sel, off,
        action('저장', async () => {
          await api('PATCH', `/api/admin/users/${u.id}/role`, { role: sel.value, office_id: off.value || null });
          flash(`${u.name}의 역할을 바꿨습니다.`); route();
        }, 'secondary'))));
  });
  return h('div', {}, h('h1', {}, '관리'), adminMenu('#/admin/users'), search,
    h('p', { class: 'muted' }, '사무실 담당자(STAFF)로 지정하려면 소속 사무실을 함께 고르세요.'),
    table(['학번', '이름', '역할', '변경'], rows, '사용자가 없습니다.'));
}
page(/^\/admin\/users$/, viewAdminUsers);

async function viewAdminStats() {
  const s = await api('GET', '/api/admin/stats');
  const tile = (label, n) => h('div', { class: 'card tile' }, h('div', { class: 'muted' }, label), h('div', { class: 'num' }, String(n || 0)));
  const rows = s.offices.map((o) => h('tr', {}, h('td', {}, o.name), h('td', {}, String(o.stored)), h('td', {}, String(o.waiting)), h('td', {}, String(o.returned))));
  return h('div', {}, h('h1', {}, '관리'), adminMenu('#/admin/stats'),
    h('div', { class: 'tiles' },
      tile('보관 중', s.items.STORED), tile('접수 대기', s.items.DEPOSIT_REQUESTED), tile('반환 예정', s.items.RESERVED),
      tile('반환 완료', s.items.RETURNED), tile('확인 대기 신청', s.claims.REQUESTED), tile('찾는 중인 분실 신고', s.reports.OPEN),
      tile('최근 7일 반환', s.returned_last_7_days)),
    h('h2', {}, '사무실별 현황'), table(['사무실', '보관 중', '접수 대기', '반환 완료'], rows, '사무실이 없습니다.'));
}
page(/^\/admin\/stats$/, viewAdminStats);

// ---------- 내 정보 ----------
function viewMe() {
  const u = state.user;
  const form = onSubmit(h('form', { class: 'stack' },
    field('현재 비밀번호', h('input', { name: 'current', type: 'password', required: true, autocomplete: 'current-password' })),
    field('새 비밀번호 (8자 이상)', h('input', { name: 'next', type: 'password', required: true, minlength: 8, autocomplete: 'new-password' })),
    h('button', { type: 'submit' }, '비밀번호 변경')), async (data) => {
    await api('POST', '/api/auth/password', data);
    flash('비밀번호를 바꿨습니다.');
    form.reset();
  });
  return h('div', {}, h('h1', {}, '내 정보'),
    h('div', { class: 'grid' },
      h('div', { class: 'card' }, h('p', {}, h('b', {}, '이름 '), u.name), h('p', {}, h('b', {}, '학번 '), u.student_no), h('p', {}, h('b', {}, '이메일 '), u.email)),
      h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, '비밀번호 변경'), form)));
}
page(/^\/me$/, viewMe);

// ---------- 사무실 안내 ----------
async function viewOffices(query) {
  const [{ offices }, { departments }] = await Promise.all([api('GET', '/api/offices'), api('GET', '/api/departments')]);
  const q = (query.get('q') || '').trim();
  const deptOf = (id) => departments.filter((d) => d.office_id === id).map((d) => d.name);
  // 학과 이름으로 검색하면 그 학과를 맡는 사무실만 보여 준다.
  const shown = q ? offices.filter((o) => o.name.includes(q) || deptOf(o.id).some((n) => n.includes(q))) : offices;
  const search = h('form', { class: 'search' },
    h('input', { name: 'q', value: q, placeholder: '학과 또는 사무실 이름 (예: 컴퓨터인공지능학부)' }), h('button', { type: 'submit' }, '찾기'));
  search.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = new FormData(search).get('q').trim();
    location.hash = v ? `#/offices?q=${encodeURIComponent(v)}` : '#/offices';
  });
  const noOffice = departments.filter((d) => !d.office_id).map((d) => d.name);
  const rows = shown.map((o) => h('tr', {},
    h('td', {}, h('b', {}, o.name), h('div', { class: 'muted' }, `${o.building} ${o.room}`),
      deptOf(o.id).length ? h('div', { class: 'depts' }, deptOf(o.id).join(' · ')) : null),
    h('td', {}, o.hours), h('td', {}, o.phone || '-'),
    h('td', {}, h('a', { href: `#/items?office_id=${o.id}` }, `${o.stored_count}개 보기`))));
  return h('div', {}, h('h1', {}, '학부사무실 안내'),
    h('p', { class: 'muted' }, '주운 물건은 학과와 상관없이 가까운 사무실에 맡기면 됩니다.'),
    officeMap(shown), h('h2', {}, '사무실 목록'), search,
    table(['사무실 · 담당 학과', '운영 시간', '연락처', '보관 중'], rows, q ? '그 이름의 학과나 사무실이 없습니다.' : '운영 중인 사무실이 없습니다.'),
    noOffice.length ? h('p', { class: 'muted' }, `단과대학 사무실이 없는 학과(${noOffice.join(', ')})는 가까운 사무실 아무 곳에 맡기면 됩니다.`) : null);
}
page(/^\/offices$/, viewOffices);

// ---------- 라우터 ----------

async function route() {
  const [path, qs] = (location.hash.slice(1) || '/').split('?');
  const query = new URLSearchParams(qs || '');
  renderHeader();
  const open = ['/login', '/signup'].includes(path);
  if (!state.user && !open) { location.hash = '#/login'; return; }
  if (state.user && (open || path === '/')) { location.hash = home(); return; }
  for (const [pattern, view] of routes) {
    const m = path.match(pattern);
    if (!m) continue;
    $view.setAttribute('aria-busy', 'true');
    const slow = setTimeout(() => $view.replaceChildren(h('div', { class: 'card empty' }, '불러오는 중…')), 300);
    try {
      $view.replaceChildren(await view(query, ...m.slice(1)));
    } catch (e) {
      $view.replaceChildren(h('div', { class: 'card empty' }, e.message));
    } finally {
      clearTimeout(slow);
      $view.removeAttribute('aria-busy');
    }
    return;
  }
  $view.replaceChildren(h('div', { class: 'card empty' }, '없는 페이지입니다.'));
}

// 다른 화면으로 이동하면 이전 화면의 오류 안내는 지운다(성공 안내는 남겨 둔다).
window.addEventListener('hashchange', () => {
  const err = document.querySelector('#flash .msg.error');
  if (err) err.remove();
});
window.addEventListener('hashchange', route);
(async () => {
  const [me, cfg] = await Promise.all([api('GET', '/api/auth/me').catch(() => ({})), api('GET', '/api/config').catch(() => ({}))]);
  MapKit.init(cfg.map);
  Object.assign(state, { user: me.user || null, today: me.today, categories: me.categories || [] });
  route();
})();
