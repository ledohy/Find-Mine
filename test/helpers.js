const request = require('supertest');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');

const TEST_SECRET = 'test-secret-for-automated-tests-only-0123456789';

// 테스트마다 새 인메모리 DB로 앱을 만든다.
function setup() {
  const db = openDb(':memory:');
  const app = createApp({ db, jwtSecret: TEST_SECRET });

  async function login(id, password) {
    const res = await request(app).post('/api/auth/login').send({ id, password });
    if (res.status !== 200) throw new Error('login failed: ' + JSON.stringify(res.body));
    const agent = request.agent(app).set('Authorization', `Bearer ${res.body.token}`);
    agent.token = res.body.token;
    agent.user = res.body.user;
    return agent;
  }

  let seq = 0;
  // 학생 가입 후 로그인한 에이전트를 돌려준다.
  async function student(name = '학생') {
    seq += 1;
    const student_no = String(202200000 + seq);
    const email = `s${seq}@jbnu.ac.kr`;
    await request(app).post('/api/auth/signup').send({ student_no, email, password: 'password123', name }).expect(201);
    return login(student_no, 'password123');
  }

  const count = (sql, ...p) => db.prepare(sql).get(...p).n;
  return { db, app, login, student, count };
}

module.exports = { setup, request, TEST_SECRET };
