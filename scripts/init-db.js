// DB 초기화: 스키마 생성 + 관리자 계정(.env 값 사용)
require('../src/env');
const bcrypt = require('bcryptjs');
const { openDb } = require('../src/db');

const dbPath = process.env.DB_PATH || './data/app.db';
const { ADMIN_STUDENT_NO, ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME = '분실물 관리자' } = process.env;
const fail = (m) => { console.error(m); process.exit(1); };

const db = openDb(dbPath);
console.log(`스키마 준비 완료: ${dbPath}`);

if (!ADMIN_STUDENT_NO || !ADMIN_EMAIL || !ADMIN_PASSWORD) fail('ADMIN_STUDENT_NO, ADMIN_EMAIL, ADMIN_PASSWORD를 설정하세요(.env.example 참고).');
if (ADMIN_PASSWORD.length < 8) fail('ADMIN_PASSWORD는 8자 이상이어야 합니다.');

const hash = bcrypt.hashSync(ADMIN_PASSWORD, 10);
const existing = db.prepare('SELECT id FROM users WHERE student_no = ?').get(ADMIN_STUDENT_NO);
if (existing) {
  db.prepare(`UPDATE users SET email=?, password_hash=?, name=?, role='ADMIN', office_id=NULL WHERE id=?`).run(ADMIN_EMAIL, hash, ADMIN_NAME, existing.id);
} else {
  db.prepare(`INSERT INTO users (student_no, email, password_hash, name, role) VALUES (?, ?, ?, ?, 'ADMIN')`).run(ADMIN_STUDENT_NO, ADMIN_EMAIL, hash, ADMIN_NAME);
}
console.log(`관리자 계정 준비 완료: ${ADMIN_STUDENT_NO}`);
db.close();
