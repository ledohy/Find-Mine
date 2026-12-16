PRAGMA foreign_keys = ON;

-- 학부사무실: 습득물을 맡기고 보관하는 장소. 지도 표시용 좌표를 가진다.
CREATE TABLE IF NOT EXISTS offices (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL UNIQUE,
  building   TEXT    NOT NULL,
  room       TEXT    NOT NULL DEFAULT '',
  lat        REAL    NOT NULL,
  lng        REAL    NOT NULL,
  phone      TEXT    NOT NULL DEFAULT '',
  hours      TEXT    NOT NULL DEFAULT '평일 09:00~18:00',
  is_active  INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 사용자: 전북대 학번(9자리)과 학교 이메일(@jbnu.ac.kr)로 식별한다.
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  student_no    TEXT    NOT NULL UNIQUE,
  email         TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  name          TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'STAFF', 'ADMIN')),
  -- STAFF(학부사무실 담당자)가 소속된 사무실. USER·ADMIN은 NULL
  office_id     INTEGER REFERENCES offices(id),
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 습득물. 습득자가 사무실에 맡기기를 등록하면 DEPOSIT_REQUESTED, 사무실 담당자가 접수하면 STORED.
-- secret_note는 담당자만 볼 수 있는 본인 확인용 특징이다.
CREATE TABLE IF NOT EXISTS items (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT    NOT NULL,
  category      TEXT    NOT NULL,
  found_place   TEXT    NOT NULL,
  found_at      TEXT    NOT NULL,
  office_id     INTEGER NOT NULL REFERENCES offices(id),
  public_desc   TEXT    NOT NULL DEFAULT '',
  secret_note   TEXT    NOT NULL DEFAULT '',
  status        TEXT    NOT NULL DEFAULT 'STORED'
                CHECK (status IN ('DEPOSIT_REQUESTED','DEPOSIT_REJECTED','DEPOSIT_CANCELED','STORED','RESERVED','RETURNED','DISPOSED')),
  finder_id     INTEGER REFERENCES users(id),
  registered_by INTEGER NOT NULL REFERENCES users(id),
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_items_status ON items(status, category);
CREATE INDEX IF NOT EXISTS idx_items_office ON items(office_id, status);

-- 상태 변경 이력: 물품·소유 신청·분실 신고의 모든 상태 변경을 같은 트랜잭션에서 기록한다.
-- cause_id: 다른 변경 때문에 함께 바뀐 경우(자동 거절 등) 원인 이력 ID
CREATE TABLE IF NOT EXISTS history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type TEXT    NOT NULL CHECK (entity_type IN ('ITEM', 'CLAIM', 'REPORT')),
  entity_id   INTEGER NOT NULL,
  action      TEXT    NOT NULL,
  from_status TEXT,
  to_status   TEXT    NOT NULL,
  actor_id    INTEGER NOT NULL REFERENCES users(id),
  reason      TEXT,
  cause_id    INTEGER REFERENCES history(id),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_history_entity ON history(entity_type, entity_id);

-- 소유 신청: "내 물건이에요". 신청자가 적은 특징(proof_text)을 담당자가 secret_note와 대조한다.
CREATE TABLE IF NOT EXISTS claims (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  item_id       INTEGER NOT NULL REFERENCES items(id),
  user_id       INTEGER NOT NULL REFERENCES users(id),
  proof_text    TEXT    NOT NULL,
  contact       TEXT    NOT NULL,
  status        TEXT    NOT NULL DEFAULT 'REQUESTED'
                CHECK (status IN ('REQUESTED','APPROVED','COMPLETED','REJECTED','CANCELED')),
  reject_reason TEXT,
  decided_by    INTEGER REFERENCES users(id),
  decided_at    TEXT,
  created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_claims_item ON claims(item_id, status);
-- 같은 학생이 같은 물품에 진행 중(REQUESTED·APPROVED)인 신청을 둘 이상 가질 수 없다(최종 방어선).
CREATE UNIQUE INDEX IF NOT EXISTS uq_claims_active ON claims(item_id, user_id) WHERE status IN ('REQUESTED', 'APPROVED');

-- 분실 신고: 잃어버린 사람이 언제·어디서·무엇을 잃어버렸는지 등록해 둔다.
CREATE TABLE IF NOT EXISTS lost_reports (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER NOT NULL REFERENCES users(id),
  title       TEXT    NOT NULL,
  category    TEXT    NOT NULL,
  lost_at     TEXT    NOT NULL,
  lost_place  TEXT    NOT NULL,
  description TEXT    NOT NULL DEFAULT '',
  status      TEXT    NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'RESOLVED', 'CLOSED')),
  created_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX IF NOT EXISTS idx_reports_user ON lost_reports(user_id, status);

-- 학과(학부) 목록: 학생이 "내 학과/가까운 학과"로 맡길 사무실을 찾을 수 있게 단과대학 사무실과 연결한다.
-- office_id가 없으면 본부 소속 등 단과대학 사무실이 없는 학과(가까운 사무실 아무 곳에 맡김).
CREATE TABLE IF NOT EXISTS departments (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT NOT NULL,
  college   TEXT NOT NULL,
  campus    TEXT NOT NULL DEFAULT '전주' CHECK (campus IN ('전주', '익산')),
  office_id INTEGER REFERENCES offices(id),
  UNIQUE (college, name)
);
