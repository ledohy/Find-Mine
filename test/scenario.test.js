const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

// 시연 순서와 같은 전체 흐름: 분실 신고 → 습득자 맡기기 → 사무실 접수 → 추천 확인 → 신청 → 승인 → 수령
test('전체 흐름: 분실 신고부터 수령까지 물품·신청·신고 상태와 이력이 맞게 남는다', async () => {
  const t = setup();
  const eng = t.office('공과대학 학부사무실');
  const staff = await t.staff(eng);
  const owner = await t.student('잃어버린학생');
  const finder = await t.student('주운학생');

  const report = (await owner.post('/api/reports').send({
    title: '검은색 무선 이어폰', category: '전자기기', lost_place: '공대 7호관', lost_at: '2026-12-15',
    description: '케이스에 노란 별 스티커가 있어요',
  }).expect(201)).body.report;

  const itemId = (await finder.post('/api/items/deposits').send(t.itemBody(eng)).expect(201)).body.item.id;
  await staff.post(`/api/items/${itemId}/receive`).send({}).expect(200);
  assert.equal(t.itemStatus(itemId), 'STORED');

  const matches = (await owner.get(`/api/reports/${report.id}/matches`).expect(200)).body.items;
  assert.ok(matches.some((m) => m.id === itemId), '추천 목록에 맡겨진 물건이 나온다');

  const claim = (await owner.post(`/api/items/${itemId}/claims`)
    .send({ proof_text: '케이스 안쪽에 노란 별 스티커', contact: '010-1234-5678', lost_report_id: report.id }).expect(201)).body.claim;
  await staff.post(`/api/claims/${claim.id}/approve`).send({}).expect(200);
  assert.equal(t.itemStatus(itemId), 'RESERVED');
  await staff.post(`/api/claims/${claim.id}/complete`).send({}).expect(200);

  assert.equal(t.itemStatus(itemId), 'RETURNED');
  assert.equal(t.db.prepare('SELECT status FROM claims WHERE id = ?').get(claim.id).status, 'COMPLETED');
  assert.equal(t.db.prepare('SELECT status FROM lost_reports WHERE id = ?').get(report.id).status, 'RESOLVED');

  const actions = (await staff.get(`/api/items/${itemId}/history`).expect(200)).body.history.map((h) => h.action);
  assert.deepEqual(actions, ['DEPOSIT', 'RECEIVE', 'RESERVE', 'RETURN']);
});
