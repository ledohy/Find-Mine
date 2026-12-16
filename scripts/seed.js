// 시연용 데이터: 전북대 단과대학 학부사무실·학과, 담당자 2명, 학생 2명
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

const { COLLEGES, SHARED_OFFICES } = require('./jbnu-colleges');
// 단과대학별 학부사무실 + 공용 보관 장소. 호실·전화번호는 실제 값을 확인한 뒤 관리자 화면에서 입력한다(임의 번호를 넣지 않음).
const OFFICES = [
  ...COLLEGES.filter((c) => c.office).map((c) => [c.office, c.building, '', c.lat, c.lng, '']),
  ...SHARED_OFFICES.map((o) => [o.office, o.building, '', o.lat, o.lng, '']),
];

const hash = bcrypt.hashSync(pw, 10);
transaction(db, () => {
  const insOffice = db.prepare(
    'INSERT OR IGNORE INTO offices (name, building, room, lat, lng, phone) VALUES (?, ?, ?, ?, ?, ?)'
  );
  for (const o of OFFICES) insOffice.run(...o);
  const officeId = (name) => db.prepare('SELECT id FROM offices WHERE name = ?').get(name).id;
  // 학과 → 단과대학 사무실 연결
  const insDept = db.prepare('INSERT OR IGNORE INTO departments (name, college, campus, office_id) VALUES (?, ?, ?, ?)');
  for (const c of COLLEGES) for (const d of c.depts) insDept.run(d, c.college, c.campus, c.office ? officeId(c.office) : null);
  const insUser = db.prepare(
    `INSERT OR IGNORE INTO users (student_no, email, password_hash, name, role, office_id) VALUES (?, ?, ?, ?, ?, ?)`
  );
  insUser.run('200000011', 'eng-office@jbnu.ac.kr', hash, '공대 담당자', 'STAFF', officeId('공과대학 학부사무실'));
  insUser.run('200000012', 'lib-desk@jbnu.ac.kr', hash, '도서관 담당자', 'STAFF', officeId('중앙도서관 안내데스크'));
  insUser.run('202400001', 'student1@jbnu.ac.kr', hash, '김전북', 'USER', null);
  insUser.run('202400002', 'student2@jbnu.ac.kr', hash, '이전북', 'USER', null);
  // 시연용 보관 중 습득물(장소 문구는 예시)
  if (db.prepare('SELECT COUNT(*) AS n FROM items').get().n === 0) {
    const day = (n) => new Date(Date.now() + 9 * 3600e3 - n * 86400e3).toISOString().slice(0, 10);
    const staffOf = (office) => db.prepare(`SELECT id FROM users WHERE office_id = ?`).get(officeId(office))?.id
      ?? db.prepare(`SELECT id FROM users WHERE role = 'STAFF'`).get().id;
    const ITEMS = [
      ['검은색 무선 이어폰 케이스', '전자기기', '공대 7호관 2층 복도', 1, '공과대학 학부사무실', '검은색 무광 케이스, 이어폰 2개', '케이스 안쪽에 노란 별 스티커'],
      ['갈색 가죽 카드지갑', '지갑·카드', '중앙도서관 2층 열람실', 2, '중앙도서관 안내데스크', '갈색 가죽, 카드 3장', '체크카드 끝자리 4821'],
      ['학생증 (컴퓨터인공지능학부)', '신분증·학생증', '공대 1호관 앞 벤치', 1, '공과대학 학부사무실', '컴퓨터인공지능학부 학생증', '학번 2023으로 시작'],
      ['남색 백팩', '가방', '인문대 1호관 강의실', 3, '인문대학 학부사무실', '남색 15인치 노트북 백팩', '앞주머니에 곰 인형 키링'],
      ['회색 후드티', '의류', '학생회관 식당', 4, '학생회관 학생지원과', '회색 후드티 L', '왼쪽 소매 안쪽 이니셜 J.K.'],
      ['아이패드 (실버)', '전자기기', '경상대 1호관 라운지', 1, '경상대학 학부사무실', '실버, 투명 케이스', '잠금화면 고양이 사진'],
      ['파란색 장우산', '우산', '중앙도서관 입구', 5, '중앙도서관 안내데스크', '파란색 장우산', '손잡이에 흰 테이프'],
      ['자동차 키', '열쇠', '사회대 주차장', 2, '사회과학대학 학부사무실', '검은색 스마트키', '키링에 노란 고무 오리'],
      ['전공책 (자료구조)', '책·노트', '공대 7호관 301호', 3, '공과대학 학부사무실', '자료구조 교재', '첫 장에 이름 "이동현"'],
      ['흰색 텀블러', '기타', '자연대 본관 2층', 2, '자연과학대학 학부사무실', '흰색 스테인리스 500ml', '바닥에 긁힌 자국'],
      ['USB 메모리 64GB', '전자기기', '중앙도서관 PC실', 1, '중앙도서관 안내데스크', '은색 USB', '"졸업작품" 폴더'],
      ['검은 뿔테 안경', '기타', '예술대 실기실', 6, '예술대학 학부사무실', '케이스 없음', '오른쪽 다리 안쪽 각인 R'],
    ];
    const ins = db.prepare(
      `INSERT INTO items (title, category, found_place, found_at, office_id, public_desc, secret_note, status, registered_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'STORED', ?)`
    );
    const hist = db.prepare(`INSERT INTO history (entity_type, entity_id, action, to_status, actor_id) VALUES ('ITEM', ?, 'REGISTER', 'STORED', ?)`);
    for (const [title, cat, place, ago, office, pub, secret] of ITEMS) {
      const by = staffOf(office);
      const id = ins.run(title, cat, place, day(ago), officeId(office), pub, secret, by).lastInsertRowid;
      hist.run(id, by);
    }
  }
});
console.log(`사무실 ${OFFICES.length}곳, 학과 ${db.prepare("SELECT COUNT(*) n FROM departments").get().n}개, 담당자 2명(200000011, 200000012), 학생 2명(202400001, 202400002) 준비 완료`);
db.close();
