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
