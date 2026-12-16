const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { duplicate, unauthorized, badInput } = require('../errors');
const { check, str, len } = require('../validate');
const { isUniqueViolation } = require('../db');
const { STUDENT_NO_RE, JBNU_EMAIL_RE } = require('../rules');

const publicUser = (u) =>
  u && { id: u.id, student_no: u.student_no, email: u.email, name: u.name, role: u.role, office_id: u.office_id ?? null };

function createAuthService(db, { jwtSecret, expiresIn = '8h' } = {}) {
  function signup(body = {}) {
    const { student_no, password, name } = body;
    // 이메일은 대소문자를 구분하지 않도록 소문자로 맞춘다.
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : body.email;
    check([
      ['student_no', typeof student_no === 'string' && STUDENT_NO_RE.test(student_no), '학번 9자리를 입력하세요.'],
      ['email', typeof email === 'string' && JBNU_EMAIL_RE.test(email), '전북대 이메일(@jbnu.ac.kr)만 가입할 수 있습니다.'],
      ['password', typeof password === 'string' && password.length >= 8 && password.length <= 72, '비밀번호는 8~72자입니다.'],
      ['name', len(name, 1, 30), '이름을 1~30자로 입력하세요.'],
    ]);
    const exists = db.prepare('SELECT 1 FROM users WHERE student_no = ? OR email = ?').get(student_no, email);
    if (exists) throw duplicate('이미 가입된 학번 또는 이메일입니다.');
    const hash = bcrypt.hashSync(password, 10);
    let info;
    try {
      info = db
        .prepare(`INSERT INTO users (student_no, email, password_hash, name, role) VALUES (?, ?, ?, ?, 'USER')`)
        .run(student_no, email, hash, str(name));
    } catch (e) {
      // 검사와 INSERT 사이에 같은 학번이 가입된 경우의 최종 방어선
      if (isUniqueViolation(e)) throw duplicate('이미 가입된 학번 또는 이메일입니다.');
      throw e;
    }
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
  }

  // 학번 또는 학교 이메일 + 비밀번호로 로그인한다.
  function login({ id, password } = {}) {
    if (typeof id !== 'string' || typeof password !== 'string' || !id || !password) {
      throw badInput('학번(또는 이메일)과 비밀번호를 입력하세요.');
    }
    const key = id.trim();
    const user = db.prepare('SELECT * FROM users WHERE student_no = ? OR email = ?').get(key, key.toLowerCase());
    // 아이디와 비밀번호 중 무엇이 틀렸는지 밝히지 않는다.
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      throw unauthorized('학번(이메일) 또는 비밀번호가 올바르지 않습니다.');
    }
    const token = jwt.sign({ sub: String(user.id) }, jwtSecret, { algorithm: 'HS256', expiresIn });
    return { token, user: publicUser(user) };
  }

  // 토큰의 sub로 DB에서 사용자를 다시 읽는다. 위조·만료·삭제된 사용자는 null.
  function userFromToken(token) {
    if (!token) return null;
    try {
      const { sub } = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
      return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(Number(sub))) || null;
    } catch {
      return null;
    }
  }

  return { signup, login, userFromToken };
}

module.exports = { createAuthService, publicUser };
