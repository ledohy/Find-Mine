const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, request } = require('./helpers');

async function ctx() {
  const t = setup();
  const eng = t.office('공과대학 학부사무실');
  const lib = t.office('중앙도서관 안내데스크');
  const engStaff = await t.staff(eng);
  const libStaff = await t.staff(lib);
  const s = await t.student();
  return { ...t, eng, lib, engStaff, libStaff, s };
}

test('담당자 직접 등록은 자기 사무실로 고정되고 바로 보관 중이 된다', async () => {
  const c = await ctx();
  const res = await c.engStaff.post('/api/items').send(c.itemBody(c.lib)).expect(201);
  assert.equal(res.body.item.office_id, c.eng); // 다른 사무실을 보내도 자기 사무실
  assert.equal(res.body.item.status, 'STORED');
});

test('학생에게는 목록·상세 어디에도 비공개 특징이 내려가지 않는다', async () => {
  const c = await ctx();
  const id = await c.storedItem(c.engStaff, c.eng);
  const list = await c.s.get('/api/items').expect(200);
  assert.equal('secret_note' in list.body.items[0], false);
  const one = await c.s.get(`/api/items/${id}`).expect(200);
  assert.equal(JSON.stringify(one.body).includes('노란 별'), false);
  const mine = await c.engStaff.get(`/api/items/${id}`).expect(200);
  assert.equal(mine.body.item.secret_note, '케이스 안쪽에 노란 별 스티커');
  const otherOffice = await c.libStaff.get(`/api/items/${id}`).expect(200);
  assert.equal('secret_note' in otherOffice.body.item, false);
});

test('분류·사무실·검색어로 목록을 거를 수 있다', async () => {
  const c = await ctx();
  await c.storedItem(c.engStaff, c.eng, { title: '갈색 카드지갑', category: '지갑·카드' });
  await c.storedItem(c.engStaff, c.eng, { title: '남색 백팩', category: '가방' });
  await c.storedItem(c.libStaff, c.lib, { title: '파란 우산', category: '우산', found_place: '도서관 1층' });
  const get = async (qs) => (await c.s.get(`/api/items?${qs}`).expect(200)).body.items.length;
  assert.equal(await get(''), 3);
  assert.equal(await get(`category=${encodeURIComponent('가방')}`), 1);
  assert.equal(await get(`office_id=${c.lib}`), 1);
  assert.equal(await get(`q=${encodeURIComponent('도서관')}`), 1);
  assert.equal(await get(`q=${encodeURIComponent('%')}`), 3); // LIKE 특수문자는 무시
});

test('비로그인은 목록을 볼 수 없다', async () => {
  const c = await ctx();
  await request(c.app).get('/api/items').expect(401);
});

test('담당자는 자기 사무실 물품만 수정·폐기할 수 있고 폐기하면 목록에서 사라진다', async () => {
  const c = await ctx();
  const id = await c.storedItem(c.engStaff, c.eng);
  await c.libStaff.post(`/api/items/${id}/dispose`).send({}).expect(403);
  await c.engStaff.patch(`/api/items/${id}`).send({ public_desc: '검은색, 충전 케이블 없음' }).expect(200);
  await c.engStaff.post(`/api/items/${id}/dispose`).send({ reason: '보관 기한 6개월 경과' }).expect(200);
  assert.equal(c.itemStatus(id), 'DISPOSED');
  assert.equal((await c.s.get('/api/items').expect(200)).body.items.length, 0);
  await c.engStaff.patch(`/api/items/${id}`).send({ title: 'x' }).expect(409);
  await c.engStaff.post(`/api/items/${id}/dispose`).send({}).expect(409);
});

test('담당자는 사무실을 옮길 수 없지만 관리자는 옮길 수 있다', async () => {
  const c = await ctx();
  const id = await c.storedItem(c.engStaff, c.eng);
  await c.engStaff.patch(`/api/items/${id}`).send({ office_id: c.lib }).expect(200);
  assert.equal(c.db.prepare('SELECT office_id FROM items WHERE id=?').get(id).office_id, c.eng);
  const a = await c.admin();
  await a.patch(`/api/items/${id}`).send({ office_id: c.lib }).expect(200);
  assert.equal(c.db.prepare('SELECT office_id FROM items WHERE id=?').get(id).office_id, c.lib);
});

test('신청 기록이 있는 물품은 삭제되지 않고(409), 없는 물품은 삭제된다', async () => {
  const c = await ctx();
  const used = await c.storedItem(c.engStaff, c.eng);
  const fresh = await c.storedItem(c.engStaff, c.eng, { title: '오등록' });
  await c.s.post(`/api/items/${used}/claims`).send({ proof_text: '노란 별 스티커가 있어요', contact: '010' }).expect(201);
  const res = await c.engStaff.delete(`/api/items/${used}`).expect(409);
  assert.match(res.body.error.message, /폐기/);
  await c.libStaff.delete(`/api/items/${fresh}`).expect(403);
  await c.engStaff.delete(`/api/items/${fresh}`).expect(204);
  assert.equal(c.count('SELECT COUNT(*) n FROM items WHERE id = ?', fresh), 0);
});

test('정렬: 기본은 최근 습득순, sort=old면 오래된 순', async () => {
  const c = await ctx();
  const a = await c.storedItem(c.engStaff, c.eng, { found_at: '2026-12-01' });
  const b = await c.storedItem(c.engStaff, c.eng, { found_at: '2026-12-10' });
  assert.deepEqual((await c.s.get('/api/items')).body.items.map((i) => i.id), [b, a]);
  assert.deepEqual((await c.s.get('/api/items?sort=old')).body.items.map((i) => i.id), [a, b]);
});

test('보관 기한 점검: older_than=N이면 습득 후 N일 이상 지난 물품만', async () => {
  const c = await ctx();
  await c.storedItem(c.engStaff, c.eng, { found_at: '2026-06-01' });
  await c.storedItem(c.engStaff, c.eng, { found_at: '2026-12-10' });
  const res = await c.engStaff.get('/api/office/items?status=STORED&older_than=180').expect(200);
  assert.equal(res.body.items.length, 1);
  assert.equal(res.body.items[0].found_at, '2026-06-01');
});

test('목록은 limit·offset으로 나눠 받을 수 있고 limit은 최대 200이다', async () => {
  const t = setup();
  const eng = t.office();
  const staff = await t.staff(eng);
  for (let i = 1; i <= 5; i += 1) await t.storedItem(staff, eng, { title: `물건 ${i}`, found_at: `2026-12-0${i}` });
  const user = await t.student();
  const p1 = (await user.get('/api/items?limit=2').expect(200)).body.items.map((i) => i.title);
  const p2 = (await user.get('/api/items?limit=2&offset=2').expect(200)).body.items.map((i) => i.title);
  assert.deepEqual(p1, ['물건 5', '물건 4']);
  assert.deepEqual(p2, ['물건 3', '물건 2']);
  assert.equal((await user.get('/api/items?limit=abc').expect(200)).body.items.length, 5);
});
