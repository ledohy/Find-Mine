const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, request } = require('./helpers');

async function ctx() {
  const t = setup();
  const eng = t.office('공과대학 학부사무실');
  const lib = t.office('중앙도서관 안내데스크');
  const engStaff = await t.staff(eng);
  const libStaff = await t.staff(lib);
  const itemId = await t.storedItem(engStaff, eng);
  const kim = await t.student('김');
  const lee = await t.student('이');
  const park = await t.student('박');
  const apply = (who, extra = {}, item = itemId) =>
    who.post(`/api/items/${item}/claims`).send({ proof_text: '케이스 안쪽에 노란 별 스티커가 있어요', contact: '010-0000-0000', ...extra });
  const claimStatus = (id) => t.db.prepare('SELECT status FROM claims WHERE id = ?').get(id).status;
  return { ...t, eng, lib, engStaff, libStaff, itemId, kim, lee, park, apply, claimStatus };
}

// ---------- 정상 흐름 ----------
test('신청 → 승인 → 수령 확인: 신청 COMPLETED, 물품 RETURNED, 이력이 순서대로 남는다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim).expect(201)).body.claim.id;
  await c.engStaff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  assert.equal(c.itemStatus(c.itemId), 'RESERVED');
  await c.engStaff.post(`/api/claims/${id}/complete`).send({}).expect(200);
  assert.equal(c.claimStatus(id), 'COMPLETED');
  assert.equal(c.itemStatus(c.itemId), 'RETURNED');
  const d = await c.kim.get(`/api/claims/${id}`).expect(200);
  assert.deepEqual(d.body.history.map((h) => h.action), ['APPLY', 'APPROVE', 'COMPLETE']);
});

test('신청 3건 중 1건을 승인하면 물품 RESERVED, 나머지 2건은 원인 이력과 함께 자동 거절된다', async () => {
  const c = await ctx();
  const a = (await c.apply(c.kim)).body.claim.id;
  const b = (await c.apply(c.lee)).body.claim.id;
  const d = (await c.apply(c.park)).body.claim.id;
  const res = await c.engStaff.post(`/api/claims/${b}/approve`).send({}).expect(200);
  assert.deepEqual(res.body.autoRejected.sort(), [a, d].sort());
  assert.deepEqual([a, b, d].map(c.claimStatus), ['REJECTED', 'APPROVED', 'REJECTED']);
  const approveId = c.db.prepare(`SELECT id FROM history WHERE entity_type='CLAIM' AND entity_id=? AND action='APPROVE'`).get(b).id;
  const auto = c.db.prepare(`SELECT cause_id FROM history WHERE action='AUTO_REJECT'`).all();
  assert.equal(auto.length, 2);
  for (const h of auto) assert.equal(h.cause_id, approveId);
  assert.match((await c.kim.get(`/api/claims/${a}`)).body.claim.reject_reason, /다른 신청/);
});

// ---------- 입력·권한 ----------
test('특징 설명이 10자 미만이거나 연락처가 없으면 400이고 행은 생기지 않는다', async () => {
  const c = await ctx();
  const res = await c.apply(c.kim, { proof_text: '스티커', contact: '' }).expect(400);
  assert.ok(res.body.error.fields.proof_text);
  assert.ok(res.body.error.fields.contact);
  assert.equal(c.count('SELECT COUNT(*) n FROM claims'), 0);
});

test('비로그인 401, 담당자의 신청 403, 습득자 본인의 신청 403', async () => {
  const c = await ctx();
  await request(c.app).post(`/api/items/${c.itemId}/claims`).send({}).expect(401);
  await c.apply(c.engStaff).expect(403);
  const dep = (await c.kim.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  await c.engStaff.post(`/api/items/${dep}/receive`).send({}).expect(200);
  await c.apply(c.kim, {}, dep).expect(403);
  assert.equal(c.count('SELECT COUNT(*) n FROM claims'), 0);
});

test('학생과 다른 사무실 담당자는 승인·거절·수령·회수를 할 수 없다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  for (const who of [c.kim, c.libStaff]) {
    await who.post(`/api/claims/${id}/approve`).send({}).expect(403);
    await who.post(`/api/claims/${id}/reject`).send({ reason: '사유입니다' }).expect(403);
    await who.post(`/api/claims/${id}/complete`).send({}).expect(403);
    await who.post(`/api/claims/${id}/revoke`).send({ reason: '사유입니다' }).expect(403);
  }
  assert.equal(c.claimStatus(id), 'REQUESTED');
  assert.equal(c.itemStatus(c.itemId), 'STORED');
});

test('다른 학생의 신청은 조회·수정·취소할 수 없다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  await c.lee.get(`/api/claims/${id}`).expect(403);
  await c.lee.patch(`/api/claims/${id}`).send({ contact: '해킹' }).expect(403);
  await c.lee.post(`/api/claims/${id}/cancel`).send({}).expect(403);
  assert.equal(c.db.prepare('SELECT contact FROM claims WHERE id=?').get(id).contact, '010-0000-0000');
});

test('담당자 신청 목록에는 비교용 비공개 특징이 오고, 다른 사무실 신청은 보이지 않는다', async () => {
  const c = await ctx();
  await c.apply(c.kim);
  const mine = await c.engStaff.get('/api/claims?status=REQUESTED').expect(200);
  assert.equal(mine.body.claims[0].item_secret_note, '케이스 안쪽에 노란 별 스티커');
  assert.equal((await c.libStaff.get('/api/claims').expect(200)).body.claims.length, 0);
});

// ---------- 상태 ----------
test('승인 후에는 본인이 수정·취소할 수 없다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  await c.kim.patch(`/api/claims/${id}`).send({ contact: '010-1111-2222' }).expect(200);
  await c.engStaff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  await c.kim.patch(`/api/claims/${id}`).send({ contact: '010-3333-4444' }).expect(409);
  const res = await c.kim.post(`/api/claims/${id}/cancel`).send({}).expect(409);
  assert.equal(res.body.error.code, 'INVALID_STATE');
});

test('취소·거절된 신청은 승인할 수 없고, 거절에는 사유가 필요하다', async () => {
  const c = await ctx();
  const a = (await c.apply(c.kim)).body.claim.id;
  await c.kim.post(`/api/claims/${a}/cancel`).send({}).expect(200);
  await c.engStaff.post(`/api/claims/${a}/approve`).send({}).expect(409);
  const b = (await c.apply(c.lee)).body.claim.id;
  await c.engStaff.post(`/api/claims/${b}/reject`).send({}).expect(400);
  await c.engStaff.post(`/api/claims/${b}/reject`).send({ reason: '특징이 일치하지 않음' }).expect(200);
  await c.engStaff.post(`/api/claims/${b}/approve`).send({}).expect(409);
  assert.equal(c.itemStatus(c.itemId), 'STORED');
});

test('반환 예정(RESERVED) 물품에는 새로 신청할 수 없다', async () => {
  const c = await ctx();
  const a = (await c.apply(c.kim)).body.claim.id;
  await c.engStaff.post(`/api/claims/${a}/approve`).send({}).expect(200);
  await c.apply(c.lee).expect(404);
});

test('수령 확인은 승인 상태에서 한 번만 된다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  await c.engStaff.post(`/api/claims/${id}/complete`).send({}).expect(409);
  await c.engStaff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  await c.engStaff.post(`/api/claims/${id}/complete`).send({}).expect(200);
  await c.engStaff.post(`/api/claims/${id}/complete`).send({}).expect(409);
  assert.equal(c.count(`SELECT COUNT(*) n FROM history WHERE action='COMPLETE'`), 1);
});

test('회수하면 신청 CANCELED, 물품은 다시 보관 중이 되어 새 신청을 받는다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  await c.engStaff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  await c.engStaff.post(`/api/claims/${id}/revoke`).send({}).expect(400);
  await c.engStaff.post(`/api/claims/${id}/revoke`).send({ reason: '2주간 수령하지 않음' }).expect(200);
  assert.equal(c.claimStatus(id), 'CANCELED');
  assert.equal(c.itemStatus(c.itemId), 'STORED');
  await c.apply(c.lee).expect(201);
});

// ---------- 중복·동시성 ----------
test('같은 신청을 연속 두 번 보내면 두 번째는 409이고 행은 1개다', async () => {
  const c = await ctx();
  const [r1, r2] = await Promise.all([c.apply(c.kim), c.apply(c.kim)]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal(c.count('SELECT COUNT(*) n FROM claims'), 1);
});

test('부분 UNIQUE 인덱스가 진행 중 신청 중복을 DB에서 막고, 취소 후에는 다시 신청할 수 있다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  assert.throws(() =>
    c.db.prepare(`INSERT INTO claims (item_id, user_id, proof_text, contact) VALUES (?, ?, 'aaaaaaaaaaaa', 'x')`).run(c.itemId, c.kim.user.id)
  );
  await c.kim.post(`/api/claims/${id}/cancel`).send({}).expect(200);
  await c.apply(c.kim).expect(201);
});

test('같은 물품의 서로 다른 신청을 동시에 승인해도 하나만 성공한다', async () => {
  const c = await ctx();
  const a = (await c.apply(c.kim)).body.claim.id;
  const b = (await c.apply(c.lee)).body.claim.id;
  const [r1, r2] = await Promise.all([
    c.engStaff.post(`/api/claims/${a}/approve`).send({}),
    c.engStaff.post(`/api/claims/${b}/approve`).send({}),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal(c.count(`SELECT COUNT(*) n FROM claims WHERE status='APPROVED'`), 1);
});

test('물품을 폐기하면 대기 중인 소유 신청이 함께 거절된다', async () => {
  const c = await ctx();
  const a = (await c.apply(c.kim)).body.claim.id;
  const b = (await c.apply(c.lee)).body.claim.id;
  const res = await c.engStaff.post(`/api/items/${c.itemId}/dispose`).send({ reason: '보관 기한 경과' }).expect(200);
  assert.equal(res.body.item.rejected_claims, 2);
  assert.deepEqual([a, b].map(c.claimStatus), ['REJECTED', 'REJECTED']);
});

test('상세 조회 시 내 신청 상태를 알려 주고, 반환 예정이 된 뒤에도 신청자는 상세를 볼 수 있다', async () => {
  const c = await ctx();
  const id = (await c.apply(c.kim)).body.claim.id;
  assert.equal((await c.kim.get(`/api/items/${c.itemId}`)).body.item.my_claim.status, 'REQUESTED');
  await c.engStaff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  const res = await c.kim.get(`/api/items/${c.itemId}`).expect(200);
  assert.equal(res.body.item.my_claim.status, 'APPROVED');
  await c.lee.get(`/api/items/${c.itemId}`).expect(404);
});
