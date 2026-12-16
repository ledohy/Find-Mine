const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, request } = require('./helpers');

test('헬스 체크와 보안 헤더', async () => {
  const t = setup();
  const res = await request(t.app).get('/api/health').expect(200);
  assert.equal(res.body.ok, true);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-powered-by'], undefined);
});

test('JSON이 아닌 상태 변경 요청은 415, 깨진 JSON은 400, 없는 API는 404', async () => {
  const t = setup();
  await request(t.app).post('/api/auth/login').set('Content-Type', 'text/plain').send('id=1').expect(415);
  const bad = await request(t.app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"id":').expect(400);
  assert.equal(bad.body.error.code, 'BAD_INPUT');
  await request(t.app).get('/api/nothing').expect(404);
});

test('경로의 ID가 숫자가 아니면 400', async () => {
  const t = setup();
  const s = await t.student();
  await s.get('/api/items/abc').expect(400);
  await s.get('/api/items/-1').expect(400);
});

test('화면(index.html)과 지도 라이브러리를 같은 서버에서 제공한다', async () => {
  const t = setup();
  const html = await request(t.app).get('/').expect(200);
  assert.match(html.text, /JBNU 분실물 찾기/);
  await request(t.app).get('/vendor/leaflet/leaflet.js').expect(200);
});

test('20KB를 넘는 요청 본문은 413과 안내 메시지를 돌려준다', async () => {
  const t = setup();
  const res = await request(t.app).post('/api/auth/signup').set('Content-Type', 'application/json')
    .send(JSON.stringify({ name: 'x'.repeat(30000) })).expect(413);
  assert.equal(res.body.error.code, 'TOO_LARGE');
});
