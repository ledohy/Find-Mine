// 시연용 데이터: 전주캠퍼스 학부사무실, 담당자 2명, 학생 2명
// 좌표는 지도 표시용 대략값이며 관리자 화면에서 수정할 수 있다.
require('../src/env');
const bcrypt = require('bcryptjs');
const { openDb, transaction } = require('../src/db');

const dbPath = process.env.DB_PATH || './data/app.db';
const pw = process.env.SEED_PASSWORD;
if (!pw || pw.length < 8) {
  console.error('SEED_PASSWORD를 8자 이상으로 설정하세요(.env.example 참고).');
  process.exit(1);
}
const db = openDb(dbPath);

const OFFICES = [
  ['공과대학 학부사무실', '공과대학 1호관', '108호', 35.8466, 127.1336, '063-270-0101'],
  ['인문대학 학부사무실', '인문대학 1호관', '104호', 35.8449, 127.1294, '063-270-0102'],
  ['사회과학대학 학부사무실', '사회과학대학', '113호', 35.8460, 127.1278, '063-270-0103'],
  ['상과대학 학부사무실', '상과대학 1호관', '102호', 35.8474, 127.1282, '063-270-0104'],
  ['자연과학대학 학부사무실', '자연과학대학 본관', '110호', 35.8443, 127.1322, '063-270-0105'],
  ['중앙도서관 안내데스크', '중앙도서관', '1층', 35.8478, 127.1312, '063-270-0106'],
  ['학생회관 학생지원과', '학생회관', '2층', 35.8457, 127.1307, '063-270-0107'],
  ['예술대학 학부사무실', '예술대학', '101호', 35.8487, 127.1340, '063-270-0108'],
];

const hash = bcrypt.hashSync(pw, 10);
transaction(db, () => {
  const insOffice = db.prepare(
    'INSERT OR IGNORE INTO offices (name, building, room, lat, lng, phone) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const o of OFFICES) insOffice.run(...o);
  const officeId = (name) => db.prepare('SELECT id FROM offices WHERE name = ?').get(name).id;
  const insUser = db.prepare(
    `INSERT OR IGNORE INTO users (student_no, email, password_hash, name, role, office_id) VALUES (?, ?, ?, ?, ?, ?)`
  );
  insUser.run('200000011', 'eng-office@jbnu.ac.kr', hash, '공대 담당자', 'STAFF', officeId('공과대학 학부사무실'));
  insUser.run('200000012', 'lib-desk@jbnu.ac.kr', hash, '도서관 담당자', 'STAFF', officeId('중앙도서관 안내데스크'));
  insUser.run('202400001', 'student1@jbnu.ac.kr', hash, '김전북', 'USER', null);
  insUser.run('202400002', 'student2@jbnu.ac.kr', hash, '이전북', 'USER', null);
});
console.log(`사무실 ${OFFICES.length}곳, 담당자 2명(200000011, 200000012), 학생 2명(202400001, 202400002) 준비 완료`);
db.close();
