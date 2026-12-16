const test = require('node:test');
const assert = require('node:assert/strict');
const { setup, request } = require('./helpers');

const signup = (app, body) => request(app).post('/api/auth/signup').send(body);
const valid = { student_no: '202219423', email: 'donghyun@jbnu.ac.kr', password: 'password123', name: '이동현' };

test('학번·학교 이메일로 가입하면 USER로 저장되고 비밀번호는 bcrypt 해시다', async () => {
  const t = setup();
  const res = await signup(t.app, valid).expect(201);
  assert.equal(res.body.user.role, 'USER');
  const { password_hash } = t.db.prepare('SELECT password_hash FROM users WHERE student_no = ?').get('202219423');
  assert.notEqual(password_hash, 'password123');
  assert.match(password_hash, /^\$2[aby]\$/);
});

test('전북대 이메일이 아니거나 학번 형식이 틀리면 400과 필드별 이유', async () => {
  const t = setup();
  const res = await signup(t.app, { ...valid, email: 'a@gmail.com', student_no: '1234' }).expect(400);
  assert.ok(res.body.error.fields.email);
  assert.ok(res.body.error.fields.student_no);
  assert.equal(t.count('SELECT COUNT(*) n FROM users'), 0);
});

test('같은 학번이나 같은 이메일로 다시 가입하면 409', async () => {
  const t = setup();
  await signup(t.app, valid).expect(201);
  await signup(t.app, { ...valid, email: 'other@jbnu.ac.kr' }).expect(409);
  await signup(t.app, { ...valid, student_no: '202219424' }).expect(409);
  assert.equal(t.count('SELECT COUNT(*) n FROM users'), 1);
});

test('학번으로도, 이메일로도 로그인할 수 있다', async () => {
  const t = setup();
  await signup(t.app, valid).expect(201);
  const a = await t.login('202219423', 'password123');
  const b = await t.login('donghyun@jbnu.ac.kr', 'password123');
  assert.equal(a.user.id, b.user.id);
  const me = await a.get('/api/auth/me').expect(200);
  assert.equal(me.body.user.student_no, '202219423');
});

test('로그인 실패 메시지는 아이디·비밀번호 중 무엇이 틀렸는지 구분하지 않는다', async () => {
  const t = setup();
  await signup(t.app, valid).expect(201);
  const a = await request(t.app).post('/api/auth/login').send({ id: '202219423', password: 'wrong-pass' }).expect(401);
  const b = await request(t.app).post('/api/auth/login').send({ id: '209999999', password: 'wrong-pass' }).expect(401);
  assert.equal(a.body.error.message, b.body.error.message);
});

test('이메일은 대소문자를 구분하지 않는다', async () => {
  const t = setup();
  await signup(t.app, { ...valid, email: 'DongHyun@JBNU.ac.kr' }).expect(201);
  await t.login('donghyun@jbnu.ac.kr', 'password123');
  await signup(t.app, { ...valid, student_no: '202219424', email: 'donghyun@jbnu.ac.kr' }).expect(409);
});

test('토큰이 없거나 변조·만료·다른 키로 서명되면 사용자로 인정하지 않는다', async () => {
  const jwt = require('jsonwebtoken');
  const { TEST_SECRET } = require('./helpers');
  const t = setup();
  const s = await t.student();
  const me = (tok) => request(t.app).get('/api/auth/me').set(tok ? { Authorization: `Bearer ${tok}` } : {});
  assert.equal((await me(s.token)).body.user.id, s.user.id);
  assert.equal((await me(null)).body.user, null);
  assert.equal((await me(s.token.slice(0, -2) + 'xx')).body.user, null);
  assert.equal((await me(jwt.sign({ sub: String(s.user.id) }, 'another-secret'))).body.user, null);
  assert.equal((await me(jwt.sign({ sub: String(s.user.id), exp: Math.floor(Date.now() / 1000) - 10 }, TEST_SECRET))).body.user, null);
});

test('토큰의 사용자가 DB에서 삭제되면 더 이상 인증되지 않는다', async () => {
  const t = setup();
  const s = await t.student();
  t.db.prepare('DELETE FROM users WHERE id = ?').run(s.user.id);
  assert.equal((await s.get('/api/auth/me')).body.user, null);
});

test('회원가입 본문에 role을 넣어도 항상 USER로 저장된다', async () => {
  const t = setup();
  await signup(t.app, { ...valid, role: 'ADMIN' }).expect(201);
  assert.equal(t.db.prepare('SELECT role FROM users').get().role, 'USER');
});

test('같은 아이디로 5번 연속 로그인에 실패하면 6번째는 429이고, 다른 아이디는 영향받지 않는다', async () => {
  const t = setup();
  await signup(t.app, valid).expect(201);
  for (let i = 0; i < 5; i++) {
    await request(t.app).post('/api/auth/login').send({ id: '202219423', password: 'wrong-pass' }).expect(401);
  }
  const res = await request(t.app).post('/api/auth/login').send({ id: '202219423', password: 'password123' }).expect(429);
  assert.equal(res.body.error.code, 'TOO_MANY_ATTEMPTS');
  await t.student(); // 다른 계정은 정상 로그인
});

test('비밀번호 변경: 현재 비밀번호가 맞아야 하고, 바꾼 뒤에는 새 비밀번호로만 로그인된다', async () => {
  const t = setup();
  await signup(t.app, valid).expect(201);
  const a = await t.login('202219423', 'password123');
  await a.post('/api/auth/password').send({ current: 'wrong', next: 'newpass1234' }).expect(400);
  await a.post('/api/auth/password').send({ current: 'password123', next: 'short' }).expect(400);
  await a.post('/api/auth/password').send({ current: 'password123', next: 'newpass1234' }).expect(200);
  await request(t.app).post('/api/auth/login').send({ id: '202219423', password: 'password123' }).expect(401);
  await t.login('202219423', 'newpass1234');
});

test('입학연도가 올해보다 늦은 학번은 가입할 수 없다', async () => {
  const t = setup(); // 오늘 2026-12-16
  const res = await signup(t.app, { ...valid, student_no: '202700001' }).expect(400);
  assert.match(res.body.error.fields.student_no, /입학연도/);
  await signup(t.app, { ...valid, student_no: '202600001' }).expect(201);
});
