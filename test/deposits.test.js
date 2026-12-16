const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('./helpers');

async function ctx() {
  const t = setup();
  const eng = t.office('공과대학 학부사무실');
  const lib = t.office('중앙도서관 안내데스크');
  const engStaff = await t.staff(eng);
  const libStaff = await t.staff(lib);
  const finder = await t.student('습득자');
  const other = await t.student('다른학생');
  return { ...t, eng, lib, engStaff, libStaff, finder, other };
}

test('습득자가 맡기기를 등록하면 접수 전까지 공개 목록에 보이지 않는다', async () => {
  const c = await ctx();
  const res = await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng)).expect(201);
  assert.equal(res.body.item.status, 'DEPOSIT_REQUESTED');
  assert.equal((await c.other.get('/api/items').expect(200)).body.items.length, 0);
  await c.other.get(`/api/items/${res.body.item.id}`).expect(404);
  await c.finder.get(`/api/items/${res.body.item.id}`).expect(200);
});

test('맡길 사무실의 담당자가 접수하면 STORED가 되어 목록에 공개된다', async () => {
  const c = await ctx();
  const itemId = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  const queue = await c.engStaff.get('/api/office/items?status=DEPOSIT_REQUESTED').expect(200);
  assert.equal(queue.body.items.length, 1);
  await c.engStaff.post(`/api/items/${itemId}/receive`).send({}).expect(200);
  assert.equal(c.itemStatus(itemId), 'STORED');
  const list = await c.other.get('/api/items').expect(200);
  assert.equal(list.body.items[0].office_name, '공과대학 학부사무실');
  const h = await c.engStaff.get(`/api/items/${itemId}/history`).expect(200);
  assert.deepEqual(h.body.history.map((x) => x.action), ['DEPOSIT', 'RECEIVE']);
});

test('다른 사무실 담당자는 접수·거절·수정·폐기할 수 없다', async () => {
  const c = await ctx();
  const itemId = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  await c.libStaff.post(`/api/items/${itemId}/receive`).send({}).expect(403);
  await c.libStaff.post(`/api/items/${itemId}/reject-deposit`).send({ reason: '안 옴' }).expect(403);
  await c.libStaff.patch(`/api/items/${itemId}`).send({ title: '바뀜' }).expect(403);
  assert.equal((await c.libStaff.get('/api/office/items').expect(200)).body.items.length, 0);
  assert.equal(c.itemStatus(itemId), 'DEPOSIT_REQUESTED');
});

test('학생은 접수 API를 호출할 수 없다', async () => {
  const c = await ctx();
  const itemId = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  await c.finder.post(`/api/items/${itemId}/receive`).send({}).expect(403);
  assert.equal(c.itemStatus(itemId), 'DEPOSIT_REQUESTED');
});

test('접수 거절은 사유가 필요하고, 거절된 맡기기는 다시 접수할 수 없다', async () => {
  const c = await ctx();
  const itemId = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  await c.engStaff.post(`/api/items/${itemId}/reject-deposit`).send({}).expect(400);
  await c.engStaff.post(`/api/items/${itemId}/reject-deposit`).send({ reason: '3일 동안 물건이 오지 않음' }).expect(200);
  await c.engStaff.post(`/api/items/${itemId}/receive`).send({}).expect(409);
  assert.equal(c.itemStatus(itemId), 'DEPOSIT_REJECTED');
  const mine = await c.finder.get('/api/items/deposits/me').expect(200);
  assert.equal(mine.body.items[0].reject_reason, '3일 동안 물건이 오지 않음');
});

test('습득자 본인만, 접수 전에만 맡기기를 취소할 수 있다', async () => {
  const c = await ctx();
  const a = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  await c.other.post(`/api/items/${a}/cancel-deposit`).send({}).expect(403);
  await c.finder.post(`/api/items/${a}/cancel-deposit`).send({}).expect(200);
  const b = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  await c.engStaff.post(`/api/items/${b}/receive`).send({}).expect(200);
  await c.finder.post(`/api/items/${b}/cancel-deposit`).send({}).expect(409);
  const mine = await c.finder.get('/api/items/deposits/me').expect(200);
  assert.deepEqual(mine.body.items.map((i) => i.status).sort(), ['DEPOSIT_CANCELED', 'STORED']);
});

test('맡기기 입력 검사: 미래 습득일, 없는 분류, 운영하지 않는 사무실은 400', async () => {
  const c = await ctx();
  c.db.prepare('UPDATE offices SET is_active = 0 WHERE id = ?').run(c.lib);
  const res = await c.finder.post('/api/items/deposits')
    .send(c.itemBody(c.lib, { found_at: '2026-12-17', category: '음식' })).expect(400);
  for (const f of ['found_at', 'category', 'office_id']) assert.ok(res.body.error.fields[f], f);
  assert.equal(c.count('SELECT COUNT(*) n FROM items'), 0);
});

test('같은 맡기기를 두 번 접수하면 두 번째는 409이고 이력은 하나만 남는다', async () => {
  const c = await ctx();
  const itemId = (await c.finder.post('/api/items/deposits').send(c.itemBody(c.eng))).body.item.id;
  const [r1, r2] = await Promise.all([
    c.engStaff.post(`/api/items/${itemId}/receive`).send({}),
    c.engStaff.post(`/api/items/${itemId}/receive`).send({}),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);
  assert.equal(c.count(`SELECT COUNT(*) n FROM history WHERE action = 'RECEIVE'`), 1);
});

test('같은 물건 맡기기를 연속 두 번 보내면 두 번째는 409이고 한 건만 남는다', async () => {
  const c = await ctx();
  const [r1, r2] = await Promise.all([
    c.finder.post('/api/items/deposits').send(c.itemBody(c.eng)),
    c.finder.post('/api/items/deposits').send(c.itemBody(c.eng)),
  ]);
  assert.deepEqual([r1.status, r2.status].sort(), [201, 409]);
  assert.equal(c.count(`SELECT COUNT(*) n FROM items WHERE status = 'DEPOSIT_REQUESTED'`), 1);
});
