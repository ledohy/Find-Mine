const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

const report = (extra = {}) => ({
  title: '검은색 이어폰 케이스', category: '전자기기', lost_at: '2026-12-14', lost_place: '공대 7호관 강의실', description: '노란 별 스티커', ...extra,
});

async function ctx() {
  const t = setup();
  const eng = t.office();
  const staff = await t.staff(eng);
  const kim = await t.student('김');
  const lee = await t.student('이');
  return { ...t, eng, staff, kim, lee };
}

test('분실 신고를 등록하면 내 목록에 진행 중(OPEN)으로 보인다', async () => {
  const c = await ctx();
  await c.kim.post('/api/reports').send(report()).expect(201);
  const mine = await c.kim.get('/api/reports/me').expect(200);
  assert.equal(mine.body.reports[0].status, 'OPEN');
  assert.equal((await c.lee.get('/api/reports/me').expect(200)).body.reports.length, 0);
});

test('분실 신고 입력 검사: 미래 날짜·없는 분류·장소 누락은 400', async () => {
  const c = await ctx();
  const res = await c.kim.post('/api/reports').send(report({ lost_at: '2026-12-20', category: 'x', lost_place: '' })).expect(400);
  for (const f of ['lost_at', 'category', 'lost_place']) assert.ok(res.body.error.fields[f], f);
});

test('다른 학생의 분실 신고는 조회·수정·종료할 수 없다', async () => {
  const c = await ctx();
  const id = (await c.kim.post('/api/reports').send(report())).body.report.id;
  await c.lee.get(`/api/reports/${id}`).expect(403);
  await c.lee.patch(`/api/reports/${id}`).send({ title: 'x' }).expect(403);
  await c.lee.post(`/api/reports/${id}/close`).send({}).expect(403);
  await c.lee.get(`/api/reports/${id}/matches`).expect(403);
});

test('본인은 진행 중인 신고를 수정·종료할 수 있고, 종료 후에는 수정할 수 없다', async () => {
  const c = await ctx();
  const id = (await c.kim.post('/api/reports').send(report())).body.report.id;
  await c.kim.patch(`/api/reports/${id}`).send({ lost_place: '공대 7호관 3층' }).expect(200);
  await c.kim.post(`/api/reports/${id}/close`).send({}).expect(200);
  await c.kim.patch(`/api/reports/${id}`).send({ title: 'x' }).expect(409);
  await c.kim.post(`/api/reports/${id}/close`).send({}).expect(409);
});

test('비슷한 습득물 추천: 같은 분류, 분실일 이후 습득한 보관 중 물품만, 단어가 겹치면 먼저', async () => {
  const c = await ctx();
  await c.storedItem(c.staff, c.eng, { title: '흰색 충전기', found_at: '2026-12-15', found_place: '중앙도서관' });
  const best = await c.storedItem(c.staff, c.eng, { title: '검은색 이어폰', found_at: '2026-12-14', found_place: '공대 7호관' });
  await c.storedItem(c.staff, c.eng, { title: '검은색 이어폰', found_at: '2026-12-10' }); // 분실일 이전
  await c.storedItem(c.staff, c.eng, { title: '검은 가방', category: '가방', found_at: '2026-12-15' }); // 다른 분류
  const id = (await c.kim.post('/api/reports').send(report())).body.report.id;
  const res = await c.kim.get(`/api/reports/${id}/matches`).expect(200);
  assert.equal(res.body.items.length, 2);
  assert.equal(res.body.items[0].id, best);
});

test('분실 신고를 연결한 소유 신청이 수령 완료되면 신고가 RESOLVED가 된다', async () => {
  const c = await ctx();
  const itemId = await c.storedItem(c.staff, c.eng);
  const rid = (await c.kim.post('/api/reports').send(report())).body.report.id;
  const claim = await c.kim.post(`/api/items/${itemId}/claims`)
    .send({ proof_text: '노란 별 스티커가 있어요', contact: '010', lost_report_id: rid }).expect(201);
  await c.staff.post(`/api/claims/${claim.body.claim.id}/approve`).send({}).expect(200);
  await c.staff.post(`/api/claims/${claim.body.claim.id}/complete`).send({}).expect(200);
  const r = await c.kim.get(`/api/reports/${rid}`).expect(200);
  assert.equal(r.body.report.status, 'RESOLVED');
  assert.deepEqual(r.body.history.map((h) => h.action), ['REPORT', 'RESOLVE']);
});

test('다른 사람의 분실 신고나 종료된 신고는 소유 신청에 연결할 수 없다', async () => {
  const c = await ctx();
  const itemId = await c.storedItem(c.staff, c.eng);
  const leeReport = (await c.lee.post('/api/reports').send(report())).body.report.id;
  const res = await c.kim.post(`/api/items/${itemId}/claims`)
    .send({ proof_text: '노란 별 스티커가 있어요', contact: '010', lost_report_id: leeReport }).expect(400);
  assert.ok(res.body.error.fields.lost_report_id);
});

test('내 분실 신고 목록에 지금 추천되는 습득물 수가 붙는다', async () => {
  const c = await ctx();
  await c.kim.post('/api/reports').send(report()).expect(201);
  assert.equal((await c.kim.get('/api/reports/me')).body.reports[0].match_count, 0);
  await c.storedItem(c.staff, c.eng, { found_at: '2026-12-15' });
  assert.equal((await c.kim.get('/api/reports/me')).body.reports[0].match_count, 1);
});

test('추천 목록에 내가 이미 신청한 물품이 표시된다', async () => {
  const c = await ctx();
  const itemId = await c.storedItem(c.staff, c.eng, { found_at: '2026-12-15' });
  const rid = (await c.kim.post('/api/reports').send(report())).body.report.id;
  await c.kim.post(`/api/items/${itemId}/claims`).send({ proof_text: '노란 별 스티커가 있어요', contact: '010' }).expect(201);
  const res = await c.kim.get(`/api/reports/${rid}/matches`).expect(200);
  assert.equal(res.body.items[0].already_claimed, true);
});
