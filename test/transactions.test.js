const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

// 서버 오류 로그를 숨긴다(500을 기대하는 테스트용)
async function quiet(fn) {
  const orig = console.error;
  console.error = () => {};
  try { return await fn(); } finally { console.error = orig; }
}
// 특정 action의 이력 INSERT를 실패시키는 트리거로 "처리 도중 저장 실패"를 만든다.
const failOn = (db, action) =>
  db.exec(`CREATE TRIGGER boom BEFORE INSERT ON history WHEN NEW.action = '${action}'
           BEGIN SELECT RAISE(ABORT, 'simulated failure'); END;`);

async function ctx() {
  const t = setup();
  const eng = t.office();
  const staff = await t.staff(eng);
  const itemId = await t.storedItem(staff, eng);
  const kim = await t.student();
  const lee = await t.student();
  const apply = async (who) =>
    (await who.post(`/api/items/${itemId}/claims`).send({ proof_text: '노란 별 스티커가 있어요', contact: '010' }).expect(201)).body.claim.id;
  const claimStatus = (id) => t.db.prepare('SELECT status FROM claims WHERE id = ?').get(id).status;
  return { ...t, eng, staff, itemId, kim, lee, apply, claimStatus };
}

test('승인 도중(물품 RESERVED 이후) 저장이 실패하면 신청·물품·경쟁 신청이 모두 되돌려진다', async () => {
  const c = await ctx();
  const a = await c.apply(c.kim);
  const b = await c.apply(c.lee);
  failOn(c.db, 'AUTO_REJECT');
  const res = await quiet(() => c.staff.post(`/api/claims/${a}/approve`).send({}));
  assert.equal(res.status, 500);
  assert.equal(res.body.error.code, 'INTERNAL_ERROR');
  assert.equal(c.claimStatus(a), 'REQUESTED');
  assert.equal(c.claimStatus(b), 'REQUESTED');
  assert.equal(c.itemStatus(c.itemId), 'STORED');
  assert.equal(c.count(`SELECT COUNT(*) n FROM history WHERE action IN ('APPROVE','RESERVE')`), 0);
  c.db.exec('DROP TRIGGER boom');
  await c.staff.post(`/api/claims/${a}/approve`).send({}).expect(200);
  assert.equal(c.claimStatus(b), 'REJECTED');
});

test('수령 확인 도중 물품 이력 저장이 실패하면 신청 COMPLETED도 되돌려진다', async () => {
  const c = await ctx();
  const id = await c.apply(c.kim);
  await c.staff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  failOn(c.db, 'RETURN');
  await quiet(() => c.staff.post(`/api/claims/${id}/complete`).send({}).expect(500));
  assert.equal(c.claimStatus(id), 'APPROVED');
  assert.equal(c.itemStatus(c.itemId), 'RESERVED');
});

test('회수 도중 실패하면 신청은 APPROVED, 물품은 RESERVED 그대로다', async () => {
  const c = await ctx();
  const id = await c.apply(c.kim);
  await c.staff.post(`/api/claims/${id}/approve`).send({}).expect(200);
  failOn(c.db, 'RESTORE');
  await quiet(() => c.staff.post(`/api/claims/${id}/revoke`).send({ reason: '미수령' }).expect(500));
  assert.equal(c.claimStatus(id), 'APPROVED');
  assert.equal(c.itemStatus(c.itemId), 'RESERVED');
});

test('맡기기 등록 도중 이력 저장이 실패하면 물품 행도 남지 않는다', async () => {
  const c = await ctx();
  failOn(c.db, 'DEPOSIT');
  await quiet(() => c.kim.post('/api/items/deposits').send(c.itemBody(c.eng)).expect(500));
  assert.equal(c.count(`SELECT COUNT(*) n FROM items WHERE status = 'DEPOSIT_REQUESTED'`), 0);
});
