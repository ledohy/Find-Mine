const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, request } = require('./helpers');

const body = { name: '인문대학 학부사무실', building: '인문대학 1호관', room: '105호', lat: 35.8452, lng: 127.1297 };

test('관리자는 사무실을 등록·수정할 수 있고 로그인한 누구나 목록을 본다', async () => {
  const t = setup();
  const a = await t.admin();
  const res = await a.post('/api/offices').send(body).expect(201);
  await a.patch(`/api/offices/${res.body.office.id}`).send({ phone: '063-270-0000' }).expect(200);
  const s = await t.student();
  const list = await s.get('/api/offices').expect(200);
  assert.equal(list.body.offices[0].phone, '063-270-0000');
  await request(t.app).get('/api/offices').expect(401);
});

test('학생과 담당자는 사무실을 등록·수정할 수 없다', async () => {
  const t = setup();
  const o = t.office();
  const s = await t.student();
  const st = await t.staff(o);
  await s.post('/api/offices').send(body).expect(403);
  await st.patch(`/api/offices/${o}`).send({ name: '바뀜' }).expect(403);
  assert.equal(t.count('SELECT COUNT(*) n FROM offices'), 1);
});

test('캠퍼스 범위를 벗어난 좌표나 중복 이름은 거절된다', async () => {
  const t = setup();
  const a = await t.admin();
  const bad = await a.post('/api/offices').send({ ...body, lat: 37.5, lng: 127.0 }).expect(400);
  assert.ok(bad.body.error.fields.lat);
  await a.post('/api/offices').send(body).expect(201);
  await a.post('/api/offices').send(body).expect(409);
});

test('관리자는 학생을 특정 사무실 담당자로 지정할 수 있고, 소속 없는 담당자는 만들 수 없다', async () => {
  const t = setup();
  const o = t.office();
  const a = await t.admin();
  const s = await t.student();
  await a.patch(`/api/admin/users/${s.user.id}/role`).send({ role: 'STAFF' }).expect(400);
  const res = await a.patch(`/api/admin/users/${s.user.id}/role`).send({ role: 'STAFF', office_id: o }).expect(200);
  assert.equal(res.body.user.office_id, o);
  const me = await s.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.role, 'STAFF'); // 토큰을 새로 받지 않아도 DB 기준으로 반영
});

test('관리자는 자기 자신의 관리자 권한을 해제할 수 없고, 학생은 역할을 바꿀 수 없다', async () => {
  const t = setup();
  const a = await t.admin();
  await a.patch(`/api/admin/users/${a.user.id}/role`).send({ role: 'USER' }).expect(409);
  const s = await t.student();
  await s.patch(`/api/admin/users/${s.user.id}/role`).send({ role: 'ADMIN' }).expect(403);
});

test('처리 중인 물품이 있는 사무실은 운영 중지할 수 없고, 비우면 중지된다', async () => {
  const t = setup();
  const o = t.office();
  const a = await t.admin();
  const st = await t.staff(o);
  const itemId = await t.storedItem(st, o);
  await a.post(`/api/offices/${o}/deactivate`).send({}).expect(409);
  await st.post(`/api/items/${itemId}/dispose`).send({}).expect(200);
  await a.post(`/api/offices/${o}/deactivate`).send({}).expect(200);
  const s = await t.student();
  assert.equal((await s.get('/api/offices').expect(200)).body.offices.length, 0);
  await s.post('/api/items/deposits').send(t.itemBody(o)).expect(400); // 운영 중지된 사무실에는 맡길 수 없음
});

test('사무실 목록에 보관 중 물품 수와 분류별 개수가 함께 온다(지도 표시용)', async () => {
  const t = setup();
  const o = t.office();
  const st = await t.staff(o);
  await t.storedItem(st, o, { category: '우산' });
  await t.storedItem(st, o, { category: '우산' });
  await t.storedItem(st, o, { category: '가방' });
  const s = await t.student();
  const [office] = (await s.get('/api/offices').expect(200)).body.offices;
  assert.equal(office.stored_count, 3);
  assert.deepEqual(office.categories, { 우산: 2, 가방: 1 });
});

test('관리자 통계: 상태별 개수와 사무실별 보관 현황, 학생은 403', async () => {
  const t = setup();
  const o = t.office();
  const st = await t.staff(o);
  await t.storedItem(st, o);
  await t.storedItem(st, o);
  const s = await t.student();
  await s.post('/api/items/deposits').send(t.itemBody(o)).expect(201);
  await s.get('/api/admin/stats').expect(403);
  const a = await t.admin();
  const res = await a.get('/api/admin/stats').expect(200);
  assert.deepEqual(res.body.items, { STORED: 2, DEPOSIT_REQUESTED: 1 });
  assert.equal(res.body.offices[0].stored, 2);
  assert.equal(res.body.offices[0].waiting, 1);
});

test('학과 목록: 단과대학 사무실과 함께 나오고, 검색되며, 운영 중지 사무실은 연결이 빠진다', async () => {
  const t = setup();
  const eng = t.office('공과대학 학부사무실');
  const ins = t.db.prepare('INSERT INTO departments (name, college, office_id) VALUES (?, ?, ?)');
  ins.run('전자공학부', '공과대학', eng);
  ins.run('한옥학과', '본부(단과대학 미소속)', null);
  const user = await t.student();
  await request(t.app).get('/api/departments').expect(401);
  const all = (await user.get('/api/departments').expect(200)).body.departments;
  assert.equal(all.length, 2);
  assert.equal(all.find((d) => d.name === '전자공학부').office_name, '공과대학 학부사무실');
  assert.equal(all.find((d) => d.name === '한옥학과').office_id, null);
  assert.deepEqual((await user.get('/api/departments?q=전자').expect(200)).body.departments.map((d) => d.name), ['전자공학부']);
  t.db.prepare('UPDATE offices SET is_active = 0 WHERE id = ?').run(eng);
  assert.equal((await user.get('/api/departments?q=전자')).body.departments[0].office_id, null);
});

test('관리자는 사무실 좌표만 따로 고칠 수 있고, 범위를 벗어나면 400', async () => {
  const t = setup();
  const id = t.office();
  const admin = await t.admin();
  const res = await admin.patch(`/api/offices/${id}`).send({ lat: 35.8471, lng: 127.1299 }).expect(200);
  assert.equal(res.body.office.lat, 35.8471);
  assert.equal(res.body.office.name, '공과대학 학부사무실');
  await admin.patch(`/api/offices/${id}`).send({ lat: 999 }).expect(400);
  const student = await t.student();
  await student.patch(`/api/offices/${id}`).send({ lat: 35.84 }).expect(403);
});
