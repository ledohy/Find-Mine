const request = require('supertest');
const { openDb } = require('../src/db');
const { createApp } = require('../src/app');
const bcrypt = require('bcryptjs');

const TEST_SECRET = 'test-secret-for-automated-tests-only-0123456789';

// 테스트마다 새 인메모리 DB로 앱을 만든다.
function setup({ today = '2026-12-16' } = {}) {
  const db = openDb(':memory:');
  const clock = { today };
  const app = createApp({ db, jwtSecret: TEST_SECRET, today: () => clock.today });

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

  // 역할이 있는 계정을 DB에 직접 만든다(관리자·담당자는 가입으로 만들 수 없으므로).
  const hash = bcrypt.hashSync('staff-pass-1', 4);
  function makeUser(role, officeId = null) {
    seq += 1;
    const student_no = String(201900000 + seq);
    db.prepare('INSERT INTO users (student_no, email, password_hash, name, role, office_id) VALUES (?, ?, ?, ?, ?, ?)')
      .run(student_no, `${role.toLowerCase()}${seq}@jbnu.ac.kr`, hash, `${role}${seq}`, role, officeId);
    return login(student_no, 'staff-pass-1');
  }
  const admin = () => makeUser('ADMIN');
  const staff = (officeId) => makeUser('STAFF', officeId);

  // 사무실을 DB에 직접 만든다.
  function office(name = '공과대학 학부사무실') {
    return Number(
      db.prepare('INSERT INTO offices (name, building, room, lat, lng) VALUES (?, ?, ?, ?, ?)')
        .run(name, '공과대학 1호관', '101호', 35.8468, 127.1325).lastInsertRowid
    );
  }

  const count = (sql, ...p) => db.prepare(sql).get(...p).n;
  return { db, app, clock, login, student, admin, staff, office, count };
}

module.exports = { setup, request, TEST_SECRET };
