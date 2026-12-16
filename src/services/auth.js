const bcrypt = require('bcryptjs');
const { duplicate } = require('../errors');
const { check, str, len } = require('../validate');
const { STUDENT_NO_RE, JBNU_EMAIL_RE } = require('../rules');

const publicUser = (u) => u && { id: u.id, student_no: u.student_no, email: u.email, name: u.name, role: u.role };

function createAuthService(db) {
  function signup(body = {}) {
    const { student_no, email, password, name } = body;
    check([
      ['student_no', typeof student_no === 'string' && STUDENT_NO_RE.test(student_no), '학번 9자리를 입력하세요.'],
      ['email', typeof email === 'string' && JBNU_EMAIL_RE.test(email), '전북대 이메일(@jbnu.ac.kr)만 가입할 수 있습니다.'],
      ['password', typeof password === 'string' && password.length >= 8 && password.length <= 72, '비밀번호는 8~72자입니다.'],
      ['name', len(name, 1, 30), '이름을 1~30자로 입력하세요.'],
    ]);
    const exists = db.prepare('SELECT 1 FROM users WHERE student_no = ? OR email = ?').get(student_no, email);
    if (exists) throw duplicate('이미 가입된 학번 또는 이메일입니다.');
    const hash = bcrypt.hashSync(password, 10);
    const info = db
      .prepare(`INSERT INTO users (student_no, email, password_hash, name, role) VALUES (?, ?, ?, ?, 'USER')`)
      .run(student_no, email, hash, str(name));
    return publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid));
  }

  return { signup };
}

module.exports = { createAuthService, publicUser };
